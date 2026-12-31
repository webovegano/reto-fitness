-- v14: editar sesiones del plan y ajuste cada 2 semanas (con reglas o con IA)
alter table public.plan_sessions add column if not exists edited boolean not null default false;  -- la persona la movió/cambió: el ajuste no la toca
alter table public.training_plans add column if not exists next_review date;
alter table public.training_plans add column if not exists last_review date;

create table if not exists public.plan_adjustments (
  id         bigserial primary key,
  plan_id    bigint not null references public.training_plans(id) on delete cascade,
  created_at timestamptz not null default now(),
  method     text not null,      -- rules | ai | manual-ai
  range_from date,
  range_to   date,
  summary    text
);
create index if not exists plan_adjustments_plan on public.plan_adjustments (plan_id, created_at desc);
alter table public.plan_adjustments enable row level security;
do $$ begin
  revoke all on public.plan_adjustments from public;
  if exists (select 1 from pg_roles where rolname = 'anon') then revoke all on public.plan_adjustments from anon; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then revoke all on public.plan_adjustments from authenticated; end if;
end $$;

-- Planes que ya existían: primera revisión en 2 semanas a partir de hoy (o de su inicio si es en el futuro)
update public.training_plans set next_review = greatest(starts_on, (now() at time zone 'America/Mexico_City')::date) + 14
where next_review is null;

-- El plan activo con sesiones, revisión, historial de ajustes y señales de cansancio de los últimos días
create or replace function public.rf_plan_json(p_player uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select case when tp.id is null then null else jsonb_build_object(
    'id', tp.id, 'goal', tp.goal, 'config', tp.config, 'starts_on', tp.starts_on, 'ends_on', tp.ends_on, 'remind', tp.remind,
    'next_review', tp.next_review, 'last_review', tp.last_review,
    'sessions', coalesce((select jsonb_agg(jsonb_build_object(
        'id', s.id, 'day', s.day, 'sport', s.sport, 'kind', s.kind, 'title', s.title, 'minutes', s.minutes,
        'target', s.target, 'notes', s.notes, 'edited', s.edited,
        'done', (select coalesce(round(sum(a.trimp)), 0) from public.activities a
                  where a.player_id = p_player and (a.started_at at time zone 'America/Mexico_City')::date = s.day)
      ) order by s.day, s.id) from public.plan_sessions s where s.plan_id = tp.id), '[]'::jsonb),
    'adjustments', coalesce((select jsonb_agg(jsonb_build_object('at', a.created_at, 'method', a.method, 'from', a.range_from,
        'to', a.range_to, 'summary', a.summary) order by a.created_at desc)
      from (select * from public.plan_adjustments where plan_id = tp.id order by created_at desc limit 8) a), '[]'::jsonb),
    'wellness', (select jsonb_build_object(
        'hrv7', round(avg(d.hrv_ms) filter (where d.day > today - 7), 1),
        'hrv30', round(avg(d.hrv_ms), 1),
        'rhr7', round(avg(d.resting_hr) filter (where d.day > today - 7), 1),
        'rhr30', round(avg(d.resting_hr), 1),
        'bb7', round(avg(d.bb_max) filter (where d.day > today - 7)),
        'sleep7', round(avg(d.sleep_min) filter (where d.day > today - 7)))
      from public.daily_stats d, (select (now() at time zone 'America/Mexico_City')::date as today) t
      where d.player_id = p_player and d.day > t.today - 30),
    'recent', coalesce((select jsonb_agg(jsonb_build_object('day', (a.started_at at time zone 'America/Mexico_City')::date,
        'sport', a.sport, 'minutes', round(a.duration_min), 'trimp', round(a.trimp), 'km', a.distance_km) order by a.started_at)
      from public.activities a where a.player_id = p_player
        and a.started_at > now() - interval '15 days'), '[]'::jsonb)) end
  from (select 1) x left join lateral (
    select * from public.training_plans where player_id = p_player and active order by id desc limit 1) tp on true
$$;

-- Plan nuevo: primera revisión 2 semanas después de que arranca
create or replace function public.plan_save(p_token text, p_goal text, p_config jsonb, p_sessions jsonb, p_remind boolean default true)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare p public.players; pid bigint; e jsonb; d0 date; d1 date;
begin
  p := public.rf_player(p_token);
  if jsonb_typeof(p_sessions) <> 'array' or jsonb_array_length(p_sessions) = 0 then raise exception 'El plan está vacío'; end if;
  if jsonb_array_length(p_sessions) > 400 then raise exception 'Plan demasiado largo'; end if;
  select min((x->>'day')::date), max((x->>'day')::date) into d0, d1 from jsonb_array_elements(p_sessions) x;
  if d1 - d0 > 371 then raise exception 'Un plan puede durar máximo 52 semanas'; end if;
  update public.training_plans set active = false where player_id = p.id and active;
  insert into public.training_plans (player_id, goal, config, starts_on, ends_on, remind, next_review)
  values (p.id, left(coalesce(p_goal, 'fitness'), 30), coalesce(p_config, '{}'::jsonb), d0, d1, coalesce(p_remind, true),
          greatest(d0, (now() at time zone 'America/Mexico_City')::date) + 14)
  returning id into pid;
  for e in select * from jsonb_array_elements(p_sessions) loop
    insert into public.plan_sessions (plan_id, player_id, day, sport, kind, title, minutes, target, notes)
    values (pid, p.id, (e->>'day')::date, left(coalesce(e->>'sport', 'other'), 20), left(coalesce(e->>'kind', 'easy'), 20),
            left(coalesce(e->>'title', 'Entreno'), 80), greatest(0, least(600, coalesce((e->>'minutes')::int, 0))),
            greatest(0, least(2000, coalesce((e->>'target')::numeric, 0))), left(e->>'notes', 500));
  end loop;
  return public.rf_plan_json(p.id);
end $$;

-- Agregar (p_id nulo) o cambiar una sesión. Queda marcada como editada para que el ajuste automático la respete.
create or replace function public.plan_session_save(p_token text, p_id bigint, p_day date, p_sport text, p_kind text,
  p_title text, p_minutes int, p_target numeric, p_notes text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare p public.players; tp public.training_plans;
begin
  p := public.rf_player(p_token);
  select * into tp from public.training_plans where player_id = p.id and active order by id desc limit 1;
  if tp.id is null then raise exception 'No tienes un plan activo'; end if;
  if p_day is null then raise exception 'Falta la fecha'; end if;
  if p_id is null then
    insert into public.plan_sessions (plan_id, player_id, day, sport, kind, title, minutes, target, notes, edited)
    values (tp.id, p.id, p_day, left(coalesce(p_sport, 'other'), 20), left(coalesce(p_kind, 'easy'), 20),
            left(coalesce(nullif(trim(p_title), ''), 'Entreno'), 80), greatest(0, least(600, coalesce(p_minutes, 0))),
            greatest(0, least(2000, coalesce(p_target, 0))), left(p_notes, 500), true);
  else
    update public.plan_sessions set day = p_day, sport = left(coalesce(p_sport, sport), 20), kind = left(coalesce(p_kind, kind), 20),
      title = left(coalesce(nullif(trim(p_title), ''), title), 80), minutes = greatest(0, least(600, coalesce(p_minutes, minutes))),
      target = greatest(0, least(2000, coalesce(p_target, target))), notes = left(p_notes, 500), edited = true
    where id = p_id and plan_id = tp.id;
    if not found then raise exception 'No encontré esa sesión'; end if;
  end if;
  if p_day > tp.ends_on then update public.training_plans set ends_on = p_day where id = tp.id; end if;
  if p_day < tp.starts_on then update public.training_plans set starts_on = p_day where id = tp.id; end if;
  return public.rf_plan_json(p.id);
end $$;

create or replace function public.plan_session_delete(p_token text, p_id bigint)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare p public.players;
begin
  p := public.rf_player(p_token);
  delete from public.plan_sessions s using public.training_plans tp
  where s.id = p_id and tp.id = s.plan_id and tp.player_id = p.id and tp.active;
  return public.rf_plan_json(p.id);
end $$;

-- Ajuste: reemplaza las sesiones NO editadas entre p_from y p_to (nunca días pasados), guarda el porqué y la próxima revisión
create or replace function public.plan_adjust(p_token text, p_from date, p_to date, p_sessions jsonb, p_method text,
  p_summary text, p_next_review date)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare p public.players; tp public.training_plans; e jsonb; today date := (now() at time zone 'America/Mexico_City')::date; d date;
begin
  p := public.rf_player(p_token);
  select * into tp from public.training_plans where player_id = p.id and active order by id desc limit 1;
  if tp.id is null then raise exception 'No tienes un plan activo'; end if;
  if p_from < today then p_from := today; end if;
  if p_to - p_from > 31 then raise exception 'Un ajuste cubre máximo un mes'; end if;
  if jsonb_typeof(coalesce(p_sessions, '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(p_sessions, '[]'::jsonb)) > 60 then
    raise exception 'Ajuste no válido';
  end if;
  delete from public.plan_sessions where plan_id = tp.id and not edited and day between p_from and p_to;
  for e in select * from jsonb_array_elements(coalesce(p_sessions, '[]'::jsonb)) loop
    d := (e->>'day')::date;
    continue when d < p_from or d > p_to;
    insert into public.plan_sessions (plan_id, player_id, day, sport, kind, title, minutes, target, notes)
    values (tp.id, p.id, d, left(coalesce(e->>'sport', 'other'), 20), left(coalesce(e->>'kind', 'easy'), 20),
            left(coalesce(e->>'title', 'Entreno'), 80), greatest(0, least(600, coalesce((e->>'minutes')::int, 0))),
            greatest(0, least(2000, coalesce((e->>'target')::numeric, 0))), left(e->>'notes', 500));
  end loop;
  insert into public.plan_adjustments (plan_id, method, range_from, range_to, summary)
  values (tp.id, left(coalesce(p_method, 'rules'), 20), p_from, p_to, left(p_summary, 600));
  update public.training_plans set last_review = today,
    next_review = coalesce(p_next_review, today + 14) where id = tp.id;
  return public.rf_plan_json(p.id);
end $$;

-- Posponer la revisión (si la persona dice "ahorita no")
create or replace function public.plan_snooze_review(p_token text, p_days int default 2)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare p public.players;
begin
  p := public.rf_player(p_token);
  update public.training_plans set next_review = (now() at time zone 'America/Mexico_City')::date + greatest(1, least(14, coalesce(p_days, 2)))
  where player_id = p.id and active;
  return public.rf_plan_json(p.id);
end $$;

-- El calendario también sabe qué sesiones son editadas
create or replace function public.calendar_range(p_token text, p_from date, p_to date)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare p public.players;
begin
  p := public.rf_player(p_token);
  if p_to - p_from > 62 then p_to := p_from + 62; end if;
  return jsonb_build_object(
    'activities', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'day', (started_at at time zone 'America/Mexico_City')::date,
        'started_at', started_at, 'sport', sport, 'minutes', round(duration_min), 'trimp', round(trimp), 'km', distance_km) order by started_at)
      from public.activities where player_id = p.id
        and (started_at at time zone 'America/Mexico_City')::date between p_from and p_to), '[]'::jsonb),
    'sessions', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'day', s.day, 'sport', s.sport, 'kind', s.kind,
        'title', s.title, 'minutes', s.minutes, 'target', s.target, 'notes', s.notes, 'edited', s.edited) order by s.day)
      from public.plan_sessions s join public.training_plans tp on tp.id = s.plan_id and tp.active
      where s.player_id = p.id and s.day between p_from and p_to), '[]'::jsonb));
end $$;

grant execute on function public.plan_session_save(text, bigint, date, text, text, text, int, numeric, text) to anon, authenticated;
grant execute on function public.plan_session_delete(text, bigint) to anon, authenticated;
grant execute on function public.plan_adjust(text, date, date, jsonb, text, text, date) to anon, authenticated;
grant execute on function public.plan_snooze_review(text, int) to anon, authenticated;
