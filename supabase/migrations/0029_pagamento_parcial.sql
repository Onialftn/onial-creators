-- Pagamento parcial (pedido do gestor): quanto já foi pago do mês e para que mês ficou o resto.
alter table public.pagamentos add column if not exists pago_centavos bigint not null default 0;
alter table public.pagamentos add column if not exists resto_para text check (resto_para is null or resto_para ~ '^\d{4}-\d{2}$');
update public.pagamentos set pago_centavos = total_centavos where status = 'pago' and pago_centavos = 0;
select count(*) filter (where status = 'pago') as pagos, count(*) filter (where status <> 'pago') as a_pagar from public.pagamentos;
