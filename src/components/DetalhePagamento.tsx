import { LogoPlataforma, NOME_PLATAFORMA } from "@/components/Icone";
import { PLATAFORMAS, type Plataforma } from "@/lib/dados";
import { nomeMes } from "@/lib/datas";
import { BONUS_AJUDA_CENTAVOS, formatarNumero, formatarReais } from "@/lib/pagamento";

export interface PagamentoFechado {
  mes: string; views: number; faltas: number;
  bruto_centavos: number; constancia_centavos: number; bonus_meta_centavos: number;
  bonus_ajuda_centavos?: number | null; bonus_extra_centavos?: number | null; total_centavos: number;
}

/** "Informações" de um mês fechado: de onde saiu cada parte do valor. */
export function DetalhePagamento({ p, porRede, meta }: { p: PagamentoFechado; porRede: Record<Plataforma, number>; meta: number | null }) {
  const n = (x: unknown) => Number(x) || 0;
  const bruto = n(p.bruto_centavos), constancia = n(p.constancia_centavos), metaC = n(p.bonus_meta_centavos);
  const ajuda = n(p.bonus_ajuda_centavos), extra = n(p.bonus_extra_centavos), total = n(p.total_centavos);
  const pct = p.faltas === 0 ? "10%" : p.faltas === 1 ? "5%" : "0%";
  const somaRedes = PLATAFORMAS.reduce((a, r) => a + porRede[r], 0);
  const linhas: { nome: string; conta: string; valor: number }[] = [
    { nome: "Ganho bruto", conta: `${formatarNumero(n(p.views))} views ÷ 1.000 × R$ 5,00`, valor: bruto },
    { nome: `Bônus de constância (${pct})`, conta: `${p.faltas} ${p.faltas === 1 ? "falta" : "faltas"} no mês → ${pct} do bruto`, valor: constancia },
    { nome: "Bônus de meta", conta: !meta ? "Sem meta definida no mês" : metaC > 0 ? `Bateu a meta de ${formatarNumero(meta)} views → meta ÷ 1.000 × R$ 1,00` : `Não bateu a meta de ${formatarNumero(meta)} views`, valor: metaC },
    { nome: "Gravações", conta: ajuda ? `${Math.round(ajuda / BONUS_AJUDA_CENTAVOS)} × R$ 25,00 por ajuda confirmada` : "Nenhuma ajuda confirmada", valor: ajuda },
    { nome: "Vídeos extras", conta: extra ? "Extras aprovados no mês (os pagos no Pix ficam de fora)" : "Nenhum extra aprovado", valor: extra },
  ];
  return (
    <div className="flex flex-col gap-4" style={{ padding: "4px 0 8px" }}>
      <div>
        <div className="label" style={{ marginBottom: 8 }}>VIEWS DE {nomeMes(p.mes).toUpperCase()} POR REDE (HOJE)</div>
        <div className="grid gap-2" style={{ gridTemplateColumns: "repeat(auto-fit,minmax(150px,1fr))" }}>
          {PLATAFORMAS.map((r) => (
            <div key={r} className="tile flex items-center gap-2">
              <LogoPlataforma p={r} tamanho={22} />
              <div>
                <div style={{ fontSize: 12, color: "var(--muted)" }}>{NOME_PLATAFORMA[r]}</div>
                <div className="num" style={{ fontSize: 18, color: "var(--strong)" }}>{formatarNumero(porRede[r])}</div>
              </div>
            </div>
          ))}
        </div>
        {somaRedes !== n(p.views) && <p style={{ margin: "6px 0 0", fontSize: 12, color: "var(--muted)" }}>Hoje as redes somam {formatarNumero(somaRedes)} views. O fechamento usou {formatarNumero(n(p.views))}: chegaram views depois de fechar. Clique em Recalcular para atualizar.</p>}
      </div>
      <div>
        <div className="label" style={{ marginBottom: 8 }}>COMO O TOTAL FOI CALCULADO</div>
        <div className="flex flex-col">
          {linhas.map((l) => (
            <div key={l.nome} className="flex flex-wrap items-baseline gap-x-3 gap-y-1" style={{ padding: "8px 0", borderTop: "1px solid var(--line)" }}>
              <span className="flex-1" style={{ minWidth: 200 }}>
                <b style={{ color: "var(--strong)" }}>{l.nome}</b>
                <span className="block" style={{ fontSize: 12, color: "var(--muted)" }}>{l.conta}</span>
              </span>
              <span className="num" style={{ fontSize: 17, color: l.valor ? "var(--ok)" : "var(--muted)" }}>{l.valor ? "+" : ""}{formatarReais(l.valor)}</span>
            </div>
          ))}
          <div className="flex items-baseline gap-3" style={{ padding: "10px 0 0", borderTop: "2px solid var(--line2)" }}>
            <b className="flex-1" style={{ color: "var(--strong)" }}>Total</b>
            <span className="num" style={{ fontSize: 22, color: "var(--ouro-texto, var(--accent-text))" }}>{formatarReais(total)}</span>
          </div>
        </div>
      </div>
    </div>
  );
}
