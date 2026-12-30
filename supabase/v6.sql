-- ============================================================
--  Reto Fitness — v6 (correr después de v5; se puede repetir)
--  Garmin directo por su API personal (Android y iPhone)
--  Necesita las extensiones pg_net (ya activa) y pg_cron.
-- ============================================================

create extension if not exists pg_cron;

create table if not exists public.garmin_links (
  player_id   uuid primary key references public.players(id) on delete cascade,
  api_key     text not null,
  bearer      text,
  bearer_exp  timestamptz,
  linked_at   timestamptz not null default now(),
  first_done  boolean not null default false,
  last_try    timestamptz,
  last_ok     timestamptz,
  last_error  text,
  last_count  int not null default 0
);
alter table public.garmin_links enable row level security;   -- nadie la lee directo: solo funciones

-- URL de la función que sincroniza (se guarda al desplegarla)
insert into public.app_config (key, value) values ('garmin_fn_url', null) on conflict (key) do nothing;

-- Pide una sincronización ya (para una persona o para todos)
create or replace function public.rf_garmin_kick(p_player_token text default null)
returns void language plpgsql volatile security definer set search_path = public as $$
declare url text; secret text;
begin
  select value into url from public.app_config where key = 'garmin_fn_url';
  if url is null or to_regproc('net.http_post') is null then return; end if;
  select value into secret from public.app_config where key = 'push_secret';
  execute 'select net.http_post(url := $1, body := $2, headers := $3, timeout_milliseconds := 60000)'
    using url,
          case when p_player_token is null then '{}'::jsonb else jsonb_build_object('player_token', p_player_token) end,
          jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', secret);
exception when others then
  return;
end $$;

-- Estado para la app (nunca devuelve la llave)
create or replace function public.garmin_status(p_token text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare p public.players; g public.garmin_links;
begin
  p := public.rf_player(p_token);
  select * into g from public.garmin_links where player_id = p.id;
  if not found then return jsonb_build_object('linked', false); end if;
  return jsonb_build_object('linked', true, 'linked_at', g.linked_at, 'last_ok', g.last_ok,
    'last_try', g.last_try, 'last_error', g.last_error, 'last_count', g.last_count,
    'key_hint', right(g.api_key, 4));
end $$;

create or replace function public.garmin_link(p_token text, p_key text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare p public.players; k text := btrim(coalesce(p_key, ''));
begin
  p := public.rf_player(p_token);
  if length(k) < 20 or length(k) > 4000 or k ~ '\s' then
    raise exception 'Esa no parece una llave de Garmin. Cópiala completa desde Garmin Connect.';
  end if;
  insert into public.garmin_links (player_id, api_key) values (p.id, k)
  on conflict (player_id) do update set api_key = excluded.api_key, bearer = null, bearer_exp = null,
    linked_at = now(), first_done = false, last_error = null;
  perform public.rf_garmin_kick(p_token);
  return public.garmin_status(p_token);
end $$;

create or replace function public.garmin_unlink(p_token text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare p public.players;
begin
  p := public.rf_player(p_token);
  delete from public.garmin_links where player_id = p.id;
  return jsonb_build_object('linked', false);
end $$;

create or replace function public.garmin_sync_now(p_token text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare p public.players;
begin
  p := public.rf_player(p_token);
  if not exists (select 1 from public.garmin_links where player_id = p.id) then
    return jsonb_build_object('linked', false);
  end if;
  perform public.rf_garmin_kick(p_token);
  return public.garmin_status(p_token);
end $$;

-- Solo para la función del servidor (con el secreto compartido)
create or replace function public.rf_garmin_due(p_secret text, p_player_token text default null)
returns table (player_id uuid, player_token text, api_key text, bearer text, bearer_exp timestamptz, first_done boolean)
language plpgsql stable security definer set search_path = public as $$
begin
  if p_secret is distinct from (select value from public.app_config where key = 'push_secret') then
    raise exception 'no autorizado';
  end if;
  return query
    select g.player_id, pl.token, g.api_key, g.bearer, g.bearer_exp, g.first_done
      from public.garmin_links g join public.players pl on pl.id = g.player_id
     where p_player_token is null or pl.token = p_player_token
     order by g.last_try nulls first
     limit 200;
end $$;

create or replace function public.rf_garmin_save(p_secret text, p_player_id uuid, p_bearer text,
  p_bearer_exp timestamptz, p_error text, p_count int)
returns void language plpgsql volatile security definer set search_path = public as $$
begin
  if p_secret is distinct from (select value from public.app_config where key = 'push_secret') then
    raise exception 'no autorizado';
  end if;
  update public.garmin_links set
    bearer = coalesce(p_bearer, bearer),
    last_try = now(), last_error = p_error,
    last_ok = case when p_error is null then now() else last_ok end,
    first_done = first_done or p_error is null,
    last_count = case when p_error is null then coalesce(p_count, 0) else last_count end,
    bearer_exp = case when p_error ilike '%llave%' then null else coalesce(p_bearer_exp, bearer_exp) end
  where player_id = p_player_id;
end $$;

revoke all on public.garmin_links from anon, authenticated;
grant execute on function public.garmin_status(text) to anon;
grant execute on function public.garmin_link(text, text) to anon;
grant execute on function public.garmin_unlink(text) to anon;
grant execute on function public.garmin_sync_now(text) to anon;
grant execute on function public.rf_garmin_due(text, text) to anon;
grant execute on function public.rf_garmin_save(text, uuid, text, timestamptz, text, int) to anon;
revoke execute on function public.rf_garmin_kick(text) from anon, authenticated, public;

-- Cada 15 minutos, el servidor revisa Garmin de todos
do $$
begin
  perform cron.unschedule('garmin-sync') where exists (select 1 from cron.job where jobname = 'garmin-sync');
  perform cron.schedule('garmin-sync', '*/15 * * * *', 'select public.rf_garmin_kick(null)');
end $$;
