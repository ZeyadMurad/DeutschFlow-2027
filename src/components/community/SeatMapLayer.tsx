// DeutschFlow Virtual Auditorium — canonical SeatMapLayer.
//
// ONE shared seat-map renderer for the live room AND the seat picker (§3/§4/§6
// of the exact-reference repair prompt): same layout data, same chair asset,
// same person assets, same anchors, scale and orientation. Occupancy state is
// the only meaningful difference between the two.
//
// Per seat (one canonical SeatUnit, one anchor/transform):
//   EMPTY (live)    = the reference-matched chair + desk only; no person, no nameplate.
//   PREVIEW (picker)= that exact chair plus its bound complete seated-person
//                     asset at the row's perspective scale (miniature of the
//                     populated reference).
//   OCCUPIED        = the same chair + the bound/claimed complete seated-person
//                     asset + the live nameplate with real display name.
// Layer order mirrors the physical room: far rows first, each row's desk drawn
// in front of its own seats, nearer rows drawn over them.

import React from 'react';
import { Hand, Mic, MicOff } from 'lucide-react';
import type { LivePeerInfo, SeatOccupantInfo } from '../../services/liveAudioClient';
import { ALL_SEATS, SEAT_ROWS, personaForSeat, type SeatDef } from './auditoriumSeatMap';

const CHAIR_IMG = '/assets/illustrations/hall/chair.webp';
const PERSON_BASE = '/assets/illustrations/personas/hall-';
const PERSON_FALLBACK = 'ahmed';

/** Native pixel size of every extracted persona sprite (from Reference A). */
const ASSET_PX: Record<string, { w: number; h: number }> = {
  ahmed: { w: 158, h: 74 },
  aisha: { w: 170, h: 66 },
  ali: { w: 158, h: 72 },
  david: { w: 158, h: 74 },
  maria: { w: 158, h: 80 },
  sara: { w: 154, h: 74 },
  yusuf: { w: 151, h: 69 },
};

/** % of backdrop width per sprite pixel-width unit at row scale 1.0 (x-scale 1.513). */
const SPRITE_W_UNIT = 0.0630;
/** % of backdrop height per sprite pixel-height unit at row scale 1.0 (y-scale 1.317). */
const SPRITE_H_UNIT = 0.1098;

export function personImgSrc(personaId: string | undefined | null): string {
  const id = personaId && ASSET_PX[personaId] ? personaId : PERSON_FALLBACK;
  return `${PERSON_BASE}${id}.png`;
}

export interface SeatMapLabels {
  emptySeat: (no: number, rowLabel: string) => string;
  you: string;
  waitingSpeak: string;
  taken: string;
  seatN: (n: number) => string;
}

export interface SeatMapLayerProps {
  mode: 'live' | 'picker';
  occupancy: SeatOccupantInfo[];
  participants: LivePeerInfo[];
  myUserId: string;
  waitingSpeakUserIds: Set<string>;
  micMutedPeers: Record<string, boolean>;
  /** Picker: currently draft-selected seat id. Live: the user's held seat. */
  selectedSeatId: string | null;
  /** Live: user's currently held seat (marked subtly). */
  mySeatId: string;
  /** Live only: empty seats are claimable (listeners). */
  canClaimSeats: boolean;
  onSeatClick: (seatId: string) => void;
  onOccupiedClick: (occupant: SeatOccupantInfo, peer: LivePeerInfo | undefined) => void;
  labels: SeatMapLabels;
}

const DeskBand: React.FC<{ row: (typeof SEAT_ROWS)[number]; z: number }> = ({ row, z }) => (
  <div
    aria-hidden="true"
    className="absolute inset-x-[1.0%]"
    style={{
      top: `${row.deskEdgeY}%`,
      height: `${row.deskFaceY}%`,
      zIndex: z,
      background: `linear-gradient(to bottom, rgba(120,168,178,${0.34 * row.scale + 0.10}) 0%, rgba(30,62,72,0.55) 12%, rgba(8,24,30,0.88) 60%, rgba(2,10,14,0.94) 100%)`,
      borderRadius: `${Math.max(1, 2.6 * row.scale)}px ${Math.max(1, 2.6 * row.scale)}px 0 0`,
      boxShadow: `0 ${(2.2 * row.scale).toFixed(2)}px ${(6 * row.scale).toFixed(2)}px rgba(0,0,0,0.5)`,
    }}
  />
);

interface UnitProps {
  seat: SeatDef;
  z: number;
  mode: 'live' | 'picker';
  occupant?: SeatOccupantInfo;
  peer?: LivePeerInfo;
  myUserId: string;
  waitingSpeak: boolean;
  micOpen: boolean;
  selected: boolean;
  isMyHeldSeat: boolean;
  canClaimSeats: boolean;
  onSeatClick: (seatId: string) => void;
  onOccupiedClick: (occupant: SeatOccupantInfo, peer: LivePeerInfo | undefined) => void;
  labels: SeatMapLabels;
}

/**
 * ONE canonical SeatUnit: chair + person + nameplate share the seat's single
 * anchor/transform. Occupancy adds a person and a live label; it never changes
 * the underlying chair geometry (same asset, same coordinates, both states).
 */
const SeatUnit: React.FC<UnitProps> = ({
  seat, z, mode, occupant, peer, myUserId, waitingSpeak, micOpen, selected,
  isMyHeldSeat, canClaimSeats, onSeatClick, onOccupiedClick, labels,
}) => {
  const row = seat.row;
  const chairH = row.deskEdgeY - row.chairTopY; // % of backdrop height
  const seatW = row.chairW; // % of backdrop width
  const isPicker = mode === 'picker';
  const occ = occupant;
  const name = peer?.name || occ?.name || '';
  const isMe = occ?.userId === myUserId;
  // Persona: server-truth for occupants; deterministic binding otherwise.
  const personaId = occ?.personaId || personaForSeat(seat.seatId);
  const asset = ASSET_PX[personaId] || ASSET_PX[PERSON_FALLBACK];

  // person sprite: complete seated upper body (head to lower torso). Like the
  // reference, the body occludes the chair back's center — the chair reads as
  // side wings around the torso — and the nameplate overlays the lower torso.
  const spriteW = asset.w * SPRITE_W_UNIT * row.scale;
  const spriteH = asset.h * SPRITE_H_UNIT * row.scale;
  const spriteBottom = row.chairTopY - 0.067 * row.scale; // body ends just above the reference pill line
  const showPerson = Boolean(occ) || isPicker;
  const personTop = spriteBottom - spriteH;
  const unitH = Math.max(chairH, spriteH + 0.3);
  const unitTop = Math.min(row.chairTopY, personTop);

  const clickable = isPicker ? true : (occ ? true : canClaimSeats);

  const handleClick = () => {
    if (occ && mode === 'live') onOccupiedClick(occ, peer);
    else onSeatClick(seat.seatId);
  };

  const stateCls = selected
    ? 'ring-2 ring-[#F3CF68] bg-[#F3CF68]/10'
    : occ
      ? 'cursor-default'
      : isPicker
        ? 'cursor-pointer hover:bg-[#3EF2DF]/10'
        : canClaimSeats
          ? 'cursor-pointer group hover:bg-[#3EF2DF]/10'
          : 'cursor-default';

  return (
    <div
      className={`group absolute -translate-x-1/2 rounded-sm transition ${stateCls} ${clickable ? '' : 'pointer-events-none'}`}
      style={{
        left: `${seat.x}%`,
        top: `${showPerson ? unitTop : row.chairTopY}%`,
        width: `${seatW}%`,
        height: `${showPerson ? unitH : chairH}%`,
        zIndex: z,
      }}
    >
      <button
        type="button"
        onClick={clickable ? handleClick : undefined}
        disabled={mode === 'picker' && !!occ && occ.userId !== myUserId}
        title={
          occ
            ? `${name || labels.taken}${isMe ? ` (${labels.you})` : ''}`
            : isPicker
              ? labels.seatN(seat.globalNo)
              : canClaimSeats
                ? labels.emptySeat(seat.globalNo, String(seat.rowIndex))
                : undefined
        }
        aria-label={
          occ
            ? `${name || labels.taken}${isMe ? ` (${labels.you})` : ''}${waitingSpeak ? ` — ${labels.waitingSpeak}` : ''}`
            : labels.emptySeat(seat.globalNo, String(seat.rowIndex))
        }
        aria-pressed={selected || undefined}
        className="absolute inset-0 h-full w-full focus:outline-none"
      >
        {/* the hall's own chair — identical asset and frame in every state */}
        <img
          src={CHAIR_IMG}
          alt=""
          draggable={false}
          className="pointer-events-none absolute left-1/2 max-w-none -translate-x-1/2 select-none object-fill"
          style={{
            top: `${((row.chairTopY - unitTop) / (showPerson ? unitH : chairH)) * 100}%`,
            width: '100%',
            height: `${(chairH / (showPerson ? unitH : chairH)) * 100}%`,
            filter: occ
              ? isMe
                ? 'brightness(1.18) saturate(1.1) drop-shadow(0 0 5px rgba(243,207,104,0.4))'
                : 'brightness(0.94)'
              : undefined,
          }}
        />

        {/* complete seated person — body over the chair back, as in the reference */}
        {showPerson && (
          <img
            src={personImgSrc(personaId)}
            alt=""
            draggable={false}
            className={`pointer-events-none absolute left-1/2 max-w-none -translate-x-1/2 select-none drop-shadow-[0_3px_7px_rgba(0,0,0,0.55)] ${occ ? '' : 'opacity-95'}`}
            style={{
              top: `${((personTop - unitTop) / unitH) * 100}%`,
              width: `${(spriteW / seatW) * 100}%`,
              height: `${(spriteH / unitH) * 100}%`,
            }}
          />
        )}

        {/* live nameplate on the chair back — real display name, mic/hand state.
            The picker keeps the clean reference-miniature look: occupied seats are
            dimmed and carry the small taken-label instead of full pills. */}
        {occ && name && mode === 'live' && (
          <span
            className={`pointer-events-none absolute left-1/2 flex max-w-[96%] -translate-x-1/2 items-center gap-[0.22em] whitespace-nowrap rounded-full border px-[0.45em] font-bold shadow-[0_3px_9px_rgba(0,0,0,0.6)] ${
              isMe
                ? 'border-[#F3CF68]/75 bg-[#041B18]/92 text-[#FCE188]'
                : 'border-[#3EF2DF]/35 bg-[#021417]/88 text-white'
            }`}
            style={{
              top: `${((row.chairTopY + 0.14 * chairH - unitTop) / unitH) * 100}%`,
              fontSize: `clamp(7px, ${0.62 * row.scale}vw, ${13 * Math.max(0.55, row.scale)}px)`,
              padding: '0.08em 0.45em',
              opacity: row.scale < 0.5 ? 0.85 : 1,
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
        )}

        {/* picker: reserved/occupied marker + my-seat dot */}
        {isPicker && occ && occ.userId !== myUserId && (
          <span className="pointer-events-none absolute inset-x-0 bottom-0 mx-auto w-max max-w-full truncate rounded-full bg-black/70 px-1 text-[8px] font-bold text-white/85">
            {name || labels.taken}
          </span>
        )}
        {(isPicker ? isMyHeldSeat : isMyHeldSeat) && (
          <span className="pointer-events-none absolute -top-1 left-1/2 h-1.5 w-1.5 -translate-x-1/2 rounded-full bg-[#F3CF68] shadow" />
        )}
      </button>
    </div>
  );
};

/**
 * The complete auditorium seat map — every row, every seat, one renderer for
 * the live room and the picker. Coordinates are percentages of the 2400x1200
 * backdrop space, so the same map fills the live room and scales fit-to-map
 * inside the picker without any geometry change.
 */
export const SeatMapLayer: React.FC<SeatMapLayerProps> = ({
  mode,
  occupancy,
  participants,
  myUserId,
  waitingSpeakUserIds,
  micMutedPeers,
  selectedSeatId,
  mySeatId,
  canClaimSeats,
  onSeatClick,
  onOccupiedClick,
  labels,
}) => {
  const occMap = React.useMemo(() => {
    const m = new Map<string, SeatOccupantInfo>();
    for (const o of occupancy) {
      if (o?.seatId && o.userId) m.set(o.seatId, o);
    }
    return m;
  }, [occupancy]);

  const peerMap = React.useMemo(() => {
    const m = new Map<string, LivePeerInfo>();
    for (const p of participants) m.set(p.userId, p);
    return m;
  }, [participants]);

  return (
    <div className="pointer-events-none absolute inset-0" aria-label="audience-seat-map">
      <div className={`pointer-events-auto absolute inset-0 ${mode === 'picker' ? '' : ''}`}>
        {/* far rows first, near rows over them — physical occlusion */}
        {[...SEAT_ROWS].reverse().map((row) => {
          const rowIdx = SEAT_ROWS.indexOf(row);
          const deskZ = 12 + (4 - rowIdx) * 14;
          return (
            <React.Fragment key={row.id}>
              <DeskBand row={row} z={deskZ} />
              {ALL_SEATS.filter((s) => s.rowId === row.id).map((s) => {
                const occ = occMap.get(s.seatId);
                const peer = occ ? peerMap.get(occ.userId) : undefined;
                return (
                  <SeatUnit
                    key={s.seatId}
                    seat={s}
                    z={deskZ - 1}
                    mode={mode}
                    occupant={occ}
                    peer={peer}
                    myUserId={myUserId}
                    waitingSpeak={occ ? waitingSpeakUserIds.has(occ.userId) : false}
                    micOpen={occ ? micMutedPeers[occ.userId] === false : false}
                    selected={selectedSeatId === s.seatId}
                    isMyHeldSeat={mySeatId === s.seatId}
                    canClaimSeats={canClaimSeats}
                    onSeatClick={onSeatClick}
                    onOccupiedClick={onOccupiedClick}
                    labels={labels}
                  />
                );
              })}
            </React.Fragment>
          );
        })}
      </div>
    </div>
  );
};

export default SeatMapLayer;
