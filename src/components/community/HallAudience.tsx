// DeutschFlow Virtual Auditorium — canonical hall audience (§3b/§4 of the
// audience & seating prompt).
//
// ONE canonical seat layout (58 seats / 4 rows from auditoriumSeatMap.ts) with
// two mutually exclusive states per seat:
//   EMPTY    = the hall's own chair + desk (from the reference room render) with
//              a quiet seat-number tag; clickable so a listener can claim it.
//   OCCUPIED = the very same chair + desk plus the aligned seated-person asset
//              (reference-native head+shoulder unit) and a live nameplate on the
//              chair back with mic/hand state.
// Layer order mirrors the physical room: far rows first, each row's desk in
// front of its own chairs, nearer rows drawn over them — believable occlusion
// without ever covering a face or the stage display.

import React, { useMemo } from 'react';
import { Hand, Mic, MicOff } from 'lucide-react';
import type { LivePeerInfo, SeatOccupantInfo } from '../../services/liveAudioClient';
import { ALL_SEATS, SEAT_ROWS, type SeatDef } from './auditoriumSeatMap';

const CHAIR_IMG = '/assets/illustrations/hall/chair.webp';
const PERSON_BASE = '/assets/illustrations/personas/hall-';
const PERSON_FALLBACK = 'ahmed';
const KNOWN_PERSONAS = ['ahmed', 'aisha', 'david', 'maria', 'ali', 'sara', 'yusuf'];

export interface HallAudienceLabels {
  emptySeat: (no: number, rowLabel: string) => string;
  you: string;
  waitingSpeak: string;
  claimHint: string;
}

/** Seated-person image with deterministic reference-native fallback. */
const PersonImg: React.FC<{ personaId: string; alt?: string; className?: string; style?: React.CSSProperties }> = ({
  personaId,
  className,
  style,
}) => {
  const id = KNOWN_PERSONAS.includes(personaId) ? personaId : PERSON_FALLBACK;
  return (
    <img
      src={`${PERSON_BASE}${id}.png`}
      alt=""
      draggable={false}
      className={className}
      style={style}
      onError={(e) => {
        const img = e.currentTarget;
        if (!img.src.endsWith(`${PERSON_FALLBACK}.png`)) img.src = `${PERSON_BASE}${PERSON_FALLBACK}.png`;
        else img.style.display = 'none';
      }}
    />
  );
};

export const HallAudience: React.FC<{
  occupancy: SeatOccupantInfo[];
  participants: LivePeerInfo[];
  myUserId: string;
  myPersonaId: string;
  micMutedPeers: Record<string, boolean>;
  waitingSpeakUserIds: Set<string>;
  labels: HallAudienceLabels;
  onSelectParticipant: (peer: LivePeerInfo) => void;
  onOpenPersonaPicker: () => void;
  /** Empty-seat click (listener seat claiming). No-op for speakers/host. */
  onEmptySeatClick: (seatId: string) => void;
  /** Listener seats are claimable; speakers/host never sit. */
  canClaimSeats: boolean;
  mySeatId: string;
}> = ({
  occupancy,
  participants,
  myUserId,
  myPersonaId,
  micMutedPeers,
  waitingSpeakUserIds,
  labels,
  onSelectParticipant,
  onOpenPersonaPicker,
  onEmptySeatClick,
  canClaimSeats,
  mySeatId,
}) => {
  // seatId -> occupant (server authority) + participant index for live state.
  const occMap = useMemo(() => {
    const m = new Map<string, SeatOccupantInfo>();
    for (const o of occupancy) {
      if (o?.seatId && o.userId) m.set(o.seatId, o);
    }
    return m;
  }, [occupancy]);

  const peerMap = useMemo(() => {
    const m = new Map<string, LivePeerInfo>();
    for (const p of participants) m.set(p.userId, p);
    return m;
  }, [participants]);

  const seatView = (seat: SeatDef, zIndex: number) => {
    const row = seat.row;
    const occ = occMap.get(seat.seatId);
    const peer = occ ? peerMap.get(occ.userId) : undefined;
    // Occupancy is server truth; a snapshot reference to a gone peer still
    // renders from the snapshot until presence confirms the leave.
    const name = peer?.name || occ?.name || '';
    const isMe = occ?.userId === myUserId;
    const personaId = occ?.personaId || (isMe ? myPersonaId : '') || PERSON_FALLBACK;
    const waitingSpeak = occ ? waitingSpeakUserIds.has(occ.userId) : false;
    const micOpen = occ ? micMutedPeers[occ.userId] === false : false;

    const chairH = row.deskEdgeY - row.chairTopY; // % of image height
    const seatW = 6.4 * row.scale; // % of image width — chair back width incl. air
    const pillH = 2.6 * row.scale;

    if (!occ || !name) {
      // ---------------- EMPTY = chair + desk only (never fake people) ----------------
      const isMyOldSeat = seat.seatId === mySeatId;
      return (
        <button
          key={seat.seatId}
          type="button"
          disabled={!canClaimSeats}
          onClick={() => onEmptySeatClick(seat.seatId)}
          title={canClaimSeats ? labels.emptySeat(seat.globalNo, String(seat.rowIndex)) : undefined}
          aria-label={labels.emptySeat(seat.globalNo, String(seat.rowIndex))}
          aria-current={isMyOldSeat || undefined}
          className={`group absolute -translate-x-1/2 focus:outline-none ${canClaimSeats ? 'cursor-pointer' : 'cursor-default'}`}
          style={{ left: `${seat.x}%`, top: `${row.chairTopY}%`, width: `${seatW}%`, height: `${chairH}%`, zIndex }}
        >
          <img
            src={CHAIR_IMG}
            alt=""
            draggable={false}
            className="h-full w-full select-none object-fill opacity-95 transition duration-200 group-hover:opacity-100"
            style={{ filter: 'brightness(1.02)' }}
          />
          {/* quiet seat number — the empty room still reads as an inventory */}
          <span
            className={`absolute left-1/2 -translate-x-1/2 rounded-full font-bold shadow-none transition-all duration-200 ${
              isMyOldSeat
                ? 'bg-[#021417]/75 text-[#F3CF68]/85'
                : 'bg-[#021417]/0 text-[#9BD8D2]/0 group-hover:bg-[#021417]/80 group-hover:text-[#9BD8D2]/80'
            } group-hover:shadow-sm`}
            style={{ top: `${(row.pillY - row.chairTopY) / chairH * 100}%`, fontSize: 'clamp(7px, 0.55vw, 12px)', padding: '0.1em 0.5em' }}
          >
            {seat.globalNo}
          </span>
          {canClaimSeats && (
            <span className="pointer-events-none absolute inset-x-0 top-[12%] mx-auto hidden h-[3px] w-[70%] rounded-full bg-[#3EF2DF]/50 group-hover:block" />
          )}
        </button>
      );
    }

    // ---------------- OCCUPIED = same chair + seated person + live nameplate ----------------
    const personH = row.personH; // % of image height (visible reference proportion)
    const sink = row.sink; // % sunk behind the chair back
    const personTop = row.chairTopY + sink - personH;
    return (
      <div
        key={seat.seatId}
        className="absolute -translate-x-1/2"
        style={{ left: `${seat.x}%`, top: `${personTop}%`, width: `${seatW * 1.42}%`, height: `${personH + chairH}%`, zIndex }}
      >
        {/* seated person behind the chair back (body sinks naturally into it) */}
        <button
          type="button"
          onClick={() => {
            if (peer && !isMe) onSelectParticipant(peer);
            else if (isMe) onOpenPersonaPicker();
          }}
          title={peer?.name ? `${peer.name}${isMe ? ` (${labels.you})` : ''}` : name}
          aria-label={`${name}${isMe ? ` (${labels.you})` : ''}${waitingSpeak ? ` — ${labels.waitingSpeak}` : ''}`}
          className="absolute left-1/2 top-0 h-full w-full -translate-x-1/2 cursor-pointer focus:outline-none"
        >
          <PersonImg
            personaId={personaId}
            className="pointer-events-none absolute left-1/2 w-[74%] max-w-none -translate-x-1/2 select-none drop-shadow-[0_3px_7px_rgba(0,0,0,0.5)]"
            style={{ top: 0, height: `${(personH / (personH + chairH)) * 100}%` }}
          />
        </button>

        {/* the hall's own chair over the body + live nameplate on the chair back */}
        <button
          type="button"
          onClick={() => {
            if (peer && !isMe) onSelectParticipant(peer);
            else if (isMe) onOpenPersonaPicker();
          }}
          title={peer?.name ? `${peer.name}${isMe ? ` (${labels.you})` : ''}` : name}
          className="absolute left-1/2 -translate-x-1/2 cursor-pointer focus:outline-none"
          style={{
            top: `${(personH - sink) / (personH + chairH) * 100}%`,
            width: `${(seatW / (seatW * 1.42)) * 100}%`,
            height: `${(chairH / (personH + chairH)) * 100}%`,
          }}
        >
          <img
            src={CHAIR_IMG}
            alt=""
            draggable={false}
            className="h-full w-full select-none object-fill"
            style={
              isMe
                ? { filter: 'brightness(1.22) saturate(1.12) drop-shadow(0 0 5px rgba(243,207,104,0.45))' }
                : undefined
            }
          />
          {/* live nameplate — real display name, mic/hand state, never an X icon */}
          <span
            className={`absolute left-1/2 flex max-w-[96%] -translate-x-1/2 items-center gap-[0.22em] whitespace-nowrap rounded-full border px-[0.5em] py-[0.08em] font-bold shadow-[0_3px_9px_rgba(0,0,0,0.6)] ${
              isMe
                ? 'border-[#F3CF68]/75 bg-[#041B18]/92 text-[#FCE188]'
                : 'border-[#3EF2DF]/35 bg-[#021417]/88 text-white'
            }`}
            style={{
              top: `${((row.pillY - (row.chairTopY)) / chairH) * 100}%`,
              fontSize: 'clamp(8px, 0.62vw, 13px)',
              height: `${(pillH / chairH) * 100}%`,
            }}
          >
            {waitingSpeak ? (
              <Hand className="h-[1.05em] w-[1.05em] shrink-0 text-[#F3CF68]" aria-label={labels.waitingSpeak} />
            ) : micOpen ? (
              <Mic className="h-[1.05em] w-[1.05em] shrink-0 text-emerald-400" aria-hidden="true" />
            ) : (
              <MicOff className="h-[1.05em] w-[1.05em] shrink-0 text-red-400" aria-hidden="true" />
            )}
            <span className="truncate">{name}</span>
            {isMe && <span className="shrink-0 text-[0.8em] font-extrabold">({labels.you})</span>}
          </span>
        </button>
      </div>
    );
  };

  return (
    <div className="pointer-events-none absolute inset-0" aria-label="audience-hall">
      <div className="pointer-events-auto absolute inset-0">
        {/* far rows first, near rows over them — physical occlusion */}
        {[...SEAT_ROWS].reverse().map((row) => (
          <React.Fragment key={row.id}>
            {/* continuous desk face in front of this row */}
            <div
              aria-hidden="true"
              className="absolute inset-x-[1.2%]"
              style={{
                top: `${row.deskEdgeY}%`,
                height: `${row.deskFaceY}%`,
                zIndex: 12 + (4 - SEAT_ROWS.indexOf(row)) * 12,
                background: `linear-gradient(to bottom, rgba(86,140,150,${0.5 * row.scale + 0.16}) 0%, rgba(28,58,68,0.55) 14%, rgba(6,20,26,0.85) 72%, rgba(2,10,14,0.9) 100%)`,
                borderRadius: `${2.4 * row.scale}px ${2.4 * row.scale}px 0 0`,
                boxShadow: `0 ${(2.5 * row.scale).toFixed(2)}px ${(7 * row.scale).toFixed(2)}px rgba(0,0,0,0.5)`,
              }}
            />
            {ALL_SEATS.filter((s) => s.rowId === row.id).map((s) =>
              seatView(s, 11 + (4 - SEAT_ROWS.indexOf(row)) * 12)
            )}
          </React.Fragment>
        ))}
      </div>
    </div>
  );
};

export default HallAudience;
