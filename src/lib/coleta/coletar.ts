import "server-only";
import { hojeBrasil, intervalo, mesAnterior, mesDe, primeiroDia, somarDias } from "@/lib/datas";
import { supabaseAdmin } from "@/lib/supabase/server";
import { OUTROS_VIDEOS } from "@/lib/dados";
import { refazerOutrosInstagram, totalGuardado, viewsGanhas } from "./ganho";
import { notificar } from "@/lib/notificacoes";
import { REDE, type Rede, type Tokens } from "./redes";

type Admin = ReturnType<typeof supabaseAdmin>;

export async function tokensValidos(admin: Admin, contaId: string, rede: Rede): Promise<Tokens> {
  const { data: t } = await admin.from("tokens_plataforma").select("access_token, refresh_token, expira_em").eq("conta_id", contaId).single();
  if (!t?.access_token) throw new Error("Conta sem autorização: conecte de novo.");
  let tokens: Tokens = { access: t.access_token, refresh: t.refresh_token, expiraEm: t.expira_em ? new Date(t.expira_em) : null };
  // Instagram: token de 60 dias, renovado quando faltam menos de 10; os outros: quando faltam menos de 5 minutos
  const margem = rede === "instagram" ? 10 * 86_400_000 : 5 * 60_000;
  if (tokens.expiraEm && tokens.expiraEm.getTime() - Date.now() < margem) {
    tokens = await REDE[rede].renovar(tokens);
    await admin.from("tokens_plataforma").update({ access_token: tokens.access, refresh_token: tokens.refresh, expira_em: tokens.expiraEm?.toISOString() ?? null }).eq("conta_id", contaId);
  }
  return tokens;
}

/** Busca os vídeos e as views de uma conta conectada e grava as views ganhas por dia. */
/** completo = busca desde o 1º dia do mês passado (ao conectar e no botão do gestor). */
export async function coletarConta(contaId: string, completo = false) {
  const admin = supabaseAdmin();
  const { data: conta } = await admin.from("contas_plataforma").select("id, criador_id, plataforma").eq("id", contaId).single();
  if (!conta) throw new Error("Conta não encontrada");
  const rede = conta.plataforma as Rede;
  const criador = conta.criador_id as string;
  const hoje = hojeBrasil();
  const ontem = somarDias(hoje, -1);

  try {
    const tokens = await tokensValidos(admin, contaId, rede);
    const videos = await REDE[rede].videos(tokens);

    // vídeos que já temos
    const { data: existentes } = await admin.from("videos").select("id, id_externo, views_total, views_total_em, titulo").eq("criador_id", criador).eq("plataforma", rede);
    const porExterno = new Map((existentes ?? []).map((v) => [v.id_externo as string, { id: v.id, id_externo: v.id_externo, views_total: v.views_total, views_total_em: v.views_total_em }]));
    // YouTube: se o criador trocou o nome do vídeo depois de postar, atualiza (ex.: "Extra 2" → título de verdade).
    // TikTok e Instagram já atualizam o nome junto com as views, mais abaixo.
    if (rede === "youtube") {
      const nomeAtual = new Map((existentes ?? []).map((v) => [v.id_externo as string, { id: v.id as string, titulo: v.titulo as string }]));
      for (const v of videos) {
        const reg = nomeAtual.get(v.idExterno);
        if (reg && v.titulo && reg.titulo !== v.titulo) await admin.from("videos").update({ titulo: v.titulo }).eq("id", reg.id);
      }
    }
    const novos = videos.filter((v) => !porExterno.has(v.idExterno));
    if (novos.length) {
      const { data: inseridos } = await admin
        .from("videos")
        .insert(novos.map((v) => ({ criador_id: criador, plataforma: rede, id_externo: v.idExterno, titulo: v.titulo, url: v.url, postado_em: v.postadoEm })))
        .select("id, id_externo, views_total, views_total_em");
      for (const v of inseridos ?? []) porExterno.set(v.id_externo as string, { ...v, views_total_em: null });
    }

    let linhas = 0;
    const outros = `${OUTROS_VIDEOS}${criador}`; // registro "Outros vídeos" (id único por criador)
    async function idOutros(postado: string) {
      if (!porExterno.has(outros)) {
        const { data: v } = await admin.from("videos").insert({ criador_id: criador, plataforma: rede, id_externo: outros, titulo: rede === "instagram" ? "Outros conteúdos do perfil" : "Outros vídeos do canal", url: null, postado_em: postado }).select("id, id_externo, views_total, views_total_em").single();
        if (v) porExterno.set(outros, v);
      }
      return porExterno.get(outros)?.id as string | undefined;
    }
    if (rede === "youtube") {
      // O YouTube Analytics entrega as views por dia, com 1 a 3 dias de atraso: relê sempre os últimos 4 dias.
      // Ao conectar, no botão do gestor ou na primeira coleta, busca desde o 1º dia do mês passado;
      // se ficou dias sem coletar, recupera desde o último dia gravado.
      const { data: ultimo } = await admin.from("views_diarias").select("dia").eq("criador_id", criador).eq("plataforma", rede).order("dia", { ascending: false }).limit(1).maybeSingle();
      const padrao = somarDias(hoje, -4);
      const inicio = ultimo && !completo ? [somarDias(String(ultimo.dia), -3), padrao].sort()[0] : primeiroDia(mesAnterior(mesDe(hoje)));
      const dias = intervalo(inicio, ontem);
      // 6 dias por vez, para ser rápido sem estourar o limite da API
      const mapas: Map<string, number>[] = [];
      for (let i = 0; i < dias.length; i += 6) mapas.push(...(await Promise.all(dias.slice(i, i + 6).map((d) => REDE.youtube.viewsDoDia(tokens, d)))));
      // A lista por vídeo só traz os 200 mais vistos do dia; o resto do total do canal vai para "Outros vídeos do canal".
      const totais = dias.length ? await REDE.youtube.totalPorDia(tokens, dias[0], dias[dias.length - 1]) : new Map<string, number>();

      // Histórico do ano (aba Metas de views): antes disso, só o total do canal por dia, desde 1º de janeiro.
      // Preenche apenas os dias anteriores ao primeiro dia já gravado, para nunca contar duas vezes.
      if (completo) {
        const { data: primeiro } = await admin.from("views_diarias").select("dia").eq("criador_id", criador).eq("plataforma", rede).order("dia").limit(1).maybeSingle();
        const limite = [primeiro ? String(primeiro.dia) : inicio, inicio].sort()[0];
        const janeiro = `${hoje.slice(0, 4)}-01-01`;
        if (janeiro < limite) {
          const antigos = await REDE.youtube.totalPorDia(tokens, janeiro, somarDias(limite, -1));
          if (antigos.size) {
            const id = await idOutros(janeiro);
            const rows = [...antigos.entries()].filter(([, n]) => n > 0).map(([dia, views]) => ({ video_id: id, dia, criador_id: criador, plataforma: rede, views }));
            if (id && rows.length) await admin.from("views_diarias").upsert(rows);
            linhas += rows.length;
          }
        }
      }
      // vídeos com views que não estão entre os 200 mais recentes: busca título e data real de postagem
      const semCadastro = [...new Set(mapas.flatMap((m) => [...m.keys()]))].filter((id) => !porExterno.has(id));
      const { data: genericos } = await admin.from("videos").select("id, id_externo").eq("criador_id", criador).eq("plataforma", rede).eq("titulo", "Vídeo do YouTube").limit(200);
      const info = await REDE.youtube.detalhes(tokens, [...semCadastro, ...(genericos ?? []).map((g) => String(g.id_externo))]).catch(() => new Map<string, { titulo: string; postadoEm: string }>());
      for (const g of genericos ?? []) {
        const d = info.get(String(g.id_externo));
        if (d) await admin.from("videos").update({ titulo: d.titulo, postado_em: d.postadoEm }).eq("id", g.id);
      }
      if (semCadastro.length) {
        const primeiroDia = new Map<string, string>();
        mapas.forEach((m, i) => m.forEach((_, id) => { if (!primeiroDia.has(id)) primeiroDia.set(id, dias[i]); }));
        const { data: ins } = await admin
          .from("videos")
          .insert(semCadastro.map((id) => ({ criador_id: criador, plataforma: rede, id_externo: id, titulo: info.get(id)?.titulo ?? "Vídeo do YouTube", url: `https://www.youtube.com/shorts/${id}`, postado_em: info.get(id)?.postadoEm ?? primeiroDia.get(id)! })))
          .select("id, id_externo, views_total, views_total_em");
        for (const v of ins ?? []) porExterno.set(v.id_externo as string, v);
      }
      for (let i = 0; i < dias.length; i++) {
        const dia = dias[i];
        const mapa = mapas[i];
        const resto = (totais.get(dia) ?? 0) - [...mapa.values()].reduce((a, b) => a + b, 0);
        if (resto > 0) { await idOutros(dias[0]); mapa.set(outros, resto); }
        const rows = [...mapa.entries()].map(([id, views]) => ({ video_id: porExterno.get(id)!.id, dia, criador_id: criador, plataforma: rede, views }));
        if (rows.length) await admin.from("views_diarias").upsert(rows);
        linhas += rows.length;
      }
    } else {
      // TikTok e Instagram: só o total. O ganho desde a última coleta vai para o dia de ontem.
      const { data: jaGravado } = await admin.from("views_diarias").select("video_id, views").eq("criador_id", criador).eq("plataforma", rede).eq("dia", ontem);
      const deOntem = new Map((jaGravado ?? []).map((r) => [r.video_id as string, Number(r.views)]));
      for (const v of videos) {
        const reg = porExterno.get(v.idExterno);
        if (!reg || v.viewsTotal === undefined) continue;
        const anterior = reg.views_total_em ? Number(reg.views_total) : null;
        const ganho = viewsGanhas(anterior, v.viewsTotal, v.postadoEm, ontem);
        if (ganho > 0) {
          await admin.from("views_diarias").upsert({ video_id: reg.id, dia: ontem, criador_id: criador, plataforma: rede, views: (deOntem.get(reg.id) ?? 0) + ganho });
          linhas++;
        }
        // o total guardado nunca desce: em 08/11/2026 o TikTok devolveu 0 para vários vídeos antigos e,
        // no dia seguinte, o total inteiro (636 mil views) foi contado de novo como ganho
        await admin.from("videos").update({ views_total: totalGuardado(anterior, v.viewsTotal), views_total_em: new Date().toISOString(), titulo: v.titulo, url: v.url }).eq("id", reg.id);
      }

      if (rede === "instagram") {
        // O Instagram também informa as views da conta inteira. Com isso:
        // - ao conectar (completo): dias sem nada gravado (antes de conectar) recebem o total do dia em "Outros conteúdos";
        // - ontem: "Outros conteúdos" = total da conta no mês − reels do mês − outros já gravados no mês (outrosInstagram).
        //   A conta é no mês acumulado para não contar a mais (os reels são medidos das 06:00 às 06:00 e a conta, por dia).
        const inicio = primeiroDia(mesAnterior(mesDe(hoje)));
        const iniMes = primeiroDia(mesDe(ontem));
        const { data: gravados } = await admin.from("views_diarias").select("dia, video_id, views").eq("criador_id", criador).eq("plataforma", rede).gte("dia", inicio).lte("dia", ontem).limit(5000);
        const idO = porExterno.get(outros)?.id;
        const temDia = new Set((gravados ?? []).map((g) => String(g.dia)));
        const rows: { video_id: string; dia: string; criador_id: string; plataforma: Rede; views: number }[] = [];

        const vazios = completo ? intervalo(inicio, somarDias(ontem, -1)).filter((d) => !temDia.has(d)) : [];
        const totais: number[] = [];
        for (let i = 0; i < vazios.length; i += 6) totais.push(...(await Promise.all(vazios.slice(i, i + 6).map((d) => REDE.instagram.viewsDoDia(tokens, d).catch(() => -1)))));
        for (let i = 0; i < vazios.length; i++) {
          if (totais[i] <= 0) continue;
          const id = await idOutros(inicio);
          if (id) rows.push({ video_id: id, dia: vazios[i], criador_id: criador, plataforma: rede, views: totais[i] });
        }

        let contaMes: number;
        try { contaMes = await REDE.instagram.viewsPeriodo(tokens, iniMes, ontem); }
        catch (e) { throw new Error(`Views da conta do Instagram: ${e instanceof Error ? e.message : String(e)}`); }
        const doMes = (gravados ?? []).filter((g) => String(g.dia) >= iniMes);
        const reelsMes = doMes.filter((g) => g.video_id !== idO).reduce((a, g) => a + Number(g.views), 0);
        // "Outros conteúdos" já gravados no mês antes de ontem (inclui os dias que acabaram de ser preenchidos acima)
        const antes = new Map<string, number>();
        for (const g of doMes) if (g.video_id === idO && String(g.dia) < ontem) antes.set(String(g.dia), Number(g.views));
        for (const r of rows) if (r.dia >= iniMes && r.dia < ontem) antes.set(r.dia, r.views);
        const refeito = refazerOutrosInstagram(contaMes, reelsMes, [...antes.entries()].map(([dia, views]) => ({ dia, views })));
        const jaTinha = doMes.some((g) => g.video_id === idO && String(g.dia) === ontem);
        if (refeito.ontem > 0 || jaTinha || refeito.corrigir.length) {
          const id = await idOutros(inicio);
          if (id) {
            if (refeito.ontem > 0 || jaTinha) rows.push({ video_id: id, dia: ontem, criador_id: criador, plataforma: rede, views: refeito.ontem });
            for (const c of refeito.corrigir) {
              const r = rows.find((x) => x.dia === c.dia);
              if (r) r.views = c.views;
              else rows.push({ video_id: id, dia: c.dia, criador_id: criador, plataforma: rede, views: c.views });
            }
          }
        }
        if (rows.length) await admin.from("views_diarias").upsert(rows);
        linhas += rows.length;
      }
    }

    await admin.from("contas_plataforma").update({ ultima_coleta: new Date().toISOString(), erro: null }).eq("id", contaId);
    return { rede, videos: videos.length, linhas };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await admin.from("contas_plataforma").update({ erro: msg.slice(0, 500) }).eq("id", contaId);
    const nome = { youtube: "YouTube", tiktok: "TikTok", instagram: "Instagram" }[rede];
    await notificar(criador, { tipo: "rede", titulo: `Reconecte seu ${nome} ⚠️`, texto: "Toque para conectar de novo.", link: "/redes", chave: `rede:${contaId}:${hoje}` }, admin).catch(() => undefined);
    throw e;
  }
}

/** Coleta todas as contas conectadas (uma de cada vez). */
export async function coletarTodas(completo = false) {
  const admin = supabaseAdmin();
  // quem saiu da equipe não tem mais as views buscadas
  const { data: fora } = await admin.from("perfis").select("id").not("desligado_em", "is", null);
  const saiu = new Set((fora ?? []).map((p) => p.id as string));
  const { data: todasContas } = await admin.from("contas_plataforma").select("id, criador_id");
  const contas = (todasContas ?? []).filter((c) => !saiu.has(c.criador_id as string));
  const resultado: { conta: string; ok: boolean; detalhe: string }[] = [];
  for (const c of contas ?? []) {
    try {
      const r = await coletarConta(c.id, completo);
      resultado.push({ conta: c.id, ok: true, detalhe: `${r.rede}: ${r.videos} vídeos, ${r.linhas} registros` });
    } catch (e) {
      resultado.push({ conta: c.id, ok: false, detalhe: e instanceof Error ? e.message : String(e) });
    }
  }
  for (const id of new Set((contas ?? []).map((c) => c.criador_id as string))) await anotarSaldo(id).catch(() => undefined);
  return resultado;
}

/**
 * Anota o total de views do mês do criador (a última anotação do dia vale).
 * O "Desde ontem" da Dashboard é a diferença entre o total de agora e o anotado no dia anterior,
 * então views atrasadas do YouTube entram uma vez só, no dia em que chegam.
 */
export async function anotarSaldo(criadorId: string) {
  const admin = supabaseAdmin();
  const hoje = hojeBrasil();
  const mes = mesDe(hoje);
  const { data } = await admin.from("ranking_mensal").select("views").eq("criador_id", criadorId).eq("mes", mes);
  const views = (data ?? []).reduce((a, r) => a + Number(r.views), 0);
  await admin.from("saldos_diarios").upsert({ criador_id: criadorId, dia: hoje, mes, views_mes: views, atualizado_em: new Date().toISOString() });
}

/**
 * Atualização rápida: só procura vídeos NOVOS da conta e cadastra (marca o dia de postagem na hora).
 * Não mexe nas views: o ganho de views continua sendo calculado na coleta das 06:00.
 */
export async function sincronizarVideos(contaId: string): Promise<number> {
  const admin = supabaseAdmin();
  const { data: conta } = await admin.from("contas_plataforma").select("id, criador_id, plataforma").eq("id", contaId).single();
  if (!conta) return 0;
  const rede = conta.plataforma as Rede;
  const tokens = await tokensValidos(admin, contaId, rede);
  const videos = await REDE[rede].videos(tokens);
  const { data: existentes } = await admin.from("videos").select("id_externo").eq("criador_id", conta.criador_id).eq("plataforma", rede);
  const tem = new Set((existentes ?? []).map((v) => v.id_externo as string));
  const novos = videos.filter((v) => !tem.has(v.idExterno));
  if (novos.length) await admin.from("videos").insert(novos.map((v) => ({ criador_id: conta.criador_id, plataforma: rede, id_externo: v.idExterno, titulo: v.titulo, url: v.url, postado_em: v.postadoEm })));
  return novos.length;
}
