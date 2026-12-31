// Supabase Edge Function "garmin-sync": trae los entrenos de Garmin con la API personal de cada quien
// (https://personal.connectapi.garmin.com) y los manda al reto con la RPC "ingest".
// La llama la base de datos (pg_cron cada 15 min y al conectar una llave) con el encabezado x-push-secret.
// Secretos: PUSH_SECRET (el mismo de la función "push"). Desplegar con "Verify JWT" APAGADO.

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

async function syncOne(d: Due) {
  let bearer: { token: string; exp: string | null; fresh: boolean } | null = null;
  try {
    bearer = await bearerFor(d);
    const days = d.first_done ? 3 : 14;
    const from = new Date(Date.now() - days * 86400000), to = new Date(Date.now() + 86400000);
    const list = await garminGet(`/activitylist-service/activities/search/activities?start=0&limit=50&startDate=${ymd(from)}&endDate=${ymd(to)}`, bearer.token);
    const acts = [];
    for (const a of Array.isArray(list) ? list : []) {
      let detail = null;
      // Si el resumen no trae pulso o calorías, se piden los detalles de ese entreno
      if (a?.activityId && (num(a.averageHR, a.averageHr) == null || num(a.calories) == null)) {
        try { detail = await garminGet(`/activity-service/activity/${a.activityId}`, bearer.token); await sleep(300); } catch (e) { if (e instanceof KeyError) throw e; }
      }
      const x = toActivity(a, detail);
      if (x) acts.push(x);
    }
    let well: { daily: Day[]; rhr: number | null } = { daily: [], rhr: null };
    try { well = await wellness(bearer.token, d.first_done ? 3 : 30); } catch (e) { if (e instanceof KeyError) throw e; }
    if (acts.length || well.daily.length) {
      await rpc('ingest', { p_token: d.player_token, p_activities: acts, p_resting_hr: well.rhr, p_daily: well.daily.length ? well.daily : null });
    }
    await rpc('rf_garmin_save', { p_secret: PUSH_SECRET, p_player_id: d.player_id, p_bearer: bearer.fresh ? bearer.token : null, p_bearer_exp: bearer.fresh ? bearer.exp : null, p_error: null, p_count: acts.length });
    return { ok: true, n: acts.length };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await rpc('rf_garmin_save', { p_secret: PUSH_SECRET, p_player_id: d.player_id, p_bearer: bearer?.fresh ? bearer.token : null, p_bearer_exp: bearer?.fresh ? bearer.exp : null, p_error: msg.slice(0, 300), p_count: 0 }).catch(() => {});
    return { ok: false, error: msg };
  }
}

// Diagnóstico: qué servicios de bienestar responde la API personal (solo con el secreto)
async function probe(d: Due) {
  const b = await bearerFor(d);
  const out: { path: string; status: number; body: string }[] = [];
  const hit = async (path: string) => {
    try {
      const r = await fetch(GARMIN + path, { headers: { Accept: 'application/json', Authorization: `Bearer ${b.token}` } });
      const t = await r.text();
      out.push({ path, status: r.status, body: t.slice(0, 700) });
      return r.ok ? (() => { try { return JSON.parse(t); } catch { return null; } })() : null;
    } catch (e) { out.push({ path, status: -1, body: String(e).slice(0, 200) }); return null; }
  };
  const today = ymd(new Date()), y = ymd(new Date(Date.now() - 86400000)), w = ymd(new Date(Date.now() - 7 * 86400000));
  const prof = await hit('/userprofile-service/socialProfile');
  const dn = prof?.displayName ?? prof?.userName ?? '';
  for (const path of [
    `/usersummary-service/usersummary/daily/${dn}?calendarDate=${y}`,
    `/usersummary-service/usersummary/daily?calendarDate=${y}`,
    `/usersummary-service/stats/steps/daily/${w}/${today}`,
    `/wellness-service/wellness/dailySleepData/${dn}?date=${y}&nonSleepBufferMinutes=60`,
    `/sleep-service/sleep/dailySleepData?date=${y}`,
    `/hrv-service/hrv/${y}`,
    `/hrv-service/hrv/daily/${w}/${today}`,
    `/metrics-service/metrics/maxmet/daily/${w}/${today}`,
    `/metrics-service/metrics/maxmet/latest/${today}`,
    `/weight-service/weight/dateRange?startDate=${w}&endDate=${today}`,
    `/weight-service/weight/range/${w}/${today}?includeAll=true`,
    `/userstats-service/wellness/daily/${dn}?fromDate=${w}&untilDate=${today}&metricId=60`,
    `/wellness-service/wellness/dailyHeartRate/${dn}?date=${y}`,
    `/usersummary-service/stats/stress/daily/${w}/${today}`,
    `/wellness-service/wellness/bodyBattery/reports/daily?startDate=${w}&endDate=${today}`,
    `/metrics-service/metrics/trainingreadiness/${y}`,
    `/metrics-service/metrics/trainingstatus/aggregated/${y}`,
  ]) { await hit(path); await sleep(250); }
  return out;
}

// Diagnóstico de rutas GPS
async function probeRoute(d: Due) {
  const b = await bearerFor(d);
  const from = ymd(new Date(Date.now() - 30 * 86400000)), to = ymd(new Date(Date.now() + 86400000));
  const lr = await fetch(GARMIN + `/activitylist-service/activities/search/activities?start=0&limit=3&startDate=${from}&endDate=${to}`, { headers: { Accept: 'application/json', Authorization: `Bearer ${b.token}` } });
  const list = await lr.json();
  const a = (Array.isArray(list) ? list : []).find((x: { startLatitude?: number }) => x.startLatitude != null);
  if (!a) return [{ path: 'none', status: 0, ct: '', len: 0, head: '' }];
  const id = a.activityId;
  const out = [];
  for (const path of [
    `/activity-service/activity/${id}`,
    `/activity-service/activity/${id}/details`,
    `/activity-service/activity/${id}/splits`,
    `/activity-service/activity/${id}/polyline`,
    `/activity-service/activity/${id}/polyline/full-resolution`,
    `/activity-service/activity/${id}/geo`,
    `/download-service/export/gpx/activity/${id}`,
    `/download-service/export/tcx/activity/${id}`,
    `/download-service/files/activity/${id}`,
    `/activity-service/activity/${id}/hrTimeInZones`,
  ]) {
    try {
      const r = await fetch(GARMIN + path, { headers: { Accept: '*/*', Authorization: `Bearer ${b.token}` } });
      const buf = new Uint8Array(await r.arrayBuffer());
      const head = new TextDecoder().decode(buf.slice(0, 160)).replace(/[^\x20-\x7e]/g, '.');
      out.push({ path: path.replace(String(id), 'ID'), status: r.status, ct: r.headers.get('content-type') ?? '', len: buf.length, head });
    } catch (e) { out.push({ path, status: -1, ct: '', len: 0, head: String(e).slice(0, 100) }); }
    await sleep(250);
  }
  return out;
}

Deno.serve(async (req) => {
  if (!PUSH_SECRET || req.headers.get('x-push-secret') !== PUSH_SECRET) {
    return new Response('no autorizado', { status: 401 });
  }
  let body: { player_token?: string; probe?: boolean; probe_route?: boolean } = {};
  try { body = await req.json(); } catch { /* vacío */ }
  const due = await rpc<Due[]>('rf_garmin_due', { p_secret: PUSH_SECRET, p_player_token: body.player_token ?? null });
  if (body.probe_route && body.player_token && due?.[0]) {
    return new Response(JSON.stringify(await probeRoute(due[0])), { headers: { 'Content-Type': 'application/json' } });
  }
  if (body.probe && body.player_token && due?.[0]) {
    return new Response(JSON.stringify(await probe(due[0])), { headers: { 'Content-Type': 'application/json' } });
  }
  const out = [];
  for (const d of due ?? []) {
    out.push(await syncOne(d));
    await sleep(500);
  }
  return new Response(JSON.stringify({ players: out.length, ok: out.filter((o) => o.ok).length }), { headers: { 'Content-Type': 'application/json' } });
});
