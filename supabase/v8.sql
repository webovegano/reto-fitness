-- v8: más datos de Garmin (estrés, Body Battery, minutos de intensidad) en «Salud 30 días»
alter table public.daily_stats add column if not exists stress_avg int;
alter table public.daily_stats add column if not exists bb_max int;
alter table public.daily_stats add column if not exists bb_min int;
alter table public.daily_stats add column if not exists intensity_min int;

create or replace function public.rf_ingest_daily(p_player uuid, p_daily jsonb)
returns int language plpgsql volatile security definer set search_path = public as $$
declare e jsonb; d date; n int := 0;
begin
  if p_daily is null or jsonb_typeof(p_daily) <> 'array' then return 0; end if;
  for e in select * from jsonb_array_elements(p_daily) loop
    begin d := left(e->>'date', 10)::date; exception when others then continue; end;
    if d is null or d > (now() at time zone 'America/Mexico_City')::date + 1 or d < current_date - 400 then continue; end if;
    insert into public.daily_stats as t (player_id, day, steps, active_kcal, resting_kcal, elevation_m, sleep_min,
                                         hrv_ms, resting_hr, vo2max, weight_kg, body_fat,
                                         stress_avg, bb_max, bb_min, intensity_min)
    values (p_player, d,
            nullif(round(public.rf_num(e->'steps')), 0)::int,
            nullif(public.rf_num(e->'active_kcal'), 0),
            nullif(public.rf_num(e->'resting_kcal'), 0),
            public.rf_num(e->'elevation_m'),
            nullif(round(public.rf_num(e->'sleep_min')), 0)::int,
            nullif(public.rf_num(e->'hrv_ms'), 0),
            nullif(round(public.rf_num(e->'resting_hr')), 0)::int,
            nullif(public.rf_num(e->'vo2max'), 0),
            nullif(public.rf_num(e->'weight_kg'), 0),
            nullif(public.rf_num(e->'body_fat'), 0),
            nullif(round(public.rf_num(e->'stress_avg')), 0)::int,
            nullif(round(public.rf_num(e->'bb_max')), 0)::int,
            nullif(round(public.rf_num(e->'bb_min')), 0)::int,
            round(public.rf_num(e->'intensity_min'))::int)
    on conflict (player_id, day) do update set
      steps        = coalesce(excluded.steps, t.steps),
      active_kcal  = coalesce(excluded.active_kcal, t.active_kcal),
      resting_kcal = coalesce(excluded.resting_kcal, t.resting_kcal),
      elevation_m  = coalesce(excluded.elevation_m, t.elevation_m),
      sleep_min    = coalesce(excluded.sleep_min, t.sleep_min),
      hrv_ms       = coalesce(excluded.hrv_ms, t.hrv_ms),
      resting_hr   = coalesce(excluded.resting_hr, t.resting_hr),
      vo2max       = coalesce(excluded.vo2max, t.vo2max),
      weight_kg    = coalesce(excluded.weight_kg, t.weight_kg),
      body_fat     = coalesce(excluded.body_fat, t.body_fat),
      stress_avg   = coalesce(excluded.stress_avg, t.stress_avg),
      bb_max       = coalesce(excluded.bb_max, t.bb_max),
      bb_min       = coalesce(excluded.bb_min, t.bb_min),
      intensity_min = coalesce(excluded.intensity_min, t.intensity_min),
      updated_at   = now();
    n := n + 1;
  end loop;
  return n;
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
                                 'trimp', trimp, 'hr_avg', hr_avg_used) order by started_at desc)
                          from (select * from public.activities where player_id = p.id order by started_at desc limit 15) r), '[]'::jsonb)
  );
end $$;
