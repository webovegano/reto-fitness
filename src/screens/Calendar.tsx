import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, View } from 'react-native';
import { api, type CalendarData, type Plan, type PlanSession, type Profile } from '../api';
import { AutoReviewCard } from '../Review';
import { UpdateBanner } from '../Update';
import { GuideCard } from './Guide';
import { PlanBody } from './Plan';
import { isIOSWeb, isStandaloneWeb } from '../platform';
import { weekStart } from '../plan';
import { autoSyncOnce } from '../autosync';
import { addDays, parseYmd, ymd } from '../dates';
import { tap } from '../haptics';
import type { Nav } from '../nav';
import { KIND_ICON, type Kind } from '../plan';
import { Button, C, Card, ErrorText, FONT, fmtNum, Header, s, Screen, sportIcon, sportLabel, Text } from '../ui';
import { SessionEditor, type EditTarget } from '../SessionEditor';

const MONTHS = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
const DOW = ['L', 'M', 'M', 'J', 'V', 'S', 'D'];
const DAYNAME = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

// Color según el esfuerzo del día
function effortColor(t: number) {
  if (t >= 150) return '#F87171';
  if (t >= 80) return '#FFB547';
  if (t >= 30) return C.accent;
  return '#4ADE80';
}

export { sessionStatus } from '../adjust';
import { sessionStatus } from '../adjust';

export function CalendarScreen({ profile, nav }: { profile: Profile; nav: Nav }) {
  const today = ymd(new Date());
  const [month, setMonth] = useState(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1); });
  const [data, setData] = useState<CalendarData | null>(null);
  const [sel, setSel] = useState(today);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [edit, setEdit] = useState<EditTarget>(null);
  const [plan, setPlan] = useState<Plan | null | undefined>(undefined);
  const [week, setWeek] = useState<CalendarData | null>(null);
  const hasPlan = !!plan;
  const wk0 = weekStart(today), wk1 = ymd(addDays(parseYmd(wk0), 6));
  const loadPlan = useCallback(async () => {
    try {
      const [p, w] = await Promise.all([api.planGet(profile.token), api.calendarRange(profile.token, wk0, wk1)]);
      setPlan(p); setWeek(w);
    } catch { setPlan((x) => (x === undefined ? null : x)); }
  }, [profile.token, wk0, wk1]);
  useEffect(() => { loadPlan(); }, [loadPlan]);
  // Al abrir la app: trae tus entrenos nuevos (Health Connect) y refresca
  useEffect(() => { autoSyncOnce(profile.token).then((r) => { if (r.inserted) { load(); loadPlan(); } }).catch(() => {}); }, [profile.token]); // eslint-disable-line react-hooks/exhaustive-deps

  const from = ymd(month);
  const to = ymd(new Date(month.getFullYear(), month.getMonth() + 1, 0));
  const load = useCallback(async () => {
    setError(null);
    try {
      setData(await api.calendarRange(profile.token, from, to));
    } catch (e) {
      setError((e as Error).message);
    }
  }, [profile.token, from, to]);
  useEffect(() => { load(); }, [load]);
  const reloadAll = useCallback(async () => { await Promise.all([load(), loadPlan()]); }, [load, loadPlan]);

  const byDay = useMemo(() => {
    const m: Record<string, { acts: CalendarData['activities']; plan: PlanSession[]; trimp: number }> = {};
    for (const a of data?.activities ?? []) { (m[a.day] ??= { acts: [], plan: [], trimp: 0 }).acts.push(a); m[a.day].trimp += Number(a.trimp) || 0; }
    for (const p of data?.sessions ?? []) (m[p.day] ??= { acts: [], plan: [], trimp: 0 }).plan.push(p);
    return m;
  }, [data]);

  const first = (month.getDay() + 6) % 7;
  const daysIn = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const cells: (number | null)[] = [...Array(first).fill(null), ...Array.from({ length: daysIn }, (_, i) => i + 1)];
  while (cells.length % 7) cells.push(null);
  const go = (d: number) => { tap(); const m = new Date(month.getFullYear(), month.getMonth() + d, 1); setMonth(m); setSel(ymd(m)); };

  const acts = data?.activities ?? [];
  const totals = { n: acts.length, min: acts.reduce((a, b) => a + (Number(b.minutes) || 0), 0), trimp: acts.reduce((a, b) => a + (Number(b.trimp) || 0), 0) };
  const planIn = data?.sessions ?? [];
  const pDone = (p: PlanSession) => sessionStatus(p.target, byDay[p.day]?.trimp ?? 0, p.day, today) === 'done';
  const planDue = planIn.filter((p) => p.day < today || (p.day === today && pDone(p))).length;
  const planDone = planIn.filter((p) => (p.day < today || p.day === today) && pDone(p)).length;
  const day = byDay[sel];
  const selDate = parseYmd(sel);

  return (
    <Screen>
      <Header title={`Hola, ${(profile.name ?? '').split(' ')[0]} 👋`} />
      <ScrollView contentContainerStyle={s.content} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await reloadAll(); setRefreshing(false); }} tintColor={C.accent} />}>
        {isIOSWeb() && !isStandaloneWeb() ? (
          <Card style={{ borderColor: C.accent }}>
            <Text style={s.body}>📲 Instálala como app: toca <Text style={{ fontFamily: FONT[800] }}>Compartir</Text> en Safari → <Text style={{ fontFamily: FONT[800] }}>Agregar a inicio</Text>.</Text>
          </Card>
        ) : null}
        <UpdateBanner />
        <GuideCard nav={nav} />
        <AutoReviewCard profile={profile} nav={nav} />

        <WeekCard week={week} hasPlan={hasPlan} today={today} wk0={wk0} onEdit={setEdit} onAdd={(d) => setEdit({ newDay: d })} nav={nav} loading={plan === undefined} />

        <Text style={[s.h2, { marginTop: 4 }]}>📅 Calendario</Text>
        <Card>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
            <Pressable onPress={() => go(-1)} hitSlop={12} style={{ padding: 6 }}><Text style={{ color: C.text, fontSize: 24 }}>‹</Text></Pressable>
            <Text style={{ color: C.text, fontFamily: FONT[800], fontSize: 18 }}>{MONTHS[month.getMonth()]} {month.getFullYear()}</Text>
            <Pressable onPress={() => go(1)} hitSlop={12} style={{ padding: 6 }}><Text style={{ color: C.text, fontSize: 24 }}>›</Text></Pressable>
          </View>
          <View style={{ flexDirection: 'row' }}>
            {DOW.map((d, i) => <Text key={i} style={{ flex: 1, textAlign: 'center', color: C.dim, fontSize: 12, fontFamily: FONT[700], paddingVertical: 4 }}>{d}</Text>)}
          </View>
          {Array.from({ length: cells.length / 7 }, (_, r) => (
            <View key={r} style={{ flexDirection: 'row' }}>
              {cells.slice(r * 7, r * 7 + 7).map((d, i) => {
                if (!d) return <View key={i} style={{ flex: 1, height: 58 }} />;
                const key = ymd(new Date(month.getFullYear(), month.getMonth(), d));
                const info = byDay[key];
                const isSel = key === sel, isToday = key === today;
                const plan = info?.plan[0];
                const st = plan ? sessionStatus(plan.target, info?.trimp ?? 0, key, today) : null;
                return (
                  <Pressable key={i} onPress={() => { tap(); setSel(key); }} style={{ flex: 1, height: 58, padding: 2 }}>
                    <View style={{ flex: 1, borderRadius: 10, alignItems: 'center', paddingTop: 4,
                      backgroundColor: isSel ? 'rgba(198,244,50,0.16)' : 'transparent', borderWidth: isToday ? 1.5 : 0, borderColor: C.accent }}>
                      <Text style={{ color: isToday ? C.accent : C.text, fontSize: 13, fontFamily: isToday ? FONT[800] : FONT[600] }}>{d}</Text>
                      {info?.acts.length ? (
                        <View style={{ marginTop: 2, flexDirection: 'row', alignItems: 'center' }}>
                          <View style={{ width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: effortColor(info.trimp) }}>
                            <Text style={{ fontSize: 11 }}>{sportIcon(info.acts[0].sport)}</Text>
                          </View>
                          {info.acts.length > 1 ? <Text style={{ color: C.dim, fontSize: 9, marginLeft: 1 }}>+{info.acts.length - 1}</Text> : null}
                        </View>
                      ) : plan ? (
                        <View style={{ marginTop: 2, width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderStyle: 'dashed',
                          borderColor: st === 'missed' ? '#5A6170' : C.dim, opacity: st === 'missed' ? 0.5 : 1 }}>
                          <Text style={{ fontSize: 10 }}>{KIND_ICON[plan.kind as Kind] ?? '•'}</Text>
                        </View>
                      ) : null}
                      {plan && info?.acts.length ? <Text style={{ fontSize: 8, color: st === 'done' ? C.accent : C.gold, marginTop: 1 }}>{st === 'done' ? '✓ plan' : '½ plan'}</Text> : null}
                    </View>
                  </Pressable>
                );
              })}
            </View>
          ))}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 8 }}>
            {[['#4ADE80', 'ligero'], [C.accent, 'moderado'], ['#FFB547', 'fuerte'], ['#F87171', 'muy fuerte']].map(([c, l]) => (
              <View key={l} style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                <View style={{ width: 10, height: 10, borderRadius: 5, borderWidth: 2, borderColor: c }} /><Text style={s.hint}>{l}</Text>
              </View>
            ))}
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              <View style={{ width: 10, height: 10, borderRadius: 5, borderWidth: 1.5, borderStyle: 'dashed', borderColor: C.dim }} /><Text style={s.hint}>planeado</Text>
            </View>
          </View>
          {/* Resumen del mes */}
          <View style={{ marginTop: 14, paddingTop: 12, borderTopWidth: 1, borderTopColor: C.line }}>
            <Text style={[s.body, { fontFamily: FONT[800] }]}>Resumen de {MONTHS[month.getMonth()].toLowerCase()}</Text>
            <Text style={s.body}>{totals.n} entrenos · {fmtNum(totals.min)} min · {fmtNum(totals.trimp)} pts de esfuerzo</Text>
            {planDue ? <Text style={[s.dim, { marginTop: 4 }]}>Plan: {planDone} de {planDue} sesiones cumplidas ({Math.round((planDone / planDue) * 100)}%)</Text> : null}
            <Button title="📆 Pasarlo al calendario de mi cel" kind="ghost" onPress={() => nav.push({ name: 'calendarLink' })} style={{ marginTop: 12 }} />
          </View>
        </Card>

        <ErrorText>{error}</ErrorText>

        {/* Día elegido (hoy ya está en «Esta semana», así que solo sale al tocar otro día) */}
        {sel !== today ? (
        <Card>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <Text style={[s.h2, { flex: 1 }]}>{`${DAYNAME[selDate.getDay()]} ${selDate.getDate()}`}</Text>
            <Pressable onPress={() => { tap(); setSel(today); }} hitSlop={12}><Text style={{ color: C.dim, fontSize: 18 }}>✕</Text></Pressable>
          </View>
          {day?.plan.map((p) => {
            const st = sessionStatus(p.target, day.trimp, p.day, today);
            return (
              <Pressable key={p.id} onPress={() => { tap(); setEdit({ session: p }); }} style={{ borderWidth: 1, borderStyle: 'dashed', borderColor: st === 'done' ? C.accent : C.line, borderRadius: 12, padding: 12, marginBottom: 10 }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                  <Text style={[s.body, { fontFamily: FONT[800], flex: 1 }]}>{KIND_ICON[p.kind as Kind] ?? '•'} {p.title}</Text>
                  <Text style={{ color: st === 'done' ? C.accent : st === 'partial' ? C.gold : st === 'missed' ? C.dim : C.text, fontFamily: FONT[700], fontSize: 13 }}>
                    {st === 'done' ? '✓ Hecho' : st === 'partial' ? '½ A medias' : st === 'missed' ? 'No se hizo' : 'Pendiente'}
                  </Text>
                </View>
                <Text style={s.dim}>{sportIcon(p.sport)} {sportLabel(p.sport)} · {p.minutes} min · ~{fmtNum(p.target)} pts de esfuerzo</Text>
                {p.notes ? <Text style={[s.body, { marginTop: 6, fontSize: 14 }]}>{p.notes}</Text> : null}
                <Text style={[s.hint, { marginTop: 6 }]}>{p.edited ? '📌 Editada por ti · ' : ''}Toca para cambiar, mover o borrar</Text>
              </Pressable>
            );
          })}
          {day?.acts.map((a) => (
            <Pressable key={a.id} onPress={() => nav.push({ name: 'activity', id: a.id })}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 9, borderTopWidth: 1, borderTopColor: C.line }}>
              <Text style={{ fontSize: 20 }}>{sportIcon(a.sport)}</Text>
              <View style={{ flex: 1 }}>
                <Text style={s.body}>{sportLabel(a.sport)} · {a.minutes} min{Number(a.km) > 0 ? ` · ${fmtNum(Number(a.km), 1)} km` : ''}</Text>
                <Text style={s.dim}>{new Date(a.started_at).toLocaleTimeString('es-MX', { hour: 'numeric', minute: '2-digit' })} · {fmtNum(a.trimp)} pts</Text>
              </View>
              <Text style={{ color: C.dim, fontSize: 20 }}>›</Text>
            </Pressable>
          ))}
          {!day ? <Text style={s.dim}>{sel > today ? 'Nada planeado.' : 'Día de descanso.'}</Text> : null}
          {hasPlan && sel >= today ? (
            <Pressable onPress={() => { tap(); setEdit({ newDay: sel }); }} style={{ paddingTop: 10 }}>
              <Text style={{ color: C.accent, fontFamily: FONT[700] }}>＋ Agregar sesión este día</Text>
            </Pressable>
          ) : null}
        </Card>
        ) : null}


        {plan ? (
          <>
            <Text style={[s.h2, { marginTop: 4 }]}>📋 Mi plan completo</Text>
            <PlanBody profile={profile} nav={nav} plan={plan} setPlan={(p) => { setPlan(p); load(); loadPlan(); }} compact />
          </>
        ) : null}
      </ScrollView>
      <SessionEditor profile={profile} target={edit} onClose={() => setEdit(null)} onSaved={() => reloadAll()} />
    </Screen>
  );
}

// «Esta semana»: lo planeado y lo hecho de lunes a domingo
function WeekCard({ week, hasPlan, today, wk0, onEdit, onAdd, nav, loading }: {
  week: CalendarData | null; hasPlan: boolean; today: string; wk0: string; loading: boolean;
  onEdit: (t: EditTarget) => void; onAdd: (day: string) => void; nav: Nav;
}) {
  if (loading) return null;
  const days = Array.from({ length: 7 }, (_, i) => ymd(addDays(parseYmd(wk0), i)));
  const acts = week?.activities ?? [], ses = week?.sessions ?? [];
  const trimpOf = (d: string) => acts.filter((a) => a.day === d).reduce((x, a) => x + (Number(a.trimp) || 0), 0);
  // Cuentan los días que ya pasaron, y hoy solo si ya lo cumpliste
  const isDone = (x: PlanSession) => sessionStatus(x.target, trimpOf(x.day), x.day, today) === 'done';
  const due = ses.filter((x) => x.day < today || (x.day === today && isDone(x)));
  const done = due.filter(isDone).length;
  const planned = ses.reduce((a, b) => a + Number(b.target), 0), did = acts.reduce((a, b) => a + (Number(b.trimp) || 0), 0);
  if (!hasPlan && !acts.length) {
    return (
      <Card style={{ borderColor: C.accent }}>
        <Text style={s.h2}>🗓️ Esta semana</Text>
        <Text style={s.dim}>Aún no tienes plan de entrenamiento. Dinos tu meta (una carrera, un triatlón, bajar de peso…) y te armamos uno que se ajusta cada 2 semanas.</Text>
        <Button title="📋 Armar mi plan" onPress={() => nav.push({ name: 'plan' })} style={{ marginTop: 12 }} />
      </Card>
    );
  }
  return (
    <Card style={{ borderColor: C.accent }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
        <Text style={s.h2}>🗓️ Esta semana</Text>
        <Text style={s.hint}>{fmtNum(did)} de {fmtNum(planned)} pts</Text>
      </View>
      {hasPlan && due.length ? <Text style={[s.dim, { marginBottom: 6 }]}>Llevas {done} de {due.length} sesiones cumplidas</Text> : null}
      {planned > 0 ? (
        <View style={{ height: 6, backgroundColor: C.line, borderRadius: 3, overflow: 'hidden', marginBottom: 8 }}>
          <View style={{ height: 6, width: `${Math.min(100, Math.round((did / planned) * 100))}%`, backgroundColor: C.accent }} />
        </View>
      ) : null}
      {days.map((d) => {
        const dt = parseYmd(d);
        const list = ses.filter((x) => x.day === d), dayActs = acts.filter((a) => a.day === d);
        const t = trimpOf(d);
        const isToday = d === today;
        return (
          <View key={d} style={{ flexDirection: 'row', gap: 10, paddingVertical: 8, borderTopWidth: 1, borderTopColor: C.line }}>
            <View style={{ width: 40 }}>
              <Text style={{ color: isToday ? C.accent : C.dim, fontFamily: FONT[800], fontSize: 12 }}>{isToday ? 'HOY' : DAYNAME[dt.getDay()].slice(0, 3).toUpperCase()}</Text>
              <Text style={{ color: isToday ? C.accent : C.text, fontFamily: FONT[700] }}>{dt.getDate()}</Text>
            </View>
            <View style={{ flex: 1, gap: 4 }}>
              {list.map((x) => {
                const st = sessionStatus(x.target, t, x.day, today);
                return (
                  <Pressable key={x.id} onPress={() => { tap(); onEdit({ session: x }); }} style={{ flexDirection: 'row', alignItems: 'center' }}>
                    <Text style={[s.body, { flex: 1, fontSize: 15, opacity: st === 'missed' ? 0.55 : 1 }]} numberOfLines={1}>
                      {KIND_ICON[x.kind as Kind] ?? '•'} {x.title} <Text style={s.dim}>· {x.minutes} min{x.edited ? ' · 📌' : ''}</Text>
                    </Text>
                    <Text style={{ color: st === 'done' ? C.accent : st === 'partial' ? C.gold : C.dim, fontFamily: FONT[700], fontSize: 13, marginLeft: 6 }}>
                      {st === 'done' ? '✓' : st === 'partial' ? '½' : st === 'missed' ? '–' : '›'}
                    </Text>
                  </Pressable>
                );
              })}
              {dayActs.map((a) => (
                <Pressable key={`a${a.id}`} onPress={() => nav.push({ name: 'activity', id: a.id })}>
                  <Text style={[s.dim, { color: C.text }]}>✅ {sportIcon(a.sport)} {sportLabel(a.sport)} · {a.minutes} min · {fmtNum(a.trimp)} pts</Text>
                </Pressable>
              ))}
              {!list.length && !dayActs.length ? <Text style={s.dim}>{hasPlan ? 'Descanso' : '—'}</Text> : null}
            </View>
          </View>
        );
      })}
      {hasPlan ? (
        <Pressable onPress={() => { tap(); onAdd(today); }} style={{ paddingTop: 10, borderTopWidth: 1, borderTopColor: C.line }}>
          <Text style={{ color: C.accent, fontFamily: FONT[700] }}>＋ Agregar sesión</Text>
        </Pressable>
      ) : null}
    </Card>
  );
}

// Tarjeta "Hoy toca…" para Inicio
export function TodayPlanCard({ profile, nav }: { profile: Profile; nav: Nav }) {
  const [p, setP] = useState<{ s: PlanSession; trimp: number } | null>(null);
  useEffect(() => {
    const t = ymd(new Date());
    api.calendarRange(profile.token, t, ymd(addDays(new Date(), 0))).then((d) => {
      const s0 = d.sessions[0];
      if (s0) setP({ s: s0, trimp: d.activities.reduce((a, b) => a + (Number(b.trimp) || 0), 0) });
    }).catch(() => {});
  }, [profile.token]);
  if (!p) return null;
  const st = sessionStatus(p.s.target, p.trimp, p.s.day, p.s.day);
  return (
    <Pressable onPress={() => { tap(); nav.push({ name: 'calendar' }); }}>
      <Card style={{ borderColor: st === 'done' ? C.accent : C.line }}>
        <Text style={s.dim}>{st === 'done' ? '✓ Ya cumpliste lo de hoy' : 'Hoy toca'}</Text>
        <Text style={[s.body, { fontFamily: FONT[800], fontSize: 17 }]}>{KIND_ICON[p.s.kind as Kind] ?? '•'} {p.s.title} · {p.s.minutes} min</Text>
        {p.s.notes && st !== 'done' ? <Text style={[s.dim, { marginTop: 4 }]} numberOfLines={2}>{p.s.notes}</Text> : null}
      </Card>
    </Pressable>
  );
}
