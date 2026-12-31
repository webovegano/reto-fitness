// Qué cel y qué reloj usa cada quien: decide qué pasos y qué textos se muestran (nada de Garmin si no tienes Garmin).
import { useEffect, useState } from 'react';
import { Platform } from 'react-native';
import type { Device, Profile } from './api';
import { storage } from './storage';

export type Phone = 'android' | 'iphone';
export type Watch = 'apple' | 'garmin' | 'other';
export interface Gear { phone: Phone; watch: Watch | null }

export const defaultPhone = (): Phone => (Platform.OS === 'android' ? 'android' : 'iphone');

export function deviceFor(phone: Phone, watch: Watch): Device {
  if (watch === 'garmin') return phone === 'android' ? 'android_garmin' : 'iphone_garmin';
  if (watch === 'apple') return 'iphone_applewatch';
  return phone === 'android' ? 'android' : 'iphone';
}

export function gearFromDevice(d?: Device | null): Gear | null {
  switch (d) {
    case 'android_garmin': return { phone: 'android', watch: 'garmin' };
    case 'iphone_garmin': return { phone: 'iphone', watch: 'garmin' };
    case 'iphone_applewatch': return { phone: 'iphone', watch: 'apple' };
    case 'android': return { phone: 'android', watch: null };
    case 'iphone': return { phone: 'iphone', watch: null };
    default: return null;
  }
}

export async function saveGear(g: { phone: Phone; watch: Watch }) {
  await Promise.all([storage.setWatch(g.watch), storage.setPhone(g.phone)]);
}

export async function loadGear(profile?: Profile | null): Promise<Gear> {
  const [w, p] = await Promise.all([storage.getWatch().catch(() => null), storage.getPhone().catch(() => null)]);
  const fromProfile = gearFromDevice(profile?.device);
  return {
    phone: (p as Phone) || fromProfile?.phone || defaultPhone(),
    watch: (w as Watch) || fromProfile?.watch || null,
  };
}

export function useGear(profile?: Profile | null): Gear | null {
  const [g, setG] = useState<Gear | null>(null);
  useEffect(() => { loadGear(profile).then(setG).catch(() => setG({ phone: defaultPhone(), watch: null })); }, [profile?.device]); // eslint-disable-line react-hooks/exhaustive-deps
  return g;
}

// ¿Mostrar cosas de Garmin? Solo si tiene Garmin o si todavía no sabemos qué reloj usa.
export const showGarmin = (g: Gear | null) => !g || g.watch === null || g.watch === 'garmin';
