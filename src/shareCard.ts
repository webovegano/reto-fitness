// iPhone / web: se comparte el resumen como texto (la tarjeta se puede capturar de pantalla).
import type { View } from 'react-native';
import type React from 'react';
import { shareText } from './platform';

export async function shareCard(_ref: React.RefObject<React.ComponentRef<typeof View> | null> | null, text: string) {
  await shareText(text);
}
