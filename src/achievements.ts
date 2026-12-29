import type { Achievements } from './api';
import type { TIER_COLORS } from './art';

export interface BadgeDef {
  id: string;
  emoji: string;
  name: string;
  desc: string;
  tier: keyof typeof TIER_COLORS;
  value: (a: Achievements, streak: number) => number;
  target: number;
  unit?: string;
}

// Insignias: se calculan con tus totales de siempre
export const BADGES: BadgeDef[] = [
  { id: 'first', emoji: '🌱', name: 'Primer paso', desc: 'Tu primer entreno', tier: 'bronze', value: (a) => a.workouts, target: 1 },
  { id: 'w10', emoji: '💪', name: 'Constante', desc: '10 entrenos', tier: 'bronze', value: (a) => a.workouts, target: 10 },
  { id: 'w50', emoji: '🔥', name: 'Imparable', desc: '50 entrenos', tier: 'silver', value: (a) => a.workouts, target: 50 },
  { id: 'w100', emoji: '🏛️', name: 'Leyenda', desc: '100 entrenos', tier: 'gold', value: (a) => a.workouts, target: 100 },
  { id: 'run50', emoji: '🏃', name: 'Medio centenar', desc: '50 km corriendo', tier: 'silver', value: (a) => a.run_km, target: 50, unit: 'km' },
  { id: 'run100', emoji: '🚀', name: 'Club de los 100', desc: '100 km corriendo', tier: 'gold', value: (a) => a.run_km, target: 100, unit: 'km' },
  { id: 'bike200', emoji: '🚴', name: 'Rodador', desc: '200 km en bici', tier: 'gold', value: (a) => a.bike_km, target: 200, unit: 'km' },
  { id: 'steps10', emoji: '👟', name: '10 mil', desc: 'Un día de 10,000 pasos', tier: 'bronze', value: (a) => a.max_steps, target: 10000, unit: 'pasos' },
  { id: 'steps20', emoji: '🥾', name: 'Andariego', desc: 'Un día de 20,000 pasos', tier: 'silver', value: (a) => a.max_steps, target: 20000, unit: 'pasos' },
  { id: 'early', emoji: '🌅', name: 'Madrugador', desc: '5 entrenos antes de las 7 am', tier: 'silver', value: (a) => a.early, target: 5 },
  { id: 'night', emoji: '🌙', name: 'Nocturno', desc: '5 entrenos después de las 9 pm', tier: 'silver', value: (a) => a.night, target: 5 },
  { id: 'explorer', emoji: '🧭', name: 'Explorador', desc: '4 deportes distintos', tier: 'silver', value: (a) => a.sports, target: 4 },
  { id: 'streak4', emoji: '📅', name: 'Racha de hierro', desc: '4 semanas seguidas cumpliendo tus metas', tier: 'gold', value: (_a, st) => st, target: 4, unit: 'sem.' },
  { id: 'podium', emoji: '🥉', name: 'En el podio', desc: 'Termina 3 retos en el top 3', tier: 'silver', value: (a) => a.podiums, target: 3 },
  { id: 'win1', emoji: '🏆', name: 'Campeón', desc: 'Gana un reto', tier: 'gold', value: (a) => a.wins, target: 1 },
  { id: 'win5', emoji: '👑', name: 'Dinastía', desc: 'Gana 5 retos', tier: 'neon', value: (a) => a.wins, target: 5 },
  { id: 'social', emoji: '🙌', name: 'Porra', desc: 'Da 20 reacciones', tier: 'bronze', value: (a) => a.reactions_given, target: 20 },
];
