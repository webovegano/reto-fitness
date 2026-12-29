import React, { useCallback, useEffect, useState } from 'react';
import { Modal, Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import Svg, { Polyline } from 'react-native-svg';
import { api, type Dashboard, type GoalMetric, type Profile } from '../api';
import { dateTime, shortDate } from '../dates';
import { KeyboardScroll } from '../KeyboardScroll';
import { Button, C, Card, Chips, ErrorText, Field, GOALS, Header, Loading, Screen, fmtNum, s, sportIcon, sportLabel } from '../ui';
import type { Nav } from '../nav';

const GOAL_KEYS = Object.keys(GOALS) as GoalMetric[];
const dec = (m: GoalMetric) => (m.endsWith('_km') ? 1 : 0);

function Delta({ now, prev }: { now: number; prev: number }) {
  if (!prev && !now) return null;
  if (!prev) return <Text style={{ color: C.accent, fontSize: 12, fontWeight: '700' }}>nuevo</Text>;
  const pct = Math.round(((now - prev) / prev) * 100);
  const up = pct >= 0;
  return (
    <Text style={{ color: up ? C.accent : C.danger, fontSize: 12, fontWeight: '700' }}>
      {up ? '↑' : '↓'} {Math.abs(pct)}%
    </Text>
  );
}

function Tile({ icon, label, value, unit, delta }: { icon: string; label: string; value: string; unit?: string; delta?: React.ReactNode }) {
  return (
    <View style={{ width: '48%', backgroundColor: C.card2, borderRadius: 12, padding: 12, marginBottom: 10 }}>
      <Text style={s.dim}>{icon} {label}</Text>
      <Text style={{ color: C.text, fontSize: 22, fontWeight: '800', marginTop: 2 }}>
        {value} {unit ? <Text style={[s.dim, { fontSize: 13 }]}>{unit}</Text> : null}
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

export function DashboardScreen({ profile, nav }: { profile: Profile; nav: Nav }) {
  const [d, setD] = useState<Dashboard | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [trend, setTrend] = useState<GoalMetric>('active_min');
  const [editing, setEditing] = useState<Record<string, string> | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      setD(await api.dashboard(profile.token, 12));
    } catch (e) {
      setError((e as Error).message);
    }
  }, [profile.token]);
  useEffect(() => {
    load();
  }, [load]);

  if (!d) {
    return (
      <Screen>
        <Header title="Mi avance" onBack={nav.back} />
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

  return (
    <Screen>
      <Header title="Mi avance" onBack={nav.back} />
      <ScrollView
        contentContainerStyle={s.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }} tintColor={C.accent} />}
      >
        {/* Hoy */}
        <Card>
          <Text style={s.h2}>Hoy</Text>
          <Text style={s.dim}>🔥 Quema total del día</Text>
          <Text style={{ color: C.text, fontSize: 34, fontWeight: '900' }}>
            {burnActive + burnRest ? fmtNum(burnActive + burnRest) : '—'} <Text style={[s.dim, { fontSize: 15 }]}>kcal</Text>
          </Text>
          {burnActive + burnRest > 0 ? (
            <>
              <View style={{ flexDirection: 'row', height: 10, borderRadius: 5, overflow: 'hidden', marginTop: 8, backgroundColor: C.card2 }}>
                <View style={{ flex: burnActive || 0.0001, backgroundColor: C.accent }} />
                <View style={{ flex: burnRest || 0.0001, backgroundColor: '#5CC8FF' }} />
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
        </Card>

        {/* Metas */}
        <Card>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
            <Text style={[s.h2, { marginBottom: 0 }]}>Metas de la semana</Text>
            {d.streak > 0 ? <Text style={{ color: C.gold, fontWeight: '800' }}>🔥 {d.streak} sem. seguidas</Text> : null}
          </View>
          {goals.length === 0 ? (
            <Text style={[s.dim, { marginBottom: 10 }]}>Ponte metas semanales (entrenos, km, pasos…) y ve tu avance y tu racha.</Text>
          ) : (
            goals.map((k) => {
              const target = Number(d.goals[k]);
              const val = Number(w[k] ?? 0);
              const pct = Math.min(100, (val / target) * 100);
              return (
                <View key={k} style={{ marginBottom: 12 }}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                    <Text style={s.body}>{GOALS[k].icon} {GOALS[k].label}</Text>
                    <Text style={[s.body, { fontWeight: '700' }]}>
                      {fmtNum(val, dec(k))} / {fmtNum(target, dec(k))} {GOALS[k].unit} {pct >= 100 ? '✅' : ''}
                    </Text>
                  </View>
                  <View style={{ height: 8, backgroundColor: C.card2, borderRadius: 4, marginTop: 6 }}>
                    <View style={{ height: 8, borderRadius: 4, width: `${Math.max(2, pct)}%`, backgroundColor: pct >= 100 ? C.accent : C.gold }} />
                  </View>
                </View>
              );
            })
          )}
          <Button
            title={goals.length ? 'Editar metas' : 'Poner metas'}
            kind="ghost"
            onPress={() => setEditing(Object.fromEntries(GOAL_KEYS.map((k) => [k, d.goals[k] ? String(d.goals[k]) : ''])))}
          />
        </Card>

        {/* Semana vs semana pasada */}
        <Card>
          <Text style={s.h2}>Esta semana</Text>
          <Text style={[s.dim, { marginBottom: 10 }]}>Desde el lunes {shortDate(d.week_start)} · comparado con el mismo tramo de la semana pasada</Text>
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
        </Card>

        {/* Tendencia */}
        <Card>
          <Text style={s.h2}>Últimas 12 semanas</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 4 }}>
            <Chips
              value={trend}
              onChange={setTrend}
              options={(['active_min', 'workouts', 'effort', 'calories', 'run_km', 'bike_km', 'walk_km', 'steps'] as GoalMetric[]).map((k) => ({ value: k, label: `${GOALS[k].icon} ${GOALS[k].label}` }))}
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
        {hasHealth('steps') || hasHealth('sleep_min') || hasHealth('hrv_ms') || hasHealth('resting_hr') || d.latest.weight_kg || d.latest.vo2max ? (
          <Card>
            <Text style={s.h2}>Salud · 30 días</Text>
            {[
              { k: 'steps' as const, label: '👟 Pasos', fmt: (v: number) => fmtNum(v) },
              { k: 'sleep_min' as const, label: '😴 Sueño', fmt: (v: number) => sleepTxt(v) },
              { k: 'hrv_ms' as const, label: '📈 HRV', fmt: (v: number) => `${fmtNum(v)} ms` },
              { k: 'resting_hr' as const, label: '❤️ FC en reposo', fmt: (v: number) => `${fmtNum(v)} lpm` },
              { k: 'weight_kg' as const, label: '⚖️ Peso', fmt: (v: number) => `${fmtNum(v, 1)} kg` },
              { k: 'vo2max' as const, label: '🫁 VO₂ máx', fmt: (v: number) => fmtNum(v, 1) },
            ]
              .filter((row) => hasHealth(row.k))
              .map((row) => {
                const vals = h.map((x) => (x[row.k] === null ? null : Number(x[row.k])));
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
                  <Text style={[s.body, { fontWeight: '800' }]}>
                    {rec.value} <Text style={s.dim}>{rec.at.length === 10 ? shortDate(rec.at) : shortDate(rec.at.slice(0, 10))}</Text>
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
                  <View style={{ height: 6, backgroundColor: C.card2, borderRadius: 3, marginTop: 5 }}>
                    <View style={{ height: 6, borderRadius: 3, width: `${(Number(sp.minutes) / max) * 100}%`, backgroundColor: '#5CC8FF' }} />
                  </View>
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
                <Text style={{ color: C.dim, fontSize: 20 }}>›</Text>
              </Pressable>
            ))}
          </Card>
        ) : null}
        <ErrorText>{error}</ErrorText>
      </ScrollView>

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
    </Screen>
  );
}

