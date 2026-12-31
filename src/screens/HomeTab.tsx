// Home: tu día de un vistazo → Hoy, Esta semana (plan + lo hecho + totales), Metas, revisión de 2 semanas y tus retos.
import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, View } from 'react-native';
import { api, type Board, type CalendarData, type Challenge, type Profile } from '../api';
import { autoSyncOnce } from '../autosync';
import { addDays, ago, challengeStatus, parseYmd, ymd } from '../dates';
import { useGear } from '../gear';
import { tap } from '../haptics';
import type { Nav } from '../nav';
import { weekStart } from '../plan';
import { isIOSWeb, isStandaloneWeb } from '../platform';
import { AutoReviewCard } from '../Review';
import { SessionEditor, type EditTarget } from '../SessionEditor';
import { storage } from '../storage';
import { C, Card, FONT, Header, METRICS, s, Screen, Text } from '../ui';
import { UpdateBanner } from '../Update';
import { WeekCard } from './Calendar';
import { DashboardScreen } from './Dashboard';
import { GuideCard } from './Guide';

export function HomeScreen({ profile, nav, reloadProfile }: { profile: Profile; nav: Nav; reloadProfile: () => Promise<void> }) {
  const today = ymd(new Date());
  const wk0 = weekStart(today), wk1 = ymd(addDays(parseYmd(wk0), 6));
  const [week, setWeek] = useState<CalendarData | null>(null);
  const [hasPlan, setHasPlan] = useState<boolean | undefined>(undefined);
  const [edit, setEdit] = useState<EditTarget>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [key, setKey] = useState(0);   // para refrescar Hoy/Metas/Retos

  const loadWeek = useCallback(async () => {
    try {
      const [p, w] = await Promise.all([api.planGet(profile.token), api.calendarRange(profile.token, wk0, wk1)]);
      setHasPlan(!!p); setWeek(w);
    } catch { setHasPlan((x) => (x === undefined ? false : x)); }
  }, [profile.token, wk0, wk1]);
  useEffect(() => { loadWeek(); }, [loadWeek]);
  // Al abrir la app: trae tus entrenos nuevos y refresca
  useEffect(() => {
    autoSyncOnce(profile.token).then((r) => {
      if (r.inserted) { loadWeek(); setKey((k) => k + 1); reloadProfile(); }
    }).catch(() => {});
  }, [profile.token]); // eslint-disable-line react-hooks/exhaustive-deps

  const refresh = async () => {
    setRefreshing(true);
    await Promise.all([loadWeek(), reloadProfile()]);
    setKey((k) => k + 1);
    setRefreshing(false);
  };

  return (
    <Screen>
      <Header title={`Hola, ${(profile.name ?? '').split(' ')[0]} 👋`} />
      <ScrollView contentContainerStyle={s.content} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={C.accent} />}>
        {isIOSWeb() && !isStandaloneWeb() ? (
          <Card style={{ borderColor: C.accent }}>
            <Text style={s.body}>📲 Instálala como app: toca <Text style={{ fontFamily: FONT[800] }}>Compartir</Text> en Safari → <Text style={{ fontFamily: FONT[800] }}>Agregar a inicio</Text>.</Text>
          </Card>
        ) : null}
        <UpdateBanner />
        <GuideCard nav={nav} />
        <DataAlert profile={profile} nav={nav} />

        <DashboardScreen profile={profile} nav={nav} part="today" refreshKey={key}
          renderWeek={(tiles) => (
            <WeekCard week={week} hasPlan={!!hasPlan} today={today} wk0={wk0} loading={hasPlan === undefined}
              onEdit={setEdit} onAdd={(d) => setEdit({ newDay: d })} nav={nav} extra={tiles} />
          )} />

        <AutoReviewCard profile={profile} nav={nav} />
        <MyChallengesMini profile={profile} nav={nav} refreshKey={key} />
      </ScrollView>
      <SessionEditor profile={profile} target={edit} onClose={() => setEdit(null)} onSaved={() => { loadWeek(); setKey((k) => k + 1); }} />
    </Screen>
  );
}

// Aviso solo si tus entrenos dejaron de llegar (ya configuraste, pero no hay datos nuevos en días)
function DataAlert({ profile, nav }: { profile: Profile; nav: Nav }) {
  const gear = useGear(profile);
  const [done, setDone] = useState(false);
  useEffect(() => { storage.getGuideDone().then(setDone).catch(() => {}); }, []);
  if (!done || !gear) return null;
  const last = profile.last_sync_at ? new Date(profile.last_sync_at).getTime() : 0;
  const days = last ? (Date.now() - last) / 86400000 : Infinity;
  if (days < 3) return null;
  const route = gear.watch === 'garmin' ? 'garmin' : gear.phone === 'iphone' ? 'shortcut' : 'connection';
  return (
    <Pressable onPress={() => { tap(); nav.push({ name: route } as never); }}>
      <Card style={{ borderColor: C.gold }}>
        <Text style={[s.body, { fontFamily: FONT[800] }]}>⚠️ No han llegado datos de tu reloj</Text>
        <Text style={s.dim}>{last ? `Última vez: ${ago(profile.last_sync_at)}.` : 'Todavía no llega nada.'} Toca para revisar la conexión.</Text>
      </Card>
    </Pressable>
  );
}

// Tus retos activos y en qué lugar vas
function MyChallengesMini({ profile, nav, refreshKey }: { profile: Profile; nav: Nav; refreshKey: number }) {
  const [rows, setRows] = useState<{ c: Challenge; me?: { rank: number }; total: number }[] | null>(null);
  useEffect(() => {
    (async () => {
      try {
        const list = (await api.myChallenges(profile.token)).filter((c) => challengeStatus(c.starts_on, c.ends_on).kind !== 'done').slice(0, 4);
        const boards = await Promise.all(list.map((c) => api.board(profile.token, c.code).catch(() => null as Board | null)));
        setRows(list.map((c, i) => ({ c, me: boards[i]?.rows.find((r) => r.is_me), total: boards[i]?.rows.length ?? c.members })));
      } catch { setRows([]); }
    })();
  }, [profile.token, refreshKey]);
  if (!rows) return null;
  return (
    <Card>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
        <Text style={s.h2}>🏆 Mis retos</Text>
        <Pressable onPress={() => { tap(); nav.replace({ name: 'home' }); }}><Text style={{ color: C.accent, fontFamily: FONT[700] }}>Ver todos ›</Text></Pressable>
      </View>
      {rows.length === 0 ? (
        <Pressable onPress={() => { tap(); nav.replace({ name: 'home' }); }}>
          <Text style={s.dim}>No tienes retos activos. Crea uno o únete con un código en la pestaña Retos.</Text>
        </Pressable>
      ) : rows.map(({ c, me, total }) => {
        const st = challengeStatus(c.starts_on, c.ends_on);
        const m = METRICS[c.metric];
        return (
          <Pressable key={c.id} onPress={() => { tap(); nav.push({ name: 'challenge', code: c.code }); }}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, borderTopWidth: 1, borderTopColor: C.line }}>
            <Text style={{ fontSize: 22 }}>{m.icon}</Text>
            <View style={{ flex: 1 }}>
              <Text style={[s.body, { fontFamily: FONT[700] }]} numberOfLines={1}>{c.name}</Text>
              <Text style={s.dim}>{st.kind === 'live' ? m.short : st.text}</Text>
            </View>
            {st.kind === 'live' && me ? (
              <Text style={{ color: me.rank === 1 ? C.gold : C.accent, fontFamily: FONT[900], fontSize: 18 }}>
                {me.rank === 1 ? '🥇 ' : ''}{me.rank}º<Text style={s.dim}> de {total}</Text>
              </Text>
            ) : <Text style={{ color: C.dim, fontSize: 18 }}>›</Text>}
          </Pressable>
        );
      })}
    </Card>
  );
}
