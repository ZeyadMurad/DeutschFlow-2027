// DeutschFlow Virtual Auditorium — Foreground Audience Seating Arena.
// Generates dynamic auditorium seats directly from room.capacity (no second
// capacity setting), displays back-facing illustrated personas seated in
// ergonomic dark-teal theater chairs with clear nameplates & passive status,
// and remembers seat assignments across listener <-> speaker transitions.

import React, { useMemo, useRef } from 'react';
import { Hand, MicOff, Sparkles, Users } from 'lucide-react';
import type { LivePeerInfo, SpeakingQueueItem } from '../../services/liveAudioClient';
import type { UILanguage } from '../../types/media';
import { AuditoriumPersonaFigure } from './AuditoriumPersonas';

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
  onSelectParticipant: (peer: LivePeerInfo) => void;
  onOpenPersonaPicker: () => void;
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
  onSelectParticipant,
  onOpenPersonaPicker,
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

  // Slice into auditorium rows of 7 chairs matching the 7-chair foreground row of the reference image
  const rows = useMemo(() => {
    const out: Array<{ startIdx: number; items: (LivePeerInfo | null)[] }> = [];
    for (let i = 0; i < seats.length; i += 7) {
      out.push({ startIdx: i, items: seats.slice(i, i + 7) });
    }
    return out;
  }, [seats]);

  const isAtCapacity = totalParticipants >= capacity;

  return (
    <section
      aria-label={t.audience}
      className="relative overflow-hidden rounded-b-[26px] border-t border-[#3EF2DF]/25 bg-gradient-to-b from-[#042325] via-[#03191B] to-[#021114] px-2.5 pt-2.5 pb-3 sm:px-5 sm:pb-4"
    >
      {/* Luminous cyan stage-apron floor highlight & subtle warm footlight */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-14 bg-[radial-gradient(ellipse_at_50%_0%,rgba(62,242,223,0.16),transparent_72%)]"
      />

      {/* Subtle header bar showing authoritative room capacity + listener persona button */}
      <div className="relative z-10 mb-2 flex flex-wrap items-center justify-between gap-2 px-1">
        <div className="flex items-center gap-2 text-[11px] font-bold text-[#9BD8D2]">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#3EF2DF]/25 bg-[#04282A]/85 px-2.5 py-0.5 text-[#3EF2DF]">
            <Users className="h-3 w-3" />
            <span>{t.audience}</span>
          </span>
          <span className="font-mono-num text-white/80">
            {t.seatsCount(listeners.length, capacity)}
          </span>
          {isAtCapacity && (
            <span className="rounded-full border border-[#E5B94F]/40 bg-[#E5B94F]/15 px-2 py-0.5 text-[10px] font-extrabold text-[#F3CF68]">
              {t.roomFull}
            </span>
          )}
        </div>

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
          <span className="text-[11px] font-medium text-white/50">{t.noListenersYet}</span>
        ) : null}
      </div>

      {/* Perspective Seating Rows (Front Row up to 7 prominent seats, additional capacity rows scrollable) */}
      <div className="relative z-10 max-h-[250px] space-y-2.5 overflow-y-auto px-0.5 pb-1 sm:max-h-[280px]">
        {rows.map((row, rowIdx) => {
          const isFront = rowIdx === 0;
          return (
            <div
              key={row.startIdx}
              className={`grid gap-1.5 sm:gap-2.5 ${
                row.items.length <= 2
                  ? 'mx-auto max-w-md grid-cols-2'
                  : row.items.length <= 4
                    ? 'mx-auto max-w-2xl grid-cols-4'
                    : 'grid-cols-4 sm:grid-cols-7'
              } ${isFront ? '' : 'opacity-90 scale-[0.98]'}`}
            >
              {row.items.map((peer, localIdx) => {
                const seatNumber = row.startIdx + localIdx + 1;
                if (!peer) {
                  // Empty sculpted theater chair matching the reference
                  return (
                    <div
                      key={`empty-${seatNumber}`}
                      title={t.emptySeat(seatNumber)}
                      aria-label={t.emptySeat(seatNumber)}
                      className="group relative flex flex-col items-center select-none"
                    >
                      <div className="relative flex h-[78px] w-full flex-col items-center justify-end sm:h-[92px]">
                        {/* Theater Chair Backrest & Headrest */}
                        <div className="relative h-[52px] w-[88%] rounded-t-[14px] rounded-b-[6px] border border-[#3EF2DF]/15 bg-gradient-to-b from-[#0B3538] via-[#062225] to-[#031315] shadow-[inset_0_1px_0_rgba(127,249,235,0.16),0_6px_14px_rgba(0,0,0,0.45)] sm:h-[60px]">
                          {/* Subtle ergonomic cushion seam */}
                          <div className="mx-auto mt-1.5 h-1.5 w-8 rounded-full bg-[#3EF2DF]/10" />
                          <div className="absolute inset-x-2 bottom-1.5 flex items-center justify-center">
                            <span className="rounded-md bg-[#021214]/80 px-2 py-0.5 font-mono-num text-[9.5px] font-bold text-white/35">
                              {String(seatNumber).padStart(2, '0')}
                            </span>
                          </div>
                        </div>
                        {/* Subtle desk / row edge line */}
                        <div className="h-1.5 w-full rounded-b-lg bg-gradient-to-b from-[#07262A] to-[#031315] border-t border-[#3EF2DF]/10" />
                      </div>
                    </div>
                  );
                }

                const isMe = peer.userId === myUserId;
                const personaId = peer.personaId || (isMe ? myPersonaId : undefined);
                const waitingSpeak = queueIds.has(peer.userId);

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
                      isMe ? 'ring-1 ring-[#F3CF68]/55 rounded-xl bg-[#F3CF68]/[0.04]' : ''
                    }`}
                  >
                    <div className="relative flex h-[78px] w-full flex-col items-center justify-end sm:h-[92px]">
                      {/* Back-facing realistic human persona seated in chair */}
                      <div className="pointer-events-none relative z-10 -mb-[38px] h-[68px] w-[78px] sm:-mb-[44px] sm:h-[78px] sm:w-[90px]">
                        <AuditoriumPersonaFigure
                          personaId={personaId}
                          fallbackUserId={peer.userId}
                          className="h-full w-full drop-shadow-[0_6px_12px_rgba(0,0,0,0.65)]"
                        />
                      </div>

                      {/* Dark Teal Theater Chair Backrest + Passive Nameplate Pill */}
                      <div
                        className={`relative z-20 flex h-[44px] w-[92%] flex-col items-center justify-center rounded-t-[14px] rounded-b-[6px] border px-1.5 shadow-[inset_0_1px_0_rgba(127,249,235,0.22),0_8px_18px_rgba(0,0,0,0.6)] sm:h-[48px] ${
                          isMe
                            ? 'border-[#F3CF68]/60 bg-gradient-to-b from-[#0E3F42] via-[#07262A] to-[#031618]'
                            : 'border-[#3EF2DF]/22 bg-gradient-to-b from-[#0C393D] via-[#062326] to-[#031416] group-hover:border-[#3EF2DF]/45'
                        }`}
                      >
                        {/* Chair-back nameplate matching reference (`Ahmed`, `Aisha`, `David`, ...) */}
                        <div className="flex max-w-full items-center gap-1 rounded-full border border-[#3EF2DF]/20 bg-[#021417]/88 px-2 py-0.5 shadow-sm">
                          {waitingSpeak ? (
                            <span
                              className="grid h-4 w-4 shrink-0 place-items-center rounded-full bg-[#E5B94F]/25 text-[#F3CF68]"
                              aria-label={t.waitingSpeak}
                            >
                              <Hand className="h-2.5 w-2.5" />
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

                      {/* Subtle chair desk rim */}
                      <div className="relative z-20 h-1.5 w-full rounded-b-lg border-t border-[#3EF2DF]/15 bg-[#031517]" />
                    </div>
                  </button>
                );
              })}
            </div>
          );
        })}
      </div>
    </section>
  );
};
