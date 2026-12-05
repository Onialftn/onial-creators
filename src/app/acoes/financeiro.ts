"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { usuarioAtual } from "@/lib/dados";
import { hojeBrasil, mesDe, nomeMes } from "@/lib/datas";
import { financeiroDe } from "@/lib/financeiro";
import { notificar } from "@/lib/notificacoes";
import { formatarReais } from "@/lib/pagamento";
import { adiarRestante } from "@/lib/parcelas";
import { anotar } from "@/lib/financeiro-escrita";
import { supabaseAdmin } from "@/lib/supabase/server";

const t = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const mesValido = (m: string) => /^\d{4}-(0[1-9]|1[0-2])$/.test(m);
/** "1.234,56" ou "1234.56" → centavos */
function centavos(s: string): number {
  const limpo = s.replace(/[^\d,.-]/g, "");
  const n = limpo.includes(",") ? Number(limpo.replace(/\./g, "").replace(",", ".")) : Number(limpo);
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
}
function voltar(url: string, k: "ok" | "erro", msg: string): never {
  revalidatePath("/", "layout");
  const [base, hash] = url.split("#");
  redirect(`${base}${base.includes("?") ? "&" : "?"}${k}=${encodeURIComponent(msg)}${hash ? `#${hash}` : ""}`);
}
async function soGestor() {
  const u = await usuarioAtual();
  if (u.perfil.papel !== "gestor") redirect("/");
  return u;
}

/** O gestor registra um pagamento feito (parcial, completo ou antecipado). Opcional: manda o que faltar do mês para outro mês. */
export async function registrarPagamento(f: FormData) {
  const { perfil } = await soGestor();
  const criador = t(f, "criador");
  const volta = t(f, "volta") || "/gestor/pagamentos";
  const valor = centavos(t(f, "valor"));
  const chave = t(f, "chave");
  const adiarPara = t(f, "adiar_para");
  const mesAtual = mesDe(hojeBrasil());
  const admin = supabaseAdmin();
  const fin = (await financeiroDe(admin, [criador])).get(criador);
  if (!fin || fin.semTabela) voltar(volta, "erro", "Falta rodar o comando 0027 no banco para registrar pagamentos.");
  if (valor < 0) voltar(volta, "erro", "Valor inválido.");
  if (valor === 0 && !adiarPara) voltar(volta, "erro", "Digite o valor pago agora.");
  if (valor > fin!.resumo.saldoCentavos) voltar(volta, "erro", `Esse valor passa do que ele tem a receber (${formatarReais(fin!.resumo.saldoCentavos)}). Confira para não pagar duas vezes.`);
  if (adiarPara && (!mesValido(adiarPara) || adiarPara <= mesAtual)) voltar(volta, "erro", "Escolha um mês depois deste para o restante.");
  const { data: cr } = await admin.from("perfis").select("nome").eq("id", criador).maybeSingle();
  const nome = cr?.nome?.split(" ")[0] ?? "criador";

  if (valor > 0) {
    const { error } = await admin.from("lancamentos_pagamento").insert({ criador_id: criador, valor_centavos: valor, mes_pagamento: mesAtual, observacao: t(f, "observacao").slice(0, 300), registrado_por: perfil.id, chave: chave || null });
    if (error) voltar(volta, error.code === "23505" ? "ok" : "erro", error.code === "23505" ? "Esse pagamento já estava registrado (não foi duplicado)." : "Não consegui registrar. Tente de novo.");
    const adiantado = valor > fin!.resumo.aPagarAgoraCentavos ? valor - fin!.resumo.aPagarAgoraCentavos : 0;
    await anotar(admin, criador, adiantado ? "Pagamento com antecipação" : "Pagamento registrado", `${formatarReais(valor)} pago${adiantado ? ` (${formatarReais(adiantado)} adiantado dos próximos meses)` : ""}${t(f, "observacao") ? ` · ${t(f, "observacao").slice(0, 300)}` : ""}`, valor, perfil.id);
  }

  let adiado = 0;
  if (adiarPara) {
    const depois = (await financeiroDe(admin, [criador])).get(criador)!;
    // o que está vencido ou vence este mês e ainda falta
    const meses = [...new Set(depois.parcelas.filter((p) => p.mesPagamento <= mesAtual && p.restanteCentavos > 0).map((p) => p.mesPagamento))];
    for (const m of meses) {
      const { manter, novas } = adiarRestante(depois.parcelas, m, adiarPara);
      for (const k of manter) await admin.from("parcelas").update({ valor_centavos: k.valorCentavos, percentual: k.percentual }).eq("id", k.id);
      if (novas.length) await admin.from("parcelas").insert(novas.map((n) => ({ criador_id: criador, mes_referencia: n.mesReferencia, mes_pagamento: n.mesPagamento, tipo: n.tipo, valor_centavos: n.valorCentavos, percentual: n.percentual })));
      adiado += novas.reduce((a, n) => a + n.valorCentavos, 0);
    }
    if (adiado) await anotar(admin, criador, "Restante adiado", `${formatarReais(adiado)} que faltava pagar foi para ${nomeMes(adiarPara).toLowerCase()}`, adiado, perfil.id);
  }

  if (valor > 0) await notificar(criador, { tipo: "pagamento", titulo: `Pagamento recebido: ${formatarReais(valor)} 💸`, texto: adiado ? `Restante (${formatarReais(adiado)}) em ${nomeMes(adiarPara).split(" ")[0].toLowerCase()}.` : "Veja os detalhes em Pagamentos.", link: "/pagamentos", chave: `lanc:${chave || Date.now()}` }, admin).catch(() => undefined);
  else if (adiado) await notificar(criador, { tipo: "pagamento", titulo: "Pagamento reprogramado 📅", texto: `${formatarReais(adiado)} em ${nomeMes(adiarPara).split(" ")[0].toLowerCase()}.`, link: "/pagamentos", chave: `adiado:${Date.now()}` }, admin).catch(() => undefined);
  voltar(volta, "ok", `${valor ? `Pagamento de ${formatarReais(valor)} para ${nome} registrado.` : ""}${adiado ? ` ${formatarReais(adiado)} ficou para ${nomeMes(adiarPara).toLowerCase()}.` : ""}`.trim());
}

/** Desfaz um pagamento registrado por engano (fica anotado no histórico). */
export async function desfazerPagamento(f: FormData) {
  const { perfil } = await soGestor();
  const volta = t(f, "volta") || "/gestor/pagamentos";
  const admin = supabaseAdmin();
  const { data: l } = await admin.from("lancamentos_pagamento").delete().eq("id", t(f, "id")).select("criador_id, valor_centavos, pago_em").maybeSingle();
  if (!l) voltar(volta, "erro", "Pagamento não encontrado.");
  await anotar(admin, l!.criador_id, "Pagamento desfeito", `${formatarReais(Number(l!.valor_centavos))} de ${new Date(l!.pago_em).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })} foi apagado (registrado por engano)`, -Number(l!.valor_centavos), perfil.id);
  voltar(volta, "ok", "Pagamento desfeito. O valor voltou a aparecer como a pagar.");
}

/** Configuração da defasagem (vale para os meses fechados daqui para frente). */
export async function salvarConfigPagamento(f: FormData) {
  const { perfil } = await soGestor();
  const n = (k: string, min: number, max: number) => Math.min(max, Math.max(min, Math.floor(Number(t(f, k)) || 0)));
  const novo = { defasagem_base: n("defasagem_base", 0, 12), defasagem_bonus: n("defasagem_bonus", 0, 12), dia_vencimento: n("dia_vencimento", 1, 28) };
  const admin = supabaseAdmin();
  const { error } = await admin.from("config_pagamento").upsert({ id: 1, ...novo, atualizado_em: new Date().toISOString() });
  if (error) voltar("/gestor/pagamentos#config", "erro", "Não consegui salvar. Falta rodar o comando 0027 no banco?");
  await anotar(admin, null, "Configuração alterada", `Base ${novo.defasagem_base} ${novo.defasagem_base === 1 ? "mês" : "meses"} depois, bônus ${novo.defasagem_bonus} ${novo.defasagem_bonus === 1 ? "mês" : "meses"} depois, em dia até o dia ${novo.dia_vencimento}`, null, perfil.id);
  voltar("/gestor/pagamentos#config", "ok", "Configuração salva. Vale para os próximos meses fechados.");
}
