-- Zerar faltas de um criador (pedido do gestor): as faltas dele só contam a partir desta data.
alter table public.perfis add column if not exists contar_faltas_desde date;
