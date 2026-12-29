-- Fim do reinício mensal do número do anúncio. Pode ser rodado mais de uma vez.
-- Próprias: série única a partir de 1001, sem recomeçar.
-- Parceiros: menor número livre da faixa (nenhuma carta dele usando, aberta ou vendida).

begin;

create or replace function public.atribuir_numero_sequencial()
returns trigger
language plpgsql
as $$
declare
  faixa int;
begin
  if TG_TABLE_NAME = 'cartas_proprias' then
    perform pg_advisory_xact_lock(hashtext('numero_sequencial_proprias'));

    select coalesce(valor::int, 1001) into faixa
      from public.configuracoes where chave = 'faixa_inicial_proprias';

    if faixa is not null then
      select greatest(coalesce(max(numero_sequencial), faixa - 1) + 1, faixa) into new.numero_sequencial
        from public.cartas_proprias;
    end if;
  else
    perform pg_advisory_xact_lock(hashtext('numero_sequencial_parceiro_' || new.parceiro_id));

    select faixa_inicial into faixa
      from public.parceiros where id = new.parceiro_id;

    if faixa is not null then
      select min(n) into new.numero_sequencial
        from generate_series(faixa, faixa + (select count(*)::int from public.cartas_parceiros
                                              where parceiro_id = new.parceiro_id)) as n
        where not exists (select 1 from public.cartas_parceiros
                           where parceiro_id = new.parceiro_id and numero_sequencial = n);
    end if;
  end if;

  if faixa is null then
    raise exception 'faixa_inicial não configurada para esta origem (tabela=%)', TG_TABLE_NAME;
  end if;

  return new;
end;
$$;

insert into public.configuracoes (chave, valor) values ('faixa_inicial_proprias', '1001')
on conflict (chave) do update set valor = '1001';

-- As próprias ainda abertas entram na série nova, na ordem em que estavam.
with base as (
  select greatest(coalesce(max(numero_sequencial), 1000), 1000) as ultimo from public.cartas_proprias
), abertas as (
  select id, row_number() over (order by numero_sequencial, id) as ordem
    from public.cartas_proprias
    where vendida_em is null and coalesce(numero_sequencial, 0) < 1001
)
update public.cartas_proprias c
  set numero_sequencial = base.ultimo + abertas.ordem
  from abertas, base
  where c.id = abertas.id;

commit;
