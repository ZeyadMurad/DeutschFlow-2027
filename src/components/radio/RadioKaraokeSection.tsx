// DeutschFlow Phase 3 — Live Radio Karaoke (Brief §4).
// An immersive listening workspace that combines authentic live German radio
// with a synchronized transcript experience, wired directly into the Phase 2
// learning systems (Smart Dictionary, Sentence Mining, SM-2 vocabulary).
//
// Transcript source hierarchy (honest by design):
//   A — provider-timed transcripts (server registry; shown as "مزامَن").
//   B — live speech recognition: user-initiated capture, real timestamps.
//   C — clearly labeled fallback when neither is available. We never fake
//       synchronization with timers (§4.4).

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  Eye,
  Heart,
  Loader2,
  Mic,
  Pause,
  Play,
  Radio as RadioIcon,
  RefreshCw,
  Save,
  ScanText,
  Search,
  Sparkles,
  Volume2,
  X,
  ZoomIn,
} from 'lucide-react';
import { fetchRadioStations, translateGermanOnDemand } from '../../services/api';
import type { DictionaryLookupResult } from '../../types/media';
import { alignSlowNewsEpisode, captureLiveTranscript, fetchRadioKaraokeStatus, fetchSlowNews, type LiveTranscriptResult, type RadioKaraokeStatus, type RadioTranscriptSegment, type SlowNewsItem } from '../../services/phase3Api';
import { useGlobalAudio } from '../players/GlobalAudioContext';
import { useUserData } from '../../context/UserDataContext';
import type { CEFRLevel, RadioStation } from '../../types/media';
import type { UILanguage } from '../../types/media';

// ---------------------------------------------------------------------------
// Karaoke categories (the Phase 3 taxonomy over the existing station pool)
// ---------------------------------------------------------------------------

type KaraokeCategory = 'all' | 'news' | 'general' | 'culture' | 'music' | 'science' | 'regional' | 'slow';

const KARAOKE_CATEGORIES: Array<{ id: KaraokeCategory; labelAr: string; labelEn: string; labelDe: string; icon: string }> = [
  { id: 'all', labelAr: 'الكل', labelEn: 'All', labelDe: 'Alle', icon: '📻' },
  { id: 'news', labelAr: 'أخبار ألمانية', labelEn: 'German News', labelDe: 'Nachrichten', icon: '📰' },
  { id: 'general', labelAr: 'إذاعات عامة', labelEn: 'General Radio', labelDe: 'Allgemeine Sender', icon: '🎧' },
  { id: 'culture', labelAr: 'ثقافة ومجتمع', labelEn: 'Culture & Society', labelDe: 'Kultur & Gesellschaft', icon: '🎭' },
  { id: 'music', labelAr: 'موسيقى', labelEn: 'Music', labelDe: 'Musik', icon: '🎵' },
  { id: 'science', labelAr: 'علوم وتعليم', labelEn: 'Science & Education', labelDe: 'Wissenschaft & Bildung', icon: '🔬' },
  { id: 'regional', labelAr: 'إذاعات المحافظات', labelEn: 'Regional Radio', labelDe: 'Regional', icon: '🗺️' },
  { id: 'slow', labelAr: 'ألمانية بطيئة للمتعلمين', labelEn: 'Slow German', labelDe: 'Langsames Deutsch', icon: '🐢' },
];

const CATEGORY_RADIO_PARAM: Record<KaraokeCategory, 'all' | 'news_politics' | 'culture' | 'music' | 'educational' | 'regional'> = {
  all: 'all',
  news: 'news_politics',
  general: 'all',
  culture: 'culture',
  music: 'music',
  science: 'educational',
  regional: 'regional',
  slow: 'educational',
};

/** Keyword filters applied on top of the Radio Browser tags. */
const CATEGORY_KEYWORDS: Partial<Record<KaraokeCategory, string[]>> = {
  slow: ['slow', 'langsam', 'deutsch lernen', 'learner', 'sprachkurs', 'deutschlandfunk nova'],
};

type ListeningMode = 'normal' | 'focused' | 'reading' | 'challenge';

interface SentenceInspect {
  textDe: string;
  lookup: DictionaryLookupResult | null;
  lookupLoading: boolean;
  lookupError: string | null;
}

const T = {
  ar: {
    title: 'الكاريوكي الإذاعي المباشر',
    subtitle: 'استمع إلى إذاعات ألمانية حقيقية وتتبع النص المنطوق لحظة بلحظة',
    search: 'ابحث عن محطة…',
    noStations: 'لا توجد محطات مطابقة للبحث.',
    loadingStations: 'جاري تحميل المحطات…',
    play: 'تشغيل',
    pause: 'إيقاف مؤقت',
    favorite: 'المفضلة',
    live: 'مباشر الآن',
    nowPlaying: 'يُشغَّل الآن',
    transcriptTitle: 'النص المنطوق (Transcript)',
    capture: 'تحليل لقطة صوتية',
    capturing: 'جاري الاستماع والتحليل…',
    noTranscript: 'لا يوجد نص مزامَن رسمي لهذه المحطة. استخدم التحليل الصوتي المباشر أدناه.',
    transcriptSourceAi: 'تحليل صوتي مباشر بالذكاء الاصطناعي — توقيت حقيقي من لحظة التحليل',
    transcriptSourceTimed: 'نص مزامَن من المصدر',
    syncUnavailable: 'المزامنة غير متوفرة لهذه المحطة — اعرض النص للقراءة فقط.',
    modeNormal: 'استماع طبيعي',
    modeFocused: 'استماع مركز',
    modeReading: 'دعم القراءة',
    modeChallenge: 'وضع التحدي',
    challengeHint: 'الكلمات مخفية — حاول تذكرها قبل الكشف!',
    inspectTitle: 'فحص الجملة',
    lookupWord: 'ابحث عن كلمة',
    saveWord: 'أضف للمفردات',
    saveSentence: 'احفظ الجملة (ترجمة الجمل)',
    wordSaved: 'أُضيفت للمفردات ✓',
    sentenceSaved: 'حُفظت الجملة ✓',
    listenXP: 'تسجيل وقت الاستماع…',
    recent: 'سمعت مؤخراً',
    backToStations: 'كل المحطات',
    error: 'تعذر تشغيل هذه المحطة. جرّب محطة أخرى.',
    retry: 'إعادة المحاولة',
    discoveryTitle: 'محطات إذاعية ألمانية حية',
    stationCount: 'محطة',
    hintSaveWord: 'انقر كلمة لعرض معناها، أو اكتبها هنا',
    lookUp: 'بحث',
    replay: 'تحليل جديد',
    aiUnavailable: 'خدمة التحليل الصوتي غير مفعّلة على الخادم حالياً.',
    rateLimited: 'لحظات — محاولة أخرى بعد ثوانٍ.',
    liveTab: 'إذاعات حية',
    slowNewsTab: 'أخبار DW البطيئة + نص',
    slowNewsTitle: 'DW — Langsam gesprochene Nachrichten',
    slowNewsSub: 'نص DW الرسمي متزامن مع الصوت — استمع وتابع كل جملة، وانقر أي جملة لتسمعها',
    slowNewsLoading: 'جاري تحميل الحلقات…',
    syncPrepare: 'تحضير المزامنة (تحليل صوتي لمرة واحدة)…',
    listenWithText: 'استمع مع النص المتزامن',
    syncedReady: 'المزامنة جاهزة — سيُبرز النص تلقائياً مع الصوت',
    tapSentenceHint: 'انقر أي جملة لتنتقل إليها في الصوت',
    slowNewsError: 'تعذر جلب حلقات الأخبار البطيئة الآن.',
  },
  en: {
    title: 'Live Radio Karaoke',
    subtitle: 'Listen to real German radio and follow the spoken text in real time',
    search: 'Search stations…',
    noStations: 'No stations match your search.',
    loadingStations: 'Loading stations…',
    play: 'Play',
    pause: 'Pause',
    favorite: 'Favorite',
    live: 'Live now',
    nowPlaying: 'Now playing',
    transcriptTitle: 'Spoken Transcript',
    capture: 'Capture & Transcribe',
    capturing: 'Listening & transcribing…',
    noTranscript: 'No provider-timed transcript for this station. Use live capture below.',
    transcriptSourceAi: 'Live AI speech recognition — real timestamps from the capture moment',
    transcriptSourceTimed: 'Source-timed transcript',
    syncUnavailable: 'Synchronization unavailable for this station — text shown for reading only.',
    modeNormal: 'Normal listening',
    modeFocused: 'Focused listening',
    modeReading: 'Reading support',
    modeChallenge: 'Challenge mode',
    challengeHint: 'Words are hidden — try to recall them before revealing!',
    inspectTitle: 'Inspect sentence',
    lookupWord: 'Look up a word',
    saveWord: 'Add to vocabulary',
    saveSentence: 'Save sentence (Sentence Translation)',
    wordSaved: 'Added to vocabulary ✓',
    sentenceSaved: 'Sentence saved ✓',
    listenXP: 'Logging listening time…',
    recent: 'Recently played',
    backToStations: 'All stations',
    error: 'This station could not be played. Try another one.',
    retry: 'Retry',
    discoveryTitle: 'Live German radio stations',
    stationCount: 'stations',
    hintSaveWord: 'Click a word to see its meaning, or type it here',
    lookUp: 'Look up',
    replay: 'New capture',
    aiUnavailable: 'Live transcription service is currently unavailable on the server.',
    rateLimited: 'One moment — try again in a few seconds.',
    liveTab: 'Live stations',
    slowNewsTab: 'DW slow news + text',
    slowNewsTitle: 'DW — Langsam gesprochene Nachrichten',
    slowNewsSub: 'Official DW text synced to the audio — follow every sentence and click any line to hear it',
    slowNewsLoading: 'Loading episodes…',
    syncPrepare: 'Preparing sync (one-time audio analysis)…',
    listenWithText: 'Listen with synced text',
    syncedReady: 'Sync ready — the text highlights automatically while playing',
    tapSentenceHint: 'Click any sentence to jump to it in the audio',
    slowNewsError: 'Could not load slow-news episodes right now.',
  },
  de: {
    title: 'Live-Radio-Karaoke',
    subtitle: 'Höre echtes deutsches Radio und verfolge den gesprochenen Text in Echtzeit',
    search: 'Sender suchen…',
    noStations: 'Keine Sender gefunden.',
    loadingStations: 'Sender werden geladen…',
    play: 'Abspielen',
    pause: 'Pause',
    favorite: 'Favorit',
    live: 'Jetzt live',
    nowPlaying: 'Läuft gerade',
    transcriptTitle: 'Gesprochenes Transkript',
    capture: 'Ausschnitt transkribieren',
    capturing: 'Hören & transkribieren…',
    noTranscript: 'Kein synchronisiertes Transkript verfügbar. Nutze die Live-Erkennung.',
    transcriptSourceAi: 'Live-Erkennung (KI) — echte Zeitstempel ab Aufnahmebeginn',
    transcriptSourceTimed: 'Quellen-synchronisiertes Transkript',
    syncUnavailable: 'Synchronisierung für diesen Sender nicht verfügbar — Text nur zum Lesen.',
    modeNormal: 'Normales Hören',
    modeFocused: 'Fokussiertes Hören',
    modeReading: 'Lesehilfe',
    modeChallenge: 'Herausforderungsmodus',
    challengeHint: 'Wörter sind versteckt — versuche, sie zu erraten!',
    inspectTitle: 'Satz untersuchen',
    lookupWord: 'Wort nachschlagen',
    saveWord: 'Zum Wortschatz',
    saveSentence: 'Satz speichern (Satzübersetzung)',
    wordSaved: 'Zum Wortschatz hinzugefügt ✓',
    sentenceSaved: 'Satz gespeichert ✓',
    listenXP: 'Hörzeit wird erfasst…',
    recent: 'Kürzlich gehört',
    backToStations: 'Alle Sender',
    error: 'Dieser Sender konnte nicht abgespielt werden. Probiere einen anderen.',
    retry: 'Wiederholen',
    discoveryTitle: 'Live deutsche Radiosender',
    stationCount: 'Sender',
    hintSaveWord: 'Klicke ein Wort an oder tippe es hier',
    lookUp: 'Suchen',
    replay: 'Neue Aufnahme',
    aiUnavailable: 'Die Live-Transkription ist derzeit nicht verfügbar.',
    rateLimited: 'Kurz warten — in Sekunden erneut versuchen.',
    liveTab: 'Live-Sender',
    slowNewsTab: 'DW Langsam-Nachrichten + Text',
    slowNewsTitle: 'DW — Langsam gesprochene Nachrichten',
    slowNewsSub: 'Offizieller DW-Text synchron zum Audio — jede Sätze mitlesen und anklicken',
    slowNewsLoading: 'Folgen werden geladen…',
    syncPrepare: 'Synchronisierung wird vorbereitet (einmalige Analyse)…',
    listenWithText: 'Mit synchronisiertem Text hören',
    syncedReady: 'Sync bereit — der Text wird beim Abspielen automatisch hervorgehoben',
    tapSentenceHint: 'Klicke einen Satz an, um im Audio dorthin zu springen',
    slowNewsError: 'Langsam-Nachrichten-Folgen konnten nicht geladen werden.',
  },
} as const;

function stationCategoryMatch(station: RadioStation, cat: KaraokeCategory): boolean {
  if (cat === 'all') return true;
  const tags = (station.tags || []).join(' ').toLowerCase();
  const name = station.name.toLowerCase();
  const keywords = CATEGORY_KEYWORDS[cat] || [];
  if (keywords.some((k) => tags.includes(k) || name.includes(k))) return true;
  switch (cat) {
    case 'news':
      return station.category === 'news_politics' || /nachricht|news|info/i.test(tags + name);
    case 'general':
      return true;
    case 'culture':
      return station.category === 'culture' || /kultur|gesellsch/i.test(tags);
    case 'music':
      return station.category === 'music' || /musik|pop|rock|charts/i.test(tags + name);
    case 'science':
      return station.category === 'educational' || /wissens|bildung|science|edu/i.test(tags);
    case 'regional':
      return station.category === 'regional' || /regional/i.test(tags + (station.state || ''));
    case 'slow':
      return false;
    default:
      return true;
  }
}

function renderSentenceWords(
  text: string,
  mode: ListeningMode,
  onWordClick: (w: string) => void
): React.ReactNode {
  const parts = text.split(/(\s+)/);
  return parts.map((part, i) => {
    if (/^\s+$/.test(part)) return part;
    if (mode === 'challenge' && part.trim().length > 3 && i % 2 === 0) {
      return (
        <span key={i} className="inline-block select-none px-1.5 mx-0.5 rounded bg-[#0D4A42]/15 dark:bg-[#3EF2DF]/10 text-transparent hover:text-inherit cursor-help" title="Hint mode">
          {part}
        </span>
      );
    }
    return (
      <span
        key={i}
        onClick={() => onWordClick(part.replace(/[.,!?;:„“"()]/g, ''))}
        className="cursor-pointer hover:bg-[#E8C35A]/25 rounded px-0.5 transition-colors"
      >
        {part}
      </span>
    );
  });
}

// ---------------------------------------------------------------------------
// Main component
// ---------------------------------------------------------------------------

export const RadioKaraokeSection: React.FC<{
  lang: UILanguage;
  onBack: () => void;
  onGoMining?: () => void;
  /** Embedded mode — rendered as a tab inside RadioSection (no own header/container) */
  embedded?: boolean;
}> = ({ lang, onBack, onGoMining, embedded = false }) => {
  const t = T[lang];
  const { data, addVocab, toggleFavorite, isFavorite, logLearningActivity } = useUserData();
  const audio = useGlobalAudio();

  const [category, setCategory] = useState<KaraokeCategory>('all');
  const [query, setQuery] = useState('');
  const [stations, setStations] = useState<RadioStation[]>([]);
  const [stationsLoading, setStationsLoading] = useState(true);
  const [stationsError, setStationsError] = useState<string | null>(null);

  const [karaokeStatus, setKaraokeStatus] = useState<RadioKaraokeStatus | null>(null);
  const [transcript, setTranscript] = useState<LiveTranscriptResult | null>(null);
  const [transcriptState, setTranscriptState] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [transcriptError, setTranscriptError] = useState<string | null>(null);
  const [listeningMode, setListeningMode] = useState<ListeningMode>('normal');
  const [inspect, setInspect] = useState<SentenceInspect | null>(null);
  const [savedWordKey, setSavedWordKey] = useState<string | null>(null);
  const [savedSentenceKey, setSavedSentenceKey] = useState<string | null>(null);
  const [listenTick, setListenTick] = useState(0);
  const lastLoggedMinuteRef = useRef(0);

  // Phase 3.1 — DW slow news (official text + audio, true karaoke sync)
  const [sourceMode, setSourceMode] = useState<'stations' | 'slownews'>('stations');
  const [slowNewsItems, setSlowNewsItems] = useState<SlowNewsItem[]>([]);
  const [slowNewsLoading, setSlowNewsLoading] = useState(false);
  const [slowNewsError, setSlowNewsError] = useState<string | null>(null);
  const [slowNewsEpisode, setSlowNewsEpisode] = useState<SlowNewsItem | null>(null);
  const [syncTick, setSyncTick] = useState(0);

  const captureStartRef = useRef<number | null>(null);
  const activeSentenceRef = useRef<HTMLDivElement | null>(null);

  const isPlayingThisStation = Boolean(
    audio.activeStation && audio.status === 'playing'
  );
  const selectedStation = audio.activeStation;
  const syncedFileMode = transcript?.source === 'dw_langsam_synced';

  // Load karaoke capabilities once
  useEffect(() => {
    fetchRadioKaraokeStatus()
      .then(setKaraokeStatus)
      .catch(() => setKaraokeStatus(null));
  }, []);

  // Load DW slow-news episodes when the tab is opened
  useEffect(() => {
    if (sourceMode !== 'slownews' || slowNewsItems.length > 0 || slowNewsLoading) return;
    setSlowNewsLoading(true);
    setSlowNewsError(null);
    fetchSlowNews()
      .then((res) => {
        if (res.available) {
          setSlowNewsItems(res.items);
        } else {
          setSlowNewsError(res.reason || t.slowNewsError);
        }
        setSlowNewsLoading(false);
      })
      .catch(() => {
        setSlowNewsError(t.slowNewsError);
        setSlowNewsLoading(false);
      });
  }, [sourceMode, slowNewsItems.length, slowNewsLoading, t.slowNewsError]);

  // Load stations for the current category/search
  useEffect(() => {
    let cancelled = false;
    setStationsLoading(true);
    setStationsError(null);
    fetchRadioStations({
      category: CATEGORY_RADIO_PARAM[category],
      q: query.trim() || undefined,
      limit: 60,
    })
      .then((res) => {
        if (cancelled) return;
        const filtered = res.stations.filter((s) => stationCategoryMatch(s, category));
        setStations(filtered.slice(0, 48));
        setStationsLoading(false);
      })
      .catch(() => {
        if (cancelled) return;
        setStationsError(t.error);
        setStationsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [category, query, t.error]);

  // Listening-time XP: log one "listening" event per accumulated minute
  // (live stations AND DW slow-news episodes count the same way).
  useEffect(() => {
    if (audio.status !== 'playing') return;
    const interval = window.setInterval(() => {
      setListenTick((n) => n + 1);
      lastLoggedMinuteRef.current += 60;
      if (lastLoggedMinuteRef.current >= 60 && (audio.activeStation || audio.activeEpisode)) {
        const source = audio.activeStation;
        void logLearningActivity({
          type: 'listening',
          durationSeconds: lastLoggedMinuteRef.current,
          sourceId: source?.id || audio.activeEpisode?.id,
          sourceTitle: source?.name || audio.activeEpisode?.title,
          skill: 'listening',
        });
        lastLoggedMinuteRef.current = 0;
      }
    }, 60_000);
    return () => window.clearInterval(interval);
  }, [audio.status, audio.activeStation, audio.activeEpisode, logLearningActivity]);

  // Karaoke highlight tick: recompute the active sentence ~2×/second while a
  // synced transcript is playing (file mode uses audio.currentTime directly).
  useEffect(() => {
    if (transcriptState !== 'ready' || !transcript?.available || audio.status !== 'playing') return;
    const interval = window.setInterval(() => setSyncTick((n) => n + 1), 500);
    return () => window.clearInterval(interval);
  }, [transcriptState, transcript?.available, audio.status]);

  // Sync mode: file playback → exact audio.currentTime; live capture →
  // wall-clock offset from the capture start (real timestamps both ways).
  const syncPosition = useMemo(() => {
    if (transcriptState !== 'ready' || !transcript?.available) return null;
    if (transcript.source === 'dw_langsam_synced') {
      if (audio.status === 'paused') return audio.currentTime;
      if (audio.status !== 'playing') return null;
      void syncTick;
      return audio.currentTime;
    }
    if (!transcript.captureStartedAt || audio.status !== 'playing') return null;
    void syncTick;
    const start = new Date(transcript.captureStartedAt).getTime();
    return (Date.now() - start) / 1000;
  }, [transcript, transcriptState, audio.status, audio.currentTime, syncTick]);

  const activeSegmentIdx = useMemo(() => {
    if (!transcript?.segments?.length || syncPosition === null) return -1;
    const segs = transcript.segments;
    for (let i = segs.length - 1; i >= 0; i -= 1) {
      const s = segs[i];
      if (syncPosition >= s.tSec && syncPosition < (s.endSec || s.tSec + 6)) return i;
    }
    return -1;
  }, [transcript, syncPosition]);

  useEffect(() => {
    if (activeSegmentIdx >= 0 && (listeningMode !== 'normal' || syncedFileMode)) {
      activeSentenceRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [activeSegmentIdx, listeningMode, syncedFileMode]);

  const openStation = useCallback(
    (station: RadioStation) => {
      setTranscript(null);
      setTranscriptState('idle');
      setTranscriptError(null);
      audio.playRadio(station);
    },
    [audio]
  );

  // DW slow news: play the official MP3 and build the synced transcript once.
  const openSlowNewsEpisode = useCallback(
    async (episode: SlowNewsItem) => {
      setSlowNewsEpisode(episode);
      setTranscript(null);
      setTranscriptState('idle');
      setTranscriptError(null);
      audio.playDirectAudioUrl({
        id: `dw-lgn-${episode.id}`,
        title: episode.titleDe,
        subtitle: 'DW Langsam gesprochene Nachrichten',
        audioUrl: episode.audioUrl,
      });
      setTranscriptState('loading');
      try {
        const result = await alignSlowNewsEpisode({
          id: episode.id,
          audioUrl: episode.audioUrl,
          articleUrl: episode.articleUrl,
        });
        if (result.available && result.segments && result.segments.length > 0) {
          setTranscript(result);
          setTranscriptState('ready');
        } else {
          setTranscriptState('error');
          setTranscriptError(result.reason || t.noTranscript);
        }
      } catch (err) {
        setTranscriptState('error');
        setTranscriptError((err as Error).message || t.noTranscript);
      }
    },
    [audio, t]
  );

  const seekToSentence = useCallback(
    (tSec: number) => {
      if (!syncedFileMode) return;
      audio.seekTo(Math.max(0, tSec - 0.4));
    },
    [syncedFileMode, audio]
  );

  const runCapture = useCallback(async () => {
    if (!selectedStation) return;
    setTranscriptState('loading');
    setTranscriptError(null);
    try {
      const result = await captureLiveTranscript({
        streamUrl: selectedStation.streamUrl,
        seconds: karaokeStatus?.maxCaptureSeconds || 20,
      });
      captureStartRef.current = result.captureStartedAt ? new Date(result.captureStartedAt).getTime() : Date.now();
      if (result.available && result.segments && result.segments.length > 0) {
        setTranscript(result);
        setTranscriptState('ready');
      } else {
        setTranscriptState('error');
        setTranscriptError(result.reason || t.noTranscript);
      }
    } catch (err) {
      setTranscriptState('error');
      const code = (err as { code?: string }).code;
      setTranscriptError(code === 'COOLDOWN' ? t.rateLimited : (err as Error).message || t.aiUnavailable);
    }
  }, [selectedStation, karaokeStatus, t]);

  const lookupWord = useCallback(
    async (word: string, sentenceDe: string) => {
      setInspect({ textDe: sentenceDe, lookup: null, lookupLoading: true, lookupError: null });
      try {
        const res = await translateGermanOnDemand(word, lang === 'de' ? 'en' : 'ar', sentenceDe);
        setInspect({ textDe: sentenceDe, lookup: res, lookupLoading: false, lookupError: null });
      } catch (err) {
        setInspect({
          textDe: sentenceDe,
          lookup: null,
          lookupLoading: false,
          lookupError: (err as Error).message || 'Wörterbuch nicht verfügbar',
        });
      }
    },
    [lang]
  );

  const saveWordToVocabulary = useCallback(
    (lookup: DictionaryLookupResult, sentenceDe: string) => {
      addVocab({
        word: lookup.word,
        translation: lookup.translation || '—',
        sentence: sentenceDe,
        sourceTitle: slowNewsEpisode?.titleDe || selectedStation?.name || 'Live Radio Karaoke',
        lemma: lookup.lemma || undefined,
        partOfSpeech: lookup.partOfSpeech || undefined,
        article: lookup.article || undefined,
        plural: lookup.plural || undefined,
        collections: ['radio-karaoke'],
      });
      setSavedWordKey(lookup.word);
      window.setTimeout(() => setSavedWordKey(null), 2500);
    },
    [addVocab, selectedStation]
  );

  const saveSentenceToMining = useCallback(
    (sentenceDe: string) => {
      addVocab({
        word: sentenceDe.slice(0, 60),
        translation: inspect?.lookup?.translation || '—',
        sentence: sentenceDe,
        sourceTitle: slowNewsEpisode?.titleDe || selectedStation?.name || 'Live Radio Karaoke',
        collections: ['mined-sentences'],
      });
      setSavedSentenceKey(sentenceDe);
      window.setTimeout(() => setSavedSentenceKey(null), 2500);
    },
    [addVocab, inspect, selectedStation]
  );

  const modes: Array<{ id: ListeningMode; label: string; icon: React.ReactNode }> = [
    { id: 'normal', label: t.modeNormal, icon: <RadioIcon className="w-3.5 h-3.5" /> },
    { id: 'focused', label: t.modeFocused, icon: <ZoomIn className="w-3.5 h-3.5" /> },
    { id: 'reading', label: t.modeReading, icon: <BookOpen className="w-3.5 h-3.5" /> },
    { id: 'challenge', label: t.modeChallenge, icon: <Sparkles className="w-3.5 h-3.5" /> },
  ];

  return (
    <div className={embedded ? 'pt-1 pb-10' : 'max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 pt-4 sm:pt-6 pb-32'}>
      {/* Header */}
      {!embedded && (
      <div className="flex items-center justify-between gap-3 mb-4">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="w-9 h-9 rounded-xl bg-white dark:bg-[#08302B] border border-[#0D4A42]/15 dark:border-[#3EF2DF]/28 flex items-center justify-center cursor-pointer hover:border-[#C8962E] transition-colors"
            aria-label="back"
          >
            {lang === 'ar' ? <ArrowRight className="w-4 h-4" /> : <ArrowLeft className="w-4 h-4" />}
          </button>
          <div>
            <h1 className="text-lg sm:text-xl font-editorial font-bold text-[#093D38] dark:text-white">{t.title}</h1>
            <p className="text-xs text-[#52615D] dark:text-[#9EC5BE]">{t.subtitle}</p>
          </div>
        </div>
      </div>
      )}

      {/* Source mode tabs — live stations vs DW slow news with synced text */}
      <div className="flex items-center gap-1.5 mb-3 p-1 rounded-2xl bg-white dark:bg-[#062924] border border-[#0D4A42]/12 dark:border-[#3EF2DF]/22 w-full sm:w-fit">
        <button
          type="button"
          onClick={() => setSourceMode('stations')}
          className={`flex-1 sm:flex-none px-4 py-2 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
            sourceMode === 'stations'
              ? 'bg-[#093D38] text-white dark:bg-[#E8C35A] dark:text-[#041B18]'
              : 'text-[#52615D] dark:text-[#CFE5E0]'
          }`}
        >
          <RadioIcon className="w-3.5 h-3.5" /> {t.liveTab}
        </button>
        <button
          type="button"
          onClick={() => setSourceMode('slownews')}
          className={`flex-1 sm:flex-none px-4 py-2 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
            sourceMode === 'slownews'
              ? 'bg-[#093D38] text-white dark:bg-[#E8C35A] dark:text-[#041B18]'
              : 'text-[#52615D] dark:text-[#CFE5E0]'
          }`}
        >
          🐢 {t.slowNewsTab}
        </button>
      </div>

      {/* Category pills (live stations only) */}
      {sourceMode === 'stations' && (
      <div className="flex flex-wrap gap-1.5 mb-3">
        {KARAOKE_CATEGORIES.map((c) => (
          <button
            key={c.id}
            type="button"
            onClick={() => setCategory(c.id)}
            className={`px-3 py-1.5 rounded-full text-xs font-semibold cursor-pointer transition-colors border ${
              category === c.id
                ? 'bg-[#093D38] text-white dark:bg-[#E8C35A] dark:text-[#041B18] border-transparent'
                : 'bg-white dark:bg-[#062924] text-[#52615D] dark:text-[#CFE5E0] border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 hover:border-[#C8962E]'
            }`}
          >
            <span className="me-1">{c.icon}</span>
            {lang === 'ar' ? c.labelAr : lang === 'de' ? c.labelDe : c.labelEn}
          </button>
        ))}
      </div>
      )}

      {/* Search (live stations only) */}
      {sourceMode === 'stations' && (
      <div className="relative mb-4">
        <Search className="w-4 h-4 absolute start-3 top-1/2 -translate-y-1/2 text-[#52615D]" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t.search}
          className="w-full ps-9 pe-3 py-2.5 rounded-xl bg-white dark:bg-[#062924] border border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 text-sm focus:outline-none focus:border-[#C8962E]"
        />
      </div>
      )}

      {/* Station grid */}
      {sourceMode === 'stations' && (stationsLoading ? (
        <div className="flex items-center justify-center gap-2 py-12 text-sm text-[#52615D] dark:text-[#9EC5BE]">
          <Loader2 className="w-4 h-4 animate-spin" /> {t.loadingStations}
        </div>
      ) : stationsError ? (
        <div className="text-center py-12 text-sm text-[#B0463C] dark:text-[#FF957E]">{stationsError}</div>
      ) : stations.length === 0 ? (
        <div className="text-center py-12 text-sm text-[#52615D] dark:text-[#9EC5BE]">{t.noStations}</div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {stations.map((st) => {
            const fav = isFavorite('radio', st.id);
            const active = audio.activeStation?.id === st.id && audio.status !== 'idle';
            return (
              <div
                key={st.id}
                className={`df-card rounded-2xl p-3.5 flex flex-col gap-2.5 border transition-colors ${
                  active ? 'border-[#C8962E] dark:border-[#E8C35A]' : 'border-transparent'
                }`}
              >
                <div className="flex items-start gap-3">
                  <div className="w-11 h-11 rounded-xl overflow-hidden bg-[#0D4A42]/10 dark:bg-[#3EF2DF]/10 flex items-center justify-center shrink-0">
                    {st.favicon ? (
                      <img
                        src={st.favicon}
                        alt=""
                        className="w-full h-full object-cover"
                        onError={(e) => {
                          e.currentTarget.style.display = 'none';
                        }}
                      />
                    ) : (
                      <RadioIcon className="w-5 h-5 text-[#0D4A42] dark:text-[#3EF2DF]" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <h3 className="text-sm font-bold text-[#093D38] dark:text-white truncate">{st.name}</h3>
                      {st.isLiveVerified && (
                        <span className="px-1.5 py-0.5 rounded bg-[#0D4A42]/10 dark:bg-[#3EF2DF]/12 text-[10px] font-bold text-[#0D4A42] dark:text-[#7FF9EB]">
                          {t.live}
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-[#52615D] dark:text-[#9EC5BE] line-clamp-2 mt-0.5">
                      {(st.tags || []).slice(0, 4).join(' · ') || st.category}
                    </p>
                    <p className="text-[10px] text-[#52615D]/70 dark:text-[#9EC5BE]/70 font-mono-num mt-1">
                      {[st.codec?.toUpperCase(), st.bitrate ? `${st.bitrate}kbps` : '', st.state].filter(Boolean).join(' · ')}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => openStation(st)}
                    className="flex-1 py-2 rounded-xl bg-[#093D38] dark:bg-[#08332E] text-white dark:text-[#E8C35A] text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer hover:brightness-110"
                  >
                    {active && audio.status === 'playing' ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                    {active && audio.status === 'playing' ? t.pause : t.play}
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleFavorite({ kind: 'radio', item: st })}
                    aria-label={t.favorite}
                    className={`w-9 h-9 rounded-xl border flex items-center justify-center cursor-pointer transition-colors ${
                      fav
                        ? 'border-[#C8962E] text-[#C8962E] dark:text-[#E8C35A] bg-[#C8962E]/10'
                        : 'border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 text-[#52615D] dark:text-[#9EC5BE]'
                    }`}
                  >
                    <Heart className={`w-4 h-4 ${fav ? 'fill-current' : ''}`} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      ))}

      {/* DW slow news — official text synced to the official audio */}
      {sourceMode === 'slownews' && (
        <div>
          <div className="df-card rounded-2xl p-4 mb-3">
            <h2 className="text-sm font-bold text-[#093D38] dark:text-white font-german" dir="ltr">
              {t.slowNewsTitle}
            </h2>
            <p className="text-xs text-[#52615D] dark:text-[#9EC5BE] mt-1 leading-relaxed">{t.slowNewsSub}</p>
          </div>
          {slowNewsLoading ? (
            <div className="flex items-center justify-center gap-2 py-12 text-sm text-[#52615D] dark:text-[#9EC5BE]">
              <Loader2 className="w-4 h-4 animate-spin" /> {t.slowNewsLoading}
            </div>
          ) : slowNewsError ? (
            <div className="text-center py-12 text-sm text-[#B0463C] dark:text-[#FF957E]">{slowNewsError}</div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {slowNewsItems.map((ep) => {
                const active = slowNewsEpisode?.id === ep.id;
                return (
                  <div
                    key={ep.id}
                    className={`df-card rounded-2xl p-3.5 border transition-colors ${
                      active ? 'border-[#C8962E] dark:border-[#E8C35A]' : 'border-transparent'
                    }`}
                  >
                    <div className="flex items-start gap-3">
                      <span className="text-2xl shrink-0">🐢</span>
                      <div className="min-w-0 flex-1">
                        <h3 className="text-sm font-bold text-[#093D38] dark:text-white font-german" dir="ltr">
                          {ep.titleDe}
                        </h3>
                        <p className="text-[10px] font-mono-num text-[#52615D]/70 dark:text-[#9EC5BE]/70 mt-0.5">
                          {ep.pubDate ? new Date(ep.pubDate).toISOString().slice(0, 10) : ''} · DW Deutsch lernen
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void openSlowNewsEpisode(ep)}
                      disabled={transcriptState === 'loading' && active}
                      className="mt-2.5 w-full py-2 rounded-xl bg-[#093D38] dark:bg-[#08332E] text-white dark:text-[#E8C35A] text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer hover:brightness-110 disabled:opacity-60"
                    >
                      {transcriptState === 'loading' && active ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" /> {t.syncPrepare}
                        </>
                      ) : (
                        <>
                          <Play className="w-3.5 h-3.5" /> {t.listenWithText}
                        </>
                      )}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Immersive player + transcript workspace */}
      {(selectedStation || slowNewsEpisode) && (
        <div className="mt-6 df-card rounded-3xl border border-[#C8962E]/30 overflow-hidden">
          {/* Player bar */}
          <div className="p-4 sm:p-5 bg-gradient-to-r from-[#052622] to-[#0A3730] text-white flex flex-col sm:flex-row sm:items-center gap-4">
            <div className="w-14 h-14 rounded-2xl overflow-hidden bg-white/10 flex items-center justify-center shrink-0">
              {selectedStation?.favicon ? (
                <img
                  src={selectedStation.favicon}
                  alt=""
                  className="w-full h-full object-cover"
                  onError={(e) => {
                    e.currentTarget.style.display = 'none';
                  }}
                />
              ) : selectedStation ? (
                <RadioIcon className="w-6 h-6 text-[#E8C35A]" />
              ) : (
                <span className="text-3xl">🐢</span>
              )}
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-[10px] uppercase tracking-[0.14em] text-[#E8C35A]">{t.nowPlaying}</p>
              <h2 className="text-base sm:text-lg font-bold truncate" dir="ltr">
                {selectedStation?.name || slowNewsEpisode?.titleDe}
              </h2>
              <p className="text-xs text-[#DFECE9]/80 font-mono-num">
                {audio.status === 'playing' && <span className="inline-flex items-center gap-1.5 me-3"><span className="w-1.5 h-1.5 rounded-full bg-red-400 animate-pulse" />{selectedStation ? t.live : 'DW'}</span>}
                {audio.status === 'error' ? <span className="text-[#FF957E]">{t.error}</span> : audio.status}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => audio.togglePlayPause()}
                disabled={audio.status === 'error'}
                className="w-11 h-11 rounded-full bg-[#F3CF68] text-[#041B18] flex items-center justify-center cursor-pointer shadow-md hover:brightness-105 disabled:opacity-50"
                aria-label={audio.status === 'playing' ? t.pause : t.play}
              >
                {audio.status === 'playing' ? <Pause className="w-5 h-5" /> : <Play className="w-5 h-5" />}
              </button>
              <div className="hidden sm:flex items-center gap-1.5 px-2.5 h-9 rounded-xl bg-white/10 border border-white/15">
                <Volume2 className="w-4 h-4 text-[#7FF9EB]" />
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={audio.volume}
                  onChange={(e) => audio.setVolume(Number(e.target.value))}
                  className="w-20 accent-[#E8C35A]"
                  aria-label="volume"
                />
              </div>
              <button
                type="button"
                onClick={() => audio.retryCurrentRadio()}
                className="w-9 h-9 rounded-xl bg-white/10 border border-white/15 flex items-center justify-center cursor-pointer hover:bg-white/20"
                aria-label={t.retry}
              >
                <RefreshCw className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Transcript panel */}
          <div className="p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <h3 className="text-sm font-bold text-[#093D38] dark:text-white inline-flex items-center gap-2">
                <ScanText className="w-4 h-4 text-[#C8962E] dark:text-[#E8C35A]" />
                {t.transcriptTitle}
              </h3>
              <div className="flex flex-wrap items-center gap-1.5">
                {modes.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setListeningMode(m.id)}
                    title={m.label}
                    className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer border transition-colors ${
                      listeningMode === m.id
                        ? 'bg-[#093D38] text-white dark:bg-[#E8C35A] dark:text-[#041B18] border-transparent'
                        : 'border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 text-[#52615D] dark:text-[#9EC5BE]'
                    }`}
                  >
                    {m.icon}
                    <span className="hidden md:inline">{m.label}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Source status — honest labeling (§4.4) */}
            <div className="rounded-xl border border-[#0D4A42]/12 dark:border-[#3EF2DF]/20 bg-white/60 dark:bg-[#062924]/60 px-3 py-2.5 mb-3">
              {transcriptState === 'ready' && transcript?.available ? (
                <p className="text-[11px] font-semibold text-[#0D4A42] dark:text-[#7FF9EB]">
                  {transcript.source === 'dw_langsam_synced'
                    ? transcript.sourceLabel || t.syncedReady
                    : transcript.source === 'dw_langsam_official_text'
                      ? transcript.sourceLabel || 'نص DW الرسمي (غير متزامن)'
                      : transcript.source === 'provider_timed'
                        ? t.transcriptSourceTimed
                        : t.transcriptSourceAi}
                  {transcript.officialMatched && transcript.source === 'dw_langsam_synced' && lang === 'ar' ? ' ✓' : ''}
                  {' · '}
                  {syncedFileMode ? t.tapSentenceHint : t.transcriptSourceAi.split('—')[0]}
                </p>
              ) : transcriptState === 'loading' && slowNewsEpisode ? (
                <p className="text-[11px] font-semibold text-[#C8962E] dark:text-[#E8C35A]">{t.syncPrepare}</p>
              ) : (
                <p className="text-[11px] text-[#52615D] dark:text-[#9EC5BE]">{t.noTranscript}</p>
              )}
              <div className="flex flex-wrap items-center gap-2 mt-2">
                {selectedStation && (
                  <>
                    <button
                      type="button"
                      onClick={() => void runCapture()}
                      disabled={transcriptState === 'loading' || !karaokeStatus?.liveTranscriptionAvailable}
                      className="px-3.5 py-2 rounded-xl bg-[#093D38] dark:bg-[#08332E] text-white dark:text-[#E8C35A] text-xs font-bold inline-flex items-center gap-2 cursor-pointer hover:brightness-110 disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      {transcriptState === 'loading' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Mic className="w-3.5 h-3.5" />}
                      {transcriptState === 'loading' ? t.capturing : t.capture}
                    </button>
                    {karaokeStatus && !karaokeStatus.liveTranscriptionAvailable && (
                      <span className="text-[11px] text-[#B0463C] dark:text-[#FF957E]">{t.aiUnavailable}</span>
                    )}
                    {transcriptState === 'ready' && (
                      <button
                        type="button"
                        onClick={() => void runCapture()}
                        className="px-3 py-2 rounded-xl border border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <RefreshCw className="w-3.5 h-3.5" /> {t.replay}
                      </button>
                    )}
                  </>
                )}
                {syncedFileMode && transcriptState === 'ready' && (
                  <span className="text-[11px] font-bold text-[#1F7A46] dark:text-[#7FE8B0] inline-flex items-center gap-1">
                    <Check className="w-3.5 h-3.5" /> {t.syncedReady}
                  </span>
                )}
              </div>
              {transcriptError && <p className="text-[11px] text-[#B0463C] dark:text-[#FF957E] mt-2">{transcriptError}</p>}
            </div>

            {/* Transcript body */}
            {transcriptState === 'ready' && transcript?.segments && (
              <div
                className={`rounded-2xl border border-[#0D4A42]/12 dark:border-[#3EF2DF]/20 p-3.5 max-h-[380px] overflow-y-auto df-scrollbar ${
                  listeningMode === 'focused' ? 'bg-[#052622] text-[#DFECE9]' : 'bg-white/70 dark:bg-[#062924]/70'
                }`}
              >
                {listeningMode === 'challenge' && (
                  <p className="text-[11px] font-bold text-[#C8962E] dark:text-[#E8C35A] mb-2">{t.challengeHint}</p>
                )}
                {transcript.segments.map((seg: RadioTranscriptSegment, i: number) => {
                  const isActive = i === activeSegmentIdx;
                  return (
                    <div
                      key={i}
                      ref={isActive ? activeSentenceRef : undefined}
                      onClick={syncedFileMode ? () => seekToSentence(seg.tSec) : undefined}
                      className={`py-2 px-2.5 rounded-lg mb-1 transition-colors ${
                        isActive
                          ? 'bg-[#E8C35A]/25 dark:bg-[#E8C35A]/15 border border-[#C8962E]/40 font-bold'
                          : 'hover:bg-[#0D4A42]/5 dark:hover:bg-[#3EF2DF]/8'
                      } ${syncedFileMode ? 'cursor-pointer' : ''}`}
                    >
                      <div className="text-sm leading-relaxed font-german" dir="ltr">
                        {renderSentenceWords(seg.textDe, listeningMode, (w) => w && void lookupWord(w, seg.textDe))}
                      </div>
                      <div className="flex items-center gap-2 mt-1">
                        <button
                          type="button"
                          onClick={() => setInspect({ textDe: seg.textDe, lookup: null, lookupLoading: false, lookupError: null })}
                          className="text-[10px] font-semibold text-[#0D4A42] dark:text-[#7FF9EB] hover:underline cursor-pointer inline-flex items-center gap-1"
                        >
                          <ZoomIn className="w-3 h-3" /> {t.inspectTitle}
                        </button>
                        <button
                          type="button"
                          onClick={() => void saveSentenceToMining(seg.textDe)}
                          className="text-[10px] font-semibold text-[#C8962E] dark:text-[#E8C35A] hover:underline cursor-pointer inline-flex items-center gap-1"
                        >
                          <Save className="w-3 h-3" /> {t.saveSentence}
                        </button>
                        {savedSentenceKey === seg.textDe && <span className="text-[10px] text-[#1F7A46]">{t.sentenceSaved}</span>}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Sentence inspect modal */}
      {inspect && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/45" onClick={() => setInspect(null)}>
          <div
            className="df-card w-full max-w-md rounded-2xl p-4 max-h-[80vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm font-bold text-[#093D38] dark:text-white inline-flex items-center gap-2">
                <BookOpen className="w-4 h-4 text-[#C8962E] dark:text-[#E8C35A]" /> {t.inspectTitle}
              </h3>
              <button type="button" onClick={() => setInspect(null)} className="cursor-pointer text-[#52615D]">
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-sm font-german leading-relaxed text-[#172320] dark:text-[#E8F3F0] mb-3" dir="ltr">
              {inspect.textDe}
            </p>
            <div className="flex gap-2 mb-3">
              <input
                placeholder={t.hintSaveWord}
                className="flex-1 px-3 py-2 rounded-xl bg-white dark:bg-[#062924] border border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 text-sm focus:outline-none focus:border-[#C8962E]"
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && e.currentTarget.value.trim()) {
                    void lookupWord(e.currentTarget.value.trim(), inspect.textDe);
                  }
                }}
              />
            </div>
            {inspect.lookupLoading && (
              <div className="flex items-center gap-2 text-xs text-[#52615D] py-2">
                <Loader2 className="w-3.5 h-3.5 animate-spin" /> Smart Dictionary…
              </div>
            )}
            {inspect.lookupError && <p className="text-xs text-[#B0463C] dark:text-[#FF957E] py-1">{inspect.lookupError}</p>}
            {inspect.lookup && (
              <div className="rounded-xl border border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 p-3 space-y-1.5">
                <div className="flex items-center justify-between">
                  <p className="font-bold text-[#093D38] dark:text-white font-german" dir="ltr">
                    {inspect.lookup.article ? `${inspect.lookup.article} ` : ''}
                    {inspect.lookup.word}
                  </p>
                  <button
                    type="button"
                    onClick={() => void saveWordToVocabulary(inspect.lookup!, inspect.textDe)}
                    className="px-2.5 py-1.5 rounded-lg bg-[#093D38] dark:bg-[#08332E] text-white dark:text-[#E8C35A] text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Save className="w-3 h-3" /> {t.saveWord}
                  </button>
                </div>
                <p className="text-sm">{inspect.lookup.translation}</p>
                <p className="text-[11px] text-[#52615D] dark:text-[#9EC5BE] font-mono-num">
                  {[inspect.lookup.partOfSpeech, inspect.lookup.plural ? `Plural: ${inspect.lookup.plural}` : ''].filter(Boolean).join(' · ')}
                </p>
                {inspect.lookup.explanation && <p className="text-[11px] text-[#52615D] dark:text-[#9EC5BE]">{inspect.lookup.explanation}</p>}
                {savedWordKey === inspect.lookup.word && <p className="text-[11px] text-[#1F7A46] font-bold">{t.wordSaved}</p>}
              </div>
            )}
            <button
              type="button"
              onClick={() => {
                void saveSentenceToMining(inspect.textDe);
                onGoMining?.();
              }}
              className="mt-3 w-full py-2 rounded-xl border border-[#C8962E]/40 text-xs font-bold text-[#C8962E] dark:text-[#E8C35A] inline-flex items-center justify-center gap-1.5 cursor-pointer hover:bg-[#C8962E]/10"
            >
              <Save className="w-3.5 h-3.5" /> {t.saveSentence}
            </button>
          </div>
        </div>
      )}

      {/* Recently played */}
      {data.recentStations.length > 0 && (
        <div className="mt-6">
          <h3 className="text-sm font-bold text-[#093D38] dark:text-white mb-2">{t.recent}</h3>
          <div className="flex flex-wrap gap-2">
            {data.recentStations.slice(0, 8).map((st) => (
              <button
                key={st.id}
                type="button"
                onClick={() => openStation(st)}
                className="px-3 py-1.5 rounded-full bg-white dark:bg-[#062924] border border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 text-xs font-semibold cursor-pointer hover:border-[#C8962E] inline-flex items-center gap-1.5"
              >
                <Eye className="w-3 h-3 text-[#C8962E]" />
                {st.name}
              </button>
            ))}
          </div>
        </div>
      )}
      {/* Visual state for listening-time XP (subtle, informative) */}
      <p className="sr-only">{t.listenXP} {listenTick}</p>
    </div>
  );
};
