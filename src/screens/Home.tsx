import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, View } from 'react-native';
import { api, type AppNotification, type Challenge, type Profile } from '../api';
import { AlertsCard } from './AlertsCard';
import { EmptyState } from '../art';
import { ago, challengeStatus, range } from '../dates';
import { storage } from '../storage';
import { Button, C, Card, ErrorText, Header, Loading, METRICS, Screen, s, Text, FONT } from '../ui';
import type { Nav } from '../nav';


export function Home({ profile, nav, reloadProfile }: { profile: Profile; nav: Nav; reloadProfile: () => Promise<void> }) {
  const [list, setList] = useState<Challenge[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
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
  const load = useCallback(async () => {
    setError(null);
    try {
      setList(await api.myChallenges(profile.token));
    } catch (e) {
      setError((e as Error).message);
    }
  }, [profile.token]);

  useEffect(() => {
    load();
    loadNews();
  }, [load, loadNews]);

  const refresh = async () => {
    setRefreshing(true);
    await Promise.all([load(), reloadProfile(), loadNews()]);
    setRefreshing(false);
  };

  return (
    <Screen>
      <Header title="Retos" />
      <ScrollView
        contentContainerStyle={s.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={C.accent} />}
      >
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
                <Text style={[s.body, { fontFamily: FONT[700] }]}>{n.title}</Text>
                <Text style={s.dim}>{n.body} · {ago(n.created_at)}</Text>
              </Pressable>
            ))}
          </Card>
        ) : null}

        <AlertsCard token={profile.token} />

        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 12, marginBottom: 10 }}>
          <Text style={[s.h2, { marginBottom: 0 }]}>Mis retos</Text>
        </View>

        <ErrorText>{error}</ErrorText>
        {list === null && !error ? <Loading /> : null}
        {list?.length === 0 ? (
          <Card>
            <EmptyState
              art="trophy"
              title="Tu primer reto te espera"
              text="Crea uno y comparte el código por WhatsApp, o únete con el código de alguien."
            />
          </Card>
        ) : null}
        {list?.map((c) => {
          const st = challengeStatus(c.starts_on, c.ends_on);
          const m = METRICS[c.metric];
          return (
            <Pressable key={c.id} onPress={() => nav.push({ name: 'challenge', code: c.code })}>
              <Card style={st.kind === 'done' ? { opacity: 0.65 } : undefined}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                  <View style={{ width: 48, height: 48, borderRadius: 14, backgroundColor: st.kind === 'live' ? 'rgba(198,244,50,0.14)' : C.card2, alignItems: 'center', justifyContent: 'center' }}>
                    <Text style={{ fontSize: 26 }}>{m.icon}</Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={[s.body, { fontFamily: FONT[800], fontSize: 17 }]} numberOfLines={1}>{c.name}</Text>
                    <Text style={s.dim}>{m.short} · {range(c.starts_on, c.ends_on)} · {c.members} 👥</Text>
                  </View>
                  <Text style={[pill, st.kind === 'live' && { backgroundColor: C.accent, color: C.accentText }]}>{st.text}</Text>
                </View>
              </Card>
            </Pressable>
          );
        })}

        <View style={{ flexDirection: 'row', gap: 10, marginTop: 6 }}>
          <Button title="＋  Crear reto" onPress={() => nav.push({ name: 'create' })} style={{ flex: 1 }} />
          <Button title="Unirme" kind="ghost" onPress={() => nav.push({ name: 'join' })} style={{ flex: 1 }} />
        </View>
      </ScrollView>
    </Screen>
  );
}

const pill = {
  color: C.text, backgroundColor: C.card2, fontSize: 12, fontFamily: FONT[700],
  paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999, overflow: 'hidden' as const,
};
