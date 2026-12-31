// Estado de tus datos (reloj → app) y sincronización manual. Vive en Perfil.
import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import type { Profile } from '../api';
import { autoSyncOnce } from '../autosync';
import { ago } from '../dates';
import { showGarmin, useGear } from '../gear';
import { checkConnection, healthSupported, syncHealth, type ConnectionStatus } from '../health';
import type { Nav } from '../nav';
import { storage } from '../storage';
import { Button, C, Card, ErrorText, FONT, s, Text } from '../ui';
import { GarminCard } from './Garmin';

export function ConnectionCard({ profile, nav, reloadProfile }: { profile: Profile; nav: Nav; reloadProfile: () => Promise<void> }) {
  const [sync, setSync] = useState<{ busy: boolean; msg: string | null; err: string | null }>({ busy: false, msg: null, err: null });
  const [conn, setConn] = useState<ConnectionStatus | null>(null);
  const [garminDirect, setGarminDirect] = useState<boolean | null>(null);
  const refreshConn = useCallback(async () => {
    if (!healthSupported) return;
    try { setConn(await checkConnection()); } catch {}
  }, []);
  const runSync = useCallback(async () => {
    setSync({ busy: true, msg: null, err: null });
    try {
      const r = await syncHealth(profile.token);
      await storage.setLastSync(Date.now());
      setSync({ busy: false, err: null, msg: r.found === 0 ? 'No encontré entrenos de los últimos 30 días en Health Connect.' : `${r.found} entrenos revisados · ${r.inserted} nuevos` });
      await reloadProfile();
    } catch (e) { setSync({ busy: false, msg: null, err: (e as Error).message }); }
    refreshConn();
  }, [profile.token, reloadProfile, refreshConn]);
  useEffect(() => {
    autoSyncOnce(profile.token).then((r) => { setGarminDirect(r.direct); refreshConn(); }).catch(() => {});
  }, [profile.token, refreshConn]);
  const useHC = healthSupported && garminDirect === false;
  const gear = useGear(profile);
  const isGarmin = showGarmin(gear);
  const srcLast = conn ? (isGarmin ? conn.garmin?.last : conn.origins.slice().sort((a, b) => (a.last < b.last ? 1 : -1))[0]?.last) ?? null : null;
  return (
    <>
        <GarminCard profile={profile} nav={nav} />

        <Card>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <Text style={s.h2}>{useHC ? '⌚ Health Connect' : '⌚ Tus entrenos'}</Text>
          </View>
          <Text style={s.dim}>
            Última sincronización: {ago(profile.last_sync_at)} · {profile.activity_count} entrenos guardados
          </Text>
          {garminDirect ? (
            <Text style={[s.dim, { marginTop: 8 }]}>Tus entrenos llegan directo de Garmin cada 15 minutos. Health Connect ya no se usa.</Text>
          ) : null}
          {useHC ? (
            <>
              {conn ? (
                <Pressable onPress={() => nav.push({ name: 'connection' })} style={{ marginTop: 8 }}>
                  <Text style={[s.dim, { color: srcLast ? C.accent : C.gold, fontFamily: FONT[700] }]}>
                    {srcLast
                      ? `✅ ${isGarmin ? 'Garmin conectado' : 'Tu reloj está conectado'} · último dato ${ago(srcLast)}`
                      : !conn.available
                        ? '⚠️ Falta Health Connect · toca para arreglarlo'
                        : !conn.permission
                          ? '⚠️ Falta dar permiso · toca para arreglarlo'
                          : `⚠️ ${isGarmin ? 'Garmin' : 'Tu reloj'} no está mandando datos · toca para conectarlo`}
                  </Text>
                </Pressable>
              ) : null}
              {sync.msg ? <Text style={[s.dim, { color: C.accent, marginTop: 8 }]}>{sync.msg}</Text> : null}
              <ErrorText>{sync.err}</ErrorText>
              <View style={{ flexDirection: 'row', gap: 10, marginTop: 12 }}>
                <Button title="Sincronizar" onPress={runSync} loading={sync.busy} style={{ flex: 1 }} />
                <Button title="Conexión" kind="ghost" onPress={() => nav.push({ name: 'connection' })} />
              </View>
              <Text style={[s.hint, { marginTop: 10 }]}>Se sincroniza solo al abrir la app.</Text>
            </>
          ) : garminDirect || healthSupported ? null : (
            <>
              <Text style={[s.dim, { marginTop: 6 }]}>En iPhone tus entrenos llegan con el Atajo de la app Salud.</Text>
              <Button
                title={profile.last_sync_at ? 'Ver Atajo de iPhone' : 'Configurar Atajo de iPhone'}
                kind={profile.last_sync_at ? 'ghost' : 'primary'}
                onPress={() => nav.push({ name: 'shortcut' })}
                style={{ marginTop: 12 }}
              />
            </>
          )}
          <Pressable onPress={() => nav.push({ name: 'activities' })} style={{ marginTop: 12 }}>
            <Text style={{ color: C.accent, fontFamily: FONT[700] }}>Ver mis entrenos ›</Text>
          </Pressable>
        </Card>

    </>
  );
}
