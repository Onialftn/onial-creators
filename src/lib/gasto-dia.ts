import { BONUS_AJUDA_CENTAVOS, CENTAVOS_POR_MIL_VIEWS } from "./pagamento";

/** Gasto de um dia, em centavos, separado pelo que gerou o gasto. */
export interface GastoDia {
  views: number;
  constancia: number;
  meta: number;
  gravacoes: number;
  extras: number;
  total: number;
}

export interface CriadorGasto {
  /** views ganhas em cada dia do mês (AAAA-MM-DD → views) */
  viewsPorDia: Map<string, number>;
  /** constância atual do criador no mês (0,10 / 0,05 / 0) */
  percentual: number;
  /** meta do mês (null = sem meta) */
  meta: number | null;
  /** bônus da meta, em centavos (0 se ainda não bateu) */
  bonusMeta: number;
}

/**
 * Gasto total de cada dia do mês (pedido do dono), só de quem recebe:
 * - views: R$ 5 a cada mil views do dia
 * - constância: a % atual do criador sobre o bruto do dia
 * - meta: o bônus inteiro entra no dia em que a soma do mês passou da meta
 * - gravações: R$ 25 no dia da gravação, para cada ajudante confirmado
 * - extras: o valor de cada extra no dia em que o gestor aprovou (inclusive os pagos no Pix)
 */
export function gastoPorDia(dias: string[], criadores: CriadorGasto[], gravacoes: string[], extras: { dia: string; centavos: number }[]): Map<string, GastoDia> {
  const out = new Map<string, GastoDia>(dias.map((d) => [d, { views: 0, constancia: 0, meta: 0, gravacoes: 0, extras: 0, total: 0 }]));
  for (const c of criadores) {
    let soma = 0;
    let bateu = false;
    for (const d of dias) {
      const v = c.viewsPorDia.get(d) ?? 0;
      const bruto = Math.round((v * CENTAVOS_POR_MIL_VIEWS) / 1000);
      const g = out.get(d)!;
      g.views += bruto;
      g.constancia += Math.round(bruto * c.percentual);
      soma += v;
      if (!bateu && c.meta && c.bonusMeta > 0 && soma >= c.meta) {
        bateu = true;
        g.meta += c.bonusMeta;
      }
    }
  }
  for (const d of gravacoes) { const g = out.get(d); if (g) g.gravacoes += BONUS_AJUDA_CENTAVOS; }
  for (const e of extras) { const g = out.get(e.dia); if (g) g.extras += e.centavos; }
  for (const g of out.values()) g.total = g.views + g.constancia + g.meta + g.gravacoes + g.extras;
  return out;
}
