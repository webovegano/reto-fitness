// Sincronización automática al abrir la app (una sola a la vez, sin importar qué pantalla la pida).
// Con Garmin directo (API) no se toca Health Connect; en iPhone los datos llegan por el Atajo.
import { api } from './api';
import { healthSupported, syncHealth } from './health';
import { storage } from './storage';

export const AUTO_SYNC_MS = 15 * 60 * 1000;
export type AutoSyncResult = { direct: boolean; ran: boolean; found?: number; inserted?: number; error?: string };

let running: Promise<AutoSyncResult> | null = null;
let lastDone: { at: number; r: AutoSyncResult } | null = null;

export function autoSyncOnce(token: string): Promise<AutoSyncResult> {
  if (lastDone && Date.now() - lastDone.at < 5000) return Promise.resolve(lastDone.r);
  if (running) return running;
  running = (async (): Promise<AutoSyncResult> => {
    let direct = await storage.getGarminDirect();
    try {
      direct = (await api.garminStatus(token)).linked;
      storage.setGarminDirect(direct);
    } catch { /* sin internet: usa lo guardado */ }
    if (direct || !healthSupported) return { direct, ran: false };
    const t = await storage.getLastSync();
    if (Date.now() - t <= AUTO_SYNC_MS) return { direct, ran: false };
    try {
      const r = await syncHealth(token);
      await storage.setLastSync(Date.now());
      return { direct, ran: true, found: r.found, inserted: r.inserted };
    } catch (e) {
      return { direct, ran: true, error: (e as Error).message };
    }
  })().then((r) => { lastDone = { at: Date.now(), r }; return r; }).finally(() => { running = null; });
  return running;
}
