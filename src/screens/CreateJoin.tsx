import React, { useMemo, useState } from 'react';

import { KeyboardScroll } from '../KeyboardScroll';
import { api, type Challenge, type Metric, type Mode, type Profile } from '../api';
import { addDays, daysBetween, parseYmd, range, ymd } from '../dates';
import { Button, Card, Chips, ErrorText, Field, Header, Label, METRICS, Screen, s, Text, FONT } from '../ui';
import type { Nav } from '../nav';
import { DatePicker } from '../DatePicker';
import { codeFrom } from '../invite';
import { pasteText } from '../platform';

type StartOpt = 'today' | 'tomorrow' | 'monday' | 'pick';
type DurOpt = '7' | '14' | '30' | 'custom' | 'pick';

function startDate(opt: StartOpt) {
  const now = new Date();
  if (opt === 'today') return now;
  if (opt === 'tomorrow') return addDays(now, 1);
  const delta = ((8 - now.getDay()) % 7) || 7; // próximo lunes
  return addDays(now, delta);
}

const num = (t: string) => Number(t.replace(',', '.'));

export function goalHint(metric: Metric, days: number) {
  const m = METRICS[metric];
  const weeks = Math.max(1, Math.round(days / 7));
  const per: Record<Metric, number> = { calories: 1500, effort: 300, run_km: 15, bike_km: 50, walk_km: 15, active_min: 150, steps: 60000 };
  const ex = per[metric] * weeks;
  return `Tu meta para todo el reto, en ${m.unit}. Ej.: ${ex} ${m.unit}. Gana quien llegue a un mayor % de su propia meta.`;
}

export function CreateChallenge({ profile, nav }: { profile: Profile; nav: Nav }) {
  const [name, setName] = useState('');
  const [metric, setMetric] = useState<Metric>('effort');
  const [mode, setMode] = useState<Mode>('total');
  const [goal, setGoal] = useState('');
  const [start, setStart] = useState<StartOpt>('today');
  const [dur, setDur] = useState<DurOpt>('7');
  const [customDays, setCustomDays] = useState('21');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [pickStart, setPickStart] = useState(ymd(addDays(new Date(), 1)));
  const [pickEnd, setPickEnd] = useState(ymd(addDays(new Date(), 30)));
  const from = start === 'pick' ? pickStart : ymd(startDate(start));
  const fixedDays = dur === 'custom' ? Math.max(1, Math.min(365, Math.round(Number(customDays) || 0))) : Number(dur);
  const to = useMemo(() => {
    if (dur === 'pick') return pickEnd < from ? from : pickEnd;
    return ymd(addDays(parseYmd(from), fixedDays - 1));
  }, [dur, pickEnd, from, fixedDays]);
  const days = daysBetween(from, to) + 1;

  const create = async () => {
    setError(null);
    if (!name.trim()) return setError('Ponle nombre al reto.');
    const g = num(goal);
    if (mode === 'goal' && !(g > 0)) return setError('Pon tu meta personal.');
    setBusy(true);
    try {
      const c = await api.createChallenge(profile.token, name.trim(), metric, from, to, mode, mode === 'goal' ? g : null);
      nav.replace({ name: 'challenge', code: c.code });
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <Screen>
      <Header title="Nuevo reto" onBack={nav.back} />
      <KeyboardScroll contentContainerStyle={s.content}>
        <Card>
          <Field label="Nombre del reto" value={name} onChangeText={setName} placeholder="Ej. Reto de enero" maxLength={60} />
          <Label>¿Qué se mide?</Label>
          <Chips
            value={metric}
            onChange={setMetric}
            options={(Object.keys(METRICS) as Metric[]).map((k) => ({ value: k, label: `${METRICS[k].icon} ${METRICS[k].short}` }))}
          />
          <Text style={[s.hint, { marginTop: -6, marginBottom: 14 }]}>{METRICS[metric].help}</Text>

          <Label>¿Cómo se gana?</Label>
          <Chips
            value={mode}
            onChange={setMode}
            options={[
              { value: 'total', label: '🏆 Quien más acumule' },
              { value: 'goal', label: '🎯 % de meta personal' },
            ]}
          />
          <Text style={[s.hint, { marginTop: -6, marginBottom: 14 }]}>
            {mode === 'total'
              ? 'Gana el número más alto. Ideal si todos tienen un nivel parecido.'
              : 'Cada quien pone su meta. Gana quien avance más en la suya: así compiten niveles distintos.'}
          </Text>
          {mode === 'goal' ? (
            <Field
              label={`Tu meta (${METRICS[metric].unit})`}
              value={goal}
              onChangeText={setGoal}
              keyboardType="decimal-pad"
              maxLength={7}
              hint={goalHint(metric, days)}
            />
          ) : null}

          <Label>Empieza</Label>
          <Chips
            value={start}
            onChange={setStart}
            options={[
              { value: 'today', label: 'Hoy' },
              { value: 'tomorrow', label: 'Mañana' },
              { value: 'monday', label: 'Próximo lunes' },
              { value: 'pick', label: '📅 Otra fecha' },
            ]}
          />
          {start === 'pick' ? (
            <DatePicker value={pickStart} onChange={(d) => { setPickStart(d); if (pickEnd < d) setPickEnd(ymd(addDays(parseYmd(d), 29))); }} min={ymd(new Date())} />
          ) : null}
          <Label>Dura</Label>
          <Chips
            value={dur}
            onChange={setDur}
            options={[
              { value: '7', label: '1 semana' },
              { value: '14', label: '2 semanas' },
              { value: '30', label: '30 días' },
              { value: 'custom', label: 'Otro' },
              { value: 'pick', label: '📅 Hasta una fecha' },
            ]}
          />
          {dur === 'pick' ? (
            <>
              <Text style={[s.dim, { marginBottom: 8 }]}>Último día del reto:</Text>
              <DatePicker value={to} onChange={setPickEnd} min={from} max={ymd(addDays(parseYmd(from), 365))} rangeFrom={from} />
            </>
          ) : null}
          {dur === 'custom' ? (
            <Field label="Días" value={customDays} onChangeText={setCustomDays} keyboardType="number-pad" maxLength={3} />
          ) : null}
          <Text style={[s.body, { marginBottom: 14 }]}>📅 {range(from, to)} ({days} {days === 1 ? 'día' : 'días'})</Text>
          <ErrorText>{error}</ErrorText>
          <Button title="Crear y compartir código" onPress={create} loading={busy} />
        </Card>
      </KeyboardScroll>
    </Screen>
  );
}

export function JoinChallenge({ profile, nav, initialCode }: { profile: Profile; nav: Nav; initialCode?: string }) {
  const [code, setCode] = useState(initialCode ?? '');
  const [found, setFound] = useState<Challenge | null>(null);
  const [goal, setGoal] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const join = async (g: number | null) => {
    setBusy(true);
    try {
      const c = await api.joinChallenge(profile.token, code, g);
      nav.replace({ name: 'challenge', code: c.code });
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };

  const next = async () => {
    setError(null);
    setBusy(true);
    try {
      const c = await api.preview(code);
      setBusy(false);
      if (c.mode === 'goal') setFound(c);
      else await join(null);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <Screen>
      <Header title="Unirme a un reto" onBack={nav.back} />
      <KeyboardScroll contentContainerStyle={s.content}>
        <Card>
          {!found ? (
            <>
              <Field
                label="Código del reto"
                value={code}
                onChangeText={(t) => setCode(t.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
                autoCapitalize="characters"
                autoCorrect={false}
                maxLength={6}
                placeholder="ABC123"
                style={[s.input, { fontSize: 26, letterSpacing: 6, textAlign: 'center', fontFamily: FONT[800] }]}
              />
              {code.length !== 6 ? (
                <Button
                  title="📋 Pegar código"
                  kind="ghost"
                  onPress={async () => {
                    const c = codeFrom(await pasteText());
                    if (c) { setCode(c); setError(null); } else setError('No encontré un código en lo que copiaste. Escríbelo aquí.');
                  }}
                  style={{ marginBottom: 10 }}
                />
              ) : null}
              <ErrorText>{error}</ErrorText>
              <Button title="Unirme" onPress={next} loading={busy} disabled={code.length !== 6} />
            </>
          ) : (
            <>
              <Text style={s.h2}>{METRICS[found.metric].icon} {found.name}</Text>
              <Text style={[s.dim, { marginBottom: 14 }]}>
                {METRICS[found.metric].label} · {range(found.starts_on, found.ends_on)} · gana quien llegue a mayor % de su meta.
              </Text>
              <Field
                label={`Tu meta (${METRICS[found.metric].unit})`}
                value={goal}
                onChangeText={setGoal}
                keyboardType="decimal-pad"
                maxLength={7}
                autoFocus
                hint="Sé honesto: una meta que te cueste pero que sí puedas lograr."
              />
              <ErrorText>{error}</ErrorText>
              <Button
                title="Unirme con esta meta"
                loading={busy}
                onPress={() => {
                  const g = num(goal);
                  if (!(g > 0)) return setError('Pon tu meta.');
                  join(g);
                }}
              />
            </>
          )}
        </Card>
      </KeyboardScroll>
    </Screen>
  );
}
