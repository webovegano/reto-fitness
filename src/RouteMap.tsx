import React, { useMemo, useRef, useState } from 'react';
import { Image, Linking, Modal, PanResponder, Pressable, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Line, Polyline } from 'react-native-svg';
import { tap } from './haptics';
import { C, FONT, s, Text } from './ui';

// [lat, lng, pulso|null, velocidad m/s|null]
export type RoutePt = [number, number, number | null, number | null];

// Mapa base gris oscuro de Esri (datos de OpenStreetMap y otros): sin llave ni cuenta.
// Llega hasta el zoom 16; más cerca se amplían esos mismos mosaicos.
const TILE = (z: number, x: number, y: number) =>
  `https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/${z}/${y}/${x}`;
const T = 256;
const TILE_MAX_Z = 16;

// Web Mercator: grados → píxeles del mundo en el zoom z
const px = (lat: number, lng: number, z: number) => {
  const n = T * 2 ** z;
  const sin = Math.sin((lat * Math.PI) / 180);
  return [((lng + 180) / 360) * n, (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * n];
};

// Verde (rápido / pulso bajo) → amarillo → rojo (lento / pulso alto)
function ramp(t: number) {
  const c = Math.max(0, Math.min(1, t));
  const stops = [[74, 222, 128], [250, 204, 21], [248, 113, 113]];
  const seg = c < 0.5 ? 0 : 1, f = c < 0.5 ? c * 2 : (c - 0.5) * 2;
  const a = stops[seg], b = stops[seg + 1];
  return `rgb(${Math.round(a[0] + (b[0] - a[0]) * f)},${Math.round(a[1] + (b[1] - a[1]) * f)},${Math.round(a[2] + (b[2] - a[2]) * f)})`;
}

function quantiles(v: number[]) {
  const a = [...v].sort((x, y) => x - y);
  return [a[Math.floor(a.length * 0.1)] ?? 0, a[Math.floor(a.length * 0.9)] ?? 1];
}

const paceTxt = (mps: number) => {
  if (!mps || mps < 0.3) return '—';
  const m = 1000 / mps / 60;
  return `${Math.floor(m)}:${String(Math.round((m % 1) * 60)).padStart(2, '0')}`;
};

type Mode = 'pace' | 'hr' | 'plain';
type Colors = { lo: number; hi: number; at: (v: number | null) => string } | null;

function useColors(points: RoutePt[], mode: Mode): Colors {
  return useMemo(() => {
    if (mode === 'plain') return null;
    const idx = mode === 'pace' ? 3 : 2;
    const vals = points.map((p) => p[idx]).filter((v): v is number => v != null && v > 0);
    if (vals.length < 2) return null;
    const [lo, hi] = quantiles(vals);
    const span = hi - lo || 1;
    // Ritmo: más rápido = verde (por eso se invierte); pulso: más alto = rojo
    return { lo, hi, at: (v: number | null) => (v == null || v <= 0 ? '#8A93A6' : ramp(mode === 'pace' ? 1 - (v - lo) / span : (v - lo) / span)) };
  }, [points, mode]);
}

// Dibuja el mapa: zoom que encuadra la ruta + zoom extra (dz) y desplazamiento (pan) opcionales
function MapCanvas({ points, width, height, mode, colors, dz = 0, pan = [0, 0], radius = 14 }: {
  points: RoutePt[]; width: number; height: number; mode: Mode; colors: Colors; dz?: number; pan?: [number, number]; radius?: number;
}) {
  const geo = useMemo(() => {
    if (width <= 0 || points.length < 2) return null;
    const lats = points.map((p) => p[0]), lngs = points.map((p) => p[1]);
    const box = [Math.min(...lats), Math.max(...lats), Math.min(...lngs), Math.max(...lngs)];
    const pad = 28;
    let fit = 18;
    for (; fit > 2; fit--) {
      const [x1, y1] = px(box[1], box[2], fit), [x2, y2] = px(box[0], box[3], fit);
      if (x2 - x1 <= width - pad * 2 && y2 - y1 <= height - pad * 2) break;
    }
    const z = Math.max(3, Math.min(19, fit + dz));
    const [ax, ay] = px(box[1], box[2], z), [bx, by] = px(box[0], box[3], z);
    const ox = (ax + bx) / 2 - width / 2 - pan[0], oy = (ay + by) / 2 - height / 2 - pan[1];
    const xy = points.map((p) => { const [x, y] = px(p[0], p[1], z); return [x - ox, y - oy]; });
    const tiles: { k: string; uri: string; left: number; top: number; size: number }[] = [];
    const tz = Math.min(z, TILE_MAX_Z), size = T * 2 ** (z - tz), max = 2 ** tz;
    for (let tx = Math.floor(ox / size); tx <= Math.floor((ox + width) / size); tx++)
      for (let ty = Math.floor(oy / size); ty <= Math.floor((oy + height) / size); ty++)
        if (ty >= 0 && ty < max) tiles.push({ k: `${tz}-${tx}-${ty}`, uri: TILE(tz, ((tx % max) + max) % max, ty), left: tx * size - ox, top: ty * size - oy, size });
    return { xy, tiles };
  }, [points, width, height, dz, pan]);

  if (!geo) return <View style={{ width, height }} />;
  const { xy, tiles } = geo;
  const idx = mode === 'pace' ? 3 : 2;
  const start = xy[0], end = xy[xy.length - 1];
  const line = xy.map((p) => `${p[0]},${p[1]}`).join(' ');
  return (
    <View style={{ width, height, borderRadius: radius, overflow: 'hidden', backgroundColor: '#0B0D12' }}>
      {tiles.map((t) => (
        <Image key={t.k} source={{ uri: t.uri }} style={{ position: 'absolute', left: t.left, top: t.top, width: t.size, height: t.size }} />
      ))}
      <Svg width={width} height={height} style={{ position: 'absolute', left: 0, top: 0 }} pointerEvents="none">
        <Polyline points={line} fill="none" stroke="rgba(0,0,0,0.55)" strokeWidth={7} strokeLinejoin="round" strokeLinecap="round" />
        {colors
          ? xy.slice(1).map((p, i) => (
              <Line key={i} x1={xy[i][0]} y1={xy[i][1]} x2={p[0]} y2={p[1]} stroke={colors.at(points[i + 1][idx])} strokeWidth={4} strokeLinecap="round" />
            ))
          : <Polyline points={line} fill="none" stroke={C.accent} strokeWidth={4} strokeLinejoin="round" strokeLinecap="round" />}
        <Circle cx={start[0]} cy={start[1]} r={6} fill="#4ADE80" stroke="#0E1116" strokeWidth={2} />
        <Circle cx={end[0]} cy={end[1]} r={6} fill="#F87171" stroke="#0E1116" strokeWidth={2} />
      </Svg>
      <Text style={{ position: 'absolute', right: 6, bottom: 4, fontSize: 9, color: 'rgba(255,255,255,0.55)' }} pointerEvents="none">© Esri · © OpenStreetMap</Text>
    </View>
  );
}

function ModeChips({ mode, setMode, hasHr, hasSp }: { mode: Mode; setMode: (m: Mode) => void; hasHr: boolean; hasSp: boolean }) {
  if (!hasSp && !hasHr) return null;
  return (
    <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
      {([['pace', 'Ritmo', hasSp], ['hr', 'Pulso', hasHr], ['plain', 'Sin color', true]] as const)
        .filter((o) => o[2])
        .map(([k, label]) => (
          <Pressable key={k} onPress={() => { tap(); setMode(k); }}>
            <View style={{ paddingVertical: 6, paddingHorizontal: 12, borderRadius: 999, borderWidth: 1.5, borderColor: mode === k ? C.accent : C.line, backgroundColor: 'rgba(14,17,22,0.85)' }}>
              <Text style={{ color: mode === k ? C.accent : C.text, fontFamily: FONT[700], fontSize: 13 }}>{label}</Text>
            </View>
          </Pressable>
        ))}
    </View>
  );
}

function Legend({ mode, colors }: { mode: Mode; colors: Colors }) {
  if (!colors) return null;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
      <Text style={s.hint}>{mode === 'pace' ? `${paceTxt(colors.lo)} /km` : `${Math.round(colors.lo)} lpm`}</Text>
      <View style={{ flex: 1, height: 6, borderRadius: 3, flexDirection: 'row', overflow: 'hidden' }}>
        {Array.from({ length: 12 }, (_, i) => (
          <View key={i} style={{ flex: 1, backgroundColor: ramp(mode === 'pace' ? 1 - i / 11 : i / 11) }} />
        ))}
      </View>
      <Text style={s.hint}>{mode === 'pace' ? `${paceTxt(colors.hi)} /km` : `${Math.round(colors.hi)} lpm`}</Text>
    </View>
  );
}

// Centro de la ruta (no el inicio, para no señalar la casa de nadie)
function center(points: RoutePt[]) {
  const lats = points.map((p) => p[0]), lngs = points.map((p) => p[1]);
  return [(Math.min(...lats) + Math.max(...lats)) / 2, (Math.min(...lngs) + Math.max(...lngs)) / 2];
}

function RouteFullscreen({ points, mode, setMode, hasHr, hasSp, onClose }: {
  points: RoutePt[]; mode: Mode; setMode: (m: Mode) => void; hasHr: boolean; hasSp: boolean; onClose: () => void;
}) {
  const { width, height } = useWindowDimensions();
  const ins = useSafeAreaInsets();
  const colors = useColors(points, mode);
  const [dz, setDz] = useState(0);
  const [pan, setPan] = useState<[number, number]>([0, 0]);
  const panRef = useRef(pan); panRef.current = pan;
  const startRef = useRef<[number, number]>([0, 0]);
  const responder = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) + Math.abs(g.dy) > 3,
    onPanResponderGrant: () => { startRef.current = panRef.current; },
    onPanResponderMove: (_, g) => setPan([startRef.current[0] + g.dx, startRef.current[1] + g.dy]),
  }), []);
  const zoom = (d: number) => {
    tap();
    const nz = Math.max(-6, Math.min(6, dz + d));
    const f = 2 ** (nz - dz);
    setPan([pan[0] * f, pan[1] * f]); // mantiene el mismo punto al centro
    setDz(nz);
  };
  const [lat, lng] = center(points);
  const btn = (label: string, onPress: () => void) => (
    <Pressable onPress={onPress} hitSlop={6}>
      <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: 'rgba(14,17,22,0.9)', borderWidth: 1, borderColor: C.line, alignItems: 'center', justifyContent: 'center' }}>
        <Text style={{ color: C.text, fontSize: 22, fontFamily: FONT[800] }}>{label}</Text>
      </View>
    </Pressable>
  );
  return (
    <Modal visible animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <View style={{ flex: 1, backgroundColor: C.bg }}>
        <View {...responder.panHandlers}>
          <MapCanvas points={points} width={width} height={height} mode={mode} colors={colors} dz={dz} pan={pan} radius={0} />
        </View>
        <View style={{ position: 'absolute', top: ins.top + 10, left: 14, right: 14, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          {btn('✕', () => { tap(); onClose(); })}
          <ModeChips mode={mode} setMode={setMode} hasHr={hasHr} hasSp={hasSp} />
        </View>
        <View style={{ position: 'absolute', right: 14, top: height / 2 - 70, gap: 10 }}>
          {btn('+', () => zoom(1))}
          {btn('−', () => zoom(-1))}
          {btn('◎', () => { tap(); setDz(0); setPan([0, 0]); })}
        </View>
        <View style={{ position: 'absolute', left: 14, right: 14, bottom: ins.bottom + 14, gap: 10 }}>
          {colors ? <View style={{ backgroundColor: 'rgba(14,17,22,0.85)', borderRadius: 12, padding: 10 }}><Legend mode={mode} colors={colors} /></View> : null}
          <Pressable onPress={() => { tap(); Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${lat.toFixed(5)},${lng.toFixed(5)}`); }}>
            <View style={{ backgroundColor: C.accent, borderRadius: 14, paddingVertical: 14, alignItems: 'center' }}>
              <Text style={{ color: C.accentText, fontFamily: FONT[800], fontSize: 16 }}>📍 Abrir en Google Maps</Text>
            </View>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

export function RouteMap({ points, width, height = 240, mine }: { points: RoutePt[]; width: number; height?: number; mine: boolean }) {
  const hasHr = points.some((p) => p[2] != null);
  const hasSp = points.some((p) => p[3] != null);
  const [mode, setMode] = useState<Mode>(hasSp ? 'pace' : hasHr ? 'hr' : 'plain');
  const [open, setOpen] = useState(false);
  const colors = useColors(points, mode);
  if (width <= 0 || points.length < 2) return <View style={{ height }} />;
  return (
    <View>
      <Pressable onPress={() => { tap(); setOpen(true); }}>
        <MapCanvas points={points} width={width} height={height} mode={mode} colors={colors} />
        <View style={{ position: 'absolute', left: 8, top: 8, backgroundColor: 'rgba(14,17,22,0.85)', borderRadius: 999, paddingVertical: 5, paddingHorizontal: 10 }}>
          <Text style={{ color: C.text, fontSize: 12, fontFamily: FONT[700] }}>⤢ Toca para abrir</Text>
        </View>
      </Pressable>
      <View style={{ marginTop: 10, gap: 8 }}>
        <ModeChips mode={mode} setMode={setMode} hasHr={hasHr} hasSp={hasSp} />
        <Legend mode={mode} colors={colors} />
      </View>
      <Text style={[s.hint, { marginTop: 6 }]}>
        🟢 inicio · 🔴 final{mine ? ' · Tus amigos ven la ruta sin los primeros y últimos 200 m.' : ''}
      </Text>
      {open ? <RouteFullscreen points={points} mode={mode} setMode={setMode} hasHr={hasHr} hasSp={hasSp} onClose={() => setOpen(false)} /> : null}
    </View>
  );
}

// Miniatura para listas: solo la forma de la ruta, sin mapa
export function RouteThumb({ points, size = 46 }: { points: number[][] | null | undefined; size?: number }) {
  if (!points || points.length < 2) return null;
  const k = Math.cos((points[0][0] * Math.PI) / 180);
  const xs = points.map((p) => p[1] * k), ys = points.map((p) => -p[0]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const sc = (size - 8) / Math.max(x1 - x0, y1 - y0, 1e-9);
  const dx = (size - (x1 - x0) * sc) / 2, dy = (size - (y1 - y0) * sc) / 2;
  const pts = points.map((_, i) => `${(xs[i] - x0) * sc + dx},${(ys[i] - y0) * sc + dy}`).join(' ');
  return (
    <View style={{ width: size, height: size, borderRadius: 10, backgroundColor: C.card2, borderWidth: 1, borderColor: C.line }}>
      <Svg width={size} height={size}>
        <Polyline points={pts} fill="none" stroke={C.accent} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
      </Svg>
    </View>
  );
}
