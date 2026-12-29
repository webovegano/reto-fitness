// ScrollView que no deja que el teclado tape el campo que estás escribiendo.
// Android (edge-to-edge) ya no encoge la ventana al abrir el teclado, así que:
//  1) KeyboardAvoidingView le quita al ScrollView la altura del teclado
//  2) al enfocar un campo, se recorre lo necesario para dejarlo visible arriba del teclado
import React, { createContext, useCallback, useContext, useEffect, useRef } from 'react';
import { Keyboard, KeyboardAvoidingView, Platform, ScrollView, type ScrollViewProps } from 'react-native';

type Measurable = { measureInWindow: (cb: (x: number, y: number, w: number, h: number) => void) => void };

const KbCtx = createContext<(node: Measurable | null) => void>(() => {});

export function useScrollToInput() {
  return useContext(KbCtx);
}

const MARGIN = 28; // espacio libre entre el campo y el teclado

export function KeyboardScroll({ children, onScroll, ...props }: ScrollViewProps & { children: React.ReactNode }) {
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const offset = useRef(0);
  const focused = useRef<Measurable | null>(null);

  const ensureVisible = useCallback(() => {
    if (Platform.OS === 'web') return; // el navegador ya recorre solo al campo enfocado
    const node = focused.current;
    const kb = Keyboard.metrics?.();
    if (!node || !kb) return;
    node.measureInWindow((_x, y, _w, h) => {
      const overlap = y + h + MARGIN - kb.screenY;
      if (overlap > 0) scrollRef.current?.scrollTo({ y: offset.current + overlap, animated: true });
    });
  }, []);

  useEffect(() => {
    if (Platform.OS === 'web') return;
    const show = Keyboard.addListener('keyboardDidShow', () => setTimeout(ensureVisible, 60));
    const hide = Keyboard.addListener('keyboardDidHide', () => {
      focused.current = null;
    });
    return () => {
      show.remove();
      hide.remove();
    };
  }, [ensureVisible]);

  const scrollToInput = useCallback(
    (node: Measurable | null) => {
      focused.current = node;
      // Si el teclado ya estaba abierto (cambiaste de campo), recorre en cuanto se pinta
      setTimeout(ensureVisible, 120);
    },
    [ensureVisible],
  );

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding" enabled={Platform.OS !== 'web'}>
      <KbCtx.Provider value={scrollToInput}>
        <ScrollView
          ref={scrollRef}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          scrollEventThrottle={16}
          {...props}
          onScroll={(e) => {
            offset.current = e.nativeEvent.contentOffset.y;
            onScroll?.(e);
          }}
        >
          {children}
        </ScrollView>
      </KbCtx.Provider>
    </KeyboardAvoidingView>
  );
}
