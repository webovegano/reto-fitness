// Generador de planes de entrenamiento por reglas (sin IA).
// Idea: carga semanal en "esfuerzo" (TRIMP), que sube ~8% por semana, con una semana de descarga cada 4
// y, si hay carrera, una semana de afinación al final. Cada semana se reparte en sesiones tipo.
import { addDays, parseYmd, ymd } from './dates';
import type { Sport } from './api';

export type Goal = 'fitness' | 'run5k' | 'run10k' | 'half' | 'weight' | 'team' | 'strength';
export type Level = 'beginner' | 'intermediate' | 'advanced';
export type Kind = 'easy' | 'long' | 'tempo' | 'intervals' | 'hiit' | 'strength' | 'race' | 'mobility';

export interface PlanConfig {
  goal: Goal;
  level: Level;
  weekdays: number[];      // 0 = lunes … 6 = domingo
  weeks: number;
  start: string;           // YYYY-MM-DD (se mueve al lunes de esa semana)
  cardio: Sport[];         // deportes de cardio que le gusta hacer
  baseline: number | null; // esfuerzo semanal promedio reciente (si hay)
}

export interface Session { day: string; sport: Sport; kind: Kind; title: string; minutes: number; target: number; notes: string }

export const GOALS: { value: Goal; label: string; icon: string; help: string }[] = [
  { value: 'fitness', label: 'Mejorar condición', icon: '💪', help: 'Un poco de todo: cardio, intensidad y fuerza.' },
  { value: 'weight', label: 'Bajar de peso', icon: '🔥', help: 'Mucho cardio suave y constante, más fuerza.' },
  { value: 'run5k', label: 'Correr 5 km', icon: '🏃', help: 'Llegar a correr 5 km (o hacerlos más rápido).' },
  { value: 'run10k', label: 'Correr 10 km', icon: '🏅', help: 'Construir base para 10 km.' },
  { value: 'half', label: 'Medio maratón', icon: '🏆', help: '21 km: fondos largos y ritmo.' },
  { value: 'team', label: 'Rendir en mi deporte', icon: '⚽', help: 'Aguantar más en fútbol, pádel, tenis… sprints y fuerza.' },
  { value: 'strength', label: 'Ganar fuerza', icon: '🏋️', help: 'Fuerza 3 veces por semana y cardio ligero.' },
];
export const LEVELS: { value: Level; label: string; help: string }[] = [
  { value: 'beginner', label: 'Empezando', help: 'Entreno poco o nada' },
  { value: 'intermediate', label: 'Regular', help: '2–3 veces por semana' },
  { value: 'advanced', label: 'Avanzado', help: '4+ veces, con intensidad' },
];

const isRun = (g: Goal) => g === 'run5k' || g === 'run10k' || g === 'half';
const BASE: Record<Level, number> = { beginner: 150, intermediate: 320, advanced: 520 };
// Esfuerzo por minuto aproximado de cada tipo de sesión (incluye calentamiento)
export const RATE: Record<Kind, number> = { easy: 1.2, long: 1.35, tempo: 2.0, intervals: 2.3, hiit: 2.2, strength: 1.0, race: 2.4, mobility: 0.5 };
const MIN_MAX: Record<Kind, [number, number]> = {
  easy: [20, 75], long: [35, 150], tempo: [25, 70], intervals: [25, 60], hiit: [20, 45], strength: [25, 60], race: [20, 150], mobility: [15, 30],
};
const LONG_CAP: Record<Level, number> = { beginner: 70, intermediate: 110, advanced: 150 };
const LONG_START: Record<Level, number> = { beginner: 40, intermediate: 60, advanced: 80 };

// Plantilla de la semana: tipos de sesión y qué parte de la carga se lleva cada uno
function template(goal: Goal, n: number): { kind: Kind; share: number }[] {
  const pick = (all: { kind: Kind; share: number }[]) => {
    const t = all.slice(0, n);
    const sum = t.reduce((a, b) => a + b.share, 0);
    return t.map((x) => ({ ...x, share: x.share / sum }));
  };
  switch (goal) {
    case 'run5k':
    case 'run10k':
    case 'half':
      return pick([{ kind: 'long', share: 0.32 }, { kind: 'intervals', share: 0.22 }, { kind: 'easy', share: 0.16 }, { kind: 'tempo', share: 0.2 },
        { kind: 'strength', share: 0.08 }, { kind: 'easy', share: 0.12 }, { kind: 'mobility', share: 0.03 }]);
    case 'weight':
      return pick([{ kind: 'long', share: 0.28 }, { kind: 'strength', share: 0.14 }, { kind: 'easy', share: 0.2 }, { kind: 'hiit', share: 0.16 },
        { kind: 'strength', share: 0.12 }, { kind: 'easy', share: 0.18 }, { kind: 'mobility', share: 0.03 }]);
    case 'team':
      return pick([{ kind: 'intervals', share: 0.26 }, { kind: 'strength', share: 0.16 }, { kind: 'easy', share: 0.2 }, { kind: 'hiit', share: 0.22 },
        { kind: 'strength', share: 0.12 }, { kind: 'easy', share: 0.14 }, { kind: 'mobility', share: 0.03 }]);
    case 'strength':
      return pick([{ kind: 'strength', share: 0.3 }, { kind: 'easy', share: 0.18 }, { kind: 'strength', share: 0.3 }, { kind: 'strength', share: 0.26 },
        { kind: 'easy', share: 0.16 }, { kind: 'hiit', share: 0.14 }, { kind: 'mobility', share: 0.03 }]);
    default:
      return pick([{ kind: 'long', share: 0.26 }, { kind: 'strength', share: 0.16 }, { kind: 'intervals', share: 0.2 }, { kind: 'easy', share: 0.18 },
        { kind: 'strength', share: 0.12 }, { kind: 'easy', share: 0.14 }, { kind: 'mobility', share: 0.03 }]);
  }
}

// Ordena las sesiones en los días elegidos: lo pesado separado, fondo el fin de semana si se puede
function placeKinds(kinds: { kind: Kind; share: number }[], days: number[]) {
  const sorted = [...days].sort((a, b) => a - b);
  const out: { day: number; kind: Kind; share: number }[] = [];
  const longIdx = kinds.findIndex((k) => k.kind === 'long');
  const rest = kinds.filter((_, i) => i !== longIdx);
  let pool = [...sorted];
  if (longIdx >= 0) {
    const d = pool.includes(5) ? 5 : pool.includes(6) ? 6 : pool[pool.length - 1];
    out.push({ day: d, ...kinds[longIdx] });
    pool = pool.filter((x) => x !== d);
  }
  // Intensas lo más lejos posible entre sí; suaves/fuerza en medio
  const hard = rest.filter((k) => k.kind === 'intervals' || k.kind === 'tempo' || k.kind === 'hiit');
  const soft = rest.filter((k) => !hard.includes(k));
  const order = [...hard, ...soft];
  const spread: number[] = [];
  const p = [...pool];
  while (p.length) { spread.push(p.shift()!); if (p.length) spread.push(p.pop()!); }
  order.forEach((k, i) => out.push({ day: spread[i], ...k }));
  return out.sort((a, b) => a.day - b.day);
}

const round5 = (x: number) => Math.max(5, Math.round(x / 5) * 5);

function describe(kind: Kind, sport: Sport, minutes: number, week: number, level: Level, goal: Goal): { title: string; notes: string } {
  const runLike = sport === 'run' || sport === 'walk' || sport === 'hike';
  const reps = Math.min(10, (level === 'beginner' ? 4 : level === 'intermediate' ? 5 : 6) + Math.floor(week / 2));
  switch (kind) {
    case 'easy':
      return { title: runLike ? 'Rodaje suave' : 'Cardio suave', notes: 'Zona 2: ritmo en el que puedes platicar. Es la base de todo; no lo hagas rápido.' };
    case 'long':
      return { title: runLike ? 'Fondo largo' : 'Sesión larga', notes: 'Zona 2, constante. Hidrátate. La última parte puede ir un poco más rápida si te sientes bien.' };
    case 'tempo': {
      const t = Math.max(10, Math.round((minutes - 20) / 5) * 5);
      return { title: 'Ritmo sostenido', notes: `10 min suave, luego ${t} min en zona 3–4 (cómodo-difícil, puedes decir frases cortas) y 10 min suave.` };
    }
    case 'intervals': {
      const work = goal === 'team' ? '1 min muy fuerte' : runLike ? '3 min fuerte' : '2 min fuerte';
      const rec = goal === 'team' ? '1 min suave' : '2 min suave';
      return { title: goal === 'team' ? 'Sprints / cambios de ritmo' : 'Intervalos', notes: `Calienta 10 min. ${reps} × ${work} (zona 4–5) con ${rec}. Enfría 5–10 min.` };
    }
    case 'hiit':
      return { title: 'HIIT', notes: `Circuito de ${Math.max(3, Math.round(minutes / 8))} rondas: 40 s fuerte / 20 s descanso (burpees, sentadilla con salto, escaladores, cuerda). Calienta antes.` };
    case 'strength':
      return { title: 'Fuerza', notes: `${level === 'beginner' ? 2 : 3} rondas: sentadilla, peso muerto o puente, lagartijas, remo, zancadas y plancha. 8–12 repeticiones, sin llegar al fallo.` };
    case 'mobility':
      return { title: 'Movilidad y estiramiento', notes: 'Cadera, espalda y piernas. Suave; ayuda a recuperarte.' };
    case 'race':
      return { title: goal === 'half' ? '🏁 Medio maratón' : goal === 'run10k' ? '🏁 10 km' : '🏁 5 km', notes: '¡Día de prueba! Calienta 10 min, sal tranquilo los primeros km y acelera al final.' };
  }
}

export function weekStart(day: string) {
  const d = parseYmd(day);
  return ymd(addDays(d, -((d.getDay() + 6) % 7)));
}

export function generatePlan(c: PlanConfig): Session[] {
  const days = [...new Set(c.weekdays)].filter((d) => d >= 0 && d <= 6);
  if (!days.length) return [];
  const monday = weekStart(c.start);
  const today = ymd(new Date());
  const cardio = c.cardio.length ? c.cardio : (['run'] as Sport[]);
  const mainSport: Sport = isRun(c.goal) ? 'run' : cardio[0];
  const floor = BASE[c.level];
  // Arranca en lo que ya haces (si lo sabemos), sin bajar de un mínimo según tu nivel ni pasar de +30%
  let load = c.baseline && c.baseline > 0 ? Math.max(floor * 0.7, Math.min(c.baseline * 1.05, floor * 1.6)) : floor;
  const tpl = template(c.goal, days.length);
  const out: Session[] = [];
  let rot = 0;
  for (let w = 0; w < c.weeks; w++) {
    const last = w === c.weeks - 1;
    const deload = (w + 1) % 4 === 0 && !last;
    const taper = isRun(c.goal) && last;
    const weekLoad = load * (deload ? 0.75 : taper ? 0.55 : 1);
    const placed = placeKinds(tpl, days);
    placed.forEach((p, i) => {
      const day = ymd(addDays(parseYmd(monday), w * 7 + p.day));
      if (day < today) return;
      let kind: Kind = p.kind;
      if (taper && i === placed.length - 1) kind = 'race';
      const sport: Sport = kind === 'strength' || kind === 'mobility' ? 'strength'
        : kind === 'hiit' ? 'hiit'
        : isRun(c.goal) || kind === 'long' && c.goal !== 'weight' ? mainSport
        : cardio[rot++ % cardio.length];
      let target = weekLoad * p.share;
      if (kind === 'race') target = (c.goal === 'half' ? 260 : c.goal === 'run10k' ? 140 : 75) * (c.level === 'beginner' ? 1.2 : 1);
      const [mn, mx] = MIN_MAX[kind];
      const longCap = Math.min(mx, LONG_CAP[c.level], LONG_START[c.level] + w * 7);
      let minutes = round5(Math.min(Math.max(target / RATE[kind], mn), kind === 'long' ? longCap : mx));
      if (kind === 'race') minutes = c.goal === 'half' ? 130 : c.goal === 'run10k' ? 60 : 30;
      target = Math.round(minutes * RATE[kind]);
      const { title, notes } = describe(kind, sport, minutes, w, c.level, c.goal);
      out.push({ day, sport, kind, title, minutes, target, notes });
    });
    if (!deload) load *= c.level === 'advanced' ? 1.06 : 1.08;
  }
  return out;
}

export const KIND_ICON: Record<Kind, string> = { easy: '🟢', long: '🛣️', tempo: '🟠', intervals: '⚡', hiit: '🔥', strength: '🏋️', race: '🏁', mobility: '🧘' };
