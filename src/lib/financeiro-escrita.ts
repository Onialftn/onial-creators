import "server-only";
import { nomeMes } from "@/lib/datas";
import { lerConfig } from "@/lib/financeiro";
import { formatarReais } from "@/lib/pagamento";
import { planejarParcelas, reajustar, type Parcela } from "@/lib/parcelas";
import type { supabaseAdmin } from "@/lib/supabase/server";

type Admin = ReturnType<typeof supabaseAdmin>;

/** Anota uma mudança no dinheiro (histórico financeiro). */
export async function anotar(admin: Admin, criador: string | null, acao: string, detalhe: string, valor: number | null, por: string) {
  await admin.from("historico_financeiro").insert({ criador_id: criador, acao, detalhe, valor_centavos: valor, feito_por: por });
}

/**
 * Cria (ou atualiza, ao recalcular) as parcelas de um mês fechado. Chamado pelo "Fechar mês".
 * Ao recalcular, as parcelas ficam nos mesmos meses e só o valor muda; o que já foi pago continua descontado.
 */
export async function gerarParcelasDoMes(admin: Admin, criador: string, mes: string, baseCentavos: number, bonusCentavos: number, por: string): Promise<string> {
  const { data: existentes, error } = await admin.from("parcelas").select("id, mes_referencia, mes_pagamento, tipo, valor_centavos, percentual").eq("criador_id", criador).eq("mes_referencia", mes);
  if (error) return " (As parcelas não foram criadas: falta rodar o comando 0027 no banco.)";
  if (!existentes?.length) {
    const plano = planejarParcelas(mes, baseCentavos, bonusCentavos, await lerConfig(admin));
    await admin.from("parcelas").insert(plano.map((p) => ({ criador_id: criador, mes_referencia: p.mesReferencia, mes_pagamento: p.mesPagamento, tipo: p.tipo, valor_centavos: p.valorCentavos, percentual: p.percentual })));
    await anotar(admin, criador, "Mês fechado", `${nomeMes(mes)}: base ${formatarReais(baseCentavos)}, bônus ${formatarReais(bonusCentavos)} → ${plano.map((p) => `${p.tipo === "base" ? "base" : "bônus"} ${formatarReais(p.valorCentavos)} em ${nomeMes(p.mesPagamento).toLowerCase()}`).join(", ")}`, baseCentavos + bonusCentavos, por);
    return "";
  }
  const atuais: Parcela[] = existentes.map((p) => ({ id: p.id, mesReferencia: p.mes_referencia, mesPagamento: p.mes_pagamento, tipo: p.tipo, valorCentavos: Number(p.valor_centavos), percentual: Number(p.percentual) }));
  const novas = reajustar(atuais, baseCentavos, bonusCentavos);
  const mudou = novas.filter((n) => atuais.find((a) => a.id === n.id)!.valorCentavos !== n.valorCentavos);
  for (const n of mudou) await admin.from("parcelas").update({ valor_centavos: n.valorCentavos }).eq("id", n.id);
  // tipo que não existia antes (ex.: bônus apareceu depois)
  for (const tipo of ["base", "bonus"] as const) {
    const valor = tipo === "base" ? baseCentavos : bonusCentavos;
    if (!atuais.some((a) => a.tipo === tipo) && valor > 0) {
      const p = planejarParcelas(mes, tipo === "base" ? valor : 0, tipo === "bonus" ? valor : 0, await lerConfig(admin)).filter((x) => x.tipo === tipo);
      await admin.from("parcelas").insert(p.map((x) => ({ criador_id: criador, mes_referencia: mes, mes_pagamento: x.mesPagamento, tipo, valor_centavos: x.valorCentavos, percentual: x.percentual })));
    }
  }
  const antes = atuais.reduce((a, p) => a + p.valorCentavos, 0);
  if (antes !== baseCentavos + bonusCentavos) await anotar(admin, criador, "Mês recalculado", `${nomeMes(mes)}: de ${formatarReais(antes)} para ${formatarReais(baseCentavos + bonusCentavos)}`, baseCentavos + bonusCentavos, por);
  return "";
}

