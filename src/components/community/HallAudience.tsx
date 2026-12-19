// DeutschFlow Virtual Auditorium — canonical hall audience.
//
// Thin live-room wrapper over the shared SeatMapLayer (§3/§6 of the
// exact-reference repair prompt): one canonical seat unit per seat, the
// reference-matched chair asset in every state, complete seated-person assets
// extracted verbatim from the populated reference, live nameplates with the
// real display names. The room starts empty and populates only when real
// participants join.

import React from 'react';
import type { LivePeerInfo, SeatOccupantInfo } from '../../services/liveAudioClient';
import { SeatMapLayer, type SeatMapLabels } from './SeatMapLayer';

export interface HallAudienceLabels {
  emptySeat: (no: number, rowLabel: string) => string;
  you: string;
  waitingSpeak: string;
  claimHint: string;
}

const EXTRA: Record<string, { taken: string; seatN: (n: number) => string }> = {
  ar: { taken: 'محجوز', seatN: (n: number) => `مقعد ${n}` },
  en: { taken: 'taken', seatN: (n: number) => `Seat ${n}` },
  de: { taken: 'belegt', seatN: (n: number) => `Platz ${n}` },
};

const detectLang = (): string => {
  if (typeof document !== 'undefined') {
    const el = document.documentElement;
    const l = el.getAttribute('lang') || '';
    if (EXTRA[l]) return l;
  }
  return 'ar';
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
  micMutedPeers,
  waitingSpeakUserIds,
  labels,
  onSelectParticipant,
  onOpenPersonaPicker,
  onEmptySeatClick,
  canClaimSeats,
  mySeatId,
}) => {
  const lang = detectLang();
  const ex = EXTRA[lang] || EXTRA.ar;
  const seatLabels: SeatMapLabels = {
    emptySeat: labels.emptySeat,
    you: labels.you,
    waitingSpeak: labels.waitingSpeak,
    taken: ex.taken,
    seatN: ex.seatN,
  };

  return (
    <SeatMapLayer
      mode="live"
      occupancy={occupancy}
      participants={participants}
      myUserId={myUserId}
      waitingSpeakUserIds={waitingSpeakUserIds}
      micMutedPeers={micMutedPeers}
      selectedSeatId={mySeatId || null}
      mySeatId={mySeatId}
      canClaimSeats={canClaimSeats}
      onSeatClick={(seatId) => {
        if (canClaimSeats) onEmptySeatClick(seatId);
      }}
      onOccupiedClick={(occ, peer) => {
        if (occ.userId === myUserId) onOpenPersonaPicker();
        else if (peer) onSelectParticipant(peer);
      }}
      labels={seatLabels}
    />
  );
};

export default HallAudience;
