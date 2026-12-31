import React, { useEffect, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import Svg, { Line, Polyline, Rect, Text as SvgText } from 'react-native-svg';
import { api, type ActivityDetail, type Profile, type Sport } from '../api';
import { success, tap } from '../haptics';
import { dateTime } from '../dates';
import { C, Card, ErrorText, Header, Loading, Screen, fmtNum, s, sportIcon, sportLabel, Text, FONT, SPORTS } from '../ui';
import type { Nav } from '../nav';
import { RouteMap } from '../RouteMap';

// Zonas por % de tu FC máxima
const ZONES = [
  { name: 'Z1 Muy suave', from: 0.5, color: '#5CC8FF' },
  { name: 'Z2 Suave', from: 0.6, color: '#4ADE80' },
  { name: 'Z3 Moderada', from: 0.7, color: '#C6F432' },
  { name: 'Z4 Fuerte', from: 0.8, color: '#FFB547' },
  { name: 'Z5 Máxima', from: 0.9, color: '#F87171' },
];

function zoneOf(hr: number, max: number) {
  const f = hr / max;
  let z = -1;
  ZONES.forEach((zone, i) => {
    if (f >= zone.from) z = i;
  });
  return z;
}

function HrChart({ hr, max, w }: { hr: number[]; max: number; w: number }) {
  const H = 150;
  const lo = Math.min(...hr) - 5;
  const hi = Math.max(...hr) + 5;
  const x = (i: number) => (i / Math.max(1, hr.length - 1)) * (w - 30) + 28;
  const y = (v: number) => H - 18 - ((v - lo) / (hi - lo || 1)) * (H - 28);
  return (
    <Svg width={w} height={H}>
      {ZONES.map((z, i) => {
        const top = i === ZONES.length - 1 ? hi : Math.min(hi, ZONES[i + 1].from * max);
        const bot = Math.max(lo, z.from * max);
        if (top <= lo || bot >= hi || top <= bot) return null;
        return <Rect key={z.name} x={28} y={y(top)} width={w - 30} height={y(bot) - y(top)} fill={z.color} opacity={0.12} />;
      })}
      <Line x1={28} x2={w - 2} y1={y(lo + 5)} y2={y(lo + 5)} stroke={C.line} />
      <Polyline points={hr.map((v, i) => `${x(i)},${y(v)}`).join(' ')} fill="none" stroke="#FF7AB8" strokeWidth={2} strokeLinejoin="round" />
      <SvgText x={0} y={y(hi - 5) + 4} fill={C.dim} fontSize={10}>{Math.round(hi - 5)}</SvgText>
      <SvgText x={0} y={y(lo + 5) + 4} fill={C.dim} fontSize={10}>{Math.round(lo + 5)}</SvgText>
    </Svg>
  );
}

export function ActivityDetailScreen({ id, profile, nav }: { id: number; profile: Profile; nav: Nav }) {
  const [a, setA] = useState<ActivityDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [w, setW] = useState(0);
  const [mapW, setMapW] = useState(0);
  const [picking, setPicking] = useState(false);
  const [saving, setSaving] = useState(false);

  const changeSport = async (sp: Sport) => {
    if (!a || sp === a.sport) return setPicking(false);
    tap();
    setSaving(true);
    try {
      await api.setActivitySport(profile.token, a.id, sp);
      setA({ ...a, sport: sp });
      setPicking(false);
      success();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  useEffect(() => {
    api.activityDetail(profile.token, id).then(setA).catch((e) => setError((e as Error).message));
  }, [id, profile.token]);

  if (!a) {
    return (
      <Screen>
        <Header title="Entreno" onBack={nav.back} />
        <View style={s.content}>
          <ErrorText>{error}</ErrorText>
          {!error ? <Loading /> : null}
        </View>
      </Screen>
    );
  }

  const hr = (a.hr ?? []).map(Number).filter((v) => v > 30);
  const dist = Number(a.distance_km);
  const dur = Number(a.duration_min);
  const showPace = dist > 0.3 && ['run', 'walk', 'hike'].includes(a.sport);
  const pace = showPace ? dur / dist : 0;
  const speed = dist > 0 && !showPace ? dist / (dur / 60) : 0;
  const minPerSample = hr.length ? dur / hr.length : 0;
  const zoneMin = ZONES.map(() => 0);
  hr.forEach((v) => {
    const z = zoneOf(v, a.max_hr_used);
    if (z >= 0) zoneMin[z] += minPerSample;
  });
  const zoneTotal = Math.max(1, zoneMin.reduce((x, y) => x + y, 0));
  const reacts = Object.entries(a.reactions ?? {}).filter(([, n]) => Number(n) > 0);

  const stat = (label: string, value: string, unit?: string) => (
    <View style={{ width: '33%', paddingVertical: 8 }}>
      <Text style={s.dim}>{label}</Text>
      <Text style={{ color: C.text, fontSize: 20, lineHeight: 28, fontFamily: FONT[800] }}>
        {value}{unit ? <Text style={[s.unit, { fontSize: 12 }]}> {unit}</Text> : null}
      </Text>
    </View>
  );

  return (
    <Screen>
      <Header title={`${sportIcon(a.sport)} ${sportLabel(a.sport)}`} onBack={nav.back} />
      <ScrollView contentContainerStyle={s.content}>
        <Text style={[s.dim, { marginBottom: 12 }]}>
          {a.is_me ? '' : `${a.name} · `}{dateTime(a.started_at)}{a.sport_raw ? ` · «${a.sport_raw}»` : ''}
        </Text>

        {a.is_me ? (
          <Card style={a.sport === 'other' && !picking ? { borderColor: C.accent } : undefined}>
            <Pressable onPress={() => { tap(); setPicking(!picking); }} style={{ flexDirection: 'row', alignItems: 'center' }}>
              <Text style={[s.body, { flex: 1, fontFamily: FONT[600] }]}>
                {a.sport === 'other' ? '¿Qué entreno fue? Elige el tipo' : `Tipo: ${sportIcon(a.sport)} ${sportLabel(a.sport)}`}
              </Text>
              <Text style={{ color: C.accent, fontFamily: FONT[700] }}>{picking ? 'Cerrar' : 'Cambiar'}</Text>
            </Pressable>
            {picking ? (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12, opacity: saving ? 0.5 : 1 }}>
                {(Object.keys(SPORTS) as Sport[]).map((sp) => {
                  const on = sp === a.sport;
                  return (
                    <Pressable
                      key={sp}
                      disabled={saving}
                      onPress={() => changeSport(sp)}
                      style={{
                        paddingVertical: 8, paddingHorizontal: 12, borderRadius: 20,
                        backgroundColor: on ? C.accent : C.card2, borderWidth: 1, borderColor: on ? C.accent : C.line,
                      }}
                    >
                      <Text style={{ color: on ? C.accentText : C.text, fontFamily: FONT[600], fontSize: 14 }}>
                        {SPORTS[sp].icon} {SPORTS[sp].label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            ) : null}
            {picking ? <Text style={[s.hint, { marginTop: 10 }]}>Se queda así aunque se vuelva a sincronizar. Los retos se recalculan solos.</Text> : null}
            <ErrorText>{error}</ErrorText>
          </Card>
        ) : null}
        <Card>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
            {stat('Duración', fmtNum(Math.round(dur)), 'min')}
            {dist > 0 ? stat('Distancia', fmtNum(dist, 2), 'km') : null}
            {showPace ? stat('Ritmo', `${Math.floor(pace)}:${String(Math.round((pace % 1) * 60)).padStart(2, '0')}`, '/km') : null}
            {speed ? stat('Velocidad', fmtNum(speed, 1), 'km/h') : null}
            {stat('Calorías', fmtNum(a.calories), 'kcal')}
            {stat('Esfuerzo', `${a.trimp_estimated ? '≈' : ''}${fmtNum(a.trimp)}`, 'pts')}
            {a.hr_avg ? stat('FC prom.', fmtNum(a.hr_avg), 'lpm') : null}
            {a.hr_max ? stat('FC máx.', fmtNum(a.hr_max), 'lpm') : null}
          </View>
        </Card>

        {a.route && a.route.length >= 2 ? (
          <Card>
            <Text style={s.h2}>🗺️ Ruta</Text>
            <View onLayout={(e) => setMapW(e.nativeEvent.layout.width)}>
              {mapW > 0 ? <RouteMap points={a.route} width={mapW} mine={a.is_me} /> : <View style={{ height: 240 }} />}
            </View>
          </Card>
        ) : null}

        {hr.length >= 5 ? (
          <>
            <Card>
              <Text style={s.h2}>Ritmo cardíaco</Text>
              <View onLayout={(e) => setW(e.nativeEvent.layout.width)}>{w > 0 ? <HrChart hr={hr} max={a.max_hr_used} w={w} /> : <View style={{ height: 150 }} />}</View>
              <Text style={s.hint}>Bandas de color = zonas, según tu FC máxima de {a.max_hr_used} lpm.</Text>
            </Card>
            <Card>
              <Text style={s.h2}>Tiempo en zonas</Text>
              <View style={{ flexDirection: 'row', height: 12, borderRadius: 6, overflow: 'hidden', marginBottom: 12, backgroundColor: C.card2 }}>
                {zoneMin.map((m, i) => (m > 0 ? <View key={i} style={{ flex: m, backgroundColor: ZONES[i].color }} /> : null))}
              </View>
              {ZONES.map((z, i) => (
                <View key={z.name} style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 5 }}>
                  <View style={{ width: 12, height: 12, borderRadius: 3, backgroundColor: z.color, marginRight: 8 }} />
                  <Text style={[s.body, { flex: 1 }]}>{z.name}</Text>
                  <Text style={s.dim}>
                    {Math.round(z.from * a.max_hr_used)}+ lpm · {fmtNum(zoneMin[i])} min · {Math.round((zoneMin[i] / zoneTotal) * 100)}%
                  </Text>
                </View>
              ))}
            </Card>
          </>
        ) : (
          <Card>
            <Text style={s.dim}>
              {a.hr_avg
                ? 'Este entreno solo trae FC promedio/máxima, no el detalle segundo a segundo.'
                : 'Este entreno no trae ritmo cardíaco.'}
            </Text>
          </Card>
        )}

        {reacts.length ? (
          <Card>
            <Text style={s.h2}>Reacciones</Text>
            <Text style={{ fontSize: 22 }}>{reacts.map(([e, n]) => `${e} ${n}`).join('   ')}</Text>
          </Card>
        ) : null}
        {a.source === 'health_connect' || a.source === 'apple_health' || a.source === 'garmin' ? (
          <Text style={s.hint}>Fuente: {a.source === 'health_connect' ? 'Health Connect' : a.source === 'garmin' ? 'Garmin (directo)' : 'Apple Salud'}</Text>
        ) : null}
      </ScrollView>
    </Screen>
  );
}
