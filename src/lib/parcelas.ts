/**
 * Parcelas de pagamento (regra do gestor de 05/12/2026).
 *
 * A Epic paga com uns 2 meses de atraso, então o dinheiro de cada mês trabalhado sai em duas partes:
 * - base (as views: bruto) → paga N meses depois (defasagem, padrão 2);
 * - bônus (constância, meta, gravações e extras) → paga no mês seguinte (padrão 1).
 * Transição: o base de novembro/2026 sai 50% em dezembro/2026 e 50% em janeiro/2027.
 *
 * O que já foi pago fica guardado em lançamentos (valor + data). O valor pago é distribuído nas
 * parcelas da mais antiga para a mais nova: assim pagamento parcial, antecipado ou a mais é
 * descontado sozinho das próximas parcelas e nada se perde na virada do mês ou do ano.
 * Contas sem banco nem internet, para poder testar.
 */

export type TipoParcela = "base" | "bonus";

export interface ConfigPagamento {
  /** meses entre o mês trabalhado e o pagamento das views */
  defasagemBase: number;
  /** meses entre o mês trabalhado e o pagamento dos bônus */
  defasagemBonus: number;
  /** até que dia do mês do pagamento ele está em dia (depois disso: atrasado) */
  diaVencimento: number;
}
export const CONFIG_PADRAO: ConfigPagamento = { defasagemBase: 2, defasagemBonus: 1, diaVencimento: 10 };

/** Regra excepcional da transição: como o base de um mês é dividido (meses depois, % de cada parte). */
export const TRANSICAO: Record<string, { depois: number; percentual: number }[]> = {
  "2026-11": [{ depois: 1, percentual: 50 }, { depois: 2, percentual: 50 }],
};

/** "2026-11" + 2 → "2027-01" */
export function somarMeses(mes: string, n: number): string {
  const [a, m] = mes.split("-").map(Number);
  const t = a * 12 + (m - 1) + n;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, "0")}`;
}

export interface ParcelaPlano {
  mesReferencia: string;
  mesPagamento: string;
  tipo: TipoParcela;
  valorCentavos: number;
  /** quanto do base (ou do bônus) do mês esta parcela representa, de 0 a 100 */
  percentual: number;
}

/** Divide um valor pelas porcentagens; a diferença de arredondamento vai para a última parte. */
export function dividir(total: number, percentuais: number[]): number[] {
  const soma = percentuais.reduce((a, p) => a + p, 0) || 1;
  const partes = percentuais.map((p) => Math.floor((total * p) / soma));
  partes[partes.length - 1] = total - partes.slice(0, -1).reduce((a, x) => a + x, 0);
  return partes;
}

/** Parcelas de um mês trabalhado, pela regra (com a transição de novembro/2026). */
export function planejarParcelas(mesReferencia: string, baseCentavos: number, bonusCentavos: number, cfg: ConfigPagamento = CONFIG_PADRAO): ParcelaPlano[] {
  const out: ParcelaPlano[] = [];
  const divisao = TRANSICAO[mesReferencia] ?? [{ depois: cfg.defasagemBase, percentual: 100 }];
  const partes = dividir(Math.max(0, baseCentavos), divisao.map((d) => d.percentual));
  divisao.forEach((d, i) => out.push({ mesReferencia, mesPagamento: somarMeses(mesReferencia, d.depois), tipo: "base", valorCentavos: partes[i], percentual: d.percentual }));
  out.push({ mesReferencia, mesPagamento: somarMeses(mesReferencia, cfg.defasagemBonus), tipo: "bonus", valorCentavos: Math.max(0, bonusCentavos), percentual: 100 });
  return out;
}

export interface Parcela {
  id: string;
  mesReferencia: string;
  mesPagamento: string;
  tipo: TipoParcela;
  valorCentavos: number;
  percentual: number;
}

/**
 * Recalcular um mês já fechado: as parcelas continuam nos mesmos meses (inclusive as que o gestor mudou de mês),
 * só os valores mudam, na mesma proporção. A diferença de arredondamento vai para a última parcela.
 */
export function reajustar<T extends Parcela>(existentes: T[], baseCentavos: number, bonusCentavos: number): T[] {
  const out: T[] = [];
  for (const tipo of ["base", "bonus"] as const) {
    const lista = existentes.filter((p) => p.tipo === tipo).sort((a, b) => a.mesPagamento.localeCompare(b.mesPagamento));
    if (!lista.length) continue;
    const valores = dividir(Math.max(0, tipo === "base" ? baseCentavos : bonusCentavos), lista.map((p) => p.percentual));
    lista.forEach((p, i) => out.push({ ...p, valorCentavos: valores[i] }));
  }
  return out;
}

export type SituacaoParcela = "pago" | "parcial" | "atrasado" | "aguardando";

export interface ParcelaComSituacao extends Parcela {
  pagoCentavos: number;
  restanteCentavos: number;
  situacao: SituacaoParcela;
  /** até quando está em dia (AAAA-MM-DD) */
  vencimento: string;
}

/** Ordem em que o dinheiro pago cobre as parcelas: a que vence primeiro, depois o mês trabalhado mais antigo, bônus antes do base. */
export function ordenar<T extends Parcela>(ps: T[]): T[] {
  return [...ps].sort((a, b) => a.mesPagamento.localeCompare(b.mesPagamento) || a.mesReferencia.localeCompare(b.mesReferencia) || (a.tipo === b.tipo ? 0 : a.tipo === "bonus" ? -1 : 1) || a.id.localeCompare(b.id));
}

export const vencimentoDe = (mesPagamento: string, cfg: ConfigPagamento = CONFIG_PADRAO) => `${mesPagamento}-${String(Math.min(28, Math.max(1, cfg.diaVencimento))).padStart(2, "0")}`;

/** Distribui o total já pago pelas parcelas e diz a situação de cada uma. `credito` = pago a mais, que desconta das próximas. */
export function alocar(parcelas: Parcela[], totalPagoCentavos: number, hoje: string, cfg: ConfigPagamento = CONFIG_PADRAO): { parcelas: ParcelaComSituacao[]; creditoCentavos: number } {
  let sobra = Math.max(0, totalPagoCentavos);
  const out = ordenar(parcelas).map((p) => {
    const pago = Math.min(sobra, p.valorCentavos);
    sobra -= pago;
    const restante = p.valorCentavos - pago;
    const vencimento = vencimentoDe(p.mesPagamento, cfg);
    const situacao: SituacaoParcela = restante === 0 ? "pago" : hoje > vencimento ? "atrasado" : pago > 0 ? "parcial" : "aguardando";
    return { ...p, pagoCentavos: pago, restanteCentavos: restante, situacao, vencimento };
  });
  return { parcelas: out, creditoCentavos: sobra };
}

export interface ResumoFinanceiro {
  /** o que vence até o fim deste mês (inclui atrasados) e ainda não foi pago */
  aPagarAgoraCentavos: number;
  /** tudo o que já foi conquistado e ainda não foi pago */
  saldoCentavos: number;
  totalRecebidoCentavos: number;
  creditoCentavos: number;
  /** por mês de pagamento, o que falta pagar (base e bônus separados) */
  porMes: { mes: string; baseCentavos: number; bonusCentavos: number; restanteCentavos: number }[];
}

export function resumir(alocadas: ParcelaComSituacao[], totalPagoCentavos: number, creditoCentavos: number, mesAtual: string): ResumoFinanceiro {
  const porMes = new Map<string, { mes: string; baseCentavos: number; bonusCentavos: number; restanteCentavos: number }>();
  for (const p of alocadas) {
    const m = porMes.get(p.mesPagamento) ?? { mes: p.mesPagamento, baseCentavos: 0, bonusCentavos: 0, restanteCentavos: 0 };
    if (p.tipo === "base") m.baseCentavos += p.valorCentavos; else m.bonusCentavos += p.valorCentavos;
    m.restanteCentavos += p.restanteCentavos;
    porMes.set(p.mesPagamento, m);
  }
  return {
    aPagarAgoraCentavos: alocadas.filter((p) => p.mesPagamento <= mesAtual).reduce((a, p) => a + p.restanteCentavos, 0),
    saldoCentavos: alocadas.reduce((a, p) => a + p.restanteCentavos, 0),
    totalRecebidoCentavos: totalPagoCentavos,
    creditoCentavos,
    porMes: [...porMes.values()].sort((a, b) => a.mes.localeCompare(b.mes)),
  };
}

/**
 * Mandar para outro mês o que falta pagar das parcelas que vencem em `mes`: cada parcela com saldo fica só com
 * o que já foi pago e o resto vira uma parcela nova no mês escolhido (mesma origem, mesmo tipo, % proporcional).
 */
export function adiarRestante(alocadas: ParcelaComSituacao[], mes: string, para: string): { manter: { id: string; valorCentavos: number; percentual: number }[]; novas: Omit<ParcelaPlano, never>[] } {
  const manter: { id: string; valorCentavos: number; percentual: number }[] = [];
  const novas: ParcelaPlano[] = [];
  for (const p of alocadas) {
    if (p.mesPagamento !== mes || p.restanteCentavos <= 0) continue;
    const frac = p.valorCentavos ? p.pagoCentavos / p.valorCentavos : 0;
    manter.push({ id: p.id, valorCentavos: p.pagoCentavos, percentual: p.percentual * frac });
    novas.push({ mesReferencia: p.mesReferencia, mesPagamento: para, tipo: p.tipo, valorCentavos: p.restanteCentavos, percentual: p.percentual * (1 - frac) });
  }
  return { manter, novas };
}

export const NOME_SITUACAO: Record<SituacaoParcela | "andamento", { rotulo: string; emoji: string; classe: string }> = {
  andamento: { rotulo: "Em andamento", emoji: "🔵", classe: "pill-tint" },
  aguardando: { rotulo: "Aguardando pagamento", emoji: "🟡", classe: "pill-tint" },
  parcial: { rotulo: "Parcialmente pago", emoji: "🟠", classe: "pill-warn" },
  pago: { rotulo: "Pago", emoji: "🟢", classe: "pill-ok" },
  atrasado: { rotulo: "Atrasado", emoji: "🔴", classe: "pill-warn" },
};
