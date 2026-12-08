import type {
  AuthenticationResponseJSON,
  PublicKeyCredentialCreationOptionsJSON,
  PublicKeyCredentialRequestOptionsJSON,
  RegistrationResponseJSON,
} from '@simplewebauthn/browser';
import type {
  AIProviderSnapshot,
  CEFRLevel,
  CurriculumUnit,
  CustomRSSSource,
  DeutschFlow2AdminConfig,
  DictionaryLookupResult,
  GrammarLibraryEntry,
  ImportantSentenceEntry,
  LearnerProfileState,
  LearningActivityType,
  LearningContentInput,
  LearningEngineErrorReport,
  LearningJobStatus,
  LearningLesson,
  LearningTelemetryStats,
  MovieSeriesTitle,
  NewsArticle,
  NewsCategory,
  NewsSourceMeta,
  PlacementQuestion,
  PodcastShowMeta,
  PodcastShowWithEpisodes,
  RadioCategory,
  RadioStation,
  ResolvedMediaClassroomTarget,
  SentenceAnalysisResult,
  SourceHealthStatus,
  StreamingPlatform,
  UserAchievement,
  UserMistake,
  VocabItem,
  VocabReviewRating,
  WeeklyReport,
  WritingEvaluationResult,
  XPTransaction,
  YouTubeCategory,
  YouTubeChannelMeta,
  YouTubeVideo,
} from '../types/media';

const CLIENT_DICT_CACHE = new Map<string, DictionaryLookupResult>();

async function parseJsonSafely<T>(res: Response): Promise<T> {
  const ct = (res.headers.get('content-type') || '').toLowerCase();
  const text = await res.text();
  if (!ct.includes('application/json')) {
    throw new Error('استجاب الخادم بتنسيق غير متوقع. يرجى المحاولة مرة أخرى.');
  }
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error('تعذر قراءة بيانات الاستجابة من الخادم.');
  }
}

const SNAPSHOT_PREFIX = 'df_cache_snapshot_v1_';

function saveSnapshot<T>(key: string, data: T): void {
  try {
    localStorage.setItem(
      `${SNAPSHOT_PREFIX}${key}`,
      JSON.stringify({ savedAt: new Date().toISOString(), data })
    );
  } catch {
    // Ignore quota errors
  }
}

function readSnapshot<T>(key: string): { savedAt: string; data: T } | null {
  try {
    const raw = localStorage.getItem(`${SNAPSHOT_PREFIX}${key}`);
    if (!raw) return null;
    return JSON.parse(raw) as { savedAt: string; data: T };
  } catch {
    return null;
  }
}

export async function fetchRadioStations(params: {
  q?: string;
  category?: RadioCategory;
  state?: string;
  offset?: number;
  limit?: number;
  force?: boolean;
}): Promise<{
  total: number;
  poolTotal: number;
  stations: RadioStation[];
  states: string[];
  health?: SourceHealthStatus;
  fromOfflineCache?: boolean;
}> {
  const qs = new URLSearchParams();
  if (params.q) qs.set('q', params.q);
  if (params.category) qs.set('category', params.category);
  if (params.state) qs.set('state', params.state);
  if (params.offset !== undefined) qs.set('offset', String(params.offset));
  if (params.limit !== undefined) qs.set('limit', String(params.limit));
  if (params.force) qs.set('force', '1');

  const cacheKey = `radio_${params.category || 'all'}_${params.offset || 0}`;
  try {
    const res = await fetch(`/api/radio/stations?${qs.toString()}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    if (!params.q && !params.state) saveSnapshot(cacheKey, data);
    return data;
  } catch (err) {
    const snap = readSnapshot<{
      total: number;
      poolTotal: number;
      stations: RadioStation[];
      states: string[];
    }>(cacheKey);
    if (snap) {
      return { ...snap.data, fromOfflineCache: true };
    }
    throw err;
  }
}

export async function fetchNewsFeed(params?: {
  category?: NewsCategory;
  source?: string;
  q?: string;
  force?: boolean;
}): Promise<{
  total: number;
  articles: NewsArticle[];
  sources: NewsSourceMeta[];
  health: SourceHealthStatus[];
  lastUpdated: string;
  fromOfflineCache?: boolean;
}> {
  const qs = new URLSearchParams();
  if (params?.category) qs.set('category', params.category);
  if (params?.source) qs.set('source', params.source);
  if (params?.q) qs.set('q', params.q);
  if (params?.force) qs.set('force', '1');

  try {
    const res = await fetch(`/api/news?${qs.toString()}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    if (!params?.q && !params?.source && (!params?.category || params.category === 'all')) {
      saveSnapshot('news_all', data);
    }
    return data;
  } catch (err) {
    const snap = readSnapshot<{
      total: number;
      articles: NewsArticle[];
      sources: NewsSourceMeta[];
      health: SourceHealthStatus[];
      lastUpdated: string;
    }>('news_all');
    if (snap) {
      return { ...snap.data, fromOfflineCache: true };
    }
    throw err;
  }
}

/** Full tagesschau article detail — video stream + complete text blocks. */
export interface TagesschauArticleDetail {
  kicker: string;
  title: string;
  dateIso: string;
  videoUrl: string | null;
  videoPoster: string | null;
  paragraphs: Array<{ type: 'paragraph' | 'headline'; text: string }>;
  shareUrl: string;
}

export async function fetchTagesschauArticleDetail(link: string): Promise<TagesschauArticleDetail> {
  const res = await fetch(`/api/tagesschau/article?link=${encodeURIComponent(link)}`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()) as TagesschauArticleDetail;
}

/** News Studio detail — works for ANY magazine: real video (when the
 *  publisher embeds one) + full article text, tagesschau included. */
export interface ArticleDetail extends TagesschauArticleDetail {
  mediaCaption?: string;
  attribution?: string;
  /** Full-length video duration in seconds (e.g. ZDF PT23M42S → 1422) */
  videoDuration?: number;
}

export async function fetchArticleDetail(link: string, expectTitle?: string): Promise<ArticleDetail> {
  const t = expectTitle ? `&t=${encodeURIComponent(expectTitle)}` : '';
  const res = await fetch(`/api/news/article-detail?link=${encodeURIComponent(link)}${t}`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()) as ArticleDetail;
}

export async function fetchCustomNewsFeeds(sources: CustomRSSSource[]): Promise<NewsArticle[]> {
  if (!sources.length) return [];
  try {
    const res = await fetch('/api/news/custom', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sources: sources.filter((s) => s.enabled) }),
    });
    if (!res.ok) return [];
    const json = (await res.json()) as { articles: NewsArticle[] };
    return json.articles || [];
  } catch {
    return [];
  }
}

export async function fetchYouTubeVideos(params?: {
  category?: YouTubeCategory;
  channelId?: string;
  q?: string;
  force?: boolean;
}): Promise<{
  total: number;
  videos: YouTubeVideo[];
  channels: YouTubeChannelMeta[];
  usingYouTubeApi: boolean;
  health: SourceHealthStatus[];
  lastUpdated: string;
  fromOfflineCache?: boolean;
}> {
  const qs = new URLSearchParams();
  if (params?.category) qs.set('category', params.category);
  if (params?.channelId) qs.set('channelId', params.channelId);
  if (params?.q) qs.set('q', params.q);
  if (params?.force) qs.set('force', '1');

  try {
    const res = await fetch(`/api/youtube?${qs.toString()}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    if (!params?.q && !params?.channelId && (!params?.category || params.category === 'all')) {
      saveSnapshot('youtube_all', data);
    }
    return data;
  } catch (err) {
    const snap = readSnapshot<{
      total: number;
      videos: YouTubeVideo[];
      channels: YouTubeChannelMeta[];
      usingYouTubeApi: boolean;
      health: SourceHealthStatus[];
      lastUpdated: string;
    }>('youtube_all');
    if (snap) {
      return { ...snap.data, fromOfflineCache: true };
    }
    throw err;
  }
}

export async function fetchPodcasts(params?: {
  category?: string;
  showId?: string;
  force?: boolean;
}): Promise<{
  shows: PodcastShowWithEpisodes[];
  catalog: PodcastShowMeta[];
  health: SourceHealthStatus[];
  lastUpdated: string;
  fromOfflineCache?: boolean;
}> {
  const qs = new URLSearchParams();
  if (params?.category) qs.set('category', params.category);
  if (params?.showId) qs.set('showId', params.showId);
  if (params?.force) qs.set('force', '1');

  try {
    const res = await fetch(`/api/podcasts?${qs.toString()}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    if (!params?.showId && (!params?.category || params.category === 'all')) {
      saveSnapshot('podcasts_all', data);
    }
    return data;
  } catch (err) {
    const snap = readSnapshot<{
      shows: PodcastShowWithEpisodes[];
      catalog: PodcastShowMeta[];
      health: SourceHealthStatus[];
      lastUpdated: string;
    }>('podcasts_all');
    if (snap) {
      return { ...snap.data, fromOfflineCache: true };
    }
    throw err;
  }
}

export async function discoverPodcasts(q: string): Promise<
  Array<{
    id: string;
    title: string;
    publisher: string;
    rssUrl: string;
    websiteUrl: string;
    coverUrl?: string;
    genre: string;
  }>
> {
  const res = await fetch(`/api/podcasts/discover?q=${encodeURIComponent(q)}`);
  if (!res.ok) return [];
  const data = await res.json();
  return data.results || [];
}

export async function loadPodcastEpisodes(show: PodcastShowMeta): Promise<PodcastShowWithEpisodes> {
  const res = await fetch('/api/podcasts/episodes', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ show }),
  });
  if (!res.ok) throw new Error('Could not load podcast feed');
  const data = (await res.json()) as { show: PodcastShowWithEpisodes };
  return data.show;
}

export async function fetchMoviesDirectory(): Promise<{
  platforms: StreamingPlatform[];
  titles: MovieSeriesTitle[];
}> {
  const res = await fetch('/api/movies');
  if (!res.ok) throw new Error('Failed to load movies directory');
  return res.json();
}

export async function fetchAllSourcesHealth(): Promise<{
  news: NewsSourceMeta[];
  youtube: YouTubeChannelMeta[];
  podcasts: PodcastShowMeta[];
  platforms: StreamingPlatform[];
  health: SourceHealthStatus[];
}> {
  const res = await fetch('/api/sources');
  if (!res.ok) throw new Error('Failed to load sources');
  return res.json();
}

export async function validateCustomRss(
  rssUrl: string,
  name?: string
): Promise<{ valid: boolean; name: string; rssUrl: string }> {
  const res = await fetch('/api/sources/validate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ rssUrl, name }),
  });
  const data = await parseJsonSafely<{ valid: boolean; name: string; rssUrl: string; error?: string }>(res);
  if (!res.ok) throw new Error(data.error || 'Validation failed');
  return data;
}

/** Browser-side keyless sentence translation fallback. The free translators
 * block cloud IPs (Render), but the learner's own device is not blocked, and
 * clients5 (Chrome dictionary endpoint) sends `access-control-allow-origin: *`.
 * Chain: clients5 -> gtx -> MyMemory (per-device daily quota). */
export async function browserTranslateSentence(
  deText: string,
  target: 'ar' | 'en' = 'ar'
): Promise<string> {
  const clean = deText.trim().slice(0, 900);
  if (!clean) throw new Error('empty text');

  // 1) clients5 dict-chrome-ex — CORS *, high quality, works from browsers.
  try {
    const r = await fetch(
      `https://clients5.google.com/translate_a/t?client=dict-chrome-ex&sl=de&tl=${target}&q=${encodeURIComponent(clean)}`,
      { signal: AbortSignal.timeout(9000) }
    );
    if (r.ok) {
      const data = (await r.json()) as unknown;
      let out = '';
      if (Array.isArray(data)) {
        if (typeof data[0] === 'string') {
          out = data.filter((x): x is string => typeof x === 'string').join(' ');
        } else if (Array.isArray(data[0])) {
          out = (data as unknown[])
            .map((seg) => (Array.isArray(seg) ? String(seg[0]) : ''))
            .filter(Boolean)
            .join(' ');
        }
      } else if (data && typeof data === 'object') {
        const sentences = (data as { sentences?: Array<{ trans?: string }> }).sentences;
        out = (sentences || []).map((s) => s.trans || '').join('');
      }
      if (out.trim()) return out.trim();
    }
  } catch {
    /* try next provider */
  }

  // 2) gtx dj=1 — sometimes rate-limited; harmless to attempt.
  try {
    const r = await fetch(
      `https://translate.googleapis.com/translate_a/single?client=gtx&sl=de&tl=${target}&dt=t&dj=1&q=${encodeURIComponent(clean)}`,
      { signal: AbortSignal.timeout(9000) }
    );
    if (r.ok) {
      const data = (await r.json()) as { sentences?: Array<{ trans?: string }> };
      const out = (data.sentences || []).map((s) => s.trans || '').join('');
      if (out.trim()) return out.trim();
    }
  } catch {
    /* try next provider */
  }

  // 3) MyMemory — quota is per client IP, so usually available for learners.
  try {
    const r = await fetch(
      `https://api.mymemory.translated.net/get?q=${encodeURIComponent(clean.slice(0, 460))}&langpair=de|${target}`,
      { signal: AbortSignal.timeout(9000) }
    );
    if (r.ok) {
      const data = (await r.json()) as { responseData?: { translatedText?: string } };
      const out = (data.responseData?.translatedText || '').trim();
      if (out && !/MYMEMORY WARNING|INVALID/i.test(out)) return out;
    }
  } catch {
    /* all providers failed */
  }
  throw new Error('تعذرت ترجمة الجملة من جميع المزودين.');
}

export async function translateGermanOnDemand(
  text: string,
  target: 'ar' | 'en' = 'ar',
  sentence = ''
): Promise<DictionaryLookupResult> {
  const clean = text.trim();
  const cacheKey = `${target}::${clean.toLowerCase()}::${sentence.slice(0, 60).toLowerCase()}`;
  const cached = CLIENT_DICT_CACHE.get(cacheKey);
  if (cached) return { ...cached, cached: true };

  const res = await fetch('/api/translate', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({ text: clean, sentence, target }),
  });

  const data = await parseJsonSafely<DictionaryLookupResult & { error?: string }>(res);
  if (!res.ok) {
    throw new Error(data.error || 'تعذرت الترجمة الفورية حالياً.');
  }
  CLIENT_DICT_CACHE.set(cacheKey, data);
  return data;
}

export async function runUnifiedSearch(q: string): Promise<{
  radio: RadioStation[];
  news: NewsArticle[];
  videos: YouTubeVideo[];
  podcasts: PodcastShowMeta[];
  episodes: any[];
  movies: MovieSeriesTitle[];
  platforms: StreamingPlatform[];
}> {
  const res = await fetch(`/api/search?q=${encodeURIComponent(q)}`);
  if (!res.ok) throw new Error('Search failed');
  return res.json();
}

export interface PublicAppConfig {
  heroTitleAr: string;
  heroTitleDe: string;
  heroTitleEn: string;
  heroSubtitleAr: string;
  heroSubtitleDe: string;
  heroSubtitleEn: string;
  landingHeadlineAr: string;
  landingHeadlineDe: string;
  landingHeadlineEn: string;
  announcementAr: string;
  announcementDe: string;
  announcementEn: string;
  hiddenModuleIds: string[];
  learningConfig?: DeutschFlow2AdminConfig;
  updatedAt: string;
}

export interface AdminSessionStatus {
  authenticated: boolean;
  isBootstrapped: boolean;
  envPasscodeActive: boolean;
  role?: 'admin';
  email?: string;
}

export interface SuggestionItem {
  id: string;
  title: string;
  category: string;
  message: string;
  senderEmail?: string;
  deliveredViaEmail: boolean;
  createdAt: string;
}

export async function fetchPublicAppConfig(): Promise<PublicAppConfig | null> {
  try {
    const res = await fetch('/api/app-config');
    if (!res.ok) return null;
    const data = await parseJsonSafely<{ config: PublicAppConfig }>(res);
    return data.config;
  } catch {
    return null;
  }
}

export async function submitDeveloperSuggestion(params: {
  title: string;
  category: string;
  message: string;
  senderEmail?: string;
}): Promise<{
  ok: boolean;
  id: string;
  deliveredViaEmail: boolean;
  mailtoUrl: string;
  createdAt: string;
}> {
  const res = await fetch('/api/suggestions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(params),
  });
  const data = await parseJsonSafely<{
    ok: boolean;
    id: string;
    deliveredViaEmail: boolean;
    mailtoUrl: string;
    createdAt: string;
    error?: string;
  }>(res);
  if (!res.ok) {
    throw new Error(data.error || 'تعذر إرسال الاقتراح حالياً.');
  }
  return data;
}

export async function fetchAdminSession(token: string | null): Promise<AdminSessionStatus> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch('/api/admin/session', { headers });
  return parseJsonSafely<AdminSessionStatus>(res);
}

export async function bootstrapAdminOwner(
  email: string,
  password: string
): Promise<{ token: string; email: string; role: 'admin' }> {
  const res = await fetch('/api/admin/bootstrap', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  const data = await parseJsonSafely<{ token?: string; email?: string; role?: 'admin'; error?: string }>(res);
  if (!res.ok || !data.token) {
    throw new Error(data.error || 'Owner claim failed');
  }
  return { token: data.token, email: data.email || email, role: data.role || 'admin' };
}

export async function loginAdminOwner(
  email: string,
  password: string
): Promise<{ token: string; email: string; role: 'admin' }> {
  const res = await fetch('/api/admin/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  const data = await parseJsonSafely<{ token?: string; email?: string; role?: 'admin'; error?: string }>(res);
  if (!res.ok || !data.token) {
    throw new Error(data.error || 'Invalid credentials');
  }
  return { token: data.token, email: data.email || email, role: data.role || 'admin' };
}

export async function fetchAdminOverview(token: string): Promise<{
  config: PublicAppConfig;
  suggestions: SuggestionItem[];
  sourceHealth: SourceHealthStatus[];
  learningTelemetry?: LearningTelemetryStats;
  errorReports?: LearningEngineErrorReport[];
}> {
  const res = await fetch('/api/admin/overview', {
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
  });
  const data = await parseJsonSafely<{
    config: PublicAppConfig;
    suggestions: SuggestionItem[];
    sourceHealth: SourceHealthStatus[];
    learningTelemetry?: LearningTelemetryStats;
    errorReports?: LearningEngineErrorReport[];
    error?: string;
  }>(res);
  if (!res.ok) throw new Error(data.error || 'Unauthorized');
  return data;
}

export async function resolveAdminLearningReport(
  token: string,
  reportId: string
): Promise<LearningEngineErrorReport> {
  const res = await fetch(`/api/admin/learning-reports/${encodeURIComponent(reportId)}/resolve`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
  });
  const data = await parseJsonSafely<{ report?: LearningEngineErrorReport; error?: string }>(res);
  if (!res.ok || !data.report) throw new Error(data.error || 'Failed to resolve report');
  return data.report;
}

export async function updateAdminConfig(
  token: string,
  patch: Partial<PublicAppConfig>
): Promise<PublicAppConfig> {
  const res = await fetch('/api/admin/config', {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify(patch),
  });
  const data = await parseJsonSafely<{ config?: PublicAppConfig; error?: string }>(res);
  if (!res.ok || !data.config) throw new Error(data.error || 'Update failed');
  return data.config;
}

// ---------------------------------------------------------------------------
// DeutschFlow 2.0 — Learner Profile & Intelligent Ecosystem Client
// ---------------------------------------------------------------------------

const PROFILE_ID_STORAGE_KEY = 'df_learner_profile_id_v1';

export function getOrCreateLearnerProfileId(): string {
  try {
    const existing = localStorage.getItem(PROFILE_ID_STORAGE_KEY);
    if (existing && /^[a-zA-Z0-9_-]{8,64}$/.test(existing)) {
      return existing;
    }
    const generated =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? `df_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`
        : `df_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
    localStorage.setItem(PROFILE_ID_STORAGE_KEY, generated);
    return generated;
  } catch {
    return 'df_session_fallback_profile';
  }
}

export function setLearnerProfileId(profileId: string): void {
  try {
    localStorage.setItem(PROFILE_ID_STORAGE_KEY, profileId);
  } catch {
    // Ignore storage errors
  }
}

export function getBrowserTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

function learningHeaders(): Record<string, string> {
  return {
    'Content-Type': 'application/json',
    Accept: 'application/json',
    'X-DeutschFlow-Profile': getOrCreateLearnerProfileId(),
  };
}

export interface ProfilePayloadResponse {
  profile: LearnerProfileState;
  weeklyReport: WeeklyReport;
  availableWeeks: string[];
  xpAwarded?: XPTransaction[];
  unlockedAchievements?: UserAchievement[];
}

export async function fetchLearnerProfile(weekKey?: string): Promise<ProfilePayloadResponse> {
  const qs = new URLSearchParams({ tz: getBrowserTimezone() });
  if (weekKey) qs.set('weekKey', weekKey);
  const res = await fetch(`/api/learning/profile?${qs.toString()}`, {
    headers: { Accept: 'application/json', 'X-DeutschFlow-Profile': getOrCreateLearnerProfileId() },
  });
  const data = await parseJsonSafely<ProfilePayloadResponse & { error?: string }>(res);
  if (!res.ok) throw new Error(data.error || 'Failed to load learner profile');
  return data;
}

export async function updateLearnerProfilePreferences(patch: {
  dailyGoalMinutes?: number;
  weeklyGoalMinutes?: number;
  cefrLevel?: CEFRLevel;
  notificationPrefs?: {
    enabled?: boolean;
    permissionState?: 'default' | 'granted' | 'denied';
    categories?: {
      learningReminders?: boolean;
      vocabReviews?: boolean;
      progress?: boolean;
      social?: boolean;
      scenarios?: boolean;
    };
    reminderTimes?: string[];
    studyDays?: number[];
    quietHours?: { from: string; to: string };
  };
  vocabCollectionUpdate?: { vocabId: string; collections: string[]; note?: string };
  deleteVocabId?: string;
  vocabEdit?: {
    vocabId: string;
    patch?: Partial<{
      word: string;
      translation: string;
      translationEn: string;
      article: string;
      plural: string;
      sentence: string;
      note: string;
      phonetic: string;
      wordCategory: string;
      cefrLevel: string;
    }>;
    addContextSentence?: {
      text: string;
      translationAr?: string;
      sourceTitle?: string;
      sourceUrl?: string;
    };
  };
}): Promise<ProfilePayloadResponse> {
  const res = await fetch('/api/learning/profile', {
    method: 'PATCH',
    headers: learningHeaders(),
    body: JSON.stringify({ ...patch, timezone: getBrowserTimezone() }),
  });
  const data = await parseJsonSafely<ProfilePayloadResponse & { error?: string }>(res);
  if (!res.ok) throw new Error(data.error || 'Failed to update preferences');
  return data;
}

export async function restoreProfileBySyncCode(syncCode: string): Promise<ProfilePayloadResponse> {
  const res = await fetch('/api/learning/sync-restore', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ syncCode: syncCode.trim() }),
  });
  const data = await parseJsonSafely<ProfilePayloadResponse & { error?: string }>(res);
  if (!res.ok) throw new Error(data.error || 'Sync code restore failed');
  setLearnerProfileId(data.profile.profileId);
  return data;
}

export async function postLearnerActivity(payload: {
  type: LearningActivityType;
  durationSeconds?: number;
  scorePct?: number;
  cefrLevel?: CEFRLevel;
  skill?: 'reading' | 'listening' | 'vocabulary' | 'grammar' | 'writing';
  sourceId?: string;
  sourceTitle?: string;
  articleCompleted?: boolean;
}): Promise<ProfilePayloadResponse> {
  const res = await fetch('/api/learning/activity', {
    method: 'POST',
    headers: learningHeaders(),
    body: JSON.stringify({ ...payload, timezone: getBrowserTimezone() }),
  });
  const data = await parseJsonSafely<ProfilePayloadResponse & { error?: string }>(res);
  if (!res.ok) throw new Error(data.error || 'Failed to record activity');
  return data;
}

export async function postDailyVocabMissionComplete(payload: {
  savedWordsCount: number;
  quizPassed: boolean;
}): Promise<ProfilePayloadResponse> {
  const res = await fetch('/api/learning/missions/vocab-complete', {
    method: 'POST',
    headers: learningHeaders(),
    body: JSON.stringify({ ...payload, timezone: getBrowserTimezone() }),
  });
  const data = await parseJsonSafely<ProfilePayloadResponse & { error?: string }>(res);
  if (!res.ok) throw new Error(data.error || 'Failed to update mission');
  return data;
}

export async function upsertLearnerVocabulary(
  items: Array<Partial<VocabItem> & { word: string }>
): Promise<ProfilePayloadResponse & { addedCount: number; mergedCount: number }> {
  const res = await fetch('/api/learning/vocabulary/upsert', {
    method: 'POST',
    headers: learningHeaders(),
    body: JSON.stringify({ items, timezone: getBrowserTimezone() }),
  });
  const data = await parseJsonSafely<
    ProfilePayloadResponse & { addedCount: number; mergedCount: number; error?: string }
  >(res);
  if (!res.ok) throw new Error(data.error || 'Failed to save vocabulary');
  return data;
}

export async function submitVocabSM2Review(
  vocabId: string,
  rating: VocabReviewRating
): Promise<ProfilePayloadResponse & { updatedItem: VocabItem | null }> {
  const res = await fetch('/api/learning/vocabulary/review', {
    method: 'POST',
    headers: learningHeaders(),
    body: JSON.stringify({ vocabId, rating, timezone: getBrowserTimezone() }),
  });
  const data = await parseJsonSafely<
    ProfilePayloadResponse & { updatedItem: VocabItem | null; error?: string }
  >(res);
  if (!res.ok) throw new Error(data.error || 'Failed to submit review');
  return data;
}

export async function postLearningMistakes(
  mistakes: Array<Omit<UserMistake, 'id' | 'count' | 'lastSeenAt'>>
): Promise<ProfilePayloadResponse> {
  const res = await fetch('/api/learning/mistakes', {
    method: 'POST',
    headers: learningHeaders(),
    body: JSON.stringify({ mistakes, timezone: getBrowserTimezone() }),
  });
  const data = await parseJsonSafely<ProfilePayloadResponse & { error?: string }>(res);
  if (!res.ok) throw new Error(data.error || 'Failed to record mistakes');
  return data;
}

export async function fetchCefrCurriculum(): Promise<{
  units: CurriculumUnit[];
  grammarLibrary: GrammarLibraryEntry[];
  importantSentences: ImportantSentenceEntry[];
  placementQuestions: PlacementQuestion[];
}> {
  const res = await fetch('/api/learning/curriculum', { headers: { Accept: 'application/json' } });
  const data = await parseJsonSafely<{
    units: CurriculumUnit[];
    grammarLibrary: GrammarLibraryEntry[];
    importantSentences: ImportantSentenceEntry[];
    placementQuestions: PlacementQuestion[];
    error?: string;
  }>(res);
  if (!res.ok) throw new Error(data.error || 'Failed to load curriculum');
  return data;
}

export async function completeCefrTarget(payload: {
  kind: 'lesson' | 'unit';
  targetId: string;
  scorePct: number;
  cefrLevel: CEFRLevel;
  mistakes?: Array<Omit<UserMistake, 'id' | 'count' | 'lastSeenAt'>>;
}): Promise<ProfilePayloadResponse & { passed: boolean }> {
  const res = await fetch('/api/learning/curriculum/complete', {
    method: 'POST',
    headers: learningHeaders(),
    body: JSON.stringify({ ...payload, timezone: getBrowserTimezone() }),
  });
  const data = await parseJsonSafely<ProfilePayloadResponse & { passed: boolean; error?: string }>(res);
  if (!res.ok) throw new Error(data.error || 'Failed to record curriculum completion');
  return data;
}

export async function submitCefrPlacement(
  answers: Array<{ questionId: string; selectedIndex: number }>
): Promise<
  ProfilePayloadResponse & {
    result: { level: CEFRLevel; scorePct: number; correctCount: number; totalCount: number };
  }
> {
  const res = await fetch('/api/learning/placement/submit', {
    method: 'POST',
    headers: learningHeaders(),
    body: JSON.stringify({ answers, timezone: getBrowserTimezone() }),
  });
  const data = await parseJsonSafely<
    ProfilePayloadResponse & {
      result: { level: CEFRLevel; scorePct: number; correctCount: number; totalCount: number };
      error?: string;
    }
  >(res);
  if (!res.ok) throw new Error(data.error || 'Placement submission failed');
  return data;
}

export async function fetchWeeklyReport(weekKey?: string): Promise<{
  report: WeeklyReport;
  availableWeeks: string[];
}> {
  const qs = new URLSearchParams({ tz: getBrowserTimezone() });
  if (weekKey) qs.set('weekKey', weekKey);
  const res = await fetch(`/api/learning/weekly-report?${qs.toString()}`, {
    headers: { Accept: 'application/json', 'X-DeutschFlow-Profile': getOrCreateLearnerProfileId() },
  });
  const data = await parseJsonSafely<{
    report: WeeklyReport;
    availableWeeks: string[];
    error?: string;
  }>(res);
  if (!res.ok) throw new Error(data.error || 'Failed to fetch weekly report');
  return data;
}

export interface LearningEngineStatusInfo {
  geminiConfigured: boolean;
  textModel: string;
  transcriptionModel: string;
  activeTextProvider?: string | null;
  providers?: AIProviderSnapshot[];
  telemetry: {
    totalLessonsGenerated: number;
    aiRequestsCount: number;
    aiCacheHitsCount: number;
    aiErrorsCount: number;
    quotaExceededCount?: number;
    lastGeminiError?: string;
    lastErrorReason?: string;
  };
}

export async function fetchLearningEngineStatus(): Promise<LearningEngineStatusInfo> {
  const res = await fetch('/api/learning-engine/status', {
    headers: { Accept: 'application/json' },
  });
  const data = await parseJsonSafely<LearningEngineStatusInfo & { error?: string }>(res);
  if (!res.ok) throw new Error(data.error || 'Failed to read learning engine status');
  return data;
}

export async function fetchLearningEngineProviders(probe = false): Promise<AIProviderSnapshot[]> {
  const res = await fetch(`/api/learning-engine/providers${probe ? '?probe=1' : ''}`, {
    headers: { Accept: 'application/json' },
  });
  const data = await parseJsonSafely<{ providers?: AIProviderSnapshot[]; error?: string }>(res);
  if (!res.ok || !Array.isArray(data.providers)) {
    throw new Error(data.error || 'تعذر قراءة حالة مزودي الذكاء الاصطناعي.');
  }
  return data.providers;
}

export async function resolveClassroomMediaUrlClient(
  url: string
): Promise<ResolvedMediaClassroomTarget> {
  const res = await fetch('/api/learning-engine/resolve-url', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ url: url.trim() }),
  });
  const data = await parseJsonSafely<{ target?: ResolvedMediaClassroomTarget; error?: string }>(res);
  if (!res.ok || !data.target) {
    throw new Error(data.error || 'تعذر تحليل الرابط. تأكد من إدخال رابط YouTube أو Podcast أو مقال ألماني عام.');
  }
  return data.target;
}

export async function startLearningEngineJob(
  input: LearningContentInput
): Promise<LearningJobStatus> {
  const res = await fetch('/api/learning-engine/jobs', {
    method: 'POST',
    headers: learningHeaders(),
    body: JSON.stringify(input),
  });
  const data = await parseJsonSafely<{ job?: LearningJobStatus; error?: string }>(res);
  if (!res.ok || !data.job) {
    throw new Error(data.error || 'تعذر بدء بناء الدرس الذكي لهذا المحتوى.');
  }
  return data.job;
}

export async function pollLearningEngineJob(jobId: string): Promise<LearningJobStatus> {
  const res = await fetch(`/api/learning-engine/jobs/${encodeURIComponent(jobId)}`, {
    headers: { Accept: 'application/json', 'X-DeutschFlow-Profile': getOrCreateLearnerProfileId() },
  });
  const data = await parseJsonSafely<{ job?: LearningJobStatus; error?: string }>(res);
  if (!res.ok || !data.job) {
    throw new Error(data.error || 'تعذر متابعة حالة الدرس.');
  }
  return data.job;
}

export async function cancelLearningEngineJob(jobId: string): Promise<LearningJobStatus | null> {
  const res = await fetch(`/api/learning-engine/jobs/${encodeURIComponent(jobId)}/cancel`, {
    method: 'POST',
    headers: learningHeaders(),
    body: JSON.stringify({}),
  });
  const data = await parseJsonSafely<{ job?: LearningJobStatus }>(res);
  return data.job || null;
}

export async function generateLearningEngineCourse(
  input: LearningContentInput
): Promise<LearningLesson> {
  const res = await fetch('/api/learning-engine/generate', {
    method: 'POST',
    headers: learningHeaders(),
    body: JSON.stringify(input),
  });
  const data = await parseJsonSafely<{ lesson?: LearningLesson; error?: string }>(res);
  if (!res.ok || !data.lesson) {
    throw new Error(data.error || 'تعذر توليد الدرس الذكي لهذا المحتوى.');
  }
  return data.lesson;
}

export async function analyzeSentenceViaEngine(sentenceDe: string): Promise<SentenceAnalysisResult> {
  const res = await fetch('/api/learning-engine/analyze-sentence', {
    method: 'POST',
    headers: learningHeaders(),
    body: JSON.stringify({ sentenceDe }),
  });
  const data = await parseJsonSafely<{ analysis?: SentenceAnalysisResult; error?: string }>(res);
  if (!res.ok || !data.analysis) {
    throw new Error(data.error || 'تعذر تحليل الجملة حالياً.');
  }
  return data.analysis;
}

export async function evaluateWritingViaEngine(payload: {
  promptDe: string;
  userText: string;
  targetWords: string[];
  cefrLevel: CEFRLevel;
}): Promise<WritingEvaluationResult> {
  const res = await fetch('/api/learning-engine/evaluate-writing', {
    method: 'POST',
    headers: learningHeaders(),
    body: JSON.stringify(payload),
  });
  const data = await parseJsonSafely<{ evaluation?: WritingEvaluationResult; error?: string }>(res);
  if (!res.ok || !data.evaluation) {
    throw new Error(data.error || 'تعذر تقييم الكتابة حالياً.');
  }
  return data.evaluation;
}

export async function completeLearningEngineLesson(payload: {
  lessonId: string;
  sourceTitle: string;
  cefrLevel?: CEFRLevel;
  quizScorePct: number;
  mistakes?: Array<Omit<UserMistake, 'id' | 'count' | 'lastSeenAt'>>;
}): Promise<ProfilePayloadResponse> {
  const res = await fetch('/api/learning-engine/complete', {
    method: 'POST',
    headers: learningHeaders(),
    body: JSON.stringify({ ...payload, timezone: getBrowserTimezone() }),
  });
  const data = await parseJsonSafely<ProfilePayloadResponse & { error?: string }>(res);
  if (!res.ok) throw new Error(data.error || 'Failed to record lesson completion');
  return data;
}

export async function reportLearningEngineError(payload: {
  lessonId: string;
  sourceTitle: string;
  section: string;
  message: string;
}): Promise<LearningEngineErrorReport> {
  const res = await fetch('/api/learning-engine/report-error', {
    method: 'POST',
    headers: learningHeaders(),
    body: JSON.stringify(payload),
  });
  const data = await parseJsonSafely<{ report?: LearningEngineErrorReport; error?: string }>(res);
  if (!res.ok || !data.report) throw new Error(data.error || 'Failed to report error');
  return data.report;
}

// ---------------------------------------------------------------------------
// Fingerprint (WebAuthn/Passkeys) authentication — the biometric gate in
// front of the workspace
// ---------------------------------------------------------------------------

export interface BiometricAuthSession {
  userId: string;
  displayName: string;
  /** canonical username when the unified account system knows one */
  username?: string;
  /** true once username/country/level are set (onboarding done) */
  profileComplete?: boolean;
}

/** Machine-readable reasons the auth endpoints attach to an error, so the UI
 *  can react without matching on message text. */
export type BiometricApiCode =
  /** the server knows no fingerprint at all (its data was reset) */
  | 'NOT_ENROLLED'
  /** this device's fingerprint is no longer known to the server */
  | 'UNKNOWN_CREDENTIAL'
  /** the attempt took longer than the server allows */
  | 'CHALLENGE_EXPIRED'
  /** too many attempts from this network */
  | 'RATE_LIMITED'
  /** username-assisted sign-in: no account with this username exists */
  | 'USERNAME_NOT_FOUND'
  /** the account exists but has no passkey enrolled on this server */
  | 'NO_PASSKEY_FOR_USER'
  /** registration: the chosen username is already reserved */
  | 'USERNAME_TAKEN'
  /** password sign-in: this username does not exist (or was deleted) */
  | 'USERNAME_NOT_FOUND'
  /** password sign-in: the account has no password (passkey/Google only) */
  | 'NO_PASSWORD_SET'
  /** password sign-in: the password does not match the registered one */
  | 'WRONG_PASSWORD'
  /** password too short (8+ required) */
  | 'PASSWORD_TOO_SHORT'
  /** password sign-in with empty fields */
  | 'MISSING_FIELDS';

const BIOMETRIC_API_CODES: readonly string[] = ['NOT_ENROLLED', 'UNKNOWN_CREDENTIAL', 'CHALLENGE_EXPIRED'];

/** A failed biometric endpoint call, keeping the HTTP status and the
 *  server's error code so the UI can react to specific cases. */
export class BiometricApiError extends Error {
  readonly status: number;
  readonly code: BiometricApiCode | undefined;

  constructor(message: string, status: number, code?: BiometricApiCode) {
    super(message);
    this.name = 'BiometricApiError';
    this.status = status;
    this.code = code;
  }
}

function biometricErrorCode(status: number, code: unknown): BiometricApiCode | undefined {
  if (typeof code === 'string' && BIOMETRIC_API_CODES.includes(code)) {
    return code as BiometricApiCode;
  }
  return status === 429 ? 'RATE_LIMITED' : undefined;
}

const AUTH_TOKEN_STORAGE_KEY = 'df_biometric_session_v1';

export function getStoredAuthToken(): string | null {
  try {
    return localStorage.getItem(AUTH_TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function storeAuthToken(token: string): void {
  try {
    localStorage.setItem(AUTH_TOKEN_STORAGE_KEY, token);
  } catch {
    // Ignore quota errors — session then survives only in memory
  }
}

export function clearAuthToken(): void {
  try {
    localStorage.removeItem(AUTH_TOKEN_STORAGE_KEY);
  } catch {
    // Ignore
  }
}

export async function checkAuthSession(token: string): Promise<BiometricAuthSession | null> {
  const res = await fetch('/api/auth/session', {
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
  });
  const data = await parseJsonSafely<{
    authenticated?: boolean;
    userId?: string;
    displayName?: string;
    username?: string;
    profileComplete?: boolean;
    error?: string;
  }>(res);
  if (!res.ok) return null;
  return data.authenticated && data.userId
    ? {
        userId: data.userId,
        displayName: data.displayName || 'DeutschFlow Learner',
        username: data.username,
        profileComplete: data.profileComplete,
      }
    : null;
}

export async function startBiometricRegistration(
  userId: string,
  deviceName: string
): Promise<{ userId: string; options: PublicKeyCredentialCreationOptionsJSON }> {
  const res = await fetch('/api/auth/register/start', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ userId, deviceName }),
  });
  const data = await parseJsonSafely<{
    userId: string;
    options: PublicKeyCredentialCreationOptionsJSON;
    error?: string;
    code?: string;
  }>(res);
  if (!res.ok || !data.options) {
    throw new BiometricApiError(
      data.error || 'تعذر بدء تسجيل البصمة',
      res.status,
      biometricErrorCode(res.status, data.code)
    );
  }
  return { userId: data.userId, options: data.options };
}

export interface BiometricRegistrationProfile {
  username?: string;
  country?: string;
  german_level?: string;
}

export async function finishBiometricRegistration(
  userId: string,
  credential: RegistrationResponseJSON,
  deviceName: string,
  profile?: BiometricRegistrationProfile,
  password?: string
): Promise<{ token: string; userId: string; username?: string; profileComplete?: boolean }> {
  const res = await fetch('/api/auth/register/finish', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ userId, credential, deviceName, profile, password }),
  });
  const data = await parseJsonSafely<{
    ok?: boolean;
    userId?: string;
    token?: string;
    username?: string;
    profileComplete?: boolean;
    error?: string;
    code?: string;
  }>(res);
  if (!res.ok || !data.token || !data.userId) {
    throw new BiometricApiError(
      data.error || 'فشل إكمال تسجيل البصمة',
      res.status,
      biometricErrorCode(res.status, data.code)
    );
  }
  return { token: data.token, userId: data.userId, username: data.username, profileComplete: data.profileComplete };
}

/** Begins a fingerprint sign-in. `requestId` identifies this attempt on the
 *  server, so the finish step checks exactly this attempt's challenge even
 *  when an earlier attempt was cancelled and is still pending. An optional
 *  username scopes the allowed credentials to that account (§5). */
export async function startBiometricLogin(usernameOptions?: {
  username?: string;
}): Promise<{
  options: PublicKeyCredentialRequestOptionsJSON;
  requestId: string;
}> {
  const res = await fetch('/api/auth/login/start', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(usernameOptions || {}),
  });
  const data = await parseJsonSafely<{
    options?: PublicKeyCredentialRequestOptionsJSON;
    requestId?: string;
    error?: string;
    code?: string;
  }>(res);
  if (!res.ok || !data.options) {
    throw new BiometricApiError(
      data.error || 'تعذر بدء التعرف على البصمة',
      res.status,
      biometricErrorCode(res.status, data.code)
    );
  }
  return { options: data.options, requestId: typeof data.requestId === 'string' ? data.requestId : '' };
}

export async function finishBiometricLogin(
  credential: AuthenticationResponseJSON,
  requestId: string
): Promise<{ token: string; userId: string; displayName: string; username?: string; profileComplete?: boolean }> {
  const res = await fetch('/api/auth/login/finish', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ credential, requestId }),
  });
  const data = await parseJsonSafely<{
    ok?: boolean;
    userId?: string;
    token?: string;
    displayName?: string;
    username?: string;
    profileComplete?: boolean;
    error?: string;
    code?: string;
  }>(res);
  if (!res.ok || !data.token || !data.userId) {
    throw new BiometricApiError(
      data.error || 'فشل التحقق من البصمة',
      res.status,
      biometricErrorCode(res.status, data.code)
    );
  }
  return {
    token: data.token,
    userId: data.userId,
    displayName: data.displayName || 'DeutschFlow Learner',
    username: data.username,
    profileComplete: data.profileComplete,
  };
}

// ---------------------------------------------------------------------------
// Biometric opt-in for existing signed-in accounts (side-menu toggle)
// ---------------------------------------------------------------------------

const BIOMETRIC_ENABLED_KEY = 'df_biometric_enabled_v1';

export interface BiometricEnabledFlag {
  userId: string;
  username?: string;
  at: number;
}

export function getBiometricEnabledFlag(): BiometricEnabledFlag | null {
  try {
    const raw = localStorage.getItem(BIOMETRIC_ENABLED_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as BiometricEnabledFlag;
    return parsed && parsed.userId ? parsed : null;
  } catch {
    return null;
  }
}

export function setBiometricEnabledFlag(flag: BiometricEnabledFlag): void {
  try {
    localStorage.setItem(BIOMETRIC_ENABLED_KEY, JSON.stringify(flag));
  } catch {
    // Ignore quota errors
  }
}

export function clearBiometricEnabledFlag(): void {
  try {
    localStorage.removeItem(BIOMETRIC_ENABLED_KEY);
  } catch {
    // Ignore
  }
}

/** Begin the opt-in ceremony for the CURRENTLY signed-in account. */
export async function startBiometricEnrollment(): Promise<{
  enrollKey: string;
  options: PublicKeyCredentialCreationOptionsJSON;
  existingCredentials: number;
}> {
  const token = getStoredAuthToken();
  const res = await fetch('/api/auth/webauthn/enroll/start', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({}),
  });
  const data = await parseJsonSafely<{
    ok?: boolean;
    enrollKey?: string;
    options?: PublicKeyCredentialCreationOptionsJSON;
    existingCredentials?: number;
    error?: string;
    code?: string;
  }>(res);
  if (!res.ok || !data.options || !data.enrollKey) {
    throw new BiometricApiError(
      data.error || 'تعذر بدء تفعيل البصمة',
      res.status,
      biometricErrorCode(res.status, data.code)
    );
  }
  return {
    enrollKey: data.enrollKey,
    options: data.options,
    existingCredentials: data.existingCredentials || 0,
  };
}

/** Complete the opt-in ceremony; the passkey is attached to the signed-in
 *  account (never creates a new one). */
export async function finishBiometricEnrollment(
  enrollKey: string,
  credential: RegistrationResponseJSON,
  deviceName: string
): Promise<{ enabled: boolean; credentials: number }> {
  const token = getStoredAuthToken();
  const res = await fetch('/api/auth/webauthn/enroll/finish', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ enrollKey, credential, deviceName }),
  });
  const data = await parseJsonSafely<{
    ok?: boolean;
    enabled?: boolean;
    credentials?: number;
    error?: string;
    code?: string;
  }>(res);
  if (!res.ok || !data.ok) {
    throw new BiometricApiError(
      data.error || 'فشل تفعيل البصمة',
      res.status,
      biometricErrorCode(res.status, data.code)
    );
  }
  return { enabled: data.enabled === true, credentials: data.credentials || 0 };
}

// ---------------------------------------------------------------------------
// Username + password gateway (complements the passkey flow)
// ---------------------------------------------------------------------------

export interface PasswordAuthResult {
  token: string;
  userId: string;
  displayName: string;
}

/** Sign in with the registered username + password. The server names the
 *  source of failure: unknown username vs wrong password. */
export async function loginWithPassword(username: string, password: string): Promise<PasswordAuthResult> {
  const res = await fetch('/api/auth/password/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  const data = await parseJsonSafely<PasswordAuthResult & { error?: string; code?: string }>(res);
  if (!res.ok || !data.token) {
    throw new BiometricApiError(
      data.error || 'تعذر تسجيل الدخول.',
      res.status,
      biometricErrorCode(res.status, data.code)
    );
  }
  return { token: data.token, userId: data.userId, displayName: data.displayName };
}

export interface PasswordRegistrationPayload {
  username: string;
  email: string;
  country: string;
  german_level: string;
  password: string;
}

/** Create the full account (username + email + password) WITHOUT a WebAuthn
 *  ceremony. Biometric sign-in is enabled later from the side menu. */
export async function registerPasswordAccount(payload: PasswordRegistrationPayload): Promise<PasswordAuthResult> {
  const res = await fetch('/api/auth/password/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await parseJsonSafely<PasswordAuthResult & { error?: string; code?: string }>(res);
  if (!res.ok || !data.token) {
    throw new BiometricApiError(
      data.error || 'تعذر إنشاء الحساب.',
      res.status,
      biometricErrorCode(res.status, data.code)
    );
  }
  return { token: data.token, userId: data.userId, displayName: data.displayName };
}

/** Attach/update the password of the signed-in account (wizard step). */
export async function setAccountPassword(password: string): Promise<void> {
  const token = (() => {
    try {
      return localStorage.getItem(AUTH_TOKEN_STORAGE_KEY);
    } catch {
      return null;
    }
  })();
  const res = await fetch('/api/auth/password/set', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ password }),
  });
  const data = await parseJsonSafely<{ ok?: boolean; error?: string; code?: string }>(res);
  if (!res.ok) {
    throw new BiometricApiError(
      data.error || 'تعذر حفظ كلمة المرور.',
      res.status,
      biometricErrorCode(res.status, data.code)
    );
  }
}

export async function logoutBiometric(): Promise<void> {
  try {
    await fetch('/api/auth/logout', {
      method: 'POST',
      headers: { Accept: 'application/json' },
    });
  } catch {
    // Best effort — token is discarded client-side anyway
  }
  clearAuthToken();
}

