import { nomeMes } from "@/lib/datas";
import { formatarReais } from "@/lib/pagamento";
import { NOME_SITUACAO, type ParcelaComSituacao, type SituacaoParcela } from "@/lib/parcelas";

export const mesCurto = (m: string) => { const n = nomeMes(m); return `${n.split(" ")[0].slice(0, 3)}/${m.slice(2, 4)}`; };

export function Situacao({ s }: { s: SituacaoParcela | "andamento" }) {
  const x = NOME_SITUACAO[s];
  return <span className={x.classe} style={{ fontSize: 12, whiteSpace: "nowrap" }}>{x.emoji} {x.rotulo}</span>;
}

/** Situação de um mês de pagamento inteiro (várias parcelas). */
export function situacaoDoMes(ps: ParcelaComSituacao[]): SituacaoParcela {
  if (ps.every((p) => p.situacao === "pago")) return "pago";
  if (ps.some((p) => p.situacao === "atrasado")) return "atrasado";
  if (ps.some((p) => p.pagoCentavos > 0)) return "parcial";
  return "aguardando";
}

/** Tabela das parcelas: de qual mês trabalhado, quando paga, base ou bônus, quanto, quanto já foi pago. */
export function TabelaParcelas({ parcelas }: { parcelas: ParcelaComSituacao[] }) {
  if (!parcelas.length) return <p style={{ margin: 0, color: "var(--muted)", fontSize: 13 }}>Nenhuma parcela ainda. Elas aparecem quando o mês é fechado.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="table" style={{ minWidth: 640, fontVariantNumeric: "tabular-nums" }}>
        <thead><tr>{["PAGA EM", "MÊS TRABALHADO", "TIPO", "VALOR", "% LIBERADO", "JÁ PAGO", "FALTA", "SITUAÇÃO"].map((h) => <th key={h} scope="col">{h}</th>)}</tr></thead>
        <tbody>
          {parcelas.map((p) => (
            <tr key={p.id}>
              <td style={{ color: "var(--strong)", fontWeight: 600, whiteSpace: "nowrap" }}>{nomeMes(p.mesPagamento)}<span className="block" style={{ fontSize: 11, color: "var(--muted)", fontWeight: 400 }}>em dia até {p.vencimento.split("-").reverse().join("/")}</span></td>
              <td style={{ whiteSpace: "nowrap" }}>{nomeMes(p.mesReferencia)}</td>
              <td>{p.tipo === "base" ? "Views (base)" : "Bônus"}</td>
              <td>{formatarReais(p.valorCentavos)}</td>
              <td>{Math.round(p.percentual * 10) / 10}%</td>
              <td style={{ color: p.pagoCentavos ? "var(--ok)" : "var(--muted)" }}>{formatarReais(p.pagoCentavos)}</td>
              <td style={{ color: p.restanteCentavos ? "var(--strong)" : "var(--muted)", fontWeight: p.restanteCentavos ? 600 : 400 }}>{formatarReais(p.restanteCentavos)}</td>
              <td><Situacao s={p.situacao} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
