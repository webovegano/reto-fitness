import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { KeyboardScroll } from '../KeyboardScroll';
import { api, type Activity, type Profile } from '../api';
import { dateTime } from '../dates';
import { confirm, copy, notify } from '../platform';
import { Button, C, Card, ErrorText, Header, Loading, Screen, s } from '../ui';
import type { Nav } from '../nav';
import { ProfileForm } from './ProfileForm';
import { AlertsCard } from './AlertsCard';

export function ProfileScreen({
  profile, nav, onSaved, onLogout,
}: { profile: Profile; nav: Nav; onSaved: (p: Profile) => void; onLogout: () => void }) {
  return (
    <Screen>
      <Header title="Perfil" onBack={nav.back} />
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

        <AlertsCard token={profile.token} showWhenOn />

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

        <Button title="Atajo de iPhone" kind="ghost" onPress={() => nav.push({ name: 'shortcut' })} />
        <View style={{ height: 10 }} />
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

const SPORT = { run: '🏃 Correr', bike: '🚴 Bici', other: '🏋️ Otro' } as const;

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
          <Card key={a.id}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Text style={[s.body, { fontWeight: '800' }]}>{SPORT[a.sport]}</Text>
              <Text style={s.dim}>{dateTime(a.started_at)}</Text>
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
        ))}
      </ScrollView>
    </Screen>
  );
}
