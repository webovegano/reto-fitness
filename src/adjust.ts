// Ajuste del plan cada 2 semanas: mira lo que hiciste en las últimas 2 semanas y tus señales de cansancio
// (Garmin: HRV, pulso en reposo, Body Battery, sueño) y acomoda SOLO las próximas 2 semanas.
// El resto del plan base no se toca, así que no se acumulan recortes: cada bloque se ajusta cuando le toca.
import type { Plan, PlanSession, SessionInput } from './api';
import { addDays, parseYmd, ymd } from './dates';
import { RATE, type Kind } from './plan';

export const REVIEW_DAYS = 14;

export const KIND_LABEL: Record<Kind, string> = {
  easy: 'Suave', long: 'Larga', tempo: 'Ritmo', intervals: 'Intervalos', hiit: 'HIIT', strength: 'Fuerza', race: 'Competencia', mobility: 'Movilidad',
};
export const KINDS: Kind[] = ['easy', 'long', 'tempo', 'intervals', 'hiit', 'strength', 'mobility', 'race'];

export const targetFor = (kind: string, minutes: number) => Math.round(minutes * (RATE[kind as Kind] ?? 1.2));

export function reviewDue(plan: Plan | null, today = ymd(new Date())) {
  return !!plan && !!plan.next_review && plan.next_review <= today && today <= plan.ends_on;
}

export function reviewWindow(plan: Plan, today = ymd(new Date())) {
  const to = ymd(addDays(parseYmd(today), REVIEW_DAYS - 1));
  return { from: today, to: to > plan.ends_on ? plan.ends_on : to };
}

export interface ReviewStats {
  planned: number; done: number; ratio: number | null;
  fatigue: string[];          // razones en texto
  fatigueScore: number;
}

export function reviewStats(plan: Plan, today = ymd(new Date())): ReviewStats {
  const from = ymd(addDays(parseYmd(today), -REVIEW_DAYS));
  const planned = plan.sessions.filter((x) => x.day >= from && x.day < today && x.kind !== 'race').reduce((a, b) => a + Number(b.target), 0);
  const done = (plan.recent ?? []).filter((a) => a.day >= from && a.day < today).reduce((a, b) => a + (Number(b.trimp) || 0), 0);
  const w = plan.wellness;
  const fatigue: string[] = [];
  let score = 0;
  if (w?.hrv7 && w.hrv30 && w.hrv7 < w.hrv30 * 0.9) { fatigue.push(`tu HRV está ${Math.round((1 - w.hrv7 / w.hrv30) * 100)}% abajo de lo normal`); score += 1; }
  if (w?.rhr7 && w.rhr30 && w.rhr7 >= w.rhr30 + 4) { fatigue.push(`tu pulso en reposo subió ${Math.round(w.rhr7 - w.rhr30)} lpm`); score += 1; }
  if (w?.bb7 != null && w.bb7 < 45) { fatigue.push(`tu Body Battery anda bajo (~${w.bb7})`); score += 1; }
  if (w?.sleep7 != null && w.sleep7 > 0 && w.sleep7 < 360) { fatigue.push(`duermes poco (~${(w.sleep7 / 60).toFixed(1)} h)`); score += 0.5; }
  return { planned, done, ratio: planned > 0 ? done / planned : null, fatigue, fatigueScore: score };
}

// ¿Vale la pena actualizar? Solo si te alejaste del plan o hay señales de cansancio.
export function reviewDecision(plan: Plan, today = ymd(new Date())): { needed: boolean; message: string; stats: ReviewStats } {
  const st = reviewStats(plan, today);
  const w = plan.wellness;
  const hasSignals = !!(w && (w.hrv7 || w.rhr7 || w.bb7));
  if (st.fatigueScore >= 1) return { needed: true, message: '', stats: st };
  if (st.ratio == null) {
    return { needed: false, stats: st, message: 'Todavía no hay suficientes entrenos registrados en estas 2 semanas para cambiar algo, así que seguimos con tu plan tal cual.' };
  }
  if (st.ratio < 0.9 || st.ratio > 1.25) return { needed: true, message: '', stats: st };
  const pct = Math.round(st.ratio * 100);
  return {
    needed: false, stats: st,
    message: `Vas genial: cumpliste ${pct}% de lo planeado${hasSignals ? ' y tus señales de recuperación (HRV, pulso en reposo, Body Battery) están bien' : ''}. No hay necesidad de actualizar tu plan.`,
  };
}

const round5 = (n: number) => Math.max(10, Math.round(n / 5) * 5);

export function rulesAdjust(plan: Plan, today = ymd(new Date())): { from: string; to: string; sessions: SessionInput[]; summary: string; changed: boolean } {
  const { from, to } = reviewWindow(plan, today);
  const st = reviewStats(plan, today);
  const event = plan.config.eventDate ? String(plan.config.eventDate) : null;
  const taperFrom = event ? ymd(addDays(parseYmd(event), -7)) : null;
  const week2 = ymd(addDays(parseYmd(today), 7));

  let f = 1;
  const why: string[] = [];
  if (st.ratio != null) {
    const pct = Math.round(st.ratio * 100);
    if (st.ratio < 0.5) { f = 0.8; why.push(`cumpliste ${pct}% de lo planeado en las últimas 2 semanas, así que bajé 20% para retomar con calma`); }
    else if (st.ratio < 0.75) { f = 0.9; why.push(`cumpliste ${pct}% de lo planeado, así que bajé 10%`); }
    else if (st.ratio < 0.9) { f = 0.95; why.push(`cumpliste ${pct}% de lo planeado, así que bajé un poquito (5%)`); }
    else if (st.ratio > 1.25) { f = 1.05; why.push(`hiciste ${pct}% de lo planeado: vas fuerte, subí apenas 5% (sin pasarnos)`); }
    else why.push(`cumpliste ${pct}% de lo planeado: vas bien, se mantiene la progresión`);
  } else why.push('aún no hay suficientes datos de las últimas 2 semanas, así que sigue el plan base');

  const tired = st.fatigueScore >= 2;
  if (tired && why[0]?.includes('vas bien')) why[0] = why[0].replace(': vas bien, se mantiene la progresión', ', buen trabajo');
  if (st.fatigueScore >= 1 && !tired) f *= 0.95;
  if (tired) { f *= 0.9; why.push(`${st.fatigue.join(', ')}: cambié lo intenso de esta semana por trabajo suave`); }
  else if (st.fatigue.length) why.push(`ojo: ${st.fatigue.join(', ')}`);

  const base = plan.sessions.filter((x) => x.day >= from && x.day <= to && !x.edited);
  const out: SessionInput[] = base.map((x: PlanSession) => {
    let kind = x.kind as Kind, title = x.title, notes = x.notes ?? '';
    let ff = f;
    if (kind === 'race') ff = 1;
    if (taperFrom && x.day >= taperFrom && ff > 1) ff = 1;          // en la afinación nunca se sube
    if (tired && x.day < week2 && (kind === 'intervals' || kind === 'hiit' || kind === 'tempo')) {
      kind = 'easy'; title = 'Suave (recuperación)'; ff *= 0.85;
      notes = `Zona 1–2, ritmo cómodo. Cambiado por señales de cansancio. ${notes}`.trim();
    }
    const minutes = kind === 'race' ? x.minutes : round5(x.minutes * ff);
    return { day: x.day, sport: x.sport, kind, title, minutes, target: targetFor(kind, minutes), notes };
  });
  const changed = out.some((o, i) => o.minutes !== base[i].minutes || o.kind !== base[i].kind);
  const summary = why.map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join('. ') + '.';
  return { from, to, sessions: out, summary, changed };
}

// ¿Cómo va una sesión del plan? (hecha si ese día hubo ≥ 60% del esfuerzo planeado)
export function sessionStatus(target: number, done: number, day: string, today: string) {
  if (done >= Math.max(10, target * 0.6)) return 'done';
  if (done > 0) return 'partial';
  return day < today ? 'missed' : 'pending';
}
