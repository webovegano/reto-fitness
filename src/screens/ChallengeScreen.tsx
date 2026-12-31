import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Modal, Pressable, RefreshControl, ScrollView, View } from 'react-native';
import { api, EMOJIS, type Board, type Emoji, type Profile } from '../api';
import { CumulativeChart } from '../Chart';
import { ago, challengeStatus, dateTime, daysBetween, range } from '../dates';
import { KeyboardScroll } from '../KeyboardScroll';
import { confirm, copy, shareText } from '../platform';
import { shareCard } from '../shareCard';
import { Avatar } from '../art';
import { Button, C, Card, ErrorText, Field, Header, Loading, METRICS, PLAYER_COLORS, Screen, fmtValue, s, sportIcon, Text, FONT, GradientCard, ProgressBar } from '../ui';
import type { Nav } from '../nav';
import { DatePicker } from '../DatePicker';
import { inviteLink } from '../invite';

const MEDALS = ['🥇', '🥈', '🥉'];

export function ChallengeScreen({ code, profile, nav }: { code: string; profile: Profile; nav: Nav }) {
  const [board, setBoard] = useState<Board | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [menu, setMenu] = useState(false);
  const [goalEdit, setGoalEdit] = useState<string | null>(null);
  const [owner, setOwner] = useState(false);
  const [dates, setDates] = useState<{ from: string; to: string; step: 'from' | 'to' } | null>(null);
  useEffect(() => { api.challengeIsOwner(profile.token, code).then(setOwner).catch(() => {}); }, [code, profile.token]);
  const cardRef = useRef<React.ComponentRef<typeof View>>(null);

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
  const isGoal = c.mode === 'goal';
  const st = challengeStatus(c.starts_on, c.ends_on, board.today);
  const rows = board.rows;
  const meIdx = rows.findIndex((r) => r.is_me);
  const me = rows[meIdx];
  // Lo que se compara: % de meta o el total
  const score = (r: (typeof rows)[number]) => (isGoal ? r.pct : r.value);
  const fmtScore = (v: number) => (isGoal ? `${v.toLocaleString('es-MX', { maximumFractionDigits: 0 })}%` : `${fmtValue(v, c.metric)} ${m.unit}`);
  const top = Math.max(isGoal ? 100 : 1, ...rows.map(score));

  let hero = '';
  if (st.kind === 'upcoming') hero = `${st.text}. ¡Calienta motores! 🔥`;
  else if (me && rows.length > 1 && st.kind === 'live') {
    if (meIdx === 0) {
      const gap = score(me) - score(rows[1]);
      hero = gap > 0 ? `Vas 1º 🥇 · ${fmtScore(gap)} arriba de ${rows[1].name}` : `Empatado en 1º con ${rows[1].name}. ¡A moverse!`;
    } else {
      const ahead = rows[meIdx - 1];
      hero = `Vas ${meIdx + 1}º · te faltan ${fmtScore(score(ahead) - score(me))} para pasar a ${ahead.name}`;
    }
  } else if (me && rows.length <= 1 && st.kind !== 'done') hero = 'Invita a alguien para competir 👇';

  const shareMsg = `¡Únete a mi reto "${c.name}" en Reto Fitness! ${m.icon} ${m.short}, ${range(c.starts_on, c.ends_on)}.\n👉 ${inviteLink(c.code)}\nCódigo: ${c.code}`;

  const summaryText = () =>
    [
      `🏁 ${c.name} — resultados`,
      ...rows.slice(0, 3).map((r, i) => `${MEDALS[i]} ${r.name}: ${fmtScore(score(r))}`),
      `Entre todos: ${fmtValue(board.stats.total, c.metric)} ${m.unit} en ${board.stats.workouts} entrenos`,
      board.stats.most_days ? `📅 Más constante: ${board.stats.most_days.name} (${board.stats.most_days.days} días)` : '',
    ].filter(Boolean).join('\n');

  const react = async (activityId: number, emoji: Emoji) => {
    // Respuesta inmediata en pantalla; el servidor confirma los conteos
    setBoard((b) => b && {
      ...b,
      recent: b.recent.map((a) => {
        if (a.id !== activityId) return a;
        const on = a.mine.includes(emoji);
        const n = (a.reactions[emoji] ?? 0) + (on ? -1 : 1);
        return { ...a, mine: on ? a.mine.filter((e) => e !== emoji) : [...a.mine, emoji], reactions: { ...a.reactions, [emoji]: n } };
      }),
    });
    try {
      const counts = await api.react(profile.token, activityId, emoji);
      setBoard((b) => b && { ...b, recent: b.recent.map((a) => (a.id === activityId ? { ...a, reactions: counts } : a)) });
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <Screen>
      <Header
        title={c.name}
        onBack={nav.back}
        right={
          <Pressable onPress={() => setMenu(true)} hitSlop={12} accessibilityLabel="Más opciones">
            <Text style={{ color: C.text, fontSize: 26, lineHeight: 28, paddingHorizontal: 4 }}>⋯</Text>
          </Pressable>
        }
      />
      <ScrollView
        contentContainerStyle={s.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={C.accent} />}
      >
        <Text style={[s.dim, { marginBottom: 12 }]}>
          {m.icon} {m.label}{isGoal ? ' · 🎯 % de meta' : ''} · {range(c.starts_on, c.ends_on)} · {st.text}
        </Text>

        {st.kind === 'done' && rows.length ? (
          <>
            {/* Tarjeta de cierre: se comparte como imagen en Android */}
            <View ref={cardRef} collapsable={false} style={{ backgroundColor: C.bg, borderRadius: 18, marginBottom: 12 }}>
              <View style={{ backgroundColor: C.card, borderRadius: 18, padding: 18, borderWidth: 1, borderColor: C.accent }}>
                <Text style={{ color: C.accent, fontFamily: FONT[800], fontSize: 13, letterSpacing: 1 }}>RETO FITNESS · RESULTADOS</Text>
                <Text style={[s.h1, { fontSize: 22, marginTop: 4 }]}>{c.name}</Text>
                <Text style={[s.dim, { marginBottom: 14 }]}>{m.icon} {m.label} · {range(c.starts_on, c.ends_on)}</Text>
                <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'center', gap: 10, marginBottom: 14 }}>
                  {[1, 0, 2].map((i) => {
                    const r = rows[i];
                    if (!r) return <View key={i} style={{ flex: 1 }} />;
                    const h = i === 0 ? 96 : i === 1 ? 72 : 56;
                    return (
                      <View key={i} style={{ flex: 1, alignItems: 'center' }}>
                        <Text style={{ fontSize: i === 0 ? 34 : 26 }}>{MEDALS[i]}</Text>
                        <Text style={[s.body, { fontFamily: FONT[800], textAlign: 'center' }]} numberOfLines={1}>{r.name}</Text>
                        <Text style={[s.dim, { marginBottom: 4 }]}>{fmtScore(score(r))}</Text>
                        <View style={{ height: h, alignSelf: 'stretch', borderTopLeftRadius: 8, borderTopRightRadius: 8, backgroundColor: i === 0 ? C.accent : C.card2 }} />
                      </View>
                    );
                  })}
                </View>
                <Text style={s.body}>
                  Entre todos: <Text style={{ fontFamily: FONT[800] }}>{fmtValue(board.stats.total, c.metric)} {m.unit}</Text> en {board.stats.workouts} entrenos ({Math.round(board.stats.minutes / 60)} h)
                </Text>
                {board.stats.best ? (
                  <Text style={[s.dim, { marginTop: 4 }]}>
                    💥 Mejor entreno: {board.stats.best.name} con {fmtValue(board.stats.best.value, c.metric)} {m.unit}
                  </Text>
                ) : null}
                {board.stats.most_days ? (
                  <Text style={[s.dim, { marginTop: 2 }]}>📅 Más constante: {board.stats.most_days.name} ({board.stats.most_days.days} días)</Text>
                ) : null}
              </View>
            </View>
            <Button title="Compartir resultados" onPress={() => shareCard(cardRef, summaryText())} style={{ marginBottom: 12 }} />
          </>
        ) : null}

        {hero ? (
          <GradientCard>
            <Text style={{ color: C.accentText, fontSize: 19, fontFamily: FONT[800] }}>{hero}</Text>
            {me ? (
              <Text style={{ color: C.accentText, marginTop: 4, fontFamily: FONT[600] }}>
                Tú: {fmtValue(me.value, c.metric)} {m.unit}{isGoal && me.goal ? ` de ${fmtValue(me.goal, c.metric)} (${Math.round(me.pct)}%)` : ''}
              </Text>
            ) : null}
          </GradientCard>
        ) : null}

        {isGoal && me && !me.goal ? (
          <Card style={{ borderColor: C.gold }}>
            <Text style={s.body}>Te falta poner tu meta para este reto.</Text>
            <Button title="Poner mi meta" onPress={() => setGoalEdit('')} style={{ marginTop: 10 }} />
          </Card>
        ) : null}

        <Card>
          <Text style={s.h2}>Ranking</Text>
          {rows.map((r, i) => (
            <View key={r.player_id} style={{ paddingVertical: 10, borderTopWidth: i ? 1 : 0, borderTopColor: C.line }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <Text style={{ width: 26, fontSize: i < 3 ? 20 : 15, color: C.dim, textAlign: 'center', fontFamily: FONT[700] }}>
                  {i < 3 && score(r) > 0 ? MEDALS[i] : `${i + 1}`}
                </Text>
                <Avatar name={r.name} color={PLAYER_COLORS[i % PLAYER_COLORS.length]} size={32} />
                <View style={{ flex: 1 }}>
                  <Text style={[s.body, { fontFamily: r.is_me ? FONT[800] : FONT[600] }]}>
                    {r.name}{r.is_me ? ' (tú)' : ''}
                  </Text>
                  <Text style={s.dim}>
                    {isGoal
                      ? `${fmtValue(r.value, c.metric)} de ${r.goal ? fmtValue(r.goal, c.metric) : '—'} ${m.unit}`
                      : `${r.activities} entreno${r.activities === 1 ? '' : 's'}`} · sincronizó {ago(r.last_sync_at)}
                  </Text>
                </View>
                <Text style={[s.body, { fontFamily: FONT[800], fontSize: 17 }]}>
                  {r.estimated ? '≈' : ''}{isGoal ? `${Math.round(r.pct)}%` : fmtValue(r.value, c.metric)}{' '}
                  {isGoal ? null : <Text style={s.unit}>{m.unit}</Text>}
                </Text>
              </View>
              <ProgressBar
                pct={Math.max(2, (score(r) / top) * 100)}
                color={PLAYER_COLORS[i % PLAYER_COLORS.length]}
                height={6}
                style={{ marginTop: 8, marginLeft: 68 }}
              />
            </View>
          ))}
          {rows.some((r) => r.estimated) ? (
            <Text style={[s.hint, { marginTop: 8 }]}>≈ esfuerzo estimado: su reloj no mandó el ritmo cardíaco completo.</Text>
          ) : null}
          <Text style={[s.hint, { marginTop: 8 }]}>{m.help}</Text>
        </Card>

        {st.kind !== 'upcoming' && !isGoal ? (
          <Card>
            <Text style={s.h2}>Acumulado por día</Text>
            <CumulativeChart board={board} />
          </Card>
        ) : null}

        {board.recent.length ? (
          <Card>
            <Text style={s.h2}>Últimos entrenos</Text>
            {board.recent.map((a, i) => (
              <View key={a.id} style={{ paddingVertical: 10, borderTopWidth: i ? 1 : 0, borderTopColor: C.line }}>
                <Pressable onPress={() => nav.push({ name: 'activity', id: a.id })} style={{ flexDirection: 'row', gap: 10 }}>
                  <Text style={{ fontSize: 20 }}>{sportIcon(a.sport)}</Text>
                  <View style={{ flex: 1 }}>
                    <Text style={s.body}>
                      <Text style={{ fontFamily: FONT[700] }}>{a.name}</Text> · {Math.round(a.duration_min)} min
                      {a.distance_km > 0 ? ` · ${Number(a.distance_km).toFixed(1)} km` : ''}
                    </Text>
                    <Text style={s.dim}>{dateTime(a.started_at)}</Text>
                  </View>
                  {a.value > 0 ? <Text style={[s.body, { color: C.accent, fontFamily: FONT[800] }]}>+{fmtValue(a.value, c.metric)}</Text> : null}
                </Pressable>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8, marginLeft: 30 }}>
                  {EMOJIS.map((e) => {
                    const n = a.reactions[e] ?? 0;
                    const mine = a.mine.includes(e);
                    if (a.is_me && n === 0) return null; // en tus propios entrenos solo se ven las que te dieron
                    return (
                      <Pressable
                        key={e}
                        disabled={a.is_me}
                        onPress={() => react(a.id, e)}
                        style={{
                          flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 9, paddingVertical: 4,
                          borderRadius: 999, borderWidth: 1,
                          borderColor: mine ? C.accent : C.line, backgroundColor: mine ? 'rgba(198,244,50,0.15)' : C.card2,
                        }}
                      >
                        <Text style={{ fontSize: 15 }}>{e}</Text>
                        {n > 0 ? <Text style={{ color: C.text, fontSize: 12, fontFamily: FONT[700] }}>{n}</Text> : null}
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            ))}
          </Card>
        ) : null}

        <Card>
          <Text style={s.h2}>Invita a tu gente</Text>
          <Pressable onPress={() => copy(c.code, 'Código copiado')}>
            <Text style={{ color: C.accent, fontSize: 34, lineHeight: 44, fontFamily: FONT[900], letterSpacing: 6, textAlign: 'center', marginVertical: 8 }}>
              {c.code}
            </Text>
          </Pressable>
          <Text style={[s.dim, { textAlign: 'center', marginBottom: 12 }]}>
            Que abran la app → Unirme. Toca el código para copiarlo.
          </Text>
          <Button title="Compartir por WhatsApp" onPress={() => shareText(shareMsg)} />
        </Card>
        <ErrorText>{error}</ErrorText>
      </ScrollView>

      {/* Menú ⋯ */}
      <Modal visible={menu} transparent animationType="fade" onRequestClose={() => setMenu(false)}>
        <Pressable style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.5)' }} onPress={() => setMenu(false)}>
          <View style={{ position: 'absolute', right: 16, top: 90, backgroundColor: C.card, borderRadius: 14, borderWidth: 1, borderColor: C.line, minWidth: 220, overflow: 'hidden' }}>
            {isGoal && me ? (
              <MenuItem
                label="🎯 Cambiar mi meta"
                onPress={() => {
                  setMenu(false);
                  setGoalEdit(me.goal ? String(me.goal) : '');
                }}
              />
            ) : null}
            {owner ? (
              <MenuItem label="📅 Cambiar fechas" onPress={() => { setMenu(false); setDates({ from: c.starts_on, to: c.ends_on, step: 'from' }); }} />
            ) : null}
            <MenuItem label="🔗 Copiar código" onPress={() => { setMenu(false); copy(c.code, 'Código copiado'); }} />
            <MenuItem
              label="🚪 Salirme del reto"
              danger
              onPress={async () => {
                setMenu(false);
                if (!(await confirm('¿Salirte del reto?', 'Puedes volver a entrar con el código.', 'Salirme'))) return;
                try {
                  await api.leaveChallenge(profile.token, c.code);
                  nav.back();
                } catch (e) {
                  setError((e as Error).message);
                }
              }}
            />
          </View>
        </Pressable>
      </Modal>

      {/* Cambiar fechas (solo quien creó el reto) */}
      <Modal visible={dates !== null} transparent animationType="slide" onRequestClose={() => setDates(null)}>
        <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'flex-end' }}>
          {dates ? (
            <ScrollView style={{ maxHeight: '92%' }} contentContainerStyle={{ backgroundColor: C.card, borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 20, paddingBottom: 36 }}>
              <Text style={s.h2}>Fechas de «{c.name}»</Text>
              <View style={{ flexDirection: 'row', gap: 10, marginBottom: 12 }}>
                {(['from', 'to'] as const).map((k) => (
                  <Pressable key={k} style={{ flex: 1 }} onPress={() => setDates({ ...dates, step: k })}>
                    <View style={{ borderRadius: 12, borderWidth: 1.5, borderColor: dates.step === k ? C.accent : C.line, padding: 10 }}>
                      <Text style={s.dim}>{k === 'from' ? 'Empieza' : 'Termina'}</Text>
                      <Text style={[s.body, { fontFamily: FONT[800] }]}>{range(dates[k], dates[k]).split(' – ')[0]}</Text>
                    </View>
                  </Pressable>
                ))}
              </View>
              {dates.step === 'from' ? (
                <DatePicker inline value={dates.from} onChange={(d) => setDates({ from: d, to: dates.to < d ? d : dates.to, step: 'to' })} />
              ) : (
                <DatePicker inline value={dates.to} onChange={(d) => setDates({ ...dates, to: d })} min={dates.from} rangeFrom={dates.from} />
              )}
              <Text style={[s.body, { marginBottom: 12 }]}>📅 {range(dates.from, dates.to)} ({daysBetween(dates.from, dates.to) + 1} días)</Text>
              <Text style={[s.hint, { marginBottom: 12 }]}>Todos los del reto ven el cambio y la tabla se recalcula con los entrenos de esas fechas.</Text>
              <Button
                title="Guardar fechas"
                onPress={async () => {
                  try {
                    await api.updateChallengeDates(profile.token, c.code, dates.from, dates.to);
                    setDates(null);
                    load();
                  } catch (e) {
                    setError((e as Error).message);
                    setDates(null);
                  }
                }}
              />
              <Button title="Cancelar" kind="ghost" onPress={() => setDates(null)} style={{ marginTop: 10 }} />
            </ScrollView>
          ) : null}
        </View>
      </Modal>

      {/* Editar meta */}
      <Modal visible={goalEdit !== null} transparent animationType="slide" onRequestClose={() => setGoalEdit(null)}>
        <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.6)' }}>
          <KeyboardScroll contentContainerStyle={{ flexGrow: 1, justifyContent: 'flex-end' }}>
            <View style={{ backgroundColor: C.card, borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 20, paddingBottom: 36 }}>
              <Text style={s.h2}>Tu meta para «{c.name}»</Text>
              <Field
                label={`Meta (${m.unit})`}
                value={goalEdit ?? ''}
                onChangeText={setGoalEdit}
                keyboardType="decimal-pad"
                maxLength={7}
                autoFocus
              />
              <Button
                title="Guardar meta"
                onPress={async () => {
                  const g = Number((goalEdit ?? '').replace(',', '.'));
                  if (!(g > 0)) return;
                  try {
                    await api.setGoal(profile.token, c.code, g);
                    setGoalEdit(null);
                    load();
                  } catch (e) {
                    setError((e as Error).message);
                  }
                }}
              />
              <Button title="Cancelar" kind="ghost" onPress={() => setGoalEdit(null)} style={{ marginTop: 10 }} />
            </View>
          </KeyboardScroll>
        </View>
      </Modal>
    </Screen>
  );
}

function MenuItem({ label, onPress, danger }: { label: string; onPress: () => void; danger?: boolean }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [{ paddingVertical: 14, paddingHorizontal: 16 }, pressed && { backgroundColor: C.card2 }]}>
      <Text style={{ color: danger ? C.danger : C.text, fontSize: 15, fontFamily: FONT[600] }}>{label}</Text>
    </Pressable>
  );
}
