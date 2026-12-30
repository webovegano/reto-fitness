import React, { useEffect, useState } from 'react';
import { Linking, Platform, Pressable, View } from 'react-native';
import app from '../app.json';
import { tap } from './haptics';
import { C, Card, s, Text, FONT } from './ui';

const VERSION_URL = 'https://webovegano.github.io/reto-fitness/version.json';
export const APK_URL = 'https://github.com/webovegano/reto-fitness/releases/download/apk-latest/RetoFitness.apk';
const MY_CODE = app.expo.android.versionCode;

// Solo Android: el iPhone (web app) se actualiza solo
export function UpdateBanner() {
  const [latest, setLatest] = useState<{ version: string; code: number } | null>(null);
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    fetch(`${VERSION_URL}?t=${Date.now()}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((v) => v && Number(v.code) > MY_CODE && setLatest(v))
      .catch(() => {});
  }, []);
  if (!latest) return null;
  return (
    <Pressable onPress={() => { tap(); Linking.openURL(APK_URL); }}>
      <Card style={{ borderColor: C.accent, backgroundColor: 'rgba(198,244,50,0.10)' }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <Text style={{ fontSize: 24 }}>⬇️</Text>
          <View style={{ flex: 1 }}>
            <Text style={[s.body, { fontFamily: FONT[800] }]}>Hay una versión nueva ({latest.version})</Text>
            <Text style={s.dim}>Toca para descargarla e instálala encima. No pierdes nada.</Text>
          </View>
          <Text style={{ color: C.dim, fontSize: 22 }}>›</Text>
        </View>
      </Card>
    </Pressable>
  );
}
