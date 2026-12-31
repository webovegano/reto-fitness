import React, { useEffect, useState } from 'react';
import { Linking, Pressable, View } from 'react-native';
import { KeyboardScroll } from '../KeyboardScroll';
import { showGarmin, useGear } from '../gear';
import { RPC_INGEST_URL, SUPABASE_ANON_KEY, api, type Profile } from '../api';
import { ago } from '../dates';
import { copy } from '../platform';
import { Button, C, Card, ErrorText, Field, Header, Screen, s, Text, FONT } from '../ui';
import type { Nav } from '../nav';

function CopyRow({ label, value, secret }: { label: string; value: string; secret?: boolean }) {
  return (
    <Pressable onPress={() => copy(value, `${label} copiado`)} style={{ marginBottom: 12 }}>
      <Text style={s.label}>{label} · tocar para copiar</Text>
      <View style={{ backgroundColor: C.card2, borderRadius: 10, padding: 10, borderWidth: 1, borderColor: C.line }}>
        <Text style={{ color: C.text, fontFamily: 'monospace', fontSize: 12 }} numberOfLines={secret ? 1 : 3}>
          {value}
        </Text>
      </View>
    </Pressable>
  );
}

function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <View style={{ flexDirection: 'row', gap: 12, marginBottom: 16 }}>
      <View style={{ width: 26, height: 26, borderRadius: 13, backgroundColor: C.accent, alignItems: 'center', justifyContent: 'center' }}>
        <Text style={{ color: C.accentText, fontFamily: FONT[800] }}>{n}</Text>
      </View>
      <View style={{ flex: 1 }}>
        <Text style={[s.body, { fontFamily: FONT[800], marginBottom: 4 }]}>{title}</Text>
        {children}
      </View>
    </View>
  );
}

const B = ({ children }: { children: React.ReactNode }) => <Text style={{ fontFamily: FONT[800], color: C.text }}>{children}</Text>;
const P = ({ children }: { children: React.ReactNode }) => <Text style={[s.dim, { marginBottom: 4 }]}>{children}</Text>;

export function ShortcutScreen({ profile, nav }: { profile: Profile; nav: Nav }) {
  const [link, setLink] = useState<string | null | undefined>(undefined);
  const gear = useGear(profile);
  const w = gear?.watch ?? null;
  const [manual, setManual] = useState(false);
  const [newLink, setNewLink] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    api.config().then((c) => setLink(c.shortcut_url ?? null)).catch(() => setLink(null));
  }, []);
  const showManual = manual || link === null;

  return (
    <Screen>
      <Header title="Atajo de iPhone" onBack={nav.back} />
      <KeyboardScroll contentContainerStyle={s.content}>
        <Card style={profile.last_sync_at ? { borderColor: C.accent } : undefined}>
          <Text style={s.body}>
            {profile.last_sync_at
              ? `✅ Tu Atajo ya está mandando datos (última vez ${ago(profile.last_sync_at)}).`
              : 'El Atajo lee tus entrenos de la app Salud y los manda al reto. Se instala una vez y luego corre solo.'}
          </Text>
        </Card>

        {showGarmin(gear) ? (
          <Pressable onPress={() => nav.push({ name: 'garmin' })}>
            <Card style={{ borderColor: C.accent }}>
              <Text style={[s.body, { fontFamily: FONT[700] }]}>⌚ ¿Tu reloj es Garmin?</Text>
              <Text style={s.dim}>No necesitas el Atajo: conecta Garmin directo y tus entrenos llegan solos. Toca aquí.</Text>
            </Card>
          </Pressable>
        ) : null}

        {link ? (
          <Card style={{ borderColor: C.accent }}>
            <Text style={s.h2}>Instálalo en 3 toques</Text>
            <Step n={1} title="Copia tu código personal">
              <Button title="Copiar mi código" kind="ghost" onPress={() => copy(profile.token, 'Código copiado')} />
            </Step>
            <Step n={2} title="Instala el Atajo">
              <P>Se abre en la app Atajos → <B>Agregar atajo</B>. Cuando te pregunte, <B>pega tu código</B>.</P>
              <Button title="Instalar Atajo «Reto Fitness»" onPress={() => Linking.openURL(link)} />
            </Step>
            <Step n={3} title="Pruébalo y deja que corra solo">
              <P>Ábrelo una vez y permite el acceso a Salud. Luego crea las automatizaciones de abajo («Que corra solo»).</P>
            </Step>
          </Card>
        ) : null}

        {link && !manual ? (
          <Pressable onPress={() => setManual(true)} style={{ marginBottom: 12 }}>
            <Text style={{ color: C.dim }}>▸ Armarlo a mano (si el enlace no funciona)</Text>
          </Pressable>
        ) : null}

        {showManual ? (
        <>
        <Card>
          <Text style={s.h2}>Tus datos para el Atajo</Text>
          <CopyRow label="Código personal" value={profile.token} secret />
          <CopyRow label="URL" value={RPC_INGEST_URL} />
          <CopyRow label="Llave (apikey)" value={SUPABASE_ANON_KEY} secret />
          <Text style={s.hint}>Tu código personal es como una contraseña: no lo compartas.</Text>
        </Card>

        <Card>
          <Text style={s.h2}>Armar el Atajo</Text>
          <P>En la app Atajos (Shortcuts) → ＋ Nuevo atajo, llámalo «Reto Fitness». Agrega estas acciones en orden:</P>
          <View style={{ height: 8 }} />
          <Step n={1} title="Texto → tu código">
            <P>Acción <B>Texto</B>, pega tu código personal. Luego <B>Definir variable</B> «Codigo».</P>
          </Step>
          <Step n={2} title="Buscar entrenamientos">
            <P><B>Buscar muestras de Salud</B> (Find Health Samples): Tipo <B>Entrenamientos</B>, filtro «Fecha de inicio · está en los últimos · 3 días», límite 20.</P>
          </Step>
          <Step n={3} title="Repetir con cada">
            <P><B>Repetir con cada</B> sobre esas muestras. Todo lo de los pasos 4–9 va DENTRO del repetir.</P>
          </Step>
          <Step n={4} title="Fechas">
            <P><B>Formatear fecha</B>: «Elemento de repetición › Fecha de inicio», formato <B>ISO 8601</B> → variable «Inicio».</P>
            <P>Otra vez con «Fecha de finalización» → variable «Fin».</P>
          </Step>
          <Step n={5} title="Ritmo cardíaco">
            <P><B>Buscar muestras de Salud</B>: Tipo <B>Ritmo cardíaco</B>, «Fecha de inicio está entre» Elemento › Fecha de inicio y Elemento › Fecha de finalización, sin límite.</P>
            <P><B>Obtener detalles de muestras de Salud</B> → <B>Valor</B>. <B>Combinar texto</B> con «Nueva línea» → variable «FC».</P>
          </Step>
          <Step n={6} title="Calorías">
            <P>Igual que el 5 pero Tipo <B>Energía activa</B>, luego Valor → <B>Calcular estadísticas: Suma</B> → variable «Cal».</P>
          </Step>
          <Step n={7} title="Distancias">
            <P>Igual con <B>Distancia caminando + corriendo</B> → Suma → «KmCorrer», y con <B>Distancia en bicicleta</B> → Suma → «KmBici».</P>
          </Step>
          <Step n={8} title="Nombre del entreno">
            <P><B>Obtener detalles de muestras de Salud</B> del Elemento de repetición: <B>Nombre</B> → «Tipo». Repite con <B>Valor</B> → «Valor» y <B>Unidad</B> → «Unidad».</P>
          </Step>
          <Step n={9} title="Diccionario">
            <P><B>Diccionario</B> con estas llaves (todas Texto):</P>
            <Text style={{ color: C.text, fontFamily: 'monospace', fontSize: 12, lineHeight: 18 }}>
              type → Tipo{'\n'}start → Inicio{'\n'}end → Fin{'\n'}hr → FC{'\n'}calories → Cal{'\n'}walk_run_km → KmCorrer{'\n'}cycling_km → KmBici{'\n'}workout_value → Valor{'\n'}workout_unit → Unidad{'\n'}source → apple_health
            </Text>
            <P>Aquí termina el repetir.</P>
          </Step>
          <Step n={10} title="FC en reposo (fuera del repetir)">
            <P><B>Buscar muestras de Salud</B>: Tipo <B>Frecuencia cardíaca en reposo</B>, últimos 7 días → Valor → <B>Calcular estadísticas: Promedio</B> → variable «Reposo».</P>
          </Step>
          <Step n={11} title="Datos del día (fuera del repetir)">
            <P>Para pasos y quema total. Con <B>Buscar muestras de Salud</B> de hoy («Fecha de inicio · es hoy») → Valor → <B>Calcular estadísticas: Suma</B>:</P>
            <P>• <B>Pasos</B> → «Pasos» · <B>Energía activa</B> → «ActHoy» · <B>Energía en reposo</B> → «RepHoy»</P>
            <P>Opcional (solo tú lo ves): <B>Variabilidad de la frecuencia cardíaca</B> → Promedio → «HRV» · <B>VO₂ máx</B> y <B>Peso</B> → la más reciente (límite 1).</P>
            <P><B>Formatear fecha</B>: Fecha actual, formato personalizado <B>yyyy-MM-dd</B> → «Hoy». Luego <B>Diccionario</B> con date → Hoy, steps → Pasos, active_kcal → ActHoy, resting_kcal → RepHoy (y hrv_ms, vo2max, weight_kg si los agregaste). <B>Lista</B> con ese diccionario → variable «Dia».</P>
          </Step>
          <Step n={12} title="Mandar al reto">
            <P><B>Obtener contenido de URL</B>: la URL de arriba. Método <B>POST</B>.</P>
            <P>Encabezados: <B>apikey</B> = la llave · <B>Content-Type</B> = application/json. (No agregues «Authorization».)</P>
            <P>Cuerpo <B>JSON</B>: <B>p_token</B> (Texto) = Codigo · <B>p_activities</B> (Arreglo) = Resultados de repetición · <B>p_resting_hr</B> (Número) = Reposo · <B>p_daily</B> (Arreglo) = Dia.</P>
          </Step>
          <Step n={13} title="Probar">
            <P>Toca ▶. La primera vez pide permiso a Salud: permite todo. Debe responder algo como {'{"inserted": 2 ...}'}. Revisa «Mis entrenos» en esta app.</P>
          </Step>
        </Card>

        <Card>
          <Text style={s.h2}>Compártelo con el grupo</Text>
          <P>Abre el atajo «Reto Fitness» → ⓘ (detalles) → <B>Preguntas de importación</B> → agrega una sobre el Texto del paso 1 («Pega tu código personal»). Luego <B>Compartir → Copiar enlace de iCloud</B> y pégalo aquí: a todos les aparecerá el botón de instalar.</P>
          <Field label="Enlace de iCloud" value={newLink} onChangeText={setNewLink} autoCapitalize="none" autoCorrect={false} placeholder="https://www.icloud.com/shortcuts/…" />
          <ErrorText>{error}</ErrorText>
          {saved ? <Text style={[s.dim, { color: C.accent, marginBottom: 8 }]}>✅ Listo, ya está compartido.</Text> : null}
          <Button
            title="Compartir enlace con el grupo"
            kind="ghost"
            disabled={!newLink.trim()}
            onPress={async () => {
              setError(null);
              try {
                const cfg = await api.setShortcutUrl(profile.token, newLink.trim());
                setLink(cfg.shortcut_url ?? null);
                setSaved(true);
                setManual(false);
              } catch (e) {
                setError((e as Error).message);
              }
            }}
          />
        </Card>
        </>
        ) : null}

        <Card>
          <Text style={s.h2}>Que corra solo</Text>
          <P>Atajos → <B>Automatización</B> → ＋, y en cada una elige <B>Ejecutar inmediatamente</B> y el atajo «Reto Fitness»:</P>
          {w === null || w === 'apple' ? <P>• <B>Apple Watch:</B> «Entrenamiento del Apple Watch» → Termina → Cualquier entrenamiento.</P> : null}
          {w === null || w === 'garmin' ? <P>• <B>Garmin:</B> «App» → Garmin Connect → Se cierra (tu entreno ya se sincronizó a Salud).</P> : null}
          {w === 'other' ? <P>• <B>Tu reloj:</B> «App» → la app de tu reloj → Se cierra (cuando ya sincronizó a Salud).</P> : null}
          <P>• <B>Respaldo:</B> «Hora del día» a las 9:00, 14:00, 19:00 y 22:00, diario (una automatización por hora).</P>
          <Text style={[s.hint, { marginTop: 6 }]}>
            Con el iPhone bloqueado, iOS a veces no deja leer Salud; por eso conviene que alguna corra cuando sueles usar el cel.
            {w === null || w === 'garmin' ? ' Si eres de Garmin: en Garmin Connect activa Configuración → Apple Salud.' : ''}
          </Text>
        </Card>
      </KeyboardScroll>
    </Screen>
  );
}
