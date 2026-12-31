// Supabase Edge Function "calendar": calendario suscribible (.ics) de cada quien.
// URL: https://<proyecto>.supabase.co/functions/v1/calendar?t=<link secreto>
// Trae el plan de entrenamiento (días completos) y los entrenos hechos (con hora). Desplegar con "Verify JWT" APAGADO.

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
const ANON_KEY = (() => {
  try {
    return (Object.values(JSON.parse(Deno.env.get('SUPABASE_PUBLISHABLE_KEYS') ?? '{}'))[0] as string) || Deno.env.get('SUPABASE_ANON_KEY') || '';
  } catch {
    return Deno.env.get('SUPABASE_ANON_KEY') ?? '';
  }
})();

const ICON: Record<string, string> = {
  run: '🏃', bike: '🚴', walk: '🚶', hike: '🥾', swim: '🏊', strength: '🏋️', yoga: '🧘', hiit: '🔥', row: '🚣',
  elliptical: '🌀', soccer: '⚽', tennis: '🎾', padel: '🥎', pickleball: '🏓', fronton: '🧱', other: '⚡', rest: '😴',
};
const NAME: Record<string, string> = {
  run: 'Correr', bike: 'Bici', walk: 'Caminar', hike: 'Senderismo', swim: 'Natación', strength: 'Fuerza', yoga: 'Yoga',
  hiit: 'HIIT', row: 'Remo', elliptical: 'Elíptica', soccer: 'Fútbol', tennis: 'Tenis', padel: 'Pádel',
  pickleball: 'Pickleball', fronton: 'Frontón', other: 'Entreno',
};

// Texto seguro para .ics (escapa y corta líneas a 75 octetos)
const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
function fold(line: string) {
  const bytes = new TextEncoder().encode(line);
  if (bytes.length <= 75) return line;
  const out: string[] = [];
  let cur = '';
  for (const ch of line) {
    if (new TextEncoder().encode(cur + ch).length > (out.length ? 74 : 75)) { out.push(cur); cur = ch; } else cur += ch;
  }
  out.push(cur);
  return out.join('\r\n ');
}
const dt = (iso: string) => new Date(iso).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
const d8 = (day: string) => day.replace(/-/g, '');
const next = (day: string) => { const d = new Date(day + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10); };

Deno.serve(async (req) => {
  const t = new URL(req.url).searchParams.get('t') ?? '';
  const r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/rf_calendar_feed`, {
    method: 'POST',
    headers: { apikey: ANON_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_cal_token: t }),
  });
  const feed = r.ok ? await r.json() : null;
  if (!feed) return new Response('Calendario no encontrado', { status: 404 });

  const now = dt(new Date().toISOString());
  const L: string[] = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Reto Fitness//ES', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    `X-WR-CALNAME:${esc('Reto Fitness · ' + (feed.name ?? ''))}`, 'X-WR-TIMEZONE:America/Mexico_City',
    'REFRESH-INTERVAL;VALUE=DURATION:PT6H', 'X-PUBLISHED-TTL:PT6H',
  ];
  for (const s of feed.sessions ?? []) {
    L.push('BEGIN:VEVENT', `UID:plan-${s.id}@reto-fitness`, `DTSTAMP:${now}`,
      `DTSTART;VALUE=DATE:${d8(s.day)}`, `DTEND;VALUE=DATE:${d8(next(s.day))}`,
      `SUMMARY:${esc(`${ICON[s.sport] ?? '⚡'} ${s.title}${s.minutes ? ` · ${s.minutes} min` : ''}`)}`,
      `DESCRIPTION:${esc((s.notes ?? '') + '\n\nPlan de Reto Fitness')}`, 'TRANSP:TRANSPARENT', 'END:VEVENT');
  }
  for (const a of feed.activities ?? []) {
    const parts = [`${a.minutes} min`];
    if (Number(a.km) > 0) parts.push(`${Number(a.km).toFixed(1)} km`);
    if (a.trimp) parts.push(`${a.trimp} pts de esfuerzo`);
    L.push('BEGIN:VEVENT', `UID:act-${a.id}@reto-fitness`, `DTSTAMP:${now}`, `DTSTART:${dt(a.start)}`, `DTEND:${dt(a.end)}`,
      `SUMMARY:${esc(`✅ ${ICON[a.sport] ?? '⚡'} ${NAME[a.sport] ?? 'Entreno'}`)}`,
      `DESCRIPTION:${esc(parts.join(' · ') + (a.kcal ? ` · ${a.kcal} kcal` : ''))}`, 'TRANSP:TRANSPARENT', 'END:VEVENT');
  }
  L.push('END:VCALENDAR');
  return new Response(L.map(fold).join('\r\n') + '\r\n', {
    headers: { 'Content-Type': 'text/calendar; charset=utf-8', 'Cache-Control': 'max-age=900', 'Content-Disposition': 'inline; filename="reto-fitness.ics"' },
  });
});
