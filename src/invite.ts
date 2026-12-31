// Links para unirse a un reto: https://webovegano.github.io/reto-fitness/unirse/ABC123
// En Android ese link abre la app directo (App Link verificado con webovegano.github.io/.well-known/assetlinks.json).
// También se aceptan ?unirse=ABC123 y retofitness://unirse/ABC123.
import { Linking, Platform } from 'react-native';

export const WEB_URL = 'https://webovegano.github.io/reto-fitness/';
export const APK_URL = 'https://github.com/webovegano/reto-fitness/releases/download/apk-latest/RetoFitness.apk';
export const inviteLink = (code: string) => `${WEB_URL}unirse/${code}`;

// Saca un código de 6 letras/números de un link o de un texto pegado
export function codeFrom(text: string | null | undefined): string | null {
  if (!text) return null;
  const m = text.match(/unirse[=/]([A-Za-z0-9]{6})/) ?? text.match(/C[oó]digo:?\s*([A-Za-z0-9]{6})/i) ?? text.trim().match(/^([A-Za-z0-9]{6})$/);
  return m ? m[1].toUpperCase() : null;
}

// Web: el código del link con que se abrió la página (y lo quita de la barra de direcciones)
export function webInviteCode(): string | null {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return null;
  const code = codeFrom(window.location.pathname + window.location.search);
  if (code) {
    try { window.history.replaceState(null, '', window.location.pathname.replace(/unirse\/.*$/, '')); } catch {}
  }
  return code;
}

// Android: el código si la app se abrió desde un link
export async function nativeInitialInvite(): Promise<string | null> {
  if (Platform.OS === 'web') return null;
  try { return codeFrom(await Linking.getInitialURL()); } catch { return null; }
}

export function onInviteLink(cb: (code: string) => void) {
  if (Platform.OS === 'web') return () => {};
  const sub = Linking.addEventListener('url', ({ url }) => { const c = codeFrom(url); if (c) cb(c); });
  return () => sub.remove();
}

export const isAndroidWeb = () => Platform.OS === 'web' && typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent);

// Abre la app si está instalada; si no, Chrome baja la APK
export const androidIntent = (code: string) =>
  `intent://unirse/${code}#Intent;scheme=retofitness;package=com.webo.retofitness;S.browser_fallback_url=${encodeURIComponent(APK_URL)};end`;
