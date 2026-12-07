-- Carteira Própria: contemplação confirmada no Newkey. Rodar depois de
-- carteira.sql. Pode ser rodado mais de uma vez. A importação da planilha não
-- toca nestas colunas.

begin;

alter table public.carteira_cotas
  add column if not exists portal_situacao text
    check (portal_situacao in ('contemplada','lance_a_pagar','desclassificada','nao_contemplada')),
  add column if not exists portal_data date,
  add column if not exists portal_tipo text,
  add column if not exists portal_entrega date,
  add column if not exists portal_lance_valor numeric(12,2),
  add column if not exists portal_lance_vencimento date,
  add column if not exists portal_consultado_em timestamptz;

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
    new.portal_consultado_em := null;
  end if;
  return new;
end;
$$;

-- Histórico: toda mudança da situação confirmada fica registrada.
create or replace function public.carteira_registrar_confirmacao()
returns trigger
language plpgsql
as $$
begin
  if new.vinculo <> 'excluida' and new.portal_situacao is distinct from old.portal_situacao then
    insert into public.carteira_alteracoes (cota_id, campo, de, para)
    values (new.id, 'portal_situacao', old.portal_situacao, new.portal_situacao);
  end if;
  return new;
end;
$$;

drop trigger if exists carteira_cotas_registrar_confirmacao on public.carteira_cotas;
create trigger carteira_cotas_registrar_confirmacao
  after update on public.carteira_cotas
  for each row execute function public.carteira_registrar_confirmacao();

commit;
