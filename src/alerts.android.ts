// Avisos en Android: notificaciones locales (sin servidores de push). La tarea en segundo plano
// revisa cada ~15 min si hay avisos nuevos y los muestra.
import * as Notifications from 'expo-notifications';
import { api } from './api';
import { deliverNewAlerts, registerBackgroundSync } from './background';
import { storage } from './storage';

export type AlertState = 'on' | 'off' | 'install-first' | 'unsupported' | 'denied';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

export async function alertState(): Promise<AlertState> {
  const p = await Notifications.getPermissionsAsync();
  if (p.granted) return 'on';
  return p.canAskAgain ? 'off' : 'denied';
}

export async function enableAlerts(token: string): Promise<AlertState> {
  await Notifications.setNotificationChannelAsync('default', {
    name: 'Retos',
    importance: Notifications.AndroidImportance.HIGH,
  });
  const p = await Notifications.requestPermissionsAsync();
  if (!p.granted) return p.canAskAgain ? 'off' : 'denied';
  // No mandar de golpe avisos viejos: empezar desde el más reciente
  const latest = await api.notifications(token, 0, 1);
  if (latest[0]) await storage.setLastNotif(latest[0].id);
  await registerBackgroundSync();
  return 'on';
}

export function initialChallengeCode(): string | null {
  return null;
}

export function onAlertTap(cb: (code: string) => void) {
  const sub = Notifications.addNotificationResponseReceivedListener((r) => {
    const code = (r.notification.request.content.data as { code?: string } | undefined)?.code;
    if (code) cb(code);
  });
  return () => sub.remove();
}

// Con la app abierta: entrega lo pendiente (y evita que la tarea lo repita después)
export async function deliverInApp(token: string) {
  if ((await alertState()) === 'on') await deliverNewAlerts(token);
}
