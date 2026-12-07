-- Carteira Própria (etapa 1). Rodar no SQL Editor do projeto catalogo-motos.
-- Pode ser rodado mais de uma vez. Só cria objetos carteira_*; usa a função
-- public.is_admin() que já existe e NÃO a recria (ela é compartilhada com o
-- catálogo e o admin de cartas).

begin;

create table if not exists public.carteira_titulares (
  id bigint generated always as identity primary key,
  nome text not null unique,
  nomes_portal text[] not null check (cardinality(nomes_portal) > 0),
  ativo boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.carteira_cotas (
  id bigint generated always as identity primary key,
  titular_id bigint not null references public.carteira_titulares(id),
  administradora text not null default 'YAMAHA',
  contrato text not null,
  grupo text not null,
  cota text not null,
  vinculo text not null default 'a_confirmar' check (vinculo in ('a_confirmar','confirmada','excluida')),
  bem text,
  valor_bem numeric(12,2),
  data_venda date,
  data_vencimento date,
  data_cancelamento date,
  data_contemplacao date,
  tipo_contemplacao text,
  data_entrega date,
  data_encerramento date,
  valor_pago_adm numeric(12,2),
  percentual_a_pagar numeric(9,4),
  parcelas_pagas int,
  parcelas_a_pagar int,
  parcelas_atraso int not null default 0,
  estrategia text check (estrategia in ('lance','sorteio')),
  observacoes text,
  carta_propria_id bigint unique references public.cartas_proprias(id) on delete set null,
  ausente_na_ultima boolean not null default false,
  ultima_sincronizacao timestamptz,
  created_at timestamptz not null default now(),
  unique (administradora, contrato)
);

create table if not exists public.carteira_lancamentos (
  id bigint generated always as identity primary key,
  cota_id bigint not null references public.carteira_cotas(id),
  tipo text not null check (tipo in ('aquisicao','parcela','lance','venda','outro')),
  data date not null,
  valor numeric(12,2) not null check (valor > 0),
  descricao text,
  created_at timestamptz not null default now()
);

create table if not exists public.carteira_sincronizacoes (
  id bigint generated always as identity primary key,
  origem text not null default 'planilha' check (origem in ('planilha','servidor')),
  arquivo text,
  data_dados timestamptz not null default now(),
  novas int not null default 0,
  atualizadas int not null default 0,
  ausentes int not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.carteira_alteracoes (
  id bigint generated always as identity primary key,
  cota_id bigint not null references public.carteira_cotas(id),
  sincronizacao_id bigint references public.carteira_sincronizacoes(id),
  campo text not null,
  de text,
  para text,
  created_at timestamptz not null default now()
);

create index if not exists carteira_cotas_titular_idx on public.carteira_cotas (titular_id);
create index if not exists carteira_lancamentos_cota_idx on public.carteira_lancamentos (cota_id);
create index if not exists carteira_alteracoes_cota_idx on public.carteira_alteracoes (cota_id);

-- Cota excluída (consórcio pessoal) fica só com a chave, sem valores.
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
  end if;
  return new;
end;
$$;

drop trigger if exists carteira_cotas_limpar_excluida on public.carteira_cotas;
create trigger carteira_cotas_limpar_excluida
  before insert or update on public.carteira_cotas
  for each row execute function public.carteira_limpar_excluida();

-- Importa tudo numa transação: ou entra inteiro, ou nada muda.
-- p_data_dados é a data do arquivo (quando foi baixado do portal), não a da
-- importação: é ela que diz o quanto os dados estão velhos.
create or replace function public.carteira_importar(p_cotas jsonb, p_arquivo text, p_data_dados timestamptz)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_sync bigint;
  v_item jsonb;
  v_novo public.carteira_cotas;
  v_atual public.carteira_cotas;
  v_campo text;
  v_novas int := 0;
  v_atualizadas int := 0;
  v_ausentes int := 0;
begin
  if not public.is_admin() then
    raise exception 'not authenticated';
  end if;
  if p_cotas is null or jsonb_array_length(p_cotas) = 0 then
    raise exception 'Nenhuma cota dos titulares na planilha. Nada foi alterado.';
  end if;

  p_data_dados := least(coalesce(p_data_dados, now()), now());
  if p_data_dados < (select max(data_dados) from carteira_sincronizacoes) then
    raise exception 'Esta planilha é mais antiga que a última importada. Baixe uma nova no portal. Nada foi alterado.';
  end if;

  insert into carteira_sincronizacoes (arquivo, data_dados) values (p_arquivo, p_data_dados) returning id into v_sync;

  for v_item in select * from jsonb_array_elements(p_cotas) loop
    v_novo := jsonb_populate_record(null::carteira_cotas, v_item);

    select * into v_atual from carteira_cotas
      where administradora = 'YAMAHA' and contrato = v_novo.contrato;

    if not found then
      if coalesce((v_item->>'ativa')::boolean, false) then
        insert into carteira_cotas (titular_id, contrato, grupo, cota, bem, valor_bem, data_venda,
          data_vencimento, data_cancelamento, data_contemplacao, tipo_contemplacao, data_entrega,
          data_encerramento, valor_pago_adm, percentual_a_pagar, parcelas_pagas, parcelas_a_pagar,
          parcelas_atraso, ultima_sincronizacao)
        values (v_novo.titular_id, v_novo.contrato, v_novo.grupo, v_novo.cota, v_novo.bem, v_novo.valor_bem,
          v_novo.data_venda, v_novo.data_vencimento, v_novo.data_cancelamento, v_novo.data_contemplacao,
          v_novo.tipo_contemplacao, v_novo.data_entrega, v_novo.data_encerramento, v_novo.valor_pago_adm,
          v_novo.percentual_a_pagar, v_novo.parcelas_pagas, v_novo.parcelas_a_pagar,
          coalesce(v_novo.parcelas_atraso, 0), p_data_dados);
        v_novas := v_novas + 1;
      end if;
    elsif v_atual.vinculo <> 'excluida' then
      -- Registra mudanças só de quem já tinha sido sincronizado (uma cota
      -- recém-reincluída está vazia e geraria "mudanças" falsas).
      if v_atual.ultima_sincronizacao is not null then
        foreach v_campo in array array['valor_bem','data_contemplacao','data_entrega','data_cancelamento',
          'parcelas_pagas','parcelas_a_pagar','parcelas_atraso','data_vencimento'] loop
          if (to_jsonb(v_atual)->>v_campo) is distinct from (to_jsonb(v_novo)->>v_campo) then
            insert into carteira_alteracoes (cota_id, sincronizacao_id, campo, de, para)
            values (v_atual.id, v_sync, v_campo, to_jsonb(v_atual)->>v_campo, to_jsonb(v_novo)->>v_campo);
          end if;
        end loop;
      end if;

      update carteira_cotas set
        titular_id = v_novo.titular_id, grupo = v_novo.grupo, cota = v_novo.cota, bem = v_novo.bem,
        valor_bem = v_novo.valor_bem, data_venda = v_novo.data_venda,
        data_vencimento = v_novo.data_vencimento, data_cancelamento = v_novo.data_cancelamento,
        data_contemplacao = v_novo.data_contemplacao, tipo_contemplacao = v_novo.tipo_contemplacao,
        data_entrega = v_novo.data_entrega, data_encerramento = v_novo.data_encerramento,
        valor_pago_adm = v_novo.valor_pago_adm, percentual_a_pagar = v_novo.percentual_a_pagar,
        parcelas_pagas = v_novo.parcelas_pagas, parcelas_a_pagar = v_novo.parcelas_a_pagar,
        parcelas_atraso = coalesce(v_novo.parcelas_atraso, 0),
        ausente_na_ultima = false, ultima_sincronizacao = p_data_dados
      where id = v_atual.id;
      v_atualizadas := v_atualizadas + 1;
    end if;
  end loop;

  update carteira_cotas c set ausente_na_ultima = true
  where c.vinculo <> 'excluida'
    and c.data_cancelamento is null
    and c.titular_id in (select id from carteira_titulares where ativo)
    and c.contrato not in (select x->>'contrato' from jsonb_array_elements(p_cotas) x);
  get diagnostics v_ausentes = row_count;

  -- Liga a cota à carta já cadastrada no site (mesmo grupo e cota), só
  -- quando a correspondência é única dos dois lados.
  with pares as (
    select c.id as cota_id, p.id as carta_id,
           count(*) over (partition by c.id) as cartas_da_cota,
           count(*) over (partition by p.id) as cotas_da_carta
    from carteira_cotas c
    join cartas_proprias p
      on upper(p.administradora) = c.administradora
     and ltrim(regexp_replace(p.grupo, '\D', '', 'g'), '0') = ltrim(c.grupo, '0')
     and ltrim(split_part(p.cota, '-', 1), '0 ') = ltrim(c.cota, '0')
    where c.vinculo <> 'excluida' and c.data_cancelamento is null
  )
  update carteira_cotas c set carta_propria_id = pares.carta_id
  from pares
  where c.id = pares.cota_id and c.carta_propria_id is null
    and pares.cartas_da_cota = 1 and pares.cotas_da_carta = 1
    and not exists (select 1 from carteira_cotas o where o.carta_propria_id = pares.carta_id);

  update carteira_sincronizacoes
    set novas = v_novas, atualizadas = v_atualizadas, ausentes = v_ausentes
    where id = v_sync;

  return jsonb_build_object('novas', v_novas, 'atualizadas', v_atualizadas, 'ausentes', v_ausentes);
end;
$$;

-- Acesso: só o administrador. Visitante do site não enxerga nada daqui.
do $$
declare t text;
begin
  foreach t in array array['carteira_titulares','carteira_cotas','carteira_lancamentos',
                           'carteira_sincronizacoes','carteira_alteracoes'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('drop policy if exists %I on public.%I', t || '_admin', t);
    execute format('create policy %I on public.%I for all to authenticated using (public.is_admin()) with check (public.is_admin())', t || '_admin', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;

-- Cotas e titulares nunca são apagados (histórico); lançamento errado pode.
grant select, insert, update on public.carteira_titulares, public.carteira_cotas,
  public.carteira_sincronizacoes to authenticated;
grant select, insert on public.carteira_alteracoes to authenticated;
grant select, insert, delete on public.carteira_lancamentos to authenticated;

revoke execute on function public.carteira_importar(jsonb, text, timestamptz) from public, anon;
grant execute on function public.carteira_importar(jsonb, text, timestamptz) to authenticated;

commit;
