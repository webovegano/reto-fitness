import React from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { RPC_INGEST_URL, SUPABASE_ANON_KEY, type Profile } from '../api';
import { ago } from '../dates';
import { copy } from '../platform';
import { C, Card, Header, Screen, s } from '../ui';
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
        <Text style={{ color: C.accentText, fontWeight: '800' }}>{n}</Text>
      </View>
      <View style={{ flex: 1 }}>
        <Text style={[s.body, { fontWeight: '800', marginBottom: 4 }]}>{title}</Text>
        {children}
      </View>
    </View>
  );
}

const B = ({ children }: { children: React.ReactNode }) => <Text style={{ fontWeight: '800', color: C.text }}>{children}</Text>;
const P = ({ children }: { children: React.ReactNode }) => <Text style={[s.dim, { marginBottom: 4 }]}>{children}</Text>;

export function ShortcutScreen({ profile, nav }: { profile: Profile; nav: Nav }) {
  return (
    <Screen>
      <Header title="Atajo de iPhone" onBack={nav.back} />
      <ScrollView contentContainerStyle={s.content}>
        <Card style={profile.last_sync_at ? { borderColor: C.accent } : undefined}>
          <Text style={s.body}>
            {profile.last_sync_at
              ? `✅ Tu Atajo ya está mandando datos (última vez ${ago(profile.last_sync_at)}).`
              : 'El Atajo lee tus entrenos de la app Salud y los manda al reto. Se arma una vez (≈10 min) y luego corre solo.'}
          </Text>
          <Text style={[s.hint, { marginTop: 8 }]}>
            ¿Alguien del grupo ya lo armó? Pídele el enlace de iCloud: al instalarlo solo pegas tu código personal.
          </Text>
        </Card>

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
          <Step n={10} title="Mandar al reto">
            <P><B>Obtener contenido de URL</B>: la URL de arriba. Método <B>POST</B>.</P>
            <P>Encabezados: <B>apikey</B> = la llave · <B>Content-Type</B> = application/json. (No agregues «Authorization».)</P>
            <P>Cuerpo <B>JSON</B>: <B>p_token</B> (Texto) = Codigo · <B>p_activities</B> (Arreglo) = Resultados de repetición.</P>
          </Step>
          <Step n={11} title="Probar">
            <P>Toca ▶. La primera vez pide permiso a Salud: permite todo. Debe responder algo como {'{"inserted": 2 ...}'}. Revisa «Mis entrenos» en esta app.</P>
          </Step>
        </Card>

        <Card>
          <Text style={s.h2}>Que corra solo</Text>
          <P>Atajos → <B>Automatización</B> → ＋, y en cada una elige <B>Ejecutar inmediatamente</B> y el atajo «Reto Fitness»:</P>
          <P>• <B>Apple Watch:</B> «Entrenamiento del Apple Watch» → Termina → Cualquier entrenamiento.</P>
          <P>• <B>Garmin:</B> «App» → Garmin Connect → Se cierra (tu entreno ya se sincronizó a Salud).</P>
          <P>• <B>Respaldo:</B> «Hora del día» a las 9:00, 14:00, 19:00 y 22:00, diario (una automatización por hora).</P>
          <Text style={[s.hint, { marginTop: 6 }]}>
            Con el iPhone bloqueado, iOS a veces no deja leer Salud; por eso conviene que alguna corra cuando sueles usar el cel.
            Si eres de Garmin: en Garmin Connect activa Configuración → Apple Salud.
          </Text>
        </Card>
      </ScrollView>
    </Screen>
  );
}
