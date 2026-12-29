-- =====================================================================
--  Reto Fitness — v3  (correr DESPUÉS de schema.sql y v2.sql; se puede repetir)
--  · más tipos de actividad          · retos de pasos, minutos activos y km caminando
--  · datos diarios (pasos, calorías en reposo, sueño, HRV, VO2 máx, peso)
--  · metas semanales personales      · dashboard personal y detalle de entreno
-- =====================================================================

-- ---------- Deportes --------------------------------------------------
create or replace function public.rf_sports() returns text[]
language sql immutable as $$
  select array['run','bike','walk','hike','swim','strength','yoga','hiit','row','elliptical','other']
$$;

alter table public.activities drop constraint if exists activities_sport_check;
do $$ begin
  alter table public.activities add constraint activities_sport_check check (sport = any(public.rf_sports()));
exception when duplicate_object then null; end $$;

create or replace function public.rf_sport(raw text) returns text
language sql immutable as $$
  select case
    when raw is null or trim(raw) = '' then null
    when lower(raw) ~ '(hik|sender|excurs|trek|montañ)' then 'hike'
    when lower(raw) ~ '(walk|camin)' then 'walk'
    when lower(raw) ~ '(run|corr|carrera|trot|jog)' then 'run'
    when lower(raw) ~ '(bik|cycl|cicl|bici|spinning)' then 'bike'
    when lower(raw) ~ '(swim|nata|nado|alberca|piscina)' then 'swim'
    when lower(raw) ~ '(strength|fuerza|pesas|weight|funcional|functional|calisten|crossfit|core)' then 'strength'
    when lower(raw) ~ '(yoga|pilates|stretch|estiram|flexib|mind)' then 'yoga'
    when lower(raw) ~ '(hiit|interval|cardio|boot ?camp|aerob|baile|danc|kickbox|box|zumba|step)' then 'hiit'
    when lower(raw) ~ '(row|remo)' then 'row'
    when lower(raw) ~ '(ellip|elípt|elipt|escalad|stair|escalera)' then 'elliptical'
    else null end
$$;

create or replace function public.rf_ingest_v1(p_token text, p_activities jsonb)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  p public.players; e jsonb; a public.activities; r record;
  v_start timestamptz; v_end timestamptz; v_sport text; v_raw text; v_key bigint;
  v_dist numeric; v_hr numeric[]; v_dur numeric; existing_id bigint;
  v_wr numeric; v_cy numeric; v_cal numeric;
  n_ins int := 0; n_upd int := 0; n_skip int := 0;
begin
  p := public.rf_player(p_token);
  if p_activities is null or jsonb_typeof(p_activities) <> 'array' then
    raise exception 'p_activities debe ser un arreglo';
  end if;

  for e in select * from jsonb_array_elements(p_activities) loop
    begin
      v_start := (e->>'start')::timestamptz;
      v_end   := (e->>'end')::timestamptz;
    exception when others then n_skip := n_skip + 1; continue; end;
    if v_start is null or v_end is null or v_end <= v_start then n_skip := n_skip + 1; continue; end if;

    v_dur := coalesce(public.rf_num(e->'duration_min'), extract(epoch from v_end - v_start) / 60);
    if v_dur < 1 or v_dur > 1440 then n_skip := n_skip + 1; continue; end if;

    v_raw   := coalesce(e->>'sport', e->>'type', '');
    v_wr    := coalesce(public.rf_num(e->'walk_run_km'), 0);
    v_cy    := coalesce(public.rf_num(e->'cycling_km'), 0);
    v_sport := case when v_raw = any(public.rf_sports()) then v_raw else public.rf_sport(v_raw) end;
    if v_sport is null then
      -- Nombre no reconocido: decidir por la distancia registrada
      v_sport := case when v_cy >= 1 and v_cy >= v_wr then 'bike'
                      when v_wr >= 1 and v_wr / (v_dur / 60) >= 7 then 'run'   -- > 7 km/h = corriendo
                      else 'other' end;
    end if;
    v_cal   := public.rf_num(e->'calories');
    -- Valor/unidad del propio entrenamiento (Atajo de iPhone) como respaldo
    if coalesce(v_cal, 0) = 0 and lower(coalesce(e->>'workout_unit', '')) ~ 'cal' then
      v_cal := public.rf_num(e->'workout_value');
    end if;
    v_dist  := coalesce(public.rf_num(e->'distance_km'),
                 case when v_sport in ('run', 'walk', 'hike') then nullif(v_wr, 0)
                      when v_sport = 'bike' then nullif(v_cy, 0) end);
    if v_dist is null and v_sport in ('run', 'bike', 'walk', 'hike', 'swim') and lower(coalesce(e->>'workout_unit', '')) ~ '^km' then
      v_dist := public.rf_num(e->'workout_value');
    end if;
    v_dist  := coalesce(v_dist, 0);
    v_hr    := public.rf_hr_list(e->'hr');
    v_key   := floor(extract(epoch from v_start) / 60);

    -- Misma actividad si empieza ±2 min de una que ya existe (Garmin a veces la reescribe)
    select id into existing_id from public.activities
     where player_id = p.id and start_key between v_key - 2 and v_key + 2
     order by abs(start_key - v_key) limit 1;

    if existing_id is null then
      insert into public.activities (player_id, source, sport, sport_raw, started_at, ended_at, start_key,
        duration_min, distance_km, calories, hr_samples, hr_avg_in, hr_max_in, hr_min_in)
      values (p.id, coalesce(e->>'source', 'unknown'), v_sport, nullif(v_raw, ''), v_start, v_end, v_key,
        round(v_dur, 2), greatest(0, round(v_dist, 3)), greatest(0, round(coalesce(v_cal, 0), 1)),
        case when cardinality(v_hr) > 0 then to_jsonb(v_hr) end,
        public.rf_num(e->'avg_hr'), public.rf_num(e->'max_hr'), public.rf_num(e->'min_hr'))
      returning * into a;
      n_ins := n_ins + 1;
    else
      update public.activities set
        source = coalesce(e->>'source', source), sport = v_sport, sport_raw = nullif(v_raw, ''),
        started_at = v_start, ended_at = v_end, start_key = v_key, duration_min = round(v_dur, 2),
        -- nunca bajar un dato bueno por uno vacío
        distance_km = greatest(distance_km, round(v_dist, 3)),
        calories    = greatest(calories, round(coalesce(v_cal, 0), 1)),
        hr_samples  = case when cardinality(v_hr) >= coalesce(jsonb_array_length(hr_samples), 0) and cardinality(v_hr) > 0
                           then to_jsonb(v_hr) else hr_samples end,
        hr_avg_in   = coalesce(public.rf_num(e->'avg_hr'), hr_avg_in),
        hr_max_in   = coalesce(public.rf_num(e->'max_hr'), hr_max_in),
        hr_min_in   = coalesce(public.rf_num(e->'min_hr'), hr_min_in),
        updated_at  = now()
      where id = existing_id returning * into a;
      n_upd := n_upd + 1;
    end if;

    r := public.rf_calc_trimp(a, p);
    update public.activities set trimp = r.trimp, trimp_estimated = r.estimated, hr_avg_used = r.avg_used
     where id = a.id;
  end loop;

  update public.players set last_sync_at = now() where id = p.id;
  return jsonb_build_object('inserted', n_ins, 'updated', n_upd, 'skipped', n_skip);
end $$;


-- ---------- Métricas nuevas de retos ---------------------------------
alter table public.challenges drop constraint if exists challenges_metric_check;
do $$ begin
  alter table public.challenges add constraint challenges_metric_check
    check (metric in ('calories','run_km','bike_km','effort','walk_km','active_min','steps'));
exception when duplicate_object then null; end $$;

create or replace function public.rf_metric_value(a public.activities, metric text) returns numeric
language sql immutable as $$
  select case metric
    when 'calories'   then a.calories
    when 'run_km'     then case when a.sport = 'run'  then a.distance_km else 0 end
    when 'bike_km'    then case when a.sport = 'bike' then a.distance_km else 0 end
    when 'walk_km'    then case when a.sport in ('walk','hike') then a.distance_km else 0 end
    when 'active_min' then a.duration_min
    when 'effort'     then a.trimp
    else 0 end
$$;

-- ---------- Datos diarios ---------------------------------------------
create table if not exists public.daily_stats (
  player_id    uuid not null references public.players(id) on delete cascade,
  day          date not null,
  steps        int,
  active_kcal  numeric(8,1),
  resting_kcal numeric(8,1),
  elevation_m  numeric(8,1),
  sleep_min    int,
  hrv_ms       numeric(6,1),
  resting_hr   int,
  vo2max       numeric(5,1),
  weight_kg    numeric(5,1),
  body_fat     numeric(4,1),
  updated_at   timestamptz not null default now(),
  primary key (player_id, day)
);
alter table public.daily_stats enable row level security;
revoke all on public.daily_stats from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then execute 'revoke all on public.daily_stats from anon'; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then execute 'revoke all on public.daily_stats from authenticated'; end if;
end $$;

-- p_daily: [{date:'2026-12-28', steps, active_kcal, resting_kcal, elevation_m, sleep_min, hrv_ms, resting_hr, vo2max, weight_kg, body_fat}]
-- Los valores vacíos no borran lo que ya había (el Atajo de iPhone puede mandar solo algunos).
create or replace function public.rf_ingest_daily(p_player uuid, p_daily jsonb)
returns int language plpgsql volatile security definer set search_path = public as $$
declare e jsonb; d date; n int := 0;
begin
  if p_daily is null or jsonb_typeof(p_daily) <> 'array' then return 0; end if;
  for e in select * from jsonb_array_elements(p_daily) loop
    begin d := left(e->>'date', 10)::date; exception when others then continue; end;
    if d is null or d > (now() at time zone 'America/Mexico_City')::date + 1 or d < current_date - 400 then continue; end if;
    insert into public.daily_stats as t (player_id, day, steps, active_kcal, resting_kcal, elevation_m, sleep_min,
                                         hrv_ms, resting_hr, vo2max, weight_kg, body_fat)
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
            nullif(public.rf_num(e->'body_fat'), 0))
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
      updated_at   = now();
    n := n + 1;
  end loop;
  return n;
end $$;

drop function if exists public.ingest(text, jsonb, numeric);
create or replace function public.ingest(p_token text, p_activities jsonb, p_resting_hr numeric default null,
                                         p_daily jsonb default null)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare p public.players; res jsonb; rhr int; nd int;
begin
  p := public.rf_player(p_token);
  rhr := round(public.rf_num(to_jsonb(p_resting_hr)));
  if p.resting_hr_auto and rhr between 30 and 120 and rhr <> p.resting_hr then
    update public.players set resting_hr = rhr where id = p.id returning * into p;
    perform public.rf_recompute_player(p);
  end if;
  nd := public.rf_ingest_daily(p.id, p_daily);
  res := public.rf_ingest_v1(p_token, coalesce(p_activities, '[]'::jsonb));
  if coalesce((res->>'inserted')::int, 0) + coalesce((res->>'updated')::int, 0) > 0 or rhr is not null or nd > 0 then
    perform public.rf_refresh_ranks_for_player(p.id, p.id);
  end if;
  return res || jsonb_build_object('resting_hr', (select resting_hr from public.players where id = p.id), 'days', nd);
end $$;

-- ---------- Valor por miembro (ahora también pasos) -------------------
create or replace function public.rf_member_values(c public.challenges, p_tz text default 'America/Mexico_City')
returns table (player_id uuid, name text, value numeric, goal numeric, pct numeric, n bigint, est boolean,
               last_sync_at timestamptz, rank int)
language sql stable security definer set search_path = public as $$
  with v as (
    select pl.id as player_id, pl.name, pl.last_sync_at, m.goal,
           case when c.metric = 'steps' then
                  coalesce((select sum(ds.steps) from public.daily_stats ds
                             where ds.player_id = pl.id and ds.day between c.starts_on and c.ends_on), 0)
                else coalesce(sum(public.rf_metric_value(a, c.metric)), 0) end as value,
           case when c.metric = 'steps' then
                  (select count(*) from public.daily_stats ds
                    where ds.player_id = pl.id and ds.day between c.starts_on and c.ends_on and ds.steps > 0)
                else count(a.id) filter (where public.rf_metric_value(a, c.metric) > 0) end as n,
           coalesce(bool_or(a.trimp_estimated) filter (where c.metric = 'effort'), false) as est
      from public.challenge_members m
      join public.players pl on pl.id = m.player_id
      left join public.activities a
             on a.player_id = pl.id and c.metric <> 'steps'
            and a.started_at >= (c.starts_on::timestamp) at time zone p_tz
            and a.started_at <  ((c.ends_on + 1)::timestamp) at time zone p_tz
     where m.challenge_id = c.id
     group by pl.id, pl.name, pl.last_sync_at, m.goal)
  select player_id, name, value, goal,
         case when goal > 0 then round(value / goal * 100, 1) else 0 end as pct,
         n, est, last_sync_at,
         (rank() over (order by case when c.mode = 'goal'
                                     then case when goal > 0 then value / goal else 0 end
                                     else value end desc))::int as rank
    from v
$$;

create or replace function public.rf_refresh_ranks(c public.challenges, actor uuid)
returns void language plpgsql volatile security definer set search_path = public as $$
declare
  r record; me record; unit text; gap numeric;
  today date := (now() at time zone 'America/Mexico_City')::date;
begin
  if today < c.starts_on or today > c.ends_on then return; end if;
  unit := case when c.mode = 'goal' then '%' when c.metric = 'calories' then 'kcal'
               when c.metric = 'effort' then 'pts' when c.metric = 'active_min' then 'min'
               when c.metric = 'steps' then 'pasos' else 'km' end;
  if actor is not null then
    select v.*, m.rank as old_rank into me
      from public.rf_member_values(c) v
      join public.challenge_members m on m.challenge_id = c.id and m.player_id = v.player_id
     where v.player_id = actor;
    if me.old_rank is not null then
      for r in select v.*, m.rank as old_rank
                 from public.rf_member_values(c) v
                 join public.challenge_members m on m.challenge_id = c.id and m.player_id = v.player_id
                where v.player_id <> actor loop
        if r.old_rank is not null and me.old_rank > r.old_rank and me.rank < r.rank then
          gap := case when c.mode = 'goal' then me.pct - r.pct else me.value - r.value end;
          insert into public.notifications (player_id, kind, title, body, data)
          values (r.player_id, 'passed', '😤 ' || me.name || ' te pasó',
                  'En «' || c.name || '» vas ' || r.rank || 'º. Te faltan ' ||
                    trim(to_char(greatest(gap, 0), case when c.metric = 'steps' and c.mode <> 'goal' then 'FM999999990' else 'FM999990.0' end))
                    || ' ' || unit || ' para recuperar tu lugar.',
                  jsonb_build_object('code', c.code));
        end if;
      end loop;
    end if;
  end if;
  update public.challenge_members m set rank = v.rank
    from public.rf_member_values(c) v
   where m.challenge_id = c.id and m.player_id = v.player_id;
end $$;

-- En retos de pasos el "daily" del tablero sale de daily_stats
create or replace function public.rf_board_daily(c public.challenges, p_tz text)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('day', d.day, 'player_id', d.player_id, 'value', round(d.value, 2)) order by d.day), '[]'::jsonb)
    from (
      select ds.day, ds.player_id, ds.steps::numeric as value
        from public.daily_stats ds
        join public.challenge_members m on m.player_id = ds.player_id and m.challenge_id = c.id
       where c.metric = 'steps' and ds.day between c.starts_on and c.ends_on and ds.steps > 0
      union all
      select (a.started_at at time zone p_tz)::date, a.player_id, sum(public.rf_metric_value(a, c.metric))
        from public.activities a
        join public.challenge_members m on m.player_id = a.player_id and m.challenge_id = c.id
       where c.metric <> 'steps'
         and a.started_at >= (c.starts_on::timestamp) at time zone p_tz
         and a.started_at <  ((c.ends_on + 1)::timestamp) at time zone p_tz
       group by 1, 2
      having sum(public.rf_metric_value(a, c.metric)) > 0) d
$$;

create or replace function public.challenge_board(p_token text, p_code text, p_tz text default 'America/Mexico_City')
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare p public.players; c public.challenges; t_from timestamptz; t_to timestamptz; steps boolean;
begin
  p := public.rf_player(p_token);
  select * into c from public.challenges where code = upper(trim(p_code));
  if not found then raise exception 'No existe un reto con ese código'; end if;
  if not exists (select 1 from public.challenge_members where challenge_id = c.id and player_id = p.id) then
    raise exception 'No eres parte de este reto';
  end if;
  t_from := (c.starts_on::timestamp) at time zone p_tz;
  t_to   := ((c.ends_on + 1)::timestamp) at time zone p_tz;
  steps  := c.metric = 'steps';

  return jsonb_build_object(
    'challenge', public.rf_challenge_json(c),
    'today', (now() at time zone p_tz)::date,
    'my_goal', (select goal from public.challenge_members where challenge_id = c.id and player_id = p.id),
    'rows', coalesce((
      select jsonb_agg(jsonb_build_object('player_id', v.player_id, 'name', v.name, 'value', round(v.value, 2),
               'goal', v.goal, 'pct', v.pct, 'rank', v.rank,
               'activities', v.n, 'estimated', v.est, 'last_sync_at', v.last_sync_at, 'is_me', v.player_id = p.id)
             order by v.rank, v.name)
        from public.rf_member_values(c, p_tz) v), '[]'::jsonb),
    'daily', public.rf_board_daily(c, p_tz),
    'recent', coalesce((
      select jsonb_agg(x order by x->>'started_at' desc)
        from (select jsonb_build_object('id', a.id, 'name', pl.name, 'is_me', pl.id = p.id, 'sport', a.sport,
                       'started_at', a.started_at, 'duration_min', a.duration_min, 'distance_km', a.distance_km,
                       'calories', a.calories, 'trimp', a.trimp,
                       'value', round(case when steps then 0 else public.rf_metric_value(a, c.metric) end, 2),
                       'reactions', coalesce((select jsonb_object_agg(emoji, n) from (
                           select emoji, count(*) n from public.reactions r where r.activity_id = a.id group by emoji) rr), '{}'::jsonb),
                       'mine', coalesce((select jsonb_agg(emoji) from public.reactions r
                                          where r.activity_id = a.id and r.player_id = p.id), '[]'::jsonb)) as x
                from public.activities a
                join public.challenge_members m on m.player_id = a.player_id and m.challenge_id = c.id
                join public.players pl on pl.id = a.player_id
               where a.started_at >= t_from and a.started_at < t_to
                 and (steps or public.rf_metric_value(a, c.metric) > 0)
               order by a.started_at desc limit 20) r), '[]'::jsonb),
    'stats', case when steps then (
      select jsonb_build_object(
        'total', coalesce(sum(ds.steps), 0), 'workouts', 0, 'minutes', 0,
        'best', (select jsonb_build_object('name', pl2.name, 'value', b.steps, 'sport', 'walk', 'started_at', b.day)
                   from public.daily_stats b
                   join public.challenge_members m2 on m2.player_id = b.player_id and m2.challenge_id = c.id
                   join public.players pl2 on pl2.id = b.player_id
                  where b.day between c.starts_on and c.ends_on order by b.steps desc nulls last limit 1),
        'most_days', (select jsonb_build_object('name', pl3.name, 'days', d.days)
                        from (select b.player_id, count(*) days from public.daily_stats b
                                join public.challenge_members m3 on m3.player_id = b.player_id and m3.challenge_id = c.id
                               where b.day between c.starts_on and c.ends_on and b.steps >= 8000
                               group by b.player_id order by 2 desc limit 1) d
                        join public.players pl3 on pl3.id = d.player_id))
        from public.daily_stats ds
        join public.challenge_members m on m.player_id = ds.player_id and m.challenge_id = c.id
       where ds.day between c.starts_on and c.ends_on)
    else (
      select jsonb_build_object(
        'total', coalesce(round(sum(public.rf_metric_value(a, c.metric)), 1), 0),
        'workouts', count(*) filter (where public.rf_metric_value(a, c.metric) > 0),
        'minutes', coalesce(round(sum(a.duration_min) filter (where public.rf_metric_value(a, c.metric) > 0)), 0),
        'best', (select jsonb_build_object('name', pl2.name, 'value', round(public.rf_metric_value(b, c.metric), 1),
                                           'sport', b.sport, 'started_at', b.started_at)
                   from public.activities b
                   join public.challenge_members m2 on m2.player_id = b.player_id and m2.challenge_id = c.id
                   join public.players pl2 on pl2.id = b.player_id
                  where b.started_at >= t_from and b.started_at < t_to
                  order by public.rf_metric_value(b, c.metric) desc limit 1),
        'most_days', (select jsonb_build_object('name', pl3.name, 'days', d.days)
                        from (select b.player_id, count(distinct (b.started_at at time zone p_tz)::date) days
                                from public.activities b
                                join public.challenge_members m3 on m3.player_id = b.player_id and m3.challenge_id = c.id
                               where b.started_at >= t_from and b.started_at < t_to
                                 and public.rf_metric_value(b, c.metric) > 0
                               group by b.player_id order by 2 desc limit 1) d
                        join public.players pl3 on pl3.id = d.player_id))
        from public.activities a
        join public.challenge_members m on m.player_id = a.player_id and m.challenge_id = c.id
       where a.started_at >= t_from and a.started_at < t_to) end
  );
end $$;

-- ---------- Metas semanales personales --------------------------------
create table if not exists public.player_goals (
  player_id uuid not null references public.players(id) on delete cascade,
  metric    text not null check (metric in ('workouts','active_min','run_km','bike_km','walk_km','calories','effort','steps')),
  target    numeric(10,1) not null check (target > 0),
  primary key (player_id, metric)
);
alter table public.player_goals enable row level security;
revoke all on public.player_goals from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then execute 'revoke all on public.player_goals from anon'; end if;
end $$;

-- p_goals: {"workouts": 3, "run_km": 20, ...}; un valor vacío o 0 quita esa meta
create or replace function public.set_my_goals(p_token text, p_goals jsonb)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare p public.players; k text; v numeric;
begin
  p := public.rf_player(p_token);
  for k, v in select key, public.rf_num(value) from jsonb_each(coalesce(p_goals, '{}'::jsonb)) loop
    if k not in ('workouts','active_min','run_km','bike_km','walk_km','calories','effort','steps') then continue; end if;
    if coalesce(v, 0) <= 0 then
      delete from public.player_goals where player_id = p.id and metric = k;
    else
      insert into public.player_goals (player_id, metric, target) values (p.id, k, v)
      on conflict (player_id, metric) do update set target = excluded.target;
    end if;
  end loop;
  return coalesce((select jsonb_object_agg(metric, target) from public.player_goals where player_id = p.id), '{}'::jsonb);
end $$;

-- Totales de un jugador en un rango de días (hora de México)
create or replace function public.rf_week_totals(p_player uuid, d_from date, d_to date)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'workouts',   count(a.id),
    'active_min', coalesce(round(sum(a.duration_min)), 0),
    'run_km',     coalesce(round(sum(a.distance_km) filter (where a.sport = 'run'), 1), 0),
    'bike_km',    coalesce(round(sum(a.distance_km) filter (where a.sport = 'bike'), 1), 0),
    'walk_km',    coalesce(round(sum(a.distance_km) filter (where a.sport in ('walk','hike')), 1), 0),
    'calories',   coalesce(round(sum(a.calories)), 0),
    'effort',     coalesce(round(sum(a.trimp)), 0),
    'steps',      coalesce((select sum(steps) from public.daily_stats ds
                             where ds.player_id = p_player and ds.day between d_from and d_to), 0))
    from public.activities a
   where a.player_id = p_player
     and a.started_at >= (d_from::timestamp) at time zone 'America/Mexico_City'
     and a.started_at <  ((d_to + 1)::timestamp) at time zone 'America/Mexico_City'
$$;

-- ---------- Dashboard personal ----------------------------------------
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
                                  'active_kcal', active_kcal, 'resting_kcal', resting_kcal) order by day)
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

-- ---------- Detalle de un entreno -------------------------------------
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
        select emoji, count(*) n from public.reactions r where r.activity_id = a.id group by emoji) rr), '{}'::jsonb));
end $$;

-- ---------- Permisos ---------------------------------------------------
do $$
declare f text;
begin
  foreach f in array array['ingest(text,jsonb,numeric,jsonb)', 'challenge_board(text,text,text)',
                           'set_my_goals(text,jsonb)', 'my_dashboard(text,int)', 'activity_detail(text,bigint)'] loop
    if exists (select 1 from pg_roles where rolname = 'anon') then
      execute format('grant execute on function public.%s to anon', f);
    end if;
  end loop;
  foreach f in array array['rf_ingest_daily(uuid,jsonb)', 'rf_board_daily(public.challenges,text)',
                           'rf_week_totals(uuid,date,date)', 'rf_ingest_v1(text,jsonb)',
                           'rf_member_values(public.challenges,text)', 'rf_refresh_ranks(public.challenges,uuid)'] loop
    execute format('revoke execute on function public.%s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then
      execute format('revoke execute on function public.%s from anon', f);
    end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then
      execute format('revoke execute on function public.%s from authenticated', f);
    end if;
  end loop;
end $$;

notify pgrst, 'reload schema';
