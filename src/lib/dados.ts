import "server-only";
import { redirect } from "next/navigation";
import { cache } from "react";
import { supabaseServidor } from "@/lib/supabase/server";
import { BONUS_META_CENTAVOS_POR_MIL, INICIO_CONSTANCIA, PASSO_META, REPOSICAO_MARCADA_DESDE, metaEhProgressiva, metaProgressiva, aPartirDoInicio, calcularConstancia, calcularPagamento, prazoParaRepor, situacaoDasFaltas, sobraParaRepor, fimDaSemana as fimDaSemanaDe, inicioDaSemana as inicioDaSemanaDe, type DiaPostagem, type Reposicao, type SituacaoFalta } from "@/lib/pagamento";
import { postagensPorDia, type VideoPostado } from "@/lib/postagens";
import { diaDaSemana, hojeBrasil, intervalo, mesDe, primeiroDia, ultimoDia } from "@/lib/datas";

export type Plataforma = "tiktok" | "youtube" | "instagram";
export const PLATAFORMAS: Plataforma[] = ["tiktok", "youtube", "instagram"];

export interface Perfil {
  id: string;
  nome: string;
  papel: "criador" | "gestor";
  foto_url: string | null;
  canal_youtube: string | null;
}

/** Quem está logado. Sem sessão, volta para o login. (cache: layout e página reaproveitam a mesma consulta) */
export const usuarioAtual = cache(async function usuarioAtual() {
  const sb = await supabaseServidor();
  const {
    data: { user },
  } = await sb.auth.getUser();
  if (!user) redirect("/login");
  const { data: perfil } = await sb.from("perfis").select("id, nome, papel, foto_url, canal_youtube, desligado_em").eq("id", user.id).single();
  if (!perfil) redirect("/login");
  // tirado da equipe: perde o acesso
  if (perfil.papel === "criador" && perfil.desligado_em) redirect("/auth/sair");
  return { sb, user, perfil: perfil as Perfil };
});

export type StatusDia = "postado" | "reposto" | "nao_postado" | "a_repor" | "folga" | "hoje" | "a_postar";
export interface DiaCalendario {
  data: string;
  status: StatusDia;
  postagens: number;
  /** dia marcado para postar o vídeo que repõe uma falta (regra nova) */
  reposicao?: boolean;
}

/** Falta do mês na regra nova (reposição com data marcada). */
export interface FaltaParaRepor {
  falta: string;
  /** último dia que dá para marcar/repor */
  prazo: string;
  situacao: SituacaoFalta;
  /** dia marcado (se já marcou) */
  dia: string | null;
}

export interface ResumoMes {
  mes: string;
  hoje: string;
  views: number;
  viewsPorPlataforma: Record<Plataforma, number>;
  /** meta a perseguir agora (na meta progressiva: a próxima) */
  meta: number | null;
  /** meta progressiva: maior meta já batida no mês (0 = nenhuma); null = mês com meta individual */
  metaBatida: number | null;
  faltas: number;
  aRepor: number;
  /** faltas do mês na regra nova, com a situação de cada uma */
  faltasParaRepor: FaltaParaRepor[];
  diasAgendados: number;
  /** quantos dias de postagem por semana o gestor definiu (3 a 5) */
  diasPorSemana: number;
  diasCumpridos: number;
  calendario: DiaCalendario[];
  pagamento: ReturnType<typeof calcularPagamento>;
  /** total se as views chegarem à meta */
  totalSeBaterMeta: number | null;
  /** quanto o total de views do mês subiu desde a última anotação de um dia anterior (null = ainda sem anotação) */
  viewsDesdeOntem: number | null;
  /** quanto o ganho bruto subiu desde ontem (diferença entre os dois saldos, em centavos) */
  centavosDesdeOntem: number | null;
}

type SB = Awaited<ReturnType<typeof supabaseServidor>>;

/** Tudo o que a dashboard e as abas precisam de um criador num mês. */
export async function resumoDoMes(sb: SB, criadorId: string, mes: string): Promise<ResumoMes> {
  const hoje = hojeBrasil();
  const ini = primeiroDia(mes);
  const fim = ultimoDia(mes);
  const semIni = inicioDaSemanaDe(ini);
  const semFim = fimDaSemanaDe(fim);

  const [views, meta, agenda, dias, videos, ontem, ajudas, extras, extrasNaSemana, repos, quem] = await Promise.all([
    // soma pronta no banco (a leitura direta de views_diarias corta em 1.000 linhas)
    sb.from("ranking_mensal").select("plataforma, views").eq("criador_id", criadorId).eq("mes", mes),
    sb.from("metas").select("meta_views").eq("criador_id", criadorId).eq("mes", mes).maybeSingle(),
    sb.from("agenda_postagem").select("dia_semana").eq("criador_id", criadorId),
    sb.from("dias_postagem").select("dia, postagens").eq("criador_id", criadorId).gte("dia", semIni).lte("dia", semFim),
    sb.from("videos").select("plataforma, postado_em, id_externo, titulo").eq("criador_id", criadorId).gte("postado_em", semIni).lte("postado_em", semFim).limit(1000),
    sb.from("saldos_diarios").select("mes, views_mes").eq("criador_id", criadorId).lt("dia", hoje).order("dia", { ascending: false }).limit(1).maybeSingle(),
    // Gravações: gravações em que ajudou, confirmadas por quem pediu, no mês da gravação
    sb.from("ajudas").select("pedido_id, pedidos_ajuda!inner(dia, status)", { count: "exact", head: true }).eq("ajudante_id", criadorId).eq("presente", true)
      .eq("pedidos_ajuda.status", "feito").gte("pedidos_ajuda.dia", ini).lte("pedidos_ajuda.dia", fim),
    // vídeos extras aprovados pelo gestor neste mês
    sb.from("entregas_extra").select("extras!inner(*)").eq("criador_id", criadorId).eq("status", "aprovado").eq("mes", mes),
    // vídeos extras postados (enviados ou aprovados) em cada dia: não contam como reposição de falta
    sb.from("entregas_extra").select("status, extras!inner(prazo)").eq("criador_id", criadorId).in("status", ["enviado", "aprovado"]).gte("extras.prazo", semIni).lte("extras.prazo", semFim),
    // dias marcados para repor faltas (regra nova)
    sb.from("reposicoes").select("falta, dia").eq("criador_id", criadorId).gte("falta", semIni).lte("falta", semFim),
    // o gestor pode zerar as faltas de um criador: elas passam a contar a partir de uma data
    sb.from("perfis").select("contar_faltas_desde").eq("id", criadorId).maybeSingle(),
  ]);
  const desde = quem.data?.contar_faltas_desde ? String(quem.data.contar_faltas_desde) : null;
  const inicioFaltas = desde && desde > INICIO_CONSTANCIA ? desde : INICIO_CONSTANCIA;
  const reposicoes: Reposicao[] = (repos.data ?? []).map((r) => ({ falta: String(r.falta), dia: String(r.dia) }));
  const extrasPorDia = new Map<string, number>();
  for (const e of (extrasNaSemana.data ?? []) as unknown as { extras: { prazo: string } | { prazo: string }[] }[]) {
    for (const x of Array.isArray(e.extras) ? e.extras : [e.extras]) if (x?.prazo) extrasPorDia.set(x.prazo, (extrasPorDia.get(x.prazo) ?? 0) + 1);
  }
  // extras pagos no Pix já são pagos na hora: não entram no total do mês
  type ExtraValor = { valor_centavos: number; pix?: boolean };
  const extrasCentavos = ((extras.data ?? []) as unknown as { extras: ExtraValor | ExtraValor[] }[])
    .flatMap((e) => (Array.isArray(e.extras) ? e.extras : [e.extras]))
    .filter((x) => x && !x.pix)
    .reduce((a, x) => a + Number(x.valor_centavos), 0);

  const viewsPorPlataforma: Record<Plataforma, number> = { tiktok: 0, youtube: 0, instagram: 0 };
  for (const r of views.data ?? []) viewsPorPlataforma[r.plataforma as Plataforma] += Number(r.views);
  const total = viewsPorPlataforma.tiktok + viewsPorPlataforma.youtube + viewsPorPlataforma.instagram;

  const agendados = new Set((agenda.data ?? []).map((r) => r.dia_semana as number));
  // automático pelas redes; o registro manual do gestor continua valendo (fica o maior)
  const postagens = postagensPorDia((videos.data ?? []) as VideoPostado[]);
  for (const r of dias.data ?? []) postagens.set(r.dia as string, Math.max(postagens.get(r.dia as string) ?? 0, r.postagens as number));
  // faltas só contam a partir de INICIO_CONSTANCIA (antes disso nenhum dia é obrigatório)
  const lista: DiaPostagem[] = aPartirDoInicio(intervalo(semIni, semFim).map((data) => ({
    data,
    agendado: agendados.has(diaDaSemana(data)),
    postagens: postagens.get(data) ?? 0,
    extras: Math.min(extrasPorDia.get(data) ?? 0, postagens.get(data) ?? 0),
  })), inicioFaltas);
  const constancia = calcularConstancia(lista, hoje, mes, reposicoes);
  const situacao = situacaoDasFaltas(lista, reposicoes, hoje);
  const diaMarcado = new Map(reposicoes.map((r) => [r.falta, r.dia]));

  // regra antiga (antes de REPOSICAO_MARCADA_DESDE): em cada semana, postagens extras cobrem os dias perdidos, do mais antigo ao mais novo
  const extrasPorSemana = new Map<string, number>();
  for (const d of lista.filter((x) => x.data < REPOSICAO_MARCADA_DESDE)) {
    const k = inicioDaSemanaDe(d.data);
    extrasPorSemana.set(k, (extrasPorSemana.get(k) ?? 0) + sobraParaRepor(d));
  }
  const statusDe = new Map<string, StatusDia>();
  for (const d of lista) {
    let status: StatusDia;
    if (!d.agendado) status = d.postagens > 0 ? "postado" : "folga";
    else if (d.postagens > 0) status = "postado";
    else if (d.data === hoje) status = "hoje";
    else if (d.data > hoje) status = "a_postar";
    else if (d.data >= REPOSICAO_MARCADA_DESDE) {
      // regra nova: reposição com data marcada
      const s = situacao.get(d.data);
      status = s === "reposta" ? "reposto" : s === "perdida" ? "nao_postado" : "a_repor";
    } else {
      const k = inicioDaSemanaDe(d.data);
      const extras = extrasPorSemana.get(k) ?? 0;
      if (extras > 0) {
        extrasPorSemana.set(k, extras - 1);
        status = "reposto";
      } else status = fimDaSemanaDe(d.data) < hoje ? "nao_postado" : "a_repor";
    }
    statusDe.set(d.data, status);
  }
  const calendario: DiaCalendario[] = intervalo(ini, fim).map((data) => ({
    data,
    status: statusDe.get(data)!,
    postagens: postagens.get(data) ?? 0,
    reposicao: reposicoes.some((r) => r.dia === data && situacao.get(r.falta) !== "perdida"),
  }));
  const faltasParaRepor: FaltaParaRepor[] = [...situacao.entries()]
    .filter(([f]) => f >= ini && f <= fim)
    .map(([falta, s]) => ({ falta, prazo: prazoParaRepor(falta), situacao: s, dia: diaMarcado.get(falta) ?? null }));

  const doMes = lista.filter((d) => d.data >= ini && d.data <= fim && d.agendado);
  const diasCumpridos = doMes.filter((d) => { const st = statusDe.get(d.data); return st === "postado" || st === "reposto"; }).length;
  // a partir de dez/2026: meta progressiva para todos (200 mil, 400 mil...); antes: a meta individual do gestor
  const prog = metaEhProgressiva(mes) ? metaProgressiva(total) : null;
  const metaViews = prog ? prog.proxima : meta.data ? Number(meta.data.meta_views) : null;
  const pagamento = calcularPagamento(total, prog ? prog.batida || PASSO_META : metaViews, constancia.faltas, ajudas.count ?? 0, extrasCentavos);
  // "Desde ontem" = saldo de agora − saldo anotado no dia anterior (no mês novo, o anterior conta como zero)
  const desdeOntem = () => {
    if (mes !== mesDe(hoje) || !ontem.data) return { viewsDesdeOntem: null, centavosDesdeOntem: null };
    const antes = ontem.data.mes === mes ? Number(ontem.data.views_mes) : 0;
    return { viewsDesdeOntem: Math.max(0, total - antes), centavosDesdeOntem: Math.max(0, pagamento.brutoCentavos - calcularPagamento(antes, null, 0).brutoCentavos) };
  };
  const totalSeBaterMeta = metaViews
    ? pagamento.brutoCentavos + pagamento.constanciaCentavos + Math.round((metaViews * BONUS_META_CENTAVOS_POR_MIL) / 1000) + pagamento.bonusAjudaCentavos + pagamento.bonusExtraCentavos
    : null;

  return {
    mes,
    hoje,
    views: total,
    viewsPorPlataforma,
    meta: metaViews,
    metaBatida: prog ? prog.batida : null,
    faltas: constancia.faltas,
    aRepor: constancia.aRepor,
    faltasParaRepor,
    diasAgendados: doMes.length,
    diasPorSemana: agendados.size,
    diasCumpridos,
    calendario,
    pagamento,
    totalSeBaterMeta,
    // mês novo: a anotação anterior é do mês passado, então conta do zero
    ...desdeOntem(),
  };
}

export interface LinhaRanking {
  criadorId: string;
  nome: string;
  foto: string | null;
  views: number;
  porPlataforma: Record<Plataforma, number>;
}

/** Ranking do mês: só views. */
export async function rankingDoMes(sb: SB, mes: string): Promise<LinhaRanking[]> {
  const { data } = await sb.from("ranking_mensal").select("criador_id, nome, foto_url, plataforma, views").eq("mes", mes);
  const mapa = new Map<string, LinhaRanking>();
  for (const r of data ?? []) {
    const id = r.criador_id as string;
    if (!mapa.has(id)) mapa.set(id, { criadorId: id, nome: r.nome as string, foto: r.foto_url as string | null, views: 0, porPlataforma: { tiktok: 0, youtube: 0, instagram: 0 } });
    const l = mapa.get(id)!;
    l.porPlataforma[r.plataforma as Plataforma] += Number(r.views);
    l.views += Number(r.views);
  }
  // criadores sem views ainda aparecem com zero
  const { data: perfis } = await sb.from("perfis").select("id, nome, foto_url, desligado_em").eq("papel", "criador");
  // quem saiu da equipe some do ranking a partir do mês em que saiu
  for (const p of perfis ?? []) if (p.desligado_em && String(p.desligado_em).slice(0, 7) <= mes) mapa.delete(p.id);
  for (const p of perfis ?? []) {
    if (p.desligado_em && String(p.desligado_em).slice(0, 7) <= mes) continue;
    if (!mapa.has(p.id)) mapa.set(p.id, { criadorId: p.id, nome: p.nome, foto: p.foto_url, views: 0, porPlataforma: { tiktok: 0, youtube: 0, instagram: 0 } });
  }
  return [...mapa.values()].sort((a, b) => b.views - a.views);
}

export interface VideoTop {
  id: string;
  /** capa do vídeo (por enquanto só YouTube) */
  capa: string | null;
  titulo: string;
  url: string | null;
  plataforma: Plataforma;
  postado_em: string;
  views: number;
  /** id do vídeo na rede (para buscar a capa) */
  idExterno?: string | null;
}

/** Vídeos de um criador com mais views ganhas no mês. */
/** id_externo do registro que guarda as views dos vídeos fora do top 200 do dia (YouTube) */
export const OUTROS_VIDEOS = "__outros__";

export async function topVideos(sb: SB, criadorId: string, mes: string, limite = 6): Promise<VideoTop[]> {
  // lê em páginas de 1.000 (limite do banco por consulta)
  const data: unknown[] = [];
  for (let de = 0; ; de += 1000) {
    const { data: pagina } = await sb
      .from("views_diarias")
      .select("video_id, views, videos!views_diarias_video_id_fkey(titulo, url, plataforma, postado_em, id_externo)") // nome da ligação: desde a trava da migração 0025 há duas ligações com videos
      .eq("criador_id", criadorId)
      .gte("dia", primeiroDia(mes))
      .lte("dia", ultimoDia(mes))
      .order("dia")
      .order("video_id")
      .range(de, de + 999);
    data.push(...(pagina ?? []));
    if (!pagina || pagina.length < 1000) break;
  }
  const mapa = new Map<string, VideoTop>();
  for (const r of data as { video_id: string; views: number; videos: { titulo: string; url: string | null; plataforma: Plataforma; postado_em: string; id_externo: string | null } | null }[]) {
    if (!r.videos || r.videos.id_externo?.startsWith(OUTROS_VIDEOS)) continue;
    if (!mapa.has(r.video_id)) mapa.set(r.video_id, { id: r.video_id, capa: r.videos.plataforma === "youtube" && r.videos.id_externo ? `https://i.ytimg.com/vi/${r.videos.id_externo}/oardefault.jpg` : null, titulo: r.videos.titulo, url: r.videos.url, plataforma: r.videos.plataforma, postado_em: r.videos.postado_em, views: 0, idExterno: r.videos.id_externo });
    mapa.get(r.video_id)!.views += Number(r.views);
  }
  return [...mapa.values()].sort((a, b) => b.views - a.views).slice(0, limite);
}

export { mesDe };

/** Quando as views deste criador foram buscadas pela última vez (qualquer rede conectada). */
export async function ultimaColeta(sb: SB, criadorId: string): Promise<string | null> {
  const { data } = await sb.from("contas_plataforma").select("ultima_coleta").eq("criador_id", criadorId).not("ultima_coleta", "is", null).order("ultima_coleta", { ascending: false }).limit(1).maybeSingle();
  return (data?.ultima_coleta as string | undefined) ?? null;
}

export interface MesHistorico { mes: string; por: Record<Plataforma, number>; total: number; meta: number | null }

/** Views de cada mês de um ano (por rede) e a meta de cada mês. */
export async function historicoDoAno(sb: SB, criadorId: string, ano: number): Promise<{ meses: MesHistorico[]; primeiroAno: number }> {
  const [views, metas, primeiro] = await Promise.all([
    sb.from("ranking_mensal").select("mes, plataforma, views").eq("criador_id", criadorId).gte("mes", `${ano}-01`).lte("mes", `${ano}-12`),
    sb.from("metas").select("mes, meta_views").eq("criador_id", criadorId).gte("mes", `${ano}-01`).lte("mes", `${ano}-12`),
    sb.from("ranking_mensal").select("mes").eq("criador_id", criadorId).order("mes").limit(1).maybeSingle(),
  ]);
  const meta = new Map((metas.data ?? []).map((m) => [m.mes as string, Number(m.meta_views)]));
  const meses: MesHistorico[] = Array.from({ length: 12 }, (_, i) => {
    const mes = `${ano}-${String(i + 1).padStart(2, "0")}`;
    return { mes, por: { tiktok: 0, youtube: 0, instagram: 0 }, total: 0, meta: metaEhProgressiva(mes) ? null : meta.get(mes) ?? null };
  });
  for (const r of views.data ?? []) {
    const m = meses[Number(String(r.mes).slice(5)) - 1];
    m.por[r.plataforma as Plataforma] += Number(r.views);
    m.total += Number(r.views);
  }
  // meta progressiva: o mês mostra a maior meta batida (ou a primeira, 200 mil, se não bateu)
  for (const m of meses) if (metaEhProgressiva(m.mes)) m.meta = metaProgressiva(m.total).batida || PASSO_META;
  return { meses, primeiroAno: primeiro.data ? Number(String(primeiro.data.mes).slice(0, 4)) : ano };
}

export interface DiaViews {
  dia: string;
  por: Record<Plataforma, number>;
}

/** Views ganhas em cada dia do mês, por plataforma (todos os dias do mês, com zero onde não teve). */
export async function viewsPorDia(sb: SB, criadorId: string, mes: string): Promise<DiaViews[]> {
  const ini = primeiroDia(mes);
  const fim = ultimoDia(mes);
  const mapa = new Map<string, Record<Plataforma, number>>(intervalo(ini, fim).map((d) => [d, { tiktok: 0, youtube: 0, instagram: 0 }]));
  const somar = (linhas: { dia: string; plataforma: string; views: number | string }[]) => {
    for (const l of linhas) {
      const d = mapa.get(l.dia);
      if (d && l.plataforma in d) d[l.plataforma as Plataforma] += Number(l.views);
    }
  };
  // soma pronta no banco (migração 0024); sem ela, lê views_diarias em páginas de 1.000 linhas
  const pronta = await sb.from("views_por_dia").select("dia, plataforma, views").eq("criador_id", criadorId).gte("dia", ini).lte("dia", fim).limit(1000);
  if (!pronta.error) {
    somar(pronta.data ?? []);
  } else {
    for (let de = 0; de < 50_000; de += 1000) {
      const { data, error } = await sb.from("views_diarias").select("dia, plataforma, views").eq("criador_id", criadorId).gte("dia", ini).lte("dia", fim).order("video_id").order("dia").range(de, de + 999);
      if (error) break;
      somar(data ?? []);
      if (!data || data.length < 1000) break;
    }
  }
  return [...mapa].map(([dia, por]) => ({ dia, por }));
}
