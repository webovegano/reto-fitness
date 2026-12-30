import React, { useEffect, useState } from 'react';
import { Platform, View } from 'react-native';
import { requestHealthPermission } from '../health';
import { success } from '../haptics';
import { storage } from '../storage';
import { Button, C, Card, FONT, s, Text } from '../ui';

// Se muestra una sola vez: pregunta si leer los datos de salud personales
export function HealthPrompt({ onAnswer }: { onAnswer?: (on: boolean) => void }) {
  const [ask, setAsk] = useState(false);
  useEffect(() => {
    Promise.all([storage.healthExtrasAnswered(), storage.getGarminDirect()])
      .then(([done, direct]) => setAsk(!done && !(direct && Platform.OS === 'android')))
      .catch(() => {});
  }, []);
  if (!ask) return null;

  const answer = async (on: boolean) => {
    setAsk(false);
    await storage.setHealthExtras(on);
    if (on && Platform.OS === 'android') {
      try {
        await requestHealthPermission();
      } catch {}
    }
    if (on) success();
    onAnswer?.(on);
  };

  return (
    <Card style={{ borderColor: C.accent }}>
      <Text style={[s.h2, { fontFamily: FONT[800] }]}>🩺 ¿Leemos tus datos de salud?</Text>
      <Text style={[s.dim, { marginBottom: 12 }]}>
        Sueño, HRV, VO₂ máx, peso y % de grasa para tu dashboard «Mi avance». Solo tú los ves; nunca aparecen en los retos.
        {Platform.OS === 'android' ? ' Android te va a pedir permiso.' : ''}
      </Text>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Button title="Sí, léelos" onPress={() => answer(true)} style={{ flex: 1 }} />
        <Button title="Ahora no" kind="ghost" onPress={() => answer(false)} style={{ flex: 1 }} />
      </View>
      {Platform.OS !== 'android' ? (
        <Text style={s.hint}>En iPhone se agregan con el bloque opcional «Datos del día» del Atajo.</Text>
      ) : null}
      <Text style={s.hint}>Puedes cambiarlo cuando quieras en Perfil.</Text>
    </Card>
  );
}
