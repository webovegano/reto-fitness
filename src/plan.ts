// Generador de planes de entrenamiento por reglas (sin IA).
// Idea: carga semanal en "esfuerzo" (TRIMP), que sube ~8% por semana, con una semana de descarga cada 4
// y, si hay carrera, una semana de afinación al final. Cada semana se reparte en sesiones tipo.
import { addDays, parseYmd, ymd } from './dates';
import type { Sport } from './api';

export type Goal = 'fitness' | 'run5k' | 'run10k' | 'half' | 'marathon' | 'tri_sprint' | 'tri_olympic' | 'tri_half' | 'weight' | 'team' | 'strength' | 'custom';
export type Level = 'beginner' | 'intermediate' | 'advanced';
export type Kind = 'easy' | 'long' | 'tempo' | 'intervals' | 'hiit' | 'strength' | 'race' | 'mobility';

export interface PlanConfig {
  goal: Goal;
  goalText?: string;        // lo que escribió (si eligió «Otro»)
  level: Level;
  weekdays: number[];       // 0 = lunes … 6 = domingo
  weeks: number;
  start: string;            // YYYY-MM-DD (se mueve al lunes de esa semana)
  eventDate?: string | null; // día de la competencia (si hay)
  cardio: Sport[];          // deportes de cardio que le gusta hacer
  baseline: number | null;  // esfuerzo semanal promedio reciente (si hay)
}

export interface Session { day: string; sport: Sport; kind: Kind; title: string; minutes: number; target: number; notes: string }

export const GOALS: { value: Goal; label: string; icon: string; help: string }[] = [
  { value: 'fitness', label: 'Mejorar condición', icon: '💪', help: 'Un poco de todo: cardio, intensidad y fuerza.' },
  { value: 'weight', label: 'Bajar de peso', icon: '🔥', help: 'Mucho cardio suave y constante, más fuerza.' },
  { value: 'run5k', label: 'Correr 5 km', icon: '🏃', help: 'Llegar a correr 5 km (o hacerlos más rápido).' },
  { value: 'run10k', label: 'Correr 10 km', icon: '🏅', help: 'Construir base para 10 km.' },
  { value: 'half', label: 'Medio maratón', icon: '🏆', help: '21 km: fondos largos y ritmo.' },
  { value: 'marathon', label: 'Maratón', icon: '🎖️', help: '42 km: mucha base, fondos muy largos y afinación de 2 semanas.' },
  { value: 'tri_sprint', label: 'Triatlón sprint', icon: '🏊', help: '750 m nado · 20 km bici · 5 km corriendo.' },
  { value: 'tri_olympic', label: 'Triatlón olímpico', icon: '🚴', help: '1.5 km nado · 40 km bici · 10 km corriendo.' },
  { value: 'tri_half', label: 'Medio Ironman (70.3)', icon: '🦾', help: '1.9 km nado · 90 km bici · 21 km corriendo.' },
  { value: 'team', label: 'Rendir en mi deporte', icon: '⚽', help: 'Aguantar más en fútbol, pádel, tenis… sprints y fuerza.' },
  { value: 'strength', label: 'Ganar fuerza', icon: '🏋️', help: 'Fuerza 3 veces por semana y cardio ligero.' },
  { value: 'custom', label: 'Otro (escribirlo)', icon: '✏️', help: 'Escribe tu meta: una carrera, una distancia, una competencia…' },
];
export const LEVELS: { value: Level; label: string; help: string }[] = [
  { value: 'beginner', label: 'Empezando', help: 'Entreno poco o nada' },
  { value: 'intermediate', label: 'Regular', help: '2–3 veces por semana' },
  { value: 'advanced', label: 'Avanzado', help: '4+ veces, con intensidad' },
];

const isRun = (g: Goal) => g === 'run5k' || g === 'run10k' || g === 'half' || g === 'marathon';
const isTri = (g: Goal) => g === 'tri_sprint' || g === 'tri_olympic' || g === 'tri_half';
const isEvent = (g: Goal) => isRun(g) || isTri(g);

// «Otro»: a qué plantilla se parece lo que escribió
export function detectGoal(text: string): Goal {
  const t = (text || '').toLowerCase();
  if (/(iron ?man|70\.3|medio iron|half iron)/.test(t)) return 'tri_half';
  if (/tri(atl|athl)/.test(t)) return /sprint/.test(t) ? 'tri_sprint' : 'tri_olympic';
  if (/(medio marat|half marat|21 ?k)/.test(t)) return 'half';
  if (/(marat[oó]n|marathon|42 ?k)/.test(t)) return 'marathon';
  if (/(10 ?k|10 km)/.test(t)) return 'run10k';
  if (/(5 ?k|5 km|correr|carrera)/.test(t)) return 'run5k';
  if (/(peso|adelgaz|grasa)/.test(t)) return 'weight';
  if (/(fuerza|m[uú]sculo|pesas)/.test(t)) return 'strength';
  if (/(f[uú]tbol|p[aá]del|tenis|basket|b[aá]squet|voley)/.test(t)) return 'team';
  return 'fitness';
}
export const effectiveGoal = (c: PlanConfig): Goal => (c.goal === 'custom' ? detectGoal(c.goalText ?? '') : c.goal);

// Semanas desde el lunes de inicio hasta el evento (incluida la semana del evento)
export function weeksUntil(start: string, event: string) {
  const days = Math.round((parseYmd(event).getTime() - parseYmd(weekStart(start)).getTime()) / 86400000);
  return Math.max(1, Math.floor(days / 7) + 1);
}
const BASE: Record<Level, number> = { beginner: 150, intermediate: 320, advanced: 520 };
// Tope de carga semanal (para planes largos: la progresión se estabiliza)
const MAX_LOAD: Record<Level, number> = { beginner: 450, intermediate: 750, advanced: 1100 };
// Esfuerzo por minuto aproximado de cada tipo de sesión (incluye calentamiento)
export const RATE: Record<Kind, number> = { easy: 1.2, long: 1.35, tempo: 2.0, intervals: 2.3, hiit: 2.2, strength: 1.0, race: 2.4, mobility: 0.5 };
const MIN_MAX: Record<Kind, [number, number]> = {
  easy: [20, 75], long: [35, 150], tempo: [25, 70], intervals: [25, 60], hiit: [20, 45], strength: [25, 60], race: [20, 150], mobility: [15, 30],
};
const LONG_CAP: Record<Level, number> = { beginner: 70, intermediate: 110, advanced: 150 };
const LONG_START: Record<Level, number> = { beginner: 40, intermediate: 60, advanced: 80 };

// Plantilla de la semana: tipos de sesión, qué parte de la carga se lleva cada uno y (si aplica) el deporte
type Slot = { kind: Kind; share: number; sport?: Sport; brick?: boolean };
function template(goal: Goal, n: number): Slot[] {
  const pick = (all: Slot[]) => {
    const t = all.slice(0, n);
    const sum = t.reduce((a, b) => a + b.share, 0);
    return t.map((x) => ({ ...x, share: x.share / sum }));
  };
  switch (goal) {
    case 'run5k':
    case 'run10k':
    case 'half':
    case 'marathon':
      return pick([{ kind: 'long', share: 0.32 }, { kind: 'intervals', share: 0.22 }, { kind: 'easy', share: 0.16 }, { kind: 'tempo', share: 0.2 },
        { kind: 'strength', share: 0.08 }, { kind: 'easy', share: 0.12 }, { kind: 'mobility', share: 0.03 }]);
    case 'tri_sprint':
    case 'tri_olympic':
    case 'tri_half':
      // Los 3 deportes cada semana; con 5+ días entra un «brick» (bici y luego correr)
      return pick([
        { kind: 'long', share: 0.26, sport: 'bike' }, { kind: 'intervals', share: 0.14, sport: 'swim' }, { kind: 'intervals', share: 0.15, sport: 'run' },
        { kind: 'easy', share: 0.13, sport: 'run' }, { kind: 'tempo', share: 0.14, sport: 'bike', brick: true }, { kind: 'easy', share: 0.1, sport: 'swim' },
        { kind: 'strength', share: 0.08 },
      ]);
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

// Ordena las sesiones en los días elegidos: lo pesado separado, la sesión larga el fin de semana si se puede
function placeKinds(kinds: Slot[], days: number[]) {
  const sorted = [...days].sort((a, b) => a - b);
  const out: (Slot & { day: number })[] = [];
  const longIdx = kinds.findIndex((k) => k.kind === 'long');
  const rest = kinds.filter((_, i) => i !== longIdx);
  let pool = [...sorted];
  if (longIdx >= 0) {
    const d = pool.includes(5) ? 5 : pool.includes(6) ? 6 : pool[pool.length - 1];
    out.push({ day: d, ...kinds[longIdx] });
    pool = pool.filter((x) => x !== d);
  }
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

// La competencia: nombre, minutos aproximados según nivel
function raceInfo(c: PlanConfig): { title: string; minutes: number; sport: Sport } {
  const g = effectiveGoal(c);
  const f = c.level === 'beginner' ? 1.25 : c.level === 'advanced' ? 0.85 : 1;
  const base: Partial<Record<Goal, [string, number, Sport]>> = {
    run5k: ['5 km', 30, 'run'], run10k: ['10 km', 60, 'run'], half: ['Medio maratón', 130, 'run'], marathon: ['Maratón', 270, 'run'],
    tri_sprint: ['Triatlón sprint', 85, 'other'], tri_olympic: ['Triatlón olímpico', 165, 'other'], tri_half: ['Medio Ironman', 360, 'other'],
  };
  const b = base[g] ?? ['Evento', 60, 'other'];
  const name = c.goal === 'custom' && c.goalText?.trim() ? c.goalText.trim().slice(0, 40) : b[0];
  return { title: `🏁 ${name}`, minutes: round5(b[1] * f), sport: b[2] };
}

function describe(slot: Slot, sport: Sport, minutes: number, week: number, level: Level, goal: Goal): { title: string; notes: string } {
  const kind = slot.kind;
  const runLike = sport === 'run' || sport === 'walk' || sport === 'hike';
  const reps = Math.min(10, (level === 'beginner' ? 4 : level === 'intermediate' ? 5 : 6) + Math.floor(week / 2));
  if (sport === 'swim') {
    if (kind === 'intervals') return { title: 'Natación: series', notes: `Calienta 200 m. ${reps + 2} × 100 m fuerte con 20 s de descanso. 100 m suave al final. Cuida la técnica.` };
    return { title: 'Natación técnica', notes: 'Nado continuo suave con ejercicios de técnica (respiración bilateral, patada con tabla). Zona 2.' };
  }
  if (slot.brick) {
    const run = Math.max(10, Math.round(minutes * 0.25 / 5) * 5);
    return { title: 'Brick: bici + correr', notes: `${minutes - run} min de bici con bloques en zona 3, e inmediatamente ${run} min corriendo suave. Acostumbra a las piernas a la transición.` };
  }
  switch (kind) {
    case 'easy':
      return { title: runLike ? 'Rodaje suave' : sport === 'bike' ? 'Bici suave' : 'Cardio suave', notes: 'Zona 2: ritmo en el que puedes platicar. Es la base de todo; no lo hagas rápido.' };
    case 'long':
      return { title: runLike ? 'Fondo largo' : sport === 'bike' ? 'Salida larga en bici' : 'Sesión larga', notes: 'Zona 2, constante. Hidrátate (y come algo si pasa de 75 min). Practica lo que comerás el día de la prueba.' };
    case 'tempo': {
      const t = Math.max(10, Math.round((minutes - 20) / 5) * 5);
      return { title: sport === 'bike' ? 'Bici a ritmo sostenido' : 'Ritmo sostenido', notes: `10 min suave, luego ${t} min en zona 3–4 (cómodo-difícil, puedes decir frases cortas) y 10 min suave.` };
    }
    case 'intervals': {
      const work = goal === 'team' ? '1 min muy fuerte' : runLike ? '3 min fuerte' : '2 min fuerte';
      const rec = goal === 'team' ? '1 min suave' : '2 min suave';
      return { title: goal === 'team' ? 'Sprints / cambios de ritmo' : runLike ? 'Intervalos corriendo' : 'Intervalos', notes: `Calienta 10 min. ${reps} × ${work} (zona 4–5) con ${rec}. Enfría 5–10 min.` };
    }
    case 'hiit':
      return { title: 'HIIT', notes: `Circuito de ${Math.max(3, Math.round(minutes / 8))} rondas: 40 s fuerte / 20 s descanso (burpees, sentadilla con salto, escaladores, cuerda). Calienta antes.` };
    case 'strength':
      return { title: 'Fuerza', notes: `${level === 'beginner' ? 2 : 3} rondas: sentadilla, peso muerto o puente, lagartijas, remo, zancadas y plancha. 8–12 repeticiones, sin llegar al fallo.` };
    case 'mobility':
      return { title: 'Movilidad y estiramiento', notes: 'Cadera, espalda y piernas. Suave; ayuda a recuperarte.' };
    case 'race':
      return { title: '🏁 Prueba', notes: '¡Día de competencia! Calienta, sal tranquilo y acelera al final.' };
  }
}

export function weekStart(day: string) {
  const d = parseYmd(day);
  return ymd(addDays(d, -((d.getDay() + 6) % 7)));
}

export function generatePlan(c: PlanConfig): Session[] {
  const days = [...new Set(c.weekdays)].filter((d) => d >= 0 && d <= 6);
  if (!days.length) return [];
  const goal = effectiveGoal(c);
  const monday = weekStart(c.start);
  const today = ymd(new Date());
  const event = c.eventDate && c.eventDate >= today ? c.eventDate : null;
  const weeks = event ? weeksUntil(c.start, event) : c.weeks;
  const cardio = c.cardio.length ? c.cardio : (['run'] as Sport[]);
  const mainSport: Sport = isRun(goal) ? 'run' : cardio[0];
  const tri = isTri(goal);
  const hasRace = !!event || isEvent(goal);
  const longTaper = goal === 'marathon' || goal === 'tri_half';
  const floor = BASE[c.level] * (tri || goal === 'marathon' ? 1.2 : 1);
  let load = c.baseline && c.baseline > 0 ? Math.max(floor * 0.7, Math.min(c.baseline * 1.05, floor * 1.6)) : floor;
  const tpl = template(goal, days.length);
  const capMul = (sp: Sport) => (sp === 'bike' ? (tri ? 2 : 1.5) : sp === 'swim' ? 0.6 : 1) * (goal === 'marathon' ? 2 : goal === 'tri_half' ? 1.3 : 1);
  // Día de la prueba: la fecha del evento o el último día de entreno (de preferencia fin de semana) de la última semana
  let raceDay: string | null = null;
  if (hasRace) {
    raceDay = event;
    if (!raceDay) {
      const lastMonday = ymd(addDays(parseYmd(monday), (weeks - 1) * 7));
      const d = [...days].sort((a, b) => a - b).filter((x) => x >= 5).pop() ?? Math.max(...days);
      raceDay = ymd(addDays(parseYmd(lastMonday), d));
    }
  }
  const out: Session[] = [];
  let rot = 0;
  for (let w = 0; w < weeks; w++) {
    const last = w === weeks - 1, second = w === weeks - 2;
    const taper = hasRace && (last || (longTaper && second && weeks >= 8));
    const deload = (w + 1) % 4 === 0 && !last && !taper;
    const weekLoad = load * (deload ? 0.75 : taper ? (last ? 0.5 : 0.75) : 1);
    for (const p of placeKinds(tpl, days)) {
      const day = ymd(addDays(parseYmd(monday), w * 7 + p.day));
      if (day < today) continue;
      if (raceDay && day >= raceDay) continue; // la semana del evento termina con el evento
      // Los 2 días antes de la prueba: solo activación suave
      const daysToRace = raceDay ? Math.round((parseYmd(raceDay).getTime() - parseYmd(day).getTime()) / 86400000) : 99;
      if (daysToRace <= 2) {
        const sp: Sport = tri ? (daysToRace === 1 ? 'swim' : 'bike') : mainSport;
        out.push({ day, sport: sp, kind: 'easy', title: 'Activación previa', minutes: 20, target: Math.round(20 * RATE.easy),
          notes: 'Muy suave, con 3–4 aceleraciones cortas de 20 s. Descansa, hidrátate y prepara tu equipo.' });
        continue;
      }
      const kind = p.kind;
      const sport: Sport = p.sport ? p.sport
        : kind === 'strength' || kind === 'mobility' ? 'strength'
        : kind === 'hiit' ? 'hiit'
        : isRun(goal) || (kind === 'long' && goal !== 'weight') ? mainSport
        : cardio[rot++ % cardio.length];
      let target = weekLoad * p.share;
      const [mn, mx] = MIN_MAX[kind];
      const longCap = Math.min(mx * capMul(sport), LONG_CAP[c.level] * capMul(sport), (LONG_START[c.level] + w * 7) * capMul(sport));
      const minutes = round5(Math.min(Math.max(target / RATE[kind], mn), kind === 'long' ? Math.min(longCap, sport === 'bike' ? 300 : 180) : mx * (sport === 'bike' ? 1.5 : 1)));
      target = Math.round(minutes * RATE[kind]);
      const { title, notes } = describe(p, sport, minutes, w, c.level, goal);
      out.push({ day, sport, kind, title, minutes, target, notes });
    }
    if (!deload && !taper) load = Math.min(load * (c.level === 'advanced' ? 1.06 : 1.08), MAX_LOAD[c.level] * (tri || goal === 'marathon' ? 1.3 : 1));
  }
  // La competencia
  if (hasRace && raceDay) {
    const r = raceInfo(c);
    if (raceDay >= today) {
      const filtered = out.filter((x) => x.day !== raceDay);
      filtered.push({ day: raceDay, sport: r.sport, kind: 'race', title: r.title, minutes: r.minutes, target: Math.round(r.minutes * RATE.race),
        notes: tri ? '¡Día de competencia! Revisa tu equipo la noche anterior, calienta suave y dosifica: el nado tranquilo, la bici constante y deja algo para correr.'
          : '¡Día de competencia! Calienta 10 min, sal tranquilo los primeros km y acelera al final.' });
      return filtered.sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0));
    }
  }
  return out;
}

export const KIND_ICON: Record<Kind, string> = { easy: '🟢', long: '🛣️', tempo: '🟠', intervals: '⚡', hiit: '🔥', strength: '🏋️', race: '🏁', mobility: '🧘' };
