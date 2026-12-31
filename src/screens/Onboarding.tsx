import React, { useState } from 'react';
import { View } from 'react-native';
import { KeyboardScroll } from '../KeyboardScroll';
import { Emblem } from '../art';
import { api, isConfigured, type Profile } from '../api';
import { isIOSWeb, isStandaloneWeb } from '../platform';
import { Button, C, Card, ErrorText, Field, Screen, s, Text, FONT } from '../ui';
import { ProfileForm } from './ProfileForm';
import { GearPicker } from './Guide';
import { defaultPhone, deviceFor, saveGear, type Phone, type Watch } from '../gear';

export function Onboarding({ onDone }: { onDone: (p: Profile) => void }) {
  const [mode, setMode] = useState<'new' | 'existing'>('new');
  const [step, setStep] = useState<'gear' | 'profile'>('gear');
  const [phone, setPhone] = useState<Phone>(defaultPhone());
  const [watch, setWatch] = useState<Watch | null>(null);
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const login = async () => {
    setError(null);
    setBusy(true);
    try {
      onDone(await api.me(code.trim()));
    } catch (e) {
      setError((e as Error).message === 'Token inválido' ? 'Ese código personal no existe.' : (e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <KeyboardScroll contentContainerStyle={[s.content, { paddingTop: 56 }]}>
        <Emblem size={110} />
        <Text style={[s.h1, { fontSize: 36, marginTop: 14, fontFamily: FONT[900] }]}>Reto Fitness</Text>
        <Text style={[s.body, { color: C.dim, marginTop: 6, marginBottom: 24 }]}>
          Compite con tu gente en calorías, kilómetros o esfuerzo. Tus entrenos de Garmin o Apple Watch llegan solos.
        </Text>

        {!isConfigured() ? (
          <Card style={{ borderColor: C.danger }}>
            <Text style={s.body}>
              Esta versión de la app no tiene servidor configurado. Falta definir EXPO_PUBLIC_SUPABASE_URL y
              EXPO_PUBLIC_SUPABASE_ANON_KEY al compilar (ver README).
            </Text>
          </Card>
        ) : mode === 'new' && step === 'gear' ? (
          <>
          {isIOSWeb() && !isStandaloneWeb() ? (
            <Card style={{ borderColor: C.gold }}>
              <Text style={s.body}>📲 <Text style={{ fontFamily: FONT[800] }}>Antes de empezar:</Text> agrégala a tu pantalla de inicio (Compartir → «Agregar a inicio») y ábrela desde ese ícono. Si te registras aquí en Safari, luego tendrás que entrar otra vez con tu código.</Text>
            </Card>
          ) : null}
          <Card>
            <Text style={[s.hint, { marginBottom: 10 }]}>Paso 1 de 2 · para mostrarte justo los pasos de tu equipo</Text>
            <GearPicker phone={phone} watch={watch}
              onPhone={(p) => { setPhone(p); if (p === 'android' && watch === 'apple') setWatch(null); }}
              onWatch={setWatch} />
            <Button title="Siguiente" disabled={!watch} onPress={() => { if (watch) { saveGear({ phone, watch }); setStep('profile'); } }} style={{ marginTop: 16 }} />
            <Button title="Ya tengo cuenta" kind="ghost" onPress={() => setMode('existing')} style={{ marginTop: 10 }} />
          </Card>
          </>
        ) : mode === 'new' ? (
          <Card>
            <Text style={[s.hint, { marginBottom: 6 }]}>Paso 2 de 2</Text>
            <Text style={s.h2}>Crea tu perfil</Text>
            <ProfileForm
              submitLabel="Empezar"
              device={watch ? deviceFor(phone, watch) : undefined}
              onSubmit={async (p) => {
                onDone(await api.register(p));
              }}
            />
            <Button title="Atrás" kind="ghost" onPress={() => setStep('gear')} style={{ marginTop: 10 }} />
          </Card>
        ) : (
          <Card>
            <Text style={s.h2}>Entra con tu código personal</Text>
            <Text style={[s.dim, { marginBottom: 14 }]}>
              Lo encuentras en Perfil → Código personal, en el teléfono donde ya usas la app.
            </Text>
            <Field label="Código personal" value={code} onChangeText={setCode} autoCapitalize="none" autoCorrect={false} />
            <ErrorText>{error}</ErrorText>
            <Button title="Entrar" onPress={login} loading={busy} disabled={code.trim().length < 20} />
            <View style={{ height: 10 }} />
            <Button title="Crear perfil nuevo" kind="ghost" onPress={() => setMode('new')} />
          </Card>
        )}
      </KeyboardScroll>
    </Screen>
  );
}
