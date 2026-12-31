// Plan de entrenamiento con IA: arma el mensaje (prompt), llama a la IA de cada quien con su propia llave
// o deja copiarlo/pegarlo en su app de IA, y convierte la respuesta en sesiones del plan.
// La llave se guarda solo en el teléfono (nunca pasa por nuestro servidor).
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Profile, Sport, Activity } from './api';
import { addDays, parseYmd, ymd } from './dates';
import { GOALS, LEVELS, RATE, weekStart, type Kind, type PlanConfig, type Session } from './plan';
import { SPORTS } from './ui';

export type Provider = 'claude' | 'openai' | 'gemini';
export interface AiSettings { provider: Provider; key: string; model: string }

export const PROVIDERS: Record<Provider, { label: string; icon: string; model: string; keyUrl: string; keyHelp: string; free: boolean }> = {
  gemini: { label: 'Gemini', icon: '✨', model: 'gemini-2.5-flash', keyUrl: 'https://aistudio.google.com/app/apikey', free: true,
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

export function buildPrompt(c: PlanConfig, p: Profile, recent: string, notes: string) {
  const { from, to } = planWindow(c);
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
- Solo usa fechas entre ${from} y ${to}, en los días disponibles (salvo que las notas pidan otra cosa).
- Respeta lesiones o condiciones mencionadas; si algo suena riesgoso, sé conservador.

FORMATO DE RESPUESTA
Responde SOLO con un JSON válido (sin texto antes ni después, sin markdown), con esta forma exacta:
{"sessions":[{"day":"YYYY-MM-DD","sport":"run","kind":"easy","title":"Rodaje suave","minutes":40,"notes":"Zona 2, ritmo conversacional…"}]}
- "sport": uno de: ${sports}
- "kind": uno de: ${KINDS.join(', ')} (easy=suave, long=larga, tempo=ritmo sostenido, intervals=intervalos, hiit, strength=fuerza, race=carrera/prueba, mobility=movilidad)
- "title": máximo 40 caracteres. "notes": máximo 220 caracteres. "minutes": duración total en minutos.`;
}

// Saca el JSON de la respuesta de la IA (aunque venga con texto o ```json)
function extractJson(text: string): unknown {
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

export function parseAiPlan(text: string, c: PlanConfig): Session[] {
  const j = extractJson(text) as { sessions?: unknown[] } | unknown[];
  const list = Array.isArray(j) ? j : Array.isArray((j as { sessions?: unknown[] }).sessions) ? (j as { sessions: unknown[] }).sessions : [];
  const { from, to } = planWindow(c);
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
export const GEMINI_FREE = ['gemini-2.5-flash', 'gemini-2.5-flash-lite', 'gemini-2.0-flash'];

class AiError extends Error { constructor(msg: string, public quota: 'zero' | 'busy' | null = null) { super(msg); } }

function retrySecs(body: string) {
  const m = body.match(/"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/) || body.match(/retry in (\d+(?:\.\d+)?)s/i);
  return m ? Math.ceil(Number(m[1])) : null;
}

async function callOnce(s: AiSettings, prompt: string): Promise<string> {
  let res: Response;
  try {
    if (s.provider === 'claude') {
      res = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-api-key': s.key, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' },
        body: JSON.stringify({ model: s.model, max_tokens: 16000, messages: [{ role: 'user', content: prompt }] }),
      });
    } else if (s.provider === 'openai') {
      res = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: { 'content-type': 'application/json', Authorization: `Bearer ${s.key}` },
        body: JSON.stringify({ model: s.model, messages: [{ role: 'user', content: prompt }], response_format: { type: 'json_object' } }),
      });
    } else {
      res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(s.model)}:generateContent?key=${encodeURIComponent(s.key)}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { responseMimeType: 'application/json' } }),
      });
    }
  } catch {
    throw new AiError('No se pudo conectar con la IA. Revisa tu internet.');
  }
  const body = await res.text();
  if (!res.ok) {
    if (res.status === 401 || res.status === 403) throw new AiError('La IA rechazó tu llave. Revisa que esté bien copiada y activa.');
    if (res.status === 404) throw new AiError(`No existe el modelo «${s.model}». Cámbialo en «Mi IA».`);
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
    if (res.status === 400 && /model/i.test(body)) throw new AiError(`Modelo no válido: «${s.model}». Cámbialo en «Mi IA».`);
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
// Con Gemini, si el modelo escogido no tiene cupo, prueba solo con los modelos gratis.
export async function askAi(s: AiSettings, prompt: string): Promise<{ text: string; model: string }> {
  try {
    return { text: await callOnce(s, prompt), model: s.model };
  } catch (e) {
    if (!(e instanceof AiError) || !e.quota || s.provider !== 'gemini') throw e;
    for (const m of GEMINI_FREE.filter((x) => x !== s.model)) {
      try { return { text: await callOnce({ ...s, model: m }, prompt), model: m }; }
      catch (e2) { if (!(e2 instanceof AiError) || !e2.quota) throw e2; }
    }
    throw e;
  }
}

// Links para abrir cada app de IA con el mensaje ya escrito (cuando se puede)
export const pasteTargets: { id: string; label: string; icon: string; url: (prompt: string) => string | null; home: string }[] = [
  { id: 'chatgpt', label: 'ChatGPT', icon: '🟢', url: (p) => `https://chatgpt.com/?q=${encodeURIComponent(p)}`, home: 'https://chatgpt.com/' },
  { id: 'claude', label: 'Claude', icon: '🟠', url: (p) => `https://claude.ai/new?q=${encodeURIComponent(p)}`, home: 'https://claude.ai/new' },
  { id: 'gemini', label: 'Gemini', icon: '✨', url: () => null, home: 'https://gemini.google.com/app' },
  { id: 'other', label: 'Otra IA', icon: '🤖', url: () => null, home: '' },
];
