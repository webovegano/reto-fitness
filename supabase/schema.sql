-- =====================================================================
--  Reto Fitness — backend para Supabase (plan gratis)
--  Pega TODO este archivo en Supabase > SQL Editor > New query > Run.
--  Se puede volver a correr sin perder datos (usa IF NOT EXISTS / OR REPLACE).
--
--  Seguridad: las tablas no se pueden leer directo con la anon key.
--  Todo pasa por funciones (RPC) que validan el token secreto de cada
--  jugador. Es suficiente para un grupo de amigos, no para datos sensibles.
-- =====================================================================

-- ---------- Tablas ----------------------------------------------------

create table if not exists public.players (
  id            uuid primary key default gen_random_uuid(),
  token         text not null unique
                default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  name          text not null check (length(trim(name)) between 1 and 40),
  sex           text not null check (sex in ('m', 'f')),
  birth_year    int  not null check (birth_year between 1920 and 2020),
  weight_kg     numeric(5,1) not null check (weight_kg between 25 and 300),
  resting_hr    int  not null default 60 check (resting_hr between 30 and 120),
  max_hr        int  check (max_hr between 120 and 230),      -- opcional; si es null se estima
  device        text not null default 'other',                 -- android_garmin | iphone_garmin | iphone_applewatch | other
  last_sync_at  timestamptz,
  created_at    timestamptz not null default now()
);

create table if not exists public.activities (
  id               bigserial primary key,
  player_id        uuid not null references public.players(id) on delete cascade,
  source           text not null default 'unknown',            -- health_connect | apple_health | manual
  sport            text not null check (sport in ('run', 'bike', 'other')),
  sport_raw        text,
  started_at       timestamptz not null,
  ended_at         timestamptz not null,
  start_key        bigint not null,                            -- minuto de inicio, para no duplicar
  duration_min     numeric(7,2) not null,
  distance_km      numeric(8,3) not null default 0,
  calories         numeric(8,1) not null default 0,
  hr_samples       jsonb,                                      -- [bpm, bpm, ...]
  hr_avg_in        numeric(5,1),                               -- lo que mandó el dispositivo
  hr_max_in        numeric(5,1),
  hr_min_in        numeric(5,1),
  hr_avg_used      numeric(5,1),                               -- el promedio con que se calculó el esfuerzo
  trimp            numeric(8,2) not null default 0,
  trimp_estimated  boolean not null default true,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (player_id, start_key)
);
create index if not exists activities_player_time on public.activities (player_id, started_at);

create table if not exists public.challenges (
  id          uuid primary key default gen_random_uuid(),
  code        text not null unique,
  name        text not null check (length(trim(name)) between 1 and 60),
  metric      text not null check (metric in ('calories', 'run_km', 'bike_km', 'effort')),
  starts_on   date not null,
  ends_on     date not null,
  created_by  uuid references public.players(id) on delete set null,
  created_at  timestamptz not null default now(),
  check (ends_on >= starts_on)
);

create table if not exists public.challenge_members (
  challenge_id uuid not null references public.challenges(id) on delete cascade,
  player_id    uuid not null references public.players(id) on delete cascade,
  joined_at    timestamptz not null default now(),
  primary key (challenge_id, player_id)
);

-- Nadie lee/escribe las tablas directo: solo vía las funciones de abajo.
alter table public.players           enable row level security;
alter table public.activities        enable row level security;
alter table public.challenges        enable row level security;
alter table public.challenge_members enable row level security;
revoke all on public.players, public.activities, public.challenges, public.challenge_members from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on public.players, public.activities, public.challenges, public.challenge_members from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke all on public.players, public.activities, public.challenges, public.challenge_members from authenticated';
  end if;
end $$;

-- ---------- Utilidades ------------------------------------------------

-- Número desde JSON: acepta 5.2, "5.2", "5,2", "" o null.
create or replace function public.rf_num(v jsonb) returns numeric
language plpgsql immutable as $$
declare t text;
begin
  if v is null or jsonb_typeof(v) = 'null' then return null; end if;
  if jsonb_typeof(v) = 'number' then return (v #>> '{}')::numeric; end if;
  t := regexp_replace(replace(trim(v #>> '{}'), ',', '.'), '[^0-9.\-]', '', 'g');
  if t = '' or t = '.' or t = '-' then return null; end if;
  return t::numeric;
exception when others then return null;
end $$;

-- Lista de ritmo cardíaco desde JSON: arreglo [120, 121] o texto "120\n121" / "120 121" / "120,121".
create or replace function public.rf_hr_list(v jsonb) returns numeric[]
language plpgsql immutable as $$
declare t text; parts text[]; res numeric[] := '{}'; p text; n numeric;
begin
  if v is null or jsonb_typeof(v) = 'null' then return res; end if;
  if jsonb_typeof(v) = 'array' then
    select coalesce(array_agg(x), '{}') into res
      from (select public.rf_num(e) as x from jsonb_array_elements(v) e) s
     where x between 30 and 230;
    return res;
  end if;
  t := trim(v #>> '{}');
  if t = '' then return res; end if;
  if t ~ '[\s;|]' then
    parts := regexp_split_to_array(t, '[\s;|]+');        -- separado por espacios / saltos de línea
  else
    parts := string_to_array(t, ',');                    -- separado por comas
  end if;
  foreach p in array parts loop
    n := public.rf_num(to_jsonb(p));
    if n between 30 and 230 then res := res || n; end if;
  end loop;
  return res;
end $$;

create or replace function public.rf_sport(raw text) returns text
language sql immutable as $$
  select case
    when raw is null or trim(raw) = '' then null
    when lower(raw) ~ '(walk|camin|hik|sender|excurs)' then 'walk'
    when lower(raw) ~ '(run|corr|carrera|trot|jog)' then 'run'
    when lower(raw) ~ '(bik|cycl|cicl|bici)' then 'bike'
    else null end                      -- null = no se reconoce por el nombre
$$;

-- FC máxima: la del perfil o la fórmula de Tanaka (208 - 0.7 × edad).
create or replace function public.rf_max_hr(p public.players) returns numeric
language sql stable as $$
  select coalesce(p.max_hr,
                  round(208 - 0.7 * (extract(year from now())::int - p.birth_year)))::numeric
$$;

-- Factor TRIMP de Banister para un valor de FC.
create or replace function public.rf_trimp_factor(hr numeric, rest numeric, mx numeric, sex text)
returns numeric language sql immutable as $$
  with r as (select greatest(0, least(1, (hr - rest) / nullif(mx - rest, 0))) as x)
  select coalesce(case when sex = 'f' then x * 0.86 * exp(1.67 * x)
                       else x * 0.64 * exp(1.92 * x) end, 0)
    from r
$$;

-- Calcula esfuerzo (TRIMP) de una actividad con los datos que haya.
--  1) muestras de FC  → exacto (promedio del factor × minutos)
--  2) FC promedio     → fórmula clásica
--  3) solo FC máx/mín → estimado
create or replace function public.rf_calc_trimp(a public.activities, p public.players,
  out trimp numeric, out estimated boolean, out avg_used numeric)
language plpgsql stable as $$
declare
  rest numeric := p.resting_hr;
  mx   numeric := public.rf_max_hr(p);
  hr   numeric[];
  est  numeric;
begin
  select coalesce(array_agg(x::numeric), '{}') into hr
    from jsonb_array_elements_text(coalesce(a.hr_samples, '[]'::jsonb)) x;

  if cardinality(hr) >= 5 then
    select avg(public.rf_trimp_factor(h, rest, mx, p.sex)) * a.duration_min, avg(h)
      into trimp, avg_used from unnest(hr) h;
    estimated := false;
  elsif a.hr_avg_in is not null then
    trimp := public.rf_trimp_factor(a.hr_avg_in, rest, mx, p.sex) * a.duration_min;
    avg_used := a.hr_avg_in;
    estimated := false;
  elsif a.hr_max_in is not null then
    est := case when a.hr_min_in is not null then (a.hr_min_in + 2 * a.hr_max_in) / 3
                else 0.85 * a.hr_max_in end;
    trimp := public.rf_trimp_factor(est, rest, mx, p.sex) * a.duration_min;
    avg_used := est;
    estimated := true;
  else
    trimp := 0; avg_used := null; estimated := true;
  end if;
  trimp := round(coalesce(trimp, 0), 2);
  avg_used := round(avg_used, 1);
end $$;

create or replace function public.rf_player(p_token text) returns public.players
language plpgsql stable security definer set search_path = public as $$
declare p public.players;
begin
  select * into p from public.players where token = p_token;
  if not found then raise exception 'Token inválido' using errcode = '28000'; end if;
  return p;
end $$;

create or replace function public.rf_profile_json(p public.players) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', p.id, 'token', p.token, 'name', p.name, 'sex', p.sex,
    'birth_year', p.birth_year, 'weight_kg', p.weight_kg,
    'resting_hr', p.resting_hr, 'max_hr', p.max_hr,
    'max_hr_used', public.rf_max_hr(p), 'device', p.device,
    'last_sync_at', p.last_sync_at,
    'activity_count', (select count(*) from public.activities where player_id = p.id),
    'last_activity_at', (select max(started_at) from public.activities where player_id = p.id))
$$;

-- ---------- Jugadores -------------------------------------------------

create or replace function public.register(
  p_name text, p_sex text, p_birth_year int, p_weight_kg numeric,
  p_resting_hr int default 60, p_max_hr int default null, p_device text default 'other')
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare p public.players;
begin
  insert into public.players (name, sex, birth_year, weight_kg, resting_hr, max_hr, device)
  values (trim(p_name), p_sex, p_birth_year, p_weight_kg, coalesce(p_resting_hr, 60), p_max_hr, coalesce(p_device, 'other'))
  returning * into p;
  return public.rf_profile_json(p);
end $$;

create or replace function public.get_me(p_token text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  return public.rf_profile_json(public.rf_player(p_token));
end $$;

create or replace function public.update_me(
  p_token text, p_name text, p_sex text, p_birth_year int, p_weight_kg numeric,
  p_resting_hr int, p_max_hr int default null, p_device text default null)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare p public.players; a public.activities; r record;
begin
  p := public.rf_player(p_token);
  update public.players set
    name = trim(p_name), sex = p_sex, birth_year = p_birth_year, weight_kg = p_weight_kg,
    resting_hr = p_resting_hr, max_hr = p_max_hr, device = coalesce(p_device, device)
  where id = p.id returning * into p;
  -- Recalcular el esfuerzo de todas sus actividades con los datos nuevos
  for a in select * from public.activities where player_id = p.id loop
    r := public.rf_calc_trimp(a, p);
    update public.activities set trimp = r.trimp, trimp_estimated = r.estimated,
      hr_avg_used = r.avg_used, updated_at = now() where id = a.id;
  end loop;
  return public.rf_profile_json(p);
end $$;

-- ---------- Actividades -----------------------------------------------
-- p_activities: arreglo de objetos con
--   sport | type        "run", "Correr", "Outdoor Cycling", ... (texto libre)
--   workout_value, workout_unit  respaldo desde el Atajo de iPhone
--   start, end          fechas ISO 8601
--   distance_km         (o walk_run_km / cycling_km y se escoge según el deporte)
--   calories
--   hr                  arreglo o texto con valores de FC
--   avg_hr, max_hr, min_hr   (opcionales)
--   source              "health_connect" | "apple_health"
create or replace function public.ingest(p_token text, p_activities jsonb)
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
    v_sport := case when v_raw in ('run', 'bike', 'other') then v_raw else public.rf_sport(v_raw) end;
    if v_sport = 'walk' then v_sport := 'other'; end if;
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
                 case v_sport when 'run' then nullif(v_wr, 0) when 'bike' then nullif(v_cy, 0) end);
    if v_dist is null and v_sport in ('run', 'bike') and lower(coalesce(e->>'workout_unit', '')) ~ '^km' then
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
      'hr_avg', hr_avg_used, 'hr_count', coalesce(jsonb_array_length(hr_samples), 0)) order by started_at desc)
    from (select * from public.activities where player_id = p.id
          order by started_at desc limit least(coalesce(p_limit, 30), 200)) s), '[]'::jsonb);
end $$;

create or replace function public.delete_activity(p_token text, p_id bigint)
returns boolean language plpgsql volatile security definer set search_path = public as $$
declare p public.players;
begin
  p := public.rf_player(p_token);
  delete from public.activities where id = p_id and player_id = p.id;
  return found;
end $$;

-- ---------- Retos -----------------------------------------------------

create or replace function public.rf_new_code() returns text
language plpgsql volatile as $$
declare alphabet text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; c text; i int;
begin
  loop
    c := '';
    for i in 1..6 loop
      c := c || substr(alphabet, 1 + floor(random() * length(alphabet))::int, 1);
    end loop;
    exit when not exists (select 1 from public.challenges where code = c);
  end loop;
  return c;
end $$;

create or replace function public.rf_challenge_json(c public.challenges) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', c.id, 'code', c.code, 'name', c.name, 'metric', c.metric,
    'starts_on', c.starts_on, 'ends_on', c.ends_on,
    'members', (select count(*) from public.challenge_members m where m.challenge_id = c.id))
$$;

create or replace function public.create_challenge(p_token text, p_name text, p_metric text,
  p_starts_on date, p_ends_on date)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare p public.players; c public.challenges;
begin
  p := public.rf_player(p_token);
  insert into public.challenges (code, name, metric, starts_on, ends_on, created_by)
  values (public.rf_new_code(), trim(p_name), p_metric, p_starts_on, p_ends_on, p.id)
  returning * into c;
  insert into public.challenge_members (challenge_id, player_id) values (c.id, p.id);
  return public.rf_challenge_json(c);
end $$;

create or replace function public.join_challenge(p_token text, p_code text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare p public.players; c public.challenges;
begin
  p := public.rf_player(p_token);
  select * into c from public.challenges where code = upper(trim(p_code));
  if not found then raise exception 'No existe un reto con ese código'; end if;
  insert into public.challenge_members (challenge_id, player_id) values (c.id, p.id)
  on conflict do nothing;
  return public.rf_challenge_json(c);
end $$;

create or replace function public.leave_challenge(p_token text, p_code text)
returns boolean language plpgsql volatile security definer set search_path = public as $$
declare p public.players;
begin
  p := public.rf_player(p_token);
  delete from public.challenge_members m using public.challenges c
   where m.challenge_id = c.id and c.code = upper(trim(p_code)) and m.player_id = p.id;
  return found;
end $$;

create or replace function public.my_challenges(p_token text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare p public.players;
begin
  p := public.rf_player(p_token);
  return coalesce((
    select jsonb_agg(public.rf_challenge_json(c) order by c.ends_on desc, c.created_at desc)
      from public.challenges c
      join public.challenge_members m on m.challenge_id = c.id and m.player_id = p.id), '[]'::jsonb);
end $$;

-- Valor de una actividad para la métrica del reto
create or replace function public.rf_metric_value(a public.activities, metric text) returns numeric
language sql immutable as $$
  select case metric
    when 'calories' then a.calories
    when 'run_km'   then case when a.sport = 'run'  then a.distance_km else 0 end
    when 'bike_km'  then case when a.sport = 'bike' then a.distance_km else 0 end
    when 'effort'   then a.trimp
    else 0 end
$$;

-- Todo lo que necesita el dashboard de un reto, en una sola llamada.
create or replace function public.challenge_board(p_token text, p_code text, p_tz text default 'America/Mexico_City')
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare p public.players; c public.challenges; t_from timestamptz; t_to timestamptz;
begin
  p := public.rf_player(p_token);
  select * into c from public.challenges where code = upper(trim(p_code));
  if not found then raise exception 'No existe un reto con ese código'; end if;
  if not exists (select 1 from public.challenge_members where challenge_id = c.id and player_id = p.id) then
    raise exception 'No eres parte de este reto';
  end if;
  t_from := (c.starts_on::timestamp) at time zone p_tz;
  t_to   := ((c.ends_on + 1)::timestamp) at time zone p_tz;

  return jsonb_build_object(
    'challenge', public.rf_challenge_json(c),
    'today', (now() at time zone p_tz)::date,
    'rows', coalesce((
      select jsonb_agg(jsonb_build_object('player_id', s.id, 'name', s.name, 'value', round(s.value, 2),
               'activities', s.n, 'estimated', s.est, 'last_sync_at', s.last_sync_at, 'is_me', s.id = p.id)
             order by s.value desc, s.name)
        from (select pl.id, pl.name, pl.last_sync_at,
                     coalesce(sum(public.rf_metric_value(a, c.metric)), 0) as value,
                     count(a.id) filter (where public.rf_metric_value(a, c.metric) > 0) as n,
                     coalesce(bool_or(a.trimp_estimated) filter (where c.metric = 'effort'), false) as est
                from public.challenge_members m
                join public.players pl on pl.id = m.player_id
                left join public.activities a
                       on a.player_id = pl.id and a.started_at >= t_from and a.started_at < t_to
               where m.challenge_id = c.id
               group by pl.id, pl.name, pl.last_sync_at) s), '[]'::jsonb),
    'daily', coalesce((
      select jsonb_agg(jsonb_build_object('day', d.day, 'player_id', d.player_id, 'value', round(d.value, 2))
             order by d.day)
        from (select (a.started_at at time zone p_tz)::date as day, a.player_id,
                     sum(public.rf_metric_value(a, c.metric)) as value
                from public.activities a
                join public.challenge_members m on m.player_id = a.player_id and m.challenge_id = c.id
               where a.started_at >= t_from and a.started_at < t_to
               group by 1, 2
              having sum(public.rf_metric_value(a, c.metric)) > 0) d), '[]'::jsonb),
    'recent', coalesce((
      select jsonb_agg(x order by x->>'started_at' desc)
        from (select jsonb_build_object('name', pl.name, 'sport', a.sport, 'started_at', a.started_at,
                       'duration_min', a.duration_min, 'distance_km', a.distance_km, 'calories', a.calories,
                       'trimp', a.trimp, 'value', round(public.rf_metric_value(a, c.metric), 2)) as x
                from public.activities a
                join public.challenge_members m on m.player_id = a.player_id and m.challenge_id = c.id
                join public.players pl on pl.id = a.player_id
               where a.started_at >= t_from and a.started_at < t_to
                 and public.rf_metric_value(a, c.metric) > 0
               order by a.started_at desc limit 15) r), '[]'::jsonb)
  );
end $$;

-- ---------- Permisos de las funciones públicas -----------------------
do $$
declare f text;
begin
  foreach f in array array[
    'register(text,text,int,numeric,int,int,text)',
    'get_me(text)',
    'update_me(text,text,text,int,numeric,int,int,text)',
    'ingest(text,jsonb)',
    'my_activities(text,int)',
    'delete_activity(text,bigint)',
    'create_challenge(text,text,text,date,date)',
    'join_challenge(text,text)',
    'leave_challenge(text,text)',
    'my_challenges(text)',
    'challenge_board(text,text,text)'] loop
    if exists (select 1 from pg_roles where rolname = 'anon') then
      execute format('grant execute on function public.%s to anon', f);
    end if;
  end loop;
end $$;

-- Funciones internas: que no se puedan llamar desde la app
do $$
declare f text;
begin
  foreach f in array array['rf_player(text)', 'rf_profile_json(public.players)',
                           'rf_challenge_json(public.challenges)'] loop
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
