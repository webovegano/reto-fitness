// Android: lee entrenos de Health Connect (Garmin Connect los escribe ahí)
// y los manda al servidor. Metro escoge este archivo en Android en lugar de health.ts.
import {
  ExerciseType,
  FeatureStatus,
  HealthConnectFeature,
  SdkAvailabilityStatus,
  getFeatureStatus,
  aggregateRecord,
  getGrantedPermissions,
  getSdkStatus,
  initialize,
  openHealthConnectSettings,
  readRecords,
  requestPermission,
} from 'react-native-health-connect';
import type { BackgroundAccessPermission, Permission } from 'react-native-health-connect';
import { Linking } from 'react-native';
import * as IntentLauncher from 'expo-intent-launcher';
import { api, type IngestActivity, type IngestDaily, type Sport } from './api';
import { storage } from './storage';
import type { ConnectionStatus } from './health';

export const healthSupported = true;

export interface SyncResult {
  found: number;
  inserted: number;
  updated: number;
}

const PERMISSIONS: Permission[] = [
  { accessType: 'read', recordType: 'ExerciseSession' },
  { accessType: 'read', recordType: 'HeartRate' },
  { accessType: 'read', recordType: 'Distance' },
  { accessType: 'read', recordType: 'ActiveCaloriesBurned' },
  { accessType: 'read', recordType: 'TotalCaloriesBurned' },
  { accessType: 'read', recordType: 'RestingHeartRate' },
  { accessType: 'read', recordType: 'Steps' },
  { accessType: 'read', recordType: 'ElevationGained' },
  { accessType: 'read', recordType: 'BasalMetabolicRate' },
];
// Datos personales opcionales (solo los ve cada quien en su dashboard)
const EXTRA_PERMISSIONS: Permission[] = [
  { accessType: 'read', recordType: 'SleepSession' },
  { accessType: 'read', recordType: 'HeartRateVariabilityRmssd' },
  { accessType: 'read', recordType: 'Vo2Max' },
  { accessType: 'read', recordType: 'Weight' },
  { accessType: 'read', recordType: 'BodyFat' },
];
async function wantedPermissions() {
  return (await storage.getHealthExtras()) ? [...PERMISSIONS, ...EXTRA_PERMISSIONS] : PERMISSIONS;
}
const BACKGROUND: BackgroundAccessPermission = { accessType: 'read', recordType: 'BackgroundAccessPermission' };

async function backgroundSupported() {
  try {
    return (await getFeatureStatus(HealthConnectFeature.READ_HEALTH_DATA_IN_BACKGROUND)) === FeatureStatus.AVAILABLE;
  } catch {
    return false;
  }
}

export async function hasBackgroundAccess() {
  try {
    const granted = await getGrantedPermissions();
    return granted.some((g) => g.recordType === 'BackgroundAccessPermission');
  } catch {
    return false;
  }
}

const E = ExerciseType;
const SPORT_BY_TYPE: [Sport, number[]][] = [
  ['run', [E.RUNNING, E.RUNNING_TREADMILL]],
  ['bike', [E.BIKING, E.BIKING_STATIONARY]],
  ['walk', [E.WALKING]],
  ['hike', [E.HIKING]],
  ['swim', [E.SWIMMING_POOL, E.SWIMMING_OPEN_WATER]],
  ['strength', [E.STRENGTH_TRAINING, E.WEIGHTLIFTING, E.CALISTHENICS]],
  ['yoga', [E.YOGA, E.PILATES]],
  ['hiit', [E.HIGH_INTENSITY_INTERVAL_TRAINING, E.BOOT_CAMP, E.EXERCISE_CLASS, E.DANCING]],
  ['row', [E.ROWING, E.ROWING_MACHINE]],
  ['elliptical', [E.ELLIPTICAL, E.STAIR_CLIMBING, E.STAIR_CLIMBING_MACHINE]],
  ['soccer', [E.SOCCER]],
  ['tennis', [E.TENNIS]],
  ['fronton', [E.RACQUETBALL, E.SQUASH]],
];

function sportOf(exerciseType: number): Sport {
  for (const [sport, types] of SPORT_BY_TYPE) if ((types as number[]).includes(exerciseType)) return sport;
  return 'other';
}

// Máximo ~600 muestras por entreno para que el envío sea ligero.
function downsample(values: number[], max = 600): number[] {
  if (values.length <= max) return values;
  const step = values.length / max;
  const out: number[] = [];
  for (let i = 0; i < max; i++) out.push(values[Math.floor(i * step)]);
  return out;
}

// interactive=false: se usa en segundo plano, donde no se pueden pedir permisos
async function ensureReady(interactive = true) {
  const status = await getSdkStatus();
  if (status !== SdkAvailabilityStatus.SDK_AVAILABLE) {
    throw new Error(
      'Health Connect no está disponible. Instálalo o actualízalo desde Play Store y vuelve a intentar.',
    );
  }
  const ok = await initialize();
  if (!ok) throw new Error('No se pudo iniciar Health Connect.');

  const granted = await getGrantedPermissions();
  const has = (t: string) => granted.some((g) => g.recordType === t && g.accessType === 'read');
  const wantBg = (await backgroundSupported()) && !has('BackgroundAccessPermission');
  const wanted = await wantedPermissions();
  if (!wanted.every((p) => has(p.recordType)) || wantBg) {
    if (!interactive) {
      if (!has('ExerciseSession')) throw new Error('Sin permiso de Health Connect.');
      return;
    }
    const after = await requestPermission(wantBg ? [...wanted, BACKGROUND] : wanted);
    if (!after.some((g) => g.recordType === 'ExerciseSession') && !has('ExerciseSession')) {
      throw new Error('Sin permiso para leer entrenamientos. Dale acceso en Health Connect.');
    }
  }
}

// FC en reposo: mediana de los últimos 7 días (la escribe Garmin cada día)
async function restingHr(): Promise<number | null> {
  try {
    const end = new Date();
    const start = new Date(end.getTime() - 7 * 86400000);
    const r = await readRecords('RestingHeartRate', {
      timeRangeFilter: { operator: 'between', startTime: start.toISOString(), endTime: end.toISOString() },
    });
    const v = r.records.map((x) => x.beatsPerMinute).filter((b) => b >= 30 && b <= 120).sort((a, b) => a - b);
    return v.length ? v[Math.floor(v.length / 2)] : null;
  } catch {
    return null;
  }
}

const pad = (n: number) => String(n).padStart(2, '0');
const localDay = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

// Resumen por día (hora local): pasos, calorías activas y en reposo, elevación y, si están activados, sueño,
// HRV, VO2 máx, peso y % de grasa. Cada lectura va en su try: si falta un permiso, lo demás sigue.
async function dailyStats(days: number): Promise<IngestDaily[]> {
  const extras = await storage.getHealthExtras();
  const out: Record<string, IngestDaily> = {};
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  for (let i = 0; i < days; i++) {
    const start = new Date(today.getTime() - i * 86400000);
    const end = i === 0 ? new Date() : new Date(start.getTime() + 86400000);
    const f = { operator: 'between' as const, startTime: start.toISOString(), endTime: end.toISOString() };
    const day: IngestDaily = { date: localDay(start) };
    try {
      day.steps = (await aggregateRecord({ recordType: 'Steps', timeRangeFilter: f })).COUNT_TOTAL || undefined;
    } catch {}
    let active = 0;
    let total = 0;
    try {
      active = (await aggregateRecord({ recordType: 'ActiveCaloriesBurned', timeRangeFilter: f })).ACTIVE_CALORIES_TOTAL?.inKilocalories ?? 0;
    } catch {}
    try {
      total = (await aggregateRecord({ recordType: 'TotalCaloriesBurned', timeRangeFilter: f })).ENERGY_TOTAL?.inKilocalories ?? 0;
    } catch {}
    let resting = total > active ? total - active : 0;
    if (!resting) {
      try {
        resting = (await aggregateRecord({ recordType: 'BasalMetabolicRate', timeRangeFilter: f })).BASAL_CALORIES_TOTAL?.inKilocalories ?? 0;
      } catch {}
    }
    if (active) day.active_kcal = Math.round(active);
    if (resting) day.resting_kcal = Math.round(resting);
    try {
      const el = (await aggregateRecord({ recordType: 'ElevationGained', timeRangeFilter: f })).ELEVATION_GAINED_TOTAL?.inMeters;
      if (el) day.elevation_m = Math.round(el);
    } catch {}
    out[day.date] = day;
  }

  const range = {
    operator: 'between' as const,
    startTime: new Date(today.getTime() - (days - 1) * 86400000).toISOString(),
    endTime: new Date().toISOString(),
  };
  const dayOf = (iso: string) => localDay(new Date(iso));
  const put = (iso: string, k: keyof IngestDaily, v: number) => {
    const d = dayOf(iso);
    if (out[d]) (out[d] as unknown as Record<string, number>)[k] = v;
  };
  try {
    const r = await readRecords('RestingHeartRate', { timeRangeFilter: range });
    r.records.forEach((x) => put(x.time, 'resting_hr', x.beatsPerMinute));
  } catch {}
  // Garmin casi no escribe "FC en reposo" en Health Connect: la estimamos con el pulso del día
  // (el percentil 5 de todas las lecturas ≈ tu pulso más bajo sostenido, normalmente dormido)
  for (const d of Object.values(out)) {
    if (d.resting_hr) continue;
    try {
      const [y, m, dd] = d.date.split('-').map(Number);
      const start = new Date(y, m - 1, dd);
      const end = new Date(Math.min(start.getTime() + 86400000, Date.now()));
      const bpm: number[] = [];
      let pageToken: string | undefined;
      do {
        const res = await readRecords('HeartRate', {
          timeRangeFilter: { operator: 'between', startTime: start.toISOString(), endTime: end.toISOString() },
          pageSize: 1000,
          pageToken,
        });
        res.records.forEach((rec) => rec.samples.forEach((smp) => bpm.push(smp.beatsPerMinute)));
        pageToken = res.pageToken || undefined;
      } while (pageToken && bpm.length < 20000);
      if (bpm.length >= 60) {
        bpm.sort((a, b) => a - b);
        d.resting_hr = Math.round(bpm[Math.floor(bpm.length * 0.05)]);
      }
    } catch {}
  }
  if (extras) {
    try {
      // Sueño: se asigna al día en que despiertas; solo cuenta el tiempo dormido (sin "despierto")
      const sr = { ...range, startTime: new Date(today.getTime() - days * 86400000).toISOString() };
      const r = await readRecords('SleepSession', { timeRangeFilter: sr });
      const mins: Record<string, number> = {};
      for (const sess of r.records) {
        let m = 0;
        if (sess.stages?.length) {
          for (const st of sess.stages) {
            if (st.stage === 1 || st.stage === 3 || st.stage === 7) continue; // despierto, fuera de cama, despierto en cama
            m += (Date.parse(st.endTime) - Date.parse(st.startTime)) / 60000;
          }
        } else m = (Date.parse(sess.endTime) - Date.parse(sess.startTime)) / 60000;
        const d = dayOf(sess.endTime);
        mins[d] = (mins[d] ?? 0) + m;
      }
      Object.entries(mins).forEach(([d, m]) => out[d] && (out[d].sleep_min = Math.round(m)));
    } catch {}
    try {
      const r = await readRecords('HeartRateVariabilityRmssd', { timeRangeFilter: range });
      const acc: Record<string, number[]> = {};
      r.records.forEach((x) => (acc[dayOf(x.time)] ??= []).push(x.heartRateVariabilityMillis));
      Object.entries(acc).forEach(([d, v]) => out[d] && (out[d].hrv_ms = Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 10) / 10));
    } catch {}
    try {
      const r = await readRecords('Vo2Max', { timeRangeFilter: range });
      r.records.forEach((x) => put(x.time, 'vo2max', Math.round(x.vo2MillilitersPerMinuteKilogram * 10) / 10));
    } catch {}
    try {
      const r = await readRecords('Weight', { timeRangeFilter: range });
      r.records.forEach((x) => put(x.time, 'weight_kg', Math.round(x.weight.inKilograms * 10) / 10));
    } catch {}
    try {
      const r = await readRecords('BodyFat', { timeRangeFilter: range });
      r.records.forEach((x) => put(x.time, 'body_fat', Math.round(x.percentage * 10) / 10));
    } catch {}
  }
  return Object.values(out);
}

export async function syncHealth(token: string, days = 30, interactive = true): Promise<SyncResult> {
  await ensureReady(interactive);
  const rest = await restingHr();
  let daily: IngestDaily[] = [];
  try {
    daily = await dailyStats(interactive ? 14 : 3);
  } catch {}

  const end = new Date();
  const start = new Date(end.getTime() - days * 86400000);
  const sessions: Awaited<ReturnType<typeof readRecords<'ExerciseSession'>>>['records'] = [];
  let pageToken: string | undefined;
  do {
    const page = await readRecords('ExerciseSession', {
      timeRangeFilter: { operator: 'between', startTime: start.toISOString(), endTime: end.toISOString() },
      pageToken,
    });
    sessions.push(...page.records);
    pageToken = page.pageToken || undefined;
  } while (pageToken);

  const payload: IngestActivity[] = [];
  for (const s of sessions) {
    const window = { operator: 'between' as const, startTime: s.startTime, endTime: s.endTime };
    // Solo datos de la app que grabó el entreno (ej. Garmin Connect), para no sumar doble
    // si otra app (Samsung Health) también escribe distancia o calorías.
    const origin = s.metadata?.dataOrigin;
    const dataOriginFilter = origin ? [origin] : undefined;

    let hr: number[] = [];
    try {
      const hrRecs = await readRecords('HeartRate', { timeRangeFilter: window, dataOriginFilter });
      const t0 = Date.parse(s.startTime);
      const t1 = Date.parse(s.endTime);
      const samples = hrRecs.records
        .flatMap((r) => r.samples)
        .filter((x) => {
          const t = Date.parse(x.time);
          return t >= t0 && t <= t1;
        })
        .sort((a, b) => Date.parse(a.time) - Date.parse(b.time))
        .map((x) => x.beatsPerMinute);
      hr = downsample(samples);
    } catch {}

    let distance = 0;
    try {
      const d = await aggregateRecord({ recordType: 'Distance', timeRangeFilter: window, dataOriginFilter });
      distance = d.DISTANCE?.inKilometers ?? 0;
    } catch {}

    let calories = 0;
    try {
      const c = await aggregateRecord({ recordType: 'ActiveCaloriesBurned', timeRangeFilter: window, dataOriginFilter });
      calories = c.ACTIVE_CALORIES_TOTAL?.inKilocalories ?? 0;
    } catch {}
    if (!calories) {
      try {
        const c = await aggregateRecord({ recordType: 'TotalCaloriesBurned', timeRangeFilter: window, dataOriginFilter });
        calories = c.ENERGY_TOTAL?.inKilocalories ?? 0;
      } catch {}
    }

    payload.push({
      sport: sportOf(s.exerciseType),
      start: s.startTime,
      end: s.endTime,
      distance_km: Math.round(distance * 1000) / 1000,
      calories: Math.round(calories),
      hr,
      source: 'health_connect',
    });
  }

  let inserted = 0;
  let updated = 0;
  for (let i = 0; i < payload.length; i += 10) {
    const r = await api.ingest(token, payload.slice(i, i + 10), i === 0 ? rest : null, i === 0 ? daily : null);
    inserted += r.inserted;
    updated += r.updated;
  }
  if (payload.length === 0) await api.ingest(token, [], rest, daily); // también marca la hora de sincronización
  return { found: sessions.length, inserted, updated };
}

export function openHealthSettings() {
  openHealthConnectSettings();
}

export const GARMIN_PACKAGE = 'com.garmin.android.apps.connectmobile';

const ORIGIN_NAMES: Record<string, string> = {
  [GARMIN_PACKAGE]: 'Garmin Connect',
  'com.sec.android.app.shealth': 'Samsung Health',
  'com.google.android.apps.fitness': 'Google Fit',
  'com.google.android.apps.healthdata': 'Health Connect',
  'com.strava': 'Strava',
};
const nameOf = (pkg: string) => ORIGIN_NAMES[pkg] ?? pkg;

// Revisa paso a paso: ¿hay Health Connect? ¿tenemos permiso? ¿Garmin Connect está escribiendo datos?
// Health Connect no deja preguntar qué apps tienen permiso de escritura, así que se revisa si
// existen datos recientes (ritmo cardíaco o entrenos) cuyo origen sea Garmin Connect.
export async function checkConnection(days = 14): Promise<ConnectionStatus> {
  const status = await getSdkStatus();
  if (status !== SdkAvailabilityStatus.SDK_AVAILABLE) {
    return { available: false, needsUpdate: status === SdkAvailabilityStatus.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED, permission: false, garmin: null, origins: [], background: false };
  }
  await initialize();
  const granted = await getGrantedPermissions();
  const has = (t: string) => granted.some((g) => g.recordType === t && g.accessType === 'read');
  const permission = has('ExerciseSession') && has('HeartRate');
  if (!permission) return { available: true, needsUpdate: false, permission: false, garmin: null, origins: [], background: false };

  const end = new Date();
  const start = new Date(end.getTime() - days * 86400000);
  const timeRangeFilter = { operator: 'between' as const, startTime: start.toISOString(), endTime: end.toISOString() };
  const latest: Record<string, string> = {};
  const note = (origin: string | undefined, iso: string) => {
    if (!origin) return;
    if (!latest[origin] || iso > latest[origin]) latest[origin] = iso;
  };
  try {
    const ex = await readRecords('ExerciseSession', { timeRangeFilter, ascendingOrder: false, pageSize: 50 });
    ex.records.forEach((r) => note(r.metadata?.dataOrigin, r.endTime));
  } catch {}
  try {
    const hr = await readRecords('HeartRate', { timeRangeFilter, ascendingOrder: false, pageSize: 200 });
    hr.records.forEach((r) => note(r.metadata?.dataOrigin, r.endTime));
  } catch {}

  const origins = Object.entries(latest)
    .map(([pkg, last]) => ({ pkg, name: nameOf(pkg), last }))
    .sort((a, b) => (a.last < b.last ? 1 : -1));
  const g = origins.find((o) => o.pkg === GARMIN_PACKAGE);
  return { available: true, needsUpdate: false, permission: true, garmin: g ? { last: g.last } : null, origins, background: has('BackgroundAccessPermission') };
}

// Diagnóstico: por cada dato, si hay permiso y cuántos registros hay en 7 días (y de qué app)
export interface DataCheck { type: string; label: string; granted: boolean; count: number; origins: string[]; extra: boolean }
const CHECKS: { type: string; label: string; extra: boolean }[] = [
  { type: 'ExerciseSession', label: 'Entrenos', extra: false },
  { type: 'HeartRate', label: 'Ritmo cardíaco', extra: false },
  { type: 'Steps', label: 'Pasos', extra: false },
  { type: 'ActiveCaloriesBurned', label: 'Calorías activas', extra: false },
  { type: 'TotalCaloriesBurned', label: 'Calorías totales', extra: false },
  { type: 'RestingHeartRate', label: 'FC en reposo', extra: false },
  { type: 'SleepSession', label: 'Sueño', extra: true },
  { type: 'HeartRateVariabilityRmssd', label: 'HRV', extra: true },
  { type: 'Vo2Max', label: 'VO₂ máx', extra: true },
  { type: 'Weight', label: 'Peso', extra: true },
  { type: 'BodyFat', label: '% de grasa', extra: true },
];
export async function dataDiagnostics(): Promise<DataCheck[]> {
  await initialize();
  const granted = await getGrantedPermissions();
  const end = new Date();
  const timeRangeFilter = { operator: 'between' as const, startTime: new Date(end.getTime() - 7 * 86400000).toISOString(), endTime: end.toISOString() };
  const out: DataCheck[] = [];
  for (const c of CHECKS) {
    const ok = granted.some((g) => g.recordType === c.type && g.accessType === 'read');
    let count = 0;
    const origins = new Set<string>();
    if (ok) {
      try {
        const r = await readRecords(c.type as 'Steps', { timeRangeFilter, pageSize: 500 });
        count = r.records.length;
        r.records.forEach((x) => x.metadata?.dataOrigin && origins.add(nameOf(x.metadata.dataOrigin)));
      } catch {}
    }
    out.push({ type: c.type, label: c.label, granted: ok, count, origins: [...origins], extra: c.extra });
  }
  return out;
}

export async function requestHealthPermission() {
  await initialize();
  const wanted = await wantedPermissions();
  await requestPermission((await backgroundSupported()) ? [...wanted, BACKGROUND] : wanted);
}

export async function openGarminConnect() {
  try {
    IntentLauncher.openApplication(GARMIN_PACKAGE);
  } catch {
    // No está instalada: abre su página en Play Store
    await Linking.openURL(`market://details?id=${GARMIN_PACKAGE}`).catch(() =>
      Linking.openURL(`https://play.google.com/store/apps/details?id=${GARMIN_PACKAGE}`),
    );
  }
}

export async function openHealthConnectStore() {
  await Linking.openURL('market://details?id=com.google.android.apps.healthdata').catch(() => {});
}
