// DeutschFlow Virtual Auditorium — unified floating chips over the ONE reference
// room scene. The canonical 58-seat audience itself lives INSIDE the unified
// reference room (see HallAudience + auditoriumSeatMap.ts); this component only
// renders the slim status chips (live seat inventory, room-full state, my seat,
// persona/seat picker entry) — never a second seat grid, never pagination.

import React from 'react';
import { Armchair, Sparkles, Users } from 'lucide-react';
import type { LivePeerInfo, SpeakingQueueItem, SeatOccupantInfo } from '../../services/liveAudioClient';
import type { UILanguage } from '../../types/media';
import { TOTAL_SEATS } from './auditoriumSeatMap';

const T = {
  ar: {
    seatsCount: (occ: number, cap: number) => `${occ} مستمع · ${cap} مقعد`,
    hallSeats: (occ: number) => `${occ}/${TOTAL_SEATS} مقعد محجوز`,
    choosePersona: 'مقعدك وشخصيتك',
    mySeat: (n: number) => `مقعدك: ${n}`,
    you: 'أنت',
    roomFull: 'القاعة ممتلئة حسب سعة الغرفة',
    hallFull: 'كل المقاعد محجوزة',
  },
  en: {
    seatsCount: (occ: number, cap: number) => `${occ} listening · ${cap} seats`,
    hallSeats: (occ: number) => `${occ}/${TOTAL_SEATS} seats claimed`,
    choosePersona: 'Your seat & persona',
    mySeat: (n: number) => `Your seat: ${n}`,
    you: 'you',
    roomFull: 'Room capacity reached',
    hallFull: 'Hall full',
  },
  de: {
    seatsCount: (occ: number, cap: number) => `${occ} Zuhörer · ${cap} Plätze`,
    hallSeats: (occ: number) => `${occ}/${TOTAL_SEATS} Plätze belegt`,
    choosePersona: 'Dein Platz & Persona',
    mySeat: (n: number) => `Dein Platz: ${n}`,
    you: 'du',
    roomFull: 'Raumkapazität erreicht',
    hallFull: 'Saal voll',
  },
} as const;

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
  /** Authoritative 58-seat registry snapshot from the signaling hub (§5). */
  seatOccupancy?: SeatOccupantInfo[];
  onSelectParticipant: (peer: LivePeerInfo) => void;
  onOpenPersonaPicker: () => void;
  layout?: 'panel' | 'unified';
}> = ({ lang, roomCapacity, listeners, myRole, seatOccupancy = [], onOpenPersonaPicker }) => {
  const t = T[lang];
  const capacity = Math.max(2, Math.min(100, Number(roomCapacity) || 12));
  const claimed = seatOccupancy.length;
  const isAtCapacity = listeners.length >= capacity;
  const hallFull = claimed >= TOTAL_SEATS;

  return (
    <>
      {/* Floating slim audience chips — never a dashboard strip */}
      <div className="pointer-events-none absolute inset-x-0 bottom-2 z-[15] flex justify-center px-4">
        <div className="pointer-events-auto flex max-w-full items-center gap-2 rounded-full border border-[#3EF2DF]/22 bg-[#02171B]/85 px-3 py-1 backdrop-blur-md">
          <span className="inline-flex shrink-0 items-center gap-1.5 text-[11px] font-bold text-[#9BD8D2]">
            <Users className="h-3 w-3 text-[#3EF2DF]" />
            <span dir="ltr" className="font-mono-num text-white/85">
              {t.seatsCount(listeners.length, capacity)}
            </span>
          </span>
          <span
            dir="ltr"
            className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[#3EF2DF]/20 bg-[#031C20]/80 px-2 py-0.5 text-[10px] font-bold text-[#3EF2DF]"
            title={t.hallSeats(claimed)}
          >
            <Armchair className="h-3 w-3" />
            <span className="font-mono-num">{t.hallSeats(claimed)}</span>
          </span>
          {isAtCapacity && (
            <span className="shrink-0 rounded-full border border-[#E5B94F]/45 bg-[#E5B94F]/15 px-2 py-0.5 text-[10px] font-extrabold text-[#F3CF68]">
              {t.roomFull}
            </span>
          )}
          {hallFull && (
            <span className="shrink-0 rounded-full border border-[#E5B94F]/45 bg-[#E5B94F]/15 px-2 py-0.5 text-[10px] font-extrabold text-[#F3CF68]">
              {t.hallFull}
            </span>
          )}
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
};

/** Keep the room-avatar context tidy: my seat chip appears via HallAudience nameplate. */
export default AuditoriumSeatingArena;
