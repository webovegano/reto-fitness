import { showGarmin, useGear } from '../gear';
import React, { useCallback, useEffect, useState } from 'react';
import { AppState, Linking, Platform, Pressable, ScrollView, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { api, type GarminStatus, type Profile } from '../api';
import { ago } from '../dates';
import { success, tap } from '../haptics';
import { confirm } from '../platform';
import type { Nav } from '../nav';
import { storage } from '../storage';
import { Button, C, Card, ErrorText, Header, Loading, Screen, s, Text, FONT } from '../ui';

// Página de Garmin Connect donde cada quien crea su llave personal (solo web)
export const GARMIN_KEY_URL = 'https://connect.garmin.com/app/settings/personalApiToken';

const DURATIONS: { days: number; label: string }[] = [
  { days: 30, label: '30 días' }, { days: 90, label: '90 días' }, { days: 180, label: '180 días' }, { days: 365, label: '1 año' },
];

function DurationPicker({ value, onChange }: { value: number | null; onChange: (d: number) => void }) {
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 }}>
      {DURATIONS.map((o) => {
        const on = value === o.days;
        return (
          <Pressable key={o.days} onPress={() => { tap(); onChange(o.days); }}>
            <View style={{ paddingVertical: 8, paddingHorizontal: 14, borderRadius: 999, borderWidth: 1.5,
              borderColor: on ? C.accent : C.line, backgroundColor: on ? 'rgba(198,244,50,0.14)' : 'transparent' }}>
              <Text style={{ color: on ? C.accent : C.text, fontFamily: FONT[700] }}>{o.label}</Text>
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

export function expiryText(st: GarminStatus): string | null {
  if (!st.linked || st.days_left == null) return null;
  if (st.days_left <= 0) return 'Tu llave de Garmin caducó: crea una nueva y pégala';
  if (st.days_left <= 14) return `Tu llave de Garmin caduca en ${st.days_left} ${st.days_left === 1 ? 'día' : 'días'}`;
  return null;
}

function Step({ n, title, children }: { n: number; title: string; children?: React.ReactNode }) {
  return (
    <View style={{ flexDirection: 'row', gap: 12, marginTop: 14 }}>
      <View style={{ width: 30, height: 30, borderRadius: 15, backgroundColor: C.accent, alignItems: 'center', justifyContent: 'center' }}>
        <Text style={{ color: C.accentText, fontFamily: FONT[800] }}>{n}</Text>
      </View>
      <View style={{ flex: 1 }}>
        <Text style={[s.body, { fontFamily: FONT[700] }]}>{title}</Text>
        {children}
      </View>
    </View>
  );
}

export function GarminScreen({ profile, nav }: { profile: Profile; nav: Nav }) {
  const [st, setSt] = useState<GarminStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [days, setDays] = useState(365);

  const load = useCallback(async () => {
    try {
      const g = await api.garminStatus(profile.token);
      setSt(g);
      storage.setGarminDirect(g.linked);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [profile.token]);

  useEffect(() => {
    load();
    const sub = AppState.addEventListener('change', (a) => a === 'active' && load());
    return () => sub.remove();
  }, [load]);

  // Al conectar o sincronizar, el servidor trabaja en segundo plano: revisa unos segundos después
  const refreshSoon = () => [4000, 10000, 20000].forEach((ms) => setTimeout(load, ms));

  const paste = async () => {
    tap();
    setError(null);
    setMsg(null);
    setBusy(true);
    try {
      const key = (await Clipboard.getStringAsync()).trim();
      if (!key) throw new Error('No hay nada copiado. Copia la llave en Garmin Connect y vuelve a tocar «Pegar llave».');
      setSt(await api.garminLink(profile.token, key, days));
      storage.setGarminDirect(true);
      setMsg('Llave guardada. Estamos trayendo tus entrenos de las últimas 2 semanas…');
      success();
      refreshSoon();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const syncNow = async () => {
    tap();
    setBusy(true);
    setError(null);
    try {
      setSt(await api.garminSyncNow(profile.token));
      setMsg('Buscando entrenos nuevos en Garmin…');
      refreshSoon();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const unlink = async () => {
    if (!(await confirm('Desconectar Garmin', 'Tus entrenos ya guardados se quedan. Dejaremos de traer los nuevos.', 'Desconectar'))) return;
    setBusy(true);
    try {
      setSt(await api.garminUnlink(profile.token));
      storage.setGarminDirect(false);
      setMsg(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const fixDays = async (d: number) => {
    try {
      setSt(await api.garminSetDays(profile.token, d));
    } catch (e) {
      setError((e as Error).message);
    }
  };

  if (!st) return <Screen><Header title="Garmin" onBack={nav.back} /><Loading /></Screen>;
  const expiring = expiryText(st);
  const keyProblem = (!!st.last_error && /llave|acceso/i.test(st.last_error)) || (st.days_left != null && st.days_left <= 14);
  const expDate = st.key_expires ? new Date(st.key_expires).toLocaleDateString('es-MX', { day: 'numeric', month: 'long', year: 'numeric' }) : null;

  return (
    <Screen>
      <Header title="Garmin" onBack={nav.back} />
      <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 60 }}>
        {st.linked ? (
          <Card style={{ borderColor: st.last_error || expiring ? C.gold : C.accent }}>
            <Text style={s.h2}>{st.last_error || expiring ? '⚠️ Garmin conectado, con un detalle' : '✅ Garmin conectado'}</Text>
            <Text style={s.dim}>
              {st.last_ok ? `Última revisión: ${ago(st.last_ok)}` : 'Primera revisión en curso…'}
              {st.last_ok && st.last_count ? ` · ${st.last_count} entrenos encontrados` : ''}
            </Text>
            {st.last_error ? <Text style={[s.dim, { color: C.gold, marginTop: 6 }]}>{st.last_error}</Text> : null}
            {expiring ? <Text style={[s.dim, { color: C.gold, marginTop: 6, fontFamily: FONT[700] }]}>⏰ {expiring}. Abajo te decimos cómo.</Text> : null}
            {expDate ? (
              <View style={{ marginTop: 10 }}>
                <Text style={s.dim}>Tu llave caduca el {expDate}{st.days_left != null && st.days_left > 14 ? ` (en ${st.days_left} días)` : ''}. Te avisamos 2 semanas antes.</Text>
                <Text style={[s.hint, { marginTop: 6 }]}>¿Elegiste otra duración en Garmin? Corrígela:</Text>
                <DurationPicker value={null} onChange={fixDays} />
              </View>
            ) : null}
            <Text style={[s.hint, { marginTop: 8 }]}>
              Revisamos Garmin cada 15 minutos. Solo necesitas que tu reloj sincronice con Garmin Connect, como siempre.
              {Platform.OS !== 'android' ? ' Para tus entrenos ya no necesitas el Atajo.' : ''}
            </Text>
            {msg ? <Text style={[s.dim, { color: C.accent, marginTop: 8 }]}>{msg}</Text> : null}
            <ErrorText>{error}</ErrorText>
            <View style={{ flexDirection: 'row', gap: 10, marginTop: 12 }}>
              <Button title="Revisar ahora" onPress={syncNow} loading={busy} style={{ flex: 1 }} />
              <Button title="Desconectar" kind="ghost" onPress={unlink} />
            </View>
          </Card>
        ) : (
          <Card>
            <Text style={s.h2}>Conecta tu Garmin directo</Text>
            <Text style={s.body}>
              Tus entrenos llegan solos desde Garmin, sin Atajos ni apps de en medio, con todo tu pulso para calcular el esfuerzo.
            </Text>
          </Card>
        )}

        <Card>
          <Text style={s.h2}>{st.linked && !keyProblem ? 'Cambiar la llave' : 'Cómo conectarlo (2 minutos)'}</Text>
          <Step n={1} title="Abre Garmin Connect en el navegador">
            <Text style={s.dim}>Inicia sesión con tu cuenta de Garmin si te lo pide.</Text>
            <Button title="Abrir Garmin Connect" kind="ghost" onPress={() => { tap(); Linking.openURL(GARMIN_KEY_URL); }} style={{ marginTop: 8 }} />
          </Step>
          <Step n={2} title="Crea tu llave">
            <Text style={s.dim}>
              Toca <Text style={{ fontFamily: FONT[800], color: C.text }}>Create Key</Text>, acepta los términos y elige que dure{' '}
              <Text style={{ fontFamily: FONT[800], color: C.text }}>1 año</Text>. Si elegiste otra duración, márcala aquí para avisarte antes de que caduque:
            </Text>
            <DurationPicker value={days} onChange={setDays} />
          </Step>
          <Step n={3} title="Cópiala y regresa aquí">
            <Text style={s.dim}>Garmin la muestra una sola vez: cópiala completa.</Text>
          </Step>
          <Step n={4} title="Pégala">
            <Button title="Pegar llave" onPress={paste} loading={busy} style={{ marginTop: 8 }} />
          </Step>
          {!st.linked ? <ErrorText>{error}</ErrorText> : null}
          {!st.linked && msg ? <Text style={[s.dim, { color: C.accent, marginTop: 8 }]}>{msg}</Text> : null}
          <Text style={[s.hint, { marginTop: 12 }]}>
            Tu llave es como una contraseña: solo la usa el servidor del reto para leer tus entrenos y nunca se muestra a nadie. Te avisamos 2 semanas antes de que caduque.
          </Text>
        </Card>
      </ScrollView>
    </Screen>
  );
}

// Tarjeta corta para Inicio y Perfil
export function GarminCard({ profile, nav }: { profile: Profile; nav: Nav }) {
  const [st, setSt] = useState<GarminStatus | null>(null);
  const gear = useGear(profile);
  useEffect(() => {
    api.garminStatus(profile.token).then(setSt).catch(() => {});
  }, [profile.token]);
  if (!st) return null;
  if (!st.linked && !showGarmin(gear)) return null;   // con Apple Watch u otro reloj no se le ofrece Garmin
  return (
    <Pressable onPress={() => { tap(); nav.push({ name: 'garmin' }); }}>
      <Card style={st.linked && (st.last_error || expiryText(st)) ? { borderColor: C.gold } : undefined}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <Text style={{ fontSize: 26 }}>⌚</Text>
          <View style={{ flex: 1 }}>
            <Text style={[s.body, { fontFamily: FONT[700] }]}>
              {!st.linked ? '¿Usas Garmin? Conéctalo directo' : st.last_error || expiryText(st) ? 'Garmin necesita atención' : 'Garmin conectado'}
            </Text>
            <Text style={s.dim}>
              {!st.linked
                ? 'Tus entrenos llegan solos, sin abrir nada'
                : expiryText(st)
                  ? `${expiryText(st)}. Toca para renovarla.`
                  : st.last_error
                  ? st.last_error
                  : st.last_ok
                    ? `Revisado ${ago(st.last_ok)}`
                    : 'Trayendo tus entrenos…'}
            </Text>
          </View>
          <Text style={{ color: C.dim, fontSize: 22 }}>›</Text>
        </View>
      </Card>
    </Pressable>
  );
}
