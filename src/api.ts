// Cliente mínimo para las funciones (RPC) de Supabase. Sin SDK: solo fetch.
export const SUPABASE_URL = (process.env.EXPO_PUBLIC_SUPABASE_URL ?? '').replace(/\/$/, '');
export const SUPABASE_ANON_KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '';
export const RPC_INGEST_URL = `${SUPABASE_URL}/rest/v1/rpc/ingest`;

export const isConfigured = () => /^https?:\/\//.test(SUPABASE_URL) && SUPABASE_ANON_KEY.length > 20;

export type Metric = 'calories' | 'run_km' | 'bike_km' | 'effort' | 'walk_km' | 'active_min' | 'steps';
export type Sport = 'run' | 'bike' | 'walk' | 'hike' | 'swim' | 'strength' | 'yoga' | 'hiit' | 'row' | 'elliptical'
  | 'soccer' | 'tennis' | 'padel' | 'pickleball' | 'fronton' | 'other';
export type GoalMetric = 'workouts' | 'active_min' | 'run_km' | 'bike_km' | 'walk_km' | 'calories' | 'effort' | 'steps';
export type Sex = 'm' | 'f';
export type Device = 'android' | 'iphone' | 'other' | 'android_garmin' | 'iphone_garmin' | 'iphone_applewatch';
export type Mode = 'total' | 'goal';
export type Emoji = '🔥' | '💪' | '😂' | '👏' | '😮';
export const EMOJIS: Emoji[] = ['🔥', '💪', '😂', '👏', '😮'];

export interface Profile {
  id: string;
  token: string;
  name: string;
  sex: Sex;
  birth_year: number;
  weight_kg: number;
  resting_hr: number;
  resting_hr_auto: boolean;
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
  mode: Mode;
  starts_on: string;
  ends_on: string;
  members: number;
  my_goal?: number | null;
}

export interface BoardRow {
  player_id: string;
  name: string;
  value: number;
  goal: number | null;
  pct: number;
  rank: number;
  activities: number;
  estimated: boolean;
  last_sync_at: string | null;
  is_me: boolean;
}

export interface Board {
  challenge: Challenge;
  today: string;
  my_goal: number | null;
  rows: BoardRow[];
  daily: { day: string; player_id: string; value: number }[];
  recent: {
    id: number;
    name: string;
    is_me: boolean;
    reactions: Partial<Record<Emoji, number>>;
    mine: Emoji[];
    sport: Sport;
    started_at: string;
    duration_min: number;
    distance_km: number;
    calories: number;
    trimp: number;
    value: number;
  }[];
  stats: {
    total: number;
    workouts: number;
    minutes: number;
    best: { name: string; value: number; sport: string; started_at: string } | null;
    most_days: { name: string; days: number } | null;
  };
}

export interface AppNotification {
  id: number;
  kind: 'passed' | 'reaction' | string;
  title: string;
  body: string;
  data: { code?: string; activity_id?: number } | null;
  created_at: string;
  read: boolean;
}

export interface IngestDaily {
  date: string; // YYYY-MM-DD (hora local)
  steps?: number;
  active_kcal?: number;
  resting_kcal?: number;
  elevation_m?: number;
  sleep_min?: number;
  hrv_ms?: number;
  resting_hr?: number;
  vo2max?: number;
  weight_kg?: number;
  body_fat?: number;
}

export type Totals = Record<GoalMetric, number>;

export interface Dashboard {
  today: string;
  week_start: string;
  week: Totals;
  prev_week: Totals;
  goals: Partial<Record<GoalMetric, number>>;
  streak: number;
  day: { steps: number | null; active_kcal: number | null; resting_kcal: number | null; sleep_min: number | null;
         hrv_ms: number | null; resting_hr: number | null; elevation_m: number | null };
  latest: { vo2max: number | null; weight_kg: number | null; body_fat: number | null };
  weeks: (Totals & { week: string })[];
  health: { day: string; steps: number | null; sleep_min: number | null; hrv_ms: number | null; resting_hr: number | null;
            vo2max: number | null; weight_kg: number | null; active_kcal: number | null; resting_kcal: number | null;
            body_fat?: number | null; stress_avg?: number | null; bb_max?: number | null; bb_min?: number | null;
            intensity_min?: number | null; elevation_m?: number | null }[];
  sports: { sport: Sport; n: number; minutes: number }[];
  records: {
    longest_run: { id: number; value: number; at: string } | null;
    best_pace: { id: number; value: number; km: number; at: string } | null;
    longest_ride: { id: number; value: number; at: string } | null;
    top_effort: { id: number; value: number; sport: Sport; at: string } | null;
    most_steps: { value: number; at: string } | null;
  };
  recent: { id: number; sport: Sport; started_at: string; duration_min: number; distance_km: number; thumb?: number[][] | null;
            calories: number; trimp: number; hr_avg: number | null }[];
}

export interface ActivityDetail {
  route?: [number, number, number | null, number | null][] | null;
  id: number;
  name: string;
  is_me: boolean;
  sport: Sport;
  sport_raw: string | null;
  source: string;
  started_at: string;
  ended_at: string;
  duration_min: number;
  distance_km: number;
  calories: number;
  trimp: number;
  trimp_estimated: boolean;
  hr_avg: number | null;
  hr_max: number | null;
  hr: number[];
  max_hr_used: number;
  resting_hr: number;
  reactions: Partial<Record<Emoji, number>>;
}

export interface Achievements {
  workouts: number; active_min: number; run_km: number; bike_km: number; walk_km: number; sports: number;
  early: number; night: number; max_steps: number; reactions_given: number; reactions_got: number;
  challenges: number; finished: number; wins: number; podiums: number;
}

export interface GarminStatus {
  linked: boolean; linked_at?: string; last_ok?: string | null; last_try?: string | null;
  last_error?: string | null; last_count?: number; key_hint?: string;
  key_expires?: string | null; days_left?: number | null;
}

export interface PublicConfig {
  shortcut_url?: string;
  vapid_public?: string;
}

export interface Activity {
  id: number;
  sport: Sport;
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
  thumb?: number[][] | null;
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

export interface PlanSession {
  id: number; day: string; sport: Sport; kind: string; title: string; minutes: number; target: number; notes: string | null; done?: number; edited?: boolean;
}
export interface PlanAdjustment { at: string; method: string; from: string | null; to: string | null; summary: string | null }
export interface PlanWellness { hrv7: number | null; hrv30: number | null; rhr7: number | null; rhr30: number | null; bb7: number | null; sleep7: number | null }
export interface Plan {
  id: number; goal: string; config: Record<string, unknown>; starts_on: string; ends_on: string; remind: boolean; sessions: PlanSession[];
  next_review?: string | null; last_review?: string | null; adjustments?: PlanAdjustment[]; wellness?: PlanWellness | null;
  recent?: { day: string; sport: Sport; minutes: number; trimp: number; km: number }[];
}
export interface SessionInput { day: string; sport: string; kind: string; title: string; minutes: number; target: number; notes?: string | null }
export interface CalendarData {
  activities: { id: number; day: string; started_at: string; sport: Sport; minutes: number; trimp: number; km: number }[];
  sessions: PlanSession[];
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
    resting_hr: number; max_hr: number | null; device: Device; resting_hr_auto: boolean;
  }) =>
    rpc<Profile>('update_me', {
      p_token: token, p_name: p.name, p_sex: p.sex, p_birth_year: p.birth_year,
      p_weight_kg: p.weight_kg, p_resting_hr: p.resting_hr, p_max_hr: p.max_hr, p_device: p.device,
      p_resting_auto: p.resting_hr_auto,
    }),
  ingest: (token: string, activities: IngestActivity[], restingHr?: number | null, daily?: IngestDaily[] | null) =>
    rpc<{ inserted: number; updated: number; skipped: number; resting_hr: number; days: number }>('ingest', {
      p_token: token, p_activities: activities, p_resting_hr: restingHr ?? null, p_daily: daily ?? null,
    }),
  dashboard: (token: string, weeks = 12) => rpc<Dashboard>('my_dashboard', { p_token: token, p_weeks: weeks }),
  setMyGoals: (token: string, goals: Partial<Record<GoalMetric, number | null>>) =>
    rpc<Partial<Record<GoalMetric, number>>>('set_my_goals', { p_token: token, p_goals: goals }),
  activityDetail: (token: string, id: number) => rpc<ActivityDetail>('activity_detail', { p_token: token, p_id: id }),
  setActivitySport: (token: string, id: number, sport: Sport) => rpc<boolean>('set_activity_sport', { p_token: token, p_id: id, p_sport: sport }),
  garminStatus: (token: string) => rpc<GarminStatus>('garmin_status', { p_token: token }),
  garminLink: (token: string, key: string, days: number) => rpc<GarminStatus>('garmin_link', { p_token: token, p_key: key, p_days: days }),
  garminSetDays: (token: string, days: number) => rpc<GarminStatus>('garmin_set_days', { p_token: token, p_days: days }),
  garminUnlink: (token: string) => rpc<GarminStatus>('garmin_unlink', { p_token: token }),
  garminSyncNow: (token: string) => rpc<GarminStatus>('garmin_sync_now', { p_token: token }),
  achievements: (token: string) => rpc<Achievements>('my_achievements', { p_token: token }),
  myActivities: (token: string, limit = 30) =>
    rpc<Activity[]>('my_activities', { p_token: token, p_limit: limit }),
  deleteActivity: (token: string, id: number) =>
    rpc<boolean>('delete_activity', { p_token: token, p_id: id }),
  myChallenges: (token: string) => rpc<Challenge[]>('my_challenges', { p_token: token }),
  createChallenge: (token: string, name: string, metric: Metric, startsOn: string, endsOn: string,
    mode: Mode = 'total', goal: number | null = null) =>
    rpc<Challenge>('create_challenge', {
      p_token: token, p_name: name, p_metric: metric, p_starts_on: startsOn, p_ends_on: endsOn,
      p_mode: mode, p_goal: goal,
    }),
  preview: (code: string) => rpc<Challenge>('challenge_preview', { p_code: code }),
  joinChallenge: (token: string, code: string, goal: number | null = null) =>
    rpc<Challenge>('join_challenge', { p_token: token, p_code: code, p_goal: goal }),
  setGoal: (token: string, code: string, goal: number) =>
    rpc<boolean>('set_goal', { p_token: token, p_code: code, p_goal: goal }),
  react: (token: string, activityId: number, emoji: Emoji) =>
    rpc<Partial<Record<Emoji, number>>>('react', { p_token: token, p_activity_id: activityId, p_emoji: emoji }),
  notifications: (token: string, afterId = 0, limit = 20) =>
    rpc<AppNotification[]>('my_notifications', { p_token: token, p_after_id: afterId, p_limit: limit }),
  markRead: (token: string, upToId: number) =>
    rpc<number>('mark_notifications_read', { p_token: token, p_up_to_id: upToId }),
  config: () => rpc<PublicConfig>('get_public_config', {}),
  setShortcutUrl: (token: string, url: string) =>
    rpc<PublicConfig>('set_shortcut_url', { p_token: token, p_url: url }),
  savePush: (token: string, endpoint: string, p256dh: string, auth: string) =>
    rpc<boolean>('save_push_subscription', { p_token: token, p_endpoint: endpoint, p_p256dh: p256dh, p_auth: auth }),
  challengeIsOwner: (token: string, code: string) => rpc<boolean>('challenge_is_owner', { p_token: token, p_code: code }),
  updateChallengeDates: (token: string, code: string, from: string, to: string) =>
    rpc<Challenge>('update_challenge_dates', { p_token: token, p_code: code, p_starts_on: from, p_ends_on: to }),
  planGet: (token: string) => rpc<Plan | null>('plan_get', { p_token: token }),
  planSave: (token: string, goal: string, config: object, sessions: object[], remind: boolean) =>
    rpc<Plan>('plan_save', { p_token: token, p_goal: goal, p_config: config, p_sessions: sessions, p_remind: remind }),
  planDelete: (token: string) => rpc<boolean>('plan_delete', { p_token: token }),
  planSessionSave: (token: string, id: number | null, x: SessionInput) =>
    rpc<Plan>('plan_session_save', { p_token: token, p_id: id, p_day: x.day, p_sport: x.sport, p_kind: x.kind, p_title: x.title,
      p_minutes: x.minutes, p_target: x.target, p_notes: x.notes ?? null }),
  planSessionDelete: (token: string, id: number) => rpc<Plan>('plan_session_delete', { p_token: token, p_id: id }),
  planAdjust: (token: string, from: string, to: string, sessions: SessionInput[], method: string, summary: string, nextReview: string | null) =>
    rpc<Plan>('plan_adjust', { p_token: token, p_from: from, p_to: to, p_sessions: sessions, p_method: method, p_summary: summary, p_next_review: nextReview }),
  planReviewOk: (token: string, summary: string, nextReview: string | null) =>
    rpc<Plan>('plan_review_ok', { p_token: token, p_summary: summary, p_next_review: nextReview }),
  planSnoozeReview: (token: string, days = 2) => rpc<Plan>('plan_snooze_review', { p_token: token, p_days: days }),
  planSetRemind: (token: string, on: boolean) => rpc<Plan>('plan_set_remind', { p_token: token, p_on: on }),
  calendarRange: (token: string, from: string, to: string) => rpc<CalendarData>('calendar_range', { p_token: token, p_from: from, p_to: to }),
  myCalendarToken: (token: string, reset = false) => rpc<string>('my_calendar_token', { p_token: token, p_reset: reset }),
  leaveChallenge: (token: string, code: string) =>
    rpc<boolean>('leave_challenge', { p_token: token, p_code: code }),
  board: (token: string, code: string) =>
    rpc<Board>('challenge_board', { p_token: token, p_code: code, p_tz: 'America/Mexico_City' }),
};
