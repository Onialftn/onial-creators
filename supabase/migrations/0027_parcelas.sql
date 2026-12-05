-- Pagamentos em parcelas (regra do gestor de 05/12/2026): views (base) pagas 2 meses depois, bônus no mês seguinte.
-- Transição: base de novembro/2026 = 50% em dezembro/2026 + 50% em janeiro/2027.
-- Não apaga nem muda nada do que já existe: a tabela pagamentos continua guardando o fechamento de cada mês.

create table if not exists public.config_pagamento (
  id smallint primary key default 1 check (id = 1),
  defasagem_base smallint not null default 2 check (defasagem_base between 0 and 12),
  defasagem_bonus smallint not null default 1 check (defasagem_bonus between 0 and 12),
  dia_vencimento smallint not null default 10 check (dia_vencimento between 1 and 28),
  atualizado_em timestamptz not null default now()
);
insert into public.config_pagamento (id) values (1) on conflict (id) do nothing;

-- cada parte a pagar: de qual mês trabalhado, em que mês paga, base ou bônus, quanto
-- (on delete restrict: o que falta pagar nunca some, mesmo se alguém sair da equipe)
create table if not exists public.parcelas (
  id uuid primary key default gen_random_uuid(),
  criador_id uuid not null references public.perfis (id) on delete restrict,
  mes_referencia text not null check (mes_referencia ~ '^\d{4}-\d{2}$'),
  mes_pagamento text not null check (mes_pagamento ~ '^\d{4}-\d{2}$'),
  tipo text not null check (tipo in ('base', 'bonus')),
  valor_centavos bigint not null check (valor_centavos >= 0),
  percentual numeric(9,4) not null default 100,
  criado_em timestamptz not null default now()
);
create index if not exists parcelas_criador on public.parcelas (criador_id, mes_pagamento);

-- cada pagamento feito pelo gestor (o valor é descontado das parcelas da mais antiga para a mais nova)
create table if not exists public.lancamentos_pagamento (
  id uuid primary key default gen_random_uuid(),
  criador_id uuid not null references public.perfis (id) on delete restrict,
  valor_centavos bigint not null check (valor_centavos > 0),
  pago_em timestamptz not null default now(),
  mes_pagamento text check (mes_pagamento ~ '^\d{4}-\d{2}$'),
  observacao text not null default '',
  registrado_por uuid references public.perfis (id) on delete set null,
  chave text unique,          -- impede registrar o mesmo pagamento duas vezes (clique duplo)
  criado_em timestamptz not null default now()
);
create index if not exists lancamentos_criador on public.lancamentos_pagamento (criador_id, pago_em);

-- tudo o que muda no dinheiro fica anotado
create table if not exists public.historico_financeiro (
  id uuid primary key default gen_random_uuid(),
  criador_id uuid references public.perfis (id) on delete set null,
  acao text not null,
  detalhe text not null default '',
  valor_centavos bigint,
  feito_por uuid references public.perfis (id) on delete set null,
  em timestamptz not null default now()
);
create index if not exists historico_financeiro_em on public.historico_financeiro (em desc);

alter table public.config_pagamento enable row level security;
alter table public.parcelas enable row level security;
alter table public.lancamentos_pagamento enable row level security;
alter table public.historico_financeiro enable row level security;
drop policy if exists "config_pagamento: equipe lê" on public.config_pagamento;
create policy "config_pagamento: equipe lê" on public.config_pagamento for select to authenticated using (true);
drop policy if exists "parcelas: dono e gestor leem" on public.parcelas;
create policy "parcelas: dono e gestor leem" on public.parcelas for select to authenticated using (criador_id = auth.uid() or public.e_gestor());
drop policy if exists "lancamentos: dono e gestor leem" on public.lancamentos_pagamento;
create policy "lancamentos: dono e gestor leem" on public.lancamentos_pagamento for select to authenticated using (criador_id = auth.uid() or public.e_gestor());
drop policy if exists "historico_financeiro: dono e gestor leem" on public.historico_financeiro;
create policy "historico_financeiro: dono e gestor leem" on public.historico_financeiro for select to authenticated using (criador_id = auth.uid() or public.e_gestor());
revoke all on public.config_pagamento, public.parcelas, public.lancamentos_pagamento, public.historico_financeiro from anon;
revoke insert, update, delete on public.config_pagamento, public.parcelas, public.lancamentos_pagamento, public.historico_financeiro from authenticated;
grant select on public.config_pagamento, public.parcelas, public.lancamentos_pagamento, public.historico_financeiro to authenticated;

-- Passa os meses já fechados para parcelas (só uma vez, só para quem recebe):
-- - meses pagos: regra antiga (tudo no mês seguinte) + o pagamento feito, com a data dele;
-- - novembro/2026 em aberto: transição (base 50% dez + 50% jan, bônus em dez);
-- - outro mês em aberto: antes de nov/2026 regra antiga, depois regra nova.
do $$
begin
  if exists (select 1 from public.parcelas) then return; end if;

  -- base
  insert into public.parcelas (criador_id, mes_referencia, mes_pagamento, tipo, valor_centavos, percentual)
  select pg.criador_id, pg.mes, to_char(to_date(pg.mes || '-01', 'YYYY-MM-DD') + make_interval(months => d.depois), 'YYYY-MM'), 'base',
         case when d.ultima then pg.bruto_centavos - (pg.bruto_centavos * (100 - d.pct) / 100) else pg.bruto_centavos * d.pct / 100 end, d.pct
  from public.pagamentos pg
  join public.perfis p on p.id = pg.criador_id and coalesce(p.recebe, true)
  cross join lateral (
    select * from (values
      (1, 100, true, pg.status = 'pago' or pg.mes < '2026-11'),
      (1, 50, false, pg.status <> 'pago' and pg.mes = '2026-11'),
      (2, 50, true, pg.status <> 'pago' and pg.mes = '2026-11'),
      (2, 100, true, pg.status <> 'pago' and pg.mes > '2026-11')
    ) v(depois, pct, ultima, vale) where vale
  ) d;

  -- bônus (constância + meta + gravações + extras = total − bruto), sempre inteiro
  insert into public.parcelas (criador_id, mes_referencia, mes_pagamento, tipo, valor_centavos, percentual)
  select pg.criador_id, pg.mes, to_char(to_date(pg.mes || '-01', 'YYYY-MM-DD') + interval '1 month', 'YYYY-MM'), 'bonus',
         greatest(0, pg.total_centavos - pg.bruto_centavos), 100
  from public.pagamentos pg
  join public.perfis p on p.id = pg.criador_id and coalesce(p.recebe, true);

  -- pagamentos já feitos
  insert into public.lancamentos_pagamento (criador_id, valor_centavos, pago_em, mes_pagamento, observacao, chave)
  select pg.criador_id, pg.total_centavos, coalesce(pg.pago_em, now()), to_char(to_date(pg.mes || '-01', 'YYYY-MM-DD') + interval '1 month', 'YYYY-MM'),
         'Pagamento de ' || pg.mes || ' (antes das parcelas)', 'migracao:' || pg.id
  from public.pagamentos pg
  join public.perfis p on p.id = pg.criador_id and coalesce(p.recebe, true)
  where pg.status = 'pago' and pg.total_centavos > 0;

  insert into public.historico_financeiro (criador_id, acao, detalhe, valor_centavos)
  select pg.criador_id, 'Parcelas criadas', 'Mês ' || pg.mes || ' passado para a regra de parcelas (dados já existentes)', pg.total_centavos
  from public.pagamentos pg
  join public.perfis p on p.id = pg.criador_id and coalesce(p.recebe, true);
end $$;

select (select count(*) from public.parcelas) as parcelas,
       (select count(*) from public.lancamentos_pagamento) as pagamentos_feitos,
       (select coalesce(sum(valor_centavos), 0) from public.parcelas where mes_pagamento = '2026-12') / 100.0 as reais_dezembro;
