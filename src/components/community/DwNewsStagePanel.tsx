import React, { useEffect, useMemo, useRef } from 'react';
import {
  ChevronLeft,
  Pause,
  Play,
  Radio,
  RefreshCw,
  X,
} from 'lucide-react';
import type { RoomNewsState } from '../../services/liveAudioClient';

export interface DwNewsStagePanelProps {
  lang: 'ar' | 'en' | 'de';
  state: RoomNewsState;
  isPresenter: boolean;
  durationSec?: number;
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
    viewerHint: 'يتزامن تلقائياً مع المقدم',
    play: 'تشغيل',
    pause: 'إيقاف مؤقت',
    backToList: 'الأخبار',
    refresh: 'تحديث القائمة',
    close: 'إغلاق',
  },
  en: {
    badge: 'DW · Slow News',
    liveSync: 'Live Sync',
    presenterHint: 'Tap any line to jump there',
    viewerHint: 'Synced live with presenter',
    play: 'Play',
    pause: 'Pause',
    backToList: 'Episodes',
    refresh: 'Refresh list',
    close: 'Close',
  },
  de: {
    badge: 'DW · Langsame Nachrichten',
    liveSync: 'Live-Sync',
    presenterHint: 'Zeile antippen zum Springen',
    viewerHint: 'Live mit Moderator synchronisiert',
    play: 'Abspielen',
    pause: 'Pause',
    backToList: 'Beiträge',
    refresh: 'Liste aktualisieren',
    close: 'Schließen',
  },
} as const;

function formatClock(totalSeconds: number): string {
  const safe = Number.isFinite(totalSeconds) && totalSeconds > 0 ? Math.floor(totalSeconds) : 0;
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export const DwNewsStagePanel: React.FC<DwNewsStagePanelProps> = ({
  lang,
  state,
  isPresenter,
  durationSec,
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

  const segments = useMemo(
    () => (Array.isArray(state.segments) ? state.segments : []),
    [state.segments]
  );

  const estimatedDuration = useMemo(() => {
    if (durationSec && Number.isFinite(durationSec) && durationSec > 0) {
      return durationSec;
    }
    const last = segments[segments.length - 1];
    if (!last) return 0;
    return last.endSec && last.endSec > last.tSec ? last.endSec : last.tSec + 10;
  }, [durationSec, segments]);

  const currentSec = Math.max(0, Number.isFinite(state.timeSec) ? state.timeSec : 0);
  const sliderMax = Math.max(estimatedDuration, currentSec, 1);

  const activeIdx = useMemo(() => {
    if (segments.length === 0) return -1;
    let found = 0;
    for (let i = 0; i < segments.length; i += 1) {
      const seg = segments[i];
      if (currentSec + 0.12 >= seg.tSec) {
        found = i;
      } else {
        break;
      }
    }
    return found;
  }, [currentSec, segments]);

  // Smoothly keep the highlighted karaoke line inside the visible transcript pane.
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
              <span className="inline-flex items-center gap-1 rounded-md border border-emerald-400/30 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-200">
                <span
                  className={`h-1.5 w-1.5 rounded-full bg-emerald-300 ${
                    state.playing ? 'animate-pulse' : ''
                  }`}
                />
                {t.liveSync}
              </span>
            )}
          </div>
        </div>

        {/* Scrubber & Play/Pause row */}
        <div dir="ltr" className="mt-2 flex items-center gap-2 sm:gap-3">
          {isPresenter ? (
            <button
              type="button"
              onClick={onTogglePlay}
              aria-label={state.playing ? t.pause : t.play}
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#F3CF68] text-[#04141B] shadow-lg transition hover:bg-[#FFE082] active:scale-95"
            >
              {state.playing ? (
                <Pause className="h-4 w-4 fill-current" />
              ) : (
                <Play className="h-4 w-4 translate-x-[1px] fill-current" />
              )}
            </button>
          ) : (
            <div className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-[#F3CF68]/35 bg-[#F3CF68]/15 text-[#F3CF68]">
              {state.playing ? (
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
                  className="h-full rounded-full bg-gradient-to-r from-[#D4A738] to-[#F3CF68] transition-[width] duration-300"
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
          className="mt-1 text-[10px] font-medium text-[#9AB8B4]"
        >
          {isPresenter ? t.presenterHint : t.viewerHint}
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
