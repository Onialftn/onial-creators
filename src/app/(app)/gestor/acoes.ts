"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { resumoDoMes, usuarioAtual } from "@/lib/dados";
import { supabaseAdmin } from "@/lib/supabase/server";
import { anotarSaldo, coletarTodas } from "@/lib/coleta/coletar";
import { MAPAS } from "@/lib/ia/mapas";
import { resolverCanal } from "@/lib/ideias";
import { gerarNotificacoes, notificar } from "@/lib/notificacoes";
import { formatarNumero, formatarReais } from "@/lib/pagamento";
import { nomeMes } from "@/lib/datas";
import { gerarParcelasDoMes } from "@/lib/financeiro-escrita";

async function gestor() {
  const ctx = await usuarioAtual();
  if (ctx.perfil.papel !== "gestor") throw new Error("Só o gestor pode fazer isso.");
  return ctx;
}
const texto = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const inteiro = (f: FormData, k: string) => Math.max(0, Math.floor(Number(texto(f, k).replace(/\D/g, "")) || 0));
function voltar(criadorId: string, aviso: string) {
  revalidatePath("/", "layout");
  redirect(`/gestor/criador/${criadorId}?ok=${encodeURIComponent(aviso)}`);
}

export async function criarCriador(f: FormData) {
  const { sb } = await gestor();
  const nome = texto(f, "nome");
  const email = texto(f, "email").toLowerCase();
  const senha = texto(f, "senha");
  if (!nome || !email || senha.length < 8) redirect(`/gestor/config?erro=${encodeURIComponent("Preencha nome, e-mail e uma senha com pelo menos 8 caracteres.")}`);
  const { data, error } = await supabaseAdmin().auth.admin.createUser({ email, password: senha, email_confirm: true, user_metadata: { nome } });
  if (error || !data.user) redirect(`/gestor/config?erro=${encodeURIComponent(error?.message.includes("already") ? "Esse e-mail já tem cadastro." : "Não consegui criar o criador. Tente de novo.")}`);
  const id = data.user!.id;
  await sb.from("perfis").update({ nome }).eq("id", id);
  // padrão: segunda a sexta
  await sb.from("agenda_postagem").insert([1, 2, 3, 4, 5].map((d) => ({ criador_id: id, dia_semana: d })));
  voltar(id, `${nome} cadastrado. Envie o e-mail e a senha para ele entrar.`);
}

/** Corrige o nome do criador (aparece no ranking, nas gravações e no painel). */
export async function renomearCriador(f: FormData) {
  const { sb } = await gestor();
  const criador = texto(f, "criador");
  const nome = texto(f, "nome").replace(/\s+/g, " ").slice(0, 60);
  if (nome.length < 2) voltar(criador, "Escreva o nome do criador.");
  await sb.from("perfis").update({ nome }).eq("id", criador).eq("papel", "criador");
  voltar(criador, `Nome alterado para ${nome}.`);
}

/**
 * Zera as views de TikTok ou Instagram de um criador e começa do total de hoje:
 * apaga as views por dia já gravadas e guarda o total atual de cada vídeo como ponto de partida.
 * Daqui pra frente só conta o que ele ganhar a mais.
 */
export async function zerarRede(f: FormData) {
  await gestor();
  const criador = texto(f, "criador");
  const rede = texto(f, "rede");
  if (rede !== "tiktok" && rede !== "instagram") voltar(criador, "Rede inválida.");
  if (texto(f, "confirma") !== "ZERAR") voltar(criador, "Para zerar, digite ZERAR no campo.");
  const admin = supabaseAdmin();
  const { error } = await admin.from("views_diarias").delete().eq("criador_id", criador).eq("plataforma", rede);
  if (error) voltar(criador, `Não consegui zerar: ${error.message}`);
  const { data: vids } = await admin.from("videos").select("views_total").eq("criador_id", criador).eq("plataforma", rede).limit(5000);
  const base = (vids ?? []).reduce((a, v) => a + (Number(v.views_total) || 0), 0);
  const nome = rede === "tiktok" ? "TikTok" : "Instagram";
  voltar(criador, `${nome} zerado. Ponto de partida: ${formatarNumero(base)} views (total de hoje). Só o que ganhar daqui pra frente conta.`);
}

/** Conta da própria Onial: não recebe pagamento (fica fora dos totais a pagar). */
export async function salvarRecebe(f: FormData) {
  const { sb } = await gestor();
  const criador = texto(f, "criador");
  const propria = f.get("propria") === "1";
  await sb.from("perfis").update({ recebe: !propria }).eq("id", criador);
  voltar(criador, propria ? "Marcada como conta da Onial: fica fora dos totais a pagar." : "Conta volta a receber pagamento.");
}

/**
 * Tirar da equipe: perde o acesso e some do ranking, das listas e dos avisos. Nada é apagado.
 * Meses a partir da data de saída não são fechados (não contam); o que já foi fechado continua a receber.
 */
export async function desligarCriador(f: FormData) {
  const { perfil } = await gestor();
  const criador = texto(f, "criador");
  const desde = texto(f, "desde");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(desde)) voltar(criador, "Escolha a data de saída.");
  if (texto(f, "confirma").toUpperCase() !== "SAIR") voltar(criador, "Para tirar da equipe, digite SAIR no campo.");
  const admin = supabaseAdmin();
  await admin.from("perfis").update({ desligado_em: desde }).eq("id", criador).eq("papel", "criador");
  await admin.auth.admin.updateUserById(criador, { ban_duration: "876000h" }).catch(() => undefined);
  await admin.from("push_inscricoes").delete().eq("criador_id", criador).then(() => undefined, () => undefined);
  await admin.from("historico_financeiro").insert({ criador_id: criador, acao: "Saiu da equipe", detalhe: `Fora da equipe desde ${desde.split("-").reverse().join("/")}. Meses a partir dessa data não contam.`, feito_por: perfil.id }).then(() => undefined, () => undefined);
  revalidatePath("/", "layout");
  redirect(`/gestor/criador/${criador}?ok=${encodeURIComponent("Tirado da equipe. Ele não entra mais no site; o que falta pagar continua em Pagamentos.")}`);
}

export async function reativarCriador(f: FormData) {
  const { perfil } = await gestor();
  const criador = texto(f, "criador");
  const admin = supabaseAdmin();
  await admin.from("perfis").update({ desligado_em: null }).eq("id", criador);
  await admin.auth.admin.updateUserById(criador, { ban_duration: "none" }).catch(() => undefined);
  await admin.from("historico_financeiro").insert({ criador_id: criador, acao: "Voltou para a equipe", detalhe: "Acesso liberado de novo.", feito_por: perfil.id }).then(() => undefined, () => undefined);
  voltar(criador, "Voltou para a equipe. Ele já pode entrar no site de novo.");
}

export async function salvarMeta(f: FormData) {
  const { sb } = await gestor();
  const criador = texto(f, "criador");
  const meta = inteiro(f, "meta");
  if (!meta) voltar(criador, "Digite a meta em views.");
  await sb.from("metas").upsert({ criador_id: criador, mes: texto(f, "mes"), meta_views: meta });
  voltar(criador, "Meta salva.");
}

export async function salvarAgenda(f: FormData) {
  const { sb } = await gestor();
  const criador = texto(f, "criador");
  const dias = f.getAll("dia").map(Number).filter((d) => d >= 1 && d <= 7);
  if (dias.length < 3 || dias.length > 5) voltar(criador, `Escolha de 3 a 5 dias de postagem (você marcou ${dias.length}).`);
  await sb.from("agenda_postagem").delete().eq("criador_id", criador);
  await sb.from("agenda_postagem").insert(dias.map((d) => ({ criador_id: criador, dia_semana: d })));
  voltar(criador, "Dias de postagem salvos.");
}

export async function registrarDia(f: FormData) {
  const { sb } = await gestor();
  const criador = texto(f, "criador");
  const dia = texto(f, "dia");
  await sb.from("dias_postagem").upsert({ criador_id: criador, dia, postagens: inteiro(f, "postagens") });
  voltar(criador, "Dia registrado.");
}

export async function lancarViews(f: FormData) {
  const { sb } = await gestor();
  const criador = texto(f, "criador");
  const plataforma = texto(f, "plataforma");
  const titulo = texto(f, "titulo");
  const url = texto(f, "url") || null;
  const postado = texto(f, "postado_em");
  const dia = texto(f, "dia");
  const views = inteiro(f, "views");
  if (!["tiktok", "youtube", "instagram"].includes(plataforma) || !titulo || !postado || !dia) voltar(criador, "Preencha plataforma, título, data de postagem e o dia das views.");
  // acha o vídeo pelo link (ou título) ou cria
  let videoId: string | null = null;
  // sempre da mesma rede: um link de outra rede gravava as views em cima de um vídeo do YouTube, por exemplo
  const busca = url
    ? await sb.from("videos").select("id").eq("criador_id", criador).eq("plataforma", plataforma).eq("url", url).limit(1).maybeSingle()
    : await sb.from("videos").select("id").eq("criador_id", criador).eq("plataforma", plataforma).eq("titulo", titulo).limit(1).maybeSingle();
  if (busca.data) videoId = busca.data.id;
  else {
    const novo = await sb.from("videos").insert({ criador_id: criador, plataforma, titulo, url, postado_em: postado, id_externo: url }).select("id").single();
    videoId = novo.data?.id ?? null;
  }
  if (!videoId) voltar(criador, "Não consegui salvar o vídeo. Confira os dados.");
  const { error } = await sb.from("views_diarias").upsert({ video_id: videoId, dia, criador_id: criador, plataforma, views });
  if (error) voltar(criador, `Não consegui lançar as views: ${error.message}`);
  await anotarSaldo(criador).catch(() => undefined);
  voltar(criador, "Views lançadas.");
}

export async function fecharMes(f: FormData) {
  const { sb, perfil } = await gestor();
  const criador = texto(f, "criador");
  const mes = texto(f, "mes");
  const { data: saida } = await sb.from("perfis").select("desligado_em").eq("id", criador).maybeSingle();
  if (saida?.desligado_em && mes >= String(saida.desligado_em).slice(0, 7)) voltar(criador, `Ele saiu da equipe em ${String(saida.desligado_em).split("-").reverse().join("/")}: esse mês não conta.`);
  const r = await resumoDoMes(sb, criador, mes);
  const p = r.pagamento;
  // o status do mês fica só como registro: quem diz o que foi pago são as parcelas e os pagamentos registrados
  const { data: antes } = await sb.from("pagamentos").select("status").eq("criador_id", criador).eq("mes", mes).maybeSingle();
  await sb.from("pagamentos").upsert(
    { criador_id: criador, mes, views: p.views, faltas: p.faltas, bruto_centavos: p.brutoCentavos, constancia_centavos: p.constanciaCentavos, bonus_meta_centavos: p.bonusMetaCentavos, bonus_ajuda_centavos: p.bonusAjudaCentavos, bonus_extra_centavos: p.bonusExtraCentavos, total_centavos: p.totalCentavos, status: antes?.status === "pago" ? "pago" : "em_aberto" },
    { onConflict: "criador_id,mes" },
  );
  const { data: quem } = await sb.from("perfis").select("recebe").eq("id", criador).maybeSingle();
  const aviso = quem?.recebe === false ? "" : await gerarParcelasDoMes(supabaseAdmin(), criador, mes, p.brutoCentavos, p.totalCentavos - p.brutoCentavos, perfil.id);
  await notificar(criador, { tipo: "pagamento", titulo: `${nomeMes(mes).split(" ")[0]} fechado`, texto: `Você recebe ${formatarReais(p.totalCentavos)}.`, link: "/pagamentos", chave: `fechado:${mes}:${p.totalCentavos}` }).catch(() => undefined);
  voltar(criador, `Mês fechado. As parcelas aparecem em Painel do gestor → Pagamentos.${aviso}`);
}

export async function marcarPago(f: FormData) {
  const { sb } = await gestor();
  const criador = texto(f, "criador");
  const { data: pg } = await sb.from("pagamentos").update({ status: "pago", pago_em: new Date().toISOString() }).eq("id", texto(f, "pagamento")).select("mes, total_centavos").maybeSingle();
  if (pg) await notificar(criador, { tipo: "pagamento", titulo: "Pagamento feito! 💸", texto: `${formatarReais(Number(pg.total_centavos))} de ${nomeMes(String(pg.mes)).split(" ")[0].toLowerCase()}.`, link: "/pagamentos", chave: `pago:${texto(f, "pagamento")}` }).catch(() => undefined);
  voltar(criador, "Pagamento marcado como pago.");
}

export async function coletarAgora() {
  await gestor();
  const r = await coletarTodas(true);
  const falhas = r.filter((x) => !x.ok).length;
  revalidatePath("/", "layout");
  redirect(`/gestor?ok=${encodeURIComponent(r.length === 0 ? "Nenhuma conta conectada ainda." : `Coleta feita em ${r.length} contas${falhas ? `, ${falhas} com problema` : ""}.`)}`);
}

export async function adicionarCanal(f: FormData) {
  const { sb } = await gestor();
  const mapa = MAPAS.find((m) => m.id === texto(f, "mapa"));
  const tema = mapa?.temas.find((t) => t === texto(f, "tema"));
  const volta = (k: "ok" | "erro", m: string) => { revalidatePath("/", "layout"); redirect(`/gestor/config?${k}=${encodeURIComponent(m)}#referencias`); };
  if (!mapa || !tema) volta("erro", "Escolha o mapa e o tema.");
  let canal: Awaited<ReturnType<typeof resolverCanal>>;
  try { canal = await resolverCanal(texto(f, "canal")); } catch (e) { return volta("erro", e instanceof Error ? e.message : "Não achei o canal."); }
  const { error } = await sb.from("canais_referencia").upsert({ mapa: mapa!.id, tema: tema!, ...canal }, { onConflict: "mapa,tema,canal_id" });
  volta(error ? "erro" : "ok", error ? "Não consegui salvar o canal." : `${canal.nome} adicionado em ${tema}.`);
}

export async function removerCanal(f: FormData) {
  const { sb } = await gestor();
  await sb.from("canais_referencia").delete().eq("id", texto(f, "id"));
  revalidatePath("/", "layout");
  redirect("/gestor/config?ok=Canal%20removido.#referencias");
}

/** Mapa de cada dia da semana (vale toda semana até o gestor trocar). */
export async function salvarMapasDia(f: FormData) {
  const { sb } = await gestor();
  const criador = texto(f, "criador");
  for (let d = 1; d <= 7; d++) {
    const mapa = texto(f, `mapa_${d}`);
    if (!mapa) await sb.from("mapa_dia").delete().eq("criador_id", criador).eq("dia_semana", d);
    else if (MAPAS.some((m) => m.id === mapa)) await sb.from("mapa_dia").upsert({ criador_id: criador, dia_semana: d, mapa });
  }
  voltar(criador, "Mapas salvos: valem toda semana até você trocar.");
}

export async function gerarAvisosAgora() {
  await gestor();
  const n = await gerarNotificacoes();
  revalidatePath("/", "layout");
  redirect(`/gestor/config?ok=${encodeURIComponent(n ? `${n} notificações conferidas (as que já existiam não se repetem).` : "Nenhuma notificação para hoje.")}`);
}
