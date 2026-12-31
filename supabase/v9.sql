-- v9: fútbol, tenis, pádel, pickleball y frontón como deportes
create or replace function public.rf_sports() returns text[]
language sql immutable as $$
  select array['run','bike','walk','hike','swim','strength','yoga','hiit','row','elliptical',
               'soccer','tennis','padel','pickleball','fronton','other']
$$;

create or replace function public.rf_sport(raw text) returns text
language sql immutable as $$
  select case
    when raw is null or trim(raw) = '' then null
    when lower(raw) ~ '(table.?tennis|ping.?pong|tenis de mesa)' then null
    when lower(raw) ~ '(soccer|f[uú]tbol|futsal)' then 'soccer'
    when lower(raw) ~ '(p[aá]del)' then 'padel'
    when lower(raw) ~ '(pickle)' then 'pickleball'
    when lower(raw) ~ '(front[oó]n|frontenis|racquetball|raquetbol|squash|jai.?alai)' then 'fronton'
    when lower(raw) ~ '(tennis|tenis)' then 'tennis'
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

-- Reclasifica lo que ya estaba como «Otro» (sin tocar lo que alguien cambió a mano)
update public.activities set sport = public.rf_sport(sport_raw), updated_at = now()
 where sport = 'other' and not sport_manual and sport_raw is not null
   and public.rf_sport(sport_raw) in ('soccer','tennis','padel','pickleball','fronton');
