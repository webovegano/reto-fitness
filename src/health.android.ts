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
import { api, type IngestActivity } from './api';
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
];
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

const RUN_TYPES: number[] = [ExerciseType.RUNNING, ExerciseType.RUNNING_TREADMILL];
const BIKE_TYPES: number[] = [ExerciseType.BIKING, ExerciseType.BIKING_STATIONARY];

function sportOf(exerciseType: number): 'run' | 'bike' | 'other' {
  if (RUN_TYPES.includes(exerciseType)) return 'run';
  if (BIKE_TYPES.includes(exerciseType)) return 'bike';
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
  if (!PERMISSIONS.every((p) => has(p.recordType)) || wantBg) {
    if (!interactive) {
      if (!has('ExerciseSession')) throw new Error('Sin permiso de Health Connect.');
      return;
    }
    const after = await requestPermission(wantBg ? [...PERMISSIONS, BACKGROUND] : PERMISSIONS);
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

export async function syncHealth(token: string, days = 30, interactive = true): Promise<SyncResult> {
  await ensureReady(interactive);
  const rest = await restingHr();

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
    const r = await api.ingest(token, payload.slice(i, i + 10), i === 0 ? rest : null);
    inserted += r.inserted;
    updated += r.updated;
  }
  if (payload.length === 0) await api.ingest(token, [], rest); // marca la hora de la última sincronización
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

export async function requestHealthPermission() {
  await initialize();
  await requestPermission((await backgroundSupported()) ? [...PERMISSIONS, BACKGROUND] : PERMISSIONS);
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
