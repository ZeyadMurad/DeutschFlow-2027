// DeutschFlow Virtual Auditorium — Seat + Persona picker (§5b).
//
// When a listener joins (or taps an empty chair / "my persona"), this picker shows
// the canonical hall's REAL availability: a miniature of the four reference rows
// where every seat is a live preview of the actual seated person + chair at its
// relative perspective size, orientation and row position. Selecting a preview
// maps to one exact seatId; confirming claims it atomically on the server and
// places that persona into that exact seat slot in the live room — no visual
// jump, no re-cropping. Occupied seats are visibly taken and disabled; a lost
// race (someone claimed first) surfaces a clear message with refreshed options;
// a full hall shows a clear full-room state. Cancel never leaks a hold: claims
// happen only on confirm, and switching seats atomically frees the previous one.

import React, { useEffect, useMemo, useState } from 'react';
import { Armchair, Check, CircleAlert, Sparkles, Users, X } from 'lucide-react';
import type { UILanguage } from '../../types/media';
import { AUDITORIUM_PERSONAS } from './AuditoriumPersonas';
import {
  ALL_SEATS,
  SEAT_ROWS,
  TOTAL_SEATS,
  type SeatDef,
} from './auditoriumSeatMap';
import type { SeatOccupantInfo } from '../../services/liveAudioClient';

const CHAIR_IMG = '/assets/illustrations/hall/chair.webp';
const PERSON_BASE = '/assets/illustrations/personas/hall-';
const KNOWN_PERSONAS = ['ahmed', 'aisha', 'david', 'maria', 'ali', 'sara', 'yusuf'];

const T = {
  ar: {
    title: 'اختر مقعدك وشخصيتك',
    subtitle: 'حدد مقعداً فارغاً من قاعة الجمهور ثم شخصيتك الجالسة — ستجلس في نفس المكان تماماً.',
    rows: ['الصف الأول (الأمامي)', 'الصف الثاني', 'الصف الثالث', 'الصف الرابع (للمسرح)'],
    taken: 'محجوز',
    yours: 'مقعدك الحالي',
    seatN: (n: number) => `مقعد ${n}`,
    personaTitle: 'الشخصية',
    confirm: 'اجلس هنا',
    confirmPersonaOnly: 'تحديث الشخصية',
    cancel: 'إلغاء',
    full: 'القاعة ممتلئة — كل المقاعد الـ58 محجوزة حالياً.',
    conflict: 'تم حجز هذا المقعد للتو من مستمع آخر. اختر مقعداً آخر من المتاح.',
    roleError: 'المتحدثون على المسرح ولا يجلسون في الجمهور.',
    genericError: 'تعذر حجز المقعد الآن — حاول مرة أخرى.',
    availability: (free: number) => `${free} مقعد متاح من ${TOTAL_SEATS}`,
    keepSeatHint: 'أنت جالس في هذا المقعد — يمكنك تحديث شخصيتك فقط.',
  },
  en: {
    title: 'Pick your seat & persona',
    subtitle: 'Choose a free seat in the audience hall, then your seated persona — you will sit exactly there.',
    rows: ['Row 1 (front)', 'Row 2', 'Row 3', 'Row 4 (stage side)'],
    taken: 'taken',
    yours: 'your seat',
    seatN: (n: number) => `Seat ${n}`,
    personaTitle: 'Persona',
    confirm: 'Sit here',
    confirmPersonaOnly: 'Update persona',
    cancel: 'Cancel',
    full: 'The hall is full — all 58 seats are currently taken.',
    conflict: 'That seat was just claimed by another listener. Please pick another available seat.',
    roleError: 'Speakers are on stage and do not sit in the audience.',
    genericError: 'Could not claim the seat right now — please try again.',
    availability: (free: number) => `${free} of ${TOTAL_SEATS} seats available`,
    keepSeatHint: 'You are seated here — you can update just your persona.',
  },
  de: {
    title: 'Platz & Persona wählen',
    subtitle: 'Wähle einen freien Platz im Publikumsbereich und deine sitzende Persona — du sitzt genau dort.',
    rows: ['Reihe 1 (vorne)', 'Reihe 2', 'Reihe 3', 'Reihe 4 (Bühnenseite)'],
    taken: 'belegt',
    yours: 'dein Platz',
    seatN: (n: number) => `Platz ${n}`,
    personaTitle: 'Persona',
    confirm: 'Hier sitzen',
    confirmPersonaOnly: 'Persona aktualisieren',
    cancel: 'Abbrechen',
    full: 'Der Saal ist voll — alle 58 Plätze sind derzeit belegt.',
    conflict: 'Dieser Platz wurde gerade von jemand anderem belegt. Bitte wähle einen anderen.',
    roleError: 'Sprecher stehen auf der Bühne und sitzen nicht im Publikum.',
    genericError: 'Platz konnte nicht reserviert werden — bitte erneut versuchen.',
    availability: (free: number) => `${free} von ${TOTAL_SEATS} Plätzen frei`,
    keepSeatHint: 'Du sitzt hier — du kannst nur die Persona ändern.',
  },
} as const;

/** Mini seated-person+chair preview at a row's perspective scale. */
const SeatPreview: React.FC<{
  seat: SeatDef;
  personaId: string;
  occupied: boolean;
  mine: boolean;
  selected: boolean;
  onPick: () => void;
  label: string;
}> = ({ seat, personaId, occupied, mine, selected, onPick, label }) => {
  const row = seat.row;
  const person = KNOWN_PERSONAS.includes(personaId) ? personaId : 'ahmed';
  const personH = 34 * row.scale; // px in the mini hall
  const chairH = 33 * row.scale;
  const width = 9.2 * row.scale; // % of the mini map width
  return (
    <button
      type="button"
      onClick={occupied ? undefined : onPick}
      disabled={occupied}
      title={label}
      aria-label={label}
      aria-pressed={selected}
      className={`group relative -translate-x-1/2 rounded-sm transition ${
        selected ? 'ring-2 ring-[#F3CF68] bg-[#F3CF68]/10' : ''
      } ${occupied ? 'cursor-not-allowed' : 'cursor-pointer hover:bg-[#3EF2DF]/10'}`}
      style={{
        left: `${(seat.x - 1.5) / 0.97}%`,
        top: `${(row.chairTopY - 64.6) / (95.4 - 64.6) * 88}%`,
        width: `${width}%`,
        height: `${(personH + chairH) / (640 * 0.42) * 100}%`,
        minHeight: 18,
      }}
    >
      <span className="pointer-events-none absolute inset-x-0 top-0 mx-auto block" style={{ height: personH }}>
        <img
          src={`${PERSON_BASE}${person}.png`}
          alt=""
          draggable={false}
          className="pointer-events-none mx-auto h-full w-auto max-w-none select-none"
        />
      </span>
      <img
        src={CHAIR_IMG}
        alt=""
        draggable={false}
        className="pointer-events-none absolute left-1/2 w-[86%] max-w-none -translate-x-1/2 select-none"
        style={{ top: personH, height: chairH, filter: occupied ? 'brightness(0.82)' : undefined }}
      />
      {occupied && (
        <span className="pointer-events-none absolute inset-x-0 bottom-0 mx-auto w-max rounded-full bg-black/70 px-1 text-[8px] font-bold text-white/85">
          {label}
        </span>
      )}
      {mine && (
        <span className="pointer-events-none absolute -top-1 left-1/2 h-1.5 w-1.5 -translate-x-1/2 rounded-full bg-[#F3CF68] shadow" />
      )}
    </button>
  );
};

export const SeatPersonaPickerModal: React.FC<{
  open: boolean;
  lang: UILanguage;
  occupancy: SeatOccupantInfo[];
  myUserId: string;
  mySeatId: string;
  myPersonaId: string;
  preselectedSeatId: string | null;
  busy: boolean;
  errorText: string | null;
  onPickSeat: (seatId: string) => void;
  onPickPersona: (personaId: string) => void;
  onConfirm: (seatId: string) => void;
  onClose: () => void;
}> = ({
  open,
  lang,
  occupancy,
  myUserId,
  mySeatId,
  myPersonaId,
  preselectedSeatId,
  busy,
  errorText,
  onPickSeat,
  onPickPersona,
  onConfirm,
  onClose,
}) => {
  const t = T[lang];
  const occupiedMap = useMemo(() => {
    const m = new Map<string, SeatOccupantInfo>();
    for (const o of occupancy) {
      if (o?.seatId && o.userId) m.set(o.seatId, o);
    }
    return m;
  }, [occupancy]);

  const [draftSeat, setDraftSeat] = useState<string | null>(null);
  useEffect(() => {
    if (open) setDraftSeat(preselectedSeatId || mySeatId || null);
  }, [open, preselectedSeatId, mySeatId]);

  if (!open) return null;

  const takenCount = occupiedMap.size;
  const freeCount = TOTAL_SEATS - takenCount;
  const isFull = freeCount <= 0;
  const draft = draftSeat ? ALL_SEATS.find((s) => s.seatId === draftSeat) || null : null;
  const seatingAtMySeat = Boolean(draftSeat && draftSeat === mySeatId);
  const personaId = KNOWN_PERSONAS.includes(myPersonaId) ? myPersonaId : 'ahmed';

  return (
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center bg-black/75 p-3 backdrop-blur-md sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={t.title}
    >
      <div className="relative flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-[24px] border border-[#3EF2DF]/30 bg-gradient-to-b from-[#062825] via-[#041C1B] to-[#021213] text-white shadow-[0_24px_80px_rgba(0,0,0,0.75)]">
        <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[#3EF2DF]/70 to-transparent" />

        <div className="flex items-start justify-between gap-3 border-b border-white/10 px-4 py-3.5 sm:px-5">
          <div>
            <p className="inline-flex items-center gap-1.5 text-sm font-extrabold text-[#F3CF68]">
              <Armchair className="h-4 w-4 text-[#3EF2DF]" />
              {t.title}
            </p>
            <p className="mt-1 text-xs leading-relaxed text-white/75">{t.subtitle}</p>
            <p className="mt-1.5 inline-flex items-center gap-1.5 text-[11px] font-bold text-[#9BD8D2]">
              <Users className="h-3 w-3" />
              {t.availability(freeCount)}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-white/10 text-white/80 hover:bg-white/20"
            aria-label={t.cancel}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3.5 sm:px-5">
          {/* ===== Miniature of the canonical hall — live availability ===== */}
          <div className="relative mx-auto w-full overflow-hidden rounded-2xl border border-[#3EF2DF]/20 bg-gradient-to-b from-[#03262B] to-[#021417]">
            {/* the stage glow line at the top of the mini map */}
            <div className="pointer-events-none absolute inset-x-6 top-[6%] h-[2px] rounded-full bg-gradient-to-r from-transparent via-[#E5B94F]/60 to-transparent" />
            <div className="relative" style={{ aspectRatio: '2 / 1', minHeight: 168 }}>
              <div className="absolute inset-0">
                {[...SEAT_ROWS].reverse().map((row) => (
                  <React.Fragment key={row.id}>
                    <div
                      aria-hidden="true"
                      className="absolute inset-x-[1.5%]"
                      style={{
                        top: `${(row.deskEdgeY - 64.6) / (95.4 - 64.6) * 88}%`,
                        height: Math.max(1.5, 2.4 * row.scale),
                        background: 'linear-gradient(to bottom, rgba(96,150,160,0.5), rgba(8,24,30,0.9))',
                        borderRadius: 2,
                      }}
                    />
                    {ALL_SEATS.filter((s) => s.rowId === row.id).map((s) => {
                      const occ = occupiedMap.get(s.seatId);
                      const mine = occ?.userId === myUserId;
                      const pid = occ?.personaId || (mine ? personaId : 'ahmed');
                      const seatNo = s.globalNo;
                      const label = mine ? t.yours : occ ? t.taken : t.seatN(seatNo);
                      return (
                        <SeatPreview
                          key={s.seatId}
                          seat={s}
                          personaId={pid}
                          occupied={Boolean(occ) && !mine}
                          mine={mine}
                          selected={draftSeat === s.seatId}
                          onPick={() => {
                            setDraftSeat(s.seatId);
                            onPickSeat(s.seatId);
                          }}
                          label={label}
                        />
                      );
                    })}
                  </React.Fragment>
                ))}
              </div>
            </div>
          </div>

          {isFull && (
            <p className="mt-3 flex items-center gap-2 rounded-xl border border-[#E5B94F]/40 bg-[#E5B94F]/10 px-3 py-2 text-xs font-bold text-[#F3CF68]">
              <CircleAlert className="h-4 w-4 shrink-0" /> {t.full}
            </p>
          )}
          {errorText && (
            <p className="mt-3 flex items-center gap-2 rounded-xl border border-red-400/40 bg-red-500/10 px-3 py-2 text-xs font-bold text-red-300">
              <CircleAlert className="h-4 w-4 shrink-0" /> {errorText}
            </p>
          )}
          {seatingAtMySeat && !errorText && (
            <p className="mt-3 flex items-center gap-2 rounded-xl border border-[#F3CF68]/40 bg-[#F3CF68]/10 px-3 py-2 text-xs font-bold text-[#FCE188]">
              <Sparkles className="h-4 w-4 shrink-0" /> {t.keepSeatHint}
            </p>
          )}

          {/* ===== Persona previews — the actual seated figures ===== */}
          <p className="mt-4 mb-2 text-[11px] font-extrabold uppercase tracking-wider text-[#9BD8D2]">{t.personaTitle}</p>
          <div className="flex gap-2 overflow-x-auto pb-1">
            {AUDITORIUM_PERSONAS.map((p) => {
              const active = personaId === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => onPickPersona(p.id)}
                  title={p.label[lang]}
                  className={`relative flex shrink-0 flex-col items-center rounded-2xl border px-2.5 pb-1.5 pt-2 transition ${
                    active
                      ? 'border-[#F3CF68]/80 bg-[#F3CF68]/10'
                      : 'border-white/12 bg-white/5 hover:border-[#3EF2DF]/60'
                  }`}
                >
                  <span className="relative block h-[46px] w-[62px]">
                    <img
                      src={`${PERSON_BASE}${p.id}.png`}
                      alt={p.label[lang]}
                      draggable={false}
                      className="absolute left-1/2 top-0 h-full w-auto max-w-none -translate-x-1/2 select-none object-contain"
                    />
                  </span>
                  <img src={CHAIR_IMG} alt="" draggable={false} className="mt-[-6px] h-[20px] w-[42px] select-none object-contain" />
                  {active && (
                    <span className="absolute end-1 top-1 grid h-4 w-4 place-items-center rounded-full bg-[#F3CF68] text-[#041B18]">
                      <Check className="h-3 w-3" />
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        <div className="border-t border-white/10 px-4 py-3 sm:px-5">
          <div className="flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={onClose}
              className="rounded-full border border-white/15 bg-white/5 px-4 py-2 text-xs font-extrabold text-white/85 hover:bg-white/10"
            >
              {t.cancel}
            </button>
            <button
              type="button"
              disabled={busy || !draftSeat || isFull}
              onClick={() => draftSeat && onConfirm(draftSeat)}
              className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-[#F3CF68] to-[#E5B94F] px-5 py-2 text-xs font-extrabold text-[#041B18] shadow disabled:opacity-40"
            >
              <Check className="h-3.5 w-3.5" />
              {seatingAtMySeat ? t.confirmPersonaOnly : t.confirm}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default SeatPersonaPickerModal;
