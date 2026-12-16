// DeutschFlow Virtual Auditorium — Speaker Priority Engine, Left Speaker Rail & Right Presentation/Action Rail.
// Preserves 100% of existing roles, official user avatars, live WebRTC camera streams,
// slide navigation, screen sharing, and recording permissions.

import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Crown,
  Film,
  Lock,
  Mic,
  MicOff,
  MonitorUp,
  PenTool,
  Radio,
  Shield,
  Users,
  Video,
  VideoOff,
} from 'lucide-react';
import type { LivePeerInfo } from '../../services/liveAudioClient';
import { usernameAvatarUrl } from '../../services/accountApi';
import { renderPptxSlideToCanvas, type PptxSlide } from './pptxParser';
import type { useLessonPresenter } from './ScreenShareStage';
import type { UILanguage } from '../../types/media';

/**
 * Pure speaker priority ordering (§5):
 * 1. Host ALWAYS retains first priority.
 * 2. Moderators retain priority next.
 * 3. Active/recognized speaking participant(s) are promoted into visible
 *    slots 1–2 while strictly preserving Host & Moderator priority.
 * Uses ONLY existing micMutedPeers / speakingPulse signals — no parallel audio detector.
 */
export function sortSpeakersWithPriority(
  speakers: LivePeerInfo[],
  myUserId: string,
  myMicOn: boolean,
  mySpeaking: boolean,
  micMutedPeers: Record<string, boolean>,
  cameraEnabledPeers: Record<string, boolean>
): LivePeerInfo[] {
  const isSpeakingNow = (p: LivePeerInfo): boolean => {
    if (p.userId === myUserId) {
      return myMicOn;
    }
    return micMutedPeers[p.userId] === false;
  };

  const isActivePulse = (p: LivePeerInfo): boolean => {
    if (p.userId === myUserId) return myMicOn && mySpeaking;
    return micMutedPeers[p.userId] === false;
  };

  const tierScore = (p: LivePeerInfo): number => {
    if (p.role === 'host') return 0;
    if (p.isModerator) return isActivePulse(p) ? 1 : 2;
    if (isActivePulse(p)) return 3;
    if (isSpeakingNow(p)) return 4;
    if (cameraEnabledPeers[p.userId] || p.cameraEnabled) return 5;
    return 6;
  };

  return [...speakers].sort((a, b) => tierScore(a) - tierScore(b));
}

const T_RAIL = {
  ar: {
    host: 'المضيف',
    mod: 'مشرف',
    you: 'أنت',
    moreSpeakers: (n: number) => `+${n} متحدثين`,
    showLess: 'طي القائمة',
    presentation: 'العرض التقديمي',
    slide: 'شريحة',
    page: 'صفحة',
    whiteboard: 'السبورة',
    shareScreen: 'مشاركة الشاشة',
    camToggle: 'الكاميرا',
    record: 'تسجيل',
    recordings: 'التسجيلات',
  },
  en: {
    host: 'Host',
    mod: 'Mod',
    you: 'you',
    moreSpeakers: (n: number) => `+${n} more speakers`,
    showLess: 'Collapse',
    presentation: 'Präsentation',
    slide: 'Slide',
    page: 'Page',
    whiteboard: 'Whiteboard',
    shareScreen: 'Share Screen',
    camToggle: 'Camera',
    record: 'Record',
    recordings: 'Recordings',
  },
  de: {
    host: 'Gastgeber',
    mod: 'Mod',
    you: 'du',
    moreSpeakers: (n: number) => `+${n} Sprecher`,
    showLess: 'Einklappen',
    presentation: 'Präsentation',
    slide: 'Folie',
    page: 'Seite',
    whiteboard: 'Whiteboard',
    shareScreen: 'Bildschirm teilen',
    camToggle: 'Kamera ein/aus',
    record: 'Aufnehmen',
    recordings: 'Aufnahmen',
  },
} as const;

const SpeakerRailCard: React.FC<{
  peer: LivePeerInfo;
  isMe: boolean;
  micOpen: boolean;
  speakingPulse: boolean;
  cameraStream: MediaStream | null;
  cameraOn: boolean;
  lang: UILanguage;
  onSelect: (p: LivePeerInfo) => void;
}> = ({ peer, isMe, micOpen, speakingPulse, cameraStream, cameraOn, lang, onSelect }) => {
  const t = T_RAIL[lang];
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [avatarErr, setAvatarErr] = useState(false);

  const isHost = peer.role === 'host';
  const hasLiveStream = Boolean(cameraOn && cameraStream && cameraStream.getVideoTracks().length > 0);
  const isSpeaking = isMe ? micOpen && speakingPulse : micOpen;
  const avatarSrc = peer.username ? usernameAvatarUrl(peer.username, peer.avatarV) : '';

  useEffect(() => {
    setAvatarErr(false);
  }, [avatarSrc]);

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    if (hasLiveStream && cameraStream) {
      if (el.srcObject !== cameraStream) {
        el.srcObject = cameraStream;
      }
      void el.play().catch(() => undefined);
    } else if (el.srcObject) {
      el.srcObject = null;
    }
  }, [hasLiveStream, cameraStream]);

  return (
    <button
      type="button"
      onClick={() => onSelect(peer)}
      className={`group relative w-full overflow-hidden rounded-xl border text-start transition ${
        isSpeaking
          ? 'border-[#3EF2DF] shadow-[0_0_20px_rgba(62,242,223,0.35)]'
          : isHost
            ? 'border-[#E5B94F]/70 shadow-[0_6px_18px_rgba(0,0,0,0.45)]'
            : 'border-white/20 hover:border-[#3EF2DF]/50'
      } bg-gradient-to-b from-[#0A2F33] to-[#04191D] aspect-[16/11]`}
    >
      {hasLiveStream ? (
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted={isMe}
          className={`h-full w-full object-cover ${isMe && peer.cameraFacing !== 'environment' ? '-scale-x-100' : ''}`}
        />
      ) : (
        <div className="relative flex h-full w-full items-center justify-center bg-[radial-gradient(circle_at_50%_35%,rgba(62,242,223,0.16),rgba(4,22,25,0.96)_74%)]">
          {/* Preserves official user profile photo or clean monogram — NEVER uses audience persona on stage */}
          <div
            className={`relative h-14 w-14 overflow-hidden rounded-full border-2 sm:h-16 sm:w-16 ${
              isHost ? 'border-[#F3CF68]' : 'border-[#3EF2DF]/70'
            } bg-[#064E42] shadow-lg`}
          >
            {avatarSrc && !avatarErr ? (
              <img
                src={avatarSrc}
                alt={peer.name}
                onError={() => setAvatarErr(true)}
                className="h-full w-full object-cover"
              />
            ) : (
              <span className="grid h-full w-full place-items-center text-lg font-extrabold text-[#F3CF68]">
                {(peer.name || '?')[0].toUpperCase()}
              </span>
            )}
          </div>
        </div>
      )}

      {/* Subtle top-right host/mod indicator */}
      {(isHost || peer.isModerator) && (
        <span
          className={`absolute end-1.5 top-1.5 inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[9px] font-extrabold shadow ${
            isHost ? 'bg-[#F3CF68] text-[#041B18]' : 'bg-[#3EF2DF] text-[#041B18]'
          }`}
        >
          {isHost ? <Crown className="h-2.5 w-2.5" /> : <Shield className="h-2.5 w-2.5" />}
          <span>{isHost ? t.host : t.mod}</span>
        </span>
      )}

      {/* Bottom glassy nameplate matching Anna Weber / Thomas Müller in reference */}
      <div className="absolute inset-x-1.5 bottom-1.5 flex items-center justify-between gap-1 rounded-lg border border-white/10 bg-[#031417]/82 px-2 py-1 backdrop-blur-sm">
        <div className="flex min-w-0 items-center gap-1.5">
          <span
            className={`grid h-4 w-4 shrink-0 place-items-center rounded-full ${
              micOpen ? 'bg-emerald-500/25 text-[#34D399]' : 'bg-red-500/25 text-red-400'
            }`}
          >
            {micOpen ? <Mic className="h-2.5 w-2.5" /> : <MicOff className="h-2.5 w-2.5" />}
          </span>
          <span className="truncate text-[11px] font-extrabold text-white">
            {peer.name}
            {isMe ? ` (${t.you})` : ''}
          </span>
        </div>
        {isHost && <Crown className="h-3 w-3 shrink-0 text-[#F3CF68]" />}
      </div>
    </button>
  );
};

export const AuditoriumLeftSpeakerRail: React.FC<{
  lang: UILanguage;
  speakers: LivePeerInfo[];
  myUserId: string;
  myMicOn: boolean;
  speakingPulse: boolean;
  micMutedPeers: Record<string, boolean>;
  localCameraStream: MediaStream | null;
  remoteCameraStreams: Record<string, MediaStream>;
  cameraEnabledPeers: Record<string, boolean>;
  onSelectPeer: (p: LivePeerInfo) => void;
}> = ({
  lang,
  speakers,
  myUserId,
  myMicOn,
  speakingPulse,
  micMutedPeers,
  localCameraStream,
  remoteCameraStreams,
  cameraEnabledPeers,
  onSelectPeer,
}) => {
  const t = T_RAIL[lang];
  const [expanded, setExpanded] = useState(false);

  const primary = speakers.slice(0, 2);
  const overflow = speakers.slice(2);

  return (
    <div className="flex w-full shrink-0 flex-col gap-2 md:w-[200px] lg:w-[216px]">
      {/* Primary 2 vertical speaker slots matching reference left rail */}
      <div className="grid grid-cols-2 gap-2 md:grid-cols-1">
        {primary.map((peer) => {
          const isMe = peer.userId === myUserId;
          const camStream = isMe ? localCameraStream : remoteCameraStreams[peer.userId] || null;
          const camOn = isMe ? Boolean(localCameraStream) : Boolean(cameraEnabledPeers[peer.userId] || peer.cameraEnabled);
          const micOpen = isMe ? myMicOn : micMutedPeers[peer.userId] === false;
          return (
            <SpeakerRailCard
              key={peer.userId}
              peer={peer}
              isMe={isMe}
              micOpen={micOpen}
              speakingPulse={speakingPulse}
              cameraStream={camStream}
              cameraOn={camOn}
              lang={lang}
              onSelect={onSelectPeer}
            />
          );
        })}
      </div>

      {/* Scrollable/expandable overflow list if > 2 speakers */}
      {overflow.length > 0 && (
        <div className="rounded-xl border border-[#3EF2DF]/20 bg-[#041D20]/90 p-1.5">
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="flex w-full items-center justify-between px-2 py-1 text-[10px] font-extrabold text-[#F3CF68] hover:text-white"
          >
            <span className="inline-flex items-center gap-1">
              <Users className="h-3 w-3 text-[#3EF2DF]" />
              {expanded ? t.showLess : t.moreSpeakers(overflow.length)}
            </span>
            {expanded ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
          </button>
          {expanded && (
            <div className="mt-1.5 max-h-48 space-y-1.5 overflow-y-auto pe-0.5">
              {overflow.map((peer) => {
                const isMe = peer.userId === myUserId;
                const camStream = isMe ? localCameraStream : remoteCameraStreams[peer.userId] || null;
                const camOn = isMe ? Boolean(localCameraStream) : Boolean(cameraEnabledPeers[peer.userId] || peer.cameraEnabled);
                const micOpen = isMe ? myMicOn : micMutedPeers[peer.userId] === false;
                return (
                  <SpeakerRailCard
                    key={peer.userId}
                    peer={peer}
                    isMe={isMe}
                    micOpen={micOpen}
                    speakingPulse={speakingPulse}
                    cameraStream={camStream}
                    cameraOn={camOn}
                    lang={lang}
                    onSelect={onSelectPeer}
                  />
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

/** Miniature crisp PPTX slide canvas thumbnail for the right-side Präsentation preview rail. */
const PptxMiniThumbnail: React.FC<{ slide: PptxSlide; slideNum: number }> = ({ slide, slideNum }) => {
  const ref = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const g = cv.getContext('2d');
    if (!g) return;
    renderPptxSlideToCanvas(g, slide, cv.width, cv.height);
  }, [slide]);

  return (
    <div className="relative aspect-video w-full overflow-hidden rounded-lg bg-white">
      <canvas ref={ref} width={320} height={180} className="h-full w-full object-cover" />
      <span className="absolute bottom-1 end-1 rounded bg-black/70 px-1.5 py-0.5 font-mono-num text-[9px] font-bold text-white">
        {slideNum}
      </span>
    </div>
  );
};

export const AuditoriumRightRail: React.FC<{
  lang: UILanguage;
  presenter: ReturnType<typeof useLessonPresenter>;
  isStage: boolean;
  canMod: boolean;
  isMyShare: boolean;
  hasActiveShare: boolean;
  screenShareLocked: boolean;
  isHost: boolean;
  cameraState: 'off' | 'on' | 'requesting' | 'locked' | 'error';
  cameraLocked: boolean;
  isRecording: boolean;
  onOpenWhiteboard: () => void;
  onToggleScreenShare: () => void;
  onToggleCamera: () => void;
  onOpenRecording: () => void;
}> = ({
  lang,
  presenter,
  isStage,
  canMod,
  isMyShare,
  hasActiveShare,
  screenShareLocked,
  isHost,
  cameraState,
  cameraLocked,
  isRecording,
  onOpenWhiteboard,
  onToggleScreenShare,
  onToggleCamera,
  onOpenRecording,
}) => {
  const t = T_RAIL[lang];
  const src = presenter.source;
  const hasSlides = Boolean(
    isMyShare &&
      src &&
      (src.kind === 'pptx' || src.kind === 'pdf' || src.kind === 'text' || (src.kind === 'board' && presenter.totalPages > 1))
  );

  return (
    <div className="flex shrink-0 flex-col gap-2 md:flex-row">
      {/* Compact horizontal slide/page switcher on small/tablet (< lg) */}
      {hasSlides && src && (
        <div className="flex items-center gap-1.5 overflow-x-auto rounded-xl border border-[#3EF2DF]/22 bg-[#041B20]/90 px-2 py-1.5 lg:hidden">
          <span className="inline-flex shrink-0 items-center gap-1 text-[10px] font-extrabold text-[#3EF2DF]">
            <MonitorUp className="h-3 w-3" />
            <span>{t.presentation}</span>
          </span>
          {Array.from({ length: Math.min(25, presenter.totalPages) }, (_, idx) => {
            const num = idx + 1;
            const active = presenter.page === num;
            return (
              <button
                key={num}
                type="button"
                onClick={() => presenter.setPage(num)}
                className={`shrink-0 rounded-md border px-2 py-1 font-mono-num text-[10px] font-bold transition ${
                  active
                    ? 'border-[#F3CF68] bg-[#F3CF68]/20 text-[#F3CF68]'
                    : 'border-white/10 bg-white/5 text-white/75'
                }`}
              >
                {num}
              </button>
            );
          })}
        </div>
      )}

      {/* Slide / Presentation Thumbnails Strip ("Präsentation" matching reference on lg+) */}
      {hasSlides && src && (
        <div className="hidden lg:flex lg:w-[138px] xl:w-[154px] lg:flex-col rounded-xl border border-[#3EF2DF]/22 bg-[#041B20]/90 p-2">
          <div className="mb-2 flex items-center gap-1.5 border-b border-white/10 pb-1.5 text-[11px] font-extrabold text-[#3EF2DF]">
            <MonitorUp className="h-3.5 w-3.5" />
            <span className="truncate">{t.presentation}</span>
          </div>
          <div className="max-h-[300px] space-y-2 overflow-y-auto pe-0.5">
            {src.kind === 'pptx'
              ? src.deck.slides.map((sl, idx) => {
                  const num = idx + 1;
                  const active = presenter.page === num;
                  return (
                    <button
                      key={num}
                      type="button"
                      onClick={() => presenter.setPage(num)}
                      className={`block w-full overflow-hidden rounded-lg border-2 p-0.5 transition ${
                        active
                          ? 'border-[#F3CF68] shadow-[0_0_12px_rgba(243,207,104,0.4)]'
                          : 'border-white/10 opacity-75 hover:border-[#3EF2DF]/50 hover:opacity-100'
                      }`}
                    >
                      <PptxMiniThumbnail slide={sl} slideNum={num} />
                    </button>
                  );
                })
              : Array.from({ length: Math.min(40, presenter.totalPages) }, (_, idx) => {
                  const num = idx + 1;
                  const active = presenter.page === num;
                  return (
                    <button
                      key={num}
                      type="button"
                      onClick={() => presenter.setPage(num)}
                      className={`flex w-full items-center justify-between rounded-lg border px-2.5 py-2 text-xs font-bold transition ${
                        active
                          ? 'border-[#F3CF68] bg-[#F3CF68]/20 text-[#F3CF68]'
                          : 'border-white/10 bg-white/5 text-white/75 hover:border-[#3EF2DF]/45 hover:text-white'
                      }`}
                    >
                      <span>
                        {t.page} {num}
                      </span>
                      <span className="font-mono-num text-[10px] opacity-75">/{presenter.totalPages}</span>
                    </button>
                  );
                })}
          </div>
        </div>
      )}

      {/* Vertical Frosted Glass Stage Quick Action Rail matching right column of 1000456481.png */}
      <div className="grid w-full grid-cols-4 gap-1.5 rounded-xl border border-[#3EF2DF]/22 bg-[#041D21]/90 p-1.5 backdrop-blur-md md:flex md:w-[86px] md:flex-col md:justify-center">
        {/* Whiteboard */}
        <button
          type="button"
          onClick={onOpenWhiteboard}
          disabled={!isHost && screenShareLocked && !isMyShare}
          className={`flex flex-col items-center justify-center gap-1 rounded-lg border px-1.5 py-2 text-center transition disabled:opacity-45 ${
            isMyShare && src?.kind === 'board'
              ? 'border-[#3EF2DF]/70 bg-[#084442] text-[#3EF2DF]'
              : 'border-white/10 bg-white/5 text-white/90 hover:border-[#3EF2DF]/45 hover:bg-white/10'
          }`}
        >
          <PenTool className="h-4 w-4" />
          <span className="text-[10px] font-bold leading-tight">{t.whiteboard}</span>
        </button>

        {/* Share Screen */}
        <button
          type="button"
          onClick={onToggleScreenShare}
          disabled={!isHost && screenShareLocked && !isMyShare}
          className={`flex flex-col items-center justify-center gap-1 rounded-lg border px-1.5 py-2 text-center transition disabled:opacity-45 ${
            isMyShare || hasActiveShare
              ? 'border-[#F3CF68] bg-[#F3CF68]/15 text-[#F3CF68]'
              : 'border-white/10 bg-white/5 text-white/90 hover:border-[#E5B94F]/55 hover:bg-white/10'
          }`}
        >
          {!isHost && screenShareLocked && !isMyShare ? (
            <Lock className="h-4 w-4 text-amber-300" />
          ) : (
            <MonitorUp className="h-4 w-4" />
          )}
          <span className="text-[10px] font-bold leading-tight">{t.shareScreen}</span>
        </button>

        {/* Camera On/Off — STRICT PERMISSION CHECK: active only for Host & Speakers */}
        {isStage && (
          <button
            type="button"
            onClick={onToggleCamera}
            disabled={cameraState === 'requesting' || (cameraLocked && !isHost)}
            className={`flex flex-col items-center justify-center gap-1 rounded-lg border px-1.5 py-2 text-center transition disabled:opacity-45 ${
              cameraState === 'on'
                ? 'border-[#3EF2DF]/70 bg-[#084442] text-[#3EF2DF]'
                : 'border-white/10 bg-white/5 text-white/90 hover:border-[#3EF2DF]/45 hover:bg-white/10'
            }`}
          >
            {cameraLocked && !isHost ? (
              <Lock className="h-4 w-4 text-amber-300" />
            ) : cameraState === 'on' ? (
              <Video className="h-4 w-4" />
            ) : (
              <VideoOff className="h-4 w-4" />
            )}
            <span className="text-[10px] font-bold leading-tight">{t.camToggle}</span>
          </button>
        )}

        {/* Record / Recordings Library */}
        <button
          type="button"
          onClick={onOpenRecording}
          className={`flex flex-col items-center justify-center gap-1 rounded-lg border px-1.5 py-2 text-center transition ${
            isRecording
              ? 'border-red-400/75 bg-red-600/25 text-red-300'
              : 'border-white/10 bg-white/5 text-white/90 hover:border-red-400/45 hover:bg-white/10'
          }`}
        >
          {canMod ? (
            <Radio className={`h-4 w-4 ${isRecording ? 'animate-pulse text-red-400' : 'text-red-400'}`} />
          ) : (
            <Film className="h-4 w-4 text-[#F3CF68]" />
          )}
          <span className="text-[10px] font-bold leading-tight">{canMod ? t.record : t.recordings}</span>
        </button>
      </div>
    </div>
  );
};
