// Plan de entrenamiento con IA: arma el mensaje (prompt), llama a la IA de cada quien con su propia llave
// o deja copiarlo/pegarlo en su app de IA, y convierte la respuesta en sesiones del plan.
// La llave se guarda solo en el teléfono (nunca pasa por nuestro servidor).
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Profile, Sport, Activity, Plan, SessionInput } from './api';
import { addDays, parseYmd, ymd } from './dates';
import { GOALS, LEVELS, RATE, weekStart, type Kind, type PlanConfig, type Session } from './plan';
import { SPORTS } from './ui';

export type Provider = 'claude' | 'openai' | 'gemini';
export interface AiSettings { provider: Provider; key: string; model: string }

export const PROVIDERS: Record<Provider, { label: string; icon: string; model: string; keyUrl: string; keyHelp: string; free: boolean }> = {
  gemini: { label: 'Gemini', icon: '✨', model: 'gemini-flash-latest', keyUrl: 'https://aistudio.google.com/app/apikey', free: true,
    keyHelp: 'Entra con tu cuenta de Google → «Create API key». Tiene uso gratis.' },
  claude: { label: 'Claude', icon: '🟠', model: 'claude-sonnet-5-5', keyUrl: 'https://console.anthropic.com/settings/keys', free: false,
    keyHelp: 'En la consola de Anthropic → «Create Key». Se cobra por uso (un plan cuesta centavos).' },
  openai: { label: 'ChatGPT', icon: '🟢', model: 'gpt-4.1-mini', keyUrl: 'https://platform.openai.com/api-keys', free: false,
    keyHelp: 'En la plataforma de OpenAI → «Create new secret key». Se cobra por uso (un plan cuesta centavos).' },
};

const KEY = 'reto.ai';
export async function loadAi(): Promise<AiSettings | null> {
  try { const t = await AsyncStorage.getItem(KEY); return t ? (JSON.parse(t) as AiSettings) : null; } catch { return null; }
}
export const saveAi = (s: AiSettings) => AsyncStorage.setItem(KEY, JSON.stringify(s));
export const clearAi = () => AsyncStorage.removeItem(KEY);

const KINDS: Kind[] = ['easy', 'long', 'tempo', 'intervals', 'hiit', 'strength', 'race', 'mobility'];
const DOW_ES = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];

export function planWindow(c: PlanConfig) {
  const from = [weekStart(c.start), ymd(new Date())].sort().pop()!;
  const to = c.eventDate ? c.eventDate : ymd(addDays(parseYmd(weekStart(c.start)), c.weeks * 7 - 1));
  return { from, to };
}

// Modelos que tiene disponibles esa llave (para escoger)
export async function listModels(provider: Provider, key: string): Promise<{ id: string; label: string }[]> {
  let r: Response;
  try {
    if (provider === 'gemini') r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?pageSize=200&key=${encodeURIComponent(key)}`);
    else if (provider === 'openai') r = await fetch('https://api.openai.com/v1/models', { headers: { Authorization: `Bearer ${key}` } });
    else r = await fetch('https://api.anthropic.com/v1/models?limit=100', { headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' } });
  } catch {
    throw new Error('No se pudo conectar para ver los modelos.');
  }
  if (r.status === 401 || r.status === 403 || r.status === 400) throw new Error('La llave no es válida (o no tiene permiso).');
  if (!r.ok) throw new Error(`No se pudieron cargar los modelos (${r.status}).`);
  const j = await r.json();
  if (provider === 'gemini') {
    return (j.models ?? [])
      .filter((m: { supportedGenerationMethods?: string[]; name: string }) => m.supportedGenerationMethods?.includes('generateContent') && /gemini/i.test(m.name) && !/(embedding|tts|image|vision-only|aqa)/i.test(m.name))
      .map((m: { name: string; displayName?: string }) => ({ id: m.name.replace(/^models\//, ''), label: m.displayName ?? m.name.replace(/^models\//, '') }))
      .reverse();
  }
  if (provider === 'openai') {
    return (j.data ?? [])
      .filter((m: { id: string }) => /^(gpt-|o\d|chatgpt)/i.test(m.id) && !/(audio|realtime|transcribe|tts|image|search|embedding|instruct)/i.test(m.id))
      .sort((a: { created: number }, b: { created: number }) => b.created - a.created)
      .map((m: { id: string }) => ({ id: m.id, label: m.id }));
  }
  return (j.data ?? []).map((m: { id: string; display_name?: string }) => ({ id: m.id, label: m.display_name ?? m.id }));
}

// Resumen de lo que ha entrenado en las últimas 4 semanas
export function recentSummary(acts: Activity[]) {
  const since = Date.now() - 28 * 86400000;
  const m = new Map<string, { n: number; min: number }>();
  for (const a of acts) {
    if (Date.parse(a.started_at) < since) continue;
    const x = m.get(a.sport) ?? { n: 0, min: 0 };
    x.n++; x.min += Number(a.duration_min) || 0;
    m.set(a.sport, x);
  }
  if (!m.size) return 'Sin entrenos registrados en las últimas 4 semanas.';
  return [...m.entries()].map(([sp, x]) => `${SPORTS[sp as Sport]?.label ?? sp}: ${x.n} veces, ${Math.round(x.min)} min en total`).join('; ');
}

export interface Block { from: string; to: string; i: number; n: number }
export function buildPrompt(c: PlanConfig, p: Profile, recent: string, notes: string, block?: Block) {
  const { from, to } = planWindow(c);
  const bf = block?.from ?? from, bt = block?.to ?? to;
  const goal = GOALS.find((g) => g.value === c.goal);
  const goalTxt = c.goal === 'custom' ? (c.goalText?.trim() || 'Mejorar condición') : `${goal?.label} (${goal?.help})`;
  const level = LEVELS.find((l) => l.value === c.level);
  const age = new Date().getFullYear() - p.birth_year;
  const days = [...c.weekdays].sort().map((d) => DOW_ES[d]).join(', ');
  const sports = Object.keys(SPORTS).join(', ');
  return `Eres un entrenador personal certificado. Arma un plan de entrenamiento en español para esta persona.

DATOS
- Objetivo: ${goalTxt}${c.eventDate ? `\n- Fecha de la competencia: ${c.eventDate}. La última sesión debe ser la competencia ese mismo día (kind "race"), con afinación (menos carga) las semanas previas.` : ''}
- Nivel: ${level?.label} (${level?.help})
- ${p.sex === 'f' ? 'Mujer' : 'Hombre'}, ${age} años, ${p.weight_kg} kg, FC en reposo ${p.resting_hr} lpm, FC máxima ${p.max_hr_used} lpm
- Días disponibles: ${days} (${c.weekdays.length} por semana). Los demás días son de descanso.
- Cardio que le gusta: ${c.cardio.map((s) => SPORTS[s]?.label ?? s).join(', ')}
- Últimas 4 semanas: ${recent}${c.baseline ? ` (esfuerzo promedio ~${Math.round(c.baseline)} puntos TRIMP por semana)` : ''}
- Duración: del ${from} al ${to} (${c.weeks} semanas)${notes.trim() ? `\n- Notas de la persona: ${notes.trim()}` : ''}

REGLAS DEL PLAN
- Progresión gradual (no más de ~10% de carga por semana) y una semana de descarga cada 3–4 semanas.
- Intensidades por zonas de frecuencia cardíaca; explica cada sesión de forma concreta (calentamiento, bloques, series, ritmos o zonas, enfriamiento).
- Solo usa fechas entre ${bf} y ${bt}, en los días disponibles (salvo que las notas pidan otra cosa).
- Respeta lesiones o condiciones mencionadas; si algo suena riesgoso, sé conservador.${block && block.n > 1 ? `
- IMPORTANTE: este es el bloque ${block.i} de ${block.n} del plan. Genera SOLO las sesiones del ${bf} al ${bt}. Ubica este bloque en la fase que le toca del plan completo (${block.i === 1 ? 'arranque y base' : block.i === block.n ? 'parte final' + (c.eventDate ? ', afinación y competencia' : '') : 'construcción progresiva'}), con la carga que corresponde a esas semanas.` : ''}

FORMATO DE RESPUESTA
Responde SOLO con un JSON válido (sin texto antes ni después, sin markdown), con esta forma exacta:
{"sessions":[{"day":"YYYY-MM-DD","sport":"run","kind":"easy","title":"Rodaje suave","minutes":40,"notes":"Zona 2, ritmo conversacional…"}]}
- "sport": uno de: ${sports}
- "kind": uno de: ${KINDS.join(', ')} (easy=suave, long=larga, tempo=ritmo sostenido, intervals=intervalos, hiit, strength=fuerza, race=carrera/prueba, mobility=movilidad)
- "title": máximo 40 caracteres. "notes": máximo 220 caracteres. "minutes": duración total en minutos.`;
}

// Saca el JSON de la respuesta de la IA (aunque venga con texto o ```json)
export function extractJson(text: string): unknown {
  const t = text.replace(/```(?:json)?/gi, '').trim();
  const a = t.indexOf('{'), b = t.lastIndexOf('}');
  const a2 = t.indexOf('['), b2 = t.lastIndexOf(']');
  const tries = [a >= 0 && b > a ? t.slice(a, b + 1) : null, a2 >= 0 && b2 > a2 ? t.slice(a2, b2 + 1) : null, t].filter(Boolean) as string[];
  for (const x of tries) { try { return JSON.parse(x); } catch { /* sigue */ } }
  throw new Error('No encontré el plan en la respuesta. Copia toda la respuesta de la IA (debe ser un JSON) e inténtalo otra vez.');
}

const SPORT_WORDS: [RegExp, Sport][] = [
  [/(correr|run|trote|carrera)/i, 'run'], [/(bici|bike|cicl|spin)/i, 'bike'], [/(camin|walk)/i, 'walk'], [/(nata|swim|alberca)/i, 'swim'],
  [/(fuerza|strength|pesas|gym)/i, 'strength'], [/(yoga|pilates|movilidad|estira)/i, 'yoga'], [/(hiit|circuito)/i, 'hiit'],
  [/(f[uú]tbol|soccer)/i, 'soccer'], [/(p[aá]del)/i, 'padel'], [/(tenis|tennis)/i, 'tennis'], [/(remo|row)/i, 'row'],
  [/(el[ií]ptic)/i, 'elliptical'], [/(sender|hike)/i, 'hike'], [/pickle/i, 'pickleball'], [/front/i, 'fronton'],
];
const KIND_WORDS: [RegExp, Kind][] = [
  [/(interval|series|sprint)/i, 'intervals'], [/(tempo|umbral|sostenid)/i, 'tempo'], [/(larg|long|fondo)/i, 'long'],
  [/hiit/i, 'hiit'], [/(fuerza|strength)/i, 'strength'], [/(carrera|race|prueba)/i, 'race'], [/(movil|estira|mobility|yoga)/i, 'mobility'],
];

export function parseAiPlan(text: string, c: PlanConfig, range?: { from: string; to: string }): Session[] {
  const j = extractJson(text) as { sessions?: unknown[] } | unknown[];
  const list = Array.isArray(j) ? j : Array.isArray((j as { sessions?: unknown[] }).sessions) ? (j as { sessions: unknown[] }).sessions : [];
  const { from, to } = range ?? planWindow(c);
  const out: Session[] = [];
  for (const raw of list) {
    const r = raw as Record<string, unknown>;
    const day = String(r.day ?? r.date ?? '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day < from || day > to) continue;
    const sRaw = String(r.sport ?? '').toLowerCase();
    const title = String(r.title ?? r.name ?? 'Entreno').slice(0, 60);
    const sport = (sRaw in SPORTS ? sRaw : SPORT_WORDS.find(([re]) => re.test(sRaw + ' ' + title))?.[1] ?? 'other') as Sport;
    const kRaw = String(r.kind ?? r.type ?? '').toLowerCase();
    const kind = (KINDS.includes(kRaw as Kind) ? kRaw : KIND_WORDS.find(([re]) => re.test(kRaw + ' ' + title))?.[1] ?? 'easy') as Kind;
    const minutes = Math.max(5, Math.min(240, Math.round(Number(r.minutes ?? r.duration ?? 30) || 30)));
    out.push({ day, sport, kind, title, minutes, target: Math.round(minutes * RATE[kind]), notes: String(r.notes ?? r.description ?? '').slice(0, 500) });
  }
  if (!out.length) throw new Error('La respuesta no trae sesiones válidas para las fechas del plan. Intenta otra vez.');
  return out.sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0)).slice(0, 400);
}

// Modelos de Gemini con uso gratis, para probar si el escogido no tiene cupo
// Los modelos «Flash» de Gemini son los rápidos y con uso gratis. No se fijan nombres
// (Google los retira seguido): se sacan de la lista de modelos de la llave de cada quien.
export const geminiFree = (id: string) => /flash/i.test(id) && !/(image|tts|live|audio)/i.test(id);
const ver = (id: string) => Number(id.match(/gemini-(\d+(?:\.\d+)?)/i)?.[1] ?? 0);
export function rankGemini(ids: string[]) {
  const score = (id: string) =>
    (geminiFree(id) ? 0 : 1000) + (/latest/i.test(id) ? 0 : 100) + (/(preview|exp)/i.test(id) ? 50 : 0) + (/lite/i.test(id) ? 10 : 0) - ver(id);
  return [...ids].sort((a, b) => score(a) - score(b));
}
const flashCache = new Map<string, string[]>();
async function geminiCandidates(key: string, skip: string): Promise<string[]> {
  let list = flashCache.get(key);
  if (!list) {
    try { list = rankGemini((await listModels('gemini', key)).map((m) => m.id)).filter(geminiFree); }
    catch { list = []; }
    if (!list.includes('gemini-flash-latest')) list.unshift('gemini-flash-latest');
    flashCache.set(key, list);
  }
  return list.filter((m) => m !== skip).slice(0, 4);
}

type Quota = 'zero' | 'busy' | 'slow' | 'missing' | 'net' | null;
class AiError extends Error {
  quota: Quota;
  constructor(msg: string, quota: Quota = null) { super(msg); this.quota = quota; }
}

function retrySecs(body: string) {
  const m = body.match(/"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/) || body.match(/retry in (\d+(?:\.\d+)?)s/i);
  return m ? Math.ceil(Number(m[1])) : null;
}

const TIMEOUT_MS = 150000;
async function callOnce(s: AiSettings, prompt: string, signal?: AbortSignal): Promise<string> {
  let res: Response;
  const ctl = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; ctl.abort(); }, TIMEOUT_MS);
  const onAbort = () => ctl.abort();
  signal?.addEventListener('abort', onAbort);
  try {
    if (s.provider === 'claude') {
      res = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-api-key': s.key, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' },
        body: JSON.stringify({ model: s.model, max_tokens: 16000, messages: [{ role: 'user', content: prompt }] }),
        signal: ctl.signal,
      });
    } else if (s.provider === 'openai') {
      res = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: { 'content-type': 'application/json', Authorization: `Bearer ${s.key}` },
        body: JSON.stringify({ model: s.model, messages: [{ role: 'user', content: prompt }], response_format: { type: 'json_object' } }),
        signal: ctl.signal,
      });
    } else {
      res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(s.model)}:generateContent?key=${encodeURIComponent(s.key)}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { responseMimeType: 'application/json' } }),
        signal: ctl.signal,
      });
    }
  } catch {
    clearTimeout(timer); signal?.removeEventListener('abort', onAbort);
    if (signal?.aborted) throw new AiError('Cancelado.');
    if (timedOut) throw new AiError(`«${s.model}» tardó demasiado en contestar.`, 'slow');
    throw new AiError('No se pudo conectar con la IA. Revisa tu internet.', 'net');
  }
  let body: string;
  try { body = await res.text(); }
  catch {
    if (signal?.aborted) throw new AiError('Cancelado.');
    throw new AiError(timedOut ? `«${s.model}» tardó demasiado en contestar.` : 'Se cortó la conexión con la IA.', timedOut ? 'slow' : 'net');
  } finally { clearTimeout(timer); signal?.removeEventListener('abort', onAbort); }
  if (!res.ok) {
    if (res.status === 401 || res.status === 403) throw new AiError('La IA rechazó tu llave. Revisa que esté bien copiada y activa.');
    if (res.status === 404) throw new AiError(`El modelo «${s.model}» ya no existe (lo retiraron). Escoge otro en «Cambiar».`, 'missing');
    if (res.status === 429) {
      const zero = /limit:\s*0\b/i.test(body) || /free_tier/i.test(body) && /limit:\s*0/i.test(body);
      const secs = retrySecs(body);
      if (s.provider === 'gemini' && zero)
        throw new AiError(`«${s.model}» no tiene uso gratis con tu llave de Gemini. Escoge un modelo «Flash» en «Cambiar» o activa la facturación en Google AI Studio.`, 'zero');
      if (/insufficient_quota|credit balance|billing/i.test(body))
        throw new AiError('Tu cuenta de IA no tiene saldo. Agrega crédito o usa «IA copiar y pegar» (gratis).');
      throw new AiError(`Se alcanzó el límite por minuto de «${s.model}».${secs ? ` Intenta en ${secs} s.` : ' Espera un minuto e intenta otra vez.'}`, 'busy');
    }
    if (res.status === 503 || res.status === 529) throw new AiError(`«${s.model}» está saturado ahorita. Intenta en un momento.`, 'busy');
    if (res.status === 400 && /model/i.test(body) && !/api key/i.test(body)) throw new AiError(`Modelo no válido: «${s.model}». Escoge otro en «Cambiar».`, 'missing');
    throw new AiError(`La IA respondió con un error (${res.status}).`);
  }
  try {
    const j = JSON.parse(body);
    if (s.provider === 'claude') return (j.content ?? []).map((x: { text?: string }) => x.text ?? '').join('');
    if (s.provider === 'openai') return j.choices?.[0]?.message?.content ?? '';
    return (j.candidates?.[0]?.content?.parts ?? []).map((x: { text?: string }) => x.text ?? '').join('');
  } catch {
    throw new AiError('La respuesta de la IA llegó incompleta. Intenta otra vez.');
  }
}

// Llama a la IA con la llave de la persona (directo desde el teléfono).
// Con Gemini, si el modelo escogido no existe, no tiene cupo o se traba, prueba con los Flash de tu cuenta.
export async function askAi(s: AiSettings, prompt: string, signal?: AbortSignal): Promise<{ text: string; model: string }> {
  try {
    return { text: await callOnce(s, prompt, signal), model: s.model };
  } catch (e) {
    if (!(e instanceof AiError) || !e.quota || e.quota === 'net' || s.provider !== 'gemini') throw e;
    for (const m of await geminiCandidates(s.key, s.model)) {
      try { return { text: await callOnce({ ...s, model: m }, prompt, signal), model: m }; }
      catch (e2) { if (!(e2 instanceof AiError) || !e2.quota || e2.quota === 'net') throw e2; }
    }
    throw e;
  }
}

// Planes largos: se piden por bloques de 8 semanas (3 a la vez) para que la IA no se trabe
export const BLOCK_WEEKS = 8;
export function planBlocks(c: PlanConfig): Block[] {
  const { from, to } = planWindow(c);
  const out: { from: string; to: string }[] = [];
  let a = from;
  while (a <= to) {
    let b = ymd(addDays(parseYmd(weekStart(a)), BLOCK_WEEKS * 7 - 1));
    if (b > to) b = to;
    out.push({ from: a, to: b });
    a = ymd(addDays(parseYmd(b), 1));
  }
  // si el último bloque es muy cortito, se une al anterior
  if (out.length > 1) {
    const last = out[out.length - 1];
    if ((parseYmd(last.to).getTime() - parseYmd(last.from).getTime()) / 86400000 < 20) { out[out.length - 2].to = last.to; out.pop(); }
  }
  return out.map((x, i) => ({ ...x, i: i + 1, n: out.length }));
}

// waitActive: espera a que la app vuelva a estar en pantalla (si bloqueaste el cel o te cambiaste de app,
// el sistema corta la conexión; el bloque se vuelve a pedir solo al regresar y los ya hechos se conservan).
export async function generateAiPlan(
  s: AiSettings, c: PlanConfig, p: Profile, recent: string, notes: string,
  onProgress: (done: number, total: number) => void, signal?: AbortSignal,
  waitActive?: () => Promise<void>,
): Promise<{ sessions: Session[]; model: string }> {
  const blocks = planBlocks(c);
  let model = s.model;
  let done = 0;
  onProgress(0, blocks.length);
  const results: Session[][] = new Array(blocks.length);
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const runOne = async (b: Block) => {
    let lastErr: unknown;
    let tries = 0, netTries = 0;
    while (tries < 2 && netTries < 8) {
      if (signal?.aborted) throw new AiError('Cancelado.');
      try {
        const r = await askAi({ ...s, model }, buildPrompt(c, p, recent, notes, b), signal);
        if (r.model !== model) model = r.model;
        results[b.i - 1] = parseAiPlan(r.text, c, { from: b.from, to: b.to });
        done++; onProgress(done, blocks.length);
        return;
      } catch (e) {
        lastErr = e;
        if (signal?.aborted) throw e;
        if (e instanceof AiError && e.quota === 'net') {
          netTries++;
          if (waitActive) await waitActive();
          await sleep(1500);
          continue;
        }
        tries++;
        if (e instanceof AiError && (e.quota === null || e.quota === 'zero' || e.quota === 'missing')) throw e;
      }
    }
    throw lastErr;
  };
  // hasta 3 bloques a la vez
  const queue = [...blocks];
  const workers = Array.from({ length: Math.min(3, blocks.length) }, async () => {
    while (queue.length) await runOne(queue.shift()!);
  });
  await Promise.all(workers);
  const sessions = results.flat().sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0));
  return { sessions, model };
}

// ---- Ajuste de las próximas 2 semanas con IA ----
export function buildAdjustPrompt(plan: Plan, p: Profile, from: string, to: string, stats: { planned: number; done: number; ratio: number | null; fatigue: string[] }, note: string) {
  const c = plan.config as unknown as PlanConfig;
  const goal = GOALS.find((g) => g.value === c.goal);
  const goalTxt = c.goal === 'custom' ? (c.goalText?.trim() || 'Mejorar condición') : `${goal?.label ?? c.goal}`;
  const level = LEVELS.find((l) => l.value === c.level);
  const age = new Date().getFullYear() - p.birth_year;
  const days = [...(c.weekdays ?? [])].sort().map((d) => DOW_ES[d]).join(', ');
  const line = (x: { day: string; sport: string; kind: string; title: string; minutes: number }) => `${x.day} · ${x.sport} · ${x.kind} · ${x.title} · ${x.minutes} min`;
  const base = plan.sessions.filter((x) => x.day >= from && x.day <= to && !x.edited).map(line).join('\n') || '(sin sesiones)';
  const fixed = plan.sessions.filter((x) => x.day >= from && x.day <= to && x.edited).map(line).join('\n');
  const since = ymd(addDays(parseYmd(from), -14));
  const plannedPast = plan.sessions.filter((x) => x.day >= since && x.day < from).map(line).join('\n') || '(nada)';
  const did = (plan.recent ?? []).filter((a) => a.day >= since && a.day < from)
    .map((a) => `${a.day} · ${SPORTS[a.sport as Sport]?.label ?? a.sport} · ${a.minutes} min · ${a.trimp} pts${Number(a.km) > 0 ? ` · ${Number(a.km).toFixed(1)} km` : ''}`).join('\n') || '(no registró entrenos)';
  const w = plan.wellness;
  const sports = Object.keys(SPORTS).join(', ');
  return `Eres un entrenador personal certificado. Esta persona ya tiene un plan de entrenamiento; ajusta SOLO las sesiones del ${from} al ${to} según cómo le fue.

DATOS
- Objetivo: ${goalTxt}${c.eventDate ? ` · Competencia el ${c.eventDate}` : ''}
- Nivel: ${level?.label ?? c.level} · ${p.sex === 'f' ? 'Mujer' : 'Hombre'}, ${age} años, ${p.weight_kg} kg, FC reposo ${p.resting_hr}, FC máx ${p.max_hr_used}
- Días disponibles: ${days || 'cualquiera'}${(c as { notes?: string }).notes ? `\n- Notas del plan: ${(c as { notes?: string }).notes}` : ''}

LO PLANEADO EN LAS ÚLTIMAS 2 SEMANAS
${plannedPast}

LO QUE REALMENTE HIZO (cualquier deporte cuenta)
${did}
Cumplimiento: ${stats.ratio == null ? 'sin datos' : `${Math.round(stats.ratio * 100)}% del esfuerzo planeado (${Math.round(stats.done)} de ${Math.round(stats.planned)} pts TRIMP)`}

SEÑALES DE RECUPERACIÓN (Garmin, promedio 7 días vs 30 días)
- HRV: ${w?.hrv7 ?? '—'} vs ${w?.hrv30 ?? '—'} ms · Pulso reposo: ${w?.rhr7 ?? '—'} vs ${w?.rhr30 ?? '—'} lpm · Body Battery máx: ${w?.bb7 ?? '—'} · Sueño: ${w?.sleep7 ? (w.sleep7 / 60).toFixed(1) + ' h' : '—'}${stats.fatigue.length ? `\n- Alertas: ${stats.fatigue.join('; ')}` : ''}

PLAN BASE PARA ${from} → ${to} (lo que estaba programado; respeta su fase y su intención)
${base}${fixed ? `\n\nSESIONES QUE LA PERSONA FIJÓ (ya están en su plan, NO las incluyas ni las dupliques, pero tómalas en cuenta para la carga)\n${fixed}` : ''}${note.trim() ? `\n\nNOTA DE LA PERSONA PARA ESTE AJUSTE: ${note.trim()}` : ''}

REGLAS
- Ajusta la carga según el cumplimiento y las señales: si cumplió poco o está cansado, baja; si va sobrado, sube con moderación (máx ~10%).
- Mantén la progresión hacia la meta/competencia y la estructura del plan base (tipos de sesión y días), salvo que la nota pida otra cosa.
- Solo fechas entre ${from} y ${to}. Explica cada sesión de forma concreta (zonas, bloques, series).
- Respeta lesiones o condiciones mencionadas; ante la duda, sé conservador.

FORMATO DE RESPUESTA
Responde SOLO con un JSON válido (sin markdown), con esta forma exacta:
{"summary":"1–2 frases para la persona: qué cambiaste y por qué","sessions":[{"day":"YYYY-MM-DD","sport":"run","kind":"easy","title":"Rodaje suave","minutes":40,"notes":"…"}]}
- "sport": uno de: ${sports}
- "kind": uno de: ${KINDS.join(', ')}
- "title": máximo 40 caracteres. "notes": máximo 220 caracteres.`;
}

export function parseAdjust(text: string, plan: Plan, from: string, to: string): { sessions: SessionInput[]; summary: string } {
  const j = extractJson(text) as { summary?: string };
  const sessions = parseAiPlan(text, plan.config as unknown as PlanConfig, { from, to });
  const summary = typeof j === 'object' && j && !Array.isArray(j) && typeof j.summary === 'string' ? j.summary.slice(0, 500) : 'Ajustado con IA según tus últimas 2 semanas.';
  return { sessions, summary };
}

export async function aiAdjust(s: AiSettings, plan: Plan, p: Profile, from: string, to: string,
  stats: { planned: number; done: number; ratio: number | null; fatigue: string[] }, note: string, signal?: AbortSignal) {
  let lastErr: unknown;
  for (let i = 0; i < 3; i++) {
    try {
      const r = await askAi(s, buildAdjustPrompt(plan, p, from, to, stats, note), signal);
      return { ...parseAdjust(r.text, plan, from, to), model: r.model };
    } catch (e) {
      lastErr = e;
      if (signal?.aborted) throw e;
      if (e instanceof AiError && e.quota !== 'net' && e.quota !== 'slow' && e.quota !== 'busy') throw e;
      await new Promise((r) => setTimeout(r, 1500));
    }
  }
  throw lastErr;
}

// Links para abrir cada app de IA con el mensaje ya escrito (cuando se puede)
export const pasteTargets: { id: string; label: string; icon: string; url: (prompt: string) => string | null; home: string }[] = [
  { id: 'chatgpt', label: 'ChatGPT', icon: '🟢', url: (p) => `https://chatgpt.com/?q=${encodeURIComponent(p)}`, home: 'https://chatgpt.com/' },
  { id: 'claude', label: 'Claude', icon: '🟠', url: (p) => `https://claude.ai/new?q=${encodeURIComponent(p)}`, home: 'https://claude.ai/new' },
  { id: 'gemini', label: 'Gemini', icon: '✨', url: () => null, home: 'https://gemini.google.com/app' },
  { id: 'other', label: 'Otra IA', icon: '🤖', url: () => null, home: '' },
];
