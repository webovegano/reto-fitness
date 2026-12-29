import React, { useRef } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type ViewStyle,
} from 'react-native';
import type { GoalMetric, Metric, Sport } from './api';
import { useScrollToInput } from './KeyboardScroll';

export const C = {
  bg: '#0E1116',
  card: '#171B22',
  card2: '#1F2530',
  line: '#2A313D',
  text: '#F2F4F7',
  dim: '#8A94A6',
  accent: '#C6F432',
  accentText: '#11140A',
  danger: '#FF6B6B',
  gold: '#FFD15C',
  silver: '#C9D2DE',
  bronze: '#E3A36F',
};

// Colores para las líneas de cada participante (alto contraste sobre fondo oscuro)
export const PLAYER_COLORS = ['#C6F432', '#5CC8FF', '#FF7AB8', '#FFB547', '#A78BFA', '#4ADE80', '#F87171', '#E5E7EB'];

export const METRICS: Record<Metric, { label: string; short: string; unit: string; decimals: number; icon: string; help: string }> = {
  calories: { label: 'Calorías quemadas', short: 'Calorías', unit: 'kcal', decimals: 0, icon: '🔥', help: 'Suma de calorías activas de todos tus entrenos.' },
  run_km: { label: 'Kilómetros corriendo', short: 'Km corriendo', unit: 'km', decimals: 1, icon: '🏃', help: 'Solo cuentan entrenos de correr (calle o caminadora).' },
  bike_km: { label: 'Kilómetros en bici', short: 'Km en bici', unit: 'km', decimals: 1, icon: '🚴', help: 'Solo cuentan entrenos de bici (calle o fija).' },
  effort: { label: 'Esfuerzo', short: 'Esfuerzo', unit: 'pts', decimals: 0, icon: '💪', help: 'TRIMP: minutos × intensidad según tu ritmo cardíaco, edad y FC en reposo. Justo entre deportes.' },
  active_min: { label: 'Minutos activos', short: 'Minutos', unit: 'min', decimals: 0, icon: '⏱️', help: 'Cuenta cualquier entreno: correr, gym, yoga, natación… Ideal para grupos mixtos.' },
  walk_km: { label: 'Kilómetros caminando', short: 'Km caminando', unit: 'km', decimals: 1, icon: '🚶', help: 'Caminatas y senderismo registrados como entreno.' },
  steps: { label: 'Pasos', short: 'Pasos', unit: 'pasos', decimals: 0, icon: '👟', help: 'Todos los pasos del día que registra tu reloj, entrenes o no.' },
};

export const SPORTS: Record<Sport, { icon: string; label: string }> = {
  run: { icon: '🏃', label: 'Correr' },
  bike: { icon: '🚴', label: 'Bici' },
  walk: { icon: '🚶', label: 'Caminar' },
  hike: { icon: '🥾', label: 'Senderismo' },
  swim: { icon: '🏊', label: 'Natación' },
  strength: { icon: '🏋️', label: 'Fuerza' },
  yoga: { icon: '🧘', label: 'Yoga / Pilates' },
  hiit: { icon: '🔥', label: 'HIIT / Cardio' },
  row: { icon: '🚣', label: 'Remo' },
  elliptical: { icon: '🌀', label: 'Elíptica' },
  other: { icon: '⚡', label: 'Otro' },
};
export const sportIcon = (s: string) => SPORTS[s as Sport]?.icon ?? '⚡';
export const sportLabel = (s: string) => SPORTS[s as Sport]?.label ?? 'Otro';

export const GOALS: Record<GoalMetric, { label: string; unit: string; icon: string; step: number }> = {
  workouts: { label: 'Entrenos', unit: '', icon: '✅', step: 1 },
  active_min: { label: 'Minutos activos', unit: 'min', icon: '⏱️', step: 30 },
  run_km: { label: 'Km corriendo', unit: 'km', icon: '🏃', step: 5 },
  bike_km: { label: 'Km en bici', unit: 'km', icon: '🚴', step: 10 },
  walk_km: { label: 'Km caminando', unit: 'km', icon: '🚶', step: 5 },
  calories: { label: 'Calorías activas', unit: 'kcal', icon: '🔥', step: 500 },
  effort: { label: 'Esfuerzo', unit: 'pts', icon: '💪', step: 50 },
  steps: { label: 'Pasos', unit: 'pasos', icon: '👟', step: 10000 },
};

export function fmtNum(v: number | null | undefined, decimals = 0) {
  if (v === null || v === undefined || Number.isNaN(Number(v))) return '—';
  return Number(v).toLocaleString('es-MX', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
}

export function fmtValue(v: number, metric: Metric) {
  const m = METRICS[metric];
  return v.toLocaleString('es-MX', { minimumFractionDigits: m.decimals, maximumFractionDigits: m.decimals });
}

export function Screen({ children }: { children: React.ReactNode }) {
  return <View style={s.screen}>{children}</View>;
}

export function Header({ title, onBack, right }: { title: string; onBack?: () => void; right?: React.ReactNode }) {
  return (
    <View style={s.header}>
      {onBack ? (
        <Pressable onPress={onBack} hitSlop={12} style={s.back} accessibilityLabel="Regresar">
          <Text style={s.backText}>‹</Text>
        </Pressable>
      ) : null}
      <Text style={[s.h1, { flex: 1 }]} numberOfLines={1}>
        {title}
      </Text>
      {right}
    </View>
  );
}

export function Card({ children, style }: { children: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[s.card, style]}>{children}</View>;
}

export function Button({
  title, onPress, kind = 'primary', loading, disabled, style,
}: {
  title: string; onPress: () => void; kind?: 'primary' | 'ghost' | 'danger';
  loading?: boolean; disabled?: boolean; style?: StyleProp<ViewStyle>;
}) {
  const bg = kind === 'primary' ? C.accent : 'transparent';
  const fg = kind === 'primary' ? C.accentText : kind === 'danger' ? C.danger : C.text;
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || loading}
      style={({ pressed }) => [
        s.btn,
        { backgroundColor: bg, borderColor: kind === 'primary' ? C.accent : kind === 'danger' ? C.danger : C.line },
        (pressed || disabled) && { opacity: 0.6 },
        style,
      ]}
    >
      {loading ? <ActivityIndicator color={fg} /> : <Text style={[s.btnText, { color: fg }]}>{title}</Text>}
    </Pressable>
  );
}

export function Field({ label, hint, onFocus, ...props }: TextInputProps & { label: string; hint?: string }) {
  const box = useRef<React.ComponentRef<typeof View>>(null);
  const scrollToInput = useScrollToInput();
  return (
    // Se mide todo el bloque (etiqueta + campo + ayuda) para que quede completo arriba del teclado
    <View ref={box} style={{ marginBottom: 14 }} collapsable={false}>
      <Text style={s.label}>{label}</Text>
      <TextInput
        placeholderTextColor={C.dim}
        style={s.input}
        {...props}
        onFocus={(e) => {
          scrollToInput(box.current);
          onFocus?.(e);
        }}
      />
      {hint ? <Text style={s.hint}>{hint}</Text> : null}
    </View>
  );
}

export function Chips<T extends string>({
  options, value, onChange,
}: { options: { value: T; label: string }[]; value: T; onChange: (v: T) => void }) {
  return (
    <View style={s.chips}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable
            key={o.value}
            onPress={() => onChange(o.value)}
            style={[s.chip, on && { backgroundColor: C.accent, borderColor: C.accent }]}
          >
            <Text style={[s.chipText, on && { color: C.accentText }]}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function Label({ children }: { children: React.ReactNode }) {
  return <Text style={s.label}>{children}</Text>;
}

export function ErrorText({ children }: { children?: string | null }) {
  if (!children) return null;
  return <Text style={s.error}>{children}</Text>;
}

export function Loading() {
  return (
    <View style={{ padding: 40, alignItems: 'center' }}>
      <ActivityIndicator color={C.accent} size="large" />
    </View>
  );
}

export const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.bg },
  header: {
    flexDirection: 'row', alignItems: 'center', gap: 8,
    paddingHorizontal: 18, paddingTop: Platform.OS === 'web' ? 18 : 48, paddingBottom: 10,
  },
  back: { width: 32, height: 36, justifyContent: 'center' },
  backText: { color: C.text, fontSize: 34, lineHeight: 36, marginTop: -4 },
  h1: { color: C.text, fontSize: 24, fontWeight: '800' },
  h2: { color: C.text, fontSize: 18, fontWeight: '700', marginBottom: 8 },
  body: { color: C.text, fontSize: 15, lineHeight: 21 },
  dim: { color: C.dim, fontSize: 13, lineHeight: 18 },
  card: { backgroundColor: C.card, borderRadius: 16, padding: 16, marginBottom: 12, borderWidth: 1, borderColor: C.line },
  btn: { borderRadius: 12, paddingVertical: 14, paddingHorizontal: 18, alignItems: 'center', borderWidth: 1 },
  btnText: { fontSize: 16, fontWeight: '700' },
  label: { color: C.dim, fontSize: 12, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.6, marginBottom: 6 },
  input: {
    backgroundColor: C.card2, color: C.text, borderRadius: 10, borderWidth: 1, borderColor: C.line,
    paddingHorizontal: 12, paddingVertical: 11, fontSize: 16,
  },
  hint: { color: C.dim, fontSize: 12, marginTop: 5, lineHeight: 16 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 14 },
  chip: { borderWidth: 1, borderColor: C.line, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8, backgroundColor: C.card2 },
  chipText: { color: C.text, fontSize: 14, fontWeight: '600' },
  error: { color: C.danger, fontSize: 14, marginVertical: 8 },
  content: { paddingHorizontal: 18, paddingBottom: 40, width: '100%', maxWidth: 640, alignSelf: 'center' },
});
