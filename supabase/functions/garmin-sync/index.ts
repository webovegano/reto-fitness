// Supabase Edge Function "garmin-sync": trae los entrenos de Garmin con la API personal de cada quien
// (https://personal.connectapi.garmin.com) y los manda al reto con la RPC "ingest".
// La llama la base de datos (pg_cron cada 15 min y al conectar una llave) con el encabezado x-push-secret.
// Secretos: PUSH_SECRET (el mismo de la función "push"). Desplegar con "Verify JWT" APAGADO.

import { Decoder, Stream } from 'npm:@garmin/fitsdk@21.171.0';
import { unzipSync } from 'npm:fflate@0.8.2';

const PUSH_SECRET = Deno.env.get('PUSH_SECRET') ?? '';
const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
const publishable = (() => {
  try {
    return (Object.values(JSON.parse(Deno.env.get('SUPABASE_PUBLISHABLE_KEYS') ?? '{}'))[0] as string) ?? '';
  } catch {
    return '';
  }
})();
const ANON_KEY = publishable || Deno.env.get('SUPABASE_ANON_KEY') || '';
const GARMIN = Deno.env.get('GARMIN_BASE') ?? 'https://personal.connectapi.garmin.com';
const TOKEN_PATH = '/personalapitoken-service/personal-api/personal-api-key/token';

type Due = { player_id: string; player_token: string; api_key: string; bearer: string | null; bearer_exp: string | null; first_done: boolean };
type Num = number | null | undefined;

async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: { apikey: ANON_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify(args),
  });
  const txt = await r.text();
  if (!r.ok) throw new Error(`${fn}: ${r.status} ${txt.slice(0, 200)}`);
  return (txt ? JSON.parse(txt) : null) as T;
}

class KeyError extends Error {}

// La llave se cambia por un token (JWT en texto plano) que dura hasta 24 h
async function bearerFor(d: Due): Promise<{ token: string; exp: string | null; fresh: boolean }> {
  if (d.bearer && d.bearer_exp && Date.parse(d.bearer_exp) - Date.now() > 60 * 60 * 1000) {
    return { token: d.bearer, exp: d.bearer_exp, fresh: false };
  }
  const r = await fetch(GARMIN + TOKEN_PATH, { method: 'POST', headers: { Accept: '*/*', Authorization: `ApiKey ${d.api_key}` } });
  if (r.status === 400 || r.status === 401 || r.status === 403) throw new KeyError('Tu llave de Garmin ya no sirve o caducó. Crea una nueva y pégala en la app.');
  if (!r.ok) throw new Error(`Garmin no respondió (${r.status}). Se reintenta solo.`);
  const token = (await r.text()).trim();
  let exp: string | null = null;
  try {
    const p = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    if (p.exp) exp = new Date(p.exp * 1000).toISOString();
  } catch { /* sin exp: se pide otro la próxima vez */ }
  return { token, exp: exp ?? new Date(Date.now() + 20 * 3600 * 1000).toISOString(), fresh: true };
}

async function garminGet(path: string, token: string) {
  const r = await fetch(GARMIN + path, { headers: { Accept: 'application/json', Authorization: `Bearer ${token}` } });
  if (r.status === 401 || r.status === 403) throw new KeyError('Garmin rechazó el acceso. Vuelve a pegar tu llave.');
  if (r.status === 429) throw new Error('Garmin pidió esperar un poco. Se reintenta solo.');
  if (!r.ok) throw new Error(`Garmin respondió ${r.status}.`);
  const txt = await r.text();
  return txt ? JSON.parse(txt) : null;
}

const ymd = (d: Date) => d.toISOString().slice(0, 10);
const num = (...v: Num[]) => { for (const x of v) if (typeof x === 'number' && isFinite(x) && x > 0) return x; return null; };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Un entreno de Garmin → el formato de "ingest"
// deno-lint-ignore no-explicit-any
function toActivity(a: any, detail: any) {
  const s = detail?.summaryDTO ?? {};
  const gmt = String(a.startTimeGMT ?? detail?.summaryDTO?.startTimeGMT ?? '');
  if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(gmt)) return null;
  const start = new Date(gmt.replace(' ', 'T') + 'Z');
  const dur = num(a.duration, s.duration, a.elapsedDuration, a.movingDuration);
  if (!dur) return null;
  const end = new Date(start.getTime() + dur * 1000);
  const dist = num(a.distance, s.distance);
  return {
    start: start.toISOString(),
    end: end.toISOString(),
    sport: String(a.activityType?.typeKey ?? detail?.activityTypeDTO?.typeKey ?? 'other'),
    distance_km: dist ? Math.round(dist / 10) / 100 : null,
    calories: num(a.calories, s.calories, a.activeKilocalories),
    avg_hr: num(a.averageHR, a.averageHr, s.averageHR, s.averageHr),
    max_hr: num(a.maxHR, a.maxHr, s.maxHR, s.maxHr),
    source: 'garmin',
  };
}

// Datos del día (pasos, sueño, FC en reposo, estrés, Body Battery, HRV, VO2 máx, peso).
// Cada servicio es opcional: si uno falla, los demás siguen.
// deno-lint-ignore no-explicit-any
type Day = Record<string, any>;
async function wellness(token: string, days: number): Promise<{ daily: Day[]; rhr: number | null }> {
  const map = new Map<string, Day>();
  const day = (k: string) => { if (!map.has(k)) map.set(k, { date: k }); return map.get(k)!; };
  const soft = async (path: string) => { try { return await garminGet(path, token); } catch (e) { if (e instanceof KeyError) throw e; return null; } };
  // Fechas en hora de México (los resúmenes de Garmin van por día local)
  const local = (offset: number) => new Date(Date.now() - 6 * 3600000 - offset * 86400000).toISOString().slice(0, 10);
  const from = local(days - 1), to = local(0);
  let rhr: number | null = null;

  for (let i = days - 1; i >= 0; i--) {
    const k = local(i);
    const u = await soft(`/usersummary-service/usersummary/daily?calendarDate=${k}`);
    await sleep(200);
    if (!u || typeof u !== 'object') continue;
    const x = day(k);
    x.steps = num(u.totalSteps);
    x.active_kcal = num(u.activeKilocalories);
    x.resting_kcal = num(u.bmrKilocalories);
    const floors = num(u.floorsAscendedInMeters);
    if (floors) x.elevation_m = Math.round(floors);
    const sl = num(u.sleepingSeconds, u.measurableAsleepDuration);
    if (sl) x.sleep_min = Math.round(sl / 60);
    x.resting_hr = num(u.restingHeartRate);
    if (x.resting_hr) rhr = x.resting_hr;
    x.stress_avg = num(u.averageStressLevel);
    x.bb_max = num(u.bodyBatteryHighestValue);
    x.bb_min = num(u.bodyBatteryLowestValue);
    const mod = num(u.moderateIntensityMinutes) ?? 0, vig = num(u.vigorousIntensityMinutes) ?? 0;
    if (mod || vig) x.intensity_min = mod + 2 * vig;
  }

  const hrv = await soft(`/hrv-service/hrv/daily/${from}/${to}`);
  for (const h of hrv?.hrvSummaries ?? []) if (h?.calendarDate && num(h.lastNightAvg)) day(h.calendarDate).hrv_ms = num(h.lastNightAvg);

  const vo2 = await soft(`/metrics-service/metrics/maxmet/daily/${from}/${to}`);
  for (const v of Array.isArray(vo2) ? vo2 : []) {
    const g = v?.generic ?? v;
    const val = num(g?.vo2MaxPreciseValue, g?.vo2MaxValue);
    if (g?.calendarDate && val) day(g.calendarDate).vo2max = Math.round(val * 10) / 10;
  }

  const w = await soft(`/weight-service/weight/range/${from}/${to}?includeAll=true`);
  for (const s of w?.dailyWeightSummaries ?? []) {
    const lw = s?.latestWeight ?? s;
    const k = s?.summaryDate ?? lw?.calendarDate;
    const kg = num(lw?.weight);
    if (k && kg) day(k).weight_kg = Math.round((kg > 1000 ? kg / 1000 : kg) * 10) / 10;
    if (k && num(lw?.bodyFat)) day(k).body_fat = num(lw.bodyFat);
  }
  return { daily: [...map.values()], rhr };
}

// ---------- Ruta GPS y pulso segundo a segundo, desde el archivo .fit original del entreno ----------
type Pt = [number, number, number | null, number | null]; // lat, lng, pulso, velocidad m/s
const SEMI = 180 / 2 ** 31;

// Douglas-Peucker en metros aproximados, hasta quedar con ≤ max puntos
function simplify(pts: Pt[], max: number): Pt[] {
  if (pts.length <= max) return pts;
  const k = Math.cos((pts[0][0] * Math.PI) / 180);
  const xy = pts.map((p) => [p[1] * 111320 * k, p[0] * 110540]);
  const run = (tol: number) => {
    const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
    const stack: [number, number][] = [[0, pts.length - 1]];
    while (stack.length) {
      const [a, b] = stack.pop()!;
      const [ax, ay] = xy[a], [bx, by] = xy[b];
      const dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy) || 1;
      let md = 0, mi = -1;
      for (let i = a + 1; i < b; i++) {
        const d = Math.abs(dy * xy[i][0] - dx * xy[i][1] + bx * ay - by * ax) / L;
        if (d > md) { md = d; mi = i; }
      }
      if (mi > 0 && md > tol) { keep[mi] = 1; stack.push([a, mi], [mi, b]); }
    }
    return pts.filter((_, i) => keep[i]);
  };
  let lo = 0.5, hi = 200, best = run(hi);
  for (let it = 0; it < 14; it++) {
    const mid = (lo + hi) / 2, r = run(mid);
    if (r.length > max) lo = mid; else { best = r; hi = mid; }
  }
  return best;
}

// deno-lint-ignore no-explicit-any
async function fitTrack(activityId: number, token: string): Promise<{ route: Pt[]; thumb: number[][]; hr: number[]; start: string } | null> {
  const r = await fetch(`${GARMIN}/download-service/files/activity/${activityId}`, { headers: { Accept: '*/*', Authorization: `Bearer ${token}` } });
  if (r.status === 401 || r.status === 403) throw new KeyError('Garmin rechazó el acceso. Vuelve a pegar tu llave.');
  if (!r.ok) return null;
  const files = unzipSync(new Uint8Array(await r.arrayBuffer()));
  const fit = Object.entries(files).find(([n]) => n.toLowerCase().endsWith('.fit'))?.[1];
  if (!fit) return null;
  const { messages } = new Decoder(Stream.fromByteArray(fit)).read();
  // deno-lint-ignore no-explicit-any
  const recs: any[] = messages.recordMesgs ?? [];
  if (!recs.length) return null;
  const pts: Pt[] = [];
  const hr: number[] = [];
  let lastHr = -1e9;
  for (const m of recs) {
    const t = m.timestamp instanceof Date ? m.timestamp.getTime() : NaN;
    // Pulso cada ~10 s para el cálculo del esfuerzo
    if (typeof m.heartRate === 'number' && m.heartRate > 30 && t - lastHr >= 10000) { hr.push(m.heartRate); lastHr = t; }
    if (typeof m.positionLat === 'number' && typeof m.positionLong === 'number') {
      const lat = m.positionLat * SEMI, lng = m.positionLong * SEMI;
      if (Math.abs(lat) > 0.0001 && Math.abs(lat) <= 90 && Math.abs(lng) <= 180) {
        const sp = typeof m.enhancedSpeed === 'number' ? m.enhancedSpeed : typeof m.speed === 'number' ? m.speed : null;
        pts.push([lat, lng, typeof m.heartRate === 'number' ? m.heartRate : null, sp]);
      }
    }
  }
  const r5 = (x: number) => Math.round(x * 1e5) / 1e5;
  const route = pts.length >= 2 ? simplify(pts, 500).map((p) => [r5(p[0]), r5(p[1]), p[2], p[3] == null ? null : Math.round(p[3] * 100) / 100] as Pt) : [];
  const thumb = route.length >= 2 ? simplify(route, 40).map((p) => [r5(p[0]), r5(p[1])]) : [];
  const first = recs.find((m) => m.timestamp instanceof Date)?.timestamp as Date | undefined;
  return { route, thumb, hr: hr.slice(0, 1500), start: first ? first.toISOString() : '' };
}

async function syncOne(d: Due) {
  let bearer: { token: string; exp: string | null; fresh: boolean } | null = null;
  try {
    bearer = await bearerFor(d);
    const days = d.first_done ? 3 : 14;
    const from = new Date(Date.now() - days * 86400000), to = new Date(Date.now() + 86400000);
    const list = await garminGet(`/activitylist-service/activities/search/activities?start=0&limit=50&startDate=${ymd(from)}&endDate=${ymd(to)}`, bearer.token);
    const acts = [];
    const withId: { id: number; gps: boolean; act: ReturnType<typeof toActivity> & object }[] = [];
    for (const a of Array.isArray(list) ? list : []) {
      let detail = null;
      // Si el resumen no trae pulso o calorías, se piden los detalles de ese entreno
      if (a?.activityId && (num(a.averageHR, a.averageHr) == null || num(a.calories) == null)) {
        try { detail = await garminGet(`/activity-service/activity/${a.activityId}`, bearer.token); await sleep(300); } catch (e) { if (e instanceof KeyError) throw e; }
      }
      const x = toActivity(a, detail);
      if (x) acts.push(x);
      if (x && a?.activityId) withId.push({ id: a.activityId, gps: a.startLatitude != null, act: x });
    }
    // Ruta y pulso del .fit: solo entrenos que aún no tienen ruta guardada (máx. 6 por vuelta)
    const routes: { start: string; route: Pt[]; thumb: number[][] }[] = [];
    try {
      const have = new Set(((await rpc<string[]>('rf_routes_have', { p_secret: PUSH_SECRET, p_player_id: d.player_id, p_since: from.toISOString() })) ?? [])
        .map((t) => Math.round(Date.parse(t) / 60000)));
      let n = 0;
      for (const w of withId) {
        if (n >= 6 || have.has(Math.round(Date.parse(w.act.start) / 60000))) continue;
        n++;
        try {
          const f = await fitTrack(w.id, bearer.token);
          if (f?.hr.length && f.hr.length >= 5) (w.act as Record<string, unknown>).hr = f.hr;
          if (f && f.route.length >= 2) routes.push({ start: w.act.start, route: f.route, thumb: f.thumb });
          else if (w.gps === false && f) routes.push({ start: w.act.start, route: [], thumb: [] }); // sin GPS: no volver a bajar
        } catch (e) { if (e instanceof KeyError) throw e; }
        await sleep(300);
      }
    } catch (e) { if (e instanceof KeyError) throw e; }
    let well: { daily: Day[]; rhr: number | null } = { daily: [], rhr: null };
    try { well = await wellness(bearer.token, d.first_done ? 3 : 30); } catch (e) { if (e instanceof KeyError) throw e; }
    if (acts.length || well.daily.length) {
      await rpc('ingest', { p_token: d.player_token, p_activities: acts, p_resting_hr: well.rhr, p_daily: well.daily.length ? well.daily : null });
    }
    for (const r of routes) {
      if (r.route.length < 2) continue;
      await rpc('rf_route_save', { p_secret: PUSH_SECRET, p_player_id: d.player_id, p_started_at: r.start, p_points: r.route, p_thumb: r.thumb }).catch(() => {});
    }
    await rpc('rf_garmin_save', { p_secret: PUSH_SECRET, p_player_id: d.player_id, p_bearer: bearer.fresh ? bearer.token : null, p_bearer_exp: bearer.fresh ? bearer.exp : null, p_error: null, p_count: acts.length });
    return { ok: true, n: acts.length };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await rpc('rf_garmin_save', { p_secret: PUSH_SECRET, p_player_id: d.player_id, p_bearer: bearer?.fresh ? bearer.token : null, p_bearer_exp: bearer?.fresh ? bearer.exp : null, p_error: msg.slice(0, 300), p_count: 0 }).catch(() => {});
    return { ok: false, error: msg };
  }
}

Deno.serve(async (req) => {
  if (!PUSH_SECRET || req.headers.get('x-push-secret') !== PUSH_SECRET) {
    return new Response('no autorizado', { status: 401 });
  }
  let body: { player_token?: string } = {};
  try { body = await req.json(); } catch { /* vacío */ }
  const due = await rpc<Due[]>('rf_garmin_due', { p_secret: PUSH_SECRET, p_player_token: body.player_token ?? null });
  const out = [];
  for (const d of due ?? []) {
    out.push(await syncOne(d));
    await sleep(500);
  }
  return new Response(JSON.stringify({ players: out.length, ok: out.filter((o) => o.ok).length }), { headers: { 'Content-Type': 'application/json' } });
});
