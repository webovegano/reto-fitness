import React, { useCallback, useEffect, useState } from 'react';
import { AppState, Platform } from 'react-native';
import { alertState, enableAlerts, type AlertState } from '../alerts';
import { Button, C, Card, ErrorText, s, Text } from '../ui';

// Tarjeta para activar avisos ("te pasaron", reacciones). Se esconde sola cuando ya están activos,
// salvo con showWhenOn (pantalla de perfil).
export function AlertsCard({ token, showWhenOn }: { token: string; showWhenOn?: boolean }) {
  const [st, setSt] = useState<AlertState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(() => {
    alertState().then(setSt).catch(() => setSt('unsupported'));
  }, []);
  useEffect(() => {
    refresh();
    const sub = AppState.addEventListener('change', (a) => a === 'active' && refresh());
    return () => sub.remove();
  }, [refresh]);

  if (!st || st === 'unsupported') return null;
  if (st === 'on' && !showWhenOn) return null;

  return (
    <Card style={st === 'on' ? undefined : { borderColor: C.accent }}>
      <Text style={s.h2}>{st === 'on' ? '🔔 Avisos activados' : '🔔 Que te avisen cuando te rebasen'}</Text>
      {st === 'on' ? (
        <Text style={s.dim}>Te avisamos cuando alguien te pase en un reto o reaccione a tus entrenos.</Text>
      ) : st === 'install-first' ? (
        <Text style={s.dim}>
          En iPhone los avisos solo funcionan con la app instalada: en Safari toca Compartir → Agregar a inicio, y
          ábrela desde el ícono.
        </Text>
      ) : st === 'denied' ? (
        <Text style={s.dim}>
          Los avisos están bloqueados. {Platform.OS === 'android'
            ? 'Actívalos en Ajustes → Apps → Reto Fitness → Notificaciones.'
            : 'Actívalos en Ajustes → Notificaciones → Reto.'}
        </Text>
      ) : (
        <>
          <Text style={[s.dim, { marginBottom: 12 }]}>
            «😤 Toño te pasó por 12 pts». Un aviso cuando alguien te rebase o reaccione a tus entrenos.
          </Text>
          <ErrorText>{error}</ErrorText>
          <Button
            title="Activar avisos"
            loading={busy}
            onPress={async () => {
              setBusy(true);
              setError(null);
              try {
                setSt(await enableAlerts(token));
              } catch (e) {
                setError((e as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          />
        </>
      )}
    </Card>
  );
}
