import React, { useEffect, useState } from 'react';
import { Linking, Platform, ScrollView, View } from 'react-native';
import { api, SUPABASE_URL, type Profile } from '../api';
import { tap } from '../haptics';
import type { Nav } from '../nav';
import { confirm, copy, isIOSWeb } from '../platform';
import { Button, C, Card, ErrorText, FONT, Header, Loading, s, Screen, Text } from '../ui';

// Calendario suscribible: el plan y tus entrenos aparecen solos en Google Calendar o el Calendario del iPhone
export function CalendarLinkScreen({ profile, nav }: { profile: Profile; nav: Nav }) {
  const [tok, setTok] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { api.myCalendarToken(profile.token).then(setTok).catch((e) => setError((e as Error).message)); }, [profile.token]);
  if (!tok) return <Screen><Header title="Agregar a mi calendario" onBack={nav.back} />{error ? <View style={s.content}><ErrorText>{error}</ErrorText></View> : <Loading />}</Screen>;

  const https = `${SUPABASE_URL}/functions/v1/calendar?t=${tok}`;
  const webcal = https.replace(/^https:/, 'webcal:');
  const google = `https://calendar.google.com/calendar/render?cid=${encodeURIComponent(webcal)}`;
  const ios = Platform.OS === 'ios' || isIOSWeb();

  return (
    <Screen>
      <Header title="Agregar a mi calendario" onBack={nav.back} />
      <ScrollView contentContainerStyle={s.content}>
        <Card>
          <Text style={s.body}>Tu plan (lo que toca cada día) y tus entrenos ya hechos aparecen en tu calendario de siempre, y se actualizan solos.</Text>
        </Card>
        {ios ? (
          <Card style={{ borderColor: C.accent }}>
            <Text style={s.h2}>📱 Calendario del iPhone</Text>
            <Button title="Suscribirme en Calendario" onPress={() => { tap(); Linking.openURL(webcal); }} />
            <Text style={[s.hint, { marginTop: 8 }]}>Se abre Calendario: toca «Suscribirse» y luego «Agregar».</Text>
          </Card>
        ) : null}
        <Card style={!ios ? { borderColor: C.accent } : undefined}>
          <Text style={s.h2}>📅 Google Calendar</Text>
          <Button title="Agregar a Google Calendar" kind={ios ? 'ghost' : 'primary'} onPress={() => { tap(); Linking.openURL(google); }} />
          <Text style={[s.hint, { marginTop: 8 }]}>Se abre Google Calendar en el navegador: confirma «Agregar». Después aparece también en la app de Google Calendar del cel (Google lo refresca cada algunas horas).</Text>
        </Card>
        {!ios ? (
          <Card>
            <Text style={s.h2}>💻 Calendario de Mac / iPhone</Text>
            <Button title="Abrir en Calendario" kind="ghost" onPress={() => { tap(); Linking.openURL(webcal); }} />
          </Card>
        ) : null}
        <Card>
          <Text style={s.h2}>🔗 Otro calendario (Outlook, etc.)</Text>
          <Text style={[s.dim, { marginBottom: 10 }]}>Copia el link y pégalo en «Agregar calendario desde URL / Suscribirse».</Text>
          <Text style={{ color: C.text, fontFamily: FONT[600], fontSize: 12, marginBottom: 10 }} numberOfLines={2}>{https}</Text>
          <Button title="Copiar link" kind="ghost" onPress={() => copy(https, 'Link copiado')} />
        </Card>
        <Card>
          <Text style={s.hint}>Este link es personal: quien lo tenga puede ver tu plan y tus entrenos (no tu ubicación). Si lo compartiste por error, cámbialo y vuelve a suscribirte.</Text>
          <Button title="Cambiar link" kind="danger" style={{ marginTop: 10 }} onPress={async () => {
            if (!(await confirm('¿Cambiar el link?', 'El link anterior deja de funcionar y tendrás que volver a suscribirte.', 'Cambiar'))) return;
            try { setTok(await api.myCalendarToken(profile.token, true)); } catch (e) { setError((e as Error).message); }
          }} />
          <ErrorText>{error}</ErrorText>
        </Card>
      </ScrollView>
    </Screen>
  );
}
