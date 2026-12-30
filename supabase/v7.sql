-- v7: aviso antes de que caduque la llave de Garmin
alter table public.garmin_links add column if not exists key_expires timestamptz;
alter table public.garmin_links add column if not exists expiry_warned smallint not null default 0;  -- 0 nada, 1 avisado 14 días, 2 avisado caducada
update public.garmin_links set key_expires = linked_at + interval '1 year' where key_expires is null;

create or replace function public.garmin_status(p_token text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare p public.players; g public.garmin_links;
begin
  p := public.rf_player(p_token);
  select * into g from public.garmin_links where player_id = p.id;
  if not found then return jsonb_build_object('linked', false); end if;
  return jsonb_build_object('linked', true, 'linked_at', g.linked_at, 'last_ok', g.last_ok,
    'last_try', g.last_try, 'last_error', g.last_error, 'last_count', g.last_count,
    'key_hint', right(g.api_key, 4), 'key_expires', g.key_expires,
    'days_left', case when g.key_expires is null then null
                      else greatest(0, ceil(extract(epoch from (g.key_expires - now())) / 86400))::int end);
end $$;

drop function if exists public.garmin_link(text, text);
create or replace function public.garmin_link(p_token text, p_key text, p_days int default 365)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare p public.players; k text := btrim(coalesce(p_key, '')); d int := coalesce(p_days, 365);
begin
  p := public.rf_player(p_token);
  if length(k) < 20 or length(k) > 4000 or k ~ '\s' then
    raise exception 'Esa no parece una llave de Garmin. Cópiala completa desde Garmin Connect.';
  end if;
  if d not in (30, 90, 180, 365) then d := 365; end if;
  insert into public.garmin_links (player_id, api_key, key_expires) values (p.id, k, now() + make_interval(days => d))
  on conflict (player_id) do update set api_key = excluded.api_key, bearer = null, bearer_exp = null,
    linked_at = now(), first_done = false, last_error = null,
    key_expires = excluded.key_expires, expiry_warned = 0;
  perform public.rf_garmin_kick(p_token);
  return public.garmin_status(p_token);
end $$;

-- Corregir cuánto dura la llave ya guardada (cuenta desde que se pegó)
create or replace function public.garmin_set_days(p_token text, p_days int)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare p public.players;
begin
  p := public.rf_player(p_token);
  if p_days not in (30, 90, 180, 365) then raise exception 'Duración no válida'; end if;
  update public.garmin_links set key_expires = linked_at + make_interval(days => p_days), expiry_warned = 0
   where player_id = p.id;
  return public.garmin_status(p_token);
end $$;

-- Diario: avisa 14 días antes y el día que caduca (llega como notificación y push)
create or replace function public.rf_garmin_expiry_check()
returns int language plpgsql volatile security definer set search_path = public as $$
declare r record; n int := 0; dl int;
begin
  for r in select * from public.garmin_links
            where key_expires is not null
              and ((key_expires <= now() + interval '14 days' and expiry_warned < 1)
                or (key_expires <= now() and expiry_warned < 2))
  loop
    dl := greatest(0, ceil(extract(epoch from (r.key_expires - now())) / 86400))::int;
    insert into public.notifications (player_id, kind, title, body, data)
    values (r.player_id, 'garmin_key',
      case when dl = 0 then 'Tu llave de Garmin caducó' else 'Tu llave de Garmin caduca pronto' end,
      case when dl = 0 then 'Tus entrenos ya no llegan. Crea una llave nueva en Garmin Connect y pégala en la app (2 minutos).'
           else format('Caduca en %s días. Crea una nueva en Garmin Connect y pégala en la app para que tus entrenos sigan llegando.', dl) end,
      jsonb_build_object('screen', 'garmin'));
    update public.garmin_links set expiry_warned = case when dl = 0 then 2 else 1 end where player_id = r.player_id;
    n := n + 1;
  end loop;
  return n;
end $$;
revoke execute on function public.rf_garmin_expiry_check() from public, anon, authenticated;

select cron.unschedule('garmin-expiry') where exists (select 1 from cron.job where jobname = 'garmin-expiry');
select cron.schedule('garmin-expiry', '0 15 * * *', 'select public.rf_garmin_expiry_check()');  -- 9:00 CDMX
