-- v15: revisión de 2 semanas sin cambios ("vas genial"): se registra y se agenda la siguiente, sin tocar las sesiones
create or replace function public.plan_review_ok(p_token text, p_summary text, p_next_review date)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare p public.players; tp public.training_plans; today date := (now() at time zone 'America/Mexico_City')::date;
begin
  p := public.rf_player(p_token);
  select * into tp from public.training_plans where player_id = p.id and active order by id desc limit 1;
  if tp.id is null then raise exception 'No tienes un plan activo'; end if;
  insert into public.plan_adjustments (plan_id, method, range_from, range_to, summary)
  values (tp.id, 'none', today, least(tp.ends_on, today + 13), left(p_summary, 600));
  update public.training_plans set last_review = today, next_review = coalesce(p_next_review, today + 14) where id = tp.id;
  return public.rf_plan_json(p.id);
end $$;
grant execute on function public.plan_review_ok(text, text, date) to anon, authenticated;
