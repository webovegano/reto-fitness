import React, { useCallback, useEffect, useState } from 'react';
import { Modal, Pressable, RefreshControl, ScrollView, View , Platform } from 'react-native';
import Svg, { Polyline } from 'react-native-svg';
import { api, type Achievements, type Dashboard, type GoalMetric, type Profile } from '../api';
import { BADGES } from '../achievements';
import { Badge, Confetti, EmptyState } from '../art';
import { success } from '../haptics';
import { storage } from '../storage';
import { RouteThumb } from '../RouteMap';
import { HealthPrompt } from './HealthPrompt';
import { dateTime, shortDate } from '../dates';
import { KeyboardScroll } from '../KeyboardScroll';
import { Button, C, Card, Chips, ErrorText, Field, GOALS, Header, Loading, Screen, fmtNum, s, sportIcon, sportLabel, Text, FONT, GradientCard, ProgressBar, Ring } from '../ui';
import type { Nav } from '../nav';

const GOAL_KEYS = Object.keys(GOALS) as GoalMetric[];
const dec = (m: GoalMetric) => (m.endsWith('_km') ? 1 : 0);

function Delta({ now, prev }: { now: number; prev: number }) {
  if (!prev && !now) return null;
  if (!prev) return <Text style={{ color: C.accent, fontSize: 12, fontFamily: FONT[700] }}>nuevo</Text>;
  const pct = Math.round(((now - prev) / prev) * 100);
  const up = pct >= 0;
  return (
    <Text style={{ color: up ? C.accent : C.danger, fontSize: 12, fontFamily: FONT[700] }}>
      {up ? '↑' : '↓'} {Math.abs(pct)}%
    </Text>
  );
}

function Tile({ icon, label, value, unit, delta }: { icon: string; label: string; value: string; unit?: string; delta?: React.ReactNode }) {
  return (
    <View style={{ width: '48%', backgroundColor: C.card2, borderRadius: 12, padding: 12, marginBottom: 10 }}>
      <Text style={s.dim}>{icon} {label}</Text>
      <Text style={{ color: C.text, fontSize: 22, lineHeight: 30, fontFamily: FONT[800], marginTop: 2 }}>
        {value} {unit ? <Text style={[s.unit, { fontSize: 13 }]}>{unit}</Text> : null}
      </Text>
      {delta}
    </View>
  );
}

function Spark({ values, color = C.accent, w = 120, h = 34 }: { values: (number | null)[]; color?: string; w?: number; h?: number }) {
  const pts = values.map((v, i) => [i, v] as const).filter((p): p is readonly [number, number] => p[1] !== null);
  if (pts.length < 2) return null;
  const ys = pts.map((p) => p[1]);
  const min = Math.min(...ys);
  const max = Math.max(...ys);
  const x = (i: number) => (i / Math.max(1, values.length - 1)) * (w - 4) + 2;
  const y = (v: number) => h - 3 - ((v - min) / (max - min || 1)) * (h - 6);
  return (
    <Svg width={w} height={h}>
      <Polyline points={pts.map(([i, v]) => `${x(i)},${y(v)}`).join(' ')} fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" />
    </Svg>
  );
}

// part='progress' = pestaña Mi avance. part='today' = la parte de Hoy, Esta semana y Metas que va en Home.
export function DashboardScreen({ profile, nav, part = 'progress', renderWeek, refreshKey }: {
  profile: Profile; nav: Nav; part?: 'today' | 'progress'; renderWeek?: (tiles: React.ReactNode) => React.ReactNode; refreshKey?: number;
}) {
  const [d, setD] = useState<Dashboard | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [trend, setTrend] = useState<GoalMetric>('effort');
  const [editing, setEditing] = useState<Record<string, string> | null>(null);
  const [ach, setAch] = useState<Achievements | null>(null);
  const [party, setParty] = useState(false);
  const [badgeInfo, setBadgeInfo] = useState<string | null>(null);
  const [garminDirect, setGarminDirect] = useState(false);
  useEffect(() => { storage.getGarminDirect().then(setGarminDirect).catch(() => {}); }, []);

  const load = useCallback(async () => {
    setError(null);
    try {
      const dash = await api.dashboard(profile.token, 12);
      setD(dash);
      api.achievements(profile.token).then(setAch).catch(() => {});
      // ¿Cumpliste una meta nueva esta semana? → confeti (una vez por meta por semana)
      for (const k of Object.keys(dash.goals) as GoalMetric[]) {
        const key = `${dash.week_start}:${k}`;
        if (Number(dash.week[k] ?? 0) >= Number(dash.goals[k]) && !(await storage.wasCelebrated(key))) {
          await storage.markCelebrated(key);
          setParty(true);
          success();
          break;
        }
      }
    } catch (e) {
      setError((e as Error).message);
    }
  }, [profile.token]);
  useEffect(() => {
    load();
  }, [load, refreshKey]);

  if (!d && part === 'today') return null;
  if (!d) {
    return (
      <Screen>
        <Header title="Mi avance" onBack={nav.canGoBack ? nav.back : undefined} />
        <View style={s.content}>
          <ErrorText>{error}</ErrorText>
          {!error ? <Loading /> : <Button title="Reintentar" onPress={load} />}
        </View>
      </Screen>
    );
  }

  const w = d.week;
  const pw = d.prev_week;
  const goals = GOAL_KEYS.filter((k) => d.goals[k]);
  const burnActive = Number(d.day.active_kcal ?? 0);
  const burnRest = Number(d.day.resting_kcal ?? 0);
  const weekVals = d.weeks.map((x) => Number(x[trend] ?? 0));
  const weekMax = Math.max(1, ...weekVals);
  const h = d.health;
  const hasHealth = (k: keyof (typeof h)[number]) => h.some((x) => x[k] !== null && x[k] !== undefined);
  const pace = (minPerKm: number) => `${Math.floor(minPerKm)}:${String(Math.round((minPerKm % 1) * 60)).padStart(2, '0')}`;
  const sleepTxt = (m: number | null) => {
    if (!m) return '—';
    const r = Math.round(m);
    return `${Math.floor(r / 60)} h ${r % 60} min`;
  };

  const goalsModal = (
      <Modal visible={editing !== null} transparent animationType="slide" onRequestClose={() => setEditing(null)}>
        <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.6)' }}>
          <KeyboardScroll contentContainerStyle={{ flexGrow: 1, justifyContent: 'flex-end' }}>
            <View style={{ backgroundColor: C.card, borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 20, paddingBottom: 36 }}>
              <Text style={s.h2}>Metas semanales</Text>
              <Text style={[s.dim, { marginBottom: 12 }]}>Deja vacío lo que no quieras medir. Cuentan de lunes a domingo.</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' }}>
                {GOAL_KEYS.map((k) => (
                  <View key={k} style={{ width: '48%' }}>
                    <Field
                      label={`${GOALS[k].icon} ${GOALS[k].label}${GOALS[k].unit ? ` (${GOALS[k].unit})` : ''}`}
                      value={editing?.[k] ?? ''}
                      onChangeText={(t) => setEditing((e) => ({ ...(e ?? {}), [k]: t }))}
                      keyboardType="decimal-pad"
                      placeholder={`ej. ${GOALS[k].step * (k === 'workouts' ? 3 : 2)}`}
                      maxLength={7}
                    />
                  </View>
                ))}
              </View>
              <Button
                title="Guardar metas"
                onPress={async () => {
                  const body = Object.fromEntries(
                    GOAL_KEYS.map((k) => [k, Number((editing?.[k] ?? '').replace(',', '.')) || null]),
                  ) as Partial<Record<GoalMetric, number | null>>;
                  try {
                    await api.setMyGoals(profile.token, body);
                    setEditing(null);
                    load();
                  } catch (e) {
                    setError((e as Error).message);
                  }
                }}
              />
              <Button title="Cancelar" kind="ghost" onPress={() => setEditing(null)} style={{ marginTop: 10 }} />
            </View>
          </KeyboardScroll>
        </View>
      </Modal>
  );
  const editGoalsBtn = (
          <Button
            title={goals.length ? 'Editar metas' : 'Poner metas'}
            kind="ghost"
            onPress={() => setEditing(Object.fromEntries(GOAL_KEYS.map((k) => [k, d.goals[k] ? String(d.goals[k]) : ''])))}
          />
  );
  const hoyEl = (
    <>
        {/* Hoy */}
        <GradientCard colors={['#1D2716', '#171B22']}>
          <Text style={s.h2}>Hoy</Text>
          <Text style={s.dim}>🔥 Quema total del día</Text>
          <Text style={{ color: C.text, fontSize: 34, lineHeight: 44, fontFamily: FONT[900], marginTop: 2 }}>
            {burnActive + burnRest ? fmtNum(burnActive + burnRest) : '—'} <Text style={[s.unit, { fontSize: 15 }]}>kcal</Text>
          </Text>
          {burnActive + burnRest > 0 ? (
            <>
              <View style={{ flexDirection: 'row', height: 12, borderRadius: 6, overflow: 'hidden', marginTop: 8, backgroundColor: C.card2 }}>
                <View style={{ flex: burnActive || 0.0001, backgroundColor: C.accent }} />
                <View style={{ flex: burnRest || 0.0001, backgroundColor: C.blue }} />
              </View>
              <Text style={[s.dim, { marginTop: 6 }]}>
                <Text style={{ color: C.accent }}>■</Text> Activas {fmtNum(burnActive)} · <Text style={{ color: '#5CC8FF' }}>■</Text> En reposo {fmtNum(burnRest)}
              </Text>
            </>
          ) : (
            <Text style={s.hint}>Se llena al sincronizar tu reloj.</Text>
          )}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', marginTop: 12 }}>
            <Tile icon="👟" label="Pasos" value={fmtNum(d.day.steps)} />
            <Tile icon="❤️" label="FC en reposo" value={fmtNum(d.day.resting_hr)} unit="lpm" />
            {d.day.sleep_min ? <Tile icon="😴" label="Sueño" value={sleepTxt(d.day.sleep_min)} /> : null}
            {d.day.hrv_ms ? <Tile icon="📈" label="HRV" value={fmtNum(d.day.hrv_ms)} unit="ms" /> : null}
          </View>
        </GradientCard>

    </>
  );
  const metasEl = (
    <>
        {/* Metas */}
        <Card>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
            <Text style={[s.h2, { marginBottom: 0 }]}>Metas de la semana</Text>
            {d.streak > 0 ? <Text style={{ color: C.gold, fontFamily: FONT[800] }}>🔥 {d.streak} sem. seguidas</Text> : null}
          </View>
          {goals.length === 0 ? (
            <EmptyState art="chart" title="Ponte metas" text="Entrenos, minutos, km o pasos por semana. Ve tu avance en anillos y arma tu racha." />
          ) : (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-around', marginBottom: 6 }}>
              {goals.map((k, i) => {
                const target = Number(d.goals[k]);
                const val = Number(w[k] ?? 0);
                const pct = (val / target) * 100;
                const color = [C.accent, C.blue, C.pink, C.gold][i % 4];
                return (
                  <View key={k} style={{ width: '48%', alignItems: 'center', marginBottom: 14 }}>
                    <Ring pct={pct} size={96} stroke={11} color={color}>
                      <Text style={{ fontSize: 20 }}>{pct >= 100 ? '✅' : GOALS[k].icon}</Text>
                      <Text style={{ color: C.text, fontFamily: FONT[800], fontSize: 15 }}>{Math.min(999, Math.round(pct))}%</Text>
                    </Ring>
                    <Text style={[s.body, { fontFamily: FONT[600], marginTop: 6 }]}>{GOALS[k].label}</Text>
                    <Text style={s.dim}>
                      {fmtNum(val, dec(k))} / {fmtNum(target, dec(k))} {GOALS[k].unit}
                    </Text>
                  </View>
                );
              })}
            </View>
          )}
          {editGoalsBtn}
        </Card>

    </>
  );
  const weekTiles = (
    <>
      <Text style={[s.hint, { marginBottom: 8 }]}>Desde el lunes · comparado con el mismo tramo de la semana pasada</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' }}>
            <Tile icon="✅" label="Entrenos" value={fmtNum(w.workouts)} delta={<Delta now={w.workouts} prev={pw.workouts} />} />
            <Tile icon="⏱️" label="Minutos" value={fmtNum(w.active_min)} delta={<Delta now={w.active_min} prev={pw.active_min} />} />
            <Tile icon="💪" label="Esfuerzo" value={fmtNum(w.effort)} unit="pts" delta={<Delta now={w.effort} prev={pw.effort} />} />
            <Tile icon="🔥" label="Kcal activas" value={fmtNum(w.calories)} delta={<Delta now={w.calories} prev={pw.calories} />} />
            {w.run_km || pw.run_km ? <Tile icon="🏃" label="Corriendo" value={fmtNum(w.run_km, 1)} unit="km" delta={<Delta now={w.run_km} prev={pw.run_km} />} /> : null}
            {w.bike_km || pw.bike_km ? <Tile icon="🚴" label="Bici" value={fmtNum(w.bike_km, 1)} unit="km" delta={<Delta now={w.bike_km} prev={pw.bike_km} />} /> : null}
            {w.walk_km || pw.walk_km ? <Tile icon="🚶" label="Caminando" value={fmtNum(w.walk_km, 1)} unit="km" delta={<Delta now={w.walk_km} prev={pw.walk_km} />} /> : null}
            {w.steps || pw.steps ? <Tile icon="👟" label="Pasos" value={fmtNum(w.steps)} delta={<Delta now={w.steps} prev={pw.steps} />} /> : null}
          </View>
    </>
  );
  const extras = (
    <>
      {party ? <Confetti onDone={() => setParty(false)} /> : null}
      {goalsModal}
    </>
  );
  if (part === 'today') {
    return (
      <>
        {hoyEl}
        {renderWeek ? renderWeek(weekTiles) : null}
        {metasEl}
        {extras}
      </>
    );
  }

  return (
    <Screen>
      <Header title="Mi avance" onBack={nav.canGoBack ? nav.back : undefined} />
      <ScrollView
        contentContainerStyle={s.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }} tintColor={C.accent} />}
      >
        <HealthPrompt />

        {/* Metas semanales: se ven en Home; aquí se editan */}
        <Card>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <Text style={[s.h2, { marginBottom: 0 }]}>🎯 Metas semanales</Text>
            {d.streak > 0 ? <Text style={{ color: C.gold, fontFamily: FONT[800] }}>🔥 {d.streak} sem.</Text> : null}
          </View>
          <Text style={[s.dim, { marginTop: 4 }]}>{goals.length ? `${goals.length} meta${goals.length === 1 ? '' : 's'} activa${goals.length === 1 ? '' : 's'} · su avance sale en Home` : 'Entrenos, minutos, km o pasos por semana.'}</Text>
          {editGoalsBtn}
        </Card>

        {/* Tendencia */}
        <Card>
          <Text style={s.h2}>Últimas 12 semanas</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 4 }}>
            <Chips
              value={trend}
              onChange={setTrend}
              options={(['effort', 'active_min', 'workouts', 'calories', 'run_km', 'bike_km', 'walk_km', 'steps'] as GoalMetric[]).map((k) => ({ value: k, label: `${GOALS[k].icon} ${GOALS[k].label}` }))}
            />
          </ScrollView>
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', height: 120, gap: 4 }}>
            {weekVals.map((v, i) => {
              const isNow = i === weekVals.length - 1;
              const goal = d.goals[trend];
              return (
                <View key={i} style={{ flex: 1, alignItems: 'center', justifyContent: 'flex-end', height: '100%' }}>
                  <View
                    style={{
                      width: '100%', borderRadius: 4, height: `${Math.max(2, (v / weekMax) * 100)}%`,
                      backgroundColor: goal && v >= goal ? C.accent : isNow ? C.gold : '#3A4352',
                    }}
                  />
                </View>
              );
            })}
          </View>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 6 }}>
            <Text style={s.hint}>{shortDate(d.weeks[0].week)}</Text>
            <Text style={s.hint}>
              Máx {fmtNum(weekMax, dec(trend))} {GOALS[trend].unit} · esta semana {fmtNum(weekVals[weekVals.length - 1], dec(trend))}
            </Text>
          </View>
          {d.goals[trend] ? <Text style={[s.hint, { marginTop: 4 }]}>Verde = semana en que cumpliste tu meta.</Text> : null}
        </Card>

        {/* Salud */}
        {(['steps', 'sleep_min', 'hrv_ms', 'resting_hr', 'stress_avg', 'bb_max', 'intensity_min'] as const).some((k) => hasHealth(k)) || d.latest.weight_kg || d.latest.vo2max ? (
          <Card>
            <Text style={s.h2}>Salud · 30 días</Text>
            {[
              { k: 'steps' as const, label: '👟 Pasos', fmt: (v: number) => fmtNum(v) },
              { k: 'sleep_min' as const, label: '😴 Sueño', fmt: (v: number) => sleepTxt(v) },
              { k: 'hrv_ms' as const, label: '📈 HRV', fmt: (v: number) => `${fmtNum(v)} ms` },
              { k: 'resting_hr' as const, label: '❤️ FC en reposo', fmt: (v: number) => `${fmtNum(v)} lpm` },
              { k: 'intensity_min' as const, label: '🔥 Minutos de intensidad', fmt: (v: number) => `${fmtNum(v)} min` },
              { k: 'bb_max' as const, label: '🔋 Body Battery (máx. del día)', fmt: (v: number) => fmtNum(v) },
              { k: 'stress_avg' as const, label: '🧘 Estrés promedio', fmt: (v: number) => fmtNum(v) },
              { k: 'weight_kg' as const, label: '⚖️ Peso', fmt: (v: number) => `${fmtNum(v, 1)} kg` },
              { k: 'vo2max' as const, label: '🫁 VO₂ máx', fmt: (v: number) => fmtNum(v, 1) },
              { k: 'body_fat' as const, label: '📉 % de grasa', fmt: (v: number) => `${fmtNum(v, 1)}%` },
            ]
              .filter((row) => hasHealth(row.k))
              .map((row) => {
                const vals = h.map((x) => (x[row.k] == null ? null : Number(x[row.k])));
                const real = vals.filter((v): v is number => v !== null);
                const last = real[real.length - 1];
                const avg = real.reduce((a, b) => a + b, 0) / real.length;
                return (
                  <View key={row.k} style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 8, borderTopWidth: 1, borderTopColor: C.line }}>
                    <View style={{ flex: 1 }}>
                      <Text style={s.body}>{row.label}</Text>
                      <Text style={s.dim}>Último {row.fmt(last)} · promedio {row.fmt(Math.round(avg * 10) / 10)}</Text>
                    </View>
                    <Spark values={vals} />
                  </View>
                );
              })}
            <Text style={[s.hint, { marginTop: 6 }]}>Solo tú ves estos datos; no aparecen en los retos.</Text>
            {Platform.OS === 'android' && !garminDirect ? (
              <Pressable onPress={() => nav.push({ name: 'connection' })} hitSlop={8}>
                <Text style={[s.hint, { color: C.accent, fontFamily: FONT[700] }]}>¿Faltan datos? Ver qué está llegando ›</Text>
              </Pressable>
            ) : null}
          </Card>
        ) : null}

        {/* Logros */}
        {ach ? (
          <Card>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
              <Text style={[s.h2, { marginBottom: 0 }]}>Logros</Text>
              <Text style={s.dim}>{BADGES.filter((b) => b.value(ach, d.streak) >= b.target).length} de {BADGES.length}</Text>
            </View>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
              {[...BADGES]
                .sort((x, y) => Number(y.value(ach, d.streak) >= y.target) - Number(x.value(ach, d.streak) >= x.target))
                .map((b) => {
                  const v = b.value(ach, d.streak);
                  const on = v >= b.target;
                  return (
                    <Pressable key={b.id} onPress={() => setBadgeInfo(badgeInfo === b.id ? null : b.id)} style={{ width: '25%', alignItems: 'center', marginBottom: 12 }}>
                      <Badge emoji={b.emoji} tier={b.tier} unlocked={on} size={58} />
                      <Text style={{ color: on ? C.text : C.dim, fontSize: 11, fontFamily: FONT[600], textAlign: 'center', marginTop: 4 }} numberOfLines={1}>
                        {b.name}
                      </Text>
                      {!on ? <ProgressBar pct={(v / b.target) * 100} height={3} color={C.dim} style={{ width: 44, marginTop: 4 }} /> : null}
                    </Pressable>
                  );
                })}
            </View>
            {badgeInfo ? (() => {
              const b = BADGES.find((x) => x.id === badgeInfo)!;
              const v = b.value(ach, d.streak);
              return (
                <View style={{ backgroundColor: C.card2, borderRadius: 12, padding: 12 }}>
                  <Text style={[s.body, { fontFamily: FONT[700] }]}>{b.emoji} {b.name}</Text>
                  <Text style={s.dim}>
                    {b.desc} · {v >= b.target ? '¡Desbloqueado!' : `llevas ${fmtNum(v, b.unit === 'km' ? 1 : 0)} de ${fmtNum(b.target)} ${b.unit ?? ''}`}
                  </Text>
                </View>
              );
            })() : null}
          </Card>
        ) : null}

        {/* Récords */}
        <Card>
          <Text style={s.h2}>Récords personales</Text>
          {[
            d.records.longest_run && { icon: '🏃', label: 'Carrera más larga', value: `${fmtNum(d.records.longest_run.value, 1)} km`, at: d.records.longest_run.at, id: d.records.longest_run.id },
            d.records.best_pace && { icon: '⚡', label: `Mejor ritmo (≥5 km)`, value: `${pace(d.records.best_pace.value)} /km`, at: d.records.best_pace.at, id: d.records.best_pace.id },
            d.records.longest_ride && { icon: '🚴', label: 'Rodada más larga', value: `${fmtNum(d.records.longest_ride.value, 1)} km`, at: d.records.longest_ride.at, id: d.records.longest_ride.id },
            d.records.top_effort && d.records.top_effort.value > 0 && { icon: '💪', label: 'Sesión más dura', value: `${fmtNum(d.records.top_effort.value)} pts`, at: d.records.top_effort.at, id: d.records.top_effort.id },
            d.records.most_steps && { icon: '👟', label: 'Día con más pasos', value: fmtNum(d.records.most_steps.value), at: d.records.most_steps.at, id: null },
          ]
            .filter(Boolean)
            .map((r) => {
              const rec = r as { icon: string; label: string; value: string; at: string; id: number | null };
              return (
                <Pressable
                  key={rec.label}
                  disabled={!rec.id}
                  onPress={() => rec.id && nav.push({ name: 'activity', id: rec.id })}
                  style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 8, borderTopWidth: 1, borderTopColor: C.line }}
                >
                  <Text style={s.body}>{rec.icon} {rec.label}</Text>
                  <Text style={[s.body, { fontFamily: FONT[800] }]}>
                    {rec.value} <Text style={s.unit}>{rec.at.length === 10 ? shortDate(rec.at) : shortDate(rec.at.slice(0, 10))}</Text>
                  </Text>
                </Pressable>
              );
            })}
        </Card>

        {/* Deportes */}
        {d.sports.length ? (
          <Card>
            <Text style={s.h2}>Tus deportes · 30 días</Text>
            {d.sports.map((sp) => {
              const max = Math.max(...d.sports.map((x) => Number(x.minutes)));
              return (
                <View key={sp.sport} style={{ marginBottom: 10 }}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                    <Text style={s.body}>{sportIcon(sp.sport)} {sportLabel(sp.sport)}</Text>
                    <Text style={s.dim}>{sp.n}× · {fmtNum(sp.minutes)} min</Text>
                  </View>
                  <ProgressBar pct={(Number(sp.minutes) / max) * 100} color={C.blue} height={6} style={{ marginTop: 5 }} />
                </View>
              );
            })}
          </Card>
        ) : null}

        {/* Recientes */}
        {d.recent.length ? (
          <Card>
            <Text style={s.h2}>Entrenos recientes</Text>
            {d.recent.map((a) => (
              <Pressable key={a.id} onPress={() => nav.push({ name: 'activity', id: a.id })}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 9, borderTopWidth: 1, borderTopColor: C.line }}>
                <Text style={{ fontSize: 20 }}>{sportIcon(a.sport)}</Text>
                <View style={{ flex: 1 }}>
                  <Text style={s.body}>
                    {sportLabel(a.sport)} · {Math.round(a.duration_min)} min{Number(a.distance_km) > 0 ? ` · ${fmtNum(a.distance_km, 1)} km` : ''}
                  </Text>
                  <Text style={s.dim}>{dateTime(a.started_at)}</Text>
                </View>
                <RouteThumb points={a.thumb} size={40} />
                <Text style={{ color: C.dim, fontSize: 20 }}>›</Text>
              </Pressable>
            ))}
          </Card>
        ) : null}
        <ErrorText>{error}</ErrorText>
      </ScrollView>

      {extras}
    </Screen>
  );
}

