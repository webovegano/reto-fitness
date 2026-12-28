import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { api, type Board, type Profile } from '../api';
import { CumulativeChart } from '../Chart';
import { ago, challengeStatus, dateTime, range } from '../dates';
import { confirm, copy, shareText } from '../platform';
import { Button, C, Card, ErrorText, Header, Loading, METRICS, PLAYER_COLORS, Screen, fmtValue, s } from '../ui';
import type { Nav } from '../nav';

const MEDALS = ['🥇', '🥈', '🥉'];
const SPORT_ICON = { run: '🏃', bike: '🚴', other: '🏋️' } as const;

export function ChallengeScreen({ code, profile, nav }: { code: string; profile: Profile; nav: Nav }) {
  const [board, setBoard] = useState<Board | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      setBoard(await api.board(profile.token, code));
    } catch (e) {
      setError((e as Error).message);
    }
  }, [code, profile.token]);

  useEffect(() => {
    load();
  }, [load]);

  const refresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  if (!board) {
    return (
      <Screen>
        <Header title="Reto" onBack={nav.back} />
        <View style={s.content}>
          <ErrorText>{error}</ErrorText>
          {!error ? <Loading /> : <Button title="Reintentar" onPress={load} />}
        </View>
      </Screen>
    );
  }

  const c = board.challenge;
  const m = METRICS[c.metric];
  const st = challengeStatus(c.starts_on, c.ends_on, board.today);
  const leader = board.rows[0];
  const meIdx = board.rows.findIndex((r) => r.is_me);
  const me = board.rows[meIdx];
  const top = Math.max(1, leader?.value ?? 1);

  let hero = '';
  if (st.kind === 'upcoming') hero = `${st.text}. ¡Calienta motores! 🔥`;
  else if (me && board.rows.length > 1) {
    if (meIdx === 0) {
      const second = board.rows[1];
      const gap = me.value - second.value;
      hero = st.kind === 'done'
        ? `¡Ganaste! 🏆 Por ${fmtValue(gap, c.metric)} ${m.unit}`
        : gap > 0
          ? `Vas 1º 🥇 · ${fmtValue(gap, c.metric)} ${m.unit} arriba de ${second.name}`
          : `Empatado en 1º con ${second.name}. ¡A moverse!`;
    } else {
      const ahead = board.rows[meIdx - 1];
      const gap = ahead.value - me.value;
      hero = st.kind === 'done'
        ? `Quedaste ${meIdx + 1}º. ¡La revancha!`
        : `Vas ${meIdx + 1}º · te faltan ${fmtValue(gap, c.metric)} ${m.unit} para pasar a ${ahead.name}`;
    }
  } else if (me) hero = 'Invita a alguien para competir 👇';

  const shareMsg = `¡Únete a mi reto "${c.name}" en Reto Fitness! ${m.icon} ${m.short}, ${range(c.starts_on, c.ends_on)}.\nCódigo: ${c.code}`;

  return (
    <Screen>
      <Header title={c.name} onBack={nav.back} />
      <ScrollView
        contentContainerStyle={s.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={C.accent} />}
      >
        <Text style={[s.dim, { marginBottom: 12 }]}>
          {m.icon} {m.label} · {range(c.starts_on, c.ends_on)} · {st.text}
        </Text>

        {hero ? (
          <Card style={{ backgroundColor: C.accent, borderColor: C.accent }}>
            <Text style={{ color: C.accentText, fontSize: 18, fontWeight: '800' }}>{hero}</Text>
            {me ? (
              <Text style={{ color: C.accentText, marginTop: 4, fontWeight: '600' }}>
                Tú: {fmtValue(me.value, c.metric)} {m.unit}
              </Text>
            ) : null}
          </Card>
        ) : null}

        <Card>
          <Text style={s.h2}>Ranking</Text>
          {board.rows.map((r, i) => (
            <View key={r.player_id} style={{ paddingVertical: 10, borderTopWidth: i ? 1 : 0, borderTopColor: C.line }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <Text style={{ width: 28, fontSize: i < 3 ? 22 : 15, color: C.dim, textAlign: 'center', fontWeight: '700' }}>
                  {i < 3 && r.value > 0 ? MEDALS[i] : `${i + 1}`}
                </Text>
                <View style={{ flex: 1 }}>
                  <Text style={[s.body, { fontWeight: r.is_me ? '800' : '600' }]}>
                    {r.name}{r.is_me ? ' (tú)' : ''}
                  </Text>
                  <Text style={s.dim}>
                    {r.activities} entreno{r.activities === 1 ? '' : 's'} · sincronizó {ago(r.last_sync_at)}
                  </Text>
                </View>
                <Text style={[s.body, { fontWeight: '800', fontSize: 17 }]}>
                  {r.estimated ? '≈' : ''}{fmtValue(r.value, c.metric)} <Text style={s.dim}>{m.unit}</Text>
                </Text>
              </View>
              <View style={{ height: 6, backgroundColor: C.card2, borderRadius: 3, marginTop: 8, marginLeft: 38 }}>
                <View
                  style={{
                    height: 6, borderRadius: 3, width: `${Math.max(2, (r.value / top) * 100)}%`,
                    backgroundColor: PLAYER_COLORS[i % PLAYER_COLORS.length],
                  }}
                />
              </View>
            </View>
          ))}
          {board.rows.some((r) => r.estimated) ? (
            <Text style={[s.hint, { marginTop: 8 }]}>≈ esfuerzo estimado: su reloj no mandó el ritmo cardíaco completo.</Text>
          ) : null}
          <Text style={[s.hint, { marginTop: 8 }]}>{m.help}</Text>
        </Card>

        {st.kind !== 'upcoming' ? (
          <Card>
            <Text style={s.h2}>Acumulado por día</Text>
            <CumulativeChart board={board} />
          </Card>
        ) : null}

        <Card>
          <Text style={s.h2}>Invita a tu gente</Text>
          <Pressable onPress={() => copy(c.code, 'Código copiado')}>
            <Text style={{ color: C.accent, fontSize: 34, fontWeight: '900', letterSpacing: 6, textAlign: 'center', marginVertical: 8 }}>
              {c.code}
            </Text>
          </Pressable>
          <Text style={[s.dim, { textAlign: 'center', marginBottom: 12 }]}>
            Que abran la app → Unirme con código. Toca el código para copiarlo.
          </Text>
          <Button title="Compartir por WhatsApp" onPress={() => shareText(shareMsg)} />
        </Card>

        {board.recent.length ? (
          <Card>
            <Text style={s.h2}>Últimos entrenos</Text>
            {board.recent.map((a, i) => (
              <View key={i} style={{ flexDirection: 'row', gap: 10, paddingVertical: 8, borderTopWidth: i ? 1 : 0, borderTopColor: C.line }}>
                <Text style={{ fontSize: 20 }}>{SPORT_ICON[a.sport]}</Text>
                <View style={{ flex: 1 }}>
                  <Text style={s.body}>
                    <Text style={{ fontWeight: '700' }}>{a.name}</Text> · {Math.round(a.duration_min)} min
                    {a.distance_km > 0 ? ` · ${Number(a.distance_km).toFixed(1)} km` : ''}
                  </Text>
                  <Text style={s.dim}>{dateTime(a.started_at)}</Text>
                </View>
                <Text style={[s.body, { color: C.accent, fontWeight: '800' }]}>+{fmtValue(a.value, c.metric)}</Text>
              </View>
            ))}
          </Card>
        ) : null}

        <Button
          title="Salirme del reto"
          kind="danger"
          style={{ marginTop: 8 }}
          onPress={async () => {
            if (!(await confirm('¿Salirte del reto?', 'Puedes volver a entrar con el código.', 'Salirme'))) return;
            try {
              await api.leaveChallenge(profile.token, c.code);
              nav.back();
            } catch (e) {
              setError((e as Error).message);
            }
          }}
        />
        <ErrorText>{error}</ErrorText>
      </ScrollView>
    </Screen>
  );
}
