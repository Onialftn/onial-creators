import Link from "next/link";
import { Abas, Grupo } from "@/components/Abas";
import { AvisoAtualizacao, COR_POSICAO, Cabecalho, TituloCard } from "@/components/Blocos";
import { CapaVideo } from "@/components/CapaVideo";
import { COR_PLATAFORMA, Icone, LogoPlataforma, NOME_PLATAFORMA } from "@/components/Icone";
import { PLATAFORMAS, historicoDoAno, resumoDoMes, topVideos, ultimaColeta, usuarioAtual, type Plataforma } from "@/lib/dados";
import { diasNoMes, hojeBrasil, mesAnterior, mesDe, nomeMes } from "@/lib/datas";
import { PASSO_META, formatarNumero, formatarReais } from "@/lib/pagamento";

export default async function Metas({ searchParams }: { searchParams: Promise<{ ano?: string; todos?: string }> }) {
  const { sb, perfil } = await usuarioAtual();
  const mes = mesDe(hojeBrasil());
  const anoAtual = Number(mes.slice(0, 4));
  const q = await searchParams;
  const pedido = Number(q.ano);
  const ano = pedido >= 2000 && pedido <= anoAtual ? pedido : anoAtual;
  const [r, anterior, top, ultima, hist] = await Promise.all([
    resumoDoMes(sb, perfil.id, mes),
    resumoDoMes(sb, perfil.id, mesAnterior(mes)),
    topVideos(sb, perfil.id, mes, 50),
    ultimaColeta(sb, perfil.id),
    historicoDoAno(sb, perfil.id, ano),
  ]);
  const diaHoje = Number(r.hoje.slice(8));
  const restam = Math.max(1, diasNoMes(mes) - diaHoje + 1);
  // meta progressiva: o anel mostra o caminho da última meta batida até a próxima
  const base = r.metaBatida ?? 0;
  const pct = r.meta ? Math.min(1, Math.max(0, (r.views - base) / Math.max(1, r.meta - base))) : 0;
  const degraus = r.metaBatida !== null ? Array.from({ length: Math.max(4, (r.meta ?? 0) / PASSO_META + 1) }, (_, i) => (i + 1) * PASSO_META) : [];
  const porDia = r.meta ? Math.max(0, Math.ceil((r.meta - r.views) / restam)) : 0;
  const projecao = Math.round((r.views / Math.max(1, diaHoje)) * diasNoMes(mes));
  const C = 2 * Math.PI * 70;
  const viral = top.slice(0, 3);

  return (
    <>
      <Cabecalho icone="target" titulo="Metas de views" sub={`Seus números de TikTok, YouTube e Instagram em ${nomeMes(mes).toLowerCase()}, até hoje (dia ${diaHoje}).`} />
      <AvisoAtualizacao ultima={ultima} />

      <Abas abas={[{ id: "resumo", rotulo: "Resumo", icone: "target" }, { id: "videos", rotulo: "Vídeos do mês", icone: "video" }, { id: "historico", rotulo: "Histórico", icone: "stats" }]}>
      <Grupo>
      <section className="card flex flex-wrap items-center gap-7">
        <div className="relative flex-none" style={{ width: 180, height: 180 }}>
          <svg width="180" height="180" viewBox="0 0 180 180" aria-hidden="true">
            <circle cx="90" cy="90" r="70" fill="none" stroke="var(--track)" strokeWidth="14" />
            <circle cx="90" cy="90" r="70" fill="none" stroke="var(--gold)" strokeWidth="14" strokeLinecap="round" strokeDasharray={C} strokeDashoffset={C * (1 - pct)} transform="rotate(-90 90 90)" />
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            <div className="num" style={{ fontSize: 40, color: "var(--strong)", lineHeight: 1 }}>{r.meta ? `${Math.round(pct * 100)}%` : "—"}</div>
            <div style={{ color: "var(--muted)", fontSize: 12, marginTop: 4 }}>{r.metaBatida !== null ? "da próxima meta" : "da meta"}</div>
          </div>
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-4" style={{ flexBasis: 300 }}>
          <div>
            <div className="label">{r.metaBatida !== null ? `Meta progressiva de ${nomeMes(mes).split(" ")[0]}${r.metaBatida ? ` · ${formatarNumero(r.metaBatida)} batida ✅` : ""}` : `Meta de ${nomeMes(mes).split(" ")[0]}`}</div>
            <div className="num" style={{ fontSize: 40, color: "var(--strong)", lineHeight: 1.1, marginTop: 4 }}>
              {formatarNumero(r.views)} <span style={{ fontSize: 22, color: "var(--muted)" }}>/ {r.meta ? formatarNumero(r.meta) : "sem meta"} views</span>
            </div>
          </div>
          <div className="grid gap-2.5" style={{ gridTemplateColumns: "repeat(auto-fit,minmax(150px,1fr))" }}>
            {[
              ["Faltam", r.meta ? formatarNumero(Math.max(0, r.meta - r.views)) : "—", "var(--strong)"],
              ["Por dia até o fim do mês", r.meta ? formatarNumero(porDia) : "—", "var(--ouro-texto)"],
              ["Projeção no ritmo atual", formatarNumero(projecao), "var(--ok)"],
              r.metaBatida !== null
                ? ["Bônus garantido / na próxima", `${formatarReais(r.pagamento.bonusMetaCentavos)} → ${formatarReais(Math.round((r.meta ?? 0) / 10))}`, "var(--ok)"]
                : ["Bônus ao bater a meta", r.meta ? formatarReais(Math.round(r.meta / 10)) : "—", "var(--ok)"],
            ].map(([l, v, c]) => (
              <div key={l} className="tile"><div style={{ fontSize: 12, color: "var(--muted)" }}>{l}</div><div className="num" style={{ fontSize: 24, color: c, marginTop: 2 }}>{v}</div></div>
            ))}
          </div>
          {degraus.length > 0 && (
            <div className="flex flex-wrap items-center gap-2" aria-label="Degraus da meta progressiva">
              {degraus.map((d) => {
                const feito = r.views >= d;
                const atual = d === r.meta;
                return (
                  <span key={d} className="num" style={{ padding: "4px 10px", borderRadius: 999, fontSize: 14, border: `1px solid ${feito ? "var(--ok)" : atual ? "var(--ouro)" : "var(--line)"}`, background: feito ? "color-mix(in srgb, var(--ok) 14%, transparent)" : "transparent", color: feito ? "var(--ok)" : atual ? "var(--ouro-texto)" : "var(--muted)" }}>
                    {feito ? "✓ " : atual ? "🎯 " : ""}{d / 1000} mil · {formatarReais(Math.round(d / 10))}
                  </span>
                );
              })}
              <span style={{ fontSize: 12, color: "var(--muted)" }}>A cada meta batida, a próxima sobe 200 mil. Vale a maior batida.</span>
            </div>
          )}
        </div>
      </section>

      <section className="flex flex-wrap gap-4">
        {PLATAFORMAS.map((p: Plataforma) => {
          const v = r.viewsPorPlataforma[p];
          const va = anterior.viewsPorPlataforma[p];
          const delta = va ? Math.round(((v - va) / va) * 100) : null;
          const vids = top.filter((t) => t.plataforma === p);
          const maior = vids[0]?.views ?? 0;
          return (
            <div key={p} className="card flex min-w-0 flex-col gap-4" style={{ flex: "1 1 260px" }}>
              <div className="flex items-center gap-3">
                <LogoPlataforma p={p} tamanho={40} />
                <div className="flex-1"><div style={{ color: "var(--strong)", fontWeight: 600, fontSize: 16 }}>{NOME_PLATAFORMA[p]}</div><div style={{ color: "var(--muted)", fontSize: 12 }}>{r.views ? Math.round((v / r.views) * 100) : 0}% das suas views</div></div>
                {delta !== null && <span className={delta >= 0 ? "pill-ok" : "pill-warn"}><Icone nome={delta >= 0 ? "up" : "down"} tamanho={12} />{delta >= 0 ? "+" : ""}{delta}%</span>}
              </div>
              <div className="num" style={{ fontSize: 34, color: "var(--strong)", lineHeight: 1 }}>{formatarNumero(v)}</div>
              <div className="bar"><span style={{ width: `${r.views ? (v / r.views) * 100 : 0}%`, background: COR_PLATAFORMA[p] }} /></div>
              <div className="grid grid-cols-3 gap-2">
                {[["Vídeos", String(vids.length)], ["Média/vídeo", vids.length ? formatarNumero(Math.round(v / vids.length)) : "—"], ["Maior vídeo", maior ? formatarNumero(maior) : "—"]].map(([l, val]) => (
                  <div key={l}><div style={{ fontSize: 11, letterSpacing: 0.8, color: "var(--muted)", textTransform: "uppercase" }}>{l}</div><div className="num" style={{ fontSize: 18, color: "var(--text2)", marginTop: 2 }}>{val}</div></div>
                ))}
              </div>
              <div style={{ color: "var(--muted)", fontSize: 12 }}>{formatarReais(Math.round(v / 2))} brutos{delta !== null ? " · selo mostra a variação vs. mês passado" : ""}</div>
            </div>
          );
        })}
      </section>
      </Grupo>

      <Grupo>
      <section className="flex flex-col gap-4">
        <TituloCard icone="zap">Vídeos mais virais do mês</TituloCard>
        {viral.length === 0 ? (
          <p style={{ color: "var(--muted)", margin: 0 }}>Assim que seus vídeos tiverem views neste mês, os maiores de cada plataforma aparecem aqui.</p>
        ) : (
          <div className="overflow-x-auto">
            <div className="grid gap-3.5" style={{ gridTemplateColumns: "repeat(3,minmax(0,1fr))", minWidth: 600 }}>
              {viral.map((v, i) => (
                <a key={v.id} href={v.url ?? undefined} target="_blank" rel="noreferrer" className="card flex min-w-0 flex-col gap-3" style={{ padding: 14, ...(i === 0 ? { borderColor: "var(--ouro)", boxShadow: "0 0 30px color-mix(in srgb, var(--ouro) 25%, transparent)" } : {}) }}>
                  <div className="relative overflow-hidden" style={{ aspectRatio: "4/5", borderRadius: 6, background: "linear-gradient(160deg,#2A2208,#0A0A0A 75%)" }}>
                    {v.capa && <CapaVideo src={v.capa} alt={`Capa de ${v.titulo || "vídeo"}`} />}
                    <span className="absolute inset-0" style={{ background: "linear-gradient(180deg,rgba(0,0,0,.45) 0,transparent 28%,transparent 60%,rgba(0,0,0,.8) 100%)" }} />
                    {i === 0 ? (
                      <span className="pill absolute" style={{ left: 10, top: 10, background: "var(--ouro)", color: "#0A0A0A", fontSize: 11 }}><Icone nome="crown" tamanho={12} />MAIS VIRAL DO MÊS</span>
                    ) : (
                      <span className="pill absolute" style={{ left: 10, top: 10, background: "rgba(10,10,10,.75)", color: "#fff", fontSize: 11 }}>{i + 1}º MAIS VIRAL</span>
                    )}
                    <span className="absolute" style={{ right: 10, top: 10 }}><LogoPlataforma p={v.plataforma} tamanho={30} /></span>
                    <span className="num absolute" style={{ left: 10, bottom: 8, fontSize: 26, color: "#fff" }}>{formatarNumero(v.views)} <span style={{ fontSize: 14, opacity: 0.8 }}>views</span></span>
                  </div>
                  <div style={{ color: "var(--strong)", fontWeight: 600, lineHeight: 1.3 }}>{v.titulo || "Vídeo sem título"}</div>
                  <div style={{ color: "var(--muted)", fontSize: 12 }}>{NOME_PLATAFORMA[v.plataforma]} · postado em {v.postado_em.slice(8)}/{v.postado_em.slice(5, 7)}</div>
                </a>
              ))}
            </div>
          </div>
        )}
      </section>

      <section className="card">
        <TituloCard icone="trophy">Top vídeos do mês</TituloCard>
        <div className="overflow-x-auto" style={{ marginTop: 14 }}>
          <table className="table" style={{ minWidth: 560 }}>
            <thead><tr><th scope="col">#</th><th scope="col">VÍDEO</th><th scope="col">PLATAFORMA</th><th scope="col">VIEWS NO MÊS</th><th scope="col">POSTADO</th></tr></thead>
            <tbody>
              {top.slice(0, 6).map((t, i) => (
                <tr key={t.id}>
                  <td className="num" style={{ fontSize: 18, color: COR_POSICAO[i] ?? "var(--muted)" }}>{i + 1}</td>
                  <td style={{ color: "var(--strong)", fontWeight: 600 }}>{t.url ? <a href={t.url} target="_blank" rel="noreferrer">{t.titulo || "Vídeo sem título"}</a> : t.titulo || "Vídeo sem título"}</td>
                  <td><span className="flex items-center gap-2"><LogoPlataforma p={t.plataforma} tamanho={24} />{NOME_PLATAFORMA[t.plataforma]}</span></td>
                  <td className="num" style={{ fontSize: 17, color: "var(--strong)" }}>{formatarNumero(t.views)}</td>
                  <td style={{ color: "var(--muted)" }}>{t.postado_em.slice(8)}/{t.postado_em.slice(5, 7)}</td>
                </tr>
              ))}
              {top.length === 0 && <tr><td colSpan={5} style={{ color: "var(--muted)" }}>Nenhum vídeo com views neste mês ainda.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
      </Grupo>

      <HistoricoAno ano={ano} anoAtual={anoAtual} mesAtual={mes} hist={hist} todos={q.todos === "1"} />
      </Abas>
    </>
  );
}

function HistoricoAno({ ano, anoAtual, mesAtual, hist, todos }: { ano: number; anoAtual: number; mesAtual: string; hist: Awaited<ReturnType<typeof historicoDoAno>>; todos: boolean }) {
  const meses = hist.meses.filter((m) => m.mes <= mesAtual);
    // do mês atual para os anteriores; mostra os 3 mais recentes e os outros aparecem embaixo ao expandir
  const recentes = [...meses].reverse();
  const escondidos = todos ? 0 : Math.max(0, recentes.length - 3);
  const visiveis = todos ? recentes : recentes.slice(0, 3);
  const maior = Math.max(1, ...meses.map((m) => m.total));
  const soma = (f: (m: (typeof meses)[number]) => number) => meses.reduce((a, m) => a + f(m), 0);
  const seta = (alvo: number, rotulo: string, ativo: boolean) =>
    ativo ? <Link href={`/metas?ano=${alvo}#historico`} className="btn-line" style={{ minHeight: 34, padding: "0 12px" }} aria-label={`Ver ${alvo}`}>{rotulo}</Link>
      : <span className="btn-line" aria-disabled="true" style={{ minHeight: 34, padding: "0 12px", opacity: 0.35 }}>{rotulo}</span>;
  return (
    <section id="historico" className="card flex flex-col gap-4">
      <TituloCard icone="stats" direita={
        <span className="flex items-center gap-2">
          {seta(ano - 1, "‹", ano > hist.primeiroAno)}
          <span className="num" style={{ fontSize: 20, color: "var(--strong)", minWidth: 52, textAlign: "center" }}>{ano}</span>
          {seta(ano + 1, "›", ano < anoAtual)}
        </span>
      }>Views de cada mês</TituloCard>
      <div className="overflow-x-auto">
        <table className="table" style={{ minWidth: 720 }}>
          <thead>
            <tr><th scope="col">MÊS</th>{PLATAFORMAS.map((p) => <th key={p} scope="col">{NOME_PLATAFORMA[p].toUpperCase()}</th>)}<th scope="col">TOTAL</th><th scope="col">META</th><th scope="col">STATUS</th></tr>
          </thead>
          <tbody>
            {visiveis.map((m) => {
              const atual = m.mes === mesAtual;
              const bateu = m.meta !== null && m.total >= m.meta;
              return (
                <tr key={m.mes} style={atual ? { background: "var(--tint)" } : undefined}>
                  <td style={{ color: "var(--strong)", fontWeight: 600, whiteSpace: "nowrap" }}>{nomeMes(m.mes).split(" ")[0]}</td>
                  {PLATAFORMAS.map((p) => <td key={p} className="num" style={{ fontSize: 16, color: m.por[p] ? "var(--text2)" : "var(--muted)" }}>{m.por[p] ? formatarNumero(m.por[p]) : "—"}</td>)}
                  <td style={{ minWidth: 170 }}>
                    <div className="num" style={{ fontSize: 17, color: "var(--strong)" }}>{m.total ? formatarNumero(m.total) : "—"}</div>
                    <div className="bar" style={{ height: 5, marginTop: 4 }}><span style={{ width: `${(m.total / maior) * 100}%`, background: "var(--gold)" }} /></div>
                  </td>
                  <td className="num" style={{ fontSize: 16, color: "var(--muted)" }}>{m.meta ? formatarNumero(m.meta) : "—"}</td>
                  <td>{atual ? <span className="pill-tint">Em andamento</span> : m.meta === null ? <span style={{ color: "var(--muted)" }}>Sem meta</span> : bateu ? <span className="pill-ok"><Icone nome="check" tamanho={12} />Bateu</span> : <span className="pill-warn">Não bateu</span>}</td>
                </tr>
              );
            })}
            {meses.length > 0 && (
              <tr>
                <td style={{ color: "var(--accent-text)", fontWeight: 700 }}>TOTAL {ano}</td>
                {PLATAFORMAS.map((p) => <td key={p} className="num" style={{ fontSize: 16, color: "var(--strong)" }}>{formatarNumero(soma((m) => m.por[p]))}</td>)}
                <td className="num" style={{ fontSize: 19, color: "var(--ouro-texto)" }}>{formatarNumero(soma((m) => m.total))}</td>
                <td colSpan={2} style={{ color: "var(--muted)", fontSize: 13 }}>{meses.filter((m) => m.mes !== mesAtual && m.meta !== null && m.total >= m.meta).length} meta(s) batida(s)</td>
              </tr>
            )}
          </tbody>
        </table>
        {escondidos > 0 && (
          <Link href={`/metas?ano=${ano}&todos=1#historico`} className="flex items-center justify-center gap-2" style={{ minHeight: 40, marginTop: 8, borderRadius: 8, border: "1px dashed var(--line2)", color: "var(--accent-text)", fontWeight: 600, fontSize: 14 }}>Ver os outros {escondidos} {escondidos === 1 ? "mês" : "meses"} de {ano} ▾</Link>
        )}
        {todos && meses.length > 3 && (
          <Link href={`/metas?ano=${ano}#historico`} className="flex items-center justify-center gap-2" style={{ minHeight: 40, marginTop: 8, borderRadius: 8, border: "1px dashed var(--line2)", color: "var(--accent-text)", fontWeight: 600, fontSize: 14 }}>Mostrar só os últimos 3 meses ▴</Link>
        )}
      </div>
      <p style={{ margin: 0, color: "var(--muted)", fontSize: 12 }}>O YouTube entrega o histórico desde janeiro. TikTok e Instagram só informam o total dos vídeos, então o histórico deles começa no dia em que a conta foi conectada (ou nas views lançadas pelo gestor).</p>
    </section>
  );
}
