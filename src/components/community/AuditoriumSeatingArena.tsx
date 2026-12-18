// DeutschFlow Virtual Auditorium — Foreground Audience Seating Arena.
// Generates dynamic auditorium seats directly from room.capacity (no hard-coded
// limit), renders the true 3D Three.js audience hall (chairs, continuous desks,
// multi-part 3D upper-body personas, ambient trees & stage apron) on WebGL
// desktop displays with automatic 2.5D perspective fallback on mobile / non-WebGL,
// and remembers seat assignments across listener <-> speaker transitions.

import React, { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Hand, Mic, MicOff, Sparkles, Users } from 'lucide-react';
import type { LivePeerInfo, SpeakingQueueItem } from '../../services/liveAudioClient';
import type { UILanguage } from '../../types/media';
import { AuditoriumPersonaFigure } from './AuditoriumPersonas';
import { probeWebGLSupport } from './webglProbe';

const LazyDeutschFlowAuditorium3D = React.lazy(() => import('./DeutschFlowAuditorium3D'));

const T = {
  ar: {
    audience: 'قاعة المستمعين',
    seatsCount: (occ: number, cap: number) => `${occ} مستمع · ${cap} مقعد`,
    choosePersona: 'شخصيتي',
    you: 'أنت',
    emptySeat: (n: number) => `مقعد ${n}`,
    waitingSpeak: 'يطلب التحدث',
    noListenersYet: 'المقاعد الأمامية جاهزة لانضمام المستمعين',
    roomFull: 'القاعة ممتلئة حسب سعة الغرفة',
    rowGroup: (a: number, b: number) => `الصفوف ${a}–${b}`,
  },
  en: {
    audience: 'Audience Hall',
    seatsCount: (occ: number, cap: number) => `${occ} listening · ${cap} seats`,
    choosePersona: 'My Persona',
    you: 'you',
    emptySeat: (n: number) => `Seat ${n}`,
    waitingSpeak: 'Requested to speak',
    noListenersYet: 'Front-row seats ready for listeners',
    roomFull: 'Room capacity reached',
    rowGroup: (a: number, b: number) => `Seats ${a}–${b}`,
  },
  de: {
    audience: 'Publikumsbereich',
    seatsCount: (occ: number, cap: number) => `${occ} Zuhörer · ${cap} Plätze`,
    choosePersona: 'Meine Persona',
    you: 'du',
    emptySeat: (n: number) => `Platz ${n}`,
    waitingSpeak: 'Sprachwunsch',
    noListenersYet: 'Erste Reihe bereit für Zuhörer',
    roomFull: 'Raumkapazität erreicht',
    rowGroup: (a: number, b: number) => `Plätze ${a}–${b}`,
  },
} as const;

/**
 * Deterministic order for placing guests from center outward in a 7-seat row
 * (center=3, then 2, 4, 1, 5, 0, 6) so small audiences frame symmetrically
 * just like the reference image, while preserving assigned seats across transitions.
 */
function centerOutOrder(slotCount: number): number[] {
  const rowSize = 7;
  const order: number[] = [];
  for (let rowStart = 0; rowStart < slotCount; rowStart += rowSize) {
    const end = Math.min(slotCount, rowStart + rowSize);
    const width = end - rowStart;
    const mid = Math.floor((width - 1) / 2);
    const local: number[] = [];
    local.push(rowStart + mid);
    for (let offset = 1; local.length < width; offset++) {
      if (mid - offset >= 0) local.push(rowStart + mid - offset);
      if (mid + offset < width) local.push(rowStart + mid + offset);
    }
    order.push(...local);
  }
  return order;
}

export function assignAuditoriumSeats(
  listeners: LivePeerInfo[],
  seatCount: number,
  seatAssignments: Map<string, number>
): (LivePeerInfo | null)[] {
  const slots: (LivePeerInfo | null)[] = Array.from({ length: seatCount }, () => null);
  const activeListenerIds = new Set(listeners.map((l) => l.userId));
  const preferredOrder = centerOutOrder(seatCount);

  // 1. Re-place any listener whose previously assigned seat is still within capacity & free
  const unseated: LivePeerInfo[] = [];
  for (const listener of listeners) {
    const prevIdx = seatAssignments.get(listener.userId);
    if (typeof prevIdx === 'number' && prevIdx >= 0 && prevIdx < seatCount && !slots[prevIdx]) {
      slots[prevIdx] = listener;
    } else {
      unseated.push(listener);
    }
  }

  // 2. Assign unassigned listeners into available center-out seats (avoiding seats held by promoted speakers unless needed)
  const heldByPromoted = new Set<number>();
  for (const [uid, idx] of seatAssignments.entries()) {
    if (!activeListenerIds.has(uid) && idx >= 0 && idx < seatCount && !slots[idx]) {
      heldByPromoted.add(idx);
    }
  }

  for (const listener of unseated) {
    let target = preferredOrder.find((idx) => !slots[idx] && !heldByPromoted.has(idx));
    if (target === undefined) {
      target = preferredOrder.find((idx) => !slots[idx]);
    }
    if (target !== undefined) {
      slots[target] = listener;
      seatAssignments.set(listener.userId, target);
    }
  }

  return slots;
}

const SEATS_PER_3D_PAGE = 14;

export const AuditoriumSeatingArena: React.FC<{
  lang: UILanguage;
  roomId: string;
  roomCapacity: number;
  totalParticipants: number;
  listeners: LivePeerInfo[];
  speakingQueue: SpeakingQueueItem[];
  myUserId: string;
  myRole: 'host' | 'speaker' | 'listener';
  myPersonaId: string;
  micMutedPeers?: Record<string, boolean>;
  onSelectParticipant: (peer: LivePeerInfo) => void;
  onOpenPersonaPicker: () => void;
  /**
   * "panel" (default): classic stacked section with its own header strip + 3D/2.5D canvas.
   * "unified": renders ONLY floating overlay chips over the shared full-scene auditorium canvas
   * (seats live in the one unified 3D room); falls back to seamless 2.5D rows without WebGL.
   */
  layout?: 'panel' | 'unified';
  /** Streams the current page of seat slots up to the owner of the unified full-scene canvas. */
  onVisible3DSeats?: (slots: Array<{ seatNumber: number; peer: LivePeerInfo | null; waitingSpeak: boolean }>) => void;
}> = ({
  lang,
  roomId,
  roomCapacity,
  totalParticipants,
  listeners,
  speakingQueue,
  myUserId,
  myRole,
  myPersonaId,
  micMutedPeers = {},
  onSelectParticipant,
  onOpenPersonaPicker,
  layout = 'panel',
  onVisible3DSeats,
}) => {
  const t = T[lang];
  const capacity = Math.max(2, Math.min(100, Number(roomCapacity) || 12));
  const seatCount = Math.max(capacity, listeners.length);

  // Preserve assigned audience seat per userId across listener <-> speaker transitions in this room
  const roomIdRef = useRef<string>(roomId);
  const seatAssignmentsRef = useRef<Map<string, number>>(new Map());
  if (roomIdRef.current !== roomId) {
    roomIdRef.current = roomId;
    seatAssignmentsRef.current = new Map();
  }

  const queueIds = useMemo(() => new Set(speakingQueue.map((q) => q.userId)), [speakingQueue]);

  const seats = useMemo<(LivePeerInfo | null)[]>(
    () => assignAuditoriumSeats(listeners, seatCount, seatAssignmentsRef.current),
    [listeners, seatCount]
  );

  // Detect tablet/desktop width + WebGL availability cleanly (2.5D perspective fallback on small mobile or if WebGL fails).
  // Threshold matches RoomScreen's unified-scene gate (720px) so tablets in portrait
  // and landscape BOTH use the one unified reference room — never double-rendered seats.
  const [isDesktopWidth, setIsDesktopWidth] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 720 : true
  );
  const [webglActive, setWebglActive] = useState<boolean>(() => probeWebGLSupport().supported);
  const [seatPage, setSeatPage] = useState(0);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onResize = () => setIsDesktopWidth(window.innerWidth >= 720);
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onResize);
    };
  }, []);

  const totalSeatPages = Math.max(1, Math.ceil(seats.length / SEATS_PER_3D_PAGE));
  useEffect(() => {
    if (seatPage >= totalSeatPages) setSeatPage(0);
  }, [seatPage, totalSeatPages]);

  const visible3DSeats = useMemo(() => {
    const start = seatPage * SEATS_PER_3D_PAGE;
    return seats.slice(start, start + SEATS_PER_3D_PAGE).map((peer, idx) => ({
      seatNumber: start + idx + 1,
      peer,
      waitingSpeak: peer ? queueIds.has(peer.userId) : false,
    }));
  }, [seats, seatPage, queueIds]);

  // Unified mode: keep the owner of the single full-scene canvas in sync with the current seat page.
  const onVisible3DSeatsRef = useRef(onVisible3DSeats);
  onVisible3DSeatsRef.current = onVisible3DSeats;

  // Slice into auditorium rows of 7 chairs for 2.5D fallback (matching reference 7-chair foreground row)
  const rows25D = useMemo(() => {
    const out: Array<{ startIdx: number; items: (LivePeerInfo | null)[] }> = [];
    for (let i = 0; i < seats.length; i += 7) {
      out.push({ startIdx: i, items: seats.slice(i, i + 7) });
    }
    return out;
  }, [seats]);

  const isAtCapacity = totalParticipants >= capacity;
  const use3D = isDesktopWidth && webglActive;

  // Unified mode: keep the owner of the reference-room scene in sync with the current seat page.
  useEffect(() => {
    if (layout === 'unified' && isDesktopWidth) {
      onVisible3DSeatsRef.current?.(visible3DSeats);
    }
  }, [layout, isDesktopWidth, visible3DSeats]);

  /** One seated audience member (or empty chair) as polished 2.5D markup — reused by panel + unified fallback. */
  const renderSeat25D = (peer: LivePeerInfo | null, seatNumber: number, compact = false) => {
    if (!peer) {
      return (
        <div
          key={`empty-${seatNumber}`}
          title={t.emptySeat(seatNumber)}
          aria-label={t.emptySeat(seatNumber)}
          className="group relative flex flex-col items-center select-none"
        >
          <div className={`relative flex ${compact ? 'h-[58px] w-full' : 'h-[96px] w-full flex-col items-center justify-end sm:h-[112px]'}`}>
            <div className="relative h-[52px] w-[88%] rounded-t-[15px] rounded-b-[7px] border border-[#3EF2DF]/18 bg-gradient-to-b from-[#0B363B] via-[#062226] to-[#031316] shadow-[inset_0_1px_0_rgba(127,249,235,0.18),0_8px_16px_rgba(0,0,0,0.5)] sm:h-[58px]">
              <div className="mx-auto mt-1.5 h-1.5 w-9 rounded-full bg-[#3EF2DF]/14" />
              <div className="absolute inset-x-2 bottom-1.5 flex items-center justify-center">
                <span className="rounded-md bg-[#021214]/85 px-2 py-0.5 font-mono-num text-[9.5px] font-bold text-white/40">
                  {String(seatNumber).padStart(2, '0')}
                </span>
              </div>
            </div>
          </div>
        </div>
      );
    }

    const isMe = peer.userId === myUserId;
    const personaId = peer.personaId || (isMe ? myPersonaId : undefined);
    const waitingSpeak = queueIds.has(peer.userId);
    const micOpen = micMutedPeers[peer.userId] === false;

    return (
      <button
        key={peer.userId}
        type="button"
        onClick={() => {
          if (isMe && myRole === 'listener') {
            onOpenPersonaPicker();
          } else {
            onSelectParticipant(peer);
          }
        }}
        title={`${peer.name}${isMe ? ` (${t.you})` : ''}${waitingSpeak ? ` · ${t.waitingSpeak}` : ''}`}
        className={`group relative flex flex-col items-center text-center transition-transform duration-200 hover:-translate-y-0.5 focus:outline-none ${
          isMe ? 'ring-1 ring-[#F3CF68]/60 rounded-xl bg-[#F3CF68]/[0.05]' : ''
        }`}
      >
        <div className={`relative flex ${compact ? 'h-[64px] w-full' : 'h-[96px] w-full flex-col items-center justify-end sm:h-[112px]'}`}>
          {/* Full Upper-Body Seated Human Persona clearly rising above chair back (chairless variant — the card below IS the chair) */}
          <div className={`pointer-events-none relative z-10 ${compact ? '-mb-[10px] h-[36px] w-[76px]' : '-mb-[14px] h-[52px] w-[108px] sm:h-[58px] sm:w-[118px]'}`}>
            <AuditoriumPersonaFigure
              personaId={personaId}
              fallbackUserId={peer.userId}
              showChair={false}
              className="h-full w-full drop-shadow-[0_6px_12px_rgba(0,0,0,0.65)]"
            />
          </div>

          {/* Sculpted Theater Chair Backrest + Passive Nameplate */}
          <div
            className={`relative z-20 flex ${compact ? 'h-[26px]' : 'h-[42px] w-[92%] flex-col items-center justify-center rounded-t-[15px] rounded-b-[7px] border px-1.5 shadow-[inset_0_1px_0_rgba(127,249,235,0.22),0_8px_18px_rgba(0,0,0,0.65)] sm:h-[46px]'} ${
              compact
                ? `w-[96%] items-center justify-center rounded-t-[10px] rounded-b-[5px] border px-1 shadow-[inset_0_1px_0_rgba(127,249,235,0.2),0_6px_12px_rgba(0,0,0,0.55)] ${
                    isMe
                      ? 'border-[#F3CF68]/65 bg-gradient-to-b from-[#0E3F42] via-[#07262A] to-[#031618]'
                      : 'border-[#3EF2DF]/24 bg-gradient-to-b from-[#0C393D] via-[#062326] to-[#031416]'
                  }`
                : isMe
                  ? 'border-[#F3CF68]/65 bg-gradient-to-b from-[#0E3F42] via-[#07262A] to-[#031618]'
                  : 'border-[#3EF2DF]/24 bg-gradient-to-b from-[#0C393D] via-[#062326] to-[#031416] group-hover:border-[#3EF2DF]/50'
            }`}
          >
            <div className="flex max-w-full items-center gap-1 rounded-full border border-[#3EF2DF]/25 bg-[#021417]/90 px-2 py-0.5 shadow-sm">
              {waitingSpeak ? (
                <span
                  className="grid h-4 w-4 shrink-0 place-items-center rounded-full bg-[#E5B94F]/25 text-[#F3CF68]"
                  aria-label={t.waitingSpeak}
                >
                  <Hand className="h-2.5 w-2.5" />
                </span>
              ) : micOpen ? (
                <span
                  className="grid h-4 w-4 shrink-0 place-items-center rounded-full bg-emerald-500/25 text-emerald-400"
                  aria-hidden="true"
                >
                  <Mic className="h-2.5 w-2.5" />
                </span>
              ) : (
                <span
                  className="grid h-4 w-4 shrink-0 place-items-center rounded-full bg-red-500/20 text-red-400"
                  aria-hidden="true"
                >
                  <MicOff className="h-2.5 w-2.5" />
                </span>
              )}
              <span className="truncate text-[10.5px] font-bold text-white sm:text-[11px]">
                {peer.name}
              </span>
              {isMe && (
                <span className="shrink-0 text-[9px] font-extrabold text-[#F3CF68]">
                  ({t.you})
                </span>
              )}
            </div>
          </div>
        </div>
      </button>
    );
  };

  /** UNIFIED LAYOUT: floating overlay chips (+ seamless 2.5D fallback) over the shared full-scene canvas. */
  if (layout === 'unified') {
    return (
      <>
        {!isDesktopWidth ? (
          <div className="pointer-events-none absolute inset-x-0 bottom-[8px] top-[56%] z-[12] overflow-hidden">
            <div className="pointer-events-auto flex h-full flex-col items-center justify-end gap-0.5 px-4 pb-1">
              {rows25D.slice(seatPage, seatPage + 2).map((row, rowIdx) => (
                <div
                  key={row.startIdx}
                  className={`flex w-full max-w-4xl items-end justify-center gap-1 sm:gap-2 ${
                    rowIdx === 1 ? 'scale-[0.86] opacity-90' : ''
                  }`}
                >
                  {row.items.map((peer, localIdx) => renderSeat25D(peer, row.startIdx + localIdx + 1, true))}
                </div>
              ))}
            </div>
          </div>
        ) : null}

        {/* Floating slim audience chips — never a dashboard strip */}
        <div className="pointer-events-none absolute inset-x-0 bottom-2 z-[15] flex justify-center px-4">
          <div className="pointer-events-auto flex max-w-full items-center gap-2 rounded-full border border-[#3EF2DF]/22 bg-[#02171B]/85 px-3 py-1 backdrop-blur-md">
            <span className="inline-flex shrink-0 items-center gap-1.5 text-[11px] font-bold text-[#9BD8D2]">
              <Users className="h-3 w-3 text-[#3EF2DF]" />
              <span dir="ltr" className="font-mono-num text-white/85">
                {t.seatsCount(listeners.length, capacity)}
              </span>
            </span>
            {isAtCapacity && (
              <span className="shrink-0 rounded-full border border-[#E5B94F]/45 bg-[#E5B94F]/15 px-2 py-0.5 text-[10px] font-extrabold text-[#F3CF68]">
                {t.roomFull}
              </span>
            )}
            {isDesktopWidth && totalSeatPages > 1 ? (
              <div className="flex shrink-0 items-center gap-1 border-s border-white/12 ps-2 text-[10px] font-bold text-white/85">
                <button
                  type="button"
                  disabled={seatPage === 0}
                  onClick={() => setSeatPage((p) => Math.max(0, p - 1))}
                  className="grid h-5 w-5 place-items-center rounded-full hover:bg-white/10 disabled:opacity-30"
                  aria-label="Prev seats"
                >
                  <ChevronLeft className="h-3 w-3 rtl:rotate-180" />
                </button>
                <span dir="ltr" className="px-1 font-mono-num text-[#3EF2DF]">
                  {seatPage * SEATS_PER_3D_PAGE + 1}–{Math.min(seats.length, (seatPage + 1) * SEATS_PER_3D_PAGE)}
                </span>
                <button
                  type="button"
                  disabled={seatPage >= totalSeatPages - 1}
                  onClick={() => setSeatPage((p) => Math.min(totalSeatPages - 1, p + 1))}
                  className="grid h-5 w-5 place-items-center rounded-full hover:bg-white/10 disabled:opacity-30"
                  aria-label="Next seats"
                >
                  <ChevronRight className="h-3 w-3 rtl:rotate-180" />
                </button>
              </div>
            ) : null}
            {myRole === 'listener' ? (
              <button
                type="button"
                onClick={onOpenPersonaPicker}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-[#E5B94F]/45 bg-[#063132]/90 px-2.5 py-0.5 text-[10.5px] font-extrabold text-[#F3CF68] shadow-sm transition hover:border-[#F3CF68] hover:bg-[#094345]"
              >
                <Sparkles className="h-3 w-3 text-[#3EF2DF]" />
                <span>{t.choosePersona}</span>
              </button>
            ) : null}
          </div>
        </div>
      </>
    );
  }

  return (
    <section
      aria-label={t.audience}
      className="relative overflow-hidden rounded-b-[26px] border-t border-[#3EF2DF]/30 bg-gradient-to-b from-[#05272b] via-[#03191c] to-[#021014]"
    >
      {/* Top raised stage apron & subtle header strip */}
      <div className="relative z-20 flex flex-wrap items-center justify-between gap-2 border-b border-[#3EF2DF]/15 bg-[#031d21]/92 px-3 py-2 sm:px-5">
        <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold text-[#9BD8D2]">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#3EF2DF]/30 bg-[#04282A]/90 px-2.5 py-0.5 text-[#3EF2DF]">
            <Users className="h-3 w-3" />
            <span>{t.audience}</span>
          </span>
          <span dir="ltr" className="font-mono-num text-white/85">
            {t.seatsCount(listeners.length, capacity)}
          </span>
          {isAtCapacity && (
            <span className="rounded-full border border-[#E5B94F]/45 bg-[#E5B94F]/15 px-2 py-0.5 text-[10px] font-extrabold text-[#F3CF68]">
              {t.roomFull}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          {/* Pagination pills when room capacity spans > 2 rows in 3D */}
          {use3D && totalSeatPages > 1 ? (
            <div className="flex items-center gap-1 rounded-full border border-[#3EF2DF]/22 bg-[#021417]/85 px-1.5 py-0.5 text-[10px] font-bold text-white/85">
              <button
                type="button"
                disabled={seatPage === 0}
                onClick={() => setSeatPage((p) => Math.max(0, p - 1))}
                className="grid h-5 w-5 place-items-center rounded-full hover:bg-white/10 disabled:opacity-30"
                aria-label="Prev seats"
              >
                <ChevronLeft className="h-3 w-3 rtl:rotate-180" />
              </button>
              <span dir="ltr" className="px-1 font-mono-num text-[#3EF2DF]">
                {seatPage * SEATS_PER_3D_PAGE + 1}–{Math.min(seats.length, (seatPage + 1) * SEATS_PER_3D_PAGE)}
              </span>
              <button
                type="button"
                disabled={seatPage >= totalSeatPages - 1}
                onClick={() => setSeatPage((p) => Math.min(totalSeatPages - 1, p + 1))}
                className="grid h-5 w-5 place-items-center rounded-full hover:bg-white/10 disabled:opacity-30"
                aria-label="Next seats"
              >
                <ChevronRight className="h-3 w-3 rtl:rotate-180" />
              </button>
            </div>
          ) : null}

          {myRole === 'listener' ? (
            <button
              type="button"
              onClick={onOpenPersonaPicker}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#E5B94F]/45 bg-[#063132]/90 px-3 py-1 text-[11px] font-extrabold text-[#F3CF68] shadow-sm transition hover:border-[#F3CF68] hover:bg-[#094345]"
            >
              <Sparkles className="h-3 w-3 text-[#3EF2DF]" />
              <span>{t.choosePersona}</span>
            </button>
          ) : listeners.length === 0 ? (
            <span className="hidden sm:inline text-[11px] font-medium text-white/55">{t.noListenersYet}</span>
          ) : null}
        </div>
      </div>

      {/* Interactive 3D Theater Seating Canvas (Desktop WebGL) OR Layered 2.5D Auditorium Seating (Mobile / Non-WebGL) */}
      {use3D ? (
        <Suspense
          fallback={
            <div className="df-auditorium-3d-wrap h-[250px] lg:h-[285px]" aria-hidden="true" />
          }
        >
          <LazyDeutschFlowAuditorium3D
            variant="seating-arena"
            seats={visible3DSeats}
            myUserId={myUserId}
            myRole={myRole}
            myPersonaId={myPersonaId}
            emptySeatLabel={t.emptySeat}
            youLabel={t.you}
            micMutedPeers={micMutedPeers}
            onSelectParticipant={onSelectParticipant}
            onOpenPersonaPicker={onOpenPersonaPicker}
            onWebglUnavailable={() => setWebglActive(false)}
          />
        </Suspense>
      ) : (
        <div className="relative z-10 max-h-[290px] space-y-3 overflow-y-auto px-2.5 pt-2.5 pb-3.5 sm:px-5 sm:pb-4">
          {rows25D.map((row) => (
            <div key={row.startIdx} className="relative pt-2">
              {/* Continuous Conference Desk Surface in front of this audience row */}
              <div
                aria-hidden="true"
                className="mx-auto mb-0.5 h-2.5 w-[97%] rounded-t-md border-t border-[#3EF2DF]/30 bg-gradient-to-b from-[#0C2B36] to-[#04161D] shadow-[0_6px_14px_rgba(0,0,0,0.45)]"
              />

              <div
                className={`grid gap-1.5 sm:gap-2.5 ${
                  row.items.length <= 2
                    ? 'mx-auto max-w-md grid-cols-2'
                    : row.items.length <= 4
                      ? 'mx-auto max-w-2xl grid-cols-4'
                      : 'grid-cols-3 sm:grid-cols-7'
                } ${row.startIdx === 0 ? '' : 'opacity-92 scale-[0.98]'}`}
              >
                {row.items.map((peer, localIdx) => renderSeat25D(peer, row.startIdx + localIdx + 1))}
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
};
