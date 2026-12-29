import React, { useState } from 'react';
import { View } from 'react-native';
import { KeyboardScroll } from '../KeyboardScroll';
import { Emblem } from '../art';
import { api, isConfigured, type Profile } from '../api';
import { Button, C, Card, ErrorText, Field, Screen, s, Text, FONT } from '../ui';
import { ProfileForm } from './ProfileForm';

export function Onboarding({ onDone }: { onDone: (p: Profile) => void }) {
  const [mode, setMode] = useState<'new' | 'existing'>('new');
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
        ) : mode === 'new' ? (
          <Card>
            <Text style={s.h2}>Crea tu perfil</Text>
            <ProfileForm
              submitLabel="Empezar"
              onSubmit={async (p) => {
                onDone(await api.register(p));
              }}
            />
            <Button title="Ya tengo cuenta" kind="ghost" onPress={() => setMode('existing')} style={{ marginTop: 10 }} />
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
