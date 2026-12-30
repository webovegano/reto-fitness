-- ============================================================
--  Reto Fitness — v5 (correr después de v4; se puede repetir)
--  Editar el tipo de actividad (p. ej. lo que llegó como "Otro")
-- ============================================================

alter table public.activities add column if not exists sport_manual boolean not null default false;

-- Cambia el deporte de un entreno propio; queda fijo aunque se vuelva a sincronizar
create or replace function public.set_activity_sport(p_token text, p_id bigint, p_sport text)
returns boolean language plpgsql volatile security definer set search_path = public as $$
declare p public.players;
begin
  p := public.rf_player(p_token);
  if not (p_sport = any(public.rf_sports())) then raise exception 'Deporte inválido'; end if;
  update public.activities set sport = p_sport, sport_manual = true
   where id = p_id and player_id = p.id;
  if not found then return false; end if;
  perform public.rf_refresh_ranks_for_player(p.id, null);
  return true;
end $$;

grant execute on function public.set_activity_sport(text, bigint, text) to anon;

-- Ingesta: respeta el deporte elegido a mano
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
        source = coalesce(e->>'source', source), sport = case when sport_manual then sport else v_sport end, sport_raw = nullif(v_raw, ''),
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
