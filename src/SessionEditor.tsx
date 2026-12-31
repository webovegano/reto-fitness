// Ventana para cambiar, mover, borrar o agregar una sesión del plan.
// Lo que edites queda "fijo": el ajuste automático de cada 2 semanas no lo toca.
import React, { useEffect, useState } from 'react';
import { Modal, Pressable, View } from 'react-native';
import { api, type Plan, type PlanSession, type Profile, type Sport } from './api';
import { KIND_LABEL, KINDS, targetFor } from './adjust';
import { DatePicker } from './DatePicker';
import { ymd } from './dates';
import { tap } from './haptics';
import { KeyboardScroll } from './KeyboardScroll';
import { confirm } from './platform';
import { KIND_ICON, type Kind } from './plan';
import { Button, C, ErrorText, Field, FONT, Label, s, SPORTS, Text } from './ui';

const SPORT_LIST: Sport[] = ['run', 'bike', 'swim', 'strength', 'walk', 'hike', 'soccer', 'tennis', 'padel', 'yoga', 'hiit', 'row', 'elliptical', 'pickleball', 'fronton', 'other']
  .filter((x) => x in SPORTS) as Sport[];
const MINUTES = [20, 30, 45, 60, 75, 90, 120];

export type EditTarget = { session: PlanSession } | { newDay: string } | null;

export function SessionEditor({ profile, target, onClose, onSaved }: {
  profile: Profile; target: EditTarget; onClose: () => void; onSaved: (p: Plan) => void;
}) {
  const s0 = target && 'session' in target ? target.session : null;
  const [day, setDay] = useState(ymd(new Date()));
  const [sport, setSport] = useState<Sport>('run');
  const [kind, setKind] = useState<Kind>('easy');
  const [minutes, setMinutes] = useState('45');
  const [title, setTitle] = useState('');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!target) return;
    setError(null);
    if ('session' in target) {
      const x = target.session;
      setDay(x.day); setSport(x.sport); setKind((x.kind as Kind) ?? 'easy'); setMinutes(String(x.minutes)); setTitle(x.title); setNotes(x.notes ?? '');
    } else {
      setDay(target.newDay); setSport('run'); setKind('easy'); setMinutes('45'); setTitle(''); setNotes('');
    }
  }, [target]);

  const save = async () => {
    const m = Math.round(Number(minutes.replace(',', '.')));
    if (!(m > 0 && m <= 600)) return setError('Pon los minutos (1 a 600).');
    setBusy(true); setError(null);
    try {
      const auto = `${KIND_LABEL[kind]} · ${SPORTS[sport]?.label ?? ''}`.trim();
      const p = await api.planSessionSave(profile.token, s0?.id ?? null, {
        day, sport, kind, minutes: m, target: targetFor(kind, m), title: title.trim() || auto, notes: notes.trim() || null,
      });
      onSaved(p); onClose();
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };
  const remove = async () => {
    if (!s0) return;
    if (!(await confirm('¿Borrar esta sesión?', `${s0.title} · ${s0.minutes} min`, 'Borrar'))) return;
    setBusy(true);
    try { onSaved(await api.planSessionDelete(profile.token, s0.id)); onClose(); }
    catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };

  const chip = (on: boolean, label: string, onPress: () => void, key: string) => (
    <Pressable key={key} onPress={() => { tap(); onPress(); }}>
      <View style={{ paddingVertical: 7, paddingHorizontal: 12, borderRadius: 999, borderWidth: 1, borderColor: on ? C.accent : C.line, backgroundColor: on ? C.accent : C.card2 }}>
        <Text style={{ color: on ? C.accentText : C.text, fontFamily: FONT[600], fontSize: 13 }}>{label}</Text>
      </View>
    </Pressable>
  );

  return (
    <Modal visible={!!target} transparent animationType="slide" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.6)' }}>
        <KeyboardScroll contentContainerStyle={{ flexGrow: 1, justifyContent: 'flex-end' }}>
          <View style={{ backgroundColor: C.card, borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 20, paddingBottom: 36 }}>
            <Text style={s.h2}>{s0 ? 'Editar sesión' : 'Agregar sesión'}</Text>
            <Label>Día</Label>
            <DatePicker value={day} onChange={setDay} />
            <Label>Deporte</Label>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 12 }}>
              {SPORT_LIST.map((x) => chip(sport === x, `${SPORTS[x].icon} ${SPORTS[x].label}`, () => setSport(x), x))}
            </View>
            <Label>Tipo</Label>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 12 }}>
              {KINDS.map((k) => chip(kind === k, `${KIND_ICON[k]} ${KIND_LABEL[k]}`, () => setKind(k), k))}
            </View>
            <Label>Minutos</Label>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 8 }}>
              {MINUTES.map((m) => chip(minutes === String(m), String(m), () => setMinutes(String(m)), String(m)))}
            </View>
            <Field label="O escribe los minutos" value={minutes} onChangeText={setMinutes} keyboardType="number-pad" maxLength={3} />
            <Field label="Nombre (opcional)" value={title} onChangeText={setTitle} maxLength={60} placeholder={`${KIND_LABEL[kind]} · ${SPORTS[sport]?.label ?? ''}`} />
            <Field label="Detalles (opcional)" value={notes} onChangeText={setNotes} maxLength={500} multiline
              placeholder="Ej.: 10' calentamiento, 5×3' fuerte, 10' suave" style={[s.input, { minHeight: 70, textAlignVertical: 'top' }]} />
            <Text style={[s.hint, { marginBottom: 10 }]}>Lo que cambies aquí queda fijo: el ajuste automático de cada 2 semanas lo respeta.</Text>
            <ErrorText>{error}</ErrorText>
            <Button title={s0 ? 'Guardar cambios' : 'Agregar al plan'} onPress={save} loading={busy} />
            {s0 ? <Button title="Borrar sesión" kind="danger" onPress={remove} style={{ marginTop: 10 }} /> : null}
            <Button title="Cancelar" kind="ghost" onPress={onClose} style={{ marginTop: 10 }} />
          </View>
        </KeyboardScroll>
      </View>
    </Modal>
  );
}
