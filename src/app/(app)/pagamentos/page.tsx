import { Cabecalho, TituloCard } from "@/components/Blocos";
import { Situacao, situacaoDoMes } from "@/components/Parcelas";
import { resumoDoMes, usuarioAtual } from "@/lib/dados";
import { hojeBrasil, mesAnterior, mesDe, nomeMes } from "@/lib/datas";
import { financeiroDe, lerConfig } from "@/lib/financeiro";
import { formatarNumero, formatarReais } from "@/lib/pagamento";
import { planejarParcelas, type ParcelaPlano } from "@/lib/parcelas";

const quando = (iso: string) => new Date(iso).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "America/Sao_Paulo" });

export default async function Pagamentos() {
  const { sb, perfil } = await usuarioAtual();
  const mes = mesDe(hojeBrasil());
  const antes = mesAnterior(mes);
  const cfg = await lerConfig(sb);
  const [{ data }, atual, fins] = await Promise.all([
    sb.from("pagamentos").select("*").eq("criador_id", perfil.id).order("mes", { ascending: false }),
    resumoDoMes(sb, perfil.id, mes),
    financeiroDe(sb, [perfil.id], cfg),
  ]);
  const fin = fins.get(perfil.id)!;
  const fechados = (data ?? []).filter((p) => p.mes !== mes);
  const anteriorFechado = fechados.some((p) => p.mes === antes);
  const resumoAntes = anteriorFechado ? null : await resumoDoMes(sb, perfil.id, antes);

  // meses ainda não fechados pelo gestor: previsão de quando cada parte vai ser paga
  const estimadas: (ParcelaPlano & { estimativa: true })[] = [
    ...(resumoAntes && resumoAntes.pagamento.totalCentavos > 0 ? planejarParcelas(antes, resumoAntes.pagamento.brutoCentavos, resumoAntes.pagamento.totalCentavos - resumoAntes.pagamento.brutoCentavos, cfg) : []),
    ...planejarParcelas(mes, atual.pagamento.brutoCentavos, atual.pagamento.totalCentavos - atual.pagamento.brutoCentavos, cfg),
  ].filter((p) => p.valorCentavos > 0).map((p) => ({ ...p, estimativa: true as const }));
  const estimadoTotal = estimadas.reduce((a, p) => a + p.valorCentavos, 0);

  const futuros = [...new Set([...fin.parcelas.filter((p) => p.restanteCentavos > 0 || p.mesPagamento >= mes).map((p) => p.mesPagamento), ...estimadas.map((p) => p.mesPagamento)])].sort().slice(0, 8);
  const proximo = futuros.find((m) => fin.parcelas.some((p) => p.mesPagamento === m && p.restanteCentavos > 0)) ?? futuros[0];
  const valorDoMes = (m: string) => fin.parcelas.filter((p) => p.mesPagamento === m).reduce((a, p) => a + p.restanteCentavos, 0) + estimadas.filter((p) => p.mesPagamento === m).reduce((a, p) => a + p.valorCentavos, 0);

  const ganhos = atual.pagamento.brutoCentavos;
  const bonus = atual.pagamento.totalCentavos - ganhos;
  const indicadores = [
    { emoji: "💰", nome: "Ganhos do mês", valor: ganhos, sub: `${formatarNumero(atual.views)} views em ${nomeMes(mes).split(" ")[0].toLowerCase()}` },
    { emoji: "🎁", nome: "Bonificações", valor: bonus, sub: "constância, meta, gravações e extras do mês" },
    { emoji: "💳", nome: "Próximo pagamento", valor: proximo ? valorDoMes(proximo) : 0, sub: proximo ? `em ${nomeMes(proximo).toLowerCase()}` : "nada programado" },
    { emoji: "⏳", nome: "Saldo a receber", valor: fin.resumo.saldoCentavos + estimadoTotal, sub: estimadoTotal ? `${formatarReais(fin.resumo.saldoCentavos)} fechado + ${formatarReais(estimadoTotal)} estimado` : "tudo já fechado" },
    { emoji: "✅", nome: "Total recebido", valor: fin.resumo.totalRecebidoCentavos, sub: `${fin.lancamentos.length} ${fin.lancamentos.length === 1 ? "pagamento" : "pagamentos"}` },
  ];

  const statusDoMesTrabalhado = (m: string) => {
    const ps = fin.parcelas.filter((p) => p.mesReferencia === m);
    return ps.length ? situacaoDoMes(ps) : "aguardando";
  };

  return (
    <>
      <Cabecalho icone="wallet" titulo="Pagamentos" sub="As views de cada mês são pagas 2 meses depois e os bônus no mês seguinte (a Epic paga com atraso). Novembro/2026: metade das views em dezembro e metade em janeiro." />

      <div className="grid gap-3" style={{ gridTemplateColumns: "repeat(auto-fit,minmax(190px,1fr))" }}>
        {indicadores.map((k) => (
          <div key={k.nome} className="card" style={{ padding: 18 }}>
            <div style={{ fontSize: 13, color: "var(--muted)" }}>{k.emoji} {k.nome}</div>
            <div className="num" style={{ fontSize: 26, marginTop: 4, color: k.nome === "Total recebido" ? "var(--ok)" : "var(--strong)" }}>{formatarReais(k.valor)}</div>
            <div style={{ fontSize: 12, color: "var(--muted)" }}>{k.sub}</div>
          </div>
        ))}
      </div>

      <section className="card flex flex-col gap-3">
        <TituloCard icone="cal" direita={<span style={{ fontSize: 12 }}>📅 pagamentos futuros</span>}>Calendário financeiro</TituloCard>
        {futuros.length === 0 && <p style={{ margin: 0, color: "var(--muted)" }}>Nenhum pagamento programado.</p>}
        <div className="grid gap-3" style={{ gridTemplateColumns: "repeat(auto-fill,minmax(230px,1fr))" }}>
          {futuros.map((m) => {
            const reais = fin.parcelas.filter((p) => p.mesPagamento === m);
            const est = estimadas.filter((p) => p.mesPagamento === m);
            const total = reais.reduce((a, p) => a + p.valorCentavos, 0) + est.reduce((a, p) => a + p.valorCentavos, 0);
            return (
              <div key={m} className="tile flex flex-col gap-2" style={m === proximo ? { borderColor: "var(--ouro)" } : undefined}>
                <div className="flex items-center justify-between gap-2">
                  <b style={{ color: "var(--strong)" }}>{nomeMes(m)}</b>
                  {reais.length ? <Situacao s={situacaoDoMes(reais)} /> : <Situacao s="andamento" />}
                </div>
                <div className="num" style={{ fontSize: 24, color: "var(--strong)" }}>{formatarReais(total)}</div>
                <div className="flex flex-col gap-1" style={{ fontSize: 12 }}>
                  {reais.map((p) => (
                    <div key={p.id} className="flex justify-between gap-2" style={{ color: "var(--text2)" }}>
                      <span>{p.tipo === "base" ? "Views" : "Bônus"} de {nomeMes(p.mesReferencia).split(" ")[0].toLowerCase()}{p.tipo === "base" && p.percentual < 99.99 ? ` (${Math.round(p.percentual)}%)` : ""}</span>
                      <span>{formatarReais(p.valorCentavos)}{p.pagoCentavos > 0 && p.restanteCentavos > 0 ? ` · falta ${formatarReais(p.restanteCentavos)}` : ""}</span>
                    </div>
                  ))}
                  {est.map((p) => (
                    <div key={`${p.mesReferencia}-${p.tipo}-${p.mesPagamento}`} className="flex justify-between gap-2" style={{ color: "var(--muted)" }}>
                      <span>{p.tipo === "base" ? "Views" : "Bônus"} de {nomeMes(p.mesReferencia).split(" ")[0].toLowerCase()}{p.tipo === "base" && p.percentual < 99.99 ? ` (${Math.round(p.percentual)}%)` : ""} · estimativa</span>
                      <span>{formatarReais(p.valorCentavos)}</span>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
        <p style={{ margin: 0, fontSize: 12, color: "var(--muted)" }}>&quot;Estimativa&quot; = mês ainda não fechado pelo gestor: o valor muda conforme as views chegam. Em dia até o dia {cfg.diaVencimento} do mês do pagamento.</p>
      </section>

      <section className="card flex flex-col gap-3">
        <TituloCard icone="wallet">Extrato por mês trabalhado</TituloCard>
        <div className="overflow-x-auto">
          <table className="table" style={{ minWidth: 840 }}>
            <thead><tr>{["MÊS", "VIEWS", "BRUTO", "CONSTÂNCIA", "META", "AJUDA", "EXTRAS", "TOTAL", "SITUAÇÃO"].map((h) => <th key={h} scope="col">{h}</th>)}</tr></thead>
            <tbody>
              {[{ mes, views: atual.views, p: atual.pagamento, aberto: true }, ...fechados.map((x) => ({ mes: x.mes as string, views: Number(x.views), p: { brutoCentavos: Number(x.bruto_centavos), constanciaCentavos: Number(x.constancia_centavos), bonusMetaCentavos: Number(x.bonus_meta_centavos), bonusAjudaCentavos: Number(x.bonus_ajuda_centavos ?? 0), bonusExtraCentavos: Number(x.bonus_extra_centavos ?? 0), totalCentavos: Number(x.total_centavos) }, aberto: false }))].map((l) => (
                <tr key={l.mes} style={{ fontVariantNumeric: "tabular-nums" }}>
                  <td style={{ color: "var(--strong)", fontWeight: 600, whiteSpace: "nowrap" }}>{nomeMes(l.mes)}</td>
                  <td>{formatarNumero(l.views)}</td>
                  <td>{formatarReais(l.p.brutoCentavos)}</td>
                  <td>{l.p.constanciaCentavos ? formatarReais(l.p.constanciaCentavos) : "—"}</td>
                  <td>{l.p.bonusMetaCentavos ? formatarReais(l.p.bonusMetaCentavos) : "—"}</td>
                  <td>{l.p.bonusAjudaCentavos ? formatarReais(l.p.bonusAjudaCentavos) : "—"}</td>
                  <td>{l.p.bonusExtraCentavos ? formatarReais(l.p.bonusExtraCentavos) : "—"}</td>
                  <td style={{ color: "var(--strong)", fontWeight: 600 }}>{formatarReais(l.p.totalCentavos)}</td>
                  <td>{l.aberto ? <Situacao s="andamento" /> : <Situacao s={statusDoMesTrabalhado(l.mes)} />}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {fin.lancamentos.length > 0 && (
        <section className="card flex flex-col gap-2">
          <TituloCard icone="check">Pagamentos recebidos</TituloCard>
          {fin.lancamentos.map((l) => (
            <div key={l.id} className="flex flex-wrap items-baseline gap-3" style={{ fontSize: 14, padding: "6px 0", borderTop: "1px solid var(--line)" }}>
              <b className="num" style={{ fontSize: 17, color: "var(--ok)" }}>{formatarReais(l.valor_centavos)}</b>
              <span style={{ color: "var(--muted)" }}>{quando(l.pago_em)}{l.observacao ? ` · ${l.observacao}` : ""}</span>
            </div>
          ))}
        </section>
      )}
    </>
  );
}
