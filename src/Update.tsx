import React, { useCallback, useEffect, useState } from 'react';
import { AppState, Linking, Platform, Pressable, View } from 'react-native';
import app from '../app.json';
import { tap } from './haptics';
import { Button, C, Card, s, Text, FONT } from './ui';

const VERSION_URL = 'https://webovegano.github.io/reto-fitness/version.json';
export const APK_URL = 'https://github.com/webovegano/reto-fitness/releases/download/apk-latest/RetoFitness.apk';
const MY_CODE = app.expo.android.versionCode;
export const MY_VERSION = app.expo.version;

type Latest = { version: string; code: number };

// Revisa al abrir, cada vez que regresas a la app y cada 30 min (Android deja la app viva en segundo plano)
function useLatest() {
  const [latest, setLatest] = useState<Latest | null>(null);
  const [checking, setChecking] = useState(false);
  const [checkedAt, setCheckedAt] = useState<number | null>(null);
  const check = useCallback(async () => {
    if (Platform.OS !== 'android') return;
    setChecking(true);
    try {
      const r = await fetch(`${VERSION_URL}?t=${Date.now()}`);
      const v = r.ok ? await r.json() : null;
      setLatest(v && Number(v.code) > MY_CODE ? v : null);
      setCheckedAt(Date.now());
    } catch { /* sin internet */ } finally { setChecking(false); }
  }, []);
  useEffect(() => {
    check();
    const sub = AppState.addEventListener('change', (a) => { if (a === 'active') check(); });
    const t = setInterval(check, 30 * 60 * 1000);
    return () => { sub.remove(); clearInterval(t); };
  }, [check]);
  return { latest, checking, checkedAt, check };
}

function Banner({ latest }: { latest: Latest }) {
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

// Solo Android: el iPhone (web app) se actualiza solo
export function UpdateBanner() {
  const { latest } = useLatest();
  return latest ? <Banner latest={latest} /> : null;
}

// Para Perfil: tu versión, si hay una nueva y un botón para revisar
export function VersionCard() {
  const { latest, checking, checkedAt, check } = useLatest();
  if (Platform.OS !== 'android') {
    return (
      <Card>
        <Text style={s.h2}>Versión</Text>
        <Text style={s.dim}>Tienes la {MY_VERSION}. En iPhone se actualiza sola: cierra la app y ábrela de nuevo para cargar lo más nuevo.</Text>
      </Card>
    );
  }
  if (latest) return <Banner latest={latest} />;
  return (
    <Card>
      <Text style={s.h2}>Versión</Text>
      <Text style={s.dim}>Tienes la {MY_VERSION}{checkedAt ? ' · es la más reciente ✓' : ''}</Text>
      <Button title="Buscar actualización" kind="ghost" loading={checking} onPress={() => { tap(); check(); }} style={{ marginTop: 10 }} />
    </Card>
  );
}
