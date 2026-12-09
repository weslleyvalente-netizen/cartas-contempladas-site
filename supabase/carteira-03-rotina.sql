-- Carteira Própria: atualização automática pelo Newkey. Rodar depois de
-- carteira-02-newkey.sql. Pode ser rodado mais de uma vez.
-- Não usa carteira_sincronizacoes: lá fica a data da planilha, e uma rodada do
-- robô não pode bloquear a importação dela.

begin;

alter table public.carteira_cotas
  add column if not exists portal_parcela_valor numeric(12,2),
  add column if not exists portal_assembleia date,
  add column if not exists transferida_em timestamptz;

create table if not exists public.carteira_rodadas (
  id bigint generated always as identity primary key,
  rodada text not null unique,
  origem text not null check (origem in ('agendada','manual')),
  inicio timestamptz not null,
  fim timestamptz not null,
  total int not null,
  lidas int not null,
  interrompida text,
  mudancas jsonb not null default '[]',
  falhas jsonb not null default '[]',
  created_at timestamptz not null default now()
);

alter table public.carteira_rodadas enable row level security;
alter table public.carteira_rodadas force row level security;
drop policy if exists carteira_rodadas_admin on public.carteira_rodadas;
create policy carteira_rodadas_admin on public.carteira_rodadas for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
revoke all on public.carteira_rodadas from anon, authenticated;
grant select, insert on public.carteira_rodadas to authenticated;

-- Cota excluída continua ficando só com a chave.
create or replace function public.carteira_limpar_excluida()
returns trigger
language plpgsql
as $$
begin
  if new.vinculo = 'excluida' then
    if exists (select 1 from public.carteira_lancamentos where cota_id = new.id) then
      raise exception 'Esta cota tem lançamentos financeiros. Apague os lançamentos antes de excluir.';
    end if;
    new.bem := null; new.valor_bem := null; new.data_venda := null; new.data_vencimento := null;
    new.data_cancelamento := null; new.data_contemplacao := null; new.tipo_contemplacao := null;
    new.data_entrega := null; new.data_encerramento := null; new.valor_pago_adm := null;
    new.percentual_a_pagar := null; new.parcelas_pagas := null; new.parcelas_a_pagar := null;
    new.parcelas_atraso := 0; new.estrategia := null; new.observacoes := null;
    new.carta_propria_id := null; new.ausente_na_ultima := false; new.ultima_sincronizacao := null;
    new.portal_situacao := null; new.portal_data := null; new.portal_tipo := null;
    new.portal_entrega := null; new.portal_lance_valor := null; new.portal_lance_vencimento := null;
    new.portal_consultado_em := null; new.portal_parcela_valor := null; new.portal_assembleia := null;
    new.transferida_em := null;
  end if;
  return new;
end;
$$;

commit;
