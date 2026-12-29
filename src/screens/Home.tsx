import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { api, type AppNotification, type Challenge, type Profile } from '../api';
import { AlertsCard } from './AlertsCard';
import { ago, challengeStatus, range } from '../dates';
import { checkConnection, healthSupported, syncHealth, type ConnectionStatus } from '../health';
import { isIOSWeb, isStandaloneWeb } from '../platform';
import { storage } from '../storage';
import { Button, C, Card, ErrorText, Header, Loading, METRICS, Screen, s } from '../ui';
import type { Nav } from '../nav';

const AUTO_SYNC_MS = 15 * 60 * 1000;

export function Home({ profile, nav, reloadProfile }: { profile: Profile; nav: Nav; reloadProfile: () => Promise<void> }) {
  const [list, setList] = useState<Challenge[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [sync, setSync] = useState<{ busy: boolean; msg: string | null; err: string | null }>({ busy: false, msg: null, err: null });
  const didAuto = useRef(false);
  const [conn, setConn] = useState<ConnectionStatus | null>(null);
  const [news, setNews] = useState<AppNotification[]>([]);
  const loadNews = useCallback(async () => {
    try {
      const all = await api.notifications(profile.token, 0, 15);
      setNews(all.filter((n) => !n.read));
      // Ya se vieron aquí: que la tarea en segundo plano no los vuelva a mandar como notificación
      if (all[0]) {
        const last = await storage.getLastNotif();
        if (all[0].id > last) await storage.setLastNotif(all[0].id);
      }
    } catch {}
  }, [profile.token]);
  const refreshConn = useCallback(async () => {
    if (!healthSupported) return;
    try {
      setConn(await checkConnection());
    } catch {}
  }, []);

  const load = useCallback(async () => {
    setError(null);
    try {
      setList(await api.myChallenges(profile.token));
    } catch (e) {
      setError((e as Error).message);
    }
  }, [profile.token]);

  const runSync = useCallback(async () => {
    setSync({ busy: true, msg: null, err: null });
    try {
      const r = await syncHealth(profile.token);
      await storage.setLastSync(Date.now());
      setSync({
        busy: false,
        err: null,
        msg: r.found === 0
          ? 'No encontré entrenos de los últimos 30 días en Health Connect.'
          : `${r.found} entrenos revisados · ${r.inserted} nuevos`,
      });
      await reloadProfile();
    } catch (e) {
      setSync({ busy: false, msg: null, err: (e as Error).message });
    }
    refreshConn();
  }, [profile.token, reloadProfile, refreshConn]);

  useEffect(() => {
    load();
    loadNews();
    if (healthSupported && !didAuto.current) {
      didAuto.current = true;
      storage.getLastSync().then((t) => {
        if (Date.now() - t > AUTO_SYNC_MS) runSync();
        else refreshConn();
      });
    }
  }, [load, loadNews, runSync, refreshConn]);

  const refresh = async () => {
    setRefreshing(true);
    await Promise.all([load(), reloadProfile(), loadNews()]);
    setRefreshing(false);
  };

  return (
    <Screen>
      <Header
        title={`Hola, ${profile.name.split(' ')[0]}`}
        right={
          <Pressable onPress={() => nav.push({ name: 'profile' })} hitSlop={10} style={avatar}>
            <Text style={{ color: C.accentText, fontWeight: '800' }}>{profile.name.slice(0, 1).toUpperCase()}</Text>
          </Pressable>
        }
      />
      <ScrollView
        contentContainerStyle={s.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={C.accent} />}
      >
        {isIOSWeb() && !isStandaloneWeb() ? (
          <Card style={{ borderColor: C.accent }}>
            <Text style={s.body}>
              📲 Instálala como app: toca <Text style={{ fontWeight: '800' }}>Compartir</Text> en Safari →{' '}
              <Text style={{ fontWeight: '800' }}>Agregar a inicio</Text>.
            </Text>
          </Card>
        ) : null}

        {news.length ? (
          <Card style={{ borderColor: C.gold }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
              <Text style={[s.h2, { marginBottom: 0 }]}>Novedades</Text>
              <Pressable
                hitSlop={8}
                onPress={async () => {
                  await api.markRead(profile.token, news[0].id).catch(() => {});
                  setNews([]);
                }}
              >
                <Text style={{ color: C.dim, fontSize: 13 }}>Marcar leídas</Text>
              </Pressable>
            </View>
            {news.slice(0, 4).map((n) => (
              <Pressable
                key={n.id}
                style={{ paddingVertical: 8, borderTopWidth: 1, borderTopColor: C.line }}
                onPress={async () => {
                  api.markRead(profile.token, n.id).catch(() => {});
                  setNews((l) => l.filter((x) => x.id > n.id));
                  if (n.data?.code) nav.push({ name: 'challenge', code: n.data.code });
                }}
              >
                <Text style={[s.body, { fontWeight: '700' }]}>{n.title}</Text>
                <Text style={s.dim}>{n.body} · {ago(n.created_at)}</Text>
              </Pressable>
            ))}
          </Card>
        ) : null}

        <Pressable onPress={() => nav.push({ name: 'me' })}>
          <Card style={{ borderColor: C.accent }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <Text style={{ fontSize: 30 }}>📊</Text>
              <View style={{ flex: 1 }}>
                <Text style={[s.body, { fontWeight: '800', fontSize: 17 }]}>Mi avance</Text>
                <Text style={s.dim}>Metas, semana, tendencias, récords y quema del día</Text>
              </View>
              <Text style={{ color: C.accent, fontSize: 24 }}>›</Text>
            </View>
          </Card>
        </Pressable>

        <AlertsCard token={profile.token} />

        <Card>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <Text style={s.h2}>{healthSupported ? '⌚ Garmin → Health Connect' : '⌚ Tus entrenos'}</Text>
          </View>
          <Text style={s.dim}>
            Última sincronización: {ago(profile.last_sync_at)} · {profile.activity_count} entrenos guardados
          </Text>
          {healthSupported ? (
            <>
              {conn ? (
                <Pressable onPress={() => nav.push({ name: 'connection' })} style={{ marginTop: 8 }}>
                  <Text style={[s.dim, { color: conn.garmin ? C.accent : C.gold, fontWeight: '700' }]}>
                    {conn.garmin
                      ? `✅ Garmin conectado · último dato ${ago(conn.garmin.last)}`
                      : !conn.available
                        ? '⚠️ Falta Health Connect · toca para arreglarlo'
                        : !conn.permission
                          ? '⚠️ Falta dar permiso · toca para arreglarlo'
                          : '⚠️ Garmin no está mandando datos · toca para conectarlo'}
                  </Text>
                </Pressable>
              ) : null}
              {sync.msg ? <Text style={[s.dim, { color: C.accent, marginTop: 8 }]}>{sync.msg}</Text> : null}
              <ErrorText>{sync.err}</ErrorText>
              <View style={{ flexDirection: 'row', gap: 10, marginTop: 12 }}>
                <Button title="Sincronizar" onPress={runSync} loading={sync.busy} style={{ flex: 1 }} />
                <Button title="Conexión" kind="ghost" onPress={() => nav.push({ name: 'connection' })} />
              </View>
              <Text style={[s.hint, { marginTop: 10 }]}>Se sincroniza solo al abrir la app.</Text>
            </>
          ) : (
            <>
              <Text style={[s.dim, { marginTop: 6 }]}>En iPhone tus entrenos llegan con el Atajo de la app Salud.</Text>
              <Button
                title={profile.last_sync_at ? 'Ver Atajo de iPhone' : 'Configurar Atajo de iPhone'}
                kind={profile.last_sync_at ? 'ghost' : 'primary'}
                onPress={() => nav.push({ name: 'shortcut' })}
                style={{ marginTop: 12 }}
              />
            </>
          )}
          <Pressable onPress={() => nav.push({ name: 'activities' })} style={{ marginTop: 12 }}>
            <Text style={{ color: C.accent, fontWeight: '700' }}>Ver mis entrenos ›</Text>
          </Pressable>
        </Card>

        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 12, marginBottom: 10 }}>
          <Text style={[s.h2, { marginBottom: 0 }]}>Mis retos</Text>
        </View>

        <ErrorText>{error}</ErrorText>
        {list === null && !error ? <Loading /> : null}
        {list?.length === 0 ? (
          <Card>
            <Text style={s.body}>Todavía no estás en ningún reto. Crea uno y comparte el código, o únete con el código de alguien.</Text>
          </Card>
        ) : null}
        {list?.map((c) => {
          const st = challengeStatus(c.starts_on, c.ends_on);
          const m = METRICS[c.metric];
          return (
            <Pressable key={c.id} onPress={() => nav.push({ name: 'challenge', code: c.code })}>
              <Card style={st.kind === 'done' ? { opacity: 0.65 } : undefined}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                  <Text style={{ fontSize: 30 }}>{m.icon}</Text>
                  <View style={{ flex: 1 }}>
                    <Text style={[s.body, { fontWeight: '800', fontSize: 17 }]} numberOfLines={1}>{c.name}</Text>
                    <Text style={s.dim}>{m.short} · {range(c.starts_on, c.ends_on)} · {c.members} 👥</Text>
                  </View>
                  <Text style={[pill, st.kind === 'live' && { backgroundColor: C.accent, color: C.accentText }]}>{st.text}</Text>
                </View>
              </Card>
            </Pressable>
          );
        })}

        <View style={{ flexDirection: 'row', gap: 10, marginTop: 6 }}>
          <Button title="＋ Crear reto" onPress={() => nav.push({ name: 'create' })} style={{ flex: 1 }} />
          <Button title="Unirme" kind="ghost" onPress={() => nav.push({ name: 'join' })} style={{ flex: 1 }} />
        </View>
      </ScrollView>
    </Screen>
  );
}

const avatar = {
  width: 36, height: 36, borderRadius: 18, backgroundColor: C.accent, alignItems: 'center' as const, justifyContent: 'center' as const,
};
const pill = {
  color: C.text, backgroundColor: C.card2, fontSize: 12, fontWeight: '700' as const,
  paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999, overflow: 'hidden' as const,
};
