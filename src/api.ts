// Cliente mínimo para las funciones (RPC) de Supabase. Sin SDK: solo fetch.
export const SUPABASE_URL = (process.env.EXPO_PUBLIC_SUPABASE_URL ?? '').replace(/\/$/, '');
export const SUPABASE_ANON_KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '';
export const RPC_INGEST_URL = `${SUPABASE_URL}/rest/v1/rpc/ingest`;

export const isConfigured = () => /^https?:\/\//.test(SUPABASE_URL) && SUPABASE_ANON_KEY.length > 20;

export type Metric = 'calories' | 'run_km' | 'bike_km' | 'effort';
export type Sex = 'm' | 'f';
export type Device = 'android_garmin' | 'iphone_garmin' | 'iphone_applewatch' | 'other';

export interface Profile {
  id: string;
  token: string;
  name: string;
  sex: Sex;
  birth_year: number;
  weight_kg: number;
  resting_hr: number;
  max_hr: number | null;
  max_hr_used: number;
  device: Device;
  last_sync_at: string | null;
  activity_count: number;
  last_activity_at: string | null;
}

export interface Challenge {
  id: string;
  code: string;
  name: string;
  metric: Metric;
  starts_on: string;
  ends_on: string;
  members: number;
}

export interface BoardRow {
  player_id: string;
  name: string;
  value: number;
  activities: number;
  estimated: boolean;
  last_sync_at: string | null;
  is_me: boolean;
}

export interface Board {
  challenge: Challenge;
  today: string;
  rows: BoardRow[];
  daily: { day: string; player_id: string; value: number }[];
  recent: {
    name: string;
    sport: 'run' | 'bike' | 'other';
    started_at: string;
    duration_min: number;
    distance_km: number;
    calories: number;
    trimp: number;
    value: number;
  }[];
}

export interface Activity {
  id: number;
  sport: 'run' | 'bike' | 'other';
  sport_raw: string | null;
  source: string;
  started_at: string;
  duration_min: number;
  distance_km: number;
  calories: number;
  trimp: number;
  trimp_estimated: boolean;
  hr_avg: number | null;
  hr_count: number;
}

export interface IngestActivity {
  sport: string;
  start: string;
  end: string;
  distance_km?: number;
  calories?: number;
  hr?: number[];
  avg_hr?: number;
  max_hr?: number;
  min_hr?: number;
  source: string;
}

export class ApiError extends Error {}

async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  if (!isConfigured()) throw new ApiError('La app no tiene configurado el servidor (Supabase).');
  let res: Response;
  try {
    res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${fn}`, {
      method: 'POST',
      headers: {
        // Solo el header apikey: sirve con la llave nueva (sb_publishable_…) y con la anon antigua.
        apikey: SUPABASE_ANON_KEY,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(args),
    });
  } catch {
    throw new ApiError('Sin conexión. Revisa tu internet e intenta de nuevo.');
  }
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) {
    const msg: string = data?.message ?? `Error ${res.status}`;
    throw new ApiError(msg);
  }
  return data as T;
}

export const api = {
  register: (p: {
    name: string; sex: Sex; birth_year: number; weight_kg: number;
    resting_hr: number; max_hr: number | null; device: Device;
  }) =>
    rpc<Profile>('register', {
      p_name: p.name, p_sex: p.sex, p_birth_year: p.birth_year, p_weight_kg: p.weight_kg,
      p_resting_hr: p.resting_hr, p_max_hr: p.max_hr, p_device: p.device,
    }),
  me: (token: string) => rpc<Profile>('get_me', { p_token: token }),
  updateMe: (token: string, p: {
    name: string; sex: Sex; birth_year: number; weight_kg: number;
    resting_hr: number; max_hr: number | null; device: Device;
  }) =>
    rpc<Profile>('update_me', {
      p_token: token, p_name: p.name, p_sex: p.sex, p_birth_year: p.birth_year,
      p_weight_kg: p.weight_kg, p_resting_hr: p.resting_hr, p_max_hr: p.max_hr, p_device: p.device,
    }),
  ingest: (token: string, activities: IngestActivity[]) =>
    rpc<{ inserted: number; updated: number; skipped: number }>('ingest', {
      p_token: token, p_activities: activities,
    }),
  myActivities: (token: string, limit = 30) =>
    rpc<Activity[]>('my_activities', { p_token: token, p_limit: limit }),
  deleteActivity: (token: string, id: number) =>
    rpc<boolean>('delete_activity', { p_token: token, p_id: id }),
  myChallenges: (token: string) => rpc<Challenge[]>('my_challenges', { p_token: token }),
  createChallenge: (token: string, name: string, metric: Metric, startsOn: string, endsOn: string) =>
    rpc<Challenge>('create_challenge', {
      p_token: token, p_name: name, p_metric: metric, p_starts_on: startsOn, p_ends_on: endsOn,
    }),
  joinChallenge: (token: string, code: string) =>
    rpc<Challenge>('join_challenge', { p_token: token, p_code: code }),
  leaveChallenge: (token: string, code: string) =>
    rpc<boolean>('leave_challenge', { p_token: token, p_code: code }),
  board: (token: string, code: string) =>
    rpc<Board>('challenge_board', { p_token: token, p_code: code, p_tz: 'America/Mexico_City' }),
};
