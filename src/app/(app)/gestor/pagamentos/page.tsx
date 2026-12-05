import { randomUUID } from "node:crypto";
import Link from "next/link";
import { redirect } from "next/navigation";
import { desfazerPagamento, registrarPagamento, salvarConfigPagamento } from "@/app/acoes/financeiro";
import { Avatar } from "@/components/Avatar";
import { Cabecalho, TituloCard } from "@/components/Blocos";
import { mesCurto, Situacao, situacaoDoMes, TabelaParcelas } from "@/components/Parcelas";
import { usuarioAtual } from "@/lib/dados";
import { hojeBrasil, mesDe, nomeMes } from "@/lib/datas";
import { financeiroDe, lerConfig } from "@/lib/financeiro";
import { formatarReais } from "@/lib/pagamento";
import { somarMeses } from "@/lib/parcelas";
import { AbasGestor, Retorno } from "../comum";

const quando = (iso: string) => new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });

export default async function PagamentosGestor({ searchParams }: { searchParams: Promise<{ ok?: string; erro?: string }> }) {
  const { sb, perfil } = await usuarioAtual();
  if (perfil.papel !== "gestor") redirect("/");
  const { ok, erro } = await searchParams;
  const mes = mesDe(hojeBrasil());
  const proximos = [1, 2, 3].map((n) => somarMeses(mes, n));

  const { data: criadores } = await sb.from("perfis").select("id, nome, foto_url, recebe, desligado_em").eq("papel", "criador").order("nome");
  const lista = (criadores ?? []).filter((c) => c.recebe !== false);
  const cfg = await lerConfig(sb);
  const [fin, { data: historico }] = await Promise.all([
    financeiroDe(sb, lista.map((c) => c.id), cfg),
    sb.from("historico_financeiro").select("id, criador_id, acao, detalhe, valor_centavos, em").order("em", { ascending: false }).limit(60),
  ]);
  const semTabela = [...fin.values()].some((f) => f.semTabela);
  // quem saiu da equipe só aparece enquanto ainda tem algo a receber
  const visiveis = lista.filter((c) => !c.desligado_em || (fin.get(c.id)?.resumo.saldoCentavos ?? 0) > 0);
  const todas = [...fin.values()].flatMap((f) => f.parcelas);
  const aPagar = [...fin.values()].reduce((a, f) => a + f.resumo.aPagarAgoraCentavos, 0);
  const saldo = [...fin.values()].reduce((a, f) => a + f.resumo.saldoCentavos, 0);
  const pago = [...fin.values()].reduce((a, f) => a + f.resumo.totalRecebidoCentavos, 0);
  const pendente = (tipo: "base" | "bonus") => todas.filter((p) => p.tipo === tipo).reduce((a, p) => a + p.restanteCentavos, 0);
  const previsao = proximos.map((m) => {
    const ps = todas.filter((p) => p.mesPagamento === m);
    return { mes: m, base: ps.filter((p) => p.tipo === "base").reduce((a, p) => a + p.restanteCentavos, 0), bonus: ps.filter((p) => p.tipo === "bonus").reduce((a, p) => a + p.restanteCentavos, 0) };
  });
  const nomeDe = (id: string | null) => lista.find((c) => c.id === id)?.nome.split(" ")[0] ?? (criadores ?? []).find((c) => c.id === id)?.nome.split(" ")[0] ?? "";

  return (
    <>
      <Cabecalho icone="crown" titulo="Painel do gestor" sub="Pagamentos em parcelas: as views (base) saem 2 meses depois e os bônus no mês seguinte. Novembro/2026: base 50% em dezembro e 50% em janeiro." />
      <AbasGestor ativa="pagamentos" />
      <Retorno ok={ok} erro={erro} />
      {semTabela && <div role="alert" className="pill-warn" style={{ padding: "10px 14px", fontSize: 14 }}>Falta rodar o comando do banco das parcelas (0027). Até lá esta aba fica vazia.</div>}

      <div className="grid gap-3" style={{ gridTemplateColumns: "repeat(auto-fit,minmax(200px,1fr))" }}>
        {[
          { nome: `A pagar em ${nomeMes(mes).split(" ")[0].toLowerCase()}`, valor: aPagar, sub: "inclui atrasados", cor: aPagar ? "var(--ouro-texto)" : "var(--muted)" },
          { nome: "Saldo pendente da equipe", valor: saldo, sub: "tudo o que falta pagar", cor: "var(--strong)" },
          { nome: "Views (base) pendente", valor: pendente("base"), sub: "pago 2 meses depois", cor: "var(--strong)" },
          { nome: "Bônus pendente", valor: pendente("bonus"), sub: "pago no mês seguinte", cor: "var(--strong)" },
          { nome: "Total já pago", valor: pago, sub: "desde outubro", cor: "var(--ok)" },
        ].map((k) => (
          <div key={k.nome} className="card" style={{ padding: 18 }}>
            <div style={{ fontSize: 13, color: "var(--muted)" }}>{k.nome}</div>
            <div className="num" style={{ fontSize: 28, marginTop: 4, color: k.cor }}>{formatarReais(k.valor)}</div>
            <div style={{ fontSize: 12, color: "var(--muted)" }}>{k.sub}</div>
          </div>
        ))}
      </div>

      <section className="card flex flex-col gap-3">
        <TituloCard icone="cal" direita={<span style={{ fontSize: 12 }}>só meses já fechados</span>}>Previsão dos próximos 3 meses</TituloCard>
        <div className="overflow-x-auto">
          <table className="table" style={{ minWidth: 480, fontVariantNumeric: "tabular-nums" }}>
            <thead><tr>{["MÊS DO PAGAMENTO", "VIEWS (BASE)", "BÔNUS", "TOTAL"].map((h) => <th key={h} scope="col">{h}</th>)}</tr></thead>
            <tbody>
              {previsao.map((p) => (
                <tr key={p.mes}>
                  <td style={{ color: "var(--strong)", fontWeight: 600 }}>{nomeMes(p.mes)}</td>
                  <td>{formatarReais(p.base)}</td>
                  <td>{formatarReais(p.bonus)}</td>
                  <td style={{ color: "var(--strong)", fontWeight: 600 }}>{formatarReais(p.base + p.bonus)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p style={{ margin: 0, fontSize: 12, color: "var(--muted)" }}>Os bônus de um mês só entram aqui depois que o mês é fechado na ficha de cada criador (Pagamentos → Fechar).</p>
      </section>

      <section className="card flex flex-col gap-3">
        <TituloCard icone="wallet">Por criador</TituloCard>
        {visiveis.length === 0 && <p style={{ margin: 0, color: "var(--muted)" }}>Nenhum criador que recebe.</p>}
        {visiveis.map((cr) => {
          const f = fin.get(cr.id)!;
          const meses = [...new Set(f.parcelas.filter((p) => p.restanteCentavos > 0 || p.mesPagamento >= mes).map((p) => p.mesPagamento))].sort();
          return (
            <article key={cr.id} id={`c-${cr.id}`} className="tile flex flex-col gap-3">
              <div className="flex flex-wrap items-center gap-3">
                <Avatar foto={cr.foto_url} nome={cr.nome} tamanho={36} />
                <Link href={`/gestor/criador/${cr.id}#pagamentos`} className="flex-1" style={{ color: "var(--strong)", fontWeight: 700, minWidth: 120 }}>{cr.nome}{cr.desligado_em && <span className="pill-tint" style={{ marginLeft: 8, fontSize: 11, fontWeight: 600 }}>Fora da equipe desde {String(cr.desligado_em).split("-").reverse().join("/")}</span>}</Link>
                <span style={{ fontSize: 13, color: "var(--muted)" }}>A pagar agora <b className="num" style={{ fontSize: 20, color: f.resumo.aPagarAgoraCentavos ? "var(--ouro-texto)" : "var(--muted)" }}>{formatarReais(f.resumo.aPagarAgoraCentavos)}</b></span>
                <span style={{ fontSize: 13, color: "var(--muted)" }}>Saldo <b style={{ color: "var(--strong)" }}>{formatarReais(f.resumo.saldoCentavos)}</b></span>
              </div>

              {meses.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {meses.map((m) => {
                    const ps = f.parcelas.filter((p) => p.mesPagamento === m);
                    const total = ps.reduce((a, p) => a + p.valorCentavos, 0);
                    return (
                      <div key={m} style={{ padding: "8px 10px", borderRadius: 8, border: "1px solid var(--line)", background: "var(--bg)", fontSize: 12, minWidth: 150 }}>
                        <div className="flex items-center justify-between gap-2"><b style={{ color: "var(--strong)" }}>{mesCurto(m)}</b><Situacao s={situacaoDoMes(ps)} /></div>
                        <div className="num" style={{ fontSize: 18, color: "var(--strong)", marginTop: 2 }}>{formatarReais(total)}</div>
                        {ps.map((p) => <div key={p.id} style={{ color: "var(--muted)" }}>{p.tipo === "base" ? "Views" : "Bônus"} de {mesCurto(p.mesReferencia)}: {formatarReais(p.valorCentavos)}</div>)}
                      </div>
                    );
                  })}
                </div>
              )}

              {f.resumo.saldoCentavos > 0 && (
                <form action={registrarPagamento} className="flex flex-wrap items-end gap-2" style={{ padding: 12, borderRadius: 8, border: "1px solid var(--line)" }}>
                  <input type="hidden" name="criador" value={cr.id} />
                  <input type="hidden" name="chave" value={randomUUID()} />
                  <input type="hidden" name="volta" value={`/gestor/pagamentos#c-${cr.id}`} />
                  <label className="flex flex-col gap-1"><span className="label">VALOR PAGO AGORA (R$)</span>
                    <input className="input" name="valor" inputMode="decimal" placeholder={formatarReais(f.resumo.aPagarAgoraCentavos).replace("R$", "").trim()} style={{ width: 150 }} />
                  </label>
                  <label className="flex flex-col gap-1"><span className="label">O QUE FALTAR DESTE MÊS</span>
                    <select className="input" name="adiar_para" defaultValue="">
                      <option value="">Continua neste mês</option>
                      {proximos.map((m) => <option key={m} value={m}>Vai para {nomeMes(m).toLowerCase()}</option>)}
                    </select>
                  </label>
                  <label className="flex flex-1 flex-col gap-1" style={{ minWidth: 160 }}><span className="label">OBSERVAÇÃO (OPCIONAL)</span>
                    <input className="input" name="observacao" maxLength={300} placeholder="Ex.: Pix parcial" />
                  </label>
                  <button className="btn-gold" type="submit" style={{ minHeight: 42 }}>Confirmar pagamento ✅</button>
                  <span style={{ width: "100%", fontSize: 12, color: "var(--muted)" }}>Pagou menos? Escolha para que mês vai o resto. Pagou mais? O excesso é descontado dos próximos meses (antecipação). Não dá para pagar mais do que o saldo dele.</span>
                </form>
              )}

              <details>
                <summary style={{ cursor: "pointer", color: "var(--accent-text)", fontSize: 13, width: "fit-content" }}>Ver parcelas e pagamentos feitos</summary>
                <div className="flex flex-col gap-3" style={{ marginTop: 10 }}>
                  <TabelaParcelas parcelas={f.parcelas} />
                  <div className="label">PAGAMENTOS FEITOS · {formatarReais(f.resumo.totalRecebidoCentavos)}</div>
                  {f.lancamentos.length === 0 && <span style={{ fontSize: 13, color: "var(--muted)" }}>Nenhum ainda.</span>}
                  {f.lancamentos.map((l) => (
                    <div key={l.id} className="flex flex-wrap items-center gap-2" style={{ fontSize: 13, paddingTop: 6, borderTop: "1px solid var(--line)" }}>
                      <b className="num" style={{ fontSize: 15, color: "var(--ok)" }}>{formatarReais(l.valor_centavos)}</b>
                      <span style={{ color: "var(--muted)" }}>{quando(l.pago_em)}{l.observacao ? ` · ${l.observacao}` : ""}</span>
                      <details style={{ marginLeft: "auto" }}>
                        <summary style={{ cursor: "pointer", color: "var(--muted)", fontSize: 12 }}>desfazer</summary>
                        <form action={desfazerPagamento} style={{ marginTop: 4 }}><input type="hidden" name="id" value={l.id} /><input type="hidden" name="volta" value={`/gestor/pagamentos#c-${cr.id}`} /><button type="submit" className="btn-line" style={{ minHeight: 30, fontSize: 12, color: "var(--warn)" }}>Sim, foi engano</button></form>
                      </details>
                    </div>
                  ))}
                  {f.resumo.creditoCentavos > 0 && <span style={{ fontSize: 13, color: "var(--ok)" }}>Crédito de {formatarReais(f.resumo.creditoCentavos)}: será descontado dos próximos meses fechados.</span>}
                </div>
              </details>
            </article>
          );
        })}
      </section>

      <section className="card flex flex-col gap-2">
        <TituloCard icone="script">Histórico de alterações</TituloCard>
        {(historico ?? []).length === 0 && <p style={{ margin: 0, color: "var(--muted)" }}>Nada ainda.</p>}
        {(historico ?? []).map((h) => (
          <div key={h.id} className="flex flex-wrap items-baseline gap-2" style={{ fontSize: 13, padding: "6px 0", borderTop: "1px solid var(--line)" }}>
            <span style={{ color: "var(--muted)", whiteSpace: "nowrap" }}>{quando(h.em)}</span>
            {nomeDe(h.criador_id) && <b style={{ color: "var(--strong)" }}>{nomeDe(h.criador_id)}</b>}
            <span style={{ color: "var(--accent-text)", fontWeight: 600 }}>{h.acao}</span>
            <span className="flex-1" style={{ minWidth: 200 }}>{h.detalhe}</span>
          </div>
        ))}
      </section>

      <section id="config" className="card flex flex-col gap-3">
        <TituloCard icone="gear">Configuração dos pagamentos</TituloCard>
        <form action={salvarConfigPagamento} className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1"><span className="label">VIEWS (BASE): MESES DEPOIS</span><input className="input" type="number" name="defasagem_base" min={0} max={12} defaultValue={cfg.defasagemBase} style={{ width: 120 }} /></label>
          <label className="flex flex-col gap-1"><span className="label">BÔNUS: MESES DEPOIS</span><input className="input" type="number" name="defasagem_bonus" min={0} max={12} defaultValue={cfg.defasagemBonus} style={{ width: 120 }} /></label>
          <label className="flex flex-col gap-1"><span className="label">EM DIA ATÉ O DIA</span><input className="input" type="number" name="dia_vencimento" min={1} max={28} defaultValue={cfg.diaVencimento} style={{ width: 120 }} /></label>
          <button className="btn-line" type="submit" style={{ minHeight: 42 }}>Salvar</button>
        </form>
        <p style={{ margin: 0, fontSize: 12, color: "var(--muted)" }}>Vale para os meses fechados daqui para frente. Depois do dia escolhido, o que não foi pago aparece como 🔴 Atrasado.</p>
      </section>
    </>
  );
}
