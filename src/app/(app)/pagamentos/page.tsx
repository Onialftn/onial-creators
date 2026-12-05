import { Cabecalho } from "@/components/Blocos";
import { resumoDoMes, usuarioAtual } from "@/lib/dados";
import { hojeBrasil, mesDe, nomeMes } from "@/lib/datas";
import { formatarNumero, formatarReais } from "@/lib/pagamento";

export default async function Pagamentos() {
  const { sb, perfil } = await usuarioAtual();
  const mes = mesDe(hojeBrasil());
  const [{ data }, atual] = await Promise.all([
    sb.from("pagamentos").select("*").eq("criador_id", perfil.id).order("mes", { ascending: false }),
    resumoDoMes(sb, perfil.id, mes),
  ]);
  const fechados = (data ?? []).filter((p) => p.mes !== mes);
  const linhas = [
    { mes, views: atual.views, bruto: atual.pagamento.brutoCentavos, constancia: atual.pagamento.constanciaCentavos, meta: atual.pagamento.bonusMetaCentavos, ajuda: atual.pagamento.bonusAjudaCentavos, extra: atual.pagamento.bonusExtraCentavos, total: atual.pagamento.totalCentavos, status: "andamento" as const, pago: 0, restoPara: null as string | null },
    ...fechados.map((p) => ({ mes: p.mes as string, views: Number(p.views), bruto: Number(p.bruto_centavos), constancia: Number(p.constancia_centavos), meta: Number(p.bonus_meta_centavos), ajuda: Number(p.bonus_ajuda_centavos ?? 0), extra: Number(p.bonus_extra_centavos ?? 0), total: Number(p.total_centavos), status: p.status as "em_aberto" | "pago", pago: Number(p.pago_centavos ?? 0), restoPara: (p.resto_para as string | null) ?? null })),
  ];
  const pill = (l: (typeof linhas)[number]) => (l.status === "pago" ? <span className="pill-ok">Pago</span> : l.status === "em_aberto" && l.pago > 0 ? (
    <span className="flex flex-col gap-1" style={{ fontSize: 12 }}><span className="pill-warn" style={{ width: "fit-content" }}>Pago em parte</span><span style={{ color: "var(--muted)", whiteSpace: "nowrap" }}>recebeu {formatarReais(l.pago)} · resta {formatarReais(l.total - l.pago)}{l.restoPara ? ` em ${nomeMes(l.restoPara).split(" ")[0].toLowerCase()}` : ""}</span></span>
  ) : l.status === "em_aberto" ? <span className="pill-warn">A pagar</span> : <span className="pill-tint">Mês em andamento</span>);

  return (
    <>
      <Cabecalho icone="wallet" titulo="Pagamentos" sub="Seu extrato mês a mês. O mês atual muda conforme as views chegam; o gestor fecha o valor depois do fim do mês." />
      <section className="card">
        <div className="overflow-x-auto">
          <table className="table" style={{ minWidth: 840 }}>
            <thead><tr>{["MÊS", "VIEWS", "BRUTO", "CONSTÂNCIA", "META", "AJUDA", "EXTRAS", "TOTAL", "STATUS"].map((h) => <th key={h} scope="col">{h}</th>)}</tr></thead>
            <tbody>
              {linhas.map((l) => (
                <tr key={l.mes} style={{ fontVariantNumeric: "tabular-nums" }}>
                  <td style={{ color: "var(--strong)", fontWeight: 600, whiteSpace: "nowrap" }}>{nomeMes(l.mes)}</td>
                  <td>{formatarNumero(l.views)}</td>
                  <td>{formatarReais(l.bruto)}</td>
                  <td>{l.constancia ? formatarReais(l.constancia) : "—"}</td>
                  <td>{l.meta ? formatarReais(l.meta) : "—"}</td>
                  <td>{l.ajuda ? formatarReais(l.ajuda) : "—"}</td>
                  <td>{l.extra ? formatarReais(l.extra) : "—"}</td>
                  <td style={{ color: "var(--strong)", fontWeight: 600 }}>{formatarReais(l.total)}</td>
                  <td>{pill(l)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
