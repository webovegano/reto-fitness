import React, { useState } from 'react';
import { Platform, Pressable, View } from 'react-native';
import type { Device, Profile, Sex } from '../api';
import { isIOSWeb } from '../platform';
import { Button, C, Chips, ErrorText, Field, Label, s, Text, FONT } from '../ui';

export interface ProfileInput {
  name: string;
  sex: Sex;
  birth_year: number;
  weight_kg: number;
  resting_hr: number;
  resting_hr_auto: boolean;
  max_hr: number | null;
  device: Device;
}

const num = (t: string) => Number(t.replace(',', '.'));

// El equipo se deduce solo: la app de Android lee Health Connect y en iPhone llega por el Atajo
export const autoDevice = (): Device => (Platform.OS === 'android' ? 'android' : isIOSWeb() ? 'iphone' : 'other');

export function ProfileForm({
  initial, submitLabel, onSubmit, device,
}: { initial?: Profile | null; submitLabel: string; onSubmit: (p: ProfileInput) => Promise<void>; device?: Device }) {
  const [name, setName] = useState(initial?.name ?? '');
  const [sex, setSex] = useState<Sex>(initial?.sex ?? 'm');
  const [year, setYear] = useState(initial ? String(initial.birth_year) : '');
  const [weight, setWeight] = useState(initial ? String(initial.weight_kg) : '');
  const [restAuto, setRestAuto] = useState(initial?.resting_hr_auto ?? true);
  const [rest, setRest] = useState(initial ? String(initial.resting_hr) : '60');
  const [maxHr, setMaxHr] = useState(initial?.max_hr ? String(initial.max_hr) : '');
  const [advanced, setAdvanced] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setError(null);
    const y = Math.round(num(year));
    const w = num(weight);
    const r = Math.round(num(rest));
    const m = maxHr.trim() ? Math.round(num(maxHr)) : null;
    if (!name.trim()) return setError('Ponle tu nombre.');
    if (!(y >= 1920 && y <= 2020)) return setError('Revisa tu año de nacimiento.');
    if (!(w >= 25 && w <= 300)) return setError('Revisa tu peso (kg).');
    if (!restAuto && !(r >= 30 && r <= 120)) return setError('La FC en reposo debe estar entre 30 y 120.');
    if (m !== null && !(m >= 120 && m <= 230)) return setError('La FC máxima debe estar entre 120 y 230.');
    setBusy(true);
    try {
      await onSubmit({
        name: name.trim(), sex, birth_year: y, weight_kg: w,
        resting_hr: r >= 30 && r <= 120 ? r : 60, resting_hr_auto: restAuto, max_hr: m,
        // Se respeta el cel/reloj que escogió (no se pisa con un valor genérico al editar el perfil)
        device: device ?? initial?.device ?? autoDevice(),
      });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <View>
      <Field label="Nombre" value={name} onChangeText={setName} placeholder="Como te verán en el ranking" maxLength={40} />
      <Label>Sexo</Label>
      <Chips
        value={sex}
        onChange={setSex}
        options={[
          { value: 'm', label: 'Hombre' },
          { value: 'f', label: 'Mujer' },
        ]}
      />
      <View style={{ flexDirection: 'row', gap: 12 }}>
        <View style={{ flex: 1 }}>
          <Field label="Año de nacimiento" value={year} onChangeText={setYear} keyboardType="number-pad" placeholder="1990" maxLength={4} />
        </View>
        <View style={{ flex: 1 }}>
          <Field label="Peso (kg)" value={weight} onChangeText={setWeight} keyboardType="decimal-pad" placeholder="75" maxLength={5} />
        </View>
      </View>
      <Text style={[s.hint, { marginTop: -6, marginBottom: 14 }]}>
        Sexo, edad y peso solo se usan para calcular tu esfuerzo de forma justa.
      </Text>

      <Pressable onPress={() => setAdvanced((a) => !a)} style={{ marginBottom: 14 }}>
        <Text style={{ color: C.accent, fontFamily: FONT[700] }}>
          {advanced ? '▾' : '▸'} Opciones avanzadas (ritmo cardíaco)
        </Text>
      </Pressable>

      {advanced ? (
        <View style={{ marginBottom: 6 }}>
          <Label>FC en reposo</Label>
          <Chips
            value={restAuto ? 'auto' : 'manual'}
            onChange={(v) => setRestAuto(v === 'auto')}
            options={[
              { value: 'auto', label: 'Automática (de mi reloj)' },
              { value: 'manual', label: 'Ponerla yo' },
            ]}
          />
          {restAuto ? (
            <Text style={[s.hint, { marginTop: -8, marginBottom: 14 }]}>
              Se toma de tu reloj al sincronizar{initial ? ` (ahora: ${initial.resting_hr} lpm)` : ''}.
            </Text>
          ) : (
            <Field label="FC en reposo (lpm)" value={rest} onChangeText={setRest} keyboardType="number-pad" maxLength={3} />
          )}
          <Field
            label="FC máxima (opcional)"
            value={maxHr}
            onChangeText={setMaxHr}
            keyboardType="number-pad"
            maxLength={3}
            placeholder="auto"
            hint="Si no la sabes, déjala vacía y se calcula con tu edad."
          />
        </View>
      ) : null}

      <ErrorText>{error}</ErrorText>
      <Button title={submitLabel} onPress={submit} loading={busy} />
    </View>
  );
}
