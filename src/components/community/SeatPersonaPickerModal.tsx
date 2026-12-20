// DeutschFlow Virtual Auditorium — Seat picker (§4/§5 of the exact-reference
// repair prompt).
//
// The picker's preview area IS the complete auditorium: every row and every
// chair of the canonical 58-seat hall, rendered by the same SeatMapLayer as the
// live room (same layout data, assets, anchors, scale and orientation). Every
// available seat shows its bound complete seated person integrated with its
// chair — a miniature of the populated reference — and each chair/person unit
// is individually selectable. Selecting a unit places that exact persona into
// that exact seat (deterministic seat->persona binding). Occupied/reserved
// seats are visibly taken and disabled; a lost race surfaces a clear message
// with refreshed availability; a full hall shows a clear full-room state.
// Fit-to-map by default with zoom & pan (wheel / pinch / drag) — no row is ever
// cropped or omitted.

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Armchair, Check, CircleAlert, Maximize2, Sparkles, Users, X } from 'lucide-react';
import type { UILanguage } from '../../types/media';
import {
  TOTAL_SEATS,
  personaForSeat,
} from './auditoriumSeatMap';
import { SeatMapLayer } from './SeatMapLayer';
import type { SeatOccupantInfo } from '../../services/liveAudioClient';

const T = {
  ar: {
    title: 'اختر مقعدك في القاعة',
    subtitle: 'خريطة القاعة الكاملة — كل مقعد يعرض شخصيته الجالسة على كرسيه. اختر مقعداً وستجلس فيه تماماً بهذه الشخصية.',
    stage: 'المسرح والشاشة العملاقة',
    zoomIn: 'تكبير',
    zoomOut: 'تصغير',
    fit: 'ملاءمة كاملة',
    hintZoom: 'قم بالتقريب بإصبعين أو بعجلة الفأرة للنقر على المقاعد الصغيرة بدقة',
    taken: 'محجوز',
    yours: 'مقعدك الحالي',
    confirm: 'اجلس هنا',
    cancel: 'إلغاء',
    gate: 'الدخول إلى القاعة يتطلب اختيار مقعد — اختر مقعداً متاحاً ثم اضغط «اجلس هنا».',
    full: 'القاعة ممتلئة — كل المقاعد الـ58 محجوزة حالياً.',
    keepSeatHint: 'أنت جالس في هذا المقعد — اختر مقعداً آخر للتغيير.',
    rowsLabel: (n: number) => `${n} صفوف`,
    seatN: (n: number) => `مقعد ${n}`,
  },
  en: {
    title: 'Pick your seat in the hall',
    subtitle: 'The complete auditorium map — every seat shows its bound seated persona on its chair. Pick one and you will sit exactly there as that persona.',
    stage: 'Stage & giant screen',
    zoomIn: 'Zoom in',
    zoomOut: 'Zoom out',
    fit: 'Fit map',
    hintZoom: 'Pinch or scroll to zoom and tap the smaller seats precisely',
    taken: 'taken',
    yours: 'your seat',
    confirm: 'Sit here',
    cancel: 'Cancel',
    gate: 'You must pick a seat to enter the hall — choose an available seat, then press "Sit here".',
    full: 'The hall is full — all 58 seats are currently taken.',
    keepSeatHint: 'You are seated here — pick another seat to change.',
    rowsLabel: (n: number) => `${n} rows`,
    seatN: (n: number) => `Seat ${n}`,
  },
  de: {
    title: 'Wähle deinen Platz im Saal',
    subtitle: 'Die komplette Saalkarte — jeder Platz zeigt seine zugeordnete sitzende Persona auf ihrem Stuhl. Wähle einen Platz und du sitzt genau dort als diese Persona.',
    stage: 'Bühne & Großbildschirm',
    zoomIn: 'Vergrößern',
    zoomOut: 'Verkleinern',
    fit: 'Einpassen',
    hintZoom: 'Zum Zoomen zwei Finger verwenden oder scrollen, um kleine Plätze präzise zu tippen',
    taken: 'belegt',
    yours: 'dein Platz',
    confirm: 'Hier sitzen',
    cancel: 'Abbrechen',
    gate: 'Du brauchst einen Platz, um den Saal zu betreten — wähle einen freien Platz und drücke "Hier sitzen".',
    full: 'Der Saal ist voll — alle 58 Plätze sind derzeit belegt.',
    keepSeatHint: 'Du sitzt hier — wähle einen anderen Platz zum Wechseln.',
    rowsLabel: (n: number) => `${n} Reihen`,
    seatN: (n: number) => `Platz ${n}`,
  },
} as const;

/** Backdrop-space band shown fit-to-map (audience region of the 2400x1200 room). */
const BAND_TOP = 63.5; // % of backdrop height
const BAND_BOTTOM = 100;
const BAND_H = BAND_BOTTOM - BAND_TOP;
const INNER_H = (100 / BAND_H) * 100; // % of container height
const INNER_TOP = -(BAND_TOP / BAND_H) * 100; // % of container height

export const SeatPersonaPickerModal: React.FC<{
  open: boolean;
  lang: UILanguage;
  occupancy: SeatOccupantInfo[];
  myUserId: string;
  mySeatId: string;
  preselectedSeatId: string | null;
  busy: boolean;
  errorText: string | null;
  /** Hard gate (§5b): a listener without a seat MUST pick one — no close path. */
  mandatory?: boolean;
  onPickSeat: (seatId: string) => void;
  onConfirm: (seatId: string) => void;
  onClose: () => void;
}> = ({
  open,
  lang,
  occupancy,
  myUserId,
  mySeatId,
  preselectedSeatId,
  busy,
  errorText,
  mandatory = false,
  onPickSeat,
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

  // ---- zoom & pan state (fit-to-map default) ----
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const dragRef = useRef<{ x: number; y: number; px: number; py: number } | null>(null);
  const pinchRef = useRef<{ d: number; z: number } | null>(null);
  const mapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) {
      setZoom(1);
      setPan({ x: 0, y: 0 });
    }
  }, [open]);

  const clampPan = (p: { x: number; y: number }, z: number) => {
    const el = mapRef.current;
    if (!el) return p;
    const maxX = el.clientWidth * (z - 1) / 2 + 24;
    const maxY = el.clientHeight * (z - 1) / 2 + 24;
    return {
      x: Math.max(-maxX, Math.min(maxX, p.x)),
      y: Math.max(-maxY, Math.min(maxY, p.y)),
    };
  };

  const wheelZoom = (e: React.WheelEvent) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.18 : 1 / 1.18;
    setZoom((z) => {
      const nz = Math.max(1, Math.min(5, z * factor));
      setPan((p) => clampPan(p, nz));
      return nz;
    });
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (zoom <= 1) return;
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
    dragRef.current = { x: e.clientX, y: e.clientY, px: pan.x, py: pan.y };
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const d = dragRef.current;
    if (d) setPan(clampPan({ x: d.px + (e.clientX - d.x), y: d.py + (e.clientY - d.y) }, zoom));
  };
  const onPointerUp = () => {
    dragRef.current = null;
  };

  // pinch zoom (two pointers)
  const touchesRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const onTouchStart = (e: React.TouchEvent) => {
    for (const tt of Array.from(e.touches)) touchesRef.current.set(tt.identifier, { x: tt.clientX, y: tt.clientY });
    if (e.touches.length === 2) {
      const [a, b] = Array.from(e.touches);
      pinchRef.current = { d: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), z: zoom };
    }
  };
  const onTouchMove = (e: React.TouchEvent) => {
    if (e.touches.length === 2 && pinchRef.current) {
      const [a, b] = Array.from(e.touches);
      const d = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
      const nz = Math.max(1, Math.min(5, pinchRef.current.z * (d / pinchRef.current.d)));
      setZoom(nz);
      setPan((p) => clampPan(p, nz));
    }
  };
  const onTouchEnd = () => {
    pinchRef.current = null;
    touchesRef.current.clear();
  };

  if (!open) return null;

  const takenCount = occupiedMap.size;
  const freeCount = TOTAL_SEATS - takenCount;
  const isFull = freeCount <= 0;
  const seatingAtMySeat = Boolean(draftSeat && draftSeat === mySeatId);

  return (
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center bg-black/75 p-3 backdrop-blur-md sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={t.title}
    >
      <div className="relative flex max-h-[94vh] w-full max-w-3xl flex-col overflow-hidden rounded-[24px] border border-[#3EF2DF]/30 bg-gradient-to-b from-[#062825] via-[#041C1B] to-[#021213] text-white shadow-[0_24px_80px_rgba(0,0,0,0.75)]">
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
              {lang === 'ar'
                ? `${freeCount} مقعد متاح من ${TOTAL_SEATS}`
                : lang === 'de'
                  ? `${freeCount} von ${TOTAL_SEATS} Plätzen frei`
                  : `${freeCount} of ${TOTAL_SEATS} seats available`}
            </p>
          </div>
          {mandatory ? (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#E5B94F]/40 bg-[#E5B94F]/10 px-2.5 py-1 text-[10px] font-bold text-[#F3CF68]">
              <CircleAlert className="h-3 w-3 shrink-0" />
              {lang === 'ar' ? 'الحجز إلزامي للدخول' : lang === 'de' ? 'Buchung erforderlich' : 'Booking required to enter'}
            </span>
          ) : (
            <button
              type="button"
              onClick={onClose}
              className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-white/10 text-white/80 hover:bg-white/20"
              aria-label={t.cancel}
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3.5 sm:px-5">
          {/* ===== The COMPLETE auditorium map — every row, every seat ===== */}
          <div className="relative mx-auto w-full overflow-hidden rounded-2xl border border-[#3EF2DF]/20 bg-gradient-to-b from-[#03262B] to-[#021417]">
            {/* stage indicator — orientation relative to the stage */}
            <div className="pointer-events-none absolute inset-x-0 top-0 z-[999] flex items-center justify-between px-3 pt-1.5">
              <span className="rounded-full bg-[#021417]/80 px-2 py-0.5 text-[9px] font-bold text-[#9BD8D2]">
                ▲ {t.stage}
              </span>
              {zoom > 1 && (
                <span className="rounded-full bg-[#021417]/80 px-2 py-0.5 text-[9px] font-bold text-[#F3CF68]">
                  ×{zoom.toFixed(1)}
                </span>
              )}
            </div>

            <div
              ref={mapRef}
              className="relative w-full touch-none select-none"
              style={{ aspectRatio: '2 / 0.72', minHeight: 190, cursor: zoom > 1 ? 'grab' : 'default' }}
              onWheel={wheelZoom}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerLeave={onPointerUp}
              onTouchStart={onTouchStart}
              onTouchMove={onTouchMove}
              onTouchEnd={onTouchEnd}
            >
              <div
                className="absolute inset-0"
                style={{
                  transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
                  transformOrigin: 'center center',
                  transition: dragRef.current ? 'none' : 'transform 160ms ease-out',
                }}
              >
                {/* inner backdrop-space wrapper: the SeatMapLayer draws in full
                    backdrop percentages; we window the audience band fit-to-map */}
                <div
                  className="absolute inset-x-0"
                  style={{ top: `${INNER_TOP}%`, height: `${INNER_H}%` }}
                >
                  <SeatMapLayer
                    mode="picker"
                    occupancy={occupancy}
                    participants={[]}
                    myUserId={myUserId}
                    waitingSpeakUserIds={new Set()}
                    micMutedPeers={{}}
                    selectedSeatId={draftSeat}
                    mySeatId={mySeatId}
                    canClaimSeats={false}
                    onSeatClick={(seatId) => {
                      if (occupiedMap.has(seatId) && occupiedMap.get(seatId)!.userId !== myUserId) return;
                      setDraftSeat(seatId);
                      onPickSeat(seatId);
                    }}
                    onOccupiedClick={(occ) => {
                      if (occ.userId === myUserId) setDraftSeat(occ.seatId);
                    }}
                    labels={{
                      emptySeat: (n: number) => t.seatN(n),
                      you: t.yours,
                      waitingSpeak: '',
                      taken: t.taken,
                      seatN: (n: number) => t.seatN(n),
                    }}
                  />
                </div>
              </div>
            </div>

            {/* zoom controls */}
            <div className="absolute bottom-2 end-2 z-[999] flex gap-1">
              <button
                type="button"
                onClick={() => {
                  setZoom((z) => Math.min(5, z * 1.4));
                  setPan((p) => clampPan(p, zoom * 1.4));
                }}
                className="grid h-7 w-7 place-items-center rounded-full bg-[#021417]/85 text-[#9BD8D2] hover:bg-[#021417]"
                aria-label={t.zoomIn}
              >
                <span className="text-sm font-black">+</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const nz = Math.max(1, zoom / 1.4);
                  setZoom(nz);
                  setPan((p) => clampPan(p, nz));
                }}
                className="grid h-7 w-7 place-items-center rounded-full bg-[#021417]/85 text-[#9BD8D2] hover:bg-[#021417]"
                aria-label={t.zoomOut}
              >
                <span className="text-sm font-black">−</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setZoom(1);
                  setPan({ x: 0, y: 0 });
                }}
                className="grid h-7 w-7 place-items-center rounded-full bg-[#021417]/85 text-[#9BD8D2] hover:bg-[#021417]"
                aria-label={t.fit}
              >
                <Maximize2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
          <p className="mt-1.5 text-center text-[10px] font-semibold text-white/45">{t.hintZoom}</p>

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
          {draftSeat && !seatingAtMySeat && (
            <p className="mt-3 text-center text-[11px] font-bold text-[#9BD8D2]">
              {lang === 'ar'
                ? `المقعد المحدد: ${draftSeat} — ستجلس بهذه الشخصية بالضبط كما في المعاينة.`
                : lang === 'de'
                  ? `Ausgewählter Platz: ${draftSeat} — du sitzt genau als diese Persona aus der Vorschau.`
                  : `Selected seat: ${draftSeat} — you will sit exactly as the previewed persona.`}
            </p>
          )}
        </div>

        <div className="border-t border-white/10 px-4 py-3 sm:px-5">
          {mandatory && (
            <p className="mb-2.5 flex items-center gap-2 rounded-xl border border-[#3EF2DF]/30 bg-[#3EF2DF]/5 px-3 py-2 text-[11px] font-bold text-[#9BD8D2]">
              <Armchair className="h-3.5 w-3.5 shrink-0 text-[#3EF2DF]" /> {t.gate}
            </p>
          )}
          <div className={`flex items-center ${mandatory ? 'justify-center' : 'justify-between'} gap-3`}>
            {!mandatory && (
              <button
                type="button"
                onClick={onClose}
                className="rounded-full border border-white/15 bg-white/5 px-4 py-2 text-xs font-extrabold text-white/85 hover:bg-white/10"
              >
                {t.cancel}
              </button>
            )}
            <button
              type="button"
              disabled={busy || !draftSeat || isFull}
              onClick={() => draftSeat && onConfirm(draftSeat)}
              className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-[#F3CF68] to-[#E5B94F] px-5 py-2 text-xs font-extrabold text-[#041B18] shadow disabled:opacity-40"
            >
              <Check className="h-3.5 w-3.5" />
              {t.confirm}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default SeatPersonaPickerModal;
