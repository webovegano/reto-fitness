import React, { useMemo, useState } from 'react';
import { ScrollView, Text } from 'react-native';
import { api, type Metric, type Profile } from '../api';
import { addDays, range, ymd } from '../dates';
import { Button, Card, Chips, ErrorText, Field, Header, Label, METRICS, Screen, s } from '../ui';
import type { Nav } from '../nav';

type StartOpt = 'today' | 'tomorrow' | 'monday';
type DurOpt = '7' | '14' | '30' | 'custom';

function startDate(opt: StartOpt) {
  const now = new Date();
  if (opt === 'today') return now;
  if (opt === 'tomorrow') return addDays(now, 1);
  const delta = ((8 - now.getDay()) % 7) || 7; // próximo lunes
  return addDays(now, delta);
}

export function CreateChallenge({ profile, nav }: { profile: Profile; nav: Nav }) {
  const [name, setName] = useState('');
  const [metric, setMetric] = useState<Metric>('effort');
  const [start, setStart] = useState<StartOpt>('today');
  const [dur, setDur] = useState<DurOpt>('7');
  const [customDays, setCustomDays] = useState('21');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const days = dur === 'custom' ? Math.max(1, Math.min(365, Math.round(Number(customDays) || 0))) : Number(dur);
  const { from, to } = useMemo(() => {
    const f = startDate(start);
    return { from: ymd(f), to: ymd(addDays(f, days - 1)) };
  }, [start, days]);

  const create = async () => {
    setError(null);
    if (!name.trim()) return setError('Ponle nombre al reto.');
    setBusy(true);
    try {
      const c = await api.createChallenge(profile.token, name.trim(), metric, from, to);
      nav.replace({ name: 'challenge', code: c.code });
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <Screen>
      <Header title="Nuevo reto" onBack={nav.back} />
      <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
        <Card>
          <Field label="Nombre del reto" value={name} onChangeText={setName} placeholder="Ej. Reto de enero" maxLength={60} />
          <Label>¿Qué se mide?</Label>
          <Chips
            value={metric}
            onChange={setMetric}
            options={(Object.keys(METRICS) as Metric[]).map((k) => ({ value: k, label: `${METRICS[k].icon} ${METRICS[k].short}` }))}
          />
          <Text style={[s.hint, { marginTop: -6, marginBottom: 14 }]}>{METRICS[metric].help}</Text>
          <Label>Empieza</Label>
          <Chips
            value={start}
            onChange={setStart}
            options={[
              { value: 'today', label: 'Hoy' },
              { value: 'tomorrow', label: 'Mañana' },
              { value: 'monday', label: 'Próximo lunes' },
            ]}
          />
          <Label>Dura</Label>
          <Chips
            value={dur}
            onChange={setDur}
            options={[
              { value: '7', label: '1 semana' },
              { value: '14', label: '2 semanas' },
              { value: '30', label: '30 días' },
              { value: 'custom', label: 'Otro' },
            ]}
          />
          {dur === 'custom' ? (
            <Field label="Días" value={customDays} onChangeText={setCustomDays} keyboardType="number-pad" maxLength={3} />
          ) : null}
          <Text style={[s.body, { marginBottom: 14 }]}>📅 {range(from, to)} ({days} días)</Text>
          <ErrorText>{error}</ErrorText>
          <Button title="Crear y compartir código" onPress={create} loading={busy} />
        </Card>
      </ScrollView>
    </Screen>
  );
}

export function JoinChallenge({ profile, nav }: { profile: Profile; nav: Nav }) {
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const join = async () => {
    setError(null);
    setBusy(true);
    try {
      const c = await api.joinChallenge(profile.token, code);
      nav.replace({ name: 'challenge', code: c.code });
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <Screen>
      <Header title="Unirme a un reto" onBack={nav.back} />
      <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
        <Card>
          <Field
            label="Código del reto"
            value={code}
            onChangeText={(t) => setCode(t.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
            autoCapitalize="characters"
            autoCorrect={false}
            maxLength={6}
            placeholder="ABC123"
            style={[s.input, { fontSize: 26, letterSpacing: 6, textAlign: 'center', fontWeight: '800' }]}
          />
          <ErrorText>{error}</ErrorText>
          <Button title="Unirme" onPress={join} loading={busy} disabled={code.length !== 6} />
        </Card>
      </ScrollView>
    </Screen>
  );
}
