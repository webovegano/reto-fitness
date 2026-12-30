// Tarea en segundo plano (Android, cada ~15 min cuando el sistema lo permite):
// sincroniza Health Connect y muestra avisos nuevos ("te pasaron", reacciones) como notificaciones.
import * as BackgroundTask from 'expo-background-task';
import * as Notifications from 'expo-notifications';
import * as TaskManager from 'expo-task-manager';
import { api } from './api';
import { hasBackgroundAccess, syncHealth } from './health';
import { storage } from './storage';

export const BACKGROUND_TASK = 'reto-sync';

export async function deliverNewAlerts(token: string) {
  const last = await storage.getLastNotif();
  const list = await api.notifications(token, last, 10);
  if (!list.length) return;
  for (const n of [...list].reverse()) {
    if (n.read) continue;
    await Notifications.scheduleNotificationAsync({
      content: { title: n.title, body: n.body, data: n.data ?? {} },
      trigger: null,
    });
  }
  await storage.setLastNotif(Math.max(...list.map((n) => n.id)));
}

TaskManager.defineTask(BACKGROUND_TASK, async () => {
  try {
    const token = await storage.getToken();
    if (!token) return BackgroundTask.BackgroundTaskResult.Success;
    try {
      // Con Garmin directo (API) no se lee nada de Health Connect
      if (!(await storage.getGarminDirect()) && (await hasBackgroundAccess())) {
        await syncHealth(token, 7, false);
        await storage.setLastSync(Date.now());
      }
    } catch {}
    const perm = await Notifications.getPermissionsAsync();
    if (perm.granted) await deliverNewAlerts(token);
    return BackgroundTask.BackgroundTaskResult.Success;
  } catch {
    return BackgroundTask.BackgroundTaskResult.Failed;
  }
});

export async function registerBackgroundSync() {
  try {
    const status = await BackgroundTask.getStatusAsync();
    if (status !== BackgroundTask.BackgroundTaskStatus.Available) return;
    if (!(await TaskManager.isTaskRegisteredAsync(BACKGROUND_TASK))) {
      await BackgroundTask.registerTaskAsync(BACKGROUND_TASK, { minimumInterval: 15 });
    }
  } catch {}
}
