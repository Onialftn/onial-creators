import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { hojeBrasil, mesDe } from "@/lib/datas";
import { alocar, CONFIG_PADRAO, resumir, type ConfigPagamento, type Parcela, type ParcelaComSituacao, type ResumoFinanceiro } from "@/lib/parcelas";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type SB = SupabaseClient<any, any, any>;

export interface Lancamento { id: string; criador_id: string; valor_centavos: number; pago_em: string; mes_pagamento: string | null; observacao: string }
export interface FinanceiroCriador {
  parcelas: ParcelaComSituacao[];
  lancamentos: Lancamento[];
  resumo: ResumoFinanceiro;
  /** a tabela de parcelas ainda não existe no banco (falta rodar a migração 0027) */
  semTabela: boolean;
}

export async function lerConfig(sb: SB): Promise<ConfigPagamento> {
  const { data } = await sb.from("config_pagamento").select("defasagem_base, defasagem_bonus, dia_vencimento").eq("id", 1).maybeSingle();
  return data ? { defasagemBase: Number(data.defasagem_base), defasagemBonus: Number(data.defasagem_bonus), diaVencimento: Number(data.dia_vencimento) } : CONFIG_PADRAO;
}

/** Parcelas e pagamentos de vários criadores, já com o que foi pago descontado de cada parcela. */
export async function financeiroDe(sb: SB, criadores: string[], cfg?: ConfigPagamento): Promise<Map<string, FinanceiroCriador>> {
  const config = cfg ?? (await lerConfig(sb));
  const hoje = hojeBrasil();
  const mes = mesDe(hoje);
  const out = new Map<string, FinanceiroCriador>();
  if (!criadores.length) return out;
  const [ps, ls] = await Promise.all([
    sb.from("parcelas").select("id, criador_id, mes_referencia, mes_pagamento, tipo, valor_centavos, percentual").in("criador_id", criadores).limit(5000),
    sb.from("lancamentos_pagamento").select("id, criador_id, valor_centavos, pago_em, mes_pagamento, observacao").in("criador_id", criadores).order("pago_em", { ascending: false }).limit(5000),
  ]);
  const semTabela = !!ps.error;
  for (const c of criadores) {
    const parcelas: Parcela[] = (ps.data ?? []).filter((p) => p.criador_id === c).map((p) => ({ id: p.id, mesReferencia: p.mes_referencia, mesPagamento: p.mes_pagamento, tipo: p.tipo, valorCentavos: Number(p.valor_centavos), percentual: Number(p.percentual) }));
    const lancamentos = ((ls.data ?? []) as Lancamento[]).filter((l) => l.criador_id === c).map((l) => ({ ...l, valor_centavos: Number(l.valor_centavos) }));
    const pago = lancamentos.reduce((a, l) => a + l.valor_centavos, 0);
    const a = alocar(parcelas, pago, hoje, config);
    out.set(c, { parcelas: a.parcelas, lancamentos, resumo: resumir(a.parcelas, pago, a.creditoCentavos, mes), semTabela });
  }
  return out;
}
