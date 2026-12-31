-- v12: calendario, plan de entrenamiento, recordatorios y calendario suscribible (.ics)
create table if not exists public.training_plans (
  id          bigserial primary key,
  player_id   uuid not null references public.players(id) on delete cascade,
  goal        text not null,
  config      jsonb not null default '{}'::jsonb,     -- respuestas del generador
  starts_on   date not null,
  ends_on     date not null,
  remind      boolean not null default true,
  active      boolean not null default true,
  created_at  timestamptz not null default now()
);
create index if not exists training_plans_player on public.training_plans (player_id) where active;

create table if not exists public.plan_sessions (
  id         bigserial primary key,
  plan_id    bigint not null references public.training_plans(id) on delete cascade,
  player_id  uuid not null references public.players(id) on delete cascade,
  day        date not null,
  sport      text not null,
  kind       text not null,          -- easy | long | tempo | intervals | hiit | strength | race | mobility
  title      text not null,
  minutes    int not null default 0,
  target     numeric(7,1) not null default 0,   -- esfuerzo (TRIMP) objetivo
  notes      text
);
create index if not exists plan_sessions_player_day on public.plan_sessions (player_id, day);

alter table public.players add column if not exists cal_token text unique;

alter table public.training_plans enable row level security;
alter table public.plan_sessions enable row level security;
do $$ declare t text; begin
  foreach t in array array['training_plans','plan_sessions'] loop
    execute format('revoke all on public.%I from public', t);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on public.%I from anon', t); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('revoke all on public.%I from authenticated', t); end if;
  end loop;
end $$;

-- El plan activo con sus sesiones y si ya se cumplieron (entrenos de ese día)
create or replace function public.rf_plan_json(p_player uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select case when tp.id is null then null else jsonb_build_object(
    'id', tp.id, 'goal', tp.goal, 'config', tp.config, 'starts_on', tp.starts_on, 'ends_on', tp.ends_on, 'remind', tp.remind,
    'sessions', coalesce((select jsonb_agg(jsonb_build_object(
        'id', s.id, 'day', s.day, 'sport', s.sport, 'kind', s.kind, 'title', s.title, 'minutes', s.minutes,
        'target', s.target, 'notes', s.notes,
        'done', (select coalesce(round(sum(a.trimp)), 0) from public.activities a
                  where a.player_id = p_player and (a.started_at at time zone 'America/Mexico_City')::date = s.day)
      ) order by s.day, s.id) from public.plan_sessions s where s.plan_id = tp.id), '[]'::jsonb)) end
  from (select 1) x left join lateral (
    select * from public.training_plans where player_id = p_player and active order by id desc limit 1) tp on true
$$;

create or replace function public.plan_get(p_token text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare p public.players;
begin
  p := public.rf_player(p_token);
  return public.rf_plan_json(p.id);
end $$;

-- Guarda un plan nuevo (lo arma la app con sus reglas) y desactiva el anterior
create or replace function public.plan_save(p_token text, p_goal text, p_config jsonb, p_sessions jsonb, p_remind boolean default true)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare p public.players; pid bigint; e jsonb; d0 date; d1 date; n int := 0;
begin
  p := public.rf_player(p_token);
  if jsonb_typeof(p_sessions) <> 'array' or jsonb_array_length(p_sessions) = 0 then raise exception 'El plan está vacío'; end if;
  if jsonb_array_length(p_sessions) > 400 then raise exception 'Plan demasiado largo'; end if;
  select min((x->>'day')::date), max((x->>'day')::date) into d0, d1 from jsonb_array_elements(p_sessions) x;
  if d1 - d0 > 190 then raise exception 'Un plan puede durar máximo 26 semanas'; end if;
  update public.training_plans set active = false where player_id = p.id and active;
  insert into public.training_plans (player_id, goal, config, starts_on, ends_on, remind)
  values (p.id, left(coalesce(p_goal, 'fitness'), 30), coalesce(p_config, '{}'::jsonb), d0, d1, coalesce(p_remind, true))
  returning id into pid;
  for e in select * from jsonb_array_elements(p_sessions) loop
    insert into public.plan_sessions (plan_id, player_id, day, sport, kind, title, minutes, target, notes)
    values (pid, p.id, (e->>'day')::date, left(coalesce(e->>'sport', 'other'), 20), left(coalesce(e->>'kind', 'easy'), 20),
            left(coalesce(e->>'title', 'Entreno'), 80), greatest(0, least(600, coalesce((e->>'minutes')::int, 0))),
            greatest(0, least(2000, coalesce((e->>'target')::numeric, 0))), left(e->>'notes', 500));
    n := n + 1;
  end loop;
  return public.rf_plan_json(p.id);
end $$;

create or replace function public.plan_delete(p_token text)
returns boolean language plpgsql volatile security definer set search_path = public as $$
declare p public.players;
begin
  p := public.rf_player(p_token);
  update public.training_plans set active = false where player_id = p.id and active;
  return true;
end $$;

create or replace function public.plan_set_remind(p_token text, p_on boolean)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare p public.players;
begin
  p := public.rf_player(p_token);
  update public.training_plans set remind = coalesce(p_on, true) where player_id = p.id and active;
  return public.rf_plan_json(p.id);
end $$;

-- Mes del calendario: entrenos hechos y sesiones planeadas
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
        'title', s.title, 'minutes', s.minutes, 'target', s.target, 'notes', s.notes) order by s.day)
      from public.plan_sessions s join public.training_plans tp on tp.id = s.plan_id and tp.active
      where s.player_id = p.id and s.day between p_from and p_to), '[]'::jsonb));
end $$;

-- Link secreto del calendario suscribible
create or replace function public.my_calendar_token(p_token text, p_reset boolean default false)
returns text language plpgsql volatile security definer set search_path = public as $$
declare p public.players; t text;
begin
  p := public.rf_player(p_token);
  if p.cal_token is null or p_reset then
    t := replace(gen_random_uuid()::text, '-', '') || left(replace(gen_random_uuid()::text, '-', ''), 8);
    update public.players set cal_token = t where id = p.id;
    return t;
  end if;
  return p.cal_token;
end $$;

-- Para la función "calendar": todo lo que va en el .ics de alguien (se pide con su link secreto)
create or replace function public.rf_calendar_feed(p_cal_token text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare p public.players;
begin
  if p_cal_token is null or length(p_cal_token) < 20 then return null; end if;
  select * into p from public.players where cal_token = p_cal_token;
  if not found then return null; end if;
  return jsonb_build_object('name', p.name,
    'sessions', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'day', s.day, 'sport', s.sport, 'kind', s.kind,
        'title', s.title, 'minutes', s.minutes, 'notes', s.notes))
      from public.plan_sessions s join public.training_plans tp on tp.id = s.plan_id and tp.active
      where s.player_id = p.id and s.day >= current_date - 30), '[]'::jsonb),
    'activities', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'start', started_at, 'end', ended_at, 'sport', sport,
        'minutes', round(duration_min), 'trimp', round(trimp), 'km', distance_km, 'kcal', round(calories)))
      from public.activities where player_id = p.id and started_at > now() - interval '60 days'), '[]'::jsonb));
end $$;

-- Recordatorio diario (7:00 CDMX): lo que toca hoy según el plan
create or replace function public.rf_plan_reminders()
returns int language plpgsql volatile security definer set search_path = public as $$
declare r record; n int := 0; today date := (now() at time zone 'America/Mexico_City')::date;
begin
  for r in select s.* from public.plan_sessions s join public.training_plans tp on tp.id = s.plan_id and tp.active and tp.remind
            where s.day = today and s.kind <> 'rest'
              and not exists (select 1 from public.notifications nn where nn.player_id = s.player_id and nn.kind = 'plan'
                                and (nn.created_at at time zone 'America/Mexico_City')::date = today)
  loop
    insert into public.notifications (player_id, kind, title, body, data)
    values (r.player_id, 'plan', 'Hoy toca: ' || r.title,
            case when r.minutes > 0 then r.minutes || ' min. ' else '' end || coalesce(left(r.notes, 140), ''),
            jsonb_build_object('screen', 'calendar'));
    n := n + 1;
  end loop;
  return n;
end $$;
revoke execute on function public.rf_plan_reminders() from public, anon, authenticated;

do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule('plan-reminders') where exists (select 1 from cron.job where jobname = 'plan-reminders');
    perform cron.schedule('plan-reminders', '0 13 * * *', 'select public.rf_plan_reminders()');
  end if;
end $$;
