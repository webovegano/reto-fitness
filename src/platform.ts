import * as Clipboard from 'expo-clipboard';
import { Alert, Platform, Share } from 'react-native';

export const isWeb = Platform.OS === 'web';

export function confirm(title: string, message: string, ok = 'Sí'): Promise<boolean> {
  if (isWeb) return Promise.resolve(window.confirm(`${title}\n\n${message}`));
  return new Promise((resolve) =>
    Alert.alert(title, message, [
      { text: 'Cancelar', style: 'cancel', onPress: () => resolve(false) },
      { text: ok, style: 'destructive', onPress: () => resolve(true) },
    ]),
  );
}

export function notify(title: string, message: string) {
  if (isWeb) window.alert(`${title}\n\n${message}`);
  else Alert.alert(title, message);
}

export async function copy(text: string, what = 'Copiado') {
  await Clipboard.setStringAsync(text);
  if (!isWeb) Alert.alert(what, 'Ya está en tu portapapeles.');
}

export async function copyText(text: string) {
  await Clipboard.setStringAsync(text);
}

export async function pasteText(): Promise<string> {
  try { return await Clipboard.getStringAsync(); } catch { return ''; }
}

export async function shareText(text: string) {
  try {
    if (isWeb) {
      const nav = navigator as Navigator & { share?: (d: { text: string }) => Promise<void> };
      if (nav.share) return await nav.share({ text });
      await copy(text);
      window.alert('Copiado. Pégalo en WhatsApp.');
      return;
    }
    await Share.share({ message: text });
  } catch {}
}

// iPhone: ¿la web app ya está instalada en la pantalla de inicio?
export function isStandaloneWeb() {
  if (!isWeb) return true;
  const nav = navigator as Navigator & { standalone?: boolean };
  return nav.standalone === true || window.matchMedia?.('(display-mode: standalone)').matches;
}

export function isIOSWeb() {
  return isWeb && /iPhone|iPad|iPod/.test(navigator.userAgent);
}
