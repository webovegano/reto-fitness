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
    if (acts.length) await rpc('ingest', { p_token: d.player_token, p_activities: acts });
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

Deno.serve(async (req) => {
  if (!PUSH_SECRET || req.headers.get('x-push-secret') !== PUSH_SECRET) {
    return new Response('no autorizado', { status: 401 });
  }
  let body: { player_token?: string; probe?: boolean } = {};
  try { body = await req.json(); } catch { /* vacío */ }
  const due = await rpc<Due[]>('rf_garmin_due', { p_secret: PUSH_SECRET, p_player_token: body.player_token ?? null });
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
