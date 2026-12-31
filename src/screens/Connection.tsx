import React, { useCallback, useEffect, useState } from 'react';
import { AppState, ScrollView, View } from 'react-native';
import { ago } from '../dates';
import {
  checkConnection,
  dataDiagnostics,
  type DataCheck,
  openGarminConnect,
  openHealthConnectStore,
  openHealthSettings,
  requestHealthPermission,
  type ConnectionStatus,
} from '../health';
import { storage } from '../storage';
import { showGarmin, useGear } from '../gear';
import { Button, C, Card, ErrorText, Header, Loading, Screen, s, Text, FONT } from '../ui';
import type { Nav } from '../nav';

function Check({ ok, title, children }: { ok: boolean | null; title: string; children?: React.ReactNode }) {
  const icon = ok === null ? '⏳' : ok ? '✅' : '⚠️';
  return (
    <Card style={ok === false ? { borderColor: C.gold } : undefined}>
      <Text style={[s.body, { fontFamily: FONT[800], fontSize: 17 }]}>
        {icon} {title}
      </Text>
      {children ? <View style={{ marginTop: 8 }}>{children}</View> : null}
    </Card>
  );
}

const P = ({ children }: { children: React.ReactNode }) => <Text style={[s.dim, { marginBottom: 6 }]}>{children}</Text>;
const B = ({ children }: { children: React.ReactNode }) => <Text style={{ color: C.text, fontFamily: FONT[800] }}>{children}</Text>;

export function ConnectionScreen({ nav }: { nav: Nav }) {
  const [st, setSt] = useState<ConnectionStatus | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [diag, setDiag] = useState<DataCheck[] | null>(null);
  const [extrasOn, setExtrasOn] = useState(false);

  const check = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      const c = await checkConnection();
      setSt(c);
      setExtrasOn(await storage.getHealthExtras());
      if (c?.permission) setDiag(await dataDiagnostics().catch(() => null));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    check();
    // Al regresar de Garmin Connect o Health Connect, revisa solo
    const sub = AppState.addEventListener('change', (a) => {
      if (a === 'active') check();
    });
    return () => sub.remove();
  }, [check]);

  const gear = useGear();
  const isGarmin = showGarmin(gear);
  const lastOrigin = st?.origins.slice().sort((a, b) => (a.last < b.last ? 1 : -1))[0] ?? null;
  const garminOk = st ? (isGarmin ? !!st.garmin : !!lastOrigin) : null;
  const others = isGarmin ? st?.origins.filter((o) => o.pkg !== 'com.garmin.android.apps.connectmobile') ?? [] : [];

  return (
    <Screen>
      <Header title={isGarmin ? 'Conexión con Garmin' : 'Conexión con tu reloj'} onBack={nav.back} />
      <ScrollView contentContainerStyle={s.content}>
        <Text style={[s.dim, { marginBottom: 12 }]}>
          {isGarmin
            ? 'Tus entrenos van: reloj → Garmin Connect → Health Connect → Reto Fitness. Revisamos cada paso.'
            : 'Tus entrenos van: reloj → la app de tu reloj → Health Connect → Reto Fitness. Revisamos cada paso.'}
        </Text>
        <ErrorText>{error}</ErrorText>
        {!st && busy ? <Loading /> : null}

        {st ? (
          <>
            <Check ok={st.available} title="1. Health Connect en tu cel">
              {st.available ? (
                <P>Instalado y listo.</P>
              ) : (
                <>
                  <P>{st.needsUpdate ? 'Hay que actualizarlo.' : 'No está disponible.'} En Android 14 o más nuevo viene en Configuración; en versiones anteriores se instala desde Play Store.</P>
                  <Button title={st.needsUpdate ? 'Actualizar en Play Store' : 'Abrir en Play Store'} onPress={openHealthConnectStore} />
                </>
              )}
            </Check>

            <Check ok={st.available ? st.permission : null} title="2. Permiso para Reto Fitness">
              {st.permission ? (
                <P>Reto Fitness puede leer tus entrenos y ritmo cardíaco.</P>
              ) : st.available ? (
                <>
                  <P>Falta que le des permiso de leer entrenos, ritmo cardíaco, distancia y calorías.</P>
                  <Button title="Dar permiso" onPress={async () => { await requestHealthPermission(); check(); }} />
                </>
              ) : null}
            </Check>

            {isGarmin ? (
            <Check ok={st.permission ? garminOk : null} title="3. Garmin Connect manda datos a Health Connect">
              {st.garmin ? (
                <P>Último dato de Garmin: {ago(st.garmin.last)}. ¡Todo conectado!</P>
              ) : st.permission ? (
                <>
                  <P>No encontré datos de Garmin de los últimos 14 días. Para conectarlo:</P>
                  <P>1. Abre <B>Garmin Connect</B>.</P>
                  <P>2. Ve a <B>Más</B> (☰) → <B>Configuración</B> → <B>Aplicaciones conectadas</B> → <B>Health Connect</B>. (En algunas versiones aparece directo como «Health Connect» dentro de Configuración.)</P>
                  <P>3. Toca <B>Conectar</B> y <B>permite todo</B>: actividades, ritmo cardíaco, distancia y calorías.</P>
                  <P>4. Sincroniza tu reloj en Garmin Connect y regresa aquí: se revisa solo.</P>
                  <Button title="Abrir Garmin Connect" onPress={openGarminConnect} style={{ marginTop: 6 }} />
                  <View style={{ height: 10 }} />
                  <Button title="Revisar permisos en Health Connect" kind="ghost" onPress={openHealthSettings} />
                  <Text style={[s.hint, { marginTop: 8 }]}>
                    En Health Connect → Permisos de apps → Garmin Connect, confirma que tenga permiso de «escribir» actividad y ritmo cardíaco.
                  </Text>
                </>
              ) : null}
            </Check>
            ) : (
              <Check ok={st.permission ? garminOk : null} title="3. Tu reloj manda datos a Health Connect">
                {lastOrigin ? (
                  <P>Último dato de {lastOrigin.name}: {ago(lastOrigin.last)}. ¡Todo conectado!</P>
                ) : st.permission ? (
                  <>
                    <P>No encontré datos de tu reloj de los últimos 14 días. Para conectarlo:</P>
                    <P>1. Abre la app de tu reloj (<B>Samsung Health</B>, <B>Polar Flow</B>, <B>Zepp</B>, <B>COROS</B>…).</P>
                    <P>2. Busca en su <B>Configuración</B> la opción <B>Health Connect</B> (a veces dice «Apps conectadas»).</P>
                    <P>3. Actívala y <B>permite todo</B>: ejercicio, ritmo cardíaco, distancia y calorías.</P>
                    <P>4. Sincroniza tu reloj en esa app y regresa aquí: se revisa solo.</P>
                    <Button title="Revisar permisos en Health Connect" kind="ghost" onPress={openHealthSettings} style={{ marginTop: 6 }} />
                  </>
                ) : null}
              </Check>
            )}

            {st.permission ? (
              <Check ok={st.background} title="4. Sincronizar en segundo plano">
                {st.background ? (
                  <P>El ranking se actualiza solo cada ~15 min, aunque no abras la app.</P>
                ) : (
                  <>
                    <P>Sin este permiso solo se sincroniza cuando abres la app. (En algunos celulares Android todavía no existe.)</P>
                    <Button title="Dar permiso" kind="ghost" onPress={async () => { await requestHealthPermission(); check(); }} />
                  </>
                )}
              </Check>
            ) : null}

            {others.length ? (
              <Card>
                <Text style={s.h2}>Otras apps que sí mandan datos</Text>
                {others.map((o) => (
                  <P key={o.pkg}>• {o.name} · {ago(o.last)}</P>
                ))}
                <Text style={s.hint}>Para el reto solo se usan los entrenos; si los grabas con otra app también cuentan.</Text>
              </Card>
            ) : null}

            {diag?.length ? (
              <Card>
                <Text style={s.h2}>¿Qué datos llegan? · 7 días</Text>
                {diag.map((d) => {
                  const icon = !d.granted ? '🔒' : d.count ? '✅' : '➖';
                  const txt = !d.granted
                    ? d.extra && !extrasOn ? 'apagado en Perfil' : 'sin permiso'
                    : d.count ? `${d.count} registro${d.count === 1 ? '' : 's'} · ${d.origins.join(', ')}` : 'ninguna app lo está mandando';
                  return (
                    <View key={d.type} style={{ flexDirection: 'row', paddingVertical: 6, borderTopWidth: 1, borderTopColor: C.line }}>
                      <Text style={[s.body, { width: 30 }]}>{icon}</Text>
                      <Text style={[s.body, { flex: 1, fontFamily: FONT[600] }]}>{d.label}</Text>
                      <Text style={[s.dim, { flex: 1.4, textAlign: 'right' }]}>{txt}</Text>
                    </View>
                  );
                })}
                <Text style={s.hint}>
                  🔒 = falta permiso: toca «Dar permisos» (o «Abrir Health Connect»). {isGarmin ? '➖ = hay permiso pero Garmin no lo manda: en Garmin Connect → Configuración → Health Connect revisa que el dato esté activado. Garmin no comparte HRV ni VO₂ máx.' : '➖ = hay permiso pero la app de tu reloj no lo manda: revisa en su configuración de Health Connect que el dato esté activado.'}
                </Text>
                {diag.some((d) => !d.granted && (!d.extra || extrasOn)) ? (
                  <Button title="Dar permisos" onPress={async () => { try { await requestHealthPermission(); } catch {} check(); }} style={{ marginTop: 10 }} />
                ) : null}
              </Card>
            ) : null}

            <Button title="Revisar otra vez" kind="ghost" onPress={check} loading={busy} />
          </>
        ) : null}
      </ScrollView>
    </Screen>
  );
}
