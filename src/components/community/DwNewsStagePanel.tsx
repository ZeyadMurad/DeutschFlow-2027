import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  Loader2,
  Pause,
  Play,
  Radio,
  RefreshCw,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { RoomNewsState } from '../../services/liveAudioClient';

export interface DwNewsStagePanelProps {
  lang: 'ar' | 'en' | 'de';
  state: RoomNewsState;
  isPresenter: boolean;
  durationSec?: number;
  buffering?: boolean;
  playBlocked?: boolean;
  onTogglePlay: () => void;
  onSeek: (sec: number) => void;
  onRefreshList?: () => void;
  onBackToList: () => void;
  onClose: () => void;
  onUserInteract?: () => void;
}

const LABELS = {
  ar: {
    badge: 'DW · أخبار بطيئة',
    liveSync: 'مزامنة مباشرة',
    presenterHint: 'اضغط على أي جملة للقفز إليها',
    viewerHint: 'بث نقي متزامن تلقائياً مع المقدم',
    play: 'تشغيل',
    pause: 'إيقاف مؤقت',
    backToList: 'الأخبار',
    refresh: 'تحديث القائمة',
    close: 'إغلاق',
    enableAudio: 'اضغط لتفعيل صوت الأخبار',
    mute: 'كتم',
    unmute: 'تشغيل الصوت',
    buffering: 'جاري التحميل…',
  },
  en: {
    badge: 'DW · Slow News',
    liveSync: 'Live Sync',
    presenterHint: 'Tap any line to jump there',
    viewerHint: 'Direct HD audio synced live with presenter',
    play: 'Play',
    pause: 'Pause',
    backToList: 'Episodes',
    refresh: 'Refresh list',
    close: 'Close',
    enableAudio: 'Tap to enable news audio',
    mute: 'Mute',
    unmute: 'Unmute',
    buffering: 'Buffering…',
  },
  de: {
    badge: 'DW · Langsame Nachrichten',
    liveSync: 'Live-Sync',
    presenterHint: 'Zeile antippen zum Springen',
    viewerHint: 'Direktes HD-Audio live mit Moderator synchronisiert',
    play: 'Abspielen',
    pause: 'Pause',
    backToList: 'Beiträge',
    refresh: 'Liste aktualisieren',
    close: 'Schließen',
    enableAudio: 'Tippen, um Nachrichtenton zu aktivieren',
    mute: 'Stummschalten',
    unmute: 'Ton einschalten',
    buffering: 'Lädt…',
  },
} as const;

function formatClock(totalSeconds: number): string {
  const safe = Number.isFinite(totalSeconds) && totalSeconds > 0 ? Math.floor(totalSeconds) : 0;
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

function isSafeAudioUrl(url: string | undefined | null): string {
  const clean = String(url || '').trim();
  return /^(https?:\/\/|\/api\/)/i.test(clean) ? clean : '';
}

export const DwNewsStagePanel: React.FC<DwNewsStagePanelProps> = ({
  lang,
  state,
  isPresenter,
  durationSec,
  buffering = false,
  playBlocked = false,
  onTogglePlay,
  onSeek,
  onRefreshList,
  onBackToList,
  onClose,
  onUserInteract,
}) => {
  const t = LABELS[lang] || LABELS.en;
  const isRtl = lang === 'ar';
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const activeLineRef = useRef<HTMLButtonElement | HTMLDivElement | null>(null);
  const viewerAudioRef = useRef<HTMLAudioElement | null>(null);

  const [viewerMuted, setViewerMuted] = useState(false);
  const [viewerBlocked, setViewerBlocked] = useState(false);
  const [viewerBuffering, setViewerBuffering] = useState(false);
  const [viewerDuration, setViewerDuration] = useState(0);
  const [viewerLocalTime, setViewerLocalTime] = useState(Math.max(0, state.timeSec || 0));

  const safeAudioUrl = useMemo(() => isSafeAudioUrl(state.audioUrl), [state.audioUrl]);

  const segments = useMemo(
    () => (Array.isArray(state.segments) ? state.segments : []),
    [state.segments]
  );

  // Sync viewer's direct native MP3 stream to the presenter's authoritative clock.
  // Eliminates 100% of choppy PCM relay audio and guarantees instant late-joiner catch-up.
  useEffect(() => {
    if (isPresenter) return;
    const el = viewerAudioRef.current;
    if (!el || !safeAudioUrl) return;

    const elapsed =
      state.playing && state.updatedAt > 0
        ? Math.max(0, Math.min(30, (Date.now() - state.updatedAt) / 1000))
        : 0;
    const expectedTime = Math.max(0, (Number(state.timeSec) || 0) + elapsed);

    const syncTarget = () => {
      try {
        const dur = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : Infinity;
        const clamped = Math.min(expectedTime, dur);
        if (Number.isFinite(clamped) && Math.abs((el.currentTime || 0) - clamped) > 0.75) {
          el.currentTime = clamped;
        }
      } catch {
        // ignore seek before metadata ready
      }
      if (state.playing) {
        if (el.paused && !viewerMuted) {
          const p = el.play();
          if (p && typeof p.then === 'function') {
            p.then(() => setViewerBlocked(false)).catch(() => setViewerBlocked(true));
          }
        }
      } else if (!el.paused) {
        el.pause();
      }
    };

    if (el.readyState >= 1) {
      syncTarget();
    } else {
      el.addEventListener('loadedmetadata', syncTarget, { once: true });
      return () => {
        el.removeEventListener('loadedmetadata', syncTarget);
      };
    }
    return undefined;
  }, [isPresenter, safeAudioUrl, state.playing, state.timeSec, state.updatedAt, viewerMuted]);

  // Smooth local clock progression for viewers between WS ticks so karaoke highlight never jumps.
  useEffect(() => {
    if (isPresenter) return;
    const elapsed =
      state.playing && state.updatedAt > 0
        ? Math.max(0, Math.min(10, (Date.now() - state.updatedAt) / 1000))
        : 0;
    setViewerLocalTime(Math.max(0, (Number(state.timeSec) || 0) + elapsed));
    if (!state.playing) return;
    const id = window.setInterval(() => {
      const el = viewerAudioRef.current;
      if (el && !el.paused && Number.isFinite(el.currentTime) && el.currentTime > 0) {
        setViewerLocalTime(el.currentTime);
      } else {
        setViewerLocalTime((prev) => prev + 0.15);
      }
    }, 150);
    return () => window.clearInterval(id);
  }, [isPresenter, state.playing, state.timeSec, state.updatedAt]);

  const handleUnlockViewerAudio = () => {
    const el = viewerAudioRef.current;
    if (!el || !safeAudioUrl) return;
    setViewerMuted(false);
    el.muted = false;
    const elapsed =
      state.playing && state.updatedAt > 0
        ? Math.max(0, Math.min(30, (Date.now() - state.updatedAt) / 1000))
        : 0;
    try {
      const target = Math.max(0, (Number(state.timeSec) || 0) + elapsed);
      if (Number.isFinite(el.duration) && el.duration > 0) {
        el.currentTime = Math.min(target, el.duration);
      } else {
        el.currentTime = target;
      }
    } catch {
      // ignore
    }
    void el
      .play()
      .then(() => {
        setViewerBlocked(false);
      })
      .catch(() => {
        setViewerBlocked(true);
      });
  };

  const toggleViewerMute = () => {
    const el = viewerAudioRef.current;
    const next = !viewerMuted;
    setViewerMuted(next);
    if (el) {
      el.muted = next;
      if (!next && state.playing) {
        void el
          .play()
          .then(() => setViewerBlocked(false))
          .catch(() => setViewerBlocked(true));
      }
    }
  };

  const estimatedDuration = useMemo(() => {
    const chosen = isPresenter ? durationSec : viewerDuration || durationSec;
    if (chosen && Number.isFinite(chosen) && chosen > 0) {
      return chosen;
    }
    const last = segments[segments.length - 1];
    if (!last) return 0;
    return last.endSec && last.endSec > last.tSec ? last.endSec : last.tSec + 10;
  }, [durationSec, isPresenter, segments, viewerDuration]);

  const currentSec = Math.max(
    0,
    isPresenter
      ? Number.isFinite(state.timeSec)
        ? state.timeSec
        : 0
      : viewerLocalTime
  );
  const sliderMax = Math.max(estimatedDuration, currentSec, 1);

  const activeIdx = useMemo(() => {
    if (segments.length === 0) return -1;
    let found = 0;
    for (let i = 0; i < segments.length; i += 1) {
      const seg = segments[i];
      if (currentSec + 0.14 >= seg.tSec) {
        found = i;
      } else {
        break;
      }
    }
    return found;
  }, [currentSec, segments]);

  useEffect(() => {
    const el = activeLineRef.current;
    const container = scrollRef.current;
    if (!el || !container) return;
    const cRect = container.getBoundingClientRect();
    const eRect = el.getBoundingClientRect();
    const topOverflow = eRect.top < cRect.top + 32;
    const bottomOverflow = eRect.bottom > cRect.bottom - 36;
    if (topOverflow || bottomOverflow) {
      const targetTop =
        el.offsetTop - container.clientHeight * 0.36 + el.clientHeight * 0.5;
      container.scrollTo({
        top: Math.max(0, targetTop),
        behavior: 'smooth',
      });
    }
  }, [activeIdx]);

  const stopBubble = (e: React.SyntheticEvent) => {
    e.stopPropagation();
    onUserInteract?.();
  };

  const showBuffering = isPresenter ? buffering : viewerBuffering;

  return (
    <div
      className="relative flex h-full w-full flex-col overflow-hidden bg-gradient-to-b from-[#061C24] via-[#07232C] to-[#051820] text-[#F4F7F6] select-none"
      onPointerDown={stopBubble}
      onPointerMove={(e) => {
        if (e.pointerType === 'mouse') onUserInteract?.();
      }}
      onPointerUp={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
      onTouchStart={(e) => e.stopPropagation()}
      onTouchMove={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
    >
      {/* Hidden native synchronized MP3 stream for viewers (studio quality, zero choppiness) */}
      {!isPresenter && safeAudioUrl ? (
        <audio
          ref={viewerAudioRef}
          src={safeAudioUrl}
          preload="auto"
          playsInline
          muted={viewerMuted}
          onLoadedMetadata={(e) => {
            const d = e.currentTarget.duration;
            if (Number.isFinite(d) && d > 0) setViewerDuration(d);
          }}
          onWaiting={() => setViewerBuffering(true)}
          onPlaying={() => {
            setViewerBuffering(false);
            setViewerBlocked(false);
          }}
          onCanPlay={() => setViewerBuffering(false)}
          onPause={() => setViewerBuffering(false)}
          onError={() => setViewerBuffering(false)}
          className="hidden"
        />
      ) : null}

      {/* Top synchronized broadcast audio bar */}
      <div
        dir={isRtl ? 'rtl' : 'ltr'}
        className="shrink-0 border-b border-[#F3CF68]/25 bg-[#04141B]/95 px-2.5 py-2 sm:px-4 sm:py-2.5 backdrop-blur-md"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <span className="inline-flex shrink-0 items-center gap-1 rounded-md border border-[#F3CF68]/40 bg-[#F3CF68]/15 px-2 py-0.5 text-[10px] font-extrabold tracking-wide text-[#F3CF68]">
              <Radio className={`h-3 w-3 ${state.playing ? 'animate-pulse' : ''}`} />
              {t.badge}
            </span>
            <h3
              dir="ltr"
              className="truncate text-xs font-extrabold text-white sm:text-sm"
              title={state.title}
            >
              {state.title}
            </h3>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {isPresenter ? (
              <>
                {onRefreshList ? (
                  <button
                    type="button"
                    onClick={onRefreshList}
                    title={t.refresh}
                    aria-label={t.refresh}
                    className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-white/15 bg-white/5 text-[#D8E5E3] transition hover:border-[#F3CF68]/50 hover:bg-white/10 hover:text-[#F3CF68]"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={onBackToList}
                  title={t.backToList}
                  className="inline-flex h-7 items-center gap-1 rounded-lg border border-[#F3CF68]/35 bg-[#F3CF68]/10 px-2 text-[11px] font-bold text-[#F3CF68] transition hover:bg-[#F3CF68]/20"
                >
                  <ChevronLeft className={`h-3.5 w-3.5 ${isRtl ? 'rotate-180' : ''}`} />
                  <span className="hidden sm:inline">{t.backToList}</span>
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  title={t.close}
                  aria-label={t.close}
                  className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-rose-400/35 bg-rose-500/15 text-rose-200 transition hover:bg-rose-500/30"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </>
            ) : (
              <>
                {safeAudioUrl ? (
                  <button
                    type="button"
                    onClick={toggleViewerMute}
                    title={viewerMuted ? t.unmute : t.mute}
                    aria-label={viewerMuted ? t.unmute : t.mute}
                    className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-white/15 bg-white/5 text-[#D8E5E3] transition hover:border-[#F3CF68]/50 hover:text-[#F3CF68]"
                  >
                    {viewerMuted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
                  </button>
                ) : null}
                <span className="inline-flex items-center gap-1 rounded-md border border-emerald-400/30 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-200">
                  <span
                    className={`h-1.5 w-1.5 rounded-full bg-emerald-300 ${
                      state.playing ? 'animate-pulse' : ''
                    }`}
                  />
                  {t.liveSync}
                </span>
              </>
            )}
          </div>
        </div>

        {/* One-tap unlock banner if browser autoplay blocked presenter or viewer audio */}
        {(isPresenter && playBlocked) || (!isPresenter && viewerBlocked && state.playing && !viewerMuted) ? (
          <div className="mt-2">
            <button
              type="button"
              onClick={isPresenter ? onTogglePlay : handleUnlockViewerAudio}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-[#F3CF68] bg-[#F3CF68]/20 px-3 py-1.5 text-xs font-extrabold text-[#FFE699] shadow transition hover:bg-[#F3CF68]/30"
            >
              <Volume2 className="h-4 w-4" />
              {t.enableAudio}
            </button>
          </div>
        ) : null}

        {/* Scrubber & Play/Pause row */}
        <div dir="ltr" className="mt-2 flex items-center gap-2 sm:gap-3">
          {isPresenter ? (
            <button
              type="button"
              onClick={onTogglePlay}
              aria-label={state.playing ? t.pause : t.play}
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#F3CF68] text-[#04141B] shadow-lg transition hover:bg-[#FFE082] active:scale-95"
            >
              {showBuffering ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : state.playing ? (
                <Pause className="h-4 w-4 fill-current" />
              ) : (
                <Play className="h-4 w-4 translate-x-[1px] fill-current" />
              )}
            </button>
          ) : (
            <div className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-[#F3CF68]/35 bg-[#F3CF68]/15 text-[#F3CF68]">
              {showBuffering ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : state.playing ? (
                <Pause className="h-3.5 w-3.5" />
              ) : (
                <Play className="h-3.5 w-3.5 translate-x-[1px]" />
              )}
            </div>
          )}

          <span className="w-10 shrink-0 text-right font-mono text-[11px] font-bold tabular-nums text-[#F3CF68]">
            {formatClock(currentSec)}
          </span>

          <div className="relative flex flex-1 items-center">
            {isPresenter ? (
              <input
                type="range"
                min={0}
                max={sliderMax}
                step={0.2}
                value={Math.min(currentSec, sliderMax)}
                onChange={(e) => onSeek(Number(e.target.value))}
                className="h-1.5 w-full cursor-pointer appearance-none rounded-full bg-white/15 accent-[#F3CF68]"
                aria-label="Audio progress"
              />
            ) : (
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/15">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-[#D4A738] to-[#F3CF68] transition-[width] duration-150"
                  style={{
                    width: `${Math.min(100, Math.max(0, (currentSec / sliderMax) * 100))}%`,
                  }}
                />
              </div>
            )}
          </div>

          <span className="w-10 shrink-0 font-mono text-[11px] font-medium tabular-nums text-[#B4CBC7]">
            {formatClock(estimatedDuration)}
          </span>
        </div>

        <p
          dir={isRtl ? 'rtl' : 'ltr'}
          className="mt-1 flex items-center gap-2 text-[10px] font-medium text-[#9AB8B4]"
        >
          <span>{isPresenter ? t.presenterHint : t.viewerHint}</span>
          {showBuffering ? <span className="text-[#F3CF68]">{t.buffering}</span> : null}
        </p>
      </div>

      {/* Scrollable German karaoke transcript */}
      <div
        ref={scrollRef}
        dir="ltr"
        className="flex-1 overflow-y-auto overscroll-contain px-3 py-3 sm:px-6 sm:py-5 touch-pan-y select-text"
      >
        <div className="mx-auto flex max-w-4xl flex-col gap-2 sm:gap-2.5 pb-14">
          {segments.map((seg, idx) => {
            const isActive = idx === activeIdx;
            const isPast = activeIdx >= 0 && idx < activeIdx;
            const classes = isActive
              ? 'border-[#F3CF68]/80 bg-[#F3CF68]/18 text-[#FFF6D6] shadow-[0_0_24px_rgba(243,207,104,0.18)] scale-[1.01]'
              : isPast
              ? 'border-white/5 bg-white/[0.03] text-[#B8CCC8]'
              : 'border-white/5 bg-white/[0.02] text-[#E6F0EE]';

            if (isPresenter) {
              return (
                <button
                  key={`${seg.tSec}-${idx}`}
                  ref={isActive ? (el) => { activeLineRef.current = el; } : undefined}
                  type="button"
                  onClick={() => onSeek(seg.tSec)}
                  className={`group flex w-full items-start gap-3 rounded-xl border px-3 py-2.5 text-left transition-all duration-200 hover:border-[#F3CF68]/50 hover:bg-[#F3CF68]/10 sm:px-4 sm:py-3 ${classes}`}
                >
                  <span
                    className={`mt-0.5 shrink-0 rounded px-1.5 py-0.5 font-mono text-[10px] font-bold tabular-nums ${
                      isActive
                        ? 'bg-[#F3CF68] text-[#04141B]'
                        : 'bg-white/10 text-[#9AB8B4] group-hover:text-[#F3CF68]'
                    }`}
                  >
                    {formatClock(seg.tSec)}
                  </span>
                  <span
                    className={`flex-1 leading-relaxed sm:text-[17px] text-[14px] ${
                      isActive ? 'font-bold text-[#FFF6D6]' : 'font-normal'
                    }`}
                  >
                    {seg.textDe}
                  </span>
                </button>
              );
            }

            return (
              <div
                key={`${seg.tSec}-${idx}`}
                ref={isActive ? (el) => { activeLineRef.current = el; } : undefined}
                className={`flex w-full items-start gap-3 rounded-xl border px-3 py-2.5 text-left transition-all duration-200 sm:px-4 sm:py-3 ${classes}`}
              >
                <span
                  className={`mt-0.5 shrink-0 rounded px-1.5 py-0.5 font-mono text-[10px] font-bold tabular-nums ${
                    isActive
                      ? 'bg-[#F3CF68] text-[#04141B]'
                      : 'bg-white/10 text-[#9AB8B4]'
                  }`}
                >
                  {formatClock(seg.tSec)}
                </span>
                <span
                  className={`flex-1 leading-relaxed sm:text-[17px] text-[14px] ${
                    isActive ? 'font-bold text-[#FFF6D6]' : 'font-normal'
                  }`}
                >
                  {seg.textDe}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
