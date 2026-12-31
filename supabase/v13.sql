-- v13: planes de hasta 52 semanas (eventos lejanos)
create or replace function public.plan_save(p_token text, p_goal text, p_config jsonb, p_sessions jsonb, p_remind boolean default true)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare p public.players; pid bigint; e jsonb; d0 date; d1 date; n int := 0;
begin
  p := public.rf_player(p_token);
  if jsonb_typeof(p_sessions) <> 'array' or jsonb_array_length(p_sessions) = 0 then raise exception 'El plan está vacío'; end if;
  if jsonb_array_length(p_sessions) > 400 then raise exception 'Plan demasiado largo'; end if;
  select min((x->>'day')::date), max((x->>'day')::date) into d0, d1 from jsonb_array_elements(p_sessions) x;
  if d1 - d0 > 371 then raise exception 'Un plan puede durar máximo 52 semanas'; end if;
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
