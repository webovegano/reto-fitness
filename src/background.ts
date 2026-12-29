// Solo Android tiene tarea en segundo plano (ver background.android.ts).
export const BACKGROUND_TASK = 'reto-sync';
export async function registerBackgroundSync() {}
export async function deliverNewAlerts(_token: string) {}
