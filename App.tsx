import { StatusBar } from 'expo-status-bar';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { BackHandler, View } from 'react-native';
import { api, type Profile } from './src/api';
import { alertState, initialChallengeCode, onAlertTap } from './src/alerts';
import { registerBackgroundSync } from './src/background';
import type { Nav, Route } from './src/nav';
import { storage } from './src/storage';
import { C, Loading } from './src/ui';
import { ChallengeScreen } from './src/screens/ChallengeScreen';
import { CreateChallenge, JoinChallenge } from './src/screens/CreateJoin';
import { Home } from './src/screens/Home';
import { Onboarding } from './src/screens/Onboarding';
import { ActivitiesScreen, ProfileScreen } from './src/screens/Profile';
import { ShortcutScreen } from './src/screens/Shortcut';
import { ConnectionScreen } from './src/screens/Connection';
import { DashboardScreen } from './src/screens/Dashboard';
import { ActivityDetailScreen } from './src/screens/ActivityDetail';

export default function App() {
  const [booting, setBooting] = useState(true);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [stack, setStack] = useState<Route[]>(() => {
    const code = initialChallengeCode(); // web: se abrió desde un aviso push
    return code ? [{ name: 'home' }, { name: 'challenge', code }] : [{ name: 'home' }];
  });

  // Android: al tocar una notificación se abre su reto
  useEffect(() => onAlertTap((code) => setStack([{ name: 'home' }, { name: 'challenge', code }])), []);

  // Android: si los avisos ya están activos, asegura la tarea en segundo plano
  useEffect(() => {
    if (!profile?.token) return;
    alertState().then((st) => { if (st === 'on') registerBackgroundSync(); }).catch(() => {});
  }, [profile?.token]);

  useEffect(() => {
    (async () => {
      const token = await storage.getToken();
      if (token) {
        try {
          setProfile(await api.me(token));
        } catch (e) {
          if ((e as Error).message === 'Token inválido') await storage.clearToken();
          else setProfile({ token } as Profile); // sin internet: deja entrar y reintenta luego
        }
      }
      setBooting(false);
    })();
  }, []);

  const reloadProfile = useCallback(async () => {
    if (!profile?.token) return;
    try {
      setProfile(await api.me(profile.token));
    } catch {}
  }, [profile?.token]);

  // Si arrancó sin internet, reintenta cargar el perfil completo
  useEffect(() => {
    if (profile && !profile.name) reloadProfile();
  }, [profile, reloadProfile]);

  const nav: Nav = useMemo(
    () => ({
      push: (r) => setStack((st) => [...st, r]),
      replace: (r) => setStack((st) => [...st.slice(0, -1), r]),
      back: () => setStack((st) => (st.length > 1 ? st.slice(0, -1) : st)),
    }),
    [],
  );

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (stack.length > 1) {
        nav.back();
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, [stack.length, nav]);

  const route = stack[stack.length - 1];

  let screen: React.ReactNode;
  if (booting || (profile && !profile.name)) screen = <Loading />;
  else if (!profile) {
    screen = (
      <Onboarding
        onDone={async (p) => {
          await storage.setToken(p.token);
          setProfile(p);
          setStack([{ name: 'home' }]);
        }}
      />
    );
  } else {
    switch (route.name) {
      case 'home':
        screen = <Home profile={profile} nav={nav} reloadProfile={reloadProfile} />;
        break;
      case 'challenge':
        screen = <ChallengeScreen key={route.code} code={route.code} profile={profile} nav={nav} />;
        break;
      case 'create':
        screen = <CreateChallenge profile={profile} nav={nav} />;
        break;
      case 'join':
        screen = <JoinChallenge profile={profile} nav={nav} />;
        break;
      case 'profile':
        screen = (
          <ProfileScreen
            profile={profile}
            nav={nav}
            onSaved={setProfile}
            onLogout={async () => {
              await storage.clearToken();
              setProfile(null);
              setStack([{ name: 'home' }]);
            }}
          />
        );
        break;
      case 'activities':
        screen = <ActivitiesScreen profile={profile} nav={nav} />;
        break;
      case 'shortcut':
        screen = <ShortcutScreen profile={profile} nav={nav} />;
        break;
      case 'connection':
        screen = <ConnectionScreen nav={nav} />;
        break;
      case 'me':
        screen = <DashboardScreen profile={profile} nav={nav} />;
        break;
      case 'activity':
        screen = <ActivityDetailScreen key={route.id} id={route.id} profile={profile} nav={nav} />;
        break;
    }
  }

  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <StatusBar style="light" />
      {screen}
    </View>
  );
}
