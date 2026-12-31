import React, { useState } from 'react';
import { Pressable, View } from 'react-native';
import { parseYmd, ymd } from './dates';
import { tap } from './haptics';
import { C, FONT, Text } from './ui';

const MONTHS = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
const DOW = ['L', 'M', 'M', 'J', 'V', 'S', 'D'];

// Calendario de un mes para escoger un día (funciona igual en Android y en iPhone)
export function DatePicker({ value, onChange, min, max, rangeFrom }: {
  value: string; onChange: (d: string) => void; min?: string; max?: string; rangeFrom?: string;
}) {
  const v = parseYmd(value);
  const [month, setMonth] = useState(new Date(v.getFullYear(), v.getMonth(), 1));
  const first = (month.getDay() + 6) % 7; // lunes = 0
  const daysIn = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const cells: (number | null)[] = [...Array(first).fill(null), ...Array.from({ length: daysIn }, (_, i) => i + 1)];
  while (cells.length % 7) cells.push(null);
  const go = (d: number) => { tap(); setMonth(new Date(month.getFullYear(), month.getMonth() + d, 1)); };
  const today = ymd(new Date());

  return (
    <View style={{ backgroundColor: C.card2, borderRadius: 14, borderWidth: 1, borderColor: C.line, padding: 10, marginBottom: 12 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
        <Pressable onPress={() => go(-1)} hitSlop={10} style={{ padding: 6 }}><Text style={{ color: C.text, fontSize: 20 }}>‹</Text></Pressable>
        <Text style={{ color: C.text, fontFamily: FONT[800], fontSize: 16 }}>{MONTHS[month.getMonth()]} {month.getFullYear()}</Text>
        <Pressable onPress={() => go(1)} hitSlop={10} style={{ padding: 6 }}><Text style={{ color: C.text, fontSize: 20 }}>›</Text></Pressable>
      </View>
      <View style={{ flexDirection: 'row' }}>
        {DOW.map((d, i) => (
          <Text key={i} style={{ flex: 1, textAlign: 'center', color: C.dim, fontSize: 12, fontFamily: FONT[700], paddingVertical: 4 }}>{d}</Text>
        ))}
      </View>
      {Array.from({ length: cells.length / 7 }, (_, r) => (
        <View key={r} style={{ flexDirection: 'row' }}>
          {cells.slice(r * 7, r * 7 + 7).map((d, i) => {
            if (!d) return <View key={i} style={{ flex: 1, height: 40 }} />;
            const key = ymd(new Date(month.getFullYear(), month.getMonth(), d));
            const off = (min && key < min) || (max && key > max);
            const sel = key === value;
            const inRange = rangeFrom && key >= rangeFrom && key < value;
            return (
              <Pressable key={i} disabled={!!off} onPress={() => { tap(); onChange(key); }} style={{ flex: 1, height: 40, alignItems: 'center', justifyContent: 'center' }}>
                <View style={{
                  width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center',
                  backgroundColor: sel ? C.accent : inRange ? 'rgba(198,244,50,0.15)' : 'transparent',
                  borderWidth: key === today && !sel ? 1 : 0, borderColor: C.dim,
                }}>
                  <Text style={{ color: sel ? C.accentText : off ? '#4A5160' : C.text, fontFamily: sel ? FONT[800] : FONT[600] }}>{d}</Text>
                </View>
              </Pressable>
            );
          })}
        </View>
      ))}
    </View>
  );
}
