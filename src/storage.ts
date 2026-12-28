import AsyncStorage from '@react-native-async-storage/async-storage';

const TOKEN = 'reto.token';
const LAST_SYNC = 'reto.lastLocalSync';

export const storage = {
  getToken: () => AsyncStorage.getItem(TOKEN),
  setToken: (t: string) => AsyncStorage.setItem(TOKEN, t),
  clearToken: () => AsyncStorage.removeItem(TOKEN),
  getLastSync: async () => Number((await AsyncStorage.getItem(LAST_SYNC)) ?? 0),
  setLastSync: (ms: number) => AsyncStorage.setItem(LAST_SYNC, String(ms)),
};
