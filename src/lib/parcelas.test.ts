import { describe, expect, it } from "vitest";
import { adiarRestante, alocar, dividir, planejarParcelas, reajustar, resumir, somarMeses, type Parcela } from "./parcelas";

const comId = (ps: ReturnType<typeof planejarParcelas>, pre: string): Parcela[] => ps.map((p, i) => ({ ...p, id: `${pre}${i}` }));
/** soma o que vence em cada mês de pagamento */
const porMes = (ps: Parcela[]) => ps.reduce<Record<string, { base: number; bonus: number }>>((a, p) => {
  a[p.mesPagamento] ??= { base: 0, bonus: 0 };
  a[p.mesPagamento][p.tipo] += p.valorCentavos;
  return a;
}, {});

/** O exemplo do gestor: nov R$ 2.000 + R$ 400; dez R$ 3.000 + R$ 500; jan R$ 2.500 + R$ 300. */
const exemplo = () => [
  ...comId(planejarParcelas("2026-11", 200000, 40000), "n"),
  ...comId(planejarParcelas("2026-12", 300000, 50000), "d"),
  ...comId(planejarParcelas("2027-01", 250000, 30000), "j"),
];

describe("meses", () => {
  it("vira o ano", () => {
    expect(somarMeses("2026-11", 2)).toBe("2027-01");
    expect(somarMeses("2026-12", 1)).toBe("2027-01");
    expect(somarMeses("2027-01", -1)).toBe("2026-12");
  });
});

describe("regra de pagamento com a transição", () => {
  it("novembro: 50% do base em dezembro, 50% em janeiro e o bônus todo em dezembro", () => {
    const p = planejarParcelas("2026-11", 200000, 40000);
    expect(p).toEqual([
      { mesReferencia: "2026-11", mesPagamento: "2026-12", tipo: "base", valorCentavos: 100000, percentual: 50 },
      { mesReferencia: "2026-11", mesPagamento: "2027-01", tipo: "base", valorCentavos: 100000, percentual: 50 },
      { mesReferencia: "2026-11", mesPagamento: "2026-12", tipo: "bonus", valorCentavos: 40000, percentual: 100 },
    ]);
  });
  it("de dezembro em diante: base 2 meses depois e bônus no mês seguinte, sem dividir o bônus", () => {
    const p = planejarParcelas("2026-12", 300000, 50000);
    expect(p.map((x) => [x.tipo, x.mesPagamento, x.valorCentavos])).toEqual([["base", "2027-02", 300000], ["bonus", "2027-01", 50000]]);
  });
  it("exemplo do gestor: dez R$ 1.400, jan R$ 1.500, fev R$ 3.300 e o base de janeiro em março", () => {
    const m = porMes(exemplo());
    expect(m["2026-12"]).toEqual({ base: 100000, bonus: 40000 });
    expect(m["2027-01"]).toEqual({ base: 100000, bonus: 50000 });
    expect(m["2027-02"]).toEqual({ base: 300000, bonus: 30000 });
    expect(m["2027-03"]).toEqual({ base: 250000, bonus: 0 });
  });
  it("tabela de nov/2026 a mai/2027: cada mês paga o base de 2 meses antes e o bônus do mês anterior", () => {
    const meses = ["2026-11", "2026-12", "2027-01", "2027-02", "2027-03", "2027-04"];
    const ps = meses.flatMap((m, i) => comId(planejarParcelas(m, (i + 1) * 100000, (i + 1) * 1000), m));
    const m = porMes(ps);
    expect(m["2026-12"]).toEqual({ base: 50000, bonus: 1000 });
    expect(m["2027-01"]).toEqual({ base: 50000, bonus: 2000 });
    expect(m["2027-02"]).toEqual({ base: 200000, bonus: 3000 });
    expect(m["2027-03"]).toEqual({ base: 300000, bonus: 4000 });
    expect(m["2027-04"]).toEqual({ base: 400000, bonus: 5000 });
    expect(m["2027-05"]).toEqual({ base: 500000, bonus: 6000 });
  });
  it("centavo ímpar: a diferença do arredondamento vai para a segunda parcela", () => {
    const p = planejarParcelas("2026-11", 571055, 0);
    expect(p[0].valorCentavos).toBe(285527);
    expect(p[1].valorCentavos).toBe(285528);
    expect(dividir(101, [50, 50])).toEqual([50, 51]);
  });
  it("defasagem configurável", () => {
    const p = planejarParcelas("2027-03", 1000, 10, { defasagemBase: 3, defasagemBonus: 1, diaVencimento: 10 });
    expect(p.map((x) => x.mesPagamento)).toEqual(["2027-06", "2027-04"]);
  });
});

describe("pagamentos feitos", () => {
  it("nada pago: dezembro aguardando até o dia 10 e atrasado depois", () => {
    const a = alocar(exemplo(), 0, "2026-12-05");
    expect(a.parcelas.filter((p) => p.mesPagamento === "2026-12").every((p) => p.situacao === "aguardando")).toBe(true);
    expect(alocar(exemplo(), 0, "2026-12-11").parcelas.find((p) => p.mesPagamento === "2026-12")!.situacao).toBe("atrasado");
  });
  it("pagamento parcial em dezembro: o que falta continua devendo", () => {
    const a = alocar(exemplo(), 100000, "2026-12-05");
    const dez = a.parcelas.filter((p) => p.mesPagamento === "2026-12");
    expect(dez.reduce((s, p) => s + p.restanteCentavos, 0)).toBe(40000);
    expect(dez.some((p) => p.situacao === "parcial")).toBe(true);
  });
  it("pagamento parcial + mandar o resto para janeiro: janeiro fica com R$ 1.900", () => {
    const ps = exemplo();
    const a = alocar(ps, 100000, "2026-12-05");
    const { manter, novas } = adiarRestante(a.parcelas, "2026-12", "2027-01");
    const depois = [
      ...ps.map((p) => ({ ...p, ...(manter.find((m) => m.id === p.id) ?? {}) })),
      ...novas.map((n, i) => ({ ...n, id: `x${i}` })),
    ];
    const m = porMes(depois);
    expect(m["2026-12"].base + m["2026-12"].bonus).toBe(100000);
    expect(m["2027-01"].base + m["2027-01"].bonus).toBe(190000);
    // dezembro quitado, nada se perde
    const b = alocar(depois, 100000, "2026-12-20");
    expect(b.parcelas.filter((p) => p.mesPagamento === "2026-12").every((p) => p.situacao === "pago")).toBe(true);
    expect(b.parcelas.reduce((s, p) => s + p.restanteCentavos, 0)).toBe(exemplo().reduce((s, p) => s + p.valorCentavos, 0) - 100000);
    // a soma das partes de cada mês trabalhado continua 100%
    const pctNovBase = depois.filter((p) => p.mesReferencia === "2026-11" && p.tipo === "base").reduce((s, p) => s + p.percentual, 0);
    expect(pctNovBase).toBeCloseTo(100);
  });
  it("antecipação: pagar a mais em dezembro desconta de janeiro", () => {
    const a = alocar(exemplo(), 140000 + 50000, "2026-12-05");
    const jan = a.parcelas.filter((p) => p.mesPagamento === "2027-01");
    expect(jan.reduce((s, p) => s + p.restanteCentavos, 0)).toBe(100000);
    expect(a.creditoCentavos).toBe(0);
  });
  it("virada do ano: o que ficou de dezembro continua devendo em janeiro (atrasado)", () => {
    const a = alocar(exemplo(), 0, "2027-01-03");
    expect(a.parcelas.filter((p) => p.mesPagamento === "2026-12").every((p) => p.situacao === "atrasado")).toBe(true);
    const r = resumir(a.parcelas, 0, 0, "2027-01");
    expect(r.aPagarAgoraCentavos).toBe(140000 + 150000);
  });
  it("pagar tudo de uma vez não deixa duplicar: o que passar vira crédito para os próximos meses", () => {
    const total = exemplo().reduce((s, p) => s + p.valorCentavos, 0);
    const a = alocar(exemplo(), total + 5000, "2027-05-01");
    expect(a.parcelas.every((p) => p.situacao === "pago")).toBe(true);
    expect(a.creditoCentavos).toBe(5000);
  });
  it("recalcular um mês fechado mantém os meses e compensa o arredondamento na última parcela", () => {
    const ps = comId(planejarParcelas("2026-11", 200000, 40000), "n");
    const r = reajustar(ps, 200001, 41000);
    expect(r.filter((p) => p.tipo === "base").map((p) => [p.mesPagamento, p.valorCentavos])).toEqual([["2026-12", 100000], ["2027-01", 100001]]);
    expect(r.find((p) => p.tipo === "bonus")!.valorCentavos).toBe(41000);
  });
  it("resumo: total recebido, saldo e previsão por mês", () => {
    const a = alocar(exemplo(), 140000, "2026-12-20");
    const r = resumir(a.parcelas, 140000, a.creditoCentavos, "2026-12");
    expect(r.totalRecebidoCentavos).toBe(140000);
    expect(r.aPagarAgoraCentavos).toBe(0);
    expect(r.saldoCentavos).toBe(150000 + 330000 + 250000);
    expect(r.porMes.map((m) => m.mes)).toEqual(["2026-12", "2027-01", "2027-02", "2027-03"]);
  });
});
