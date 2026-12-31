-- v10: rutas GPS de Garmin (mapa en el detalle del entreno y miniatura en la lista)
create table if not exists public.activity_routes (
  activity_id bigint primary key references public.activities(id) on delete cascade,
  points      jsonb not null,           -- [[lat, lng, pulso|null, velocidad m/s|null], ...] (≤ 500)
  thumb       jsonb,                    -- [[lat, lng], ...] (≈ 40) para la miniatura
  created_at  timestamptz not null default now()
);
alter table public.activity_routes enable row level security;
revoke all on public.activity_routes from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then execute 'revoke all on public.activity_routes from anon'; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then execute 'revoke all on public.activity_routes from authenticated'; end if;
end $$;

-- Distancia en metros entre dos puntos
create or replace function public.rf_meters(lat1 float8, lng1 float8, lat2 float8, lng2 float8)
returns float8 language sql immutable as $$
  select 2 * 6371000 * asin(sqrt(power(sin(radians(lat2 - lat1) / 2), 2)
       + cos(radians(lat1)) * cos(radians(lat2)) * power(sin(radians(lng2 - lng1) / 2), 2)))
$$;

-- Quita los puntos a menos de N metros del inicio y del final
create or replace function public.rf_trim_route(p_points jsonb, p_m float8)
returns jsonb language plpgsql immutable as $$
declare n int := jsonb_array_length(coalesce(p_points, '[]'::jsonb)); s0 jsonb; e0 jsonb; out jsonb := '[]'::jsonb; i int; pt jsonb;
begin
  if n < 2 then return null; end if;
  s0 := p_points->0; e0 := p_points->(n - 1);
  for i in 0 .. n - 1 loop
    pt := p_points->i;
    if public.rf_meters((s0->>0)::float8, (s0->>1)::float8, (pt->>0)::float8, (pt->>1)::float8) >= p_m
       and public.rf_meters((e0->>0)::float8, (e0->>1)::float8, (pt->>0)::float8, (pt->>1)::float8) >= p_m then
      out := out || jsonb_build_array(pt);
    end if;
  end loop;
  return case when jsonb_array_length(out) >= 2 then out else null end;
end $$;

-- Solo para la función del servidor
create or replace function public.rf_route_save(p_secret text, p_player_id uuid, p_started_at timestamptz, p_points jsonb, p_thumb jsonb)
returns boolean language plpgsql volatile security definer set search_path = public as $$
declare aid bigint;
begin
  if p_secret is distinct from (select value from public.app_config where key = 'push_secret') then raise exception 'no autorizado'; end if;
  if jsonb_typeof(p_points) <> 'array' or jsonb_array_length(p_points) < 2 or jsonb_array_length(p_points) > 2000 then return false; end if;
  select id into aid from public.activities
   where player_id = p_player_id and abs(extract(epoch from started_at - p_started_at)) < 90
   order by abs(extract(epoch from started_at - p_started_at)) limit 1;
  if aid is null then return false; end if;
  insert into public.activity_routes (activity_id, points, thumb) values (aid, p_points, p_thumb)
  on conflict (activity_id) do update set points = excluded.points, thumb = excluded.thumb, created_at = now();
  return true;
end $$;

create or replace function public.rf_routes_have(p_secret text, p_player_id uuid, p_since timestamptz)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if p_secret is distinct from (select value from public.app_config where key = 'push_secret') then raise exception 'no autorizado'; end if;
  return coalesce((select jsonb_agg(a.started_at) from public.activities a join public.activity_routes r on r.activity_id = a.id
                    where a.player_id = p_player_id and a.started_at >= p_since), '[]'::jsonb);
end $$;
revoke execute on function public.rf_trim_route(jsonb, float8) from anon, authenticated;

create or replace function public.activity_detail(p_token text, p_id bigint)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare p public.players; a public.activities; owner public.players;
begin
  p := public.rf_player(p_token);
  select * into a from public.activities where id = p_id;
  if not found then raise exception 'Ese entreno ya no existe'; end if;
  if a.player_id <> p.id and not exists (
       select 1 from public.challenge_members m1 join public.challenge_members m2 on m2.challenge_id = m1.challenge_id
        where m1.player_id = p.id and m2.player_id = a.player_id) then
    raise exception 'No compartes un reto con esa persona';
  end if;
  select * into owner from public.players where id = a.player_id;
  return jsonb_build_object(
    'id', a.id, 'name', owner.name, 'is_me', a.player_id = p.id, 'sport', a.sport, 'sport_raw', a.sport_raw,
    'source', a.source, 'started_at', a.started_at, 'ended_at', a.ended_at, 'duration_min', a.duration_min,
    'distance_km', a.distance_km, 'calories', a.calories, 'trimp', a.trimp, 'trimp_estimated', a.trimp_estimated,
    'hr_avg', a.hr_avg_used, 'hr_max', coalesce(a.hr_max_in, (select max(x::numeric) from jsonb_array_elements_text(a.hr_samples) x)),
    'hr', coalesce(a.hr_samples, '[]'::jsonb),
    'max_hr_used', public.rf_max_hr(owner), 'resting_hr', owner.resting_hr,
    'reactions', coalesce((select jsonb_object_agg(emoji, n) from (
        select emoji, count(*) n from public.reactions r where r.activity_id = a.id group by emoji) rr), '{}'::jsonb),
    -- Ruta GPS: a los demás se les quitan los primeros y últimos 200 m (para no mostrar tu casa)
    'route', (select case when a.player_id = p.id then r.points else public.rf_trim_route(r.points, 200) end
                from public.activity_routes r where r.activity_id = a.id));
end $$;

create or replace function public.my_activities(p_token text, p_limit int default 30)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare p public.players;
begin
  p := public.rf_player(p_token);
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', id, 'sport', sport, 'sport_raw', sport_raw, 'source', source,
      'started_at', started_at, 'duration_min', duration_min, 'distance_km', distance_km,
      'calories', calories, 'trimp', trimp, 'trimp_estimated', trimp_estimated,
      'hr_avg', hr_avg_used, 'hr_count', coalesce(jsonb_array_length(hr_samples), 0),
      'thumb', (select r.thumb from public.activity_routes r where r.activity_id = s.id)) order by started_at desc)
    from (select * from public.activities where player_id = p.id
          order by started_at desc limit least(coalesce(p_limit, 30), 200)) s), '[]'::jsonb);
end $$;

create or replace function public.my_dashboard(p_token text, p_weeks int default 12)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  p public.players; today date := (now() at time zone 'America/Mexico_City')::date;
  wk_start date; goals jsonb; streak int := 0; w date; tot jsonb; ok boolean; k text; v numeric;
begin
  p := public.rf_player(p_token);
  wk_start := today - (extract(isodow from today)::int - 1);   -- lunes
  goals := coalesce((select jsonb_object_agg(metric, target) from public.player_goals where player_id = p.id), '{}'::jsonb);

  -- Racha: semanas completas seguidas (antes de esta) en que se cumplieron TODAS las metas
  if goals <> '{}'::jsonb then
    w := wk_start - 7;
    loop
      exit when streak >= 52;
      tot := public.rf_week_totals(p.id, w, w + 6);
      ok := true;
      for k, v in select key, value::numeric from jsonb_each_text(goals) loop
        if coalesce((tot->>k)::numeric, 0) < v then ok := false; exit; end if;
      end loop;
      exit when not ok;
      streak := streak + 1;
      w := w - 7;
    end loop;
  end if;

  return jsonb_build_object(
    'today', today,
    'week_start', wk_start,
    'week', public.rf_week_totals(p.id, wk_start, today),
    'prev_week', public.rf_week_totals(p.id, wk_start - 7, wk_start - 7 + (today - wk_start)),  -- mismo tramo de la semana pasada
    'goals', goals,
    'streak', streak,
    'day', (select jsonb_build_object(
              'steps', ds.steps, 'active_kcal', coalesce(ds.active_kcal,
                 (select round(sum(a.calories)) from public.activities a where a.player_id = p.id
                     and (a.started_at at time zone 'America/Mexico_City')::date = today)),
              'resting_kcal', ds.resting_kcal, 'sleep_min', ds.sleep_min, 'hrv_ms', ds.hrv_ms,
              'resting_hr', coalesce(ds.resting_hr, p.resting_hr), 'elevation_m', ds.elevation_m)
              from (select 1) x left join public.daily_stats ds on ds.player_id = p.id and ds.day = today),
    'latest', jsonb_build_object(
       'vo2max', (select vo2max from public.daily_stats where player_id = p.id and vo2max is not null order by day desc limit 1),
       'weight_kg', (select weight_kg from public.daily_stats where player_id = p.id and weight_kg is not null order by day desc limit 1),
       'body_fat', (select body_fat from public.daily_stats where player_id = p.id and body_fat is not null order by day desc limit 1)),
    'weeks', (select jsonb_agg(jsonb_build_object('week', g.ws) || public.rf_week_totals(p.id, g.ws, g.ws + 6) order by g.ws)
                from (select (wk_start - 7 * i) as ws from generate_series(0, least(coalesce(p_weeks, 12), 26) - 1) i) g),
    'health', coalesce((select jsonb_agg(jsonb_build_object('day', day, 'steps', steps, 'sleep_min', sleep_min, 'hrv_ms', hrv_ms,
                                  'resting_hr', resting_hr, 'vo2max', vo2max, 'weight_kg', weight_kg,
                                  'active_kcal', active_kcal, 'resting_kcal', resting_kcal,
                                  'body_fat', body_fat, 'stress_avg', stress_avg, 'bb_max', bb_max, 'bb_min', bb_min,
                                  'intensity_min', intensity_min, 'elevation_m', elevation_m) order by day)
                         from public.daily_stats where player_id = p.id and day > today - 30), '[]'::jsonb),
    'sports', coalesce((select jsonb_agg(jsonb_build_object('sport', sport, 'n', n, 'minutes', mins) order by mins desc)
                          from (select sport, count(*) n, round(sum(duration_min)) mins from public.activities
                                 where player_id = p.id and started_at > now() - interval '30 days' group by sport) s), '[]'::jsonb),
    'records', jsonb_build_object(
       'longest_run', (select jsonb_build_object('id', id, 'value', distance_km, 'at', started_at) from public.activities
                        where player_id = p.id and sport = 'run' and distance_km > 0 order by distance_km desc limit 1),
       'best_pace', (select jsonb_build_object('id', id, 'value', round(duration_min / distance_km, 2), 'km', distance_km, 'at', started_at)
                       from public.activities where player_id = p.id and sport = 'run' and distance_km >= 5
                      order by duration_min / distance_km asc limit 1),
       'longest_ride', (select jsonb_build_object('id', id, 'value', distance_km, 'at', started_at) from public.activities
                         where player_id = p.id and sport = 'bike' and distance_km > 0 order by distance_km desc limit 1),
       'top_effort', (select jsonb_build_object('id', id, 'value', round(trimp), 'sport', sport, 'at', started_at) from public.activities
                       where player_id = p.id order by trimp desc limit 1),
       'most_steps', (select jsonb_build_object('value', steps, 'at', day) from public.daily_stats
                       where player_id = p.id and steps > 0 order by steps desc limit 1)),
    'recent', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'sport', sport, 'started_at', started_at,
                                 'duration_min', duration_min, 'distance_km', distance_km, 'calories', calories,
                                 'trimp', trimp, 'hr_avg', hr_avg_used,
                                 'thumb', (select rt.thumb from public.activity_routes rt where rt.activity_id = r.id)) order by started_at desc)
                          from (select * from public.activities where player_id = p.id order by started_at desc limit 15) r), '[]'::jsonb)
  );
end $$;
