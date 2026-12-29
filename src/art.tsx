// Ilustraciones vectoriales propias (nítidas en cualquier pantalla y sin descargar imágenes)
import React, { useEffect, useRef } from 'react';
import { Animated, Dimensions, Easing, Platform, View } from 'react-native';
import Svg, { Circle, Defs, G, LinearGradient, Path, Polygon, Rect, Stop } from 'react-native-svg';
import { Button, C, FONT, Text, s } from './ui';

// Emblema de la app: anillos de progreso + rayo
export function Emblem({ size = 140 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 200 200">
      <Defs>
        <LinearGradient id="em1" x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor="#E4FF6A" />
          <Stop offset="1" stopColor="#7BE495" />
        </LinearGradient>
        <LinearGradient id="em2" x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor="#7FD8FF" />
          <Stop offset="1" stopColor="#5C8CFF" />
        </LinearGradient>
      </Defs>
      <Circle cx={100} cy={100} r={84} stroke="#1F2530" strokeWidth={16} fill="none" />
      <Path d="M100 16 A84 84 0 1 1 16 100" stroke="url(#em1)" strokeWidth={16} strokeLinecap="round" fill="none" />
      <Circle cx={100} cy={100} r={60} stroke="#1F2530" strokeWidth={11} fill="none" />
      <Path d="M100 40 A60 60 0 0 1 148 136" stroke="url(#em2)" strokeWidth={11} strokeLinecap="round" fill="none" />
      <Polygon points="108,62 76,106 98,106 90,140 124,92 102,92 112,62" fill="url(#em1)" />
    </Svg>
  );
}

const EMPTY_ART = {
  trophy: (
    <Svg width={120} height={110} viewBox="0 0 120 110">
      <Defs>
        <LinearGradient id="tr" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor="#FFE38A" />
          <Stop offset="1" stopColor="#F2B33D" />
        </LinearGradient>
      </Defs>
      <Circle cx={60} cy={56} r={50} fill="#1A2029" />
      <Path d="M38 26h44v14c0 14-10 24-22 24S38 54 38 40z" fill="url(#tr)" />
      <Path d="M38 32H28c0 12 6 18 14 18M82 32h10c0 12-6 18-14 18" stroke="#F2B33D" strokeWidth={5} fill="none" strokeLinecap="round" />
      <Rect x={55} y={62} width={10} height={14} fill="#F2B33D" />
      <Rect x={44} y={76} width={32} height={9} rx={3} fill="#C88A1E" />
      <Circle cx={92} cy={20} r={3} fill={C.accent} />
      <Circle cx={22} cy={70} r={2.5} fill={C.blue} />
      <Circle cx={100} cy={78} r={2} fill={C.pink} />
    </Svg>
  ),
  runner: (
    <Svg width={120} height={110} viewBox="0 0 120 110">
      <Circle cx={60} cy={56} r={50} fill="#1A2029" />
      <Circle cx={70} cy={26} r={8} fill={C.accent} />
      <Path d="M66 36 L54 58 L68 66 L60 88 M54 58 L40 52 M62 44 L80 54 M68 66 L84 76" stroke={C.accent} strokeWidth={7}
        strokeLinecap="round" strokeLinejoin="round" fill="none" />
      <Path d="M20 92 H100" stroke="#2A313D" strokeWidth={4} strokeLinecap="round" />
      <Path d="M24 40 H38 M18 50 H32 M26 60 H36" stroke={C.blue} strokeWidth={3} strokeLinecap="round" />
    </Svg>
  ),
  chart: (
    <Svg width={120} height={110} viewBox="0 0 120 110">
      <Circle cx={60} cy={56} r={50} fill="#1A2029" />
      <Rect x={30} y={60} width={12} height={24} rx={3} fill="#3A4352" />
      <Rect x={48} y={46} width={12} height={38} rx={3} fill={C.blue} />
      <Rect x={66} y={34} width={12} height={50} rx={3} fill={C.accent} />
      <Rect x={84} y={52} width={12} height={32} rx={3} fill="#3A4352" />
      <Path d="M30 44 L52 34 L70 22 L92 30" stroke={C.gold} strokeWidth={3} fill="none" strokeLinecap="round" />
    </Svg>
  ),
};

export function EmptyState({
  art, title, text, action, onAction,
}: { art: keyof typeof EMPTY_ART; title: string; text: string; action?: string; onAction?: () => void }) {
  return (
    <View style={{ alignItems: 'center', paddingVertical: 18, paddingHorizontal: 8 }}>
      {EMPTY_ART[art]}
      <Text style={[s.h2, { marginTop: 10, textAlign: 'center' }]}>{title}</Text>
      <Text style={[s.dim, { textAlign: 'center', marginBottom: action ? 14 : 0 }]}>{text}</Text>
      {action && onAction ? <Button title={action} onPress={onAction} style={{ alignSelf: 'stretch' }} /> : null}
    </View>
  );
}

// Insignia de logro: hexágono con degradado (bloqueada = gris con avance)
export const TIER_COLORS: Record<'bronze' | 'silver' | 'gold' | 'neon', [string, string]> = {
  bronze: ['#F3B884', '#B86B35'],
  silver: ['#EEF2F7', '#9AA6B6'],
  gold: ['#FFE38A', '#E39B1F'],
  neon: ['#E4FF6A', '#5FD38D'],
};

export function Badge({
  emoji, tier, unlocked, size = 64,
}: { emoji: string; tier: keyof typeof TIER_COLORS; unlocked: boolean; size?: number }) {
  const [a, b] = unlocked ? TIER_COLORS[tier] : ['#2A313D', '#1F2530'];
  const id = `b${tier}${unlocked ? 1 : 0}`;
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Svg width={size} height={size} viewBox="0 0 100 100" style={{ position: 'absolute' }}>
        <Defs>
          <LinearGradient id={id} x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor={a} />
            <Stop offset="1" stopColor={b} />
          </LinearGradient>
        </Defs>
        <Polygon points="50,4 90,27 90,73 50,96 10,73 10,27" fill={`url(#${id})`} />
        <Polygon points="50,14 81,32 81,68 50,86 19,68 19,32" fill={unlocked ? 'rgba(14,17,22,0.35)' : '#171B22'} />
      </Svg>
      <Text style={{ fontSize: size * 0.36, opacity: unlocked ? 1 : 0.3 }}>{emoji}</Text>
    </View>
  );
}

// Confeti para celebrar una meta cumplida
const CONFETTI_COLORS = [C.accent, C.blue, C.pink, C.gold, '#A78BFA', '#4ADE80'];
export function Confetti({ onDone }: { onDone?: () => void }) {
  const { width, height } = Dimensions.get('window');
  const pieces = useRef(
    Array.from({ length: 36 }, (_, i) => ({
      x: Math.random() * width,
      drift: (Math.random() - 0.5) * 120,
      delay: Math.random() * 300,
      rot: Math.random() * 360,
      color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
      w: 6 + Math.random() * 6,
      a: new Animated.Value(0),
    })),
  ).current;
  useEffect(() => {
    Animated.parallel(
      pieces.map((p) =>
        Animated.timing(p.a, { toValue: 1, duration: 1800, delay: p.delay, easing: Easing.in(Easing.quad), useNativeDriver: Platform.OS !== 'web' }),
      ),
    ).start(() => onDone?.());
  }, [pieces, onDone]);
  return (
    <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }}>
      {pieces.map((p, i) => (
        <Animated.View
          key={i}
          style={{
            position: 'absolute', left: p.x, top: -20, width: p.w, height: p.w * 1.6, borderRadius: 2, backgroundColor: p.color,
            opacity: p.a.interpolate({ inputRange: [0, 0.85, 1], outputRange: [1, 1, 0] }),
            transform: [
              { translateY: p.a.interpolate({ inputRange: [0, 1], outputRange: [0, height * 0.8] }) },
              { translateX: p.a.interpolate({ inputRange: [0, 1], outputRange: [0, p.drift] }) },
              { rotate: p.a.interpolate({ inputRange: [0, 1], outputRange: [`${p.rot}deg`, `${p.rot + 540}deg`] }) },
            ],
          }}
        />
      ))}
    </View>
  );
}

// Avatar con inicial y color por persona
export function Avatar({ name, color, size = 34 }: { name: string; color: string; size?: number }) {
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: color, alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ color: '#11140A', fontFamily: FONT[800], fontSize: size * 0.42 }}>{name.slice(0, 1).toUpperCase()}</Text>
    </View>
  );
}

export { G };
