-- =====================================================================
--  Reto Fitness — v4  (correr después de v3; se puede repetir)
--  · datos para logros / insignias
-- =====================================================================

create or replace function public.my_achievements(p_token text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  p public.players; c public.challenges; r int; wins int := 0; podiums int := 0; finished int := 0;
  today date := (now() at time zone 'America/Mexico_City')::date;
begin
  p := public.rf_player(p_token);
  -- Retos terminados (con al menos 2 personas): victorias y podios
  for c in select ch.* from public.challenges ch
             join public.challenge_members m on m.challenge_id = ch.id and m.player_id = p.id
            where ch.ends_on < today
              and (select count(*) from public.challenge_members x where x.challenge_id = ch.id) >= 2 loop
    select v.rank into r from public.rf_member_values(c) v where v.player_id = p.id and v.value > 0;
    finished := finished + 1;
    if r = 1 then wins := wins + 1; end if;
    if r <= 3 then podiums := podiums + 1; end if;
  end loop;

  return (
    select jsonb_build_object(
      'workouts',   count(*),
      'active_min', coalesce(round(sum(duration_min)), 0),
      'run_km',     coalesce(round(sum(distance_km) filter (where sport = 'run'), 1), 0),
      'bike_km',    coalesce(round(sum(distance_km) filter (where sport = 'bike'), 1), 0),
      'walk_km',    coalesce(round(sum(distance_km) filter (where sport in ('walk','hike')), 1), 0),
      'sports',     count(distinct sport) filter (where sport <> 'other'),
      'early',      count(*) filter (where extract(hour from started_at at time zone 'America/Mexico_City') < 7),
      'night',      count(*) filter (where extract(hour from started_at at time zone 'America/Mexico_City') >= 21),
      'max_steps',  coalesce((select max(steps) from public.daily_stats where player_id = p.id), 0),
      'reactions_given', (select count(*) from public.reactions where player_id = p.id),
      'reactions_got',   (select count(*) from public.reactions rr join public.activities aa on aa.id = rr.activity_id
                           where aa.player_id = p.id and rr.player_id <> p.id),
      'challenges', (select count(*) from public.challenge_members where player_id = p.id),
      'finished',   finished,
      'wins',       wins,
      'podiums',    podiums)
    from public.activities where player_id = p.id);
end $$;

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'grant execute on function public.my_achievements(text) to anon';
  end if;
end $$;

notify pgrst, 'reload schema';
