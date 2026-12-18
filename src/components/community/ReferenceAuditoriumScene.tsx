// DeutschFlow Virtual Auditorium — ReferenceRoomScene.
// The supplied auditorium reference image IS the physical room: a photorealistic
// backdrop (empty chairs, desks, walls, ceiling light coves, glowing giant screen
// frame, plants, Berlin window) with the LIVE room anchored onto it:
// - The stage display content (screen share / presentation / whiteboard / speaker
//   stage) is anchored exactly over the image's giant screen surface.
// - Every listening participant is the EXACT reference-hall person (head, hair,
//   clothing — pixels cut from the original render) seated behind the hall's own
//   desk row with a live nameplate, exactly like the original reference photo.
//   Empty seats are the image's own empty chairs — never fake names, never X icons.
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
 * Content span that must always stay inside the viewport (percent of image width):
 * the giant screen plus the occupied audience rows (front seats span 10.8..90.1 ± half figure).
 */
const SEAT_SPAN = { left: 6.6, right: 94.3 };

/**
 * Smart fit scale for the 2:1 room image inside the available area:
 * - Cover (max of width/height fit) whenever it does not clip the interactive content.
 * - Otherwise capped so the screen + occupied seat span never leave the viewport. On
 *   tall / portrait containers this letterboxes the room top & bottom (ambient glow)
 *   instead of cropping the giant screen or the audience — the room keeps the exact
 *   desktop composition on tablets in every orientation.
 */
function computeFitScale(areaW: number, areaH: number): number {
  const coverScale = Math.max(areaW / IMAGE_ASPECT, areaH);
  const seatSafeScale = areaW / ((SEAT_SPAN.right - SEAT_SPAN.left) / 100 * IMAGE_ASPECT);
  return Math.min(coverScale, seatSafeScale);
}

/**
 * Reference-hall audience units — head + shoulders cut from the ORIGINAL reference
 * render (person identity, hair, clothing 100% preserved), scaled to the hall's
 * desk-row chair size, with a feathered alpha that melts into the room render.
 * The desk-glow line baked into each unit lands exactly on the room's desk glow.
 */
const HALL_DIMS: Record<string, { w: number; h: number }> = {
  ahmed: { w: 180, h: 140 },
  aisha: { w: 206, h: 140 },
  david: { w: 198, h: 140 },
  maria: { w: 224, h: 140 },
  ali: { w: 214, h: 140 },
  sara: { w: 220, h: 140 },
  yusuf: { w: 184, h: 140 },
};

/** Seated figure image with deterministic persona fallback (persona → ahmed → hidden). */
const PersonaFigureImg: React.FC<{ personaId: string; className?: string; style?: React.CSSProperties }> = ({
  personaId,
  className,
  style,
}) => {
  const [src, setSrc] = useState(`/assets/illustrations/personas/hall-${personaId}.png`);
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
        if (!src.endsWith('hall-ahmed.png')) setSrc('/assets/illustrations/personas/hall-ahmed.png');
        else setFailed(true);
      }}
    />
  );
};

interface SeatAnchor {
  /** horizontal center of the seat, percent of image width */
  x: number;
  /** occlusion line — where the seated figure sinks behind the chair back / desk edge */
  occl: number;
  /** top of the nameplate chip (on the chest, just above the chair-back line) */
  pillTop: number;
  /** figure size multiplier (front row 1.0; deep row smaller for real perspective) */
  size: number;
}

/**
 * The hall's audience seats, measured on the empty-room render:
 * - Seats 1-8: the big front-row chair backs (tops at y≈78.5-80%, desk edge at ≈81.5%).
 *   The person's shoulders sink behind the chair back exactly like the reference photo.
 * - Seats 9-12: the deep desk row behind the front chairs (chair tops at y≈70-71%,
 *   occluded at ≈72.8%) — smaller figures for a true hall perspective.
 */
const SEAT_ROW: SeatAnchor[] = [
  { x: 10.8, occl: 79.8, pillTop: 76.6, size: 1 },
  { x: 24.2, occl: 79.8, pillTop: 76.6, size: 1 },
  { x: 36.6, occl: 79.8, pillTop: 76.6, size: 1 },
  { x: 47.6, occl: 79.8, pillTop: 76.6, size: 1 },
  { x: 56.1, occl: 79.8, pillTop: 76.6, size: 1 },
  { x: 68.3, occl: 79.8, pillTop: 76.6, size: 1 },
  { x: 80.1, occl: 79.8, pillTop: 76.6, size: 1 },
  { x: 90.1, occl: 79.8, pillTop: 76.6, size: 1 },
  { x: 27.4, occl: 72.8, pillTop: 69.2, size: 0.775 },
  { x: 45.1, occl: 72.8, pillTop: 69.2, size: 0.775 },
  { x: 62.8, occl: 72.8, pillTop: 69.2, size: 0.775 },
  { x: 80.5, occl: 72.8, pillTop: 69.2, size: 0.775 },
];

const PILL_H = 3.0;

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

  const seated = useMemo(() => seats.slice(0, SEAT_ROW.length), [seats]);

  const renderSeated = (slot: ReferenceSeatSlot | undefined, anchor: SeatAnchor, key: string) => {
    if (!slot) return null;
    const { peer, waitingSpeak, seatNumber } = slot;
    if (!peer) {
      // Empty seat = the image's own empty chair; keep a quiet a11y target.
      return (
        <div
          key={`empty-${key}`}
          className="absolute -translate-x-1/2"
          style={{ left: `${anchor.x}%`, top: `${anchor.pillTop}%`, width: `${7 * anchor.size}%`, height: `${PILL_H}%` }}
          role="img"
          aria-label={emptySeatLabel(seatNumber)}
        />
      );
    }
    const isMe = peer.userId === myUserId;
    const persona = resolvePersona(peer.personaId || (isMe ? myPersonaId : null), peer.userId);
    const micOpen = micMutedPeers[peer.userId] === false;
    // Button = the exact figure box (bottom on the occlusion line); the nameplate
    // sits inside it on the chest line, exactly like the original reference photo.
    const dims = HALL_DIMS[persona.id] ?? HALL_DIMS.ahmed;
    const figWpct = ((dims.w * anchor.size) / IMAGE_W) * 100;
    const figHpct = ((dims.h * anchor.size) / IMAGE_H) * 100;
    const btnTop = anchor.occl - figHpct;
    const chipTopPct = ((anchor.pillTop - btnTop) / figHpct) * 100;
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
        style={{ left: `${anchor.x}%`, top: `${btnTop}%`, width: `${figWpct}%`, height: `${figHpct}%` }}
      >
        {/* The exact reference person, seated into the hall's own chair */}
        <PersonaFigureImg
          personaId={persona.id}
          className="pointer-events-none absolute left-1/2 h-full w-full -translate-x-1/2 select-none drop-shadow-[0_4px_9px_rgba(0,0,0,0.55)]"
        />
        {/* Live nameplate on the desk line (never an X, never a floating icon) */}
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
            style={{ fontSize: 'clamp(9px, 0.7vw, 14px)' }}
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

        {/* Seated audience — the hall's own desk row, exactly like the reference photo */}
        {seated.map((s, i) => renderSeated(s, SEAT_ROW[i], `s${i}`))}
      </div>
    </div>
  );
};

export default ReferenceAuditoriumScene;
