-- rastreio_previa: nome e logo da loja para token válido; nulo para token inválido/expirado.
\set ON_ERROR_STOP 1
begin;
do $t$
declare d uuid; e uuid; tk text; r jsonb;
begin
  select id into d from public.depositos order by created_at limit 1;
  select id into e from public.entregas where deposito_id = d limit 1;
  if e is null then raise notice 'sem entrega no seed: pulado'; return; end if;
  insert into public.entrega_rastreios(entrega_id, deposito_id) values (e, d)
    on conflict (entrega_id) do update set expira_em = now() + interval '1 hour', ativo = true
    returning token into tk;
  update public.empresa_config set logo_url = 'https://exemplo.test/logo.png', nome_fantasia = 'Loja Prévia' where deposito_id = d;
  set local role anon;
  r := public.rastreio_previa(tk);
  reset role;
  if r->>'nome' is distinct from (select coalesce(nullif(btrim(nome_fantasia),''), (select nome from public.depositos where id=d)) from public.empresa_config where deposito_id=d)
     and r->>'nome' is null then raise exception 'previa: nome ausente (%)', r; end if;
  if (select count(*) from public.empresa_config where deposito_id = d) > 0 and r->>'logo' <> 'https://exemplo.test/logo.png' then raise exception 'previa: logo errada (%)', r; end if;
  if r ? 'latitude' or r ? 'destino' then raise exception 'previa: vazou dado da entrega'; end if;
  if public.rastreio_previa('x') is not null then raise exception 'previa: token inválido devolveu algo'; end if;
  update public.entrega_rastreios set expira_em = now() - interval '1 minute' where token = tk;
  if public.rastreio_previa(tk) is not null then raise exception 'previa: token expirado devolveu algo'; end if;
  raise notice 'previa-rastreio: ok';
end $t$;
rollback;
