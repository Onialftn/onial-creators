import { describe, expect, it } from "vitest";
import { gastoPorDia } from "./gasto-dia";

const DIAS = ["2026-11-01", "2026-11-02", "2026-11-03"];

describe("gasto de cada dia", () => {
  it("views: R$ 5 a cada mil, mais a constância do criador", () => {
    const g = gastoPorDia(DIAS, [{ viewsPorDia: new Map([["2026-11-01", 10_000]]), percentual: 0.1, meta: null, bonusMeta: 0 }], [], []);
    expect(g.get("2026-11-01")).toEqual({ views: 5_000, constancia: 500, meta: 0, gravacoes: 0, extras: 0, total: 5_500 });
  });
  it("meta: o bônus entra inteiro no dia em que a soma passou da meta", () => {
    const vpd = new Map([["2026-11-01", 60_000], ["2026-11-02", 50_000], ["2026-11-03", 30_000]]);
    const g = gastoPorDia(DIAS, [{ viewsPorDia: vpd, percentual: 0, meta: 100_000, bonusMeta: 10_000 }], [], []);
    expect(g.get("2026-11-01")!.meta).toBe(0);
    expect(g.get("2026-11-02")!.meta).toBe(10_000);
    expect(g.get("2026-11-03")!.meta).toBe(0);
  });
  it("gravações e extras no dia certo", () => {
    const g = gastoPorDia(DIAS, [], ["2026-11-02", "2026-11-02"], [{ dia: "2026-11-03", centavos: 3_000 }]);
    expect(g.get("2026-11-02")!.gravacoes).toBe(5_000);
    expect(g.get("2026-11-03")!.extras).toBe(3_000);
    expect(g.get("2026-11-03")!.total).toBe(3_000);
  });
  it("a soma dos dias fecha com o total do mês", () => {
    const vpd = new Map([["2026-11-01", 40_000], ["2026-11-02", 70_000], ["2026-11-03", 20_000]]);
    const g = gastoPorDia(DIAS, [{ viewsPorDia: vpd, percentual: 0.05, meta: 100_000, bonusMeta: 10_000 }], ["2026-11-01"], [{ dia: "2026-11-02", centavos: 5_000 }]);
    const soma = [...g.values()].reduce((a, x) => a + x.total, 0);
    // bruto 65.000 + constância 3.250 + meta 10.000 + gravação 2.500 + extra 5.000
    expect(soma).toBe(85_750);
  });
});
