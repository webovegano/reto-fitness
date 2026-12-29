import React, { useState } from 'react';
import { View } from 'react-native';
import Svg, { Circle, Line, Polyline, Text as SvgText } from 'react-native-svg';
import type { Board } from './api';
import { addDays, parseYmd, shortDate, ymd } from './dates';
import { C, PLAYER_COLORS, fmtValue, Text, FONT } from './ui';

// Acumulado por día de cada participante: se ve quién va jalando y quién se está quedando.
export function CumulativeChart({ board }: { board: Board }) {
  const [w, setW] = useState(0);
  const { challenge, rows, daily, today } = board;
  const last = today < challenge.ends_on ? today : challenge.ends_on;
  if (today < challenge.starts_on || rows.length === 0) return null;

  const days: string[] = [];
  for (let d = parseYmd(challenge.starts_on); ymd(d) <= last; d = addDays(d, 1)) days.push(ymd(d));
  if (days.length === 0) return null;

  const series = rows.map((r, i) => {
    let acc = 0;
    const pts = days.map((day) => {
      acc += daily.filter((x) => x.player_id === r.player_id && x.day === day).reduce((a, x) => a + Number(x.value), 0);
      return acc;
    });
    return { row: r, color: PLAYER_COLORS[i % PLAYER_COLORS.length], pts };
  });
  const max = Math.max(1, ...series.flatMap((x) => x.pts));

  const H = 180;
  const padL = 8;
  const padR = 8;
  const padT = 12;
  const padB = 24;
  const innerW = Math.max(1, w - padL - padR);
  const innerH = H - padT - padB;
  const x = (i: number) => padL + (days.length === 1 ? innerW / 2 : (i / (days.length - 1)) * innerW);
  const y = (v: number) => padT + innerH - (v / max) * innerH;

  return (
    <View onLayout={(e) => setW(e.nativeEvent.layout.width)}>
      {w > 0 ? (
        <Svg width={w} height={H}>
          {[0.25, 0.5, 0.75, 1].map((f) => (
            <Line key={f} x1={padL} x2={w - padR} y1={y(max * f)} y2={y(max * f)} stroke={C.line} strokeWidth={1} />
          ))}
          <Line x1={padL} x2={w - padR} y1={y(0)} y2={y(0)} stroke={C.dim} strokeWidth={1} />
          {series.map((sr) =>
            days.length === 1 ? (
              <Circle key={sr.row.player_id} cx={x(0)} cy={y(sr.pts[0])} r={4} fill={sr.color} />
            ) : (
              <Polyline
                key={sr.row.player_id}
                points={sr.pts.map((v, i) => `${x(i)},${y(v)}`).join(' ')}
                fill="none"
                stroke={sr.color}
                strokeWidth={sr.row.is_me ? 3.5 : 2}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            ),
          )}
          <SvgText x={padL} y={H - 6} fill={C.dim} fontSize={11}>
            {shortDate(days[0])}
          </SvgText>
          {days.length > 1 ? (
            <SvgText x={w - padR} y={H - 6} fill={C.dim} fontSize={11} textAnchor="end">
              {shortDate(days[days.length - 1])}
            </SvgText>
          ) : null}
          <SvgText x={w - padR} y={padT + 10} fill={C.dim} fontSize={11} textAnchor="end">
            {fmtValue(max, challenge.metric)}
          </SvgText>
        </Svg>
      ) : (
        <View style={{ height: H }} />
      )}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginTop: 6 }}>
        {series.map((sr) => (
          <View key={sr.row.player_id} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: sr.color }} />
            <Text style={{ color: C.text, fontSize: 13, fontFamily: sr.row.is_me ? FONT[800] : FONT[500] }}>{sr.row.name}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}
