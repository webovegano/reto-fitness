import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, Switch, View } from 'react-native';
import { api, type Plan, type Profile, type Sport } from '../api';
import { DatePicker } from '../DatePicker';
import { addDays, parseYmd, range, ymd } from '../dates';
import { success, tap } from '../haptics';
import type { Nav } from '../nav';
import { confirm } from '../platform';
import { GOALS, KIND_ICON, LEVELS, generatePlan, weekStart, type Goal, type Kind, type Level, type PlanConfig, type Session } from '../plan';
import { Button, C, Card, Chips, ErrorText, FONT, fmtNum, Header, Label, Loading, s, Screen, sportIcon, sportLabel, SPORTS, Text } from '../ui';
import { sessionStatus } from './Calendar';

const DOW = ['L', 'M', 'M', 'J', 'V', 'S', 'D'];
const CARDIO: Sport[] = ['run', 'bike', 'walk', 'swim', 'elliptical', 'row', 'hike'];
const DEFAULT_DAYS: Record<Level, number[]> = { beginner: [0, 2, 5], intermediate: [0, 2, 3, 5], advanced: [0, 1, 3, 4, 5] };

function Toggle({ on, label, onPress, wide }: { on: boolean; label: string; onPress: () => void; wide?: boolean }) {
  return (
    <Pressable onPress={() => { tap(); onPress(); }} style={wide ? undefined : { flex: 1 }}>
      <View style={{ height: 44, minWidth: 44, paddingHorizontal: wide ? 14 : 0, borderRadius: wide ? 999 : 12, alignItems: 'center', justifyContent: 'center',
        borderWidth: 1, borderColor: on ? C.accent : C.line, backgroundColor: on ? C.accent : C.card2 }}>
        <Text style={{ color: on ? C.accentText : C.text, fontFamily: FONT[700] }}>{label}</Text>
      </View>
    </Pressable>
  );
}

// Esfuerzo semanal promedio de las últimas semanas completas (para empezar donde estás)
async function baselineOf(token: string): Promise<number | null> {
  try {
    const d = await api.dashboard(token, 5);
    const done = d.weeks.slice(0, -1).map((w) => Number(w.effort) || 0).filter((x) => x > 0);
    return done.length ? done.reduce((a, b) => a + b, 0) / done.length : null;
  } catch {
    return null;
  }
}

export function PlanScreen({ profile, nav }: { profile: Profile; nav: Nav }) {
  const [plan, setPlan] = useState<Plan | null | undefined>(undefined);
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    try { setPlan(await api.planGet(profile.token)); } catch (e) { setError((e as Error).message); setPlan(null); }
  }, [profile.token]);
  useEffect(() => { load(); }, [load]);

  if (plan === undefined) return <Screen><Header title="Mi plan" onBack={nav.back} /><Loading /></Screen>;
  if (!plan || editing) {
    return <PlanWizard profile={profile} nav={nav} prev={plan?.config as Partial<PlanConfig> | undefined}
      onCancel={plan ? () => setEditing(false) : undefined}
      onSaved={(p) => { setPlan(p); setEditing(false); }} />;
  }
  return <PlanView profile={profile} nav={nav} plan={plan} setPlan={setPlan} onRedo={() => setEditing(true)} error={error} />;
}

function PlanView({ profile, nav, plan, setPlan, onRedo, error }: { profile: Profile; nav: Nav; plan: Plan; setPlan: (p: Plan | null) => void; onRedo: () => void; error: string | null }) {
  const today = ymd(new Date());
  const goal = GOALS.find((g) => g.value === plan.goal);
  const weeks = useMemo(() => {
    const m = new Map<string, Plan['sessions']>();
    for (const x of plan.sessions) { const w = weekStart(x.day); if (!m.has(w)) m.set(w, []); m.get(w)!.push(x); }
    return [...m.entries()];
  }, [plan]);
  const due = plan.sessions.filter((x) => x.day <= today);
  const done = due.filter((x) => sessionStatus(x.target, x.done ?? 0, x.day, today) === 'done').length;
  const curWeek = weekStart(today);
  const [err, setErr] = useState(error);

  return (
    <Screen>
      <Header title="Mi plan" onBack={nav.back} />
      <ScrollView contentContainerStyle={s.content}>
        <Card style={{ borderColor: C.accent }}>
          <Text style={s.h2}>{goal?.icon} {goal?.label ?? plan.goal}</Text>
          <Text style={s.dim}>{range(plan.starts_on, plan.ends_on)} · {weeks.length} semanas · {plan.sessions.length} sesiones</Text>
          {due.length ? <Text style={[s.body, { marginTop: 8 }]}>Cumplidas: <Text style={{ fontFamily: FONT[800], color: C.accent }}>{done} de {due.length}</Text> ({Math.round((done / due.length) * 100)}%)</Text> : null}
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 12 }}>
            <View style={{ flex: 1 }}>
              <Text style={s.body}>⏰ Recordatorio a las 7:00</Text>
              <Text style={s.hint}>Te llega un aviso con lo que toca ese día.</Text>
            </View>
            <Switch value={plan.remind} onValueChange={async (v) => { tap(); try { setPlan(await api.planSetRemind(profile.token, v)); } catch (e) { setErr((e as Error).message); } }}
              trackColor={{ true: C.accent, false: C.line }} thumbColor="#fff" />
          </View>
          <ErrorText>{err}</ErrorText>
        </Card>

        {weeks.map(([w, list], i) => {
          const load = list.reduce((a, b) => a + Number(b.target), 0);
          const past = weeks[i + 1] ? weeks[i + 1][0] <= today : false;
          return (
            <Card key={w} style={w === curWeek ? { borderColor: C.accent } : past ? { opacity: 0.75 } : undefined}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
                <Text style={[s.body, { fontFamily: FONT[800] }]}>Semana {i + 1}{w === curWeek ? ' · esta semana' : ''}</Text>
                <Text style={s.hint}>{range(w, ymd(addDays(parseYmd(w), 6)))} · ~{fmtNum(load)} pts</Text>
              </View>
              {list.map((x) => {
                const st = sessionStatus(x.target, x.done ?? 0, x.day, today);
                const d = parseYmd(x.day);
                return (
                  <View key={x.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8, borderTopWidth: 1, borderTopColor: C.line }}>
                    <Text style={{ width: 34, color: x.day === today ? C.accent : C.dim, fontFamily: FONT[700], fontSize: 12 }}>{DOW[(d.getDay() + 6) % 7]} {d.getDate()}</Text>
                    <View style={{ flex: 1 }}>
                      <Text style={s.body}>{KIND_ICON[x.kind as Kind] ?? '•'} {x.title} <Text style={s.dim}>· {x.minutes} min</Text></Text>
                      <Text style={s.hint} numberOfLines={1}>{sportIcon(x.sport)} {sportLabel(x.sport)}</Text>
                    </View>
                    <Text style={{ fontSize: 15, color: st === 'done' ? C.accent : st === 'partial' ? C.gold : C.dim }}>
                      {st === 'done' ? '✓' : st === 'partial' ? '½' : st === 'missed' ? '–' : ''}
                    </Text>
                  </View>
                );
              })}
            </Card>
          );
        })}

        <Card>
          <Text style={s.hint}>✓ = ese día hiciste al menos 60% del esfuerzo planeado (cualquier deporte cuenta). Toca un día en el Calendario para ver los detalles de cada sesión.</Text>
          <View style={{ flexDirection: 'row', gap: 10, marginTop: 12 }}>
            <Button title="🔁 Rehacer plan" kind="ghost" onPress={onRedo} style={{ flex: 1 }} />
            <Button title="Borrar plan" kind="danger" onPress={async () => {
              if (!(await confirm('¿Borrar el plan?', 'Tus entrenos no se borran; solo el plan y sus recordatorios.', 'Borrar'))) return;
              await api.planDelete(profile.token).catch(() => {}); setPlan(null);
            }} style={{ flex: 1 }} />
          </View>
        </Card>
      </ScrollView>
    </Screen>
  );
}

function PlanWizard({ profile, nav, prev, onSaved, onCancel }: { profile: Profile; nav: Nav; prev?: Partial<PlanConfig>; onSaved: (p: Plan) => void; onCancel?: () => void }) {
  const nextMonday = weekStart(ymd(addDays(new Date(), 7)));
  const thisMonday = weekStart(ymd(new Date()));
  const [goal, setGoal] = useState<Goal>(prev?.goal ?? 'fitness');
  const [level, setLevel] = useState<Level>(prev?.level ?? 'intermediate');
  const [days, setDays] = useState<number[]>(prev?.weekdays ?? DEFAULT_DAYS.intermediate);
  const [weeks, setWeeks] = useState(String(prev?.weeks ?? 8));
  const [cardio, setCardio] = useState<Sport[]>(prev?.cardio ?? ['run']);
  const [startOpt, setStartOpt] = useState<'this' | 'next' | 'pick'>('this');
  const [pick, setPick] = useState(nextMonday);
  const [baseline, setBaseline] = useState<number | null>(null);
  const [preview, setPreview] = useState<Session[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    baselineOf(profile.token).then((b) => {
      setBaseline(b);
      if (!prev?.level && b != null) {
        const lv: Level = b < 200 ? 'beginner' : b < 450 ? 'intermediate' : 'advanced';
        setLevel(lv); setDays(DEFAULT_DAYS[lv]);
      }
    });
  }, [profile.token, prev?.level]);

  const start = startOpt === 'this' ? thisMonday : startOpt === 'next' ? nextMonday : pick;
  const cfg: PlanConfig = { goal, level, weekdays: [...days].sort(), weeks: Number(weeks), start, cardio, baseline };
  const build = () => {
    setError(null);
    if (days.length < 2) return setError('Escoge al menos 2 días por semana.');
    const p = generatePlan(cfg);
    if (!p.length) return setError('No quedó ninguna sesión: revisa los días y la fecha de inicio.');
    setPreview(p);
  };
  const save = async () => {
    if (!preview) return;
    setBusy(true);
    try {
      const p = await api.planSave(profile.token, goal, cfg, preview, true);
      success();
      onSaved(p);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (preview) {
    const firstWeek = preview.filter((x) => weekStart(x.day) === weekStart(preview[0].day));
    const perWeek = new Map<string, number>();
    preview.forEach((x) => perWeek.set(weekStart(x.day), (perWeek.get(weekStart(x.day)) ?? 0) + x.target));
    const loads = [...perWeek.values()];
    const max = Math.max(...loads);
    return (
      <Screen>
        <Header title="Tu plan" onBack={() => setPreview(null)} />
        <ScrollView contentContainerStyle={s.content}>
          <Card style={{ borderColor: C.accent }}>
            <Text style={s.h2}>{GOALS.find((g) => g.value === goal)?.icon} {GOALS.find((g) => g.value === goal)?.label}</Text>
            <Text style={s.dim}>{range(preview[0].day, preview[preview.length - 1].day)} · {preview.length} sesiones · {days.length} días por semana</Text>
            <Text style={[s.hint, { marginTop: 10 }]}>Esfuerzo por semana</Text>
            <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 4, height: 70, marginTop: 6 }}>
              {loads.map((l, i) => (
                <View key={i} style={{ flex: 1, height: Math.max(6, (l / max) * 70), borderRadius: 4, backgroundColor: (i + 1) % 4 === 0 ? C.blue : C.accent }} />
              ))}
            </View>
            <Text style={[s.hint, { marginTop: 6 }]}>Sube poco a poco; las barras azules son semanas de descarga para recuperarte.{baseline ? ` Arranca cerca de lo que ya haces (~${fmtNum(baseline)} pts/semana).` : ''}</Text>
          </Card>
          <Card>
            <Text style={s.h2}>Primera semana</Text>
            {firstWeek.map((x, i) => {
              const d = parseYmd(x.day);
              return (
                <View key={i} style={{ paddingVertical: 9, borderTopWidth: i ? 1 : 0, borderTopColor: C.line }}>
                  <Text style={[s.body, { fontFamily: FONT[700] }]}>{DOW[(d.getDay() + 6) % 7]} {d.getDate()} · {KIND_ICON[x.kind]} {x.title} · {x.minutes} min</Text>
                  <Text style={s.dim}>{sportIcon(x.sport)} {sportLabel(x.sport)} — {x.notes}</Text>
                </View>
              );
            })}
          </Card>
          <ErrorText>{error}</ErrorText>
          <Button title="Guardar plan" onPress={save} loading={busy} />
          <Button title="Cambiar respuestas" kind="ghost" onPress={() => setPreview(null)} style={{ marginTop: 10 }} />
        </ScrollView>
      </Screen>
    );
  }

  return (
    <Screen>
      <Header title="Crear mi plan" onBack={onCancel ?? nav.back} />
      <ScrollView contentContainerStyle={s.content}>
        <Card>
          <Label>¿Qué quieres lograr?</Label>
          <Chips value={goal} onChange={setGoal} options={GOALS.map((g) => ({ value: g.value, label: `${g.icon} ${g.label}` }))} />
          <Text style={[s.hint, { marginTop: -6, marginBottom: 12 }]}>{GOALS.find((g) => g.value === goal)?.help}</Text>

          <Label>Tu nivel</Label>
          <Chips value={level} onChange={(v) => { setLevel(v); if (!prev?.weekdays) setDays(DEFAULT_DAYS[v]); }} options={LEVELS.map((l) => ({ value: l.value, label: l.label }))} />
          <Text style={[s.hint, { marginTop: -6, marginBottom: 12 }]}>
            {LEVELS.find((l) => l.value === level)?.help}{baseline ? ` · Últimas semanas: ~${fmtNum(baseline)} pts de esfuerzo por semana.` : ''}
          </Text>

          <Label>¿Qué días puedes entrenar?</Label>
          <View style={{ flexDirection: 'row', gap: 6, marginBottom: 6 }}>
            {DOW.map((d, i) => <Toggle key={i} label={d} on={days.includes(i)} onPress={() => setDays(days.includes(i) ? days.filter((x) => x !== i) : [...days, i])} />)}
          </View>
          <Text style={[s.hint, { marginBottom: 14 }]}>{days.length} días por semana. Los demás son de descanso.</Text>

          <Label>Cardio que te gusta</Label>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 14 }}>
            {CARDIO.map((sp) => (
              <Toggle key={sp} wide label={`${SPORTS[sp].icon} ${SPORTS[sp].label}`} on={cardio.includes(sp)}
                onPress={() => setCardio(cardio.includes(sp) ? (cardio.length > 1 ? cardio.filter((x) => x !== sp) : cardio) : [...cardio, sp])} />
            ))}
          </View>

          <Label>Duración</Label>
          <Chips value={weeks} onChange={setWeeks} options={['4', '6', '8', '12', '16'].map((w) => ({ value: w, label: `${w} semanas` }))} />

          <Label>Empieza</Label>
          <Chips value={startOpt} onChange={setStartOpt} options={[{ value: 'this', label: 'Esta semana' }, { value: 'next', label: 'Próximo lunes' }, { value: 'pick', label: '📅 Otra fecha' }]} />
          {startOpt === 'pick' ? <DatePicker value={pick} onChange={setPick} min={ymd(new Date())} /> : null}

          <ErrorText>{error}</ErrorText>
          <Button title="Generar plan" onPress={build} />
          <Text style={[s.hint, { marginTop: 10 }]}>Es una guía general, no consejo médico. Si tienes alguna lesión o condición, consulta a un profesional antes de subir la intensidad.</Text>
        </Card>
      </ScrollView>
    </Screen>
  );
}
