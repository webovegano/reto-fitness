import React, { useState } from 'react';
import { Platform, Text, View } from 'react-native';
import type { Device, Profile, Sex } from '../api';
import { Button, Chips, ErrorText, Field, Label, s } from '../ui';

export interface ProfileInput {
  name: string;
  sex: Sex;
  birth_year: number;
  weight_kg: number;
  resting_hr: number;
  max_hr: number | null;
  device: Device;
}

const num = (t: string) => Number(t.replace(',', '.'));

export function ProfileForm({
  initial, submitLabel, onSubmit,
}: { initial?: Profile | null; submitLabel: string; onSubmit: (p: ProfileInput) => Promise<void> }) {
  const [name, setName] = useState(initial?.name ?? '');
  const [sex, setSex] = useState<Sex>(initial?.sex ?? 'm');
  const [year, setYear] = useState(initial ? String(initial.birth_year) : '');
  const [weight, setWeight] = useState(initial ? String(initial.weight_kg) : '');
  const [rest, setRest] = useState(initial ? String(initial.resting_hr) : '60');
  const [maxHr, setMaxHr] = useState(initial?.max_hr ? String(initial.max_hr) : '');
  const [device, setDevice] = useState<Device>(
    initial?.device ?? (Platform.OS === 'android' ? 'android_garmin' : 'iphone_applewatch'),
  );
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
    if (!(r >= 30 && r <= 120)) return setError('La FC en reposo debe estar entre 30 y 120.');
    if (m !== null && !(m >= 120 && m <= 230)) return setError('La FC máxima debe estar entre 120 y 230.');
    setBusy(true);
    try {
      await onSubmit({ name: name.trim(), sex, birth_year: y, weight_kg: w, resting_hr: r, max_hr: m, device });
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
      <Text style={[s.hint, { marginTop: -8, marginBottom: 14 }]}>Solo se usa en la fórmula de esfuerzo.</Text>
      <View style={{ flexDirection: 'row', gap: 12 }}>
        <View style={{ flex: 1 }}>
          <Field label="Año de nacimiento" value={year} onChangeText={setYear} keyboardType="number-pad" placeholder="1990" maxLength={4} />
        </View>
        <View style={{ flex: 1 }}>
          <Field label="Peso (kg)" value={weight} onChangeText={setWeight} keyboardType="decimal-pad" placeholder="75" maxLength={5} />
        </View>
      </View>
      <View style={{ flexDirection: 'row', gap: 12 }}>
        <View style={{ flex: 1 }}>
          <Field
            label="FC en reposo"
            value={rest}
            onChangeText={setRest}
            keyboardType="number-pad"
            maxLength={3}
            hint="Garmin Connect o app Salud → Ritmo cardíaco en reposo."
          />
        </View>
        <View style={{ flex: 1 }}>
          <Field
            label="FC máxima (opcional)"
            value={maxHr}
            onChangeText={setMaxHr}
            keyboardType="number-pad"
            maxLength={3}
            placeholder="auto"
            hint="Si no la sabes, se calcula con tu edad."
          />
        </View>
      </View>
      <Label>Tu equipo</Label>
      <Chips
        value={device}
        onChange={setDevice}
        options={[
          { value: 'android_garmin', label: 'Android + Garmin' },
          { value: 'iphone_garmin', label: 'iPhone + Garmin' },
          { value: 'iphone_applewatch', label: 'iPhone + Apple Watch' },
        ]}
      />
      <ErrorText>{error}</ErrorText>
      <Button title={submitLabel} onPress={submit} loading={busy} />
    </View>
  );
}
