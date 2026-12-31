import AsyncStorage from '@react-native-async-storage/async-storage';

const TOKEN = 'reto.token';
const LAST_SYNC = 'reto.lastLocalSync';
const LAST_NOTIF = 'reto.lastNotifId';
const HEALTH_EXTRAS = 'reto.healthExtras';

export const storage = {
  getToken: () => AsyncStorage.getItem(TOKEN),
  getGarminDirect: async () => (await AsyncStorage.getItem('reto.garminDirect')) === '1',
  setGarminDirect: (on: boolean) => AsyncStorage.setItem('reto.garminDirect', on ? '1' : '0'),
  getWatch: () => AsyncStorage.getItem('reto.watch'),
  setWatch: (w: string) => AsyncStorage.setItem('reto.watch', w),
  getPhone: () => AsyncStorage.getItem('reto.phone'),
  setPhone: (p: string) => AsyncStorage.setItem('reto.phone', p),
  getGuideDone: async () => (await AsyncStorage.getItem('reto.guideDone')) === '1',
  setGuideDone: () => AsyncStorage.setItem('reto.guideDone', '1'),
  setToken: (t: string) => AsyncStorage.setItem(TOKEN, t),
  clearToken: () => AsyncStorage.removeItem(TOKEN),
  getLastSync: async () => Number((await AsyncStorage.getItem(LAST_SYNC)) ?? 0),
  setLastSync: (ms: number) => AsyncStorage.setItem(LAST_SYNC, String(ms)),
  getLastNotif: async () => Number((await AsyncStorage.getItem(LAST_NOTIF)) ?? 0),
  setLastNotif: (id: number) => AsyncStorage.setItem(LAST_NOTIF, String(id)),
  // Sueño, HRV, VO2 máx, peso y % de grasa: solo si la persona los activa (solo ella los ve)
  getHealthExtras: async () => (await AsyncStorage.getItem(HEALTH_EXTRAS)) === '1',
  setHealthExtras: (on: boolean) => AsyncStorage.setItem(HEALTH_EXTRAS, on ? '1' : '0'),
  // null = todavía no se le ha preguntado
  healthExtrasAnswered: async () => (await AsyncStorage.getItem(HEALTH_EXTRAS)) !== null,
  wasCelebrated: async (key: string) => (await AsyncStorage.getItem(`reto.party.${key}`)) === '1',
  markCelebrated: (key: string) => AsyncStorage.setItem(`reto.party.${key}`, '1'),
};
