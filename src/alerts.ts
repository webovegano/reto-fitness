// Avisos en iPhone / web: Web Push (requiere la app instalada en la pantalla de inicio, iOS 16.4+).
import { api } from './api';
import { isIOSWeb, isStandaloneWeb } from './platform';

export type AlertState = 'on' | 'off' | 'install-first' | 'unsupported' | 'denied';

function base64ToBytes(b64: string) {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

const bufToB64 = (buf: ArrayBuffer | null) =>
  buf ? btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') : '';

async function registration() {
  if (!('serviceWorker' in navigator)) return null;
  return navigator.serviceWorker.register(new URL('sw.js', document.baseURI).href);
}

export async function alertState(): Promise<AlertState> {
  if (typeof window === 'undefined') return 'unsupported';
  if (isIOSWeb() && !isStandaloneWeb()) return 'install-first';
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  if (Notification.permission !== 'granted') return 'off';
  const reg = await registration();
  const sub = await reg?.pushManager.getSubscription();
  return sub ? 'on' : 'off';
}

export async function enableAlerts(token: string): Promise<AlertState> {
  const cfg = await api.config();
  if (!cfg.vapid_public) throw new Error('Los avisos todavía no están configurados en el servidor.');
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') return perm === 'denied' ? 'denied' : 'off';
  const reg = await registration();
  if (!reg) return 'unsupported';
  await navigator.serviceWorker.ready;
  const sub =
    (await reg.pushManager.getSubscription()) ??
    (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: base64ToBytes(cfg.vapid_public) }));
  await api.savePush(token, sub.endpoint, bufToB64(sub.getKey('p256dh')), bufToB64(sub.getKey('auth')));
  return 'on';
}

// Al tocar un aviso, el service worker abre la app con ?reto=CODIGO
export function initialChallengeCode(): string | null {
  if (typeof window === 'undefined') return null;
  const code = new URLSearchParams(window.location.search).get('reto');
  if (code) window.history.replaceState(null, '', window.location.pathname);
  return code;
}

export function onAlertTap(_cb: (code: string) => void) {
  return () => {};
}

// En web los avisos llegan por push; no hay nada que entregar desde la app
export async function deliverInApp(_token: string) {}
