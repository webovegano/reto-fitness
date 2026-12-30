import React, { useEffect, useRef } from 'react';
import { Animated, Easing, Platform, StyleSheet } from 'react-native';
import { Emblem } from './art';
import { C, FONT } from './ui';

const native = Platform.OS !== 'web';

// Pantalla del logo al abrir: sigue a la de Android (mismo fondo y logo) y se desvanece al terminar
export function Intro({ ready, onDone }: { ready: boolean; onDone: () => void }) {
  const scale = useRef(new Animated.Value(0.82)).current;
  const spin = useRef(new Animated.Value(0)).current;
  const title = useRef(new Animated.Value(0)).current;
  const fade = useRef(new Animated.Value(1)).current;
  const shown = useRef(false);

  useEffect(() => {
    Animated.parallel([
      Animated.spring(scale, { toValue: 1, friction: 5, tension: 60, useNativeDriver: native }),
      Animated.timing(spin, { toValue: 1, duration: 900, easing: Easing.out(Easing.cubic), useNativeDriver: native }),
      Animated.timing(title, { toValue: 1, duration: 500, delay: 350, useNativeDriver: native }),
    ]).start(() => {
      shown.current = true;
    });
  }, [scale, spin, title]);

  useEffect(() => {
    if (!ready) return;
    // deja ver el logo al menos ~1.1 s
    const t = setTimeout(() => {
      Animated.timing(fade, { toValue: 0, duration: 320, useNativeDriver: native }).start(() => onDone());
    }, shown.current ? 150 : 1100);
    return () => clearTimeout(t);
  }, [ready, fade, onDone]);

  return (
    <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: C.bg, alignItems: 'center', justifyContent: 'center', opacity: fade }]}>
      <Animated.View
        style={{
          transform: [{ scale }, { rotate: spin.interpolate({ inputRange: [0, 1], outputRange: ['-90deg', '0deg'] }) }],
        }}
      >
        <Emblem size={150} />
      </Animated.View>
      <Animated.Text
        style={{
          marginTop: 22, color: C.text, fontSize: 34, lineHeight: 44, fontFamily: FONT[900],
          opacity: title, transform: [{ translateY: title.interpolate({ inputRange: [0, 1], outputRange: [12, 0] }) }],
        }}
      >
        Reto Fitness
      </Animated.Text>
    </Animated.View>
  );
}
