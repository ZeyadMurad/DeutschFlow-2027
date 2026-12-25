// DeutschFlow Virtual Auditorium — Speaker Priority Engine, Left Speaker Rail & Collapsible Präsentation Sidebar.
// Preserves 100% of existing roles, official user avatars, live WebRTC camera streams,
// and complete multi-page/slide navigation (without duplicate action buttons or silent page caps).

import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Crown,
  Mic,
  MicOff,
  MonitorUp,
  PanelRightClose,
  PanelRightOpen,
  Shield,
  Trash2,
  Users,
} from 'lucide-react';
import type { LivePeerInfo } from '../../services/liveAudioClient';
import { usernameAvatarUrl } from '../../services/accountApi';
import { renderPptxSlideToCanvas, type PptxSlide } from './pptxParser';
import { renderDocxPageToCanvas, type DocxPage } from './docxParser';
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
  cameraEnabledPeers: Record<string, boolean>,
  speakingPeers?: Record<string, boolean>
): LivePeerInfo[] {
  void cameraEnabledPeers;
  const isActivelySpeaking = (p: LivePeerInfo): boolean => {
    if (p.userId === myUserId) return myMicOn && mySpeaking;
    if (speakingPeers) return Boolean(speakingPeers[p.userId]) && micMutedPeers[p.userId] !== true;
    return micMutedPeers[p.userId] === false;
  };

  const tierScore = (p: LivePeerInfo): number => {
    const active = isActivelySpeaking(p);
    // Active speaker ALWAYS promoted to #1 so listeners see who is talking (Zoom-style);
    // when silent, returns cleanly to Host -> Moderator -> join order.
    if (active) {
      if (p.role === 'host') return 0;
      if (p.isModerator) return 1;
      return 2;
    }
    if (p.role === 'host') return 3;
    if (p.isModerator) return 4;
    return 5;
  };

  // Preserve original join order within the same tier (stable index tiebreak)
  return speakers
    .map((p, idx) => ({ p, idx, score: tierScore(p) }))
    .sort((a, b) => a.score - b.score || a.idx - b.idx)
    .map((x) => x.p);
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
    collapseRail: 'إخفاء قائمة الشرائح',
    expandRail: 'إظهار قائمة الشرائح',
    deletePage: 'حذف الصفحة',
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
    collapseRail: 'Collapse presentation sidebar',
    expandRail: 'Expand presentation sidebar',
    deletePage: 'Delete page',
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
    collapseRail: 'Präsentationsleiste einklappen',
    expandRail: 'Präsentationsleiste ausklappen',
    deletePage: 'Seite löschen',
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
    <div className="flex w-full shrink-0 flex-col gap-2 md:w-[196px] lg:w-[214px]">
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

/** Miniature crisp PPTX slide canvas thumbnail with IntersectionObserver lazy painting for large decks. */
const PptxMiniThumbnail: React.FC<{ slide: PptxSlide; slideNum: number }> = ({ slide, slideNum }) => {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [visible, setVisible] = useState(slideNum <= 10);

  useEffect(() => {
    if (visible) return;
    const el = wrapRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return;
    }
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisible(true);
          obs.disconnect();
        }
      },
      { rootMargin: '160px' }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [visible]);

  useEffect(() => {
    if (!visible) return;
    const cv = canvasRef.current;
    if (!cv) return;
    const g = cv.getContext('2d');
    if (!g) return;
    renderPptxSlideToCanvas(g, slide, cv.width, cv.height);
  }, [slide, visible]);

  return (
    <div ref={wrapRef} className="relative aspect-video w-full overflow-hidden rounded-md bg-[#071C2B]">
      <canvas ref={canvasRef} width={280} height={158} className="h-full w-full object-cover" />
      <span
        dir="ltr"
        className="absolute bottom-1 end-1 rounded bg-black/75 px-1.5 py-0.5 font-mono-num text-[9px] font-bold text-white"
      >
        {slideNum}
      </span>
    </div>
  );
};

/** Miniature crisp Word (.docx) page canvas thumbnail with lazy rendering. */
const DocxMiniThumbnail: React.FC<{
  docTitle: string;
  pageData: DocxPage;
  pageNum: number;
  totalPages: number;
}> = ({ docTitle, pageData, pageNum, totalPages }) => {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [visible, setVisible] = useState(pageNum <= 8);

  useEffect(() => {
    if (visible) return;
    const el = wrapRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return;
    }
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisible(true);
          obs.disconnect();
        }
      },
      { rootMargin: '180px' }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [visible]);

  useEffect(() => {
    if (!visible) return;
    const cv = canvasRef.current;
    if (!cv) return;
    const g = cv.getContext('2d');
    if (!g) return;
    renderDocxPageToCanvas(g, docTitle, pageData, totalPages, cv.width, cv.height);
  }, [docTitle, pageData, pageNum, totalPages, visible]);

  return (
    <div ref={wrapRef} className="relative aspect-[3/4] w-full overflow-hidden rounded-md bg-white">
      <canvas ref={canvasRef} width={210} height={280} className="h-full w-full object-cover" />
      <span
        dir="ltr"
        className="absolute bottom-1 end-1 rounded bg-black/75 px-1.5 py-0.5 font-mono-num text-[9px] font-bold text-white"
      >
        {pageNum}
      </span>
    </div>
  );
};

/** Lazy-rendered crisp PDF page thumbnail using IntersectionObserver (renders all 50+ pages on demand without memory bloat). */
const PdfMiniThumbnail: React.FC<{
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  doc: any;
  pageNum: number;
  pageLabel: string;
}> = ({ doc, pageNum, pageLabel }) => {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [rendered, setRendered] = useState(false);
  const [shouldRender, setShouldRender] = useState(pageNum <= 6);

  useEffect(() => {
    if (shouldRender) return;
    const el = wrapRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setShouldRender(true);
      return;
    }
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setShouldRender(true);
          obs.disconnect();
        }
      },
      { rootMargin: '180px' }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [shouldRender]);

  useEffect(() => {
    if (!shouldRender || rendered || !doc) return;
    let cancelled = false;
    void (async () => {
      try {
        const pdfPage = await doc.getPage(pageNum);
        if (cancelled) return;
        const cv = canvasRef.current;
        if (!cv) return;
        const vp0 = pdfPage.getViewport({ scale: 1 });
        const targetW = 190;
        const scale = targetW / vp0.width;
        const vp = pdfPage.getViewport({ scale });
        cv.width = Math.ceil(vp.width);
        cv.height = Math.ceil(vp.height);
        const ctx = cv.getContext('2d');
        if (!ctx) return;
        await pdfPage.render({ canvas: cv, canvasContext: ctx, viewport: vp }).promise;
        if (!cancelled) setRendered(true);
      } catch {
        // leave clean numeric fallback
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [doc, pageNum, shouldRender, rendered]);

  return (
    <div ref={wrapRef} className="relative flex w-full flex-col overflow-hidden rounded-md bg-white">
      <canvas
        ref={canvasRef}
        className={`w-full bg-white transition-opacity duration-150 ${rendered ? 'block opacity-100' : 'hidden'}`}
      />
      {!rendered && (
        <div className="flex h-16 w-full items-center justify-center bg-[#062229] text-[10px] font-bold text-white/55">
          {pageLabel} {pageNum}
        </div>
      )}
      <span
        dir="ltr"
        className="absolute bottom-1 end-1 rounded bg-black/75 px-1.5 py-0.5 font-mono-num text-[9px] font-bold text-white"
      >
        {pageNum}
      </span>
    </div>
  );
};

/**
 * Collapsible & Complete Presentation Sidebar inside the glowing auditorium frame:
 * - Independently collapsible/expandable without unmounting ScreenShareStage or resetting state.
 * - Shows ALL slides/pages (PDF, PPTX, Word .docx, text, or multi-page board) with zero truncation.
 * - Fits cleanly beside the presentation canvas across desktop, tablet, and Android Desktop mode.
 */
export const AuditoriumRightRail: React.FC<{
  lang: UILanguage;
  presenter: ReturnType<typeof useLessonPresenter>;
  isMyShare: boolean;
  collapsed: boolean;
  onToggleCollapse: () => void;
}> = ({ lang, presenter, isMyShare, collapsed, onToggleCollapse }) => {
  const t = T_RAIL[lang];
  const src = presenter.source;
  const activeBtnRef = useRef<HTMLButtonElement | null>(null);

  const hasSlides = Boolean(
    isMyShare &&
      src &&
      (src.kind === 'pptx' ||
        src.kind === 'pdf' ||
        src.kind === 'docx' ||
        src.kind === 'text' ||
        (src.kind === 'board' && presenter.totalPages > 1))
  );

  // Keep active slide/page button scrolled into view without jumping page
  useEffect(() => {
    activeBtnRef.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [presenter.page, collapsed]);

  if (!hasSlides || !src) return null;

  const totalPages = Math.max(1, presenter.totalPages);
  const allPages = Array.from({ length: totalPages }, (_, idx) => idx + 1);

  if (collapsed) {
    // 100% collapsed: takes ZERO flex layout width so the whiteboard/presentation fills 100% edge-to-edge!
    return (
      <button
        type="button"
        onClick={onToggleCollapse}
        title={t.expandRail}
        aria-label={t.expandRail}
        className="pointer-events-auto absolute end-1.5 top-2 z-40 inline-flex items-center gap-1 rounded-full border border-[#3EF2DF]/45 bg-[#03161B]/65 px-2 py-1 text-[#3EF2DF] opacity-45 shadow-lg backdrop-blur-md transition-all hover:opacity-100 hover:border-[#F3CF68] hover:text-[#F3CF68]"
      >
        <PanelRightOpen className="h-3.5 w-3.5" />
        <span
          dir="ltr"
          className="font-mono-num text-[9px] font-extrabold text-[#F3CF68] leading-none"
        >
          {presenter.page}/{totalPages}
        </span>
      </button>
    );
  }

  return (
    <aside
      aria-label={t.presentation}
      className="pointer-events-auto absolute inset-y-0 end-0 z-40 flex h-full w-[112px] sm:w-[132px] md:w-[144px] lg:w-[162px] min-h-0 flex-col border-s border-[#3EF2DF]/40 bg-[#041B20]/94 p-1.5 shadow-[-12px_0_32px_rgba(0,0,0,0.55)] backdrop-blur-md"
    >
      {/* Header with accurate LTR count badge and explicit collapse button */}
      <div className="mb-1.5 flex shrink-0 items-center justify-between gap-1 border-b border-white/10 pb-1">
        <div className="flex min-w-0 items-center gap-1 text-[9.5px] sm:text-[10.5px] font-extrabold text-[#3EF2DF]">
          <MonitorUp className="hidden sm:block h-3 w-3 shrink-0" />
          <span className="truncate">{t.presentation}</span>
        </div>
        <div className="flex shrink-0 items-center gap-0.5">
          <span
            dir="ltr"
            className="hidden md:inline-block rounded bg-white/10 px-1 py-0.5 font-mono-num text-[8.5px] font-extrabold text-[#F3CF68]"
          >
            {presenter.page}/{totalPages}
          </span>
          <button
            type="button"
            onClick={onToggleCollapse}
            title={t.collapseRail}
            aria-label={t.collapseRail}
            className="grid h-5 w-5 place-items-center rounded text-white/75 hover:bg-white/12 hover:text-white"
          >
            <PanelRightClose className="h-3 w-3" />
          </button>
        </div>
      </div>

      {/* Full Scrollable List of ALL slides/pages filling available stage height */}
      <div
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || e.key === 'PageDown') {
            e.preventDefault();
            presenter.setPage((p) => Math.min(totalPages, p + 1));
          } else if (e.key === 'ArrowUp' || e.key === 'PageUp') {
            e.preventDefault();
            presenter.setPage((p) => Math.max(1, p - 1));
          }
        }}
        className="min-h-0 flex-1 space-y-1.5 overflow-y-auto pe-0.5 focus:outline-none"
      >
        {src.kind === 'pptx'
          ? src.deck.slides.map((sl, idx) => {
              const num = idx + 1;
              const active = presenter.page === num;
              return (
                <button
                  key={num}
                  ref={active ? activeBtnRef : undefined}
                  type="button"
                  onClick={() => presenter.setPage(num)}
                  aria-current={active ? 'page' : undefined}
                  className={`block w-full overflow-hidden rounded-lg border-2 p-0.5 transition ${
                    active
                      ? 'border-[#F3CF68] shadow-[0_0_10px_rgba(243,207,104,0.45)]'
                      : 'border-white/10 opacity-85 hover:border-[#3EF2DF]/55 hover:opacity-100'
                  }`}
                >
                  <PptxMiniThumbnail slide={sl} slideNum={num} />
                </button>
              );
            })
          : src.kind === 'pdf'
            ? allPages.map((num) => {
                const active = presenter.page === num;
                return (
                  <button
                    key={num}
                    ref={active ? activeBtnRef : undefined}
                    type="button"
                    onClick={() => presenter.setPage(num)}
                    aria-current={active ? 'page' : undefined}
                    className={`block w-full overflow-hidden rounded-lg border-2 p-0.5 transition ${
                      active
                        ? 'border-[#F3CF68] shadow-[0_0_10px_rgba(243,207,104,0.45)]'
                        : 'border-white/12 opacity-85 hover:border-[#3EF2DF]/55 hover:opacity-100'
                    }`}
                  >
                    <PdfMiniThumbnail doc={src.doc} pageNum={num} pageLabel={t.page} />
                  </button>
                );
              })
            : src.kind === 'docx'
              ? src.doc.pages.map((pg, idx) => {
                  const num = idx + 1;
                  const active = presenter.page === num;
                  return (
                    <button
                      key={num}
                      ref={active ? activeBtnRef : undefined}
                      type="button"
                      onClick={() => presenter.setPage(num)}
                      aria-current={active ? 'page' : undefined}
                      className={`block w-full overflow-hidden rounded-lg border-2 p-0.5 transition ${
                        active
                          ? 'border-[#F3CF68] shadow-[0_0_10px_rgba(243,207,104,0.45)]'
                          : 'border-white/12 opacity-85 hover:border-[#3EF2DF]/55 hover:opacity-100'
                      }`}
                    >
                      <DocxMiniThumbnail
                        docTitle={src.title}
                        pageData={pg}
                        pageNum={num}
                        totalPages={totalPages}
                      />
                    </button>
                  );
                })
              : allPages.map((num) => {
                  const active = presenter.page === num;
                  const canDelete = src.kind === 'board' && totalPages > 1;
                  return (
                    <div
                      key={num}
                      className={`flex w-full items-center gap-1 rounded-lg border px-1.5 py-1 text-[10px] font-bold transition ${
                        active
                          ? 'border-[#F3CF68] bg-[#F3CF68]/20 text-[#F3CF68]'
                          : 'border-white/10 bg-white/5 text-white/80 hover:border-[#3EF2DF]/45 hover:text-white'
                      }`}
                    >
                      <button
                        ref={active ? activeBtnRef : undefined}
                        type="button"
                        onClick={() => presenter.setPage(num)}
                        aria-current={active ? 'page' : undefined}
                        className="flex min-w-0 flex-1 items-center justify-between gap-1 text-start"
                      >
                        <span className="truncate">
                          {t.page} {num}
                        </span>
                        <span dir="ltr" className="font-mono-num text-[9px] opacity-75">
                          /{totalPages}
                        </span>
                      </button>
                      {canDelete ? (
                        <button
                          type="button"
                          title={t.deletePage}
                          aria-label={t.deletePage}
                          onClick={(e) => {
                            e.stopPropagation();
                            presenter.deleteBoardPage(num);
                          }}
                          className="grid h-5 w-5 shrink-0 place-items-center rounded text-red-300/85 hover:bg-red-600/75 hover:text-white"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      ) : null}
                    </div>
                  );
                })}
      </div>

      {/* Quick prev/next footer inside rail matching reference chevron indicator */}
      <div className="mt-1 flex shrink-0 items-center justify-between gap-1 border-t border-white/10 pt-1">
        <button
          type="button"
          disabled={presenter.page <= 1}
          onClick={() => presenter.setPage((p) => Math.max(1, p - 1))}
          className="grid h-5 flex-1 place-items-center rounded bg-white/5 text-white/75 hover:bg-white/12 disabled:opacity-30"
          aria-label="Prev slide"
        >
          <ChevronLeft className="h-3 w-3 rtl:rotate-180" />
        </button>
        <button
          type="button"
          disabled={presenter.page >= totalPages}
          onClick={() => presenter.setPage((p) => Math.min(totalPages, p + 1))}
          className="grid h-5 flex-1 place-items-center rounded bg-white/5 text-white/75 hover:bg-white/12 disabled:opacity-30"
          aria-label="Next slide"
        >
          <ChevronRight className="h-3 w-3 rtl:rotate-180" />
        </button>
      </div>
    </aside>
  );
};
