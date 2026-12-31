import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Linking, Pressable, Switch, View } from 'react-native';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { KeyboardScroll } from '../KeyboardScroll';
import { PlanReviewCard } from '../Review';
import { CalendarSection } from './Calendar';
import { SessionEditor, type EditTarget } from '../SessionEditor';
import { api, type Plan, type Profile, type Sport } from '../api';
import { DatePicker } from '../DatePicker';
import { addDays, parseYmd, range, ymd } from '../dates';
import { success, tap } from '../haptics';
import type { Nav } from '../nav';
import { confirm, copyText, pasteText } from '../platform';
import { generateAiPlan, planBlocks, geminiFree, rankGemini, buildPrompt, listModels, loadAi, parseAiPlan, pasteTargets, PROVIDERS, recentSummary, saveAi, clearAi, type AiSettings, type Provider } from '../aiPlan';
import { GOALS, KIND_ICON, LEVELS, detectGoal, generatePlan, weekStart, weeksUntil, type Goal, type Kind, type Level, type PlanConfig, type Session } from '../plan';
import { KTextInput, Button, C, Card, Chips, ErrorText, Field, FONT, fmtNum, Header, Label, Loading, s, Screen, sportIcon, sportLabel, SPORTS, Text } from '../ui';
import { sessionStatus } from '../adjust';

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

  if (plan === undefined) return <Screen><Header title="Mi plan" onBack={nav.canGoBack ? nav.back : undefined} /><Loading /></Screen>;
  if (!plan || editing) {
    return <PlanWizard profile={profile} nav={nav} prev={plan?.config as Partial<PlanConfig> | undefined}
      onCancel={plan ? () => setEditing(false) : undefined}
      onSaved={(p) => { setPlan(p); setEditing(false); }} />;
  }
  return <PlanView profile={profile} nav={nav} plan={plan} setPlan={setPlan} onRedo={() => setEditing(true)} error={error} reload={load} />;
}

function PlanView({ profile, nav, plan, setPlan, onRedo, error, reload }: { profile: Profile; nav: Nav; plan: Plan; setPlan: (p: Plan | null) => void; onRedo: () => void; error: string | null; reload: () => void }) {
  const [calKey, setCalKey] = useState(0);
  return (
    <Screen>
      <Header title="Mi plan" onBack={nav.canGoBack ? nav.back : undefined} />
      <KeyboardScroll contentContainerStyle={s.content}>
        <CalendarSection profile={profile} nav={nav} refreshKey={calKey} onChanged={reload} />
        <Text style={[s.h2, { marginTop: 4 }]}>📋 Plan completo</Text>
        <PlanBody profile={profile} nav={nav} plan={plan} setPlan={(p) => { setPlan(p); setCalKey((k) => k + 1); }} onRedo={onRedo} error={error} />
      </KeyboardScroll>
    </Screen>
  );
}

// Contenido de «Mi plan». compact = en Home: desde esta semana y unas cuantas semanas, con liga al plan completo.
export function PlanBody({ profile, nav, plan, setPlan, onRedo, error, compact }: {
  profile: Profile; nav: Nav; plan: Plan; setPlan: (p: Plan | null) => void; onRedo?: () => void; error?: string | null; compact?: boolean;
}) {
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
  const [err, setErr] = useState(error ?? null);
  const [showAll, setShowAll] = useState(false);
  const [edit, setEdit] = useState<EditTarget>(null);

  const curIdx = Math.max(0, weeks.findIndex(([w]) => w >= curWeek));
  const shown = compact && !showAll ? weeks.slice(curIdx, curIdx + 3) : weeks;
  // En Home: el ajuste de 2 semanas y Rehacer/Borrar solo aparecen al abrir el plan completo
  const full = !compact || showAll;
  return (
    <>
        <Card style={{ borderColor: C.accent }}>
          <Text style={s.h2}>{goal?.icon} {plan.goal === 'custom' ? String(plan.config.goalText ?? 'Mi meta') : goal?.label ?? plan.goal}</Text>
          {plan.config.eventDate ? <Text style={[s.body, { color: C.accent, fontFamily: FONT[700] }]}>🏁 Evento: {range(String(plan.config.eventDate), String(plan.config.eventDate)).split(' – ')[0]}</Text> : null}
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

        {full ? <PlanReviewCard profile={profile} plan={plan} setPlan={setPlan} /> : null}

        {shown.map(([w, list]) => {
          const i = weeks.findIndex(([x]) => x === w);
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
                  <Pressable key={x.id} onPress={() => { tap(); setEdit({ session: x }); }} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8, borderTopWidth: 1, borderTopColor: C.line }}>
                    <Text style={{ width: 34, color: x.day === today ? C.accent : C.dim, fontFamily: FONT[700], fontSize: 12 }}>{DOW[(d.getDay() + 6) % 7]} {d.getDate()}</Text>
                    <View style={{ flex: 1 }}>
                      <Text style={s.body}>{KIND_ICON[x.kind as Kind] ?? '•'} {x.title} <Text style={s.dim}>· {x.minutes} min{x.edited ? ' · 📌' : ''}</Text></Text>
                      <Text style={s.hint} numberOfLines={1}>{sportIcon(x.sport)} {sportLabel(x.sport)}</Text>
                    </View>
                    <Text style={{ fontSize: 15, color: st === 'done' ? C.accent : st === 'partial' ? C.gold : C.dim }}>
                      {st === 'done' ? '✓' : st === 'partial' ? '½' : st === 'missed' ? '–' : '›'}
                    </Text>
                  </Pressable>
                );
              })}
              {!past ? (
                <Pressable onPress={() => { tap(); const d = [w, ...range7(w)].find((x) => x >= today) ?? w; setEdit({ newDay: d }); }} style={{ paddingTop: 10, borderTopWidth: 1, borderTopColor: C.line }}>
                  <Text style={{ color: C.accent, fontFamily: FONT[700] }}>＋ Agregar sesión</Text>
                </Pressable>
              ) : null}
            </Card>
          );
        })}

        {compact && weeks.length > shown.length ? (
          <Button title={`Ver plan completo (${weeks.length} semanas)`} kind="ghost" onPress={() => { tap(); setShowAll(true); }} style={{ marginBottom: 14 }} />
        ) : null}
        {full ? (
        <Card>
          <Text style={s.hint}>✓ = ese día hiciste al menos 60% del esfuerzo planeado (cualquier deporte cuenta). Toca una sesión para cambiarla, moverla o borrarla; 📌 = la editaste tú y el ajuste automático la respeta.</Text>
          <View style={{ flexDirection: 'row', gap: 10, marginTop: 12 }}>
            <Button title="🔁 Rehacer plan" kind="ghost" onPress={onRedo ?? (() => nav.push({ name: 'plan' }))} style={{ flex: 1 }} />
            <Button title="Borrar plan" kind="danger" onPress={async () => {
              if (!(await confirm('¿Borrar el plan?', 'Tus entrenos no se borran; solo el plan y sus recordatorios.', 'Borrar'))) return;
              await api.planDelete(profile.token).catch(() => {}); setPlan(null);
            }} style={{ flex: 1 }} />
          </View>
        </Card>
        ) : null}
        {compact && showAll ? <Button title="Ver menos" kind="ghost" onPress={() => { tap(); setShowAll(false); }} style={{ marginBottom: 14 }} /> : null}
      <SessionEditor profile={profile} target={edit} onClose={() => setEdit(null)} onSaved={setPlan} />
    </>
  );
}

const range7 = (w: string) => Array.from({ length: 6 }, (_, i) => ymd(addDays(parseYmd(w), i + 1)));

function PlanWizard({ profile, nav, prev, onSaved, onCancel }: { profile: Profile; nav: Nav; prev?: Partial<PlanConfig>; onSaved: (p: Plan) => void; onCancel?: () => void }) {
  const nextMonday = weekStart(ymd(addDays(new Date(), 7)));
  const thisMonday = weekStart(ymd(new Date()));
  const [goal, setGoal] = useState<Goal>(prev?.goal ?? 'fitness');
  const [level, setLevel] = useState<Level>(prev?.level ?? 'intermediate');
  const [days, setDays] = useState<number[]>(prev?.weekdays ?? DEFAULT_DAYS.intermediate);
  const [weeks, setWeeks] = useState(prev?.eventDate ? 'event' : String(prev?.weeks ?? 8));
  const [goalText, setGoalText] = useState(prev?.goalText ?? '');
  const [eventDate, setEventDate] = useState(prev?.eventDate && prev.eventDate > ymd(new Date()) ? prev.eventDate : ymd(addDays(new Date(), 84)));
  const [models, setModels] = useState<{ id: string; label: string }[] | null>(null);
  const [modelsMsg, setModelsMsg] = useState<string | null>(null);
  const [cardio, setCardio] = useState<Sport[]>(prev?.cardio ?? ['run']);
  const [startOpt, setStartOpt] = useState<'this' | 'next' | 'pick'>('this');
  const [pick, setPick] = useState(nextMonday);
  const [baseline, setBaseline] = useState<number | null>(null);
  const [preview, setPreview] = useState<Session[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [paused, setPaused] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const [notes, setNotes] = useState((prev as { notes?: string } | undefined)?.notes ?? '');
  const [method, setMethod] = useState<'rules' | 'key' | 'paste'>('rules');
  const [source, setSource] = useState<'rules' | 'key' | 'paste'>('rules');
  const [ai, setAi] = useState<AiSettings | null>(null);
  const [aiEdit, setAiEdit] = useState<AiSettings>({ provider: 'gemini', key: '', model: PROVIDERS.gemini.model });
  const [editingAi, setEditingAi] = useState(false);
  const [recent, setRecent] = useState('');
  const [copied, setCopied] = useState(false);
  useEffect(() => { loadAi().then((a) => { setAi(a); if (a) setAiEdit(a); }); }, []);
  useEffect(() => { api.myActivities(profile.token, 80).then((l) => setRecent(recentSummary(l))).catch(() => setRecent('')); }, [profile.token]);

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
  const useEvent = weeks === 'event';
  // Si el evento está a más de 52 semanas, el plan arranca 52 semanas antes (antes de eso: entrena como siempre)
  const MAX_WEEKS = 52;
  const farStart = useEvent && weeksUntil(start, eventDate) > MAX_WEEKS ? weekStart(ymd(addDays(parseYmd(eventDate), -(MAX_WEEKS - 1) * 7))) : null;
  const planStart = farStart ?? start;
  const nWeeks = useEvent ? weeksUntil(planStart, eventDate) : Number(weeks);
  const cfg: PlanConfig = { goal, goalText: goal === 'custom' ? goalText : undefined, level, weekdays: [...days].sort(), weeks: nWeeks, start: planStart,
    eventDate: useEvent ? eventDate : null, cardio, baseline };
  const prompt = useMemo(() => buildPrompt(cfg, profile, recent, notes), [goal, goalText, level, days, weeks, eventDate, start, cardio, baseline, recent, notes, profile]);
  const check = () => {
    setError(null);
    if (goal === 'custom' && goalText.trim().length < 3) { setError('Escribe qué quieres lograr.'); return false; }
    if (days.length < 2) { setError('Escoge al menos 2 días por semana.'); return false; }
    if (useEvent && eventDate <= ymd(new Date())) { setError('La fecha del evento tiene que ser después de hoy.'); return false; }
    return true;
  };
  const build = () => {
    if (!check()) return;
    const p = generatePlan(cfg);
    if (!p.length) return setError('No quedó ninguna sesión: revisa los días y la fecha de inicio.');
    setSource('rules');
    setPreview(p);
  };
  const buildWithKey = async () => {
    if (!check()) return;
    setInfo(null);
    if (!ai) { setEditingAi(true); return setError('Primero guarda tu llave de IA.'); }
    setBusy(true); setElapsed(0);
    const ctl = new AbortController();
    abortRef.current = ctl;
    const t0 = Date.now();
    const tick = setInterval(() => setElapsed(Math.round((Date.now() - t0) / 1000)), 1000);
    // Que no se apague la pantalla mientras la IA trabaja
    activateKeepAwakeAsync('ai-plan').catch(() => {});
    // Si te sales de la app, al regresar se retoma donde iba
    const waitActive = () =>
      AppState.currentState === 'active'
        ? Promise.resolve()
        : new Promise<void>((res) => {
            setPaused(true);
            const sub = AppState.addEventListener('change', (st) => {
              if (st === 'active' || ctl.signal.aborted) { sub.remove(); setPaused(false); res(); }
            });
          });
    try {
      const { sessions, model } = await generateAiPlan(ai, cfg, profile, recent, notes, (done, total) => setProgress({ done, total }), ctl.signal, waitActive);
      if (model !== ai.model) {
        const next = { ...ai, model };
        setAi(next); saveAi(next);
        setInfo(`«${ai.model}» no funcionó (ya no existe, sin cupo o muy lento), así que lo hice con «${model}» y lo dejé como tu modelo.`);
      }
      setSource('key');
      setPreview(sessions);
    } catch (e) {
      if (!ctl.signal.aborted) setError((e as Error).message + ' Prueba con un modelo «Flash» o con «IA copiar y pegar».');
    } finally {
      clearInterval(tick);
      try { deactivateKeepAwake('ai-plan'); } catch {}
      setPaused(false);
      abortRef.current = null;
      setBusy(false); setProgress(null);
    }
  };
  useEffect(() => () => abortRef.current?.abort(), []);
  const openAi = async (t: (typeof pasteTargets)[number]) => {
    if (!check()) return;
    tap();
    try { await copyText(prompt); setCopied(true); } catch {}
    const url = t.url(prompt);
    if (url && url.length < 7500) Linking.openURL(url);
    else if (t.home) Linking.openURL(t.home);
  };
  const pasteAnswer = async () => {
    setError(null);
    const text = await pasteText();
    if (!text.trim()) return setError('No hay nada copiado. En la app de IA copia toda la respuesta y vuelve a tocar «Pegar respuesta».');
    try {
      setSource('paste');
      setPreview(parseAiPlan(text, cfg));
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const save = async () => {
    if (!preview) return;
    setBusy(true);
    try {
      const p = await api.planSave(profile.token, goal, { ...cfg, notes, source }, preview, true);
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
        <KeyboardScroll contentContainerStyle={s.content}>
          <Card style={{ borderColor: C.accent }}>
            <Text style={s.h2}>{GOALS.find((g) => g.value === goal)?.icon} {goal === 'custom' ? goalText.trim() : GOALS.find((g) => g.value === goal)?.label}</Text>
            {useEvent ? <Text style={[s.body, { color: C.accent, fontFamily: FONT[700] }]}>🏁 Evento: {range(eventDate, eventDate).split(' – ')[0]} · faltan {nWeeks} semanas</Text> : null}
            <Text style={s.dim}>{range(preview[0].day, preview[preview.length - 1].day)} · {preview.length} sesiones · {source === 'rules' ? 'hecho con reglas' : `hecho con IA${source === 'key' && ai ? ` (${PROVIDERS[ai.provider].label})` : ''}`}</Text>
            <Text style={[s.hint, { marginTop: 10 }]}>Esfuerzo por semana</Text>
            <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 4, height: 70, marginTop: 6 }}>
              {loads.map((l, i) => (
                <View key={i} style={{ flex: 1, height: Math.max(6, (l / max) * 70), borderRadius: 4, backgroundColor: (i + 1) % 4 === 0 && source === 'rules' ? C.blue : C.accent }} />
              ))}
            </View>
            <Text style={[s.hint, { marginTop: 6 }]}>{source === 'rules' ? `Sube poco a poco; las barras azules son semanas de descarga para recuperarte.${baseline ? ` Arranca cerca de lo que ya haces (~${fmtNum(baseline)} pts/semana).` : ''}` : 'Revisa que te suene razonable. El esfuerzo de cada sesión lo calcula la app según su tipo y duración.'}</Text>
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
          {info ? <Text style={[s.hint, { color: C.accent, marginBottom: 8 }]}>ℹ️ {info}</Text> : null}
          <ErrorText>{error}</ErrorText>
          <Button title="Guardar plan" onPress={save} loading={busy} />
          {source !== 'rules' ? <Button title="Pedir otro a la IA" kind="ghost" onPress={() => { setPreview(null); if (source === 'key') buildWithKey(); }} style={{ marginTop: 10 }} /> : null}
          <Button title="Cambiar respuestas" kind="ghost" onPress={() => setPreview(null)} style={{ marginTop: 10 }} />
        </KeyboardScroll>
      </Screen>
    );
  }

  return (
    <Screen>
      <Header title="Crear mi plan" onBack={onCancel ?? (nav.canGoBack ? nav.back : undefined)} />
      <KeyboardScroll contentContainerStyle={s.content}>
        <Card>
          <Label>¿Qué quieres lograr?</Label>
          <Chips value={goal} onChange={setGoal} options={GOALS.map((g) => ({ value: g.value, label: `${g.icon} ${g.label}` }))} />
          <Text style={[s.hint, { marginTop: -6, marginBottom: 12 }]}>{GOALS.find((g) => g.value === goal)?.help}</Text>
          {goal === 'custom' ? (
            <>
              <Field label="¿Qué quieres lograr?" value={goalText} onChangeText={setGoalText} maxLength={80}
                placeholder="Ej.: Ironman 70.3 Cozumel, trail de 50 km, cruzar 5 km nadando…" />
              {goalText.trim().length >= 3 ? (
                <Text style={[s.hint, { marginTop: -6, marginBottom: 12 }]}>
                  Con reglas lo armamos como «{GOALS.find((g) => g.value === detectGoal(goalText))?.label}». Con IA se usa tal cual lo escribiste.
                </Text>
              ) : null}
            </>
          ) : null}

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
          <Chips value={weeks} onChange={setWeeks} options={[...['4', '6', '8', '12', '16'].map((w) => ({ value: w, label: `${w} semanas` })), { value: 'event', label: '📅 Fecha del evento' }]} />
          {useEvent ? (
            <>
              <Text style={[s.dim, { marginBottom: 8 }]}>¿Cuándo es tu competencia?</Text>
              <DatePicker value={eventDate} onChange={setEventDate} min={ymd(addDays(new Date(), 7))} max={ymd(addDays(new Date(), 730))} />
              <Text style={[s.hint, { marginTop: -4, marginBottom: 14 }]}>
                {nWeeks} semanas de preparación{nWeeks < 6 ? ' (poco tiempo: el plan será conservador)' : ''}. El plan termina con la prueba ese día.
                {farStart ? ` Como falta más de un año, las 52 semanas de plan empiezan el ${range(farStart, farStart).split(' – ')[0]} ${parseYmd(farStart).getFullYear()}` : ''}
              </Text>
            </>
          ) : null}

          <Label>Empieza</Label>
          <Chips value={startOpt} onChange={setStartOpt} options={[{ value: 'this', label: 'Esta semana' }, { value: 'next', label: 'Próximo lunes' }, { value: 'pick', label: '📅 Otra fecha' }]} />
          {startOpt === 'pick' ? <DatePicker value={pick} onChange={setPick} min={ymd(new Date())} /> : null}

          <Field label="Notas (opcional, las lee la IA)" value={notes} onChangeText={setNotes} multiline maxLength={1000}
            placeholder="Ej.: juego fútbol los martes, me duele la rodilla, solo tengo 45 min entre semana…" style={[s.input, { minHeight: 70, textAlignVertical: 'top' }]} />

          <Label>¿Cómo lo armamos?</Label>
          {([
            ['rules', '📐', 'Con reglas', 'Gratis e instantáneo. Progresión probada, sin IA.'],
            ['key', '🔑', 'IA con mi llave', 'Automático: la app le pregunta a tu IA (Gemini, Claude o ChatGPT).'],
            ['paste', '📋', 'IA copiar y pegar', 'Gratis con la IA que ya usas: copias el mensaje, pegas su respuesta.'],
          ] as const).map(([k, icon, title, help]) => (
            <Pressable key={k} onPress={() => { tap(); setMethod(k); setError(null); }}>
              <View style={{ flexDirection: 'row', gap: 12, alignItems: 'center', padding: 12, borderRadius: 14, marginBottom: 8,
                borderWidth: 1.5, borderColor: method === k ? C.accent : C.line, backgroundColor: method === k ? 'rgba(198,244,50,0.08)' : C.card2 }}>
                <Text style={{ fontSize: 24 }}>{icon}</Text>
                <View style={{ flex: 1 }}>
                  <Text style={[s.body, { fontFamily: FONT[800] }]}>{title}</Text>
                  <Text style={s.hint}>{help}</Text>
                </View>
                <View style={{ width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: method === k ? C.accent : C.dim, alignItems: 'center', justifyContent: 'center' }}>
                  {method === k ? <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: C.accent }} /> : null}
                </View>
              </View>
            </Pressable>
          ))}

          {method === 'key' ? (
            ai && !editingAi ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginVertical: 6 }}>
                <Text style={s.dim}>Tu IA: {PROVIDERS[ai.provider].icon} {PROVIDERS[ai.provider].label} · {ai.model}</Text>
                <Pressable onPress={() => setEditingAi(true)} hitSlop={8}><Text style={{ color: C.accent, fontFamily: FONT[700] }}>Cambiar</Text></Pressable>
              </View>
            ) : (
              <View style={{ backgroundColor: C.card2, borderRadius: 14, padding: 12, marginBottom: 10, borderWidth: 1, borderColor: C.line }}>
                <Text style={[s.body, { fontFamily: FONT[800], marginBottom: 8 }]}>Mi IA</Text>
                <Chips value={aiEdit.provider} onChange={(v: Provider) => { setModels(null); setModelsMsg(null); setAiEdit({ provider: v, key: aiEdit.provider === v ? aiEdit.key : '', model: PROVIDERS[v].model }); }}
                  options={(['gemini', 'claude', 'openai'] as Provider[]).map((p) => ({ value: p, label: `${PROVIDERS[p].icon} ${PROVIDERS[p].label}${PROVIDERS[p].free ? ' (gratis)' : ''}` }))} />
                <Text style={[s.hint, { marginTop: -6, marginBottom: 8 }]}>{PROVIDERS[aiEdit.provider].keyHelp}</Text>
                <Button title={`Sacar mi llave de ${PROVIDERS[aiEdit.provider].label}`} kind="ghost" onPress={() => Linking.openURL(PROVIDERS[aiEdit.provider].keyUrl)} style={{ marginBottom: 10 }} />
                <Text style={s.label}>Llave (API key)</Text>
                <KTextInput value={aiEdit.key} onChangeText={(t) => setAiEdit({ ...aiEdit, key: t.trim() })} secureTextEntry autoCapitalize="none" autoCorrect={false}
                  placeholder="Pégala aquí" placeholderTextColor={C.dim} style={[s.input, { marginBottom: 6 }]} />
                <Pressable onPress={async () => { const t = (await pasteText()).trim(); if (t) setAiEdit({ ...aiEdit, key: t }); }} style={{ marginBottom: 10 }}>
                  <Text style={{ color: C.accent, fontFamily: FONT[700] }}>📋 Pegar llave</Text>
                </Pressable>
                <Text style={s.label}>Modelo</Text>
                <Button title={models ? '↻ Volver a cargar modelos' : '🔎 Ver modelos disponibles'} kind="ghost" disabled={aiEdit.key.length < 20}
                  onPress={async () => {
                    setModelsMsg('Cargando…'); setModels(null);
                    try {
                      const raw = await listModels(aiEdit.provider, aiEdit.key);
                      const l = aiEdit.provider === 'gemini' ? rankGemini(raw.map((m) => m.id)).map((id) => raw.find((m) => m.id === id)!) : raw;
                      setModels(l); setModelsMsg(l.length ? null : 'Tu llave no tiene modelos de texto disponibles.');
                      if (l.length && !l.some((m) => m.id === aiEdit.model)) setAiEdit({ ...aiEdit, model: l.find((m) => m.id === PROVIDERS[aiEdit.provider].model)?.id ?? l[0].id });
                    } catch (e) { setModelsMsg((e as Error).message); }
                  }} style={{ marginBottom: 8 }} />
                {modelsMsg ? <Text style={[s.hint, { marginBottom: 8 }]}>{modelsMsg}</Text> : null}
                {models?.length ? (
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 8 }}>
                    {models.slice(0, 24).map((m) => {
                      const on = m.id === aiEdit.model;
                      return (
                        <Pressable key={m.id} onPress={() => { tap(); setAiEdit({ ...aiEdit, model: m.id }); }}>
                          <View style={{ paddingVertical: 7, paddingHorizontal: 12, borderRadius: 999, borderWidth: 1, borderColor: on ? C.accent : C.line, backgroundColor: on ? C.accent : C.card }}>
                            <Text style={{ color: on ? C.accentText : C.text, fontFamily: FONT[600], fontSize: 13 }}>{m.label}{aiEdit.provider === 'gemini' && geminiFree(m.id) ? ' · gratis' : ''}</Text>
                          </View>
                        </Pressable>
                      );
                    })}
                  </View>
                ) : null}
                <KTextInput value={aiEdit.model} onChangeText={(t) => setAiEdit({ ...aiEdit, model: t.trim() })} autoCapitalize="none" autoCorrect={false}
                  placeholderTextColor={C.dim} style={[s.input, { marginBottom: 6 }]} />
                <Text style={[s.hint, { marginBottom: 10 }]}>Pega tu llave y toca «Ver modelos disponibles» para escoger de la lista de tu cuenta (o escribe el nombre). Con Gemini gratis usa uno marcado «gratis»; los Pro o preview suelen pedir facturación.</Text>
                <Text style={[s.hint, { marginBottom: 10 }]}>🔒 Tu llave se guarda solo en este teléfono y se usa directo con {PROVIDERS[aiEdit.provider].label}; nunca pasa por el servidor de Reto Fitness.</Text>
                <View style={{ flexDirection: 'row', gap: 10 }}>
                  <Button title="Guardar llave" disabled={aiEdit.key.length < 20 || !aiEdit.model} style={{ flex: 1 }}
                    onPress={async () => { await saveAi(aiEdit); setAi(aiEdit); setEditingAi(false); setError(null); success(); }} />
                  {ai ? <Button title="Borrar" kind="danger" onPress={async () => { await clearAi(); setAi(null); setAiEdit({ provider: 'gemini', key: '', model: PROVIDERS.gemini.model }); }} /> : null}
                </View>
              </View>
            )
          ) : null}

          {method === 'paste' ? (
            <View style={{ backgroundColor: C.card2, borderRadius: 14, padding: 12, marginBottom: 10, borderWidth: 1, borderColor: C.line }}>
              <Text style={[s.body, { fontFamily: FONT[800] }]}>1. Abre tu IA con el mensaje</Text>
              <Text style={[s.hint, { marginBottom: 8 }]}>Copiamos el mensaje con tus datos. ChatGPT y Claude se abren con él ya escrito; en las demás solo pégalo y envíalo.</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 8 }}>
                {pasteTargets.map((t) => (
                  <Pressable key={t.id} onPress={() => openAi(t)}>
                    <View style={{ paddingVertical: 9, paddingHorizontal: 14, borderRadius: 999, borderWidth: 1, borderColor: C.line, backgroundColor: C.card }}>
                      <Text style={{ color: C.text, fontFamily: FONT[700] }}>{t.icon} {t.id === 'other' ? 'Solo copiar' : t.label}</Text>
                    </View>
                  </Pressable>
                ))}
              </View>
              {copied ? <Text style={[s.hint, { color: C.accent, marginBottom: 8 }]}>✓ Mensaje copiado</Text> : null}
              <Text style={[s.body, { fontFamily: FONT[800], marginTop: 4 }]}>2. Copia toda su respuesta y regresa</Text>
              <Button title="📋 Pegar respuesta" onPress={pasteAnswer} style={{ marginTop: 8 }} />
            </View>
          ) : null}

          <ErrorText>{error}</ErrorText>
          {method === 'rules' ? <Button title="Generar plan" onPress={build} /> : null}
          {method === 'key' && ai && !editingAi ? <Button title={`✨ Generar con ${PROVIDERS[ai.provider].label}`} onPress={buildWithKey} loading={busy} /> : null}
          {busy ? (
            <View style={{ marginTop: 8, alignItems: 'center' }}>
              <Text style={[s.hint, { textAlign: 'center' }]}>
                {progress && progress.total > 1 ? `La IA va en el bloque ${Math.min(progress.done + 1, progress.total)} de ${progress.total} (8 semanas cada uno)` : 'La IA está armando tu plan…'} · {Math.floor(elapsed / 60)}:{String(elapsed % 60).padStart(2, '0')}
              </Text>
              <Text style={[s.hint, { textAlign: 'center', marginTop: 4 }]}>{paused ? '⏸️ En pausa: sigue en cuanto regreses a la app.' : 'Mantén la app abierta; la pantalla no se apagará. Si sales, se retoma al volver.'}</Text>
              {progress && progress.total > 1 ? (
                <View style={{ height: 6, alignSelf: 'stretch', backgroundColor: C.line, borderRadius: 3, marginTop: 8, overflow: 'hidden' }}>
                  <View style={{ height: 6, width: `${Math.round((progress.done / progress.total) * 100)}%`, backgroundColor: C.accent }} />
                </View>
              ) : null}
              <Button title="Cancelar" kind="ghost" onPress={() => { abortRef.current?.abort(); }} style={{ marginTop: 8 }} />
            </View>
          ) : ai && method === 'key' && !editingAi && planBlocks(cfg).length > 1 ? (
            <Text style={[s.hint, { marginTop: 8, textAlign: 'center' }]}>Tu plan es largo: la IA lo arma en {planBlocks(cfg).length} bloques. Con un modelo Flash tarda 1–3 min.</Text>
          ) : null}
          <Text style={[s.hint, { marginTop: 10 }]}>Es una guía general, no consejo médico. Si tienes alguna lesión o condición, consulta a un profesional antes de subir la intensidad.</Text>
        </Card>
      </KeyboardScroll>
    </Screen>
  );
}
