-- =====================================================================
--  Reto Fitness — v2  (correr DESPUÉS de schema.sql; se puede repetir)
--  · FC en reposo automática           · retos por % de meta personal
--  · reacciones en el feed             · avisos "te pasaron" (+ push iPhone)
--  · enlace compartido del Atajo       · resumen al terminar el reto
-- =====================================================================

-- pg_net (Supabase lo trae) para mandar push; si no existe, todo lo demás funciona igual
do $$ begin
  create extension if not exists pg_net;
exception when others then raise notice 'pg_net no disponible: sin push'; end $$;

-- ---------- Columnas nuevas -------------------------------------------
alter table public.players           add column if not exists resting_hr_auto boolean not null default true;
alter table public.challenges        add column if not exists mode text not null default 'total';
alter table public.challenge_members add column if not exists goal numeric(10,2);
alter table public.challenge_members add column if not exists rank int;
do $$ begin
  alter table public.challenges add constraint challenges_mode_chk check (mode in ('total', 'goal'));
exception when duplicate_object then null; end $$;

-- ---------- Tablas nuevas ---------------------------------------------
create table if not exists public.app_config (
  key        text primary key,
  value      text,
  updated_at timestamptz not null default now()
);

create table if not exists public.reactions (
  activity_id bigint not null references public.activities(id) on delete cascade,
  player_id   uuid   not null references public.players(id) on delete cascade,
  emoji       text   not null check (emoji in ('🔥', '💪', '😂', '👏', '😮')),
  created_at  timestamptz not null default now(),
  primary key (activity_id, player_id, emoji)
);

create table if not exists public.notifications (
  id         bigserial primary key,
  player_id  uuid not null references public.players(id) on delete cascade,
  kind       text not null,
  title      text not null,
  body       text not null,
  data       jsonb,
  created_at timestamptz not null default now(),
  read_at    timestamptz
);
create index if not exists notifications_player on public.notifications (player_id, id desc);

create table if not exists public.push_subscriptions (
  endpoint   text primary key,
  player_id  uuid not null references public.players(id) on delete cascade,
  p256dh     text not null,
  auth       text not null,
  created_at timestamptz not null default now()
);

alter table public.app_config         enable row level security;
alter table public.reactions          enable row level security;
alter table public.notifications      enable row level security;
alter table public.push_subscriptions enable row level security;
revoke all on public.app_config, public.reactions, public.notifications, public.push_subscriptions from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on public.app_config, public.reactions, public.notifications, public.push_subscriptions from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke all on public.app_config, public.reactions, public.notifications, public.push_subscriptions from authenticated';
  end if;
end $$;

-- Secreto interno para que la función de push pueda llamar de regreso
insert into public.app_config (key, value)
values ('push_secret', replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''))
on conflict (key) do nothing;

-- ---------- Perfil ----------------------------------------------------
create or replace function public.rf_profile_json(p public.players) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', p.id, 'token', p.token, 'name', p.name, 'sex', p.sex,
    'birth_year', p.birth_year, 'weight_kg', p.weight_kg,
    'resting_hr', p.resting_hr, 'resting_hr_auto', p.resting_hr_auto, 'max_hr', p.max_hr,
    'max_hr_used', public.rf_max_hr(p), 'device', p.device,
    'last_sync_at', p.last_sync_at,
    'activity_count', (select count(*) from public.activities where player_id = p.id),
    'last_activity_at', (select max(started_at) from public.activities where player_id = p.id))
$$;

create or replace function public.rf_recompute_player(p public.players) returns void
language plpgsql volatile security definer set search_path = public as $$
declare a public.activities; r record;
begin
  for a in select * from public.activities where player_id = p.id loop
    r := public.rf_calc_trimp(a, p);
    update public.activities set trimp = r.trimp, trimp_estimated = r.estimated,
      hr_avg_used = r.avg_used, updated_at = now() where id = a.id;
  end loop;
end $$;

drop function if exists public.update_me(text, text, text, int, numeric, int, int, text);
create or replace function public.update_me(
  p_token text, p_name text, p_sex text, p_birth_year int, p_weight_kg numeric,
  p_resting_hr int, p_max_hr int default null, p_device text default null, p_resting_auto boolean default null)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare p public.players;
begin
  p := public.rf_player(p_token);
  update public.players set
    name = trim(p_name), sex = p_sex, birth_year = p_birth_year, weight_kg = p_weight_kg,
    resting_hr = p_resting_hr, max_hr = p_max_hr, device = coalesce(p_device, device),
    resting_hr_auto = coalesce(p_resting_auto, resting_hr_auto)
  where id = p.id returning * into p;
  perform public.rf_recompute_player(p);
  perform public.rf_refresh_ranks_for_player(p.id, null);
  return public.rf_profile_json(p);
end $$;

-- ---------- Retos: valor por miembro y ranking ------------------------

create or replace function public.rf_member_values(c public.challenges, p_tz text default 'America/Mexico_City')
returns table (player_id uuid, name text, value numeric, goal numeric, pct numeric, n bigint, est boolean,
               last_sync_at timestamptz, rank int)
language sql stable security definer set search_path = public as $$
  with v as (
    select pl.id as player_id, pl.name, pl.last_sync_at, m.goal,
           coalesce(sum(public.rf_metric_value(a, c.metric)), 0) as value,
           count(a.id) filter (where public.rf_metric_value(a, c.metric) > 0) as n,
           coalesce(bool_or(a.trimp_estimated) filter (where c.metric = 'effort'), false) as est
      from public.challenge_members m
      join public.players pl on pl.id = m.player_id
      left join public.activities a
             on a.player_id = pl.id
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

-- Recalcula lugares de los retos activos de un jugador y avisa a quien fue rebasado por "actor".
create or replace function public.rf_refresh_ranks(c public.challenges, actor uuid)
returns void language plpgsql volatile security definer set search_path = public as $$
declare
  r record; me record; unit text; gap numeric;
  today date := (now() at time zone 'America/Mexico_City')::date;
begin
  if today < c.starts_on or today > c.ends_on then return; end if;
  unit := case when c.mode = 'goal' then '%' when c.metric = 'calories' then 'kcal'
               when c.metric = 'effort' then 'pts' else 'km' end;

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
        -- El actor estaba abajo de esta persona y ahora está arriba → avisarle
        if r.old_rank is not null and me.old_rank > r.old_rank and me.rank < r.rank then
          gap := case when c.mode = 'goal' then me.pct - r.pct else me.value - r.value end;
          insert into public.notifications (player_id, kind, title, body, data)
          values (r.player_id, 'passed',
                  '😤 ' || me.name || ' te pasó',
                  'En «' || c.name || '» vas ' || r.rank || 'º. Te faltan ' ||
                    trim(to_char(greatest(gap, 0), 'FM999990.0')) || ' ' || unit || ' para recuperar tu lugar.',
                  jsonb_build_object('code', c.code));
        end if;
      end loop;
    end if;
  end if;

  update public.challenge_members m set rank = v.rank
    from public.rf_member_values(c) v
   where m.challenge_id = c.id and m.player_id = v.player_id;
end $$;

create or replace function public.rf_refresh_ranks_for_player(p_player uuid, actor uuid)
returns void language plpgsql volatile security definer set search_path = public as $$
declare c public.challenges;
begin
  for c in select ch.* from public.challenges ch
             join public.challenge_members m on m.challenge_id = ch.id and m.player_id = p_player loop
    perform public.rf_refresh_ranks(c, actor);
  end loop;
end $$;

create or replace function public.rf_challenge_json(c public.challenges) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', c.id, 'code', c.code, 'name', c.name, 'metric', c.metric, 'mode', c.mode,
    'starts_on', c.starts_on, 'ends_on', c.ends_on,
    'members', (select count(*) from public.challenge_members m where m.challenge_id = c.id))
$$;

drop function if exists public.create_challenge(text, text, text, date, date);
create or replace function public.create_challenge(p_token text, p_name text, p_metric text,
  p_starts_on date, p_ends_on date, p_mode text default 'total', p_goal numeric default null)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare p public.players; c public.challenges;
begin
  p := public.rf_player(p_token);
  if p_mode = 'goal' and coalesce(p_goal, 0) <= 0 then raise exception 'Pon tu meta personal'; end if;
  insert into public.challenges (code, name, metric, starts_on, ends_on, created_by, mode)
  values (public.rf_new_code(), trim(p_name), p_metric, p_starts_on, p_ends_on, p.id, coalesce(p_mode, 'total'))
  returning * into c;
  insert into public.challenge_members (challenge_id, player_id, goal) values (c.id, p.id, p_goal);
  perform public.rf_refresh_ranks(c, null);
  return public.rf_challenge_json(c);
end $$;

drop function if exists public.join_challenge(text, text);
create or replace function public.join_challenge(p_token text, p_code text, p_goal numeric default null)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare p public.players; c public.challenges;
begin
  p := public.rf_player(p_token);
  select * into c from public.challenges where code = upper(trim(p_code));
  if not found then raise exception 'No existe un reto con ese código'; end if;
  insert into public.challenge_members (challenge_id, player_id, goal) values (c.id, p.id, p_goal)
  on conflict (challenge_id, player_id) do update set goal = coalesce(excluded.goal, challenge_members.goal);
  perform public.rf_refresh_ranks(c, null);
  return public.rf_challenge_json(c) || jsonb_build_object('my_goal',
    (select goal from public.challenge_members where challenge_id = c.id and player_id = p.id));
end $$;

create or replace function public.set_goal(p_token text, p_code text, p_goal numeric)
returns boolean language plpgsql volatile security definer set search_path = public as $$
declare p public.players; c public.challenges;
begin
  p := public.rf_player(p_token);
  if coalesce(p_goal, 0) <= 0 then raise exception 'La meta debe ser mayor a 0'; end if;
  select * into c from public.challenges where code = upper(trim(p_code));
  update public.challenge_members set goal = p_goal where challenge_id = c.id and player_id = p.id;
  perform public.rf_refresh_ranks(c, null);
  return found;
end $$;

-- Ojo: ahora regresa el código para poder abrir el reto
create or replace function public.challenge_preview(p_code text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare c public.challenges;
begin
  select * into c from public.challenges where code = upper(trim(p_code));
  if not found then raise exception 'No existe un reto con ese código'; end if;
  return public.rf_challenge_json(c);
end $$;

-- ---------- Actividades: ingest con FC en reposo -----------------------
-- Se renombra la versión de v1 y se envuelve, para no duplicar la lógica.
do $$ begin
  if exists (select 1 from pg_proc where proname = 'ingest' and pronamespace = 'public'::regnamespace
             and pg_get_function_identity_arguments(oid) = 'p_token text, p_activities jsonb') then
    alter function public.ingest(text, jsonb) rename to rf_ingest_v1;
    revoke execute on function public.rf_ingest_v1(text, jsonb) from public;
    if exists (select 1 from pg_roles where rolname = 'anon') then
      execute 'revoke execute on function public.rf_ingest_v1(text, jsonb) from anon';
    end if;
  end if;
end $$;

create or replace function public.ingest(p_token text, p_activities jsonb, p_resting_hr numeric default null)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare p public.players; res jsonb; rhr int;
begin
  p := public.rf_player(p_token);
  rhr := round(public.rf_num(to_jsonb(p_resting_hr)));
  if p.resting_hr_auto and rhr between 30 and 120 and rhr <> p.resting_hr then
    update public.players set resting_hr = rhr where id = p.id returning * into p;
    perform public.rf_recompute_player(p);
  end if;
  res := public.rf_ingest_v1(p_token, coalesce(p_activities, '[]'::jsonb));
  if coalesce((res->>'inserted')::int, 0) + coalesce((res->>'updated')::int, 0) > 0 or rhr is not null then
    perform public.rf_refresh_ranks_for_player(p.id, p.id);
  end if;
  return res || jsonb_build_object('resting_hr', (select resting_hr from public.players where id = p.id));
end $$;

-- ---------- Reacciones ------------------------------------------------
create or replace function public.react(p_token text, p_activity_id bigint, p_emoji text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare p public.players; owner uuid; a public.activities; actor_name text;
begin
  p := public.rf_player(p_token);
  select * into a from public.activities where id = p_activity_id;
  if not found then raise exception 'Ese entreno ya no existe'; end if;
  -- Solo gente que comparte un reto con el dueño del entreno
  if a.player_id <> p.id and not exists (
       select 1 from public.challenge_members m1
         join public.challenge_members m2 on m2.challenge_id = m1.challenge_id
        where m1.player_id = p.id and m2.player_id = a.player_id) then
    raise exception 'No compartes un reto con esa persona';
  end if;
  if exists (select 1 from public.reactions where activity_id = a.id and player_id = p.id and emoji = p_emoji) then
    delete from public.reactions where activity_id = a.id and player_id = p.id and emoji = p_emoji;
  else
    insert into public.reactions (activity_id, player_id, emoji) values (a.id, p.id, p_emoji);
    if a.player_id <> p.id then
      insert into public.notifications (player_id, kind, title, body, data)
      values (a.player_id, 'reaction', p_emoji || ' ' || p.name || ' reaccionó a tu entreno',
              case a.sport when 'run' then 'Tu carrera' when 'bike' then 'Tu rodada' else 'Tu entreno' end ||
              ' del ' || to_char(a.started_at at time zone 'America/Mexico_City', 'DD/MM'),
              jsonb_build_object('activity_id', a.id));
    end if;
  end if;
  return coalesce((select jsonb_object_agg(emoji, n) from (
    select emoji, count(*) n from public.reactions where activity_id = a.id group by emoji) x), '{}'::jsonb);
end $$;

-- ---------- Tablero completo (reemplaza el de v1) ---------------------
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
    'my_goal', (select goal from public.challenge_members where challenge_id = c.id and player_id = p.id),
    'rows', coalesce((
      select jsonb_agg(jsonb_build_object('player_id', v.player_id, 'name', v.name, 'value', round(v.value, 2),
               'goal', v.goal, 'pct', v.pct, 'rank', v.rank,
               'activities', v.n, 'estimated', v.est, 'last_sync_at', v.last_sync_at, 'is_me', v.player_id = p.id)
             order by v.rank, v.name)
        from public.rf_member_values(c, p_tz) v), '[]'::jsonb),
    'daily', coalesce((
      select jsonb_agg(jsonb_build_object('day', d.day, 'player_id', d.player_id, 'value', round(d.value, 2)) order by d.day)
        from (select (a.started_at at time zone p_tz)::date as day, a.player_id,
                     sum(public.rf_metric_value(a, c.metric)) as value
                from public.activities a
                join public.challenge_members m on m.player_id = a.player_id and m.challenge_id = c.id
               where a.started_at >= t_from and a.started_at < t_to
               group by 1, 2
              having sum(public.rf_metric_value(a, c.metric)) > 0) d), '[]'::jsonb),
    'recent', coalesce((
      select jsonb_agg(x order by x->>'started_at' desc)
        from (select jsonb_build_object('id', a.id, 'name', pl.name, 'is_me', pl.id = p.id, 'sport', a.sport,
                       'started_at', a.started_at, 'duration_min', a.duration_min, 'distance_km', a.distance_km,
                       'calories', a.calories, 'trimp', a.trimp,
                       'value', round(public.rf_metric_value(a, c.metric), 2),
                       'reactions', coalesce((select jsonb_object_agg(emoji, n) from (
                           select emoji, count(*) n from public.reactions r where r.activity_id = a.id group by emoji) rr), '{}'::jsonb),
                       'mine', coalesce((select jsonb_agg(emoji) from public.reactions r
                                          where r.activity_id = a.id and r.player_id = p.id), '[]'::jsonb)) as x
                from public.activities a
                join public.challenge_members m on m.player_id = a.player_id and m.challenge_id = c.id
                join public.players pl on pl.id = a.player_id
               where a.started_at >= t_from and a.started_at < t_to
                 and public.rf_metric_value(a, c.metric) > 0
               order by a.started_at desc limit 20) r), '[]'::jsonb),
    'stats', (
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
       where a.started_at >= t_from and a.started_at < t_to)
  );
end $$;

-- ---------- Avisos ----------------------------------------------------
create or replace function public.my_notifications(p_token text, p_after_id bigint default 0, p_limit int default 20)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare p public.players;
begin
  p := public.rf_player(p_token);
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', id, 'kind', kind, 'title', title, 'body', body, 'data', data,
                                        'created_at', created_at, 'read', read_at is not null) order by id desc)
      from (select * from public.notifications
             where player_id = p.id and id > coalesce(p_after_id, 0)
             order by id desc limit least(coalesce(p_limit, 20), 100)) n), '[]'::jsonb);
end $$;

create or replace function public.mark_notifications_read(p_token text, p_up_to_id bigint)
returns int language plpgsql volatile security definer set search_path = public as $$
declare p public.players; n int;
begin
  p := public.rf_player(p_token);
  update public.notifications set read_at = now()
   where player_id = p.id and id <= p_up_to_id and read_at is null;
  get diagnostics n = row_count;
  return n;
end $$;

-- ---------- Configuración compartida ---------------------------------
create or replace function public.get_public_config()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(key, value), '{}'::jsonb)
    from public.app_config where key in ('shortcut_url', 'vapid_public')
$$;

create or replace function public.set_shortcut_url(p_token text, p_url text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
begin
  perform public.rf_player(p_token);
  if p_url !~ '^https://(www\.)?icloud\.com/shortcuts/[A-Za-z0-9]+' then
    raise exception 'Debe ser un enlace de iCloud que empiece con https://www.icloud.com/shortcuts/';
  end if;
  insert into public.app_config (key, value) values ('shortcut_url', trim(p_url))
  on conflict (key) do update set value = excluded.value, updated_at = now();
  return public.get_public_config();
end $$;

-- ---------- Push para iPhone (web push) -------------------------------
create or replace function public.save_push_subscription(p_token text, p_endpoint text, p_p256dh text, p_auth text)
returns boolean language plpgsql volatile security definer set search_path = public as $$
declare p public.players;
begin
  p := public.rf_player(p_token);
  insert into public.push_subscriptions (endpoint, player_id, p256dh, auth)
  values (p_endpoint, p.id, p_p256dh, p_auth)
  on conflict (endpoint) do update set player_id = excluded.player_id, p256dh = excluded.p256dh, auth = excluded.auth;
  return true;
end $$;

create or replace function public.delete_push_subscription(p_token text, p_endpoint text)
returns boolean language plpgsql volatile security definer set search_path = public as $$
declare p public.players;
begin
  p := public.rf_player(p_token);
  delete from public.push_subscriptions where endpoint = p_endpoint and player_id = p.id;
  return found;
end $$;

-- La función de push avisa qué suscripciones ya no sirven (iPhone las caduca)
create or replace function public.push_gone(p_secret text, p_endpoints text[])
returns int language plpgsql volatile security definer set search_path = public as $$
declare n int;
begin
  if p_secret is distinct from (select value from public.app_config where key = 'push_secret') then
    raise exception 'no autorizado';
  end if;
  delete from public.push_subscriptions where endpoint = any(p_endpoints);
  get diagnostics n = row_count;
  return n;
end $$;

-- Al crear un aviso, si hay suscripciones y la función "push" está configurada, se llama vía pg_net.
create or replace function public.rf_notify_push() returns trigger
language plpgsql security definer set search_path = public as $$
declare url text; secret text; subs jsonb;
begin
  select value into url from public.app_config where key = 'push_fn_url';
  if url is null or to_regproc('net.http_post') is null then return new; end if;
  select jsonb_agg(jsonb_build_object('endpoint', endpoint, 'p256dh', p256dh, 'auth', auth)) into subs
    from public.push_subscriptions where player_id = new.player_id;
  if subs is null then return new; end if;
  select value into secret from public.app_config where key = 'push_secret';
  execute 'select net.http_post(url := $1, body := $2, headers := $3)'
    using url,
          jsonb_build_object('title', new.title, 'body', new.body, 'data', new.data, 'subs', subs),
          jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', secret);
  return new;
exception when others then
  return new;   -- un aviso nunca debe romper la sincronización
end $$;

drop trigger if exists notifications_push on public.notifications;
create trigger notifications_push after insert on public.notifications
  for each row execute function public.rf_notify_push();

-- ---------- Permisos ---------------------------------------------------
do $$
declare f text;
begin
  foreach f in array array[
    'update_me(text,text,text,int,numeric,int,int,text,boolean)',
    'create_challenge(text,text,text,date,date,text,numeric)',
    'join_challenge(text,text,numeric)',
    'set_goal(text,text,numeric)',
    'challenge_preview(text)',
    'ingest(text,jsonb,numeric)',
    'react(text,bigint,text)',
    'challenge_board(text,text,text)',
    'my_notifications(text,bigint,int)',
    'mark_notifications_read(text,bigint)',
    'get_public_config()',
    'set_shortcut_url(text,text)',
    'save_push_subscription(text,text,text,text)',
    'delete_push_subscription(text,text)',
    'push_gone(text,text[])'] loop
    if exists (select 1 from pg_roles where rolname = 'anon') then
      execute format('grant execute on function public.%s to anon', f);
    end if;
  end loop;
  foreach f in array array['rf_member_values(public.challenges,text)', 'rf_refresh_ranks(public.challenges,uuid)',
                           'rf_refresh_ranks_for_player(uuid,uuid)', 'rf_recompute_player(public.players)',
                           'rf_challenge_json(public.challenges)', 'rf_profile_json(public.players)'] loop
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
