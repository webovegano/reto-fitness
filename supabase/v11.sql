-- v11: quien creó un reto puede cambiar sus fechas
create or replace function public.challenge_is_owner(p_token text, p_code text)
returns boolean language plpgsql stable security definer set search_path = public as $$
declare p public.players;
begin
  p := public.rf_player(p_token);
  return exists (select 1 from public.challenges where code = upper(trim(p_code)) and created_by = p.id);
end $$;

create or replace function public.update_challenge_dates(p_token text, p_code text, p_starts_on date, p_ends_on date)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare p public.players; c public.challenges;
begin
  p := public.rf_player(p_token);
  select * into c from public.challenges where code = upper(trim(p_code));
  if not found then raise exception 'No existe un reto con ese código'; end if;
  if c.created_by is distinct from p.id then raise exception 'Solo quien creó el reto puede cambiar las fechas'; end if;
  if p_starts_on is null or p_ends_on is null or p_ends_on < p_starts_on then raise exception 'La fecha final debe ser igual o después del inicio'; end if;
  if p_ends_on - p_starts_on > 366 then raise exception 'Un reto puede durar máximo un año'; end if;
  update public.challenges set starts_on = p_starts_on, ends_on = p_ends_on where id = c.id returning * into c;
  perform public.rf_refresh_ranks(c, null);
  return public.rf_challenge_json(c);
end $$;
