import React, { useEffect, useState } from 'react';
import { Linking, Platform, Pressable, ScrollView, View } from 'react-native';
import type { Profile } from '../api';
import { tap } from '../haptics';
import type { Nav } from '../nav';
import { storage } from '../storage';
import { Button, C, Card, Header, Screen, s, Text, FONT } from '../ui';

export type Watch = 'apple' | 'garmin' | 'other';
type Phone = 'android' | 'iphone';

const VIDEO_BASE = 'https://github.com/webovegano/reto-fitness/releases/download/guias/';
const videoFor = (phone: Phone, w: Watch) =>
  VIDEO_BASE + (w === 'garmin' ? 'guia-garmin.mp4' : w === 'apple' ? 'guia-iphone-applewatch.mp4' : `guia-${phone}-otro.mp4`);

type Step = { title: string; text: string };
function stepsFor(phone: Phone, w: Watch): Step[] {
  if (w === 'garmin') return [
    { title: 'Abre Garmin Connect', text: 'Toca «Conectar Garmin» aquí abajo y luego «Abrir Garmin Connect». Inicia sesión si te lo pide.' },
    { title: 'Crea tu llave', text: 'Toca Create Key, acepta y elige que dure 1 año. Cópiala: Garmin la muestra una sola vez.' },
    { title: 'Pégala en la app', text: 'Regresa y toca «Pegar llave». En un minuto llegan tus entrenos de las últimas 2 semanas.' },
    { title: 'Únete a un reto', text: 'En Inicio toca «Unirme» y escribe el código que te pasaron.' },
  ];
  if (phone === 'iphone') return [
    ...(w === 'other' ? [{ title: 'Conecta tu reloj a Salud', text: 'En la app de tu reloj: Ajustes › Apps conectadas › Salud de Apple, y activa entrenamientos, ritmo cardíaco, calorías y pasos.' }] : []),
    { title: 'Copia tu código', text: 'Abre la guía del Atajo y toca «Copiar mi código».' },
    { title: 'Instala el Atajo', text: 'Toca «Instalar Atajo», pega tu código y toca «Agregar atajo». Ábrelo una vez y permite todo en Salud.' },
    w === 'apple'
      ? { title: 'Que corra solo', text: 'En Atajos › Automatización › Nueva: «Al terminar un entreno», elige el atajo Reto Fitness y activa «Ejecutar inmediatamente».' }
      : { title: 'Que corra solo', text: 'En Atajos › Automatización › Nueva: «Hora del día», a las 9:00, y repítela a las 14, 19 y 22 h, con «Ejecutar inmediatamente».' },
    { title: 'Únete a un reto', text: 'En Inicio toca «Unirme» y escribe el código que te pasaron.' },
  ];
  return [
    { title: 'Conecta tu reloj a Health Connect', text: 'En la app de tu reloj: Ajustes › Apps conectadas › Health Connect, y permite ejercicio, ritmo cardíaco, calorías y pasos.' },
    { title: 'Dale permiso a esta app', text: 'Toca «Sincronizar» en Inicio y permite todo en Health Connect. En «Revisar conexión» deben salir las tres palomitas.' },
    { title: 'Únete a un reto', text: 'En Inicio toca «Unirme» y escribe el código que te pasaron.' },
  ];
}

function Choice({ label, sub, on, onPress }: { label: string; sub: string; on: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={() => { tap(); onPress(); }} style={{ flex: 1, minWidth: 140 }}>
      <View style={{ borderRadius: 16, borderWidth: 2, borderColor: on ? C.accent : C.line, backgroundColor: on ? 'rgba(198,244,50,0.12)' : C.card2, padding: 14, gap: 2 }}>
        <Text style={[s.body, { fontFamily: FONT[800] }]}>{label}</Text>
        <Text style={s.dim}>{sub}</Text>
      </View>
    </Pressable>
  );
}

export function GuideScreen({ profile, nav }: { profile: Profile; nav: Nav }) {
  const [phone, setPhone] = useState<Phone>(Platform.OS === 'android' ? 'android' : 'iphone');
  const [watch, setWatch] = useState<Watch | null>(null);
  useEffect(() => {
    storage.getWatch().then((w) => w && setWatch(w as Watch)).catch(() => {});
  }, []);
  const pick = (w: Watch) => { setWatch(w); storage.setWatch(w); };
  const steps = watch ? stepsFor(phone, watch) : [];
  void profile;

  return (
    <Screen>
      <Header title="Configura tu reloj" onBack={nav.canGoBack ? nav.back : undefined} />
      <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 60 }}>
        <Card>
          <Text style={s.h2}>¿Qué cel tienes?</Text>
          <View style={{ flexDirection: 'row', gap: 10, flexWrap: 'wrap' }}>
            <Choice label="iPhone" sub="Web app" on={phone === 'iphone'} onPress={() => { setPhone('iphone'); }} />
            <Choice label="Android" sub="La app (APK)" on={phone === 'android'} onPress={() => { setPhone('android'); if (watch === 'apple') setWatch(null); }} />
          </View>
          <Text style={[s.h2, { marginTop: 16 }]}>¿Qué reloj usas?</Text>
          <View style={{ flexDirection: 'row', gap: 10, flexWrap: 'wrap' }}>
            {phone === 'iphone' ? <Choice label="Apple Watch" sub="Vía Salud" on={watch === 'apple'} onPress={() => pick('apple')} /> : null}
            <Choice label="Garmin" sub="Directo" on={watch === 'garmin'} onPress={() => pick('garmin')} />
            <Choice label="Otro reloj" sub={phone === 'iphone' ? 'Polar, Coros, Amazfit…' : 'Samsung, Polar, Amazfit…'} on={watch === 'other'} onPress={() => pick('other')} />
          </View>
        </Card>

        {watch ? (
          <>
            <Card style={{ borderColor: C.accent }}>
              <Text style={s.h2}>▶ Mira el video</Text>
              <Text style={s.dim}>Todo el setup en menos de un minuto, paso a paso.</Text>
              <Button title="Ver video" onPress={() => { tap(); Linking.openURL(videoFor(phone, watch)); }} style={{ marginTop: 10 }} />
            </Card>
            <Card>
              <Text style={s.h2}>Los pasos</Text>
              {steps.map((st, i) => (
                <View key={i} style={{ flexDirection: 'row', gap: 12, marginTop: 12 }}>
                  <View style={{ width: 30, height: 30, borderRadius: 15, backgroundColor: C.accent, alignItems: 'center', justifyContent: 'center' }}>
                    <Text style={{ color: C.accentText, fontFamily: FONT[800] }}>{i + 1}</Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={[s.body, { fontFamily: FONT[700] }]}>{st.title}</Text>
                    <Text style={s.dim}>{st.text}</Text>
                  </View>
                </View>
              ))}
              <View style={{ marginTop: 16, gap: 10 }}>
                {watch === 'garmin' ? <Button title="Conectar Garmin" onPress={() => nav.push({ name: 'garmin' })} /> : null}
                {watch !== 'garmin' && phone === 'iphone' ? <Button title="Abrir guía del Atajo" onPress={() => nav.push({ name: 'shortcut' })} /> : null}
                {watch !== 'garmin' && phone === 'android' ? <Button title="Revisar conexión" onPress={() => nav.push({ name: 'connection' })} /> : null}
                <Button title="Listo, ir a Inicio" kind="ghost" onPress={() => { storage.setGuideDone(); nav.canGoBack ? nav.back() : nav.replace({ name: 'home' }); }} />
              </View>
            </Card>
          </>
        ) : null}
      </ScrollView>
    </Screen>
  );
}

// Tarjeta en Inicio mientras no se ha configurado el reloj
export function GuideCard({ nav }: { nav: Nav }) {
  const [show, setShow] = useState(false);
  useEffect(() => { storage.getGuideDone().then((d) => setShow(!d)).catch(() => {}); }, []);
  if (!show) return null;
  return (
    <Pressable onPress={() => { tap(); nav.push({ name: 'guide' }); }}>
      <Card style={{ borderColor: C.accent }}>
        <Text style={[s.body, { fontFamily: FONT[800] }]}>⌚ Configura tu reloj (1 minuto)</Text>
        <Text style={s.dim}>Elige tu cel y tu reloj, y te mostramos el video exacto para conectarlo.</Text>
      </Card>
    </Pressable>
  );
}
