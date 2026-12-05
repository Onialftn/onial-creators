-- Tirar da equipe (pedido do gestor): o criador sai, mas nada é apagado.
-- desligado_em = primeiro dia em que ele já não faz parte. Meses a partir dele não são fechados nem pagos.
alter table public.perfis add column if not exists desligado_em date;
select count(*) as pronto from information_schema.columns where table_name = 'perfis' and column_name = 'desligado_em';
