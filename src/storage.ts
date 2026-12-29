import AsyncStorage from '@react-native-async-storage/async-storage';

const TOKEN = 'reto.token';
const LAST_SYNC = 'reto.lastLocalSync';
const LAST_NOTIF = 'reto.lastNotifId';

export const storage = {
  getToken: () => AsyncStorage.getItem(TOKEN),
  setToken: (t: string) => AsyncStorage.setItem(TOKEN, t),
  clearToken: () => AsyncStorage.removeItem(TOKEN),
  getLastSync: async () => Number((await AsyncStorage.getItem(LAST_SYNC)) ?? 0),
  setLastSync: (ms: number) => AsyncStorage.setItem(LAST_SYNC, String(ms)),
  getLastNotif: async () => Number((await AsyncStorage.getItem(LAST_NOTIF)) ?? 0),
  setLastNotif: (id: number) => AsyncStorage.setItem(LAST_NOTIF, String(id)),
};
