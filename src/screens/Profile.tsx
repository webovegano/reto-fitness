import React, { useCallback, useEffect, useState } from 'react';
import { requestHealthPermission } from '../health';
import { storage } from '../storage';
import { Platform, Pressable, ScrollView, View } from 'react-native';
import { KeyboardScroll } from '../KeyboardScroll';
import { api, type Activity, type Profile } from '../api';
import { dateTime } from '../dates';
import { confirm, copy, notify } from '../platform';
import { VersionCard } from '../Update';
import { ConnectionCard } from './ConnectionCard';
import { useGear } from '../gear';
import { Button, C, Card, Chips, ErrorText, Header, Loading, Screen, s, sportIcon, sportLabel, Text, FONT } from '../ui';
import type { Nav } from '../nav';
import { RouteThumb } from '../RouteMap';
import { ProfileForm } from './ProfileForm';
import { AlertsCard } from './AlertsCard';
import { GarminCard } from './Garmin';

export function ProfileScreen({
  profile, nav, onSaved, onLogout, reloadProfile,
}: { profile: Profile; nav: Nav; onSaved: (p: Profile) => void; onLogout: () => void; reloadProfile: () => Promise<void> }) {
  const gear = useGear(profile);
  return (
    <Screen>
      <Header title="Perfil" onBack={nav.canGoBack ? nav.back : undefined} />
      <KeyboardScroll contentContainerStyle={s.content}>
        <Card>
          <ProfileForm
            initial={profile}
            submitLabel="Guardar"
            onSubmit={async (p) => {
              const saved = await api.updateMe(profile.token, p);
              onSaved(saved);
              notify('Listo', 'Perfil guardado. Tu esfuerzo se recalculó con estos datos.');
            }}
          />
          <Text style={[s.hint, { marginTop: 10 }]}>FC máxima usada en tus cálculos: {profile.max_hr_used} lpm.</Text>
        </Card>

        <VersionCard />
        <AlertsCard token={profile.token} showWhenOn />
        <HealthExtrasCard />
        <Pressable onPress={() => nav.push({ name: 'guide' })}>
          <Card>
            <Text style={[s.body, { fontFamily: FONT[700] }]}>⌚ Configurar mi cel y mi reloj</Text>
            <Text style={s.dim}>Cambia qué cel o reloj usas y sigue los pasos para que tus entrenos lleguen solos.</Text>
          </Card>
        </Pressable>
        <ConnectionCard profile={profile} nav={nav} reloadProfile={reloadProfile} />

        <Card>
          <Text style={s.h2}>Código personal</Text>
          <Text style={[s.dim, { marginBottom: 10 }]}>
            Sirve para entrar desde otro teléfono y para el Atajo de iPhone. Guárdalo; no lo compartas.
          </Text>
          <Pressable onPress={() => copy(profile.token, 'Código copiado')}>
            <Text style={{ color: C.accent, fontFamily: 'monospace', fontSize: 13 }} numberOfLines={1}>
              {profile.token}
            </Text>
          </Pressable>
          <View style={{ height: 12 }} />
          <Button title="Copiar código" kind="ghost" onPress={() => copy(profile.token, 'Código copiado')} />
        </Card>

        {gear?.phone !== 'android' ? (
          <>
            <Button title="Atajo de iPhone" kind="ghost" onPress={() => nav.push({ name: 'shortcut' })} />
            <View style={{ height: 10 }} />
          </>
        ) : null}
        <Button
          title="Cerrar sesión en este teléfono"
          kind="danger"
          onPress={async () => {
            if (await confirm('¿Cerrar sesión?', 'Para volver a entrar necesitas tu código personal. Cópialo antes.', 'Cerrar sesión')) onLogout();
          }}
        />
      </KeyboardScroll>
    </Screen>
  );
}


export function ActivitiesScreen({ profile, nav }: { profile: Profile; nav: Nav }) {
  const [list, setList] = useState<Activity[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setList(await api.myActivities(profile.token, 50));
    } catch (e) {
      setError((e as Error).message);
    }
  }, [profile.token]);
  useEffect(() => {
    load();
  }, [load]);

  return (
    <Screen>
      <Header title="Mis entrenos" onBack={nav.back} />
      <ScrollView contentContainerStyle={s.content}>
        <ErrorText>{error}</ErrorText>
        {list === null && !error ? <Loading /> : null}
        {list?.length === 0 ? (
          <Card>
            <Text style={s.body}>Aún no llega ningún entreno. Sincroniza (Android) o corre tu Atajo (iPhone).</Text>
          </Card>
        ) : null}
        {list?.map((a) => (
          <Pressable key={a.id} onPress={() => nav.push({ name: 'activity', id: a.id })}>
          <Card>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
              <View style={{ flex: 1 }}>
                <Text style={[s.body, { fontFamily: FONT[800] }]}>{sportIcon(a.sport)} {sportLabel(a.sport)}</Text>
                <Text style={s.dim}>{dateTime(a.started_at)}</Text>
              </View>
              <RouteThumb points={a.thumb} />
            </View>
            <Text style={[s.body, { marginTop: 6 }]}>
              {Math.round(a.duration_min)} min · {Number(a.distance_km).toFixed(2)} km · {Math.round(a.calories)} kcal
            </Text>
            <Text style={s.dim}>
              Esfuerzo {a.trimp_estimated ? '≈' : ''}{Math.round(a.trimp)} pts · FC prom {a.hr_avg ?? '—'} ({a.hr_count} muestras)
              {a.sport_raw ? ` · «${a.sport_raw}»` : ''}
            </Text>
            <Pressable
              style={{ marginTop: 8, alignSelf: 'flex-start' }}
              onPress={async () => {
                if (!(await confirm('¿Borrar entreno?', 'Se quita de todos los retos. Si sigue en tu reloj, puede volver a llegar al sincronizar.', 'Borrar'))) return;
                await api.deleteActivity(profile.token, a.id);
                load();
              }}
            >
              <Text style={{ color: C.danger, fontSize: 13 }}>Borrar</Text>
            </Pressable>
          </Card>
          </Pressable>
        ))}
      </ScrollView>
    </Screen>
  );
}

// Sueño, HRV, VO2 máx, peso y % de grasa: opcionales y solo visibles para cada quien
function HealthExtrasCard() {
  const [on, setOn] = useState<boolean | null>(null);
  useEffect(() => {
    storage.getHealthExtras().then(setOn);
  }, []);
  if (on === null) return null;
  return (
    <Card>
      <Text style={s.h2}>Datos de salud personales</Text>
      <Text style={[s.dim, { marginBottom: 12 }]}>
        Sueño, HRV, VO₂ máx, peso y % de grasa en tu dashboard «Mi avance». Solo tú los ves; nunca aparecen en los retos.
      </Text>
      <Chips
        value={on ? 'on' : 'off'}
        onChange={async (v) => {
          const next = v === 'on';
          setOn(next);
          await storage.setHealthExtras(next);
          if (next && Platform.OS === 'android') {
            try {
              await requestHealthPermission();
            } catch {}
          }
        }}
        options={[
          { value: 'off', label: 'No leerlos' },
          { value: 'on', label: 'Sí, leerlos' },
        ]}
      />
      {on && Platform.OS !== 'android' ? (
        <Text style={s.hint}>En iPhone agrega al Atajo el bloque opcional «Datos del día» (ver Atajo de iPhone).</Text>
      ) : null}
    </Card>
  );
}
