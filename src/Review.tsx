// Actualización del plan cada 2 semanas.
// - Automática: al abrir la app, si ya tocaba, se ajustan las próximas 2 semanas (con tu IA si el plan se hizo con
//   «IA con mi llave»; si no, con reglas) y te avisamos qué cambió.
// - Manual: «Actualizar ahora» o «Ajustar con IA» con una nota (lesión, viaje, etc.).
import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { useEffect, useState } from 'react';
import { Linking, Pressable, View } from 'react-native';
import { api, type Plan, type Profile } from './api';
import { REVIEW_DAYS, reviewDecision, reviewDue, reviewStats, reviewWindow, rulesAdjust } from './adjust';
import { aiAdjust, buildAdjustPrompt, loadAi, parseAdjust, pasteTargets, PROVIDERS } from './aiPlan';
import { addDays, parseYmd, range, ymd } from './dates';
import { tap } from './haptics';
import type { Nav } from './nav';
import { copyText, pasteText } from './platform';
import { Button, C, Card, ErrorText, Field, FONT, s, Text } from './ui';

const shortDate = (d: string) => range(d, d).split(' – ')[0];

export async function runReview(profile: Profile, plan: Plan, mode: 'auto' | 'rules' | 'ai', note = '', signal?: AbortSignal)
  : Promise<{ plan: Plan; summary: string; method: string }> {
  const today = ymd(new Date());
  const { from, to } = reviewWindow(plan, today);
  const next = ymd(addDays(parseYmd(today), REVIEW_DAYS));
  const stats = reviewStats(plan, today);
  // Primero decide si vale la pena cambiar algo (en «Ajustar con IA» con nota siempre se ajusta)
  if (mode !== 'ai') {
    const d = reviewDecision(plan, today);
    if (!d.needed) {
      const p = await api.planReviewOk(profile.token, d.message, next);
      return { plan: p, summary: d.message, method: 'none' };
    }
  }
  const wantAi = mode === 'ai' || (mode === 'auto' && plan.config.source === 'key');
  if (wantAi) {
    const ai = await loadAi();
    if (ai) {
      try {
        const r = await aiAdjust(ai, plan, profile, from, to, stats, note, signal);
        const p = await api.planAdjust(profile.token, from, to, r.sessions, mode === 'ai' ? 'manual-ai' : 'ai', r.summary, next);
        return { plan: p, summary: r.summary, method: `${PROVIDERS[ai.provider].label}` };
      } catch (e) {
        if (mode === 'ai') throw e;   // si lo pediste con IA, te decimos qué falló; en automático seguimos con reglas
      }
    } else if (mode === 'ai') throw new Error('Primero guarda tu llave de IA (en «Crear mi plan» → «IA con mi llave»), o usa «Copiar y pegar».');
  }
  const r = rulesAdjust(plan, today);
  const p = await api.planAdjust(profile.token, r.from, r.to, r.sessions, 'rules', r.summary, next);
  return { plan: p, summary: r.summary, method: 'reglas' };
}

// Evita que dos pantallas ajusten al mismo tiempo
let running: Promise<{ plan: Plan; summary: string; method: string } | null> | null = null;
export function autoReviewOnce(profile: Profile) {
  if (!running) {
    running = (async () => {
      const plan = await api.planGet(profile.token);
      if (!plan || !reviewDue(plan)) return null;
      return await runReview(profile, plan, 'auto');
    })().finally(() => { setTimeout(() => { running = null; }, 1000); });
  }
  return running;
}

const SEEN = 'reto.reviewSeen';

// Tarjeta de Inicio: hace el ajuste si ya tocaba y te cuenta qué cambió
export function AutoReviewCard({ profile, nav }: { profile: Profile; nav: Nav }) {
  const [info, setInfo] = useState<{ summary: string; method: string; key: string } | null>(null);
  const [working, setWorking] = useState(false);
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const plan = await api.planGet(profile.token);
        if (!plan) return;
        let summary: string | null = null, method = '', key = '';
        if (reviewDue(plan)) {
          if (alive) setWorking(true);
          const r = await autoReviewOnce(profile);
          if (r) { summary = r.summary; method = r.method; key = `${r.plan.id}:${r.plan.last_review}:${r.plan.adjustments?.length ?? 0}`; }
        } else if (plan.last_review && plan.adjustments?.[0]?.summary) {
          summary = plan.adjustments[0].summary; method = plan.adjustments[0].method;
          key = `${plan.id}:${plan.last_review}:${plan.adjustments.length}`;
        }
        if (!summary) return;
        const seen = await AsyncStorage.getItem(SEEN).catch(() => null);
        if (alive && seen !== key) setInfo({ summary, method, key });
      } catch { /* sin conexión: se intenta la próxima vez */ }
      finally { if (alive) setWorking(false); }
    })();
    return () => { alive = false; };
  }, [profile]);

  if (working) return <Card><Text style={s.dim}>🔄 Revisando cómo te fue estas 2 semanas…</Text></Card>;
  if (!info) return null;
  const close = () => { tap(); AsyncStorage.setItem(SEEN, info.key).catch(() => {}); setInfo(null); };
  const none = info.method === 'none';
  return (
    <Card style={{ borderColor: C.accent }}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-start' }}>
        <Text style={[s.body, { fontFamily: FONT[800], flex: 1 }]}>{none ? '✅ Revisé tus últimas 2 semanas' : '🔄 Ajusté tus próximas 2 semanas'}</Text>
        <Pressable onPress={close} hitSlop={12}><Text style={{ color: C.dim, fontSize: 18 }}>✕</Text></Pressable>
      </View>
      <Text style={[s.body, { marginTop: 6, fontSize: 14 }]}>{info.summary}</Text>
      <Text style={[s.hint, { marginTop: 4 }]}>{none ? 'Tu plan sigue igual. Te vuelvo a revisar en 2 semanas.' : `${info.method === 'rules' || info.method === 'reglas' ? 'Con reglas' : 'Con tu IA'} · lo que tú editaste no se tocó.`}</Text>
      <Button title="Ver mi plan" kind="ghost" onPress={() => { close(); nav.push({ name: 'plan' }); }} style={{ marginTop: 10 }} />
    </Card>
  );
}

// Tarjeta en «Mi plan»: próxima actualización, historial y ajuste manual con IA
export function PlanReviewCard({ profile, plan, setPlan }: { profile: Profile; plan: Plan; setPlan: (p: Plan) => void }) {
  const today = ymd(new Date());
  const [busy, setBusy] = useState<'rules' | 'ai' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [aiOpen, setAiOpen] = useState(false);
  const [note, setNote] = useState('');
  const [hasKey, setHasKey] = useState<boolean | null>(null);
  const [copied, setCopied] = useState(false);
  const [showAll, setShowAll] = useState(false);
  useEffect(() => { loadAi().then((a) => setHasKey(!!a)); }, []);
  const ended = today > plan.ends_on;
  const { from, to } = reviewWindow(plan, today);

  const run = async (mode: 'rules' | 'ai') => {
    tap(); setBusy(mode); setError(null); setMsg(null);
    try {
      const r = await runReview(profile, plan, mode, note);
      setPlan(r.plan); setMsg(r.summary); setAiOpen(false); setNote('');
    } catch (e) { setError((e as Error).message); } finally { setBusy(null); }
  };
  const prompt = () => buildAdjustPrompt(plan, profile, from, to, reviewStats(plan, today), note);
  const pasteAnswer = async () => {
    setError(null);
    try {
      const text = await pasteText();
      if (!text) return setError('No hay nada copiado. Copia toda la respuesta de la IA.');
      const r = parseAdjust(text, plan, from, to);
      const p = await api.planAdjust(profile.token, from, to, r.sessions, 'manual-ai', r.summary, ymd(addDays(parseYmd(today), REVIEW_DAYS)));
      setPlan(p); setMsg(r.summary); setAiOpen(false); setNote(''); setCopied(false);
    } catch (e) { setError((e as Error).message); }
  };

  const adj = plan.adjustments ?? [];
  return (
    <Card>
      <Text style={s.h2}>🔄 Se ajusta cada 2 semanas</Text>
      <Text style={s.hint}>Cada 2 semanas la app revisa lo que hiciste y tus señales de Garmin (HRV, pulso, Body Battery, sueño) Si vas bien, tu plan se queda igual; si te alejaste o hay cansancio, acomoda las 2 semanas que siguen. Lo que tú edites se respeta.</Text>
      {!ended ? (
        <Text style={[s.body, { marginTop: 8 }]}>Próxima actualización: <Text style={{ fontFamily: FONT[800], color: C.accent }}>{plan.next_review ? (plan.next_review <= today ? 'hoy' : shortDate(plan.next_review)) : '—'}</Text></Text>
      ) : null}
      {msg ? <Text style={[s.body, { marginTop: 8, color: C.accent }]}>✓ {msg}</Text> : null}
      <ErrorText>{error}</ErrorText>
      {!ended ? (
        <View style={{ flexDirection: 'row', gap: 10, marginTop: 10 }}>
          <Button title="Revisar ahora" kind="ghost" onPress={() => run('rules')} loading={busy === 'rules'} disabled={!!busy} style={{ flex: 1 }} />
          <Button title="✨ Ajustar con IA" kind={aiOpen ? 'primary' : 'ghost'} onPress={() => { tap(); setAiOpen(!aiOpen); }} disabled={!!busy} style={{ flex: 1 }} />
        </View>
      ) : null}
      {aiOpen ? (
        <View style={{ marginTop: 12 }}>
          <Field label="¿Algo que deba saber la IA? (opcional)" value={note} onChangeText={setNote} multiline maxLength={600}
            placeholder="Ej.: me duele la rodilla, el 20 me voy de viaje 5 días, quiero más bici…" style={[s.input, { minHeight: 64, textAlignVertical: 'top' }]} />
          <Text style={[s.hint, { marginBottom: 8 }]}>Ajusta del {shortDate(from)} al {shortDate(to)} con lo que hiciste las últimas 2 semanas.</Text>
          {hasKey ? (
            <>
              <Button title="✨ Ajustar con mi IA" onPress={() => run('ai')} loading={busy === 'ai'} disabled={!!busy} />
              {busy === 'ai' ? <Text style={[s.hint, { textAlign: 'center', marginTop: 6 }]}>Tarda unos segundos… mantén la app abierta.</Text> : null}
            </>
          ) : null}
          <Text style={[s.body, { fontFamily: FONT[800], marginTop: hasKey ? 14 : 0 }]}>{hasKey ? 'O copiar y pegar:' : 'Copiar y pegar en tu app de IA:'}</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 }}>
            {pasteTargets.map((t) => (
              <Pressable key={t.id} onPress={async () => {
                tap();
                const pr = prompt();
                try { await copyText(pr); setCopied(true); } catch { /* */ }
                const url = t.url(pr);
                if (url && url.length < 7500) Linking.openURL(url); else if (t.home) Linking.openURL(t.home);
              }}>
                <View style={{ paddingVertical: 8, paddingHorizontal: 12, borderRadius: 999, borderWidth: 1, borderColor: C.line, backgroundColor: C.card2 }}>
                  <Text style={{ color: C.text, fontFamily: FONT[700], fontSize: 13 }}>{t.icon} {t.id === 'other' ? 'Solo copiar' : t.label}</Text>
                </View>
              </Pressable>
            ))}
          </View>
          {copied ? <Text style={[s.hint, { color: C.accent, marginTop: 6 }]}>✓ Mensaje copiado. Pega la respuesta completa aquí:</Text> : null}
          <Button title="📋 Pegar respuesta" kind="ghost" onPress={pasteAnswer} style={{ marginTop: 8 }} />
        </View>
      ) : null}
      {adj.length ? (
        <View style={{ marginTop: 14 }}>
          <Text style={[s.body, { fontFamily: FONT[800] }]}>Historial de ajustes</Text>
          {(showAll ? adj : adj.slice(0, 2)).map((a, i) => (
            <View key={i} style={{ paddingVertical: 8, borderTopWidth: i ? 1 : 0, borderTopColor: C.line }}>
              <Text style={s.dim}>{shortDate(String(a.at).slice(0, 10))} · {a.method === 'none' ? '✅ revisión: sin cambios' : a.method === 'rules' ? 'ajuste con reglas' : a.method === 'manual-ai' ? 'IA (pedido por ti)' : 'IA automática'}{a.from && a.to ? ` · ${range(a.from, a.to)}` : ''}</Text>
              <Text style={[s.body, { fontSize: 14 }]}>{a.summary}</Text>
            </View>
          ))}
          {adj.length > 2 ? <Pressable onPress={() => setShowAll(!showAll)}><Text style={{ color: C.accent, fontFamily: FONT[700], marginTop: 4 }}>{showAll ? 'Ver menos' : `Ver los ${adj.length}`}</Text></Pressable> : null}
        </View>
      ) : null}
    </Card>
  );
}
