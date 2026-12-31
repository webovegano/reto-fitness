import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import * as SplashScreen from 'expo-splash-screen';
import { Intro } from './src/Intro';

// La pantalla nativa (logo) se queda hasta que la nuestra toma el relevo
SplashScreen.preventAutoHideAsync().catch(() => {});
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { BackHandler, Platform, Pressable, View } from 'react-native';
import { useFonts, Outfit_400Regular, Outfit_500Medium, Outfit_600SemiBold, Outfit_700Bold, Outfit_800ExtraBold, Outfit_900Black } from '@expo-google-fonts/outfit';
import { api, type Profile } from './src/api';
import { alertState, initialChallengeCode, onAlertTap } from './src/alerts';
import { registerBackgroundSync } from './src/background';
import type { Nav, Route } from './src/nav';
import { storage } from './src/storage';
import { C, FONT, Icon, Loading, Text } from './src/ui';
import { tap } from './src/haptics';
import { ChallengeScreen } from './src/screens/ChallengeScreen';
import { CreateChallenge, JoinChallenge } from './src/screens/CreateJoin';
import { Home } from './src/screens/Home';
import { Onboarding } from './src/screens/Onboarding';
import { ActivitiesScreen, ProfileScreen } from './src/screens/Profile';
import { ShortcutScreen } from './src/screens/Shortcut';
import { ConnectionScreen } from './src/screens/Connection';
import { GarminScreen } from './src/screens/Garmin';
import { GuideScreen } from './src/screens/Guide';
import { HomeScreen } from './src/screens/HomeTab';
import { PlanScreen } from './src/screens/Plan';
import { CalendarLinkScreen } from './src/screens/CalendarLink';
import { InviteLanding } from './src/screens/InviteLanding';
import { nativeInitialInvite, onInviteLink, webInviteCode } from './src/invite';
import { isStandaloneWeb } from './src/platform';
import { DashboardScreen } from './src/screens/Dashboard';
import { ActivityDetailScreen } from './src/screens/ActivityDetail';

type TabName = 'home' | 'calendar' | 'plan' | 'me' | 'profile';
const TABS: { name: TabName; label: string; icon: React.ComponentProps<typeof Icon>['name']; iconOn: React.ComponentProps<typeof Icon>['name'] }[] = [
  { name: 'calendar', label: 'Home', icon: 'home-outline', iconOn: 'home' },
  { name: 'plan', label: 'Mi plan', icon: 'calendar-outline', iconOn: 'calendar' },
  { name: 'home', label: 'Retos', icon: 'trophy-outline', iconOn: 'trophy' },
  { name: 'me', label: 'Mi avance', icon: 'stats-chart-outline', iconOn: 'stats-chart' },
  { name: 'profile', label: 'Perfil', icon: 'person-circle-outline', iconOn: 'person-circle' },
];

function TabBar({ active, onPress }: { active: TabName; onPress: (t: TabName) => void }) {
  // Deja libre la barra de navegación de Android (gestos o 3 botones)
  const { bottom } = useSafeAreaInsets();
  return (
    <View
      style={{
        flexDirection: 'row', backgroundColor: '#12161C', borderTopWidth: 1, borderTopColor: C.line,
        paddingTop: 8, paddingBottom: Platform.OS === 'web' ? 10 : Math.max(bottom, 10) + 6,
      }}
    >
      {TABS.map((t) => {
        const on = t.name === active;
        return (
          <Pressable key={t.name} onPress={() => { tap(); onPress(t.name); }} style={{ flex: 1, alignItems: 'center', gap: 2 }}>
            <Icon name={on ? t.iconOn : t.icon} size={24} color={on ? C.accent : C.dim} />
            <Text style={{ fontSize: 11, color: on ? C.accent : C.dim, fontFamily: on ? FONT[700] : FONT[500] }}>{t.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <Main />
    </SafeAreaProvider>
  );
}

function Main() {
  const insets = useSafeAreaInsets();
  const [showIntro, setShowIntro] = useState(true);
  const [fontsLoaded] = useFonts({
    Outfit_400Regular, Outfit_500Medium, Outfit_600SemiBold, Outfit_700Bold, Outfit_800ExtraBold, Outfit_900Black,
  });
  useEffect(() => {
    if (fontsLoaded) SplashScreen.hideAsync().catch(() => {});
  }, [fontsLoaded]);
  const [booting, setBooting] = useState(true);
  // Invitación a un reto (link ?unirse=CODIGO o retofitness://unirse/CODIGO)
  const [invite, setInvite] = useState<string | null>(() => webInviteCode());
  const [landing, setLanding] = useState(() => !!invite && Platform.OS === 'web' && !isStandaloneWeb());
  useEffect(() => {
    nativeInitialInvite().then((c) => c && setInvite(c));
    return onInviteLink((c) => setInvite(c));
  }, []);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [stack, setStack] = useState<Route[]>(() => {
    const code = initialChallengeCode(); // web: se abrió desde un aviso push
    return code ? [{ name: 'home' }, { name: 'challenge', code }] : [{ name: 'calendar' }];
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

  useEffect(() => {
    if (booting || landing || !invite || !profile?.name) return;
    setStack([{ name: 'home' }, { name: 'join', code: invite }]);
    setInvite(null);
  }, [booting, landing, invite, profile?.name]);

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
      canGoBack: false,
    }),
    [],
  );
  const navHere: Nav = useMemo(() => ({ ...nav, canGoBack: stack.length > 1 }), [nav, stack.length]);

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
  const isTab = !(landing && invite) && stack.length === 1 && (route.name === 'home' || route.name === 'calendar' || route.name === 'plan' || route.name === 'me' || route.name === 'profile');

  let screen: React.ReactNode;
  if (!fontsLoaded) return <View style={{ flex: 1, backgroundColor: C.bg }} />;
  const intro = showIntro ? <Intro ready={!booting} onDone={() => setShowIntro(false)} /> : null;
  if (landing && invite) screen = <InviteLanding code={invite} onContinue={() => setLanding(false)} />;
  else if (booting || (profile && !profile.name)) screen = <Loading />;
  else if (!profile) {
    screen = (
      <Onboarding
        onDone={async (p) => {
          await storage.setToken(p.token);
          setProfile(p);
          if (invite) {
            setStack([{ name: 'home' }, { name: 'join', code: invite }]);
            setInvite(null);
          } else setStack([{ name: 'calendar' }, { name: 'guide' }]);
        }}
      />
    );
  } else {
    switch (route.name) {
      case 'home':
        screen = <Home profile={profile} nav={navHere} reloadProfile={reloadProfile} />;
        break;
      case 'challenge':
        screen = <ChallengeScreen key={route.code} code={route.code} profile={profile} nav={navHere} />;
        break;
      case 'create':
        screen = <CreateChallenge profile={profile} nav={navHere} />;
        break;
      case 'join':
        screen = <JoinChallenge key={route.code ?? 'join'} profile={profile} nav={navHere} initialCode={route.code} />;
        break;
      case 'profile':
        screen = (
          <ProfileScreen
            profile={profile}
            nav={navHere}
            onSaved={setProfile}
            reloadProfile={reloadProfile}
            onLogout={async () => {
              await storage.clearToken();
              setProfile(null);
              setStack([{ name: 'calendar' }]);
            }}
          />
        );
        break;
      case 'activities':
        screen = <ActivitiesScreen profile={profile} nav={navHere} />;
        break;
      case 'shortcut':
        screen = <ShortcutScreen profile={profile} nav={navHere} />;
        break;
      case 'connection':
        screen = <ConnectionScreen nav={navHere} />;
        break;
      case 'garmin':
        screen = <GarminScreen profile={profile} nav={navHere} />;
        break;
      case 'calendar':
        screen = <HomeScreen profile={profile} nav={navHere} reloadProfile={reloadProfile} />;
        break;
      case 'plan':
        screen = <PlanScreen profile={profile} nav={navHere} />;
        break;
      case 'calendarLink':
        screen = <CalendarLinkScreen profile={profile} nav={navHere} />;
        break;
      case 'guide':
        screen = <GuideScreen profile={profile} nav={navHere} />;
        break;
      case 'me':
        screen = <DashboardScreen profile={profile} nav={navHere} />;
        break;
      case 'activity':
        screen = <ActivityDetailScreen key={route.id} id={route.id} profile={profile} nav={navHere} />;
        break;
    }
  }

  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <StatusBar style="light" />
      <View style={{ flex: 1, paddingBottom: profile?.name && isTab ? 0 : insets.bottom }}>{screen}</View>
      {profile?.name && isTab ? <TabBar active={route.name as TabName} onPress={(t) => setStack([{ name: t }])} /> : null}
      {intro}
    </View>
  );
}
