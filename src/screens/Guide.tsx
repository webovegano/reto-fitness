// Configuración paso a paso según tu cel y tu reloj. Cada paso dice qué hacer, trae el botón que lo hace
// y, cuando se puede, revisa solo si ya quedó (Garmin conectado, el Atajo ya mandó datos, permisos de Health Connect).
import React, { useCallback, useEffect, useState } from 'react';
import { AppState, Linking, Platform, Pressable, ScrollView, View } from 'react-native';
import { api, type Profile } from '../api';
import { deviceFor, loadGear, saveGear, type Phone, type Watch } from '../gear';
import { checkConnection } from '../health';
import { tap } from '../haptics';
import type { Nav } from '../nav';
import { copy, isStandaloneWeb } from '../platform';
import { storage } from '../storage';
import { Button, C, Card, Header, Screen, s, Text, FONT } from '../ui';
import { APK_URL } from '../Update';

export type { Watch } from '../gear';

const VIDEO_BASE = 'https://webovegano.github.io/reto-fitness/guias/';
const videoFor = (phone: Phone, w: Watch) =>
  VIDEO_BASE + (w === 'garmin' ? 'guia-garmin.mp4' : w === 'apple' ? 'guia-iphone-applewatch.mp4' : `guia-${phone}-otro.mp4`);

type Ctx = { profile: Profile; nav: Nav };
type Step = {
  title: string;
  lines: string[];
  action?: { label: string; run: (c: Ctx) => void };
  check?: (c: Ctx) => Promise<boolean>;   // ¿ya quedó? (si no hay, la persona dice «Ya lo hice»)
  waitText?: string;                      // qué decir mientras no se detecta
};

const watchName = (w: Watch) => (w === 'apple' ? 'Apple Watch' : w === 'garmin' ? 'Garmin' : 'tu reloj');

function stepsFor(phone: Phone, w: Watch): Step[] {
  const out: Step[] = [];
  // 0) Tener la app correcta
  if (Platform.OS === 'web' && phone === 'android') {
    out.push({
      title: 'Instala la app de Android',
      lines: ['En Android la app se instala (APK). Toca el botón, abre el archivo descargado y acepta «Instalar».', 'Si te pregunta, permite instalar apps de esta fuente.', 'Luego entra con tu código personal (Perfil → Código personal).'],
      action: { label: '⬇️ Descargar la app', run: () => Linking.openURL(APK_URL) },
    });
  }
  if (Platform.OS === 'web' && phone === 'iphone' && !isStandaloneWeb()) {
    out.push({
      title: 'Agrégala a tu pantalla de inicio',
      lines: ['Copia tu código personal con el botón de abajo.', 'En Safari toca Compartir (el cuadrito con flecha) → «Agregar a inicio».', 'Abre la app desde el ícono nuevo → «Ya tengo cuenta» → pega tu código. Desde ahí sigues la configuración.'],
      action: { label: '📋 Copiar mi código personal', run: ({ profile }) => { copy(profile.token, 'Código copiado'); } },
    });
  }

  if (w === 'garmin') {
    out.push({
      title: 'Conecta tu Garmin',
      lines: ['Toca «Conectar Garmin» y luego «Abrir Garmin Connect». Inicia sesión si te lo pide.', 'Toca Create Key, acepta y elige que dure 1 año. Cópiala (Garmin la muestra una sola vez).', 'Regresa y toca «Pegar llave».'],
      action: { label: '⌚ Conectar Garmin', run: ({ nav }) => nav.push({ name: 'garmin' }) },
      check: async ({ profile }) => (await api.garminStatus(profile.token)).linked,
      waitText: 'Todavía no veo tu Garmin conectado.',
    });
    out.push({
      title: 'Revisa que lleguen tus entrenos',
      lines: ['Sincroniza tu reloj en Garmin Connect. En un par de minutos llegan tus entrenos de las últimas 2 semanas.'],
      check: async ({ profile }) => (await api.me(profile.token)).activity_count > 0,
      waitText: 'Aún no llegan entrenos. Puede tardar unos minutos; puedes seguir y revisarlo después.',
    });
  } else if (phone === 'iphone') {
    out.push(w === 'apple'
      ? {
        title: 'Tu Apple Watch ya guarda en Salud',
        lines: ['El Apple Watch manda tus entrenos a la app Salud del iPhone automáticamente.', 'Para confirmarlo: abre Salud → Explorar → Actividad → Entrenamientos y revisa que aparezcan.'],
        action: { label: 'Abrir Salud', run: () => Linking.openURL('x-apple-health://') },
      }
      : {
        title: 'Conecta tu reloj a Salud',
        lines: ['Abre la app de tu reloj (Polar Flow, COROS, Zepp, Samsung Health…).', 'En su Configuración busca «Apps conectadas» o «Salud de Apple» y actívala: entrenamientos, ritmo cardíaco, calorías y pasos.'],
      });
    out.push({
      title: 'Instala el Atajo',
      lines: ['El Atajo lee tus entrenos de Salud y los manda al reto. Se instala una sola vez.', 'Toca «Abrir guía del Atajo» → «Copiar mi código» → «Instalar Atajo», pega tu código y toca «Agregar atajo».', 'Ábrelo una vez desde la app Atajos y permite todo en Salud.'],
      action: { label: '🧩 Abrir guía del Atajo', run: ({ nav }) => nav.push({ name: 'shortcut' }) },
      check: async ({ profile }) => !!(await api.me(profile.token)).last_sync_at,
      waitText: 'Todavía no llega nada del Atajo. Ábrelo una vez en la app Atajos y regresa.',
    });
    out.push({
      title: 'Que corra solo',
      lines: w === 'apple'
        ? ['En Atajos → Automatización → ＋ → «Entrenamiento del Apple Watch» → Termina → Cualquier entrenamiento.', 'Elige el atajo «Reto Fitness» y activa «Ejecutar inmediatamente».', 'Agrega una de respaldo: «Hora del día» a las 22:00, diario.']
        : ['En Atajos → Automatización → ＋ → «Hora del día» a las 9:00, diario.', 'Elige el atajo «Reto Fitness» y activa «Ejecutar inmediatamente».', 'Repite para las 14:00, 19:00 y 22:00.'],
      action: { label: 'Abrir Atajos', run: () => Linking.openURL('shortcuts://') },
    });
  } else {
    out.push({
      title: 'Conecta tu reloj a Health Connect',
      lines: ['Abre la app de tu reloj (Samsung Health, Polar Flow, Zepp, COROS…).', 'En su Configuración busca «Health Connect» y actívala: ejercicio, ritmo cardíaco, distancia, calorías y pasos.'],
    });
    out.push({
      title: 'Dale permiso a Reto Fitness',
      lines: ['Toca «Revisar conexión» → «Dar permiso» y permite todo en Health Connect.', 'Ahí mismo verás si tu reloj ya está mandando datos.'],
      action: { label: '🔗 Revisar conexión', run: ({ nav }) => nav.push({ name: 'connection' }) },
      check: async () => { const c = await checkConnection(); return !!(c?.permission && c.origins.length); },
      waitText: 'Todavía falta el permiso o tu reloj no ha mandado datos.',
    });
  }
  out.push({
    title: '¡Listo! ¿Ahora qué?',
    lines: ['Únete al reto de tu gente con el código que te pasaron, o arma tu plan de entrenamiento.'],
  });
  return out;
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

// Selector de cel y reloj (se usa al crear tu perfil y en esta guía)
export function GearPicker({ phone, watch, onPhone, onWatch }: { phone: Phone; watch: Watch | null; onPhone: (p: Phone) => void; onWatch: (w: Watch) => void }) {
  return (
    <View>
      <Text style={s.h2}>¿Qué cel tienes?</Text>
      <View style={{ flexDirection: 'row', gap: 10, flexWrap: 'wrap' }}>
        <Choice label="iPhone" sub="Web app" on={phone === 'iphone'} onPress={() => onPhone('iphone')} />
        <Choice label="Android" sub="La app (APK)" on={phone === 'android'} onPress={() => onPhone('android')} />
      </View>
      <Text style={[s.h2, { marginTop: 16 }]}>¿Qué reloj usas?</Text>
      <View style={{ flexDirection: 'row', gap: 10, flexWrap: 'wrap' }}>
        {phone === 'iphone' ? <Choice label="Apple Watch" sub="Vía Salud" on={watch === 'apple'} onPress={() => onWatch('apple')} /> : null}
        <Choice label="Garmin" sub="Directo" on={watch === 'garmin'} onPress={() => onWatch('garmin')} />
        <Choice label="Otro reloj" sub={phone === 'iphone' ? 'Polar, Coros, Amazfit…' : 'Samsung, Polar, Amazfit…'} on={watch === 'other'} onPress={() => onWatch('other')} />
      </View>
    </View>
  );
}

export function GuideScreen({ profile, nav }: { profile: Profile; nav: Nav }) {
  const [phone, setPhone] = useState<Phone | null>(null);
  const [watch, setWatch] = useState<Watch | null>(null);
  const [picking, setPicking] = useState(false);
  const [i, setI] = useState(0);
  const [ok, setOk] = useState<Record<number, boolean>>({});
  const [checking, setChecking] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    loadGear(profile).then((g) => { setPhone(g.phone); setWatch(g.watch); setPicking(!g.watch); }).catch(() => setPicking(true));
  }, [profile]);

  const steps = phone && watch ? stepsFor(phone, watch) : [];
  const step = steps[i];
  const ctx: Ctx = { profile, nav };

  const runCheck = useCallback(async (quiet = false) => {
    if (!step?.check) return;
    if (!quiet) { setChecking(true); setMsg(null); }
    try {
      const yes = await step.check(ctx);
      setOk((o) => ({ ...o, [i]: yes }));
      if (!yes && !quiet) setMsg(step.waitText ?? 'Todavía no lo detecto.');
    } catch { if (!quiet) setMsg('No pude revisarlo ahorita (¿sin internet?).'); }
    finally { if (!quiet) setChecking(false); }
  }, [step, i]); // eslint-disable-line react-hooks/exhaustive-deps

  // Al regresar a la app (de Garmin Connect, Atajos, Health Connect…) revisa solo
  useEffect(() => {
    runCheck(true);
    const sub = AppState.addEventListener('change', (a) => { if (a === 'active') runCheck(true); });
    const t = step?.check ? setInterval(() => runCheck(true), 8000) : null;
    return () => { sub.remove(); if (t) clearInterval(t); };
  }, [runCheck, step]);

  const choose = async (p: Phone, w: Watch) => {
    await saveGear({ phone: p, watch: w });
    setI(0); setOk({}); setMsg(null);
    // Guarda en tu perfil qué equipo usas (para que la app no te hable de Garmin si no tienes)
    const device = deviceFor(p, w);
    if (profile.name && device !== profile.device) {
      api.updateMe(profile.token, {
        name: profile.name, sex: profile.sex, birth_year: profile.birth_year, weight_kg: profile.weight_kg,
        resting_hr: profile.resting_hr, max_hr: profile.max_hr, device, resting_hr_auto: profile.resting_hr_auto,
      }).catch(() => {});
    }
  };
  const finish = (to?: 'join' | 'plan') => {
    storage.setGuideDone();
    if (to) nav.replace({ name: to }); else if (nav.canGoBack) nav.back(); else nav.replace({ name: 'calendar' });
  };

  if (!phone) return <Screen><Header title="Configura tu reloj" /></Screen>;

  return (
    <Screen>
      <Header title="Configura tu reloj" onBack={nav.canGoBack ? nav.back : undefined} />
      <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 60 }}>
        {picking || !watch ? (
          <Card>
            <GearPicker phone={phone} watch={watch}
              onPhone={(p) => { setPhone(p); if (p === 'android' && watch === 'apple') setWatch(null); }}
              onWatch={(w) => setWatch(w)} />
            <Button title="Siguiente" disabled={!watch} onPress={() => { if (watch) { choose(phone, watch); setPicking(false); } }} style={{ marginTop: 16 }} />
          </Card>
        ) : (
          <>
            <Pressable onPress={() => { tap(); setPicking(true); }}>
              <Text style={[s.dim, { marginBottom: 10 }]}>Tu equipo: <Text style={{ color: C.text, fontFamily: FONT[700] }}>{phone === 'iphone' ? 'iPhone' : 'Android'} + {watchName(watch)}</Text> · <Text style={{ color: C.accent, fontFamily: FONT[700] }}>Cambiar</Text></Text>
            </Pressable>

            {/* Avance */}
            <View style={{ flexDirection: 'row', gap: 6, marginBottom: 12 }}>
              {steps.map((_, k) => (
                <View key={k} style={{ flex: 1, height: 6, borderRadius: 3, backgroundColor: k < i || ok[k] ? C.accent : k === i ? 'rgba(198,244,50,0.45)' : C.line }} />
              ))}
            </View>
            <Text style={[s.hint, { marginBottom: 6 }]}>Paso {i + 1} de {steps.length}</Text>

            <Card style={{ borderColor: ok[i] ? C.accent : C.line }}>
              <Text style={[s.h2, { marginBottom: 8 }]}>{ok[i] ? '✅ ' : ''}{step.title}</Text>
              {step.lines.map((l, k) => (
                <View key={k} style={{ flexDirection: 'row', gap: 8, marginBottom: 6 }}>
                  <Text style={{ color: C.accent, fontFamily: FONT[800] }}>{step.lines.length > 1 ? `${k + 1}.` : '•'}</Text>
                  <Text style={[s.body, { flex: 1, fontSize: 15 }]}>{l}</Text>
                </View>
              ))}
              {i === steps.findIndex((x) => x.action || x.check) ? (
                <Button title="▶ Ver video (1 min)" kind="ghost" onPress={() => { tap(); Linking.openURL(videoFor(phone, watch)); }} style={{ marginTop: 6 }} />
              ) : null}
              {step.action ? <Button title={step.action.label} onPress={() => { tap(); step.action!.run(ctx); }} style={{ marginTop: 10 }} /> : null}
              {step.check ? (
                <>
                  {ok[i] ? <Text style={[s.body, { color: C.accent, marginTop: 10, fontFamily: FONT[700] }]}>¡Listo, ya quedó!</Text> : null}
                  {!ok[i] ? <Button title="Ya lo hice, revisar" kind="ghost" loading={checking} onPress={() => runCheck(false)} style={{ marginTop: 10 }} /> : null}
                  {msg && !ok[i] ? <Text style={[s.hint, { marginTop: 8, color: C.gold }]}>{msg}</Text> : null}
                </>
              ) : null}
            </Card>

            {i === steps.length - 1 ? (
              <View style={{ gap: 10 }}>
                <Button title="🏆 Unirme a un reto" onPress={() => finish('join')} />
                <Button title="📋 Armar mi plan de entrenamiento" kind="ghost" onPress={() => finish('plan')} />
                <Button title="Ir a Home" kind="ghost" onPress={() => finish()} />
              </View>
            ) : (
              <View style={{ flexDirection: 'row', gap: 10 }}>
                {i > 0 ? <Button title="Atrás" kind="ghost" onPress={() => { tap(); setMsg(null); setI(i - 1); }} style={{ flex: 1 }} /> : null}
                <Button title={step.check && !ok[i] ? 'Seguir de todos modos' : 'Siguiente'} kind={step.check && !ok[i] ? 'ghost' : 'primary'}
                  onPress={() => { tap(); setMsg(null); setI(i + 1); }} style={{ flex: 2 }} />
              </View>
            )}
            <Pressable onPress={() => finish()} style={{ marginTop: 16, alignItems: 'center' }}>
              <Text style={s.hint}>Terminar después</Text>
            </Pressable>
          </>
        )}
      </ScrollView>
    </Screen>
  );
}

// Tarjeta en Home mientras no se ha configurado el reloj
export function GuideCard({ nav }: { nav: Nav }) {
  const [show, setShow] = useState(false);
  useEffect(() => { storage.getGuideDone().then((d) => setShow(!d)).catch(() => {}); }, []);
  if (!show) return null;
  return (
    <Pressable onPress={() => { tap(); nav.push({ name: 'guide' }); }}>
      <Card style={{ borderColor: C.accent }}>
        <Text style={[s.body, { fontFamily: FONT[800] }]}>⌚ Termina de configurar tu reloj</Text>
        <Text style={s.dim}>Paso a paso para que tus entrenos lleguen solos.</Text>
      </Card>
    </Pressable>
  );
}
