import React, { useEffect, useRef } from 'react';
import {
  ActivityIndicator,
  Animated,
  Easing,
  Platform,
  Pressable,
  StyleSheet,
  Text as RNText,
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type TextProps,
  type ViewStyle,
} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Circle, Defs, Stop, LinearGradient as SvgGradient } from 'react-native-svg';
import { tap } from './haptics';
import type { GoalMetric, Metric, Sport } from './api';
import { useScrollToInput } from './KeyboardScroll';

// Tipografía: Outfit (deportiva y redonda). Se usa por peso porque las fuentes propias no cambian con fontWeight.
export const FONT = {
  400: 'Outfit_400Regular',
  500: 'Outfit_500Medium',
  600: 'Outfit_600SemiBold',
  700: 'Outfit_700Bold',
  800: 'Outfit_800ExtraBold',
  900: 'Outfit_900Black',
} as const;

// Text con la fuente de la app por defecto (un fontFamily en style la reemplaza)
export function Text({ style, ...props }: TextProps) {
  return <RNText {...props} style={[{ fontFamily: FONT[400] }, style]} />;
}

const NATIVE_DRIVER = Platform.OS !== 'web';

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
  blue: '#5CC8FF',
  pink: '#FF7AB8',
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
  soccer: { icon: '⚽', label: 'Fútbol' },
  tennis: { icon: '🎾', label: 'Tenis' },
  padel: { icon: '🥎', label: 'Pádel' },
  pickleball: { icon: '🏓', label: 'Pickleball' },
  fronton: { icon: '🧱', label: 'Frontón' },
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
        <Pressable onPress={() => { tap(); onBack(); }} hitSlop={12} style={s.back} accessibilityLabel="Regresar">
          <Ionicons name="chevron-back" size={26} color={C.text} />
        </Pressable>
      ) : null}
      <Text style={[s.h1, { flex: 1 }]} numberOfLines={1}>
        {title}
      </Text>
      {right}
    </View>
  );
}

// Tarjeta que aparece con un leve deslizamiento al montarse
export function Card({ children, style, delay = 0 }: { children: React.ReactNode; style?: StyleProp<ViewStyle>; delay?: number }) {
  const a = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(a, { toValue: 1, duration: 320, delay, easing: Easing.out(Easing.cubic), useNativeDriver: NATIVE_DRIVER }).start();
  }, [a, delay]);
  return (
    <Animated.View
      style={[s.card, style, { opacity: a, transform: [{ translateY: a.interpolate({ inputRange: [0, 1], outputRange: [10, 0] }) }] }]}
    >
      {children}
    </Animated.View>
  );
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
      onPress={() => {
        tap();
        onPress();
      }}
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

// Campo de texto suelto que también se acomoda arriba del teclado
export function KTextInput({ onFocus, ...props }: TextInputProps) {
  const ref = useRef<React.ComponentRef<typeof TextInput>>(null);
  const scrollToInput = useScrollToInput();
  return (
    <TextInput
      ref={ref}
      placeholderTextColor={C.dim}
      {...props}
      onFocus={(e) => { scrollToInput(ref.current as never); onFocus?.(e); }}
    />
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
            onPress={() => {
              tap();
              onChange(o.value);
            }}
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
  h1: { color: C.text, fontSize: 26, fontFamily: FONT[800], letterSpacing: -0.3 },
  h2: { color: C.text, fontSize: 18, fontFamily: FONT[700], marginBottom: 8 },
  body: { color: C.text, fontSize: 15, lineHeight: 21, fontFamily: FONT[400] },
  dim: { color: C.dim, fontSize: 13, lineHeight: 18, fontFamily: FONT[400] },
  // Para texto anidado dentro de un número grande: sin lineHeight (en Android lo aplasta)
  unit: { color: C.dim, fontSize: 13, fontFamily: FONT[500] },
  card: { backgroundColor: C.card, borderRadius: 20, padding: 16, marginBottom: 12, borderWidth: 1, borderColor: C.line },
  btn: { borderRadius: 14, paddingVertical: 14, paddingHorizontal: 18, alignItems: 'center', borderWidth: 1 },
  btnText: { fontSize: 16, fontFamily: FONT[700] },
  label: { color: C.dim, fontSize: 12, fontFamily: FONT[700], textTransform: 'uppercase', letterSpacing: 0.8, marginBottom: 6 },
  input: {
    backgroundColor: C.card2, color: C.text, borderRadius: 10, borderWidth: 1, borderColor: C.line,
    paddingHorizontal: 12, paddingVertical: 11, fontSize: 16, fontFamily: FONT[500],
  },
  hint: { color: C.dim, fontSize: 12, marginTop: 5, lineHeight: 16, fontFamily: FONT[400] },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 14 },
  chip: { borderWidth: 1, borderColor: C.line, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8, backgroundColor: C.card2 },
  chipText: { color: C.text, fontSize: 14, fontFamily: FONT[600] },
  error: { color: C.danger, fontSize: 14, marginVertical: 8, fontFamily: FONT[500] },
  content: { paddingHorizontal: 18, paddingBottom: 40, width: '100%', maxWidth: 640, alignSelf: 'center' },
});

export { Ionicons as Icon };

// Barra de progreso que crece al aparecer
export function ProgressBar({ pct, color = C.accent, height = 8, style }: { pct: number; color?: string; height?: number; style?: StyleProp<ViewStyle> }) {
  const a = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(a, { toValue: Math.max(0, Math.min(100, pct)), duration: 700, easing: Easing.out(Easing.cubic), useNativeDriver: false }).start();
  }, [a, pct]);
  return (
    <View style={[{ height, backgroundColor: C.card2, borderRadius: height / 2, overflow: 'hidden' }, style]}>
      <Animated.View
        style={{ height, borderRadius: height / 2, backgroundColor: color, width: a.interpolate({ inputRange: [0, 100], outputRange: ['0%', '100%'] }) }}
      />
    </View>
  );
}

const AnimatedCircle = Animated.createAnimatedComponent(Circle);

// Anillo de progreso animado (estilo "cerrar anillos")
export function Ring({
  pct, size = 84, stroke = 10, color = C.accent, track = C.card2, children,
}: { pct: number; size?: number; stroke?: number; color?: string; track?: string; children?: React.ReactNode }) {
  const r = (size - stroke) / 2;
  const circ = 2 * Math.PI * r;
  const a = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(a, { toValue: Math.max(0, Math.min(100, pct)), duration: 900, easing: Easing.out(Easing.cubic), useNativeDriver: false }).start();
  }, [a, pct]);
  const id = useRef(`g${Math.random().toString(36).slice(2, 8)}`).current;
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Svg width={size} height={size} style={{ position: 'absolute', transform: [{ rotate: '-90deg' }] }}>
        <Defs>
          <SvgGradient id={id} x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor={color} />
            <Stop offset="1" stopColor={color} stopOpacity={0.65} />
          </SvgGradient>
        </Defs>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={track} strokeWidth={stroke} fill="none" />
        <AnimatedCircle
          cx={size / 2}
          cy={size / 2}
          r={r}
          stroke={`url(#${id})`}
          strokeWidth={stroke}
          strokeLinecap="round"
          fill="none"
          strokeDasharray={`${circ} ${circ}`}
          strokeDashoffset={a.interpolate({ inputRange: [0, 100], outputRange: [circ, 0] })}
        />
      </Svg>
      {children}
    </View>
  );
}

// Tarjeta con degradado (para lo más importante de cada pantalla)
export function GradientCard({
  children, colors = ['#D9FF4D', '#7BE495'], style,
}: { children: React.ReactNode; colors?: [string, string, ...string[]]; style?: StyleProp<ViewStyle> }) {
  return (
    <Card style={[{ padding: 0, borderWidth: 0, overflow: 'hidden' }, style]}>
      <LinearGradient colors={colors} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ padding: 18 }}>
        {children}
      </LinearGradient>
    </Card>
  );
}
