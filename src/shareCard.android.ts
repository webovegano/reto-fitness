// Android: se comparte la tarjeta como imagen (WhatsApp, etc.); si falla, como texto.
import { Share, type View } from 'react-native';
import type React from 'react';
import * as Sharing from 'expo-sharing';
import { captureRef } from 'react-native-view-shot';

export async function shareCard(ref: React.RefObject<React.ComponentRef<typeof View> | null> | null, text: string) {
  try {
    if (ref?.current && (await Sharing.isAvailableAsync())) {
      const uri = await captureRef(ref as never, { format: 'png', quality: 1, result: 'tmpfile' });
      await Sharing.shareAsync(uri, { mimeType: 'image/png', dialogTitle: 'Compartir resultado' });
      return;
    }
  } catch {}
  await Share.share({ message: text });
}
