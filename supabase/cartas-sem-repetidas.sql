-- Uma cota só pode ter um anúncio em cartas_proprias, aberto ou vendido.
-- Rodar no SQL Editor do projeto catalogo-motos; pode rodar mais de uma vez.
-- Se já houver repetida, o índice não é criado e nada muda.
-- Anúncio sem grupo ou cota fica de fora (o admin passou a exigir os dois).

create unique index if not exists cartas_proprias_cota_unica on public.cartas_proprias (
  (upper(btrim(administradora))),
  (ltrim(regexp_replace(split_part(grupo, '-', 1), '\D', '', 'g'), '0')),
  (ltrim(regexp_replace(split_part(cota, '-', 1), '\D', '', 'g'), '0'))
)
where ltrim(regexp_replace(split_part(grupo, '-', 1), '\D', '', 'g'), '0') <> ''
  and ltrim(regexp_replace(split_part(cota, '-', 1), '\D', '', 'g'), '0') <> '';
