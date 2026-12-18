// DeutschFlow Virtual Auditorium — ReferenceRoomScene.
// The supplied auditorium reference image IS the physical room: a photorealistic
// backdrop (empty chairs, desks, walls, ceiling light coves, glowing giant screen
// frame, plants, Berlin window) with the LIVE room anchored onto it:
// - The stage display content (screen share / presentation / whiteboard / speaker
//   stage) is anchored exactly over the image's giant screen surface.
// - Every listening participant is a seated persona rising behind the matching
//   chair back with a live nameplate (name + mic/hand state). Empty seats are the
//   image's empty chairs — never fake names, never X icons.
// Cover-fit math keeps all anchors glued to image features at any viewport size.
// Owns ZERO room state, WebRTC tracks, permissions, recording, or controls.

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Hand, Mic, MicOff } from 'lucide-react';
import type { LivePeerInfo } from '../../services/liveAudioClient';
import { resolvePersona } from './AuditoriumPersonas';

const ROOM_IMG = '/assets/illustrations/auditorium-room-empty.webp';
/** Reference render is 1440x720 (2:1). The deployed asset is the 2400x1200 sharpened upscale. */
const IMAGE_ASPECT = 2;
const IMAGE_W = 2400;
const IMAGE_H = 1200;

/** Screen surface of the giant display, measured on the cleaned reference (percent of image). */
const SCREEN = { left: 16.6, top: 9.6, width: 69.0, height: 50.6 };

/**
 * Occupied-seat span across the image (percent of image width). Outermost front-row
 * figures span x 3.3% … 97.2% (center ± figure half-width). Keeping this span inside
 * the viewport guarantees every seat (and its nameplate) stays visible.
 */
const SEAT_SPAN = { left: 3.3, right: 97.2 };

/**
 * Smart fit scale for the 2:1 room image inside the available area:
 * - Cover (max of width/height fit) whenever it does not clip the interactive content.
 * - Otherwise capped so the occupied seat span never leaves the viewport. On tall /
 *   portrait containers this letterboxes the room top & bottom (filled with ambient
 *   glow) instead of cropping the giant screen or the audience seats — the room keeps
 *   the exact desktop composition on tablets in every orientation.
 */
function computeFitScale(areaW: number, areaH: number): number {
  const coverScale = Math.max(areaW / IMAGE_ASPECT, areaH);
  const seatSafeScale = areaW / ((SEAT_SPAN.right - SEAT_SPAN.left) / 100 * IMAGE_ASPECT);
  return Math.min(coverScale, seatSafeScale);
}

/** Reference audience figures extracted from the reference hall render (person cutouts). */
const PERSONA_SCALE = 1.83;
const PERSONA_DIMS: Record<string, { w: number; h: number }> = {
  ahmed: { w: 124, h: 130 },
  aisha: { w: 120, h: 130 },
  david: { w: 146, h: 130 },
  maria: { w: 160, h: 138 },
  ali: { w: 137, h: 124 },
  sara: { w: 125, h: 124 },
  yusuf: { w: 141, h: 126 },
};

/** Seated figure image with deterministic persona fallback (persona → ahmed → hidden). */
const PersonaFigureImg: React.FC<{ personaId: string; className?: string; style?: React.CSSProperties }> = ({
  personaId,
  className,
  style,
}) => {
  const [src, setSrc] = useState(`/assets/illustrations/personas/person-${personaId}.png`);
  const [failed, setFailed] = useState(false);
  if (failed) return null;
  return (
    <img
      src={src}
      alt=""
      draggable={false}
      className={className}
      style={style}
      onError={() => {
        if (!src.endsWith('person-ahmed.png')) setSrc('/assets/illustrations/personas/person-ahmed.png');
        else setFailed(true);
      }}
    />
  );
};

interface SeatAnchor {
  /** horizontal center of the seat (chair + persona), percent of image width */
  x: number;
  /** torso bottom line — where the chair back occludes the seated person, percent of image height */
  torsoBottom: number;
  /** top of the nameplate chip (chair-back line), percent of image height */
  labelTop: number;
  /** relative size multiplier for this row (front row is bigger) */
  size: number;
}

/** Page 1 (seats 1-7): front row chairs behind the foreground desk. */
const FRONT_ROW: SeatAnchor[] = [
  { x: 8.5, torsoBottom: 75.8, labelTop: 78.6, size: 1 },
  { x: 22.5, torsoBottom: 75.6, labelTop: 78.0, size: 1 },
  { x: 36.5, torsoBottom: 75.4, labelTop: 77.7, size: 1 },
  { x: 50.5, torsoBottom: 75.4, labelTop: 77.7, size: 1 },
  { x: 64.5, torsoBottom: 75.6, labelTop: 78.0, size: 1 },
  { x: 78.5, torsoBottom: 75.6, labelTop: 78.0, size: 1 },
  { x: 92, torsoBottom: 75.8, labelTop: 78.6, size: 1 },
];

/** Page 2 (seats 8-14): mid row chairs behind the riser desk (smaller, deeper). */
const MID_ROW: SeatAnchor[] = [
  { x: 16, torsoBottom: 65.1, labelTop: 71.9, size: 0.78 },
  { x: 27, torsoBottom: 64.8, labelTop: 71.2, size: 0.78 },
  { x: 38, torsoBottom: 64.6, labelTop: 70.9, size: 0.78 },
  { x: 49.5, torsoBottom: 64.6, labelTop: 70.9, size: 0.78 },
  { x: 61, torsoBottom: 64.8, labelTop: 71.2, size: 0.78 },
  { x: 72, torsoBottom: 64.8, labelTop: 71.2, size: 0.78 },
  { x: 83, torsoBottom: 65.1, labelTop: 71.9, size: 0.78 },
];

export interface ReferenceSeatSlot {
  seatNumber: number;
  peer: LivePeerInfo | null;
  waitingSpeak: boolean;
}

export const ReferenceAuditoriumScene: React.FC<{
  seats: ReferenceSeatSlot[];
  myUserId: string;
  myPersonaId: string;
  micMutedPeers: Record<string, boolean>;
  onSelectParticipant: (peer: LivePeerInfo) => void;
  onOpenPersonaPicker: () => void;
  youLabel: string;
  emptySeatLabel: (n: number) => string;
  /** Pixel rect of the giant screen surface in room-area coordinates (for the floating display wall). */
  onScreenRect?: (rect: { left: number; top: number; width: number; height: number } | null) => void;
}> = ({
  seats,
  myUserId,
  myPersonaId,
  micMutedPeers,
  onSelectParticipant,
  onOpenPersonaPicker,
  youLabel,
  emptySeatLabel,
  onScreenRect,
}) => {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ w: 0, h: 0, left: 0, top: 0 });

  // Smart-fit the 2:1 reference room into the available area (cover on landscape
  // desktops; seat-safe capped fit with ambient letterbox on portrait/tablet sizes),
  // keeping every percentage anchor glued to the image's physical features.
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const compute = () => {
      const r = el.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) return;
      const scale = computeFitScale(r.width, r.height);
      const w = scale * IMAGE_ASPECT;
      const h = scale;
      setBox({ w, h, left: (r.width - w) / 2, top: (r.height - h) / 2 });
      onScreenRect?.({
        left: (r.width - w) / 2 + (SCREEN.left / 100) * w,
        top: (r.height - h) / 2 + (SCREEN.top / 100) * h,
        width: (SCREEN.width / 100) * w,
        height: (SCREEN.height / 100) * h,
      });
    };
    compute();
    const ro = new ResizeObserver(compute);
    ro.observe(el);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const frontSeats = useMemo(() => seats.slice(0, 7), [seats]);
  const midSeats = useMemo(() => seats.slice(7, 14), [seats]);

  const renderSeated = (slot: ReferenceSeatSlot | undefined, anchor: SeatAnchor, key: string) => {
    if (!slot) return null;
    const { peer, waitingSpeak, seatNumber } = slot;
    if (!peer) {
      // Empty seat = the image's own empty chair; keep a quiet a11y target.
      return (
        <div
          key={`empty-${key}`}
          className="absolute -translate-x-1/2"
          style={{ left: `${anchor.x}%`, top: `${anchor.labelTop}%`, width: `${9.6 * anchor.size}%`, height: `${3.6 * anchor.size}%` }}
          role="img"
          aria-label={emptySeatLabel(seatNumber)}
        />
      );
    }
    const isMe = peer.userId === myUserId;
    const persona = resolvePersona(peer.personaId || (isMe ? myPersonaId : null), peer.userId);
    const micOpen = micMutedPeers[peer.userId] === false;
    // Button spans from above the seated figure down past the nameplate; children are
    // positioned in percent of THIS button, which itself is a percent of the room box.
    const dims = PERSONA_DIMS[persona.id] ?? PERSONA_DIMS.ahmed;
    const figWpx = dims.w * PERSONA_SCALE * anchor.size;
    const figWpct = (figWpx / IMAGE_W) * 100;
    const figHpct = ((figWpx * dims.h) / dims.w / IMAGE_H) * 100;
    const chipH = 4.4 * anchor.size;
    const btnTop = anchor.torsoBottom - figHpct;
    const btnH = anchor.labelTop + chipH - btnTop;
    const figBottomPct = (chipH / btnH) * 100;
    const chipTopPct = ((anchor.labelTop - btnTop) / btnH) * 100;
    return (
      <button
        key={peer.userId}
        type="button"
        onClick={() => {
          if (isMe) onOpenPersonaPicker();
          else onSelectParticipant(peer);
        }}
        title={`${peer.name}${isMe ? ` (${youLabel})` : ''}`}
        className="group absolute -translate-x-1/2 text-center focus:outline-none"
        style={{ left: `${anchor.x}%`, top: `${btnTop}%`, width: `${figWpct}%`, height: `${btnH}%` }}
      >
        {/* Seated reference persona sinking into the room's own chair */}
        <PersonaFigureImg
          personaId={persona.id}
          className="pointer-events-none absolute left-1/2 w-full -translate-x-1/2 select-none drop-shadow-[0_5px_10px_rgba(0,0,0,0.7)]"
          style={{ bottom: `${figBottomPct}%` }}
        />
        {/* Live nameplate on the chair back (never an X, never a floating icon) */}
        <div
          className="absolute left-1/2 -translate-x-1/2 whitespace-nowrap"
          style={{ top: `${chipTopPct}%` }}
        >
          <span
            className={`inline-flex max-w-full items-center gap-[0.25em] rounded-full border px-[0.7em] py-[0.16em] font-bold shadow-[0_4px_12px_rgba(0,0,0,0.6)] ${
              isMe
                ? 'border-[#F3CF68]/70 bg-[#041B18]/92 text-[#FCE188]'
                : 'border-[#3EF2DF]/35 bg-[#021417]/88 text-white group-hover:border-[#3EF2DF]/70'
            }`}
            style={{ fontSize: `clamp(10px, ${0.62 * anchor.size}vw, 15px)` }}
          >
            {waitingSpeak ? (
              <Hand className="h-[1em] w-[1em] shrink-0 text-[#F3CF68]" aria-label="requesting to speak" />
            ) : micOpen ? (
              <Mic className="h-[1em] w-[1em] shrink-0 text-emerald-400" aria-hidden="true" />
            ) : (
              <MicOff className="h-[1em] w-[1em] shrink-0 text-red-400" aria-hidden="true" />
            )}
            <span className="truncate">{peer.name}</span>
            {isMe ? <span className="shrink-0 text-[0.82em] font-extrabold">({youLabel})</span> : null}
          </span>
        </div>
      </button>
    );
  };

  const scale = box.w ? box.w / 1440 : 1;
  // When the smart fit letterboxes the room (portrait/tablet), the gaps above and
  // below the image are filled with ambient ceiling/floor glow so the composition
  // looks intentional instead of cropped.
  const letterboxGap = Math.max(0, box.top);

  return (
    <div ref={wrapRef} className="absolute inset-0 overflow-hidden bg-[#010B0F]">
      {/* Ambient letterbox fills (visible only when the room is height-capped) */}
      {letterboxGap > 4 ? (
        <>
          <div
            className="pointer-events-none absolute inset-x-0 top-0"
            style={{
              height: letterboxGap,
              background:
                'linear-gradient(to bottom, rgba(4,37,43,0.85), rgba(2,20,24,0.45) 55%, rgba(1,11,15,0.1))',
            }}
          >
            <div
              className="absolute left-1/2 top-1 h-[86%] w-[46%] -translate-x-1/2 rounded-full blur-2xl"
              style={{ background: 'radial-gradient(ellipse, rgba(62,242,223,0.13), transparent 68%)' }}
            />
          </div>
          <div
            className="pointer-events-none absolute inset-x-0 bottom-0"
            style={{
              height: letterboxGap,
              background:
                'linear-gradient(to top, rgba(1,11,15,0.92), rgba(2,20,24,0.4) 60%, rgba(1,11,15,0.08))',
            }}
          >
            <div
              className="absolute bottom-0 left-1/2 h-[70%] w-[58%] -translate-x-1/2 rounded-full blur-2xl"
              style={{ background: 'radial-gradient(ellipse, rgba(243,207,104,0.08), transparent 70%)' }}
            />
          </div>
        </>
      ) : null}
      <div
        className="absolute"
        style={{ left: box.left, top: box.top, width: box.w || '100%', height: box.h || '100%' }}
      >
        {/* THE reference room itself — walls, ceiling coves, giant glowing screen frame, stage, plants, chairs, desks */}
        <img
          src={ROOM_IMG}
          alt=""
          aria-hidden="true"
          draggable={false}
          className="absolute inset-0 h-full w-full select-none object-fill"
        />

        {/* Subtle floor blend so the bottom toolbar sits inside the room, not over a cut edge */}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[6%] bg-gradient-to-t from-[#010B0F]/70 via-[#010B0F]/25 to-transparent" />

        {/* Seated audience: page 1 = front row, page 2 = mid row (mirrors the chair rows in the image) */}
        {frontSeats.map((s, i) => renderSeated(s, FRONT_ROW[i], `f${i}`))}
        {midSeats.map((s, i) => renderSeated(s, MID_ROW[i], `m${i}`))}
      </div>
    </div>
  );
};

export default ReferenceAuditoriumScene;
