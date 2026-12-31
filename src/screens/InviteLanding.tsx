import React, { useState } from 'react';
import { Linking, ScrollView, View } from 'react-native';
import { androidIntent, APK_URL, isAndroidWeb } from '../invite';
import { copyText, isIOSWeb } from '../platform';
import { tap } from '../haptics';
import { Button, C, Card, FONT, s, Screen, Text } from '../ui';

// Página que ve alguien que abre un link de invitación en el navegador del cel
export function InviteLanding({ code, onContinue }: { code: string; onContinue: () => void }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => { try { await copyText(code); setCopied(true); } catch {} };
  const android = isAndroidWeb();
  const iphone = isIOSWeb();

  return (
    <Screen>
      <ScrollView contentContainerStyle={{ padding: 20, paddingTop: 40, paddingBottom: 60 }}>
        <Text style={{ fontSize: 44, textAlign: 'center' }}>🏆</Text>
        <Text style={[s.h1, { textAlign: 'center', marginTop: 8 }]}>Te invitaron a un reto</Text>
        <Card style={{ alignItems: 'center', marginTop: 16, borderColor: C.accent }}>
          <Text style={s.dim}>Código del reto</Text>
          <Text style={{ color: C.text, fontSize: 38, letterSpacing: 8, fontFamily: FONT[900], marginVertical: 6 }}>{code}</Text>
          <Button title={copied ? '✓ Copiado' : 'Copiar código'} kind="ghost" onPress={() => { tap(); copy(); }} />
        </Card>

        {android ? (
          <Card>
            <Text style={s.h2}>📱 En Android usa la app</Text>
            <Text style={[s.dim, { marginBottom: 12 }]}>Lee tus entrenos de tu reloj y te avisa cuando te pasan.</Text>
            <Button title="Abrir en la app" onPress={async () => { await copy(); Linking.openURL(androidIntent(code)); }} />
            <Text style={[s.hint, { marginTop: 8 }]}>Si no la tienes, se descarga. Ábrela, crea tu perfil y en «Unirme» toca «Pegar código».</Text>
            <Button title="Descargar la app" kind="ghost" onPress={async () => { await copy(); Linking.openURL(APK_URL); }} style={{ marginTop: 10 }} />
          </Card>
        ) : null}

        {iphone ? (
          <Card>
            <Text style={s.h2}>📱 En iPhone</Text>
            <Text style={[s.body, { marginBottom: 6 }]}>¿Ya tienes Reto Fitness en tu pantalla de inicio?</Text>
            <Text style={[s.dim, { marginBottom: 12 }]}>Copia el código, abre la app desde tu inicio y en «Unirme» toca «Pegar código».</Text>
            <Button title="Copiar código" onPress={() => { tap(); copy(); }} />
            <View style={{ height: 1, backgroundColor: C.line, marginVertical: 16 }} />
            <Text style={[s.body, { marginBottom: 6 }]}>¿Aún no la tienes?</Text>
            <Text style={s.dim}>1. Copia el código (arriba).</Text>
            <Text style={s.dim}>2. Toca <Text style={{ fontFamily: FONT[800], color: C.text }}>Compartir</Text> en Safari → <Text style={{ fontFamily: FONT[800], color: C.text }}>Agregar a inicio</Text>.</Text>
            <Text style={s.dim}>3. Abre Reto Fitness desde tu inicio, crea tu perfil y en «Unirme» pega el código.</Text>
          </Card>
        ) : null}

        <Button title={android || iphone ? 'Seguir aquí en el navegador' : 'Continuar'} kind={android || iphone ? 'ghost' : 'primary'} onPress={() => { tap(); onContinue(); }} style={{ marginTop: 6 }} />
      </ScrollView>
    </Screen>
  );
}
