// Fechas en hora local del teléfono (todos están en México).
const pad = (n: number) => String(n).padStart(2, '0');

export function ymd(d: Date) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function parseYmd(s: string) {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function addDays(d: Date, n: number) {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
}

export function daysBetween(a: string, b: string) {
  return Math.round((parseYmd(b).getTime() - parseYmd(a).getTime()) / 86400000);
}

const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

export function shortDate(s: string) {
  const d = parseYmd(s);
  return `${d.getDate()} ${MONTHS[d.getMonth()]}`;
}

export function range(a: string, b: string) {
  return `${shortDate(a)} – ${shortDate(b)}`;
}

export function ago(iso: string | null) {
  if (!iso) return 'nunca';
  const min = Math.round((Date.now() - Date.parse(iso)) / 60000);
  if (min < 1) return 'ahorita';
  if (min < 60) return `hace ${min} min`;
  const h = Math.round(min / 60);
  if (h < 24) return `hace ${h} h`;
  const d = Math.round(h / 24);
  return `hace ${d} día${d === 1 ? '' : 's'}`;
}

export function dateTime(iso: string) {
  const d = new Date(iso);
  return `${d.getDate()} ${MONTHS[d.getMonth()]} · ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export type Status = { kind: 'upcoming' | 'live' | 'done'; text: string };

export function challengeStatus(starts: string, ends: string, today = ymd(new Date())): Status {
  if (today < starts) {
    const n = daysBetween(today, starts);
    return { kind: 'upcoming', text: n === 1 ? 'Empieza mañana' : `Empieza en ${n} días` };
  }
  if (today > ends) return { kind: 'done', text: 'Terminado' };
  const left = daysBetween(today, ends);
  return { kind: 'live', text: left === 0 ? 'Último día' : left === 1 ? 'Queda 1 día' : `Quedan ${left + 1} días` };
}
