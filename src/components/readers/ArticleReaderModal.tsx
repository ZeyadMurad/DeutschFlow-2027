import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  BookmarkPlus,
  Check,
  ExternalLink,
  Focus,
  GraduationCap,
  Headphones,
  Heart,
  Languages,
  Loader2,
  Pause,
  Plus,
  Sparkles,
  Volume2,
  X,
} from 'lucide-react';
import type { DictionaryLookupResult, NewsArticle } from '../../types/media';
import { useUserData } from '../../context/UserDataContext';
import { useGlobalAudio } from '../players/GlobalAudioContext';
import {
  fetchArticleDetail,
  translateGermanOnDemand,
  type ArticleDetail,
} from '../../services/api';

interface ArticleReaderModalProps {
  article: NewsArticle | null;
  onClose: () => void;
}

function cleanGermanToken(raw: string): string {
  return raw.replace(/^[„"«(\[\s']+|[.,!?;:»"')\]…\s']+$/g, '').trim();
}

function extractContextSentence(fullText: string, word: string): string {
  if (!fullText) return '';
  const sentences = fullText
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const lower = word.toLowerCase();
  const match = sentences.find((s) => s.toLowerCase().includes(lower));
  return match || fullText;
}

function providerLabel(provider: string): string {
  switch (provider) {
    case 'gemini':
      return 'المعجم الذكي السياقي';
    case 'local_lexicon':
    case 'local_glossary':
      return 'المعجم الألماني المدمج';
    case 'local_compound':
      return 'تحليل الكلمات المركبة';
    case 'mymemory+wiktionary':
      return 'MyMemory + Wiktionary';
    case 'mymemory':
      return 'MyMemory Dictionary';
    default:
      return provider;
  }
}

export const ArticleReaderModal: React.FC<ArticleReaderModalProps> = ({ article, onClose }) => {
  const {
    isFavorite,
    toggleFavorite,
    addVocab,
    recordHistory,
    logLearningActivity,
    addExposureSeconds,
    openLearningEngine,
  } = useUserData();
  const {
    mode,
    status,
    activeArticle,
    playbackRate,
    germanVoices,
    selectedVoiceURI,
    setSelectedVoiceURI,
    playArticleAudio,
    togglePlayPause,
    setPlaybackRate,
  } = useGlobalAudio();

  const [fontSize, setFontSize] = useState<'sm' | 'md' | 'lg' | 'xl'>('md');
  const [focusMode, setFocusMode] = useState(false);
  const [activeReadingSec, setActiveReadingSec] = useState(0);

  // News Studio — full article detail (real video stream + complete text)
  // for ANY magazine: tagesschau via its JSON API, others via HTML extraction.
  const [tsDetail, setTsDetail] = useState<ArticleDetail | null>(null);

  // ZDF heute full-length video: the /video/ page slug maps 1:1 to the
  // m3u8 resolver endpoint (server redirects to Akamai with CORS). This
  // works even when the publisher page itself is blocked server-side.
  // The direct zdfheute.de stream URL is unusable in browsers (its 301
  // redirect hop lacks CORS) — so the proxy ALWAYS wins for ZDF.
  const zdfSlug = useMemo(() => {
    if (article && article.link.includes('zdfheute.de') && article.link.includes('/video/')) {
      const slug = article.link.split('/').pop() || '';
      const s = slug.replace(/\.html?$/i, '');
      if (s) return s;
    }
    const m = tsDetail?.videoUrl?.match(/zdfheute\.de\/api\/video\/([^\/\?]+?)(?:\.m3u8)?(?:\?|$)/i);
    return m ? m[1] : null;
  }, [article, tsDetail]);
  const zdfProxySrc = zdfSlug ? `/api/zdf-stream?slug=${encodeURIComponent(zdfSlug)}` : null;
  // Direct publisher URL: media elements don't need CORS, so native-HLS
  // devices (Android/iOS) play the full-length ZDF broadcast straight away.
  const zdfDirectSrc = zdfSlug ? `https://www.zdfheute.de/api/video/${zdfSlug}.m3u8` : null;
  const nativeHls =
    typeof document !== 'undefined' &&
    Boolean(document.createElement('video').canPlayType('application/vnd.apple.mpegurl'));
  // Safety net: if the direct native stream errors out, swap to the
  // server proxy once (desktop headless edge cases, flaky networks).
  const [proxyFallback, setProxyFallback] = useState(false);

  // HLS streams (ZDF heute etc. ship full-length 2–25 min m3u8 broadcasts).
  // Safari/Android play them natively; desktop Chrome uses hls.js.
  // NOTE: hooks live at the very top — this component has early returns below.
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [videoRealDuration, setVideoRealDuration] = useState<number | null>(null);

  // ------------------------------------------------------------------
  // Live CC translation (YouTube-style): the article's German sentences
  // are timed proportionally over the real video duration and translated
  // to Arabic through the existing /api/translate pipeline, shown as an
  // overlay caption bar on the player. Modes: off / ar / de / both.
  // ------------------------------------------------------------------
  type CcMode = 'off' | 'ar' | 'de' | 'both';
  const [ccMode, setCcMode] = useState<CcMode>('off');
  const [ccMenuOpen, setCcMenuOpen] = useState(false);
  const [ccTime, setCcTime] = useState(0);
  const [ccTranslations, setCcTranslations] = useState<Record<number, string>>({});

  const ccSentences = useMemo(() => {
    const all: Array<{ type: 'paragraph' | 'headline'; text: string }> = [];
    if (tsDetail?.paragraphs?.length) all.push(...tsDetail.paragraphs);
    else if (article?.excerpt) all.push({ type: 'paragraph', text: article.excerpt });
    else if (article) all.push({ type: 'paragraph', text: article.title });
    // Drop Arabic-language blocks (Mediathek-clip fallback notice) BEFORE
    // joining — an Arabic sentence glued to a German one (no period in
    // between) would otherwise eliminate the whole German caption.
    const german = all.filter((b) => !/[\u0600-\u06FF]/.test(b.text));
    const raw = german.map((b) => b.text).join(' ');
    return raw
      .split(/(?<=[\.\!\?\»\“])\s+(?=[A-ZÄÖÜ„»0-9])/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 25 && !/[\u0600-\u06FF]/.test(s))
      .slice(0, 36);
  }, [tsDetail, article]);

  // Sentence timing: word-count-weighted slices of the real duration.
  const ccPlan = useMemo(() => {
    if (!ccSentences.length || !videoRealDuration || videoRealDuration <= 2) return [];
    const totalWords = ccSentences.reduce((n, s) => n + s.split(/\s+/).length, 0) || 1;
    let t = 0;
    return ccSentences.map((de) => {
      const d = (de.split(/\s+/).length / totalWords) * videoRealDuration;
      const item = { t0: t, t1: t + d, de };
      t += d;
      return item;
    });
  }, [ccSentences, videoRealDuration]);

  const ccActive = ccMode !== 'off';
  // Sentence translation straight from the BROWSER: datacenter IPs (Render)
  // are rate-limited by the free translation endpoints, but user devices
  // are not. Google gtx first (no key, CORS open), then our /api/translate.
  const translateSentenceBrowser = async (de: string): Promise<string> => {
    try {
      const r = await fetch(
        `https://translate.googleapis.com/translate_a/single?client=gtx&sl=de&tl=ar&dt=t&q=${encodeURIComponent(de)}`,
        { signal: AbortSignal.timeout(9000) }
      );
      if (r.ok) {
        const j = (await r.json()) as Array<Array<[string, unknown]> | string>;
        const t = (j?.[0] || []) as Array<[string, unknown]>;
        const text = t.map((seg) => (Array.isArray(seg) ? String(seg[0] || '') : '')).join('');
        if (text.trim()) return text;
      }
    } catch {
      // fall through to the server pipeline
    }
    try {
      const r = await fetch('/api/translate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: de, target: 'ar' }),
        signal: AbortSignal.timeout(12_000),
      });
      if (r.ok) {
        const j = (await r.json()) as { translation?: string };
        if (j?.translation) return j.translation;
      }
    } catch {
      // give up for this sentence
    }
    return '';
  };
  // Sequential on-demand translation: first 8 sentences immediately, the
  // rest one-by-one in the background. Failures are counted so the UI can
  // say "unavailable" instead of "translating…" forever.
  const [ccFailed, setCcFailed] = useState(0);
  React.useEffect(() => {
    setCcTranslations({});
    setCcFailed(0);
    if (!ccActive || !ccSentences.length) return;
    let cancelled = false;
    const put = (i: number, v: string, failed: boolean) => {
      if (cancelled) return;
      if (v) setCcTranslations((p) => ({ ...p, [i]: v }));
      if (failed) setCcFailed((n) => n + 1);
    };
    const first = Math.min(8, ccSentences.length);
    for (let i = 0; i < first; i++) {
      translateSentenceBrowser(ccSentences[i])
        .then((v) => put(i, v, !v))
        .catch(() => put(i, '', true));
    }
    let i = first;
    const step = () => {
      if (cancelled || i >= ccSentences.length) return;
      const s = ccSentences[i];
      const idx = i++;
      translateSentenceBrowser(s)
        .then((v) => put(idx, v, !v))
        .catch(() => put(idx, '', true))
        .finally(() => window.setTimeout(step, 500));
    };
    const t = window.setTimeout(step, 900);
    return () => {
      cancelled = true;
      window.clearTimeout(t);
    };
  }, [ccActive, ccSentences]);

  const ccItem = useMemo(
    () => (ccActive ? ccPlan.find((x) => ccTime >= x.t0 && ccTime < x.t1) || null : null),
    [ccActive, ccPlan, ccTime]
  );

  // ------------------------------------------------------------------
  // SPOKEN captions (ASR): cues timed to the ACTUALLY SPOKEN narration.
  // The server runs speech recognition over the publisher's own video and
  // returns utterance-level German cues; the client polls for them while CC
  // is active, shows the proportional fallback meanwhile, and switches to
  // speech-synced captions the moment they are ready.
  // ------------------------------------------------------------------
  type SpokenState = 'idle' | 'polling' | 'ready' | 'unavailable';
  const [spokenState, setSpokenState] = useState<SpokenState>('idle');
  const [spokenReason, setSpokenReason] = useState('');
  const [spokenStageMsg, setSpokenStageMsg] = useState('');
  const [spokenCues, setSpokenCues] = useState<Array<{ t0: number; t1: number; de: string }>>([]);
  const [cueTranslations, setCueTranslations] = useState<Record<string, string>>({});
  const cueFailRef = React.useRef(0);
  const stagedRef = React.useRef(false);
  // The PUBLISHER stream URL (never our playback proxy) is what the server's
  // ASR pipeline is allowed to download and transcribe.
  const spokenSourceUrl = zdfDirectSrc || tsDetail?.videoUrl || article?.videoUrl || '';

  React.useEffect(() => {
    setSpokenCues([]);
    setCueTranslations({});
    setSpokenReason('');
    setSpokenStageMsg('');
    cueFailRef.current = 0;
    stagedRef.current = false;
    if (!ccActive || !spokenSourceUrl || !/^https:\/\//.test(spokenSourceUrl)) {
      setSpokenState('idle');
      return;
    }
    setSpokenState('polling');
    let cancelled = false;
    const startedAt = Date.now();
    // Publisher CDNs that block datacenter IPs (ARD/tagesschau): the device
    // downloads the smallest rendition itself (CORS is open there) and hands
    // the bytes to the server for the same ASR pipeline — once per video.
    const stageFromDevice = async (url: string): Promise<boolean> => {
      try {
        const small = url.replace(/\.(webxxl|webxl|webl|webm)\.h264\.mp4(?=\?|$)/i, '.webs.h264.mp4');
        const target = /\.webs\.h264\.mp4/i.test(small) ? small : url;
        setSpokenStageMsg('يتم تنزيل المقطع من الناشر عبر جهازك للتفريغ الصوتي…');
        const r = await fetch(target, { signal: AbortSignal.timeout(150_000) });
        if (!r.ok) return false;
        const buf = await r.arrayBuffer();
        if (buf.byteLength < 20_000 || buf.byteLength > 46 * 1024 * 1024) return false;
        setSpokenStageMsg('يتم تحليل الكلام المنطوق على الخادم…');
        const up = await fetch(`/api/news/spoken-cues/stage?u=${encodeURIComponent(url)}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/octet-stream' },
          body: buf,
          signal: AbortSignal.timeout(240_000),
        });
        const j = (await up.json()) as { status?: string };
        return j.status === 'processing' || j.status === 'ready';
      } catch {
        return false;
      }
    };
    const poll = async (): Promise<void> => {
      if (cancelled) return;
      try {
        const r = await fetch(`/api/news/spoken-cues?u=${encodeURIComponent(spokenSourceUrl)}`);
        const j = (await r.json()) as {
          status: string;
          cues?: Array<{ t0: number; t1: number; de: string }>;
          reason?: string;
        };
        if (cancelled) return;
        if (j.status === 'ready' && j.cues?.length) {
          setSpokenCues(j.cues);
          setSpokenState('ready');
          setSpokenStageMsg('');
          return;
        }
        if (j.status === 'unavailable') {
          const canStage = /\.(mp4|m3u8)(\?|$)/i.test(spokenSourceUrl) && !stagedRef.current;
          if (canStage) {
            stagedRef.current = true;
            const ok = await stageFromDevice(spokenSourceUrl);
            if (cancelled) return;
            if (ok && Date.now() - startedAt < 300_000) {
              window.setTimeout(poll, 4000);
              return;
            }
            setSpokenReason('تعذر تجهيز المقطع للتفريغ الصوتي من جهازك.');
            setSpokenState('unavailable');
            setSpokenStageMsg('');
            return;
          }
          setSpokenReason(String(j.reason || ''));
          setSpokenState('unavailable');
          setSpokenStageMsg('');
          return;
        }
      } catch {
        // network hiccup — keep polling
      }
      if (Date.now() - startedAt < 300_000) {
        window.setTimeout(poll, 4000);
      } else {
        setSpokenState('unavailable');
        setSpokenReason('انتهت مهلة إعداد التفريغ الصوتي لهذا الفيديو.');
        setSpokenStageMsg('');
      }
    };
    void poll();
    return () => {
      cancelled = true;
    };
  }, [ccActive, spokenSourceUrl]);

  // The active SPOKEN cue at the current playback position.
  const spokenItem = useMemo(
    () => (ccActive ? spokenCues.find((c) => ccTime >= c.t0 && ccTime < c.t1) || null : null),
    [ccActive, spokenCues, ccTime]
  );

  // Translate ONLY the cue currently being spoken — live, on demand, cached
  // by its German text (each cue stays on screen for several seconds).
  React.useEffect(() => {
    if (!spokenItem || ccMode === 'de') return;
    const de = spokenItem.de;
    if (cueTranslations[de]) return;
    let cancelled = false;
    translateSentenceBrowser(de)
      .then((v) => {
        if (cancelled) return;
        if (v) {
          cueFailRef.current = 0;
          setCueTranslations((p) => ({ ...p, [de]: v }));
        } else {
          cueFailRef.current += 1;
        }
      })
      .catch(() => {
        if (!cancelled) cueFailRef.current += 1;
      });
    return () => {
      cancelled = true;
    };
  }, [spokenItem, ccMode]);

  // Effective caption content: once spoken cues are READY they are
  // authoritative (real narration timing — silences stay silent); the
  // proportional plan only fills in until ASR completes or when unavailable.
  const spokenReady = spokenState === 'ready';
  const captionDe = spokenReady ? spokenItem?.de ?? null : ccItem?.de ?? null;
  const captionAr = spokenReady
    ? spokenItem
      ? cueTranslations[spokenItem.de] ||
        (cueFailRef.current >= 4
          ? 'الترجمة الحية غير متاحة من هذه الشبكة حاليًا — جرّب لاحقًا'
          : '… يُترجم الآن')
      : null
    : ccItem
      ? ccTranslations[ccPlan.indexOf(ccItem)] ||
        (ccFailed >= 3
          ? 'الترجمة الحية غير متاحة من هذه الشبكة حاليًا — جرّب لاحقًا'
          : '… يُترجم الآن')
      : null;
  const captionVisible = ccActive && (captionDe || captionAr);
  const ccIdx = ccItem ? ccPlan.indexOf(ccItem) : -1;
  const videoSrcEarly = nativeHls
    ? (proxyFallback ? zdfProxySrc : null) || zdfDirectSrc || tsDetail?.videoUrl || article?.videoUrl || zdfProxySrc
    : zdfProxySrc || tsDetail?.videoUrl || article?.videoUrl || zdfDirectSrc;
  const isHlsEarly = Boolean(
    videoSrcEarly && (videoSrcEarly === zdfProxySrc || /\.m3u8(\?|$)/i.test(videoSrcEarly))
  );
  useEffect(() => {
    const el = videoRef.current;
    if (!el || !videoSrcEarly || !isHlsEarly) return;
    let hls: { destroy: () => void } | null = null;
    let cancelled = false;
    (async () => {
      // First try: the device's native HLS (no CORS needed for media
      // elements). After a native failure (proxyFallback) go straight to
      // hls.js through the same-origin resolver instead.
      if (!proxyFallback && el.canPlayType('application/vnd.apple.mpegurl')) {
        el.src = videoSrcEarly; // native HLS (Android Chrome / iOS Safari)
        return;
      }
      try {
        const mod = await import('hls.js');
        const Hls = mod.default;
        if (cancelled || !Hls?.isSupported()) return;
        const inst = new Hls({ enableWorker: true });
        inst.loadSource(videoSrcEarly);
        inst.attachMedia(el);
        hls = inst;
      } catch {
        // final fallback: try the URL directly
        el.src = videoSrcEarly;
      }
    })();
    return () => {
      cancelled = true;
      hls?.destroy();
    };
  }, [videoSrcEarly, isHlsEarly, proxyFallback]);
  const [tsLoading, setTsLoading] = useState(false);
  const [tsError, setTsError] = useState('');

  // Interactive German dictionary & vocab saving
  const [selectedWord, setSelectedWord] = useState('');
  const [selectedTokenIndex, setSelectedTokenIndex] = useState<string | null>(null);
  const [selectedSentence, setSelectedSentence] = useState('');
  const [translation, setTranslation] = useState('');
  const [lookupDetails, setLookupDetails] = useState<DictionaryLookupResult | null>(null);
  const [translating, setTranslating] = useState(false);
  const [translateError, setTranslateError] = useState('');
  const [noteInput, setNoteInput] = useState('');
  const [savedNotice, setSavedNotice] = useState(false);

  React.useEffect(() => {
    if (article) {
      recordHistory({
        type: 'news',
        title: article.title,
        subtitle: article.sourceName,
        url: article.link,
      });
      setSelectedWord('');
      setSelectedTokenIndex(null);
      setSelectedSentence('');
      setTranslation('');
      setLookupDetails(null);
      setTranslateError('');
      setNoteInput('');
      setSavedNotice(false);
      setActiveReadingSec(0);
      // News Studio import: fetch the full article (video URL + all text
      // blocks) for EVERY magazine article; falls back to the RSS excerpt.
      // The title guards the video match server-side (no promotional teasers).
      setTsDetail(null);
      setTsError('');
      if (/^https:\/\//.test(article.link)) {
        setTsLoading(true);
        fetchArticleDetail(article.link, article.title)
          .then((d) => setTsDetail(d))
          .catch(() => setTsError('تعذر تحميل النص الكامل — يُعرض المقتطف الرسمي.'))
          .finally(() => setTsLoading(false));
      }
    }
  }, [article, recordHistory]);

  // Real active visible reading timer (only ticks when tab visible & user active within last 45s)
  React.useEffect(() => {
    if (!article) return;
    let lastInteraction = Date.now();
    let pendingFlush = 0;
    let totalTracked = 0;
    let markedComplete = false;

    const markActive = () => {
      lastInteraction = Date.now();
    };
    window.addEventListener('pointerdown', markActive);
    window.addEventListener('keydown', markActive);
    window.addEventListener('scroll', markActive, true);

    const tick = window.setInterval(() => {
      const visible = document.visibilityState === 'visible';
      const recentlyActive = Date.now() - lastInteraction <= 45000;
      if (!visible || !recentlyActive) return;

      pendingFlush += 5;
      totalTracked += 5;
      setActiveReadingSec((prev) => prev + 5);
      addExposureSeconds(5);

      if (pendingFlush >= 20) {
        const chunk = pendingFlush;
        pendingFlush = 0;
        const justCompleted = !markedComplete && totalTracked >= 60;
        if (justCompleted) markedComplete = true;
        void logLearningActivity({
          type: 'reading',
          durationSeconds: chunk,
          skill: 'reading',
          sourceId: article.id,
          sourceTitle: article.title,
          cefrLevel: article.cefrLevel,
          articleCompleted: justCompleted,
        });
      }
    }, 5000);

    return () => {
      window.clearInterval(tick);
      window.removeEventListener('pointerdown', markActive);
      window.removeEventListener('keydown', markActive);
      window.removeEventListener('scroll', markActive, true);
      if (pendingFlush >= 5) {
        void logLearningActivity({
          type: 'reading',
          durationSeconds: pendingFlush,
          skill: 'reading',
          sourceId: article.id,
          sourceTitle: article.title,
          cefrLevel: article.cefrLevel,
          articleCompleted: !markedComplete && totalTracked >= 45,
        });
      }
    };
  }, [article, addExposureSeconds, logLearningActivity]);

  const titleTokens = useMemo(() => {
    if (!article) return [];
    return article.title.split(/(\s+)/);
  }, [article]);

  const bodyTokens = useMemo(() => {
    if (!article) return [];
    return article.excerpt.split(/(\s+)/);
  }, [article]);

  if (!article) return null;

  const isThisPlayingOriginal =
    mode === 'article_original' && activeArticle?.id === article.id && status === 'playing';
  const isThisPlayingTts =
    mode === 'article_tts' && activeArticle?.id === article.id && status === 'playing';
  const isThisActive =
    (mode === 'article_original' || mode === 'article_tts') && activeArticle?.id === article.id;

  const isFav = isFavorite('articles', article.id);
  const isReadLater = isFavorite('readLater', article.id);

  const fontSizeClass =
    fontSize === 'sm'
      ? 'text-base'
      : fontSize === 'md'
      ? 'text-lg'
      : fontSize === 'lg'
      ? 'text-xl'
      : 'text-2xl';

  // tagesschau import — video-top layout data (stream falls back to list data)
  const isTsVideoArticle = Boolean(article && (article.sourceId === 'tagesschau' || article.videoUrl));
  const videoSrc = nativeHls
    ? (proxyFallback ? zdfProxySrc : null) || zdfDirectSrc || tsDetail?.videoUrl || article?.videoUrl || zdfProxySrc
    : zdfProxySrc || tsDetail?.videoUrl || article?.videoUrl || zdfDirectSrc;
  const videoPoster = tsDetail?.videoPoster || article?.videoPoster || null;
  const tsKicker = tsDetail?.kicker || article?.kicker || '';
  const isHls = Boolean(
    videoSrc && (videoSrc === zdfProxySrc || /\.m3u8(\?|$)/i.test(videoSrc))
  );

  const fmtDuration = (s: number) => {
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = Math.round(s % 60);
    return h > 0
      ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`
      : `${m}:${String(sec).padStart(2, '0')}`;
  };
  // Real measured duration wins — JSON-LD may describe a different clip
  // (e.g. vertical reels) than what actually plays.
  const shownDuration =
    (videoRealDuration && videoRealDuration > 1 ? Math.round(videoRealDuration) : null) ||
    tsDetail?.videoDuration ||
    null;

  // Shared tappable-token renderer: every German word opens the dictionary
  const renderTappableTokens = (text: string, keyPrefix: string, sourceBlock: string) =>
    text.split(/(\s+)/).map((tok, i) => {
      if (/^\s+$/.test(tok)) return <React.Fragment key={`${keyPrefix}_${i}`}>{tok}</React.Fragment>;
      const tKey = `${keyPrefix}_${i}`;
      const active = selectedTokenIndex === tKey;
      return (
        <button
          key={tKey}
          type="button"
          onClick={() => handleWordClick(tok, tKey, sourceBlock)}
          className={`inline rounded-md px-0.5 transition-colors cursor-pointer text-start ${
            active
              ? 'bg-[#C8962E]/30 text-[#093D38] dark:text-[#E8C35A] ring-1 ring-[#C8962E]'
              : 'hover:bg-[#C8962E]/20 focus:bg-[#C8962E]/25'
          }`}
          title="اضغط لترجمة هذه الكلمة وحفظها"
        >
          {tok}
        </button>
      );
    });

  const speakWordDe = (word: string) => {
    if (!word.trim() || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    const utt = new SpeechSynthesisUtterance(word);
    utt.lang = 'de-DE';
    utt.rate = 0.9;
    const chosen = germanVoices.find((v) => v.voiceURI === selectedVoiceURI) || germanVoices[0];
    if (chosen) utt.voice = chosen;
    window.speechSynthesis.speak(utt);
  };

  const performLookup = async (word: string, contextSentence: string) => {
    setTranslating(true);
    setTranslateError('');
    setSavedNotice(false);
    try {
      const res = await translateGermanOnDemand(word, 'ar', contextSentence);
      setLookupDetails(res);
      setTranslation(res.translation);
    } catch (e) {
      setLookupDetails(null);
      setTranslation('');
      setTranslateError(
        e instanceof Error
          ? e.message
          : 'تعذرت الترجمة الفورية حالياً. يمكنك إدخال المعنى يدوياً وحفظ الكلمة.'
      );
    } finally {
      setTranslating(false);
    }
  };

  const handleWordClick = (rawToken: string, tokenKey: string, sourceBlock: string) => {
    const cleaned = cleanGermanToken(rawToken);
    if (!cleaned || cleaned.length < 2) return;
    const context = extractContextSentence(sourceBlock, cleaned) || article.excerpt || article.title;
    setSelectedWord(cleaned);
    setSelectedTokenIndex(tokenKey);
    setSelectedSentence(context);
    void performLookup(cleaned, context);
  };

  const handleManualTranslate = () => {
    const word = cleanGermanToken(selectedWord);
    if (!word) return;
    const context =
      selectedSentence.trim() ||
      extractContextSentence(article.excerpt, word) ||
      article.title;
    setSelectedWord(word);
    setSelectedSentence(context);
    void performLookup(word, context);
  };

  const handleSaveVocab = () => {
    if (!selectedWord.trim()) return;
    const posLower = (lookupDetails?.partOfSpeech || '').toLowerCase();
    const inferredCategory = posLower.includes('noun') || posLower.includes('اسم')
      ? 'noun'
      : posLower.includes('verb') || posLower.includes('فعل')
      ? 'verb'
      : posLower.includes('adj') || posLower.includes('صف')
      ? 'adjective'
      : 'other';

    addVocab({
      word: selectedWord.trim(),
      translation: translation.trim() || '—',
      sentence: selectedSentence.trim() || article.excerpt || article.title,
      sourceTitle: `${article.sourceName}: ${article.title}`,
      sourceUrl: article.link,
      note: noteInput.trim() || undefined,
      lemma: lookupDetails?.lemma,
      partOfSpeech: lookupDetails?.partOfSpeech,
      wordCategory: inferredCategory,
      article: lookupDetails?.article,
      plural: lookupDetails?.plural,
      cefrLevel: article.cefrLevel,
    });
    setSavedNotice(true);
    setNoteInput('');
  };

  const handleOpenLearningEngine = () => {
    openLearningEngine({
      sourceId: article.id,
      contentType: 'article',
      title: article.title,
      text: article.excerpt || article.title,
      sourceName: article.sourceName,
      sourceUrl: article.link,
      audioUrl: article.audioUrl,
      difficulty: 'original',
      targetCefr: article.cefrLevel || 'B1',
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-2 sm:p-6 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label={article.title}
    >
      <div className="bg-[#FAF7F0] dark:bg-[#05231F] text-[#1A2421] dark:text-[#F4EFE3] w-full max-w-4xl rounded-2xl border border-[#0E4B4B]/20 dark:border-[#3EF2DF]/24 shadow-2xl overflow-hidden my-auto">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-4 sm:px-6 py-3.5 bg-[#093D38] text-[#F7F3EA]">
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-xs font-medium text-[#F7F3EA]/85 truncate">
              {article.sourceName} · {new Date(article.publishedAt).toLocaleString('de-DE')}
            </span>
            {activeReadingSec > 0 && (
              <span className="text-[11px] font-mono-num text-[#7FF9EB] shrink-0">
                · {Math.floor(activeReadingSec / 60)}:{String(activeReadingSec % 60).padStart(2, '0')} قراءة نشطة
              </span>
            )}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleOpenLearningEngine}
              className="px-3 py-1.5 rounded-lg bg-gradient-to-r from-[#E8C35A] to-[#C8962E] text-[#041B18] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer hover:brightness-105 whitespace-nowrap"
            >
              <GraduationCap className="w-3.5 h-3.5" />
              <span>تعلّم هذا المحتوى</span>
            </button>
            <button
              type="button"
              onClick={() => setFocusMode((f) => !f)}
              className={`px-2.5 py-1 rounded-lg text-xs font-medium inline-flex items-center gap-1 cursor-pointer ${
                focusMode ? 'bg-[#C8962E] text-white' : 'bg-white/10 text-[#F7F3EA] hover:bg-white/20'
              }`}
              title="وضع التركيز"
            >
              <Focus className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{focusMode ? 'إنهاء التركيز' : 'وضع التركيز'}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Audio & Reading Controls */}
        <div className="bg-white dark:bg-[#072B26] border-b border-[#0E4B4B]/10 dark:border-[#3EF2DF]/24 px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {article.audioUrl && (
              <button
                type="button"
                onClick={() =>
                  isThisPlayingOriginal ? togglePlayPause() : playArticleAudio(article, false)
                }
                className="px-3 py-1.5 rounded-xl bg-[#0E4B4B] text-white text-xs font-medium inline-flex items-center gap-1.5 hover:bg-[#093535] cursor-pointer"
              >
                {isThisPlayingOriginal ? <Pause className="w-3.5 h-3.5" /> : <Headphones className="w-3.5 h-3.5" />}
                <span>تسجيل صوتي أصلي ({article.sourceName})</span>
              </button>
            )}

            <button
              type="button"
              onClick={() =>
                isThisActive && mode === 'article_tts' ? togglePlayPause() : playArticleAudio(article, true)
              }
              className={`px-3 py-1.5 rounded-xl text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer ${
                isThisPlayingTts
                  ? 'bg-[#D85A40] text-white'
                  : 'bg-[#D85A40]/12 text-[#D85A40] hover:bg-[#D85A40]/20'
              }`}
            >
              {isThisPlayingTts ? <Pause className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
              <span>
                {isThisPlayingTts
                  ? 'إيقاف النطق الآلي'
                  : isThisActive && mode === 'article_tts'
                  ? 'استئناف النطق (de-DE)'
                  : 'استماع نطق آلي (de-DE TTS)'}
              </span>
            </button>

            <div className="flex items-center gap-1 bg-[#F7F3EA] dark:bg-[#041B18] rounded-lg px-2 py-1 text-xs">
              <span className="text-[#52615D] dark:text-[#9EC5BE]">السرعة:</span>
              {[0.75, 1, 1.25].map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setPlaybackRate(r)}
                  className={`px-1.5 py-0.5 rounded font-mono-num cursor-pointer ${
                    playbackRate === r ? 'bg-[#0E4B4B] text-white' : 'text-[#1A2421] dark:text-[#F4EFE3]'
                  }`}
                >
                  {r}x
                </button>
              ))}
            </div>

            {germanVoices.length > 0 && (
              <select
                value={selectedVoiceURI}
                onChange={(e) => setSelectedVoiceURI(e.target.value)}
                aria-label="German TTS Voice"
                className="text-xs bg-[#F7F3EA] dark:bg-[#041B18] border border-[#0E4B4B]/15 dark:border-[#3EF2DF]/24 rounded-lg px-2 py-1 max-w-[160px]"
              >
                {germanVoices.map((v) => (
                  <option key={v.voiceURI} value={v.voiceURI}>
                    {v.name} ({v.lang})
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="flex items-center gap-1 bg-[#F7F3EA] dark:bg-[#041B18] rounded-lg p-1 text-xs">
            {(['sm', 'md', 'lg', 'xl'] as const).map((sz) => (
              <button
                key={sz}
                type="button"
                onClick={() => setFontSize(sz)}
                className={`px-2 py-0.5 rounded font-medium cursor-pointer ${
                  fontSize === sz ? 'bg-[#0E4B4B] text-white' : 'text-[#52615D] dark:text-[#9EC5BE]'
                }`}
              >
                {sz.toUpperCase()}
              </button>
            ))}
          </div>
        </div>

        {/* Reading body */}
        <div className="p-5 sm:p-8 max-h-[75vh] overflow-y-auto space-y-6">
          <div className="max-w-2xl mx-auto space-y-4">
            {/* tagesschau-style article experience: VIDEO ON TOP, text below —
                real playback: starts immediately (muted autoplay, unmute by tap) */}
            {videoSrc && (
              <figure className="space-y-1.5">
                <div className="relative">
                  <video
                    key={videoSrc}
                    ref={videoRef}
                    src={isHls ? undefined : videoSrc}
                    poster={videoPoster || undefined}
                    controls
                    autoPlay
                    muted
                    playsInline
                    preload="auto"
                    onLoadedMetadata={(e) => {
                      const d = e.currentTarget.duration;
                      if (Number.isFinite(d) && d > 1) setVideoRealDuration(d);
                    }}
                    onTimeUpdate={(e) => setCcTime(e.currentTarget.currentTime)}
                    onError={() => {
                      if (!proxyFallback && zdfProxySrc) setProxyFallback(true);
                    }}
                    className="w-full aspect-video rounded-xl border border-[#0E4B4B]/15 dark:border-[#3EF2DF]/24 bg-black shadow-md"
                    aria-label={article.title}
                  />
                  {/* Live CC translation — YouTube-style overlay + mode menu */}
                  <div className="absolute top-2.5 right-2.5 z-20 flex items-center gap-1.5">
                    {ccMode !== 'off' && (
                      <span className="rounded-md bg-black/75 px-1.5 py-0.5 text-[10px] font-bold text-[#F7DF8A] pointer-events-none">
                        {ccMode.toUpperCase()}
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => setCcMenuOpen((o) => !o)}
                      className={`rounded-md px-2 py-1 text-[11px] font-bold cursor-pointer transition-colors ${
                        ccMode !== 'off'
                          ? 'bg-[#C8962E] text-white hover:bg-[#B2821F]'
                          : 'bg-black/70 text-white hover:bg-black/85'
                      }`}
                      title="ترجمة حية للفيديو (نمط الترجمة الفرعية)"
                    >
                      CC
                    </button>
                    {ccMenuOpen && (
                      <div className="absolute top-full right-0 mt-1.5 w-40 rounded-xl bg-white dark:bg-[#0B3C35] border border-[#0E4B4B]/15 dark:border-[#3EF2DF]/25 shadow-xl p-1.5 flex flex-col z-30">
                        <p className="text-[10px] font-semibold text-[#52615D] dark:text-[#9EC5BE] px-2 py-1">
                          ترجمة الفيديو:
                        </p>
                        {([
                          ['off', 'إيقاف'],
                          ['ar', 'عربي (مترجم)'],
                          ['de', 'ألماني (نص)'],
                          ['both', 'مزدوج AR+DE'],
                        ] as Array<[CcMode, string]>).map(([m, label]) => (
                          <button
                            key={m}
                            type="button"
                            onClick={() => {
                              setCcMode(m);
                              setCcMenuOpen(false);
                            }}
                            className={`text-start px-2 py-1.5 rounded-lg text-xs font-medium cursor-pointer hover:bg-[#C8962E]/15 ${
                              ccMode === m ? 'text-[#C8962E] font-bold' : 'text-[#1A2421] dark:text-[#F4EFE3]'
                            }`}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                  {captionVisible && (
                    <div className="absolute bottom-2.5 inset-x-2.5 z-10 rounded-xl bg-black/75 px-3.5 py-2 text-center pointer-events-none shadow-lg">
                      {(ccMode === 'de' || ccMode === 'both') && captionDe && (
                        <p dir="ltr" lang="de" className="text-[13px] leading-snug text-white font-medium">
                          {captionDe}
                        </p>
                      )}
                      {ccMode !== 'de' && captionAr && (
                        <p dir="rtl" lang="ar" className="text-[13px] leading-snug text-[#F7DF8A] font-semibold">
                          {captionAr}
                        </p>
                      )}
                    </div>
                  )}
                  {/* Full-length badge — mirrors the publisher's real runtime */}
                  {shownDuration && shownDuration > 60 && (
                    <span className="absolute top-2.5 left-2.5 z-10 rounded-lg bg-black/70 px-2.5 py-1 text-xs font-bold text-white font-mono-num pointer-events-none">
                      {fmtDuration(shownDuration)}
                    </span>
                  )}
                </div>
                {shownDuration && shownDuration > 60 && (
                  <p className="text-[11px] text-[#52615D] dark:text-[#9EC5BE] text-center">
                    الفيديو الكامل بنفس مدة الموقع: {fmtDuration(shownDuration)}
                  </p>
                )}
                {(tsDetail?.mediaCaption || tsDetail?.attribution || videoPoster) && (
                  <figcaption className="space-y-1 pt-0.5">
                    {tsDetail?.mediaCaption && (
                      <p
                        className="text-sm text-[#1A2421] dark:text-[#F4EFE3] leading-relaxed"
                        dir="ltr"
                        lang="de"
                      >
                        {tsDetail.mediaCaption}
                      </p>
                    )}
                    <p
                      className="text-xs italic text-[#52615D] dark:text-[#9EC5BE]"
                      dir="ltr"
                      lang="de"
                    >
                      {tsDetail?.attribution ||
                        `${article.sourceName}, ${new Date(article.publishedAt).toLocaleDateString('de-DE')} • ${new Date(article.publishedAt).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })} Uhr`}
                    </p>
                  </figcaption>
                )}
              </figure>
            )}
            {ccActive && videoSrc && (
              <p className="text-[11px] text-[#52615D] dark:text-[#9EC5BE] text-center" dir="rtl">
                {spokenState === 'ready' &&
                  '✓ الترجمة متزامنة مع الكلام المنطوق في الفيديو'}
                {spokenState === 'polling' &&
                  (spokenStageMsg ||
                    '… يتم تجهيز الترجمة المتزامنة مع الكلام المنطوق (تفريغ صوتي آلي) — تُعرض حاليًا ترجمة تقديرية')}
                {spokenState === 'unavailable' &&
                  (spokenReason
                    ? `الترجمة المتزامنة غير متاحة (${spokenReason}) — تُعرض ترجمة تقديرية للنص`
                    : 'الترجمة المتزامنة غير متاحة لهذا الفيديو — تُعرض ترجمة تقديرية')}
              </p>
            )}

            {article.imageUrl && !focusMode && !videoSrc && (
              <img
                src={article.imageUrl}
                alt={article.title}
                referrerPolicy="no-referrer"
                className="w-full max-h-72 object-cover rounded-xl border border-[#0E4B4B]/10 dark:border-[#3EF2DF]/24"
              />
            )}

            {tsKicker && (
              <div
                className="text-sm font-medium text-[#52615D] dark:text-[#9EC5BE]"
                dir="ltr"
                lang="de"
              >
                {tsKicker}
              </div>
            )}

            {/* Tappable German Headline */}
            <h2
              className="text-2xl sm:text-3xl font-editorial font-bold text-[#155FA0] dark:text-[#7FB7EE] leading-snug"
              dir="ltr"
              lang="de"
            >
              {titleTokens.map((tok, i) => {
                if (/^\s+$/.test(tok)) return <React.Fragment key={i}>{tok}</React.Fragment>;
                const tKey = `title_${i}`;
                const active = selectedTokenIndex === tKey;
                return (
                  <button
                    key={tKey}
                    type="button"
                    onClick={() => handleWordClick(tok, tKey, article.title)}
                    className={`inline rounded-md px-0.5 transition-colors cursor-pointer text-start ${
                      active
                        ? 'bg-[#C8962E]/30 text-[#093D38] dark:text-[#E8C35A] ring-1 ring-[#C8962E]'
                        : 'hover:bg-[#C8962E]/20'
                    }`}
                    title="اضغط لترجمة هذه الكلمة وحفظها"
                  >
                    {tok}
                  </button>
                );
              })}
            </h2>

            <div className="text-xs text-[#52615D] dark:text-[#9EC5BE] bg-[#EFE8D8]/75 dark:bg-[#08352F] rounded-xl px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
              <span>
                {tsDetail
                  ? 'النص الكامل الرسمي من tagesschau — اضغط على أي كلمة ألمانية للترجمة الفورية والحفظ.'
                  : tsLoading
                  ? 'جارٍ استيراد النص الكامل والفيديو من tagesschau...'
                  : tsError
                  ? tsError
                  : isTsVideoArticle
                  ? 'جاهز — الفيديو الأصلي أعلاه مع المقتطف الرسمي.'
                  : article.audioUrl
                  ? 'الصوت المتاح: تسجيل صوتي أصلي من المصدر الرسمي'
                  : 'ملاحظة: يتم عرض المقتطف المتاح رسمياً من خلاصة RSS — اضغط على أي كلمة ألمانية للترجمة الفورية والحفظ.'}
              </span>
              <a
                href={article.link}
                target="_blank"
                rel="noopener noreferrer"
                className="text-[#0E4B4B] dark:text-[#7FF9EB] font-semibold inline-flex items-center gap-1 hover:underline shrink-0"
              >
                <span>قراءة المقال الأصلي كاملاً</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>

            {/* Interactive German Prose (tap any word!) — full tagesschau text when imported */}
            {tsDetail && tsDetail.paragraphs.length > 0 ? (
              <div className="space-y-4">
                {tsDetail.paragraphs.map((para, idx) =>
                  para.type === 'headline' ? (
                    <h3
                      key={idx}
                      dir="ltr"
                      lang="de"
                      className={`${fontSizeClass} font-editorial font-semibold text-[#0E4B4B] dark:text-[#7FF9EB] leading-snug pt-1`}
                    >
                      {renderTappableTokens(para.text, `ts_h_${idx}`, para.text)}
                    </h3>
                  ) : (
                    <p
                      key={idx}
                      className={`${fontSizeClass} ${
                        idx === 0
                          ? 'font-bold text-[#0B2E50] dark:text-[#CFE3F5] leading-relaxed'
                          : 'leading-relaxed'
                      } text-[#1A2421] dark:text-[#F4EFE3] font-german select-text`}
                      dir="ltr"
                      lang="de"
                    >
                      {renderTappableTokens(para.text, `ts_p_${idx}`, para.text)}
                    </p>
                  )
                )}
              </div>
            ) : (
            <p
              className={`${fontSizeClass} leading-relaxed text-[#1A2421] dark:text-[#F4EFE3] font-german select-text`}
              dir="ltr"
              lang="de"
            >
              {bodyTokens.map((tok, i) => {
                if (/^\s+$/.test(tok)) return <React.Fragment key={i}>{tok}</React.Fragment>;
                const tKey = `body_${i}`;
                const active = selectedTokenIndex === tKey;
                return (
                  <button
                    key={tKey}
                    type="button"
                    onClick={() => handleWordClick(tok, tKey, article.excerpt)}
                    className={`inline rounded-md px-0.5 transition-colors cursor-pointer text-start ${
                      active
                        ? 'bg-[#C8962E]/30 text-[#093D38] dark:text-[#E8C35A] ring-1 ring-[#C8962E]'
                        : 'hover:bg-[#C8962E]/20 focus:bg-[#C8962E]/25'
                    }`}
                    title="اضغط لترجمة هذه الكلمة وحفظها"
                  >
                    {tok}
                  </button>
                );
              })}
            </p>
            )}

            {/* Upgraded Compact German Dictionary Panel */}
            {!focusMode && (
              <div className="bg-white dark:bg-[#072B26] rounded-2xl border border-[#0E4B4B]/18 dark:border-[#3EF2DF]/24 shadow-sm p-4 sm:p-5 space-y-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-sm font-semibold text-[#0E4B4B] dark:text-[#7FF9EB]">
                    <Languages className="w-4 h-4 text-[#D85A40]" />
                    <span>المعجم الألماني المتكامل والترجمة السياقية</span>
                  </div>
                  {lookupDetails?.provider && (
                    <span className="text-[11px] px-2 py-0.5 rounded-md bg-[#F7F3EA] dark:bg-[#041B18] text-[#52615D] dark:text-[#9EC5BE] border border-[#0E4B4B]/10 dark:border-[#3EF2DF]/24">
                      {providerLabel(lookupDetails.provider)}
                      {lookupDetails.cached ? ' · مخزن مؤقتاً' : ''}
                    </span>
                  )}
                </div>

                {/* Word Input + Translate + Speak */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <input
                      type="text"
                      value={selectedWord}
                      onChange={(e) => setSelectedWord(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleManualTranslate();
                        }
                      }}
                      placeholder="اضغط على كلمة في النص أو اكتبها هنا..."
                      dir="ltr"
                      className="flex-1 min-w-0 px-3 py-2 rounded-xl bg-[#F7F3EA] dark:bg-[#041B18] border border-[#0E4B4B]/15 dark:border-[#3EF2DF]/24 text-sm font-german font-semibold text-[#093D38] dark:text-[#E8C35A]"
                    />
                    {selectedWord.trim() && (
                      <button
                        type="button"
                        onClick={() => speakWordDe(selectedWord)}
                        aria-label="Pronounce selected word"
                        title="نطق الكلمة بالألمانية"
                        className="p-2.5 rounded-xl bg-[#F7F3EA] dark:bg-[#041B18] border border-[#0E4B4B]/15 dark:border-[#3EF2DF]/24 text-[#0E4B4B] dark:text-[#7FF9EB] hover:bg-[#EFE8D8] dark:hover:bg-[#0B3C35] cursor-pointer shrink-0"
                      >
                        <Volume2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>

                  <div className="flex gap-2 min-w-0">
                    <input
                      type="text"
                      value={translation}
                      onChange={(e) => setTranslation(e.target.value)}
                      placeholder="المعنى بالعربية..."
                      className="flex-1 min-w-0 px-3 py-2 rounded-xl bg-[#F7F3EA] dark:bg-[#041B18] border border-[#0E4B4B]/15 dark:border-[#3EF2DF]/24 text-sm font-semibold text-[#1A2421] dark:text-[#F4EFE3]"
                    />
                    <button
                      type="button"
                      onClick={handleManualTranslate}
                      disabled={translating || !selectedWord.trim()}
                      className="px-3.5 py-2 rounded-xl bg-[#0E4B4B] text-white text-xs font-semibold hover:bg-[#093535] disabled:opacity-50 cursor-pointer shrink-0 inline-flex items-center gap-1.5"
                    >
                      {translating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'ترجم'}
                    </button>
                  </div>
                </div>

                {/* Rich Lexical Breakdown Card */}
                {translating && (
                  <div className="flex items-center gap-2 text-xs text-[#52615D] dark:text-[#9EC5BE] bg-[#FAF7F0] dark:bg-[#05231F] rounded-xl px-3.5 py-2.5 border border-[#0E4B4B]/10 dark:border-[#3EF2DF]/24">
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-[#0E4B4B] dark:text-[#7FF9EB]" />
                    <span>جارٍ تحليل الكلمة والبحث في المعجم...</span>
                  </div>
                )}

                {!translating && lookupDetails && (
                  <div className="bg-[#FAF7F0] dark:bg-[#05231F] rounded-xl border border-[#0E4B4B]/12 dark:border-[#3EF2DF]/24 p-3.5 space-y-2 text-xs">
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
                      <div>
                        <span className="text-[#52615D] dark:text-[#9EC5BE]">الكلمة المحددة: </span>
                        <strong className="font-german text-[#093D38] dark:text-[#E8C35A]" dir="ltr">
                          {lookupDetails.word}
                        </strong>
                      </div>

                      {lookupDetails.lemma && (
                        <div>
                          <span className="text-[#52615D] dark:text-[#9EC5BE]">الأساس (Lemma): </span>
                          <strong className="font-german text-[#0E4B4B] dark:text-[#7FF9EB]" dir="ltr">
                            {lookupDetails.article ? `${lookupDetails.article} ` : ''}
                            {lookupDetails.lemma}
                          </strong>
                        </div>
                      )}

                      {lookupDetails.partOfSpeech && (
                        <div>
                          <span className="text-[#52615D] dark:text-[#9EC5BE]">نوع الكلمة: </span>
                          <span className="font-semibold text-[#1A2421] dark:text-[#F4EFE3]">{lookupDetails.partOfSpeech}</span>
                        </div>
                      )}

                      {lookupDetails.plural && (
                        <div>
                          <span className="text-[#52615D] dark:text-[#9EC5BE]">الجمع: </span>
                          <strong className="font-german text-[#0E4B4B] dark:text-[#7FF9EB]" dir="ltr">
                            {lookupDetails.plural}
                          </strong>
                        </div>
                      )}
                    </div>

                    {lookupDetails.explanation && (
                      <p className="text-[#1A2421] dark:text-[#F4EFE3] leading-relaxed border-t border-[#0E4B4B]/8 dark:border-[#3EF2DF]/24 pt-2">
                        <BookOpen className="w-3.5 h-3.5 inline-block me-1.5 text-[#C8962E]" />
                        {lookupDetails.explanation}
                      </p>
                    )}

                    {lookupDetails.alternatives && lookupDetails.alternatives.length > 0 && (
                      <p className="text-[#52615D] dark:text-[#9EC5BE]">
                        معانٍ أخرى: <span className="text-[#1A2421] dark:text-[#F4EFE3] font-medium">{lookupDetails.alternatives.join(' · ')}</span>
                      </p>
                    )}
                  </div>
                )}

                {translateError && (
                  <p className="text-xs text-[#D85A40] bg-[#D85A40]/8 border border-[#D85A40]/20 rounded-xl px-3 py-2">
                    {translateError}
                  </p>
                )}

                {/* Original Context Sentence Preview */}
                {selectedSentence && selectedWord && (
                  <div className="text-xs bg-[#F7F3EA]/70 border border-[#0E4B4B]/10 dark:border-[#3EF2DF]/24 rounded-xl px-3 py-2 space-y-0.5">
                    <span className="text-[11px] font-semibold text-[#52615D] dark:text-[#9EC5BE]">الجملة الأصلية (السياق):</span>
                    <p className="font-german text-[#1A2421] dark:text-[#F4EFE3] leading-relaxed" dir="ltr" lang="de">
                      {selectedSentence}
                    </p>
                  </div>
                )}

                {/* Note + Save Word + Full Context Sentence */}
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={noteInput}
                    onChange={(e) => setNoteInput(e.target.value)}
                    placeholder="ملاحظة شخصية اختيارية (مثال: جمع الكلمة أو تصريف الفعل)..."
                    className="flex-1 px-3 py-2 rounded-xl bg-[#F7F3EA] dark:bg-[#041B18] border border-[#0E4B4B]/15 dark:border-[#3EF2DF]/24 text-xs"
                  />
                  <button
                    type="button"
                    onClick={handleSaveVocab}
                    disabled={!selectedWord.trim()}
                    className="px-4 py-2 rounded-xl bg-[#D85A40] text-white text-xs font-semibold hover:bg-[#c54d35] disabled:opacity-45 cursor-pointer inline-flex items-center justify-center gap-1.5 shrink-0"
                  >
                    {savedNotice ? (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        <span>تمت الإضافة إلى My Vocabulary</span>
                      </>
                    ) : (
                      <>
                        <Plus className="w-3.5 h-3.5" />
                        <span>+ أضف إلى مفرداتي (Add to My Vocabulary)</span>
                      </>
                    )}
                  </button>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#0E4B4B]/10 dark:border-[#3EF2DF]/18">
                  <span className="text-[11px] text-[#52615D] dark:text-[#9EC5BE]">
                    حوّل هذا المقال بالكامل إلى درس تفاعلي (مفردات + قواعد + تحليل جمل + اختبار + كتابة):
                  </span>
                  <button
                    type="button"
                    onClick={handleOpenLearningEngine}
                    className="px-3.5 py-1.5 rounded-xl bg-[#093D38] dark:bg-[#E8C35A] text-white dark:text-[#041B18] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer hover:brightness-105"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>تعلّم هذا المحتوى (Learn This Content)</span>
                  </button>
                </div>
              </div>
            )}

            {/* Footer Actions */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-[#0E4B4B]/10 dark:border-[#3EF2DF]/24">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => toggleFavorite({ kind: 'articles', item: article })}
                  className={`px-3.5 py-2 rounded-xl text-xs font-medium inline-flex items-center gap-1.5 border cursor-pointer ${
                    isFav
                      ? 'bg-[#D85A40] text-white border-[#D85A40]'
                      : 'bg-white dark:bg-[#072B26] text-[#0E4B4B] dark:text-[#7FF9EB] border-[#0E4B4B]/15 dark:border-[#3EF2DF]/24'
                  }`}
                >
                  <Heart className={`w-3.5 h-3.5 ${isFav ? 'fill-current' : ''}`} />
                  <span>{isFav ? 'محفوظ في المفضلة' : 'حفظ في المفضلة'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => toggleFavorite({ kind: 'readLater', item: article })}
                  className={`px-3.5 py-2 rounded-xl text-xs font-medium inline-flex items-center gap-1.5 border cursor-pointer ${
                    isReadLater
                      ? 'bg-[#0E4B4B] text-white border-[#0E4B4B]'
                      : 'bg-white dark:bg-[#072B26] text-[#0E4B4B] dark:text-[#7FF9EB] border-[#0E4B4B]/15 dark:border-[#3EF2DF]/24'
                  }`}
                >
                  <BookmarkPlus className="w-3.5 h-3.5" />
                  <span>{isReadLater ? 'في قائمة القراءة لاحقاً' : 'اقرأ لاحقاً'}</span>
                </button>
              </div>

              <a
                href={article.link}
                target="_blank"
                rel="noopener noreferrer"
                className="px-4 py-2 rounded-xl bg-[#0E4B4B] text-white text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-[#093535]"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>فتح المقال الأصلي في {article.sourceName}</span>
              </a>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
