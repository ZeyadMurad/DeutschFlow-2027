import React, { useEffect, useRef } from 'react';
import {
  CameraOff,
  Crown,
  Lock,
  Mic,
  MicOff,
  Shield,
  SwitchCamera,
  Video,
} from 'lucide-react';
import type { LivePeerInfo } from '../../services/liveAudioClient';
import { usernameAvatarUrl } from '../../services/accountApi';
import type { UILanguage } from '../../types/media';

export type StageLayoutMode = 'speaker' | 'grid' | 'presentation';

interface ParticipantVideoGridProps {
  lang: UILanguage;
  peers: LivePeerInfo[];
  myUserId: string;
  localCameraStream: MediaStream | null;
  remoteCameraStreams: Record<string, MediaStream>;
  cameraEnabledPeers: Record<string, boolean>;
  lockedCameraUserIds: string[];
  cameraAllLocked: boolean;
  micMutedPeers: Record<string, boolean>;
  myMicOn: boolean;
  mySpeaking: boolean;
  layoutMode: StageLayoutMode;
  hasActiveScreenShare: boolean;
  canFlipCamera: boolean;
  onFlipCamera: () => void;
  onSelectPeer: (peer: LivePeerInfo) => void;
}

const LABELS = {
  ar: {
    host: 'المضيف',
    speaker: 'متحدث',
    mod: 'مشرف',
    you: 'أنت',
    camOff: 'الكاميرا متوقفة',
    camLocked: 'الكاميرا مقفلة',
    flip: 'تبديل الكاميرا',
    liveVideo: 'فيديو مباشر',
  },
  en: {
    host: 'Host',
    speaker: 'Speaker',
    mod: 'Mod',
    you: 'you',
    camOff: 'Camera off',
    camLocked: 'Camera locked',
    flip: 'Switch camera',
    liveVideo: 'Live video',
  },
  de: {
    host: 'Gastgeber',
    speaker: 'Sprecher',
    mod: 'Mod',
    you: 'du',
    camOff: 'Kamera aus',
    camLocked: 'Kamera gesperrt',
    flip: 'Kamera wechseln',
    liveVideo: 'Live-Video',
  },
} as const;

const PeerVideoElement: React.FC<{
  stream: MediaStream;
  isMe: boolean;
  mirrored?: boolean;
  label: string;
}> = ({ stream, isMe, mirrored = false, label }) => {
  const ref = useRef<HTMLVideoElement | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (el.srcObject !== stream) {
      el.srcObject = stream;
    }
    const tryPlay = () => {
      if (el.paused) {
        void el.play().catch(() => undefined);
      }
    };
    tryPlay();
    el.addEventListener('loadedmetadata', tryPlay);
    el.addEventListener('loadeddata', tryPlay);
    el.addEventListener('canplay', tryPlay);
    const vTrack = stream.getVideoTracks()[0];
    if (vTrack) {
      vTrack.addEventListener('unmute', tryPlay);
    }
    return () => {
      el.removeEventListener('loadedmetadata', tryPlay);
      el.removeEventListener('loadeddata', tryPlay);
      el.removeEventListener('canplay', tryPlay);
      if (vTrack) {
        vTrack.removeEventListener('unmute', tryPlay);
      }
    };
  }, [stream]);

  return (
    <video
      ref={ref}
      autoPlay
      playsInline
      muted
      disableRemotePlayback
      aria-label={label}
      className={`h-full w-full object-cover ${isMe && mirrored ? '-scale-x-100' : ''}`}
    />
  );
};

export const ParticipantVideoGrid: React.FC<ParticipantVideoGridProps> = ({
  lang,
  peers,
  myUserId,
  localCameraStream,
  remoteCameraStreams,
  cameraEnabledPeers,
  lockedCameraUserIds,
  cameraAllLocked,
  micMutedPeers,
  myMicOn,
  mySpeaking,
  layoutMode,
  hasActiveScreenShare,
  canFlipCamera,
  onFlipCamera,
  onSelectPeer,
}) => {
  const t = LABELS[lang];

  if (peers.length === 0) return null;

  const isCompactStrip = hasActiveScreenShare && layoutMode === 'presentation';

  // Grid responsive columns by participant count (§3)
  const gridColsClass = isCompactStrip
    ? 'flex gap-2.5 overflow-x-auto pb-1 snap-x'
    : peers.length === 1
      ? 'grid grid-cols-1 max-w-md mx-auto gap-3'
      : peers.length === 2
        ? 'grid grid-cols-1 sm:grid-cols-2 max-w-2xl mx-auto gap-3'
        : peers.length <= 4
          ? 'grid grid-cols-2 gap-3 max-w-3xl mx-auto'
          : 'grid grid-cols-2 sm:grid-cols-3 gap-2.5';

  // Sort for speaker focus mode: Host/Moderator first, then active speaker, then camera-on peers
  const orderedPeers = [...peers].sort((a, b) => {
    if (a.role === 'host' && b.role !== 'host') return -1;
    if (b.role === 'host' && a.role !== 'host') return 1;
    if (Boolean(a.isModerator) !== Boolean(b.isModerator)) return a.isModerator ? -1 : 1;
    if (layoutMode === 'speaker') {
      const aSpeak = a.userId === myUserId ? (myMicOn && mySpeaking) : micMutedPeers[a.userId] === false;
      const bSpeak = b.userId === myUserId ? (myMicOn && mySpeaking) : micMutedPeers[b.userId] === false;
      if (aSpeak !== bSpeak) return aSpeak ? -1 : 1;
    }
    const aCam = a.userId === myUserId ? Boolean(localCameraStream) : Boolean(remoteCameraStreams[a.userId]);
    const bCam = b.userId === myUserId ? Boolean(localCameraStream) : Boolean(remoteCameraStreams[b.userId]);
    if (aCam !== bCam) return aCam ? -1 : 1;
    return 0;
  });

  return (
    <div className={`relative z-10 w-full px-3 ${isCompactStrip ? 'py-2' : 'py-2'}`}>
      <div className={gridColsClass}>
        {orderedPeers.map((p, index) => {
          const isMe = p.userId === myUserId;
          const isHostP = p.role === 'host';
          const videoStream = isMe ? localCameraStream : remoteCameraStreams[p.userId] || null;
          const hasLiveVideo = Boolean(videoStream && videoStream.getVideoTracks().some((tr) => tr.readyState === 'live'));
          const micOpen = isMe ? myMicOn : micMutedPeers[p.userId] === false;
          const speakingNow = isMe ? mySpeaking && myMicOn : micOpen;
          const camLocked =
            p.role !== 'host' &&
            Boolean(p.cameraLocked || lockedCameraUserIds.includes(p.userId) || cameraAllLocked);
          const camFlagOn = isMe ? hasLiveVideo : Boolean(cameraEnabledPeers[p.userId] || p.cameraEnabled || hasLiveVideo);
          const avatarSrc = p.username ? usernameAvatarUrl(p.username, p.avatarV) : '';

          const isFeaturedSpeaker =
            !isCompactStrip && layoutMode === 'speaker' && index === 0 && orderedPeers.length > 1;

          return (
            <div
              key={p.userId}
              className={`group relative overflow-hidden rounded-2xl border bg-[#062321]/92 shadow-lg transition motion-reduce:transition-none ${
                isCompactStrip
                  ? 'w-36 sm:w-44 shrink-0 snap-start aspect-[4/3]'
                  : isFeaturedSpeaker
                    ? 'col-span-full aspect-video max-h-[300px]'
                    : peers.length === 1
                      ? 'aspect-[16/10] min-h-[210px]'
                      : 'aspect-[4/3] min-h-[138px]'
              } ${
                speakingNow
                  ? 'border-[#3EF2DF] ring-2 ring-[#3EF2DF]/55 shadow-[0_0_24px_rgba(62,242,223,0.28)]'
                  : isHostP
                    ? 'border-[#E5B94F]/65'
                    : 'border-white/15 hover:border-white/30'
              }`}
            >
              {/* Tile Clickable Layer */}
              <button
                type="button"
                onClick={() => onSelectPeer(p)}
                aria-label={`${p.name} ${camFlagOn ? t.liveVideo : t.camOff}`}
                className="relative block h-full w-full text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F3CF68]"
              >
                {hasLiveVideo && videoStream ? (
                  <PeerVideoElement
                    stream={videoStream}
                    isMe={isMe}
                    mirrored={p.cameraFacing !== 'environment'}
                    label={`${p.name} ${t.liveVideo}`}
                  />
                ) : (
                  <div className="flex h-full w-full flex-col items-center justify-center bg-gradient-to-b from-[#072B27] via-[#05211E] to-[#031614] p-3">
                    <div
                      className={`relative rounded-full p-[2.5px] ${
                        isHostP
                          ? 'h-16 w-16 bg-gradient-to-br from-[#FFF4B8] via-[#F3CF68] to-[#B77E14] shadow-[0_0_22px_rgba(243,207,104,0.45)]'
                          : 'h-14 w-14 bg-gradient-to-br from-[#B8FAFF] via-[#3EF2DF] to-[#0C6E85]'
                      }`}
                    >
                      <div className="flex h-full w-full items-center justify-center overflow-hidden rounded-full bg-[#062924]">
                        {avatarSrc ? (
                          <img src={avatarSrc} alt={p.name} className="h-full w-full object-cover" />
                        ) : (
                          <span className="text-lg font-extrabold text-[#F3CF68]">
                            {(p.name || '?').trim()[0]?.toUpperCase() || '?'}
                          </span>
                        )}
                      </div>
                    </div>
                    <span className="mt-2 inline-flex items-center gap-1 rounded-full bg-black/35 px-2 py-0.5 text-[10px] font-semibold text-white/70">
                      <CameraOff className="h-2.5 w-2.5 text-white/60" />
                      {camLocked ? t.camLocked : t.camOff}
                    </span>
                  </div>
                )}

                {/* Bottom Gradient Scrim + Identity & State Badges */}
                <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center justify-between gap-2 bg-gradient-to-t from-black/80 via-black/45 to-transparent px-2.5 pb-2 pt-5">
                  <div className="flex min-w-0 items-center gap-1.5">
                    {isHostP ? (
                      <Crown className="h-3.5 w-3.5 shrink-0 text-[#F3CF68]" />
                    ) : p.isModerator ? (
                      <Shield className="h-3 w-3 shrink-0 text-[#3EF2DF]" />
                    ) : null}
                    <span className="truncate text-xs font-extrabold text-white drop-shadow">
                      {p.name}
                      {isMe ? <span className="ms-1 text-[10px] font-semibold text-white/70">({t.you})</span> : null}
                    </span>
                  </div>

                  <div className="flex shrink-0 items-center gap-1">
                    {camLocked ? (
                      <span
                        title={t.camLocked}
                        className="grid h-6 w-6 place-items-center rounded-full bg-amber-500/20 text-amber-300 border border-amber-400/40"
                      >
                        <Lock className="h-3 w-3" />
                      </span>
                    ) : hasLiveVideo ? (
                      <span className="grid h-6 w-6 place-items-center rounded-full bg-[#064E42]/80 text-[#3EF2DF]">
                        <Video className="h-3 w-3" />
                      </span>
                    ) : null}
                    <span
                      className={`grid h-6 w-6 place-items-center rounded-full border ${
                        micOpen
                          ? 'border-[#3EF2DF]/60 bg-[#064E42]/90 text-[#3EF2DF]'
                          : 'border-white/15 bg-black/60 text-white/70'
                      }`}
                    >
                      {micOpen ? <Mic className="h-3 w-3" /> : <MicOff className="h-3 w-3" />}
                    </span>
                  </div>
                </div>
              </button>

              {/* Quick self front/rear switch overlay when local camera is active */}
              {isMe && hasLiveVideo && canFlipCamera ? (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onFlipCamera();
                  }}
                  title={t.flip}
                  aria-label={t.flip}
                  className="absolute end-2 top-2 z-20 grid h-8 w-8 place-items-center rounded-full border border-white/25 bg-black/55 text-white backdrop-blur-sm transition hover:bg-[#064E42] hover:text-[#3EF2DF]"
                >
                  <SwitchCamera className="h-4 w-4" />
                </button>
              ) : null}
            </div>
          );
        })}
      </div>
    </div>
  );
};
