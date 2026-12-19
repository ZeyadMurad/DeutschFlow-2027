// DeutschFlow Virtual Auditorium — ReferenceRoomScene.
// The supplied auditorium reference image IS the physical room: a photorealistic
// backdrop (walls, ceiling light coves, glowing giant screen frame, stage, plants,
// Berlin window — unchanged pixels) with the LIVE room anchored onto it:
// - The stage display content (screen share / presentation / whiteboard / speaker
//   stage) is anchored exactly over the image's giant screen surface.
// - The audience is the canonical 58-seat hall (auditoriumSeatMap.ts) rendered by
//   <HallAudience>: the hall's own chair/desk assets, reference-native seated
//   personas and live nameplates. The room opens with every seat EMPTY; real
//   participants claim seats dynamically — never fake names, never baked crowds.
// Cover-fit math keeps all anchors glued to image features at any viewport size.
// Owns ZERO room state, WebRTC tracks, permissions, recording, or controls.

import React, { useEffect, useRef, useState } from 'react';
import type { LivePeerInfo, SeatOccupantInfo } from '../../services/liveAudioClient';
import HallAudience, { type HallAudienceLabels } from './HallAudience';

const ROOM_IMG = '/assets/illustrations/hall/room-floor.webp';
/** Reference render is 1440x720 (2:1). The deployed asset is the 2400x1200 sharpened upscale. */
const IMAGE_ASPECT = 2;
const IMAGE_W = 2400;
const IMAGE_H = 1200;

/** Screen surface of the giant display, measured on the cleaned reference (percent of image). */
const SCREEN = { left: 16.6, top: 9.6, width: 69.0, height: 50.6 };

/**
 * Content span that must always stay inside the viewport (percent of image width):
 * the giant screen plus the audience hall, which now spans nearly the full floor.
 */
const SEAT_SPAN = { left: 1.2, right: 98.8 };

/**
 * Smart fit scale for the 2:1 room image inside the available area:
 * - Cover (max of width/height fit) whenever it does not clip the interactive content.
 * - Otherwise capped so the screen + audience span never leave the viewport. On
 *   tall / portrait containers this letterboxes the room top & bottom (ambient glow)
 *   instead of cropping the giant screen or the audience — the room keeps the exact
 *   desktop composition on tablets in every orientation.
 */
function computeFitScale(areaW: number, areaH: number): number {
  const coverScale = Math.max(areaW / IMAGE_ASPECT, areaH);
  const seatSafeScale = areaW / ((SEAT_SPAN.right - SEAT_SPAN.left) / 100 * IMAGE_ASPECT);
  return Math.min(coverScale, seatSafeScale);
}

export const ReferenceAuditoriumScene: React.FC<{
  occupancy: SeatOccupantInfo[];
  participants: LivePeerInfo[];
  myUserId: string;
  myPersonaId: string;
  micMutedPeers: Record<string, boolean>;
  waitingSpeakUserIds: Set<string>;
  hallLabels: HallAudienceLabels;
  onSelectParticipant: (peer: LivePeerInfo) => void;
  onOpenPersonaPicker: () => void;
  onEmptySeatClick: (seatId: string) => void;
  canClaimSeats: boolean;
  mySeatId: string;
  /** Pixel rect of the giant screen surface in room-area coordinates (for the floating display wall). */
  onScreenRect?: (rect: { left: number; top: number; width: number; height: number } | null) => void;
}> = ({
  occupancy,
  participants,
  myUserId,
  myPersonaId,
  micMutedPeers,
  waitingSpeakUserIds,
  hallLabels,
  onSelectParticipant,
  onOpenPersonaPicker,
  onEmptySeatClick,
  canClaimSeats,
  mySeatId,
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
        {/* THE reference room itself — walls, ceiling coves, giant glowing screen frame, stage, plants.
            The audience floor is the cleaned plate: the canonical seats render dynamically on it. */}
        <img
          src={ROOM_IMG}
          alt=""
          aria-hidden="true"
          draggable={false}
          className="absolute inset-0 h-full w-full select-none object-fill"
        />

        {/* Subtle floor blend so the bottom toolbar sits inside the room, not over a cut edge */}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[6%] bg-gradient-to-t from-[#010B0F]/70 via-[#010B0F]/25 to-transparent" />

        {/* Canonical 58-seat audience hall — empty until real participants claim seats */}
        <HallAudience
          occupancy={occupancy}
          participants={participants}
          myUserId={myUserId}
          myPersonaId={myPersonaId}
          micMutedPeers={micMutedPeers}
          waitingSpeakUserIds={waitingSpeakUserIds}
          labels={hallLabels}
          onSelectParticipant={onSelectParticipant}
          onOpenPersonaPicker={onOpenPersonaPicker}
          onEmptySeatClick={onEmptySeatClick}
          canClaimSeats={canClaimSeats}
          mySeatId={mySeatId}
        />
      </div>
    </div>
  );
};

export default ReferenceAuditoriumScene;
