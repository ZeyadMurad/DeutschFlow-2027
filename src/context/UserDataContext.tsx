import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
  completeCefrTarget,
  completeLearningEngineLesson,
  fetchLearnerProfile,
  fetchWeeklyReport,
  getOrCreateLearnerProfileId,
  postDailyVocabMissionComplete,
  postLearnerActivity,
  postLearningMistakes,
  restoreProfileBySyncCode,
  submitCefrPlacement,
  submitVocabSM2Review,
  updateLearnerProfilePreferences,
  upsertLearnerVocabulary,
  type ProfilePayloadResponse,
} from '../services/api';
import {
  fetchCanonicalLearningState,
  syncLearningData,
} from '../services/accountApi';
import { registerSyncFlusher } from '../services/syncFlush';
import { useAuth } from './AuthContext';
import {
  createCustomRssSource,
  createHistoryEntry,
  createVocabEntry,
  DEFAULT_USER_DATA,
  exportUserDataJson,
  loadUserDataFromIDB,
  loadUserDataSync,
  parseImportedUserData,
  persistUserData,
  type FavoriteToggleItem,
} from '../services/storage';
import type {
  CEFRLevel,
  CustomRSSSource,
  HistoryItem,
  LearnerProfileState,
  LearningActivityType,
  LearningContentInput,
  NewsCategory,
  RadioStation,
  UserAchievement,
  UserLearningData,
  UserMistake,
  VocabItem,
  VocabReviewRating,
  WeeklyReport,
  XPTransaction,
} from '../types/media';

interface XpRewardNotice {
  id: string;
  xpAmount: number;
  labelAr: string;
  labelEn: string;
  achievements: UserAchievement[];
}

interface UserDataContextValue {
  data: UserLearningData;
  learnerProfile: LearnerProfileState | null;
  weeklyReport: WeeklyReport | null;
  availableWeeks: string[];
  profileLoading: boolean;
  latestXpNotice: XpRewardNotice | null;
  dismissXpNotice: () => void;
  /** server-side 7-day inactivity policy fired: streak + temporary rewards reset */
  streakResetNotice: boolean;
  dismissStreakResetNotice: () => void;
  learningEngineInput: LearningContentInput | null;
  openLearningEngine: (input: LearningContentInput) => void;
  closeLearningEngine: () => void;
  refreshLearnerProfile: (weekKey?: string) => Promise<void>;
  loadReportForWeek: (weekKey: string) => Promise<void>;
  restoreSyncCode: (syncCode: string) => Promise<void>;
  updateLearnerGoals: (patch: {
    dailyGoalMinutes?: number;
    weeklyGoalMinutes?: number;
    cefrLevel?: CEFRLevel;
  }) => Promise<void>;
  isFavorite: (kind: FavoriteToggleItem['kind'], id: string) => boolean;
  toggleFavorite: (payload: FavoriteToggleItem) => void;
  addVocab: (params: {
    word: string;
    translation: string;
    sentence: string;
    sourceTitle: string;
    sourceUrl?: string;
    note?: string;
    lemma?: string;
    partOfSpeech?: string;
    article?: string;
    plural?: string;
    wordCategory?: VocabItem['wordCategory'];
    cefrLevel?: CEFRLevel;
    phonetic?: string;
    sentenceTranslationAr?: string;
    verbForms?: VocabItem['verbForms'];
    adjectiveForms?: VocabItem['adjectiveForms'];
    collections?: string[];
  }) => void;
  addRichVocabItems: (
    items: Array<Partial<VocabItem> & { word: string }>
  ) => Promise<{ addedCount: number; mergedCount: number }>;
  reviewVocabWord: (vocabId: string, rating: VocabReviewRating) => Promise<void>;
  updateVocabCollections: (vocabId: string, collections: string[], note?: string) => Promise<void>;
  /** Phase 2 — full entry edit from the Smart Dictionary workspace. */
  editVocabEntry: (
    vocabId: string,
    patch: Partial<Pick<VocabItem, 'word' | 'translation' | 'translationEn' | 'article' | 'plural' | 'sentence' | 'note' | 'phonetic' | 'wordCategory' | 'cefrLevel' | 'partOfSpeech' | 'lemma'>>
  ) => Promise<void>;
  /** Phase 2 — preserve a mined context sentence on an existing entry. */
  addVocabContextSentence: (
    vocabId: string,
    params: { text: string; translationAr?: string; sourceTitle?: string; sourceUrl?: string }
  ) => Promise<void>;
  updateVocabNote: (id: string, note: string) => void;
  removeVocab: (id: string) => void;
  logLearningActivity: (payload: {
    type: LearningActivityType;
    durationSeconds?: number;
    scorePct?: number;
    cefrLevel?: CEFRLevel;
    skill?: 'reading' | 'listening' | 'vocabulary' | 'grammar' | 'writing';
    sourceId?: string;
    sourceTitle?: string;
    articleCompleted?: boolean;
  }) => Promise<void>;
  completeDailyVocabChallenge: (savedWordsCount: number, quizPassed: boolean) => Promise<void>;
  completeCefrCurriculumItem: (payload: {
    kind: 'lesson' | 'unit';
    targetId: string;
    scorePct: number;
    cefrLevel: CEFRLevel;
    mistakes?: Array<Omit<UserMistake, 'id' | 'count' | 'lastSeenAt'>>;
  }) => Promise<{ passed: boolean }>;
  submitPlacementTest: (
    answers: Array<{ questionId: string; selectedIndex: number }>
  ) => Promise<{ level: CEFRLevel; scorePct: number; correctCount: number; totalCount: number }>;
  completeLearningEngineCourseClient: (payload: {
    lessonId: string;
    sourceTitle: string;
    cefrLevel?: CEFRLevel;
    quizScorePct: number;
    mistakes?: Array<Omit<UserMistake, 'id' | 'count' | 'lastSeenAt'>>;
  }) => Promise<void>;
  recordMistakes: (mistakes: Array<Omit<UserMistake, 'id' | 'count' | 'lastSeenAt'>>) => Promise<void>;
  recordHistory: (item: Omit<HistoryItem, 'id' | 'timestamp'>) => void;
  recordRecentStation: (station: RadioStation) => void;
  savePodcastPosition: (episodeId: string, seconds: number) => void;
  addExposureSeconds: (seconds: number) => void;
  toggleSourceEnabled: (sourceId: string) => void;
  addCustomSource: (params: {
    name: string;
    rssUrl: string;
    websiteUrl: string;
    category: NewsCategory;
  }) => void;
  removeCustomSource: (id: string) => void;
  exportBackup: () => string;
  importBackup: (jsonStr: string) => void;
  resetAllData: () => void;
}

const UserDataContext = createContext<UserDataContextValue | null>(null);

export const UserDataProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [data, setData] = useState<UserLearningData>(() => loadUserDataSync());
  const [learnerProfile, setLearnerProfile] = useState<LearnerProfileState | null>(null);
  const [weeklyReport, setWeeklyReport] = useState<WeeklyReport | null>(null);
  const [availableWeeks, setAvailableWeeks] = useState<string[]>([]);
  const [profileLoading, setProfileLoading] = useState<boolean>(true);
  const [latestXpNotice, setLatestXpNotice] = useState<XpRewardNotice | null>(null);
  const [streakResetNotice, setStreakResetNotice] = useState<boolean>(false);
  const [learningEngineInput, setLearningEngineInput] = useState<LearningContentInput | null>(null);
  const migratedInitialRef = useRef(false);
  const noticeTimerRef = useRef<number | null>(null);

  const dismissXpNotice = useCallback(() => {
    setLatestXpNotice(null);
    if (noticeTimerRef.current) {
      window.clearTimeout(noticeTimerRef.current);
      noticeTimerRef.current = null;
    }
  }, []);

  const dismissStreakResetNotice = useCallback(() => {
    setStreakResetNotice(false);
  }, []);

  const announceXpAndBadges = useCallback(
    (xpAwarded?: XPTransaction[], unlockedAchievements?: UserAchievement[]) => {
      const totalAdded = (xpAwarded || []).reduce((acc, tx) => acc + tx.amount, 0);
      const badges = unlockedAchievements || [];
      if (totalAdded <= 0 && badges.length === 0) return;
      const firstTx = xpAwarded?.[0];
      setLatestXpNotice({
        id: `notice_${Date.now()}`,
        xpAmount: totalAdded,
        labelAr: firstTx?.labelAr || badges[0]?.titleAr || 'نشاط تعلّم مكتمل',
        labelEn: firstTx?.labelEn || badges[0]?.titleEn || 'Learning progress saved',
        achievements: badges,
      });
      if (noticeTimerRef.current) window.clearTimeout(noticeTimerRef.current);
      noticeTimerRef.current = window.setTimeout(() => {
        setLatestXpNotice(null);
      }, 4500);
    },
    []
  );

  const applyServerPayload = useCallback(
    (res: ProfilePayloadResponse) => {
      setLearnerProfile(res.profile);
      setWeeklyReport(res.weeklyReport);
      setAvailableWeeks(res.availableWeeks || []);
      // Mirror backend smart vocabulary back to local UserLearningData so flashcards & legacy views stay synced
      setData((prev) => {
        const next: UserLearningData = {
          ...prev,
          vocabulary: res.profile.vocabulary,
        };
        persistUserData(next);
        return next;
      });
      announceXpAndBadges(res.xpAwarded, res.unlockedAchievements);
    },
    [announceXpAndBadges]
  );

  const refreshLearnerProfile = useCallback(async (weekKey?: string) => {
    setProfileLoading(true);
    try {
      const res = await fetchLearnerProfile(weekKey);
      setLearnerProfile(res.profile);
      setWeeklyReport(res.weeklyReport);
      setAvailableWeeks(res.availableWeeks || []);
      // Sync local saved words to server once on initial boot if server bank has fewer items
      if (!migratedInitialRef.current) {
        migratedInitialRef.current = true;
        const localSnap = loadUserDataSync();
        if (localSnap.vocabulary.length > 0) {
          const serverWords = new Set(res.profile.vocabulary.map((v) => v.word.trim().toLowerCase()));
          const missing = localSnap.vocabulary.filter((v) => !serverWords.has(v.word.trim().toLowerCase()));
          if (missing.length > 0) {
            const synced = await upsertLearnerVocabulary(missing);
            setLearnerProfile(synced.profile);
            setWeeklyReport(synced.weeklyReport);
            setAvailableWeeks(synced.availableWeeks || []);
          } else if (res.profile.vocabulary.length > localSnap.vocabulary.length) {
            setData((prev) => {
              const next = { ...prev, vocabulary: res.profile.vocabulary };
              persistUserData(next);
              return next;
            });
          }
        } else if (res.profile.vocabulary.length > 0) {
          setData((prev) => {
            const next = { ...prev, vocabulary: res.profile.vocabulary };
            persistUserData(next);
            return next;
          });
        }
      }
    } catch {
      // Offline mode continues cleanly with local IndexedDB/localStorage data
    } finally {
      setProfileLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadUserDataFromIDB().then((idbData) => {
      if (idbData) {
        setData(idbData);
      }
      void refreshLearnerProfile();
    });
  }, [refreshLearnerProfile]);

  // ---------------------------------------------------------------------------
  // Canonical account sync (persistent database) — the server record is the
  // source of truth; browser storage is the cache/offline support (Brief §8).
  // Pull once per session after sign-in, then push a debounced snapshot on
  // every meaningful change. All failures stay silent: offline use works.
  // ---------------------------------------------------------------------------
  const auth = useAuth();
  const sessionUserId = auth.session?.userId;
  const onboardingDone = auth.session?.profileComplete !== false;
  const suppressPushUntilRef = useRef<number>(0);
  const lastPushedRef = useRef<string>('');
  const seenEventIdsRef = useRef<Set<string>>(new Set());

  const flattenFavorites = useCallback((snap: UserLearningData) => {
    const out: Array<{ id: string; type: string; title?: string; payload?: Record<string, unknown> }> = [];
    const bundle = snap.favorites as unknown as Record<string, Array<Record<string, unknown>>>;
    for (const [kind, items] of Object.entries(bundle || {})) {
      for (const item of items || []) {
        const raw = item as Record<string, unknown>;
        const id =
          (raw.id as string) ||
          (raw.stationuuid as string) ||
          (raw.videoId as string) ||
          (raw.channelId as string) ||
          (raw.showId as string) ||
          (raw.episodeId as string) ||
          (raw.imdbId as string) ||
          (raw.rssUrl as string) ||
          '';
        if (!id) continue;
        const title =
          (raw.title as string) ||
          (raw.name as string) ||
          (raw.stationname as string) ||
          (raw.channelTitle as string) ||
          (raw.podcastName as string) ||
          undefined;
        out.push({ id, type: kind, title, payload: raw });
      }
    }
    return out;
  }, []);

  const pullFromAccount = useCallback(async () => {
    try {
      const res = await fetchCanonicalLearningState();
      if (res.streakReset) setStreakResetNotice(true);
      if (res.state) {
        suppressPushUntilRef.current = Date.now() + 2500;
        // Remember which events the server already holds (so the next push
        // reports only genuinely new qualifying activity)
        seenEventIdsRef.current = new Set((res.state.activityEvents || []).map((e) => e.id));
        setLearnerProfile(res.state);
      }
      if (res.appData && typeof res.appData === 'object') {
        const a = res.appData as Partial<UserLearningData>;
        setData((prev) => {
          const historyById = new Map<string, HistoryItem>();
          for (const h of prev.history || []) historyById.set(h.id, h);
          for (const h of (a.history || []) as HistoryItem[]) {
            if (!historyById.has(h.id)) historyById.set(h.id, h);
          }
          // Favorites restore (owner requirement): the account's saved
          // library is merged back so a NEW DEVICE gets the exact same
          // favorites (radio/articles/videos/podcasts/…) after sign-in.
          const favoritesBundle = { ...prev.favorites } as unknown as Record<string, Array<Record<string, unknown>>>;
          for (const fav of res.favorites || []) {
            if (!fav?.id || !fav.type) continue;
            const list = Array.isArray(favoritesBundle[fav.type]) ? favoritesBundle[fav.type] : [];
            const payload = (fav.payload || {}) as Record<string, unknown>;
            if (!list.some((x) => (x.id as string) === fav.id)) {
              list.unshift(Object.keys(payload).length > 0 ? payload : ({ id: fav.id, title: fav.title || '' } as Record<string, unknown>));
              favoritesBundle[fav.type] = list;
            }
          }
          const merged: UserLearningData = {
            ...prev,
            favorites: favoritesBundle as unknown as UserLearningData['favorites'],
            exposureMinutes: Math.max(prev.exposureMinutes || 0, Number(a.exposureMinutes) || 0),
            podcastPositions: { ...prev.podcastPositions, ...(a.podcastPositions || {}) },
            recentStations: Array.from(
              new Map([...(prev.recentStations || []), ...((a.recentStations || []) as RadioStation[])].map((s) => [s.id, s])).values()
            ),
            disabledSourceIds: Array.from(new Set([...(prev.disabledSourceIds || []), ...(a.disabledSourceIds || [])])),
            customSources: Array.from(
              new Map([...(prev.customSources || []), ...((a.customSources || []) as CustomRSSSource[])].map((s) => [s.id, s])).values()
            ),
            history: Array.from(historyById.values())
              .sort((x, y) => y.timestamp.localeCompare(x.timestamp))
              .slice(0, 200),
          };
          persistUserData(merged);
          return merged;
        });
      }
    } catch {
      // Offline or DB disabled — local data keeps working
    }
  }, []);

  useEffect(() => {
    if (!sessionUserId || !onboardingDone) return;
    void pullFromAccount();
  }, [sessionUserId, onboardingDone, pullFromAccount]);

  const pushToAccount = useCallback(async () => {
    if (!sessionUserId || !onboardingDone) return;
    const profile = learnerProfile;
    if (!profile) return;
    const fingerprint = JSON.stringify({
      u: profile.updatedAt,
      v: profile.vocabulary?.length || 0,
      f: (profile.activityEvents?.length || 0),
      d: data.podcastPositions,
      h: data.history?.length || 0,
    });
    if (fingerprint === lastPushedRef.current) return;
    lastPushedRef.current = fingerprint;
    try {
      const newEvents = (profile.activityEvents || []).filter((e) => e.id && !seenEventIdsRef.current.has(e.id));
      for (const e of newEvents) seenEventIdsRef.current.add(e.id);
      const minutes = Math.round(newEvents.reduce((sum, e) => sum + (e.durationSeconds || 0), 0) / 60);
      const res = await syncLearningData({
        state: profile,
        qualifyingActivity: newEvents.length > 0 ? { minutes } : undefined,
        extras: {
          deviceProfileId: getOrCreateLearnerProfileId(),
          favorites: flattenFavorites(data),
          appData: {
            history: (data.history || []).slice(-200),
            podcastPositions: data.podcastPositions,
            recentStations: data.recentStations,
            customSources: data.customSources,
            disabledSourceIds: data.disabledSourceIds,
            exposureMinutes: data.exposureMinutes,
          },
        },
      });
      suppressPushUntilRef.current = Date.now() + 2500;
      if (res.streakReset) setStreakResetNotice(true);
      if (res.state) setLearnerProfile(res.state);
    } catch {
      // Server unreachable — the local snapshot remains and retries on next change
    }
  }, [sessionUserId, onboardingDone, learnerProfile, data, flattenFavorites]);

  useEffect(() => {
    if (!sessionUserId || !onboardingDone) return;
    if (Date.now() < suppressPushUntilRef.current) return;
    const timer = setTimeout(() => void pushToAccount(), 4000);
    return () => clearTimeout(timer);
  }, [sessionUserId, onboardingDone, data, learnerProfile, pushToAccount]);

  // FINAL flush (owner requirement): the debounced push above can still be
  // pending when the user logs out, closes the tab or the app reloads. A
  // forced flush (fingerprint reset) runs at those exact moments so the
  // very last actions always reach the account — and the logout flow calls
  // the same flusher BEFORE the token is discarded (syncFlush.ts).
  const flushPendingSync = useCallback(async () => {
    if (!sessionUserId || !onboardingDone) return;
    lastPushedRef.current = '';
    suppressPushUntilRef.current = 0;
    await pushToAccount();
  }, [sessionUserId, onboardingDone, pushToAccount]);

  useEffect(() => {
    registerSyncFlusher(sessionUserId && onboardingDone ? flushPendingSync : null);
    return () => registerSyncFlusher(null);
  }, [sessionUserId, onboardingDone, flushPendingSync]);

  useEffect(() => {
    if (!sessionUserId || !onboardingDone) return;
    const flush = () => {
      void flushPendingSync().catch(() => undefined);
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flush();
    };
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [sessionUserId, onboardingDone, flushPendingSync]);

  const loadReportForWeek = useCallback(async (weekKey: string) => {
    const res = await fetchWeeklyReport(weekKey);
    setWeeklyReport(res.report);
    setAvailableWeeks(res.availableWeeks || []);
  }, []);

  const restoreSyncCode = useCallback(
    async (syncCode: string) => {
      const res = await restoreProfileBySyncCode(syncCode);
      applyServerPayload(res);
    },
    [applyServerPayload]
  );

  const updateLearnerGoals = useCallback(
    async (patch: { dailyGoalMinutes?: number; weeklyGoalMinutes?: number; cefrLevel?: CEFRLevel }) => {
      const res = await updateLearnerProfilePreferences(patch);
      applyServerPayload(res);
    },
    [applyServerPayload]
  );

  const updateAndPersist = useCallback((updater: (prev: UserLearningData) => UserLearningData) => {
    setData((prev) => {
      const next = updater(prev);
      persistUserData(next);
      return next;
    });
  }, []);

  const isFavorite = useCallback(
    (kind: FavoriteToggleItem['kind'], id: string) => {
      const arr = data.favorites[kind] as Array<{ id: string }>;
      return arr.some((x) => x.id === id);
    },
    [data.favorites]
  );

  const toggleFavorite = useCallback(
    (payload: FavoriteToggleItem) => {
      updateAndPersist((prev) => {
        const currentList = prev.favorites[payload.kind] as Array<{ id: string }>;
        const exists = currentList.some((x) => x.id === payload.item.id);
        const nextList = exists
          ? currentList.filter((x) => x.id !== payload.item.id)
          : [payload.item, ...currentList];
        return {
          ...prev,
          favorites: {
            ...prev.favorites,
            [payload.kind]: nextList,
          },
        };
      });
    },
    [updateAndPersist]
  );

  const addVocab = useCallback(
    (params: {
      word: string;
      translation: string;
      sentence: string;
      sourceTitle: string;
      sourceUrl?: string;
      note?: string;
      lemma?: string;
      partOfSpeech?: string;
      article?: string;
      plural?: string;
      wordCategory?: VocabItem['wordCategory'];
      cefrLevel?: CEFRLevel;
      phonetic?: string;
      sentenceTranslationAr?: string;
      verbForms?: VocabItem['verbForms'];
      adjectiveForms?: VocabItem['adjectiveForms'];
      collections?: string[];
    }) => {
      const entry: VocabItem = {
        ...createVocabEntry(params),
        wordCategory: params.wordCategory,
        cefrLevel: params.cefrLevel,
        phonetic: params.phonetic,
        sentenceTranslationAr: params.sentenceTranslationAr,
        verbForms: params.verbForms,
        adjectiveForms: params.adjectiveForms,
        collections: params.collections,
      };
      const normWord = entry.word.trim().toLowerCase();
      const normSent = entry.sentence.trim().toLowerCase();
      const normLemma = (entry.lemma || '').trim().toLowerCase();
      updateAndPersist((prev) => {
        // Phase 2 §6.6 — one entry per word: reuse the existing record when
        // the same word (or same lemma + category) is encountered again, keep
        // the new contextual sentence and preserve previous contexts.
        const existingIdx = prev.vocabulary.findIndex((v) => {
          const w = v.word.trim().toLowerCase();
          if (w === normWord) return true;
          const lm = (v.lemma || '').trim().toLowerCase();
          if (normLemma && lm && lm === normLemma && (v.wordCategory || 'other') === (entry.wordCategory || 'other')) return true;
          return false;
        });
        if (existingIdx >= 0) {
          const updated = [...prev.vocabulary];
          const prevItem = updated[existingIdx];
          // Preserve the original sentence when the entry already has one;
          // append the new context into contextSentences (deduped).
          const contexts = [...(prevItem.contextSentences || [])];
          const pushContext = (text: string, translationAr?: string, sourceTitle?: string, sourceUrl?: string) => {
            const norm = text.trim().toLowerCase();
            if (!text.trim()) return;
            if (contexts.some((c) => c.text.trim().toLowerCase() === norm)) return;
            if (prevItem.sentence.trim().toLowerCase() === norm) return;
            contexts.push({
              id: `ctx_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
              text: text.trim(),
              translationAr: translationAr || undefined,
              sourceTitle: sourceTitle || undefined,
              sourceUrl: sourceUrl || undefined,
              addedAt: new Date().toISOString(),
            });
          };
          // A differing new sentence is preserved as an additional context
          // (an empty primary slot is filled by the sentence assignment below).
          if (prevItem.sentence.trim() && normSent !== prevItem.sentence.trim().toLowerCase()) {
            pushContext(entry.sentence, entry.sentenceTranslationAr, entry.sourceTitle, entry.sourceUrl);
          }
          const sources = [...(prevItem.sources || [])];
          if (entry.sourceTitle && !sources.some((x) => x.title === entry.sourceTitle)) {
            sources.push({ title: entry.sourceTitle, url: entry.sourceUrl, type: entry.wordCategory, addedAt: new Date().toISOString() });
          }
          updated[existingIdx] = {
            ...prevItem,
            translation: prevItem.translation && prevItem.translation !== '—' ? prevItem.translation : entry.translation,
            sentence: prevItem.sentence.trim() ? prevItem.sentence : entry.sentence,
            sentenceTranslationAr: prevItem.sentenceTranslationAr || entry.sentenceTranslationAr,
            contextSentences: contexts.slice(-12),
            sources: sources.slice(-8),
            note: entry.note || prevItem.note,
            lemma: entry.lemma || prevItem.lemma,
            partOfSpeech: entry.partOfSpeech || prevItem.partOfSpeech,
            article: entry.article || prevItem.article,
            plural: entry.plural || prevItem.plural,
            wordCategory: entry.wordCategory || prevItem.wordCategory,
            cefrLevel: entry.cefrLevel || prevItem.cefrLevel,
            phonetic: entry.phonetic || prevItem.phonetic,
            verbForms: prevItem.verbForms || entry.verbForms,
            adjectiveForms: prevItem.adjectiveForms || entry.adjectiveForms,
            collections: Array.from(new Set([...(prevItem.collections || []), ...(entry.collections || [])])),
            updatedAt: new Date().toISOString(),
          };
          return { ...prev, vocabulary: updated };
        }
        return {
          ...prev,
          vocabulary: [entry, ...prev.vocabulary],
        };
      });

      void upsertLearnerVocabulary([entry])
        .then((res) => applyServerPayload(res))
        .catch(() => {
          // Offline local entry preserved
        });
    },
    [updateAndPersist, applyServerPayload]
  );

  const addRichVocabItems = useCallback(
    async (items: Array<Partial<VocabItem> & { word: string }>) => {
      if (!items.length) return { addedCount: 0, mergedCount: 0 };
      try {
        const res = await upsertLearnerVocabulary(items);
        applyServerPayload(res);
        return { addedCount: res.addedCount, mergedCount: res.mergedCount };
      } catch {
        for (const it of items) {
          addVocab({
            word: it.word,
            translation: it.translation || '—',
            sentence: it.sentence || '',
            sourceTitle: it.sourceTitle || 'DeutschFlow',
            sourceUrl: it.sourceUrl,
            note: it.note,
            lemma: it.lemma,
            partOfSpeech: it.partOfSpeech,
            article: it.article,
            plural: it.plural,
            wordCategory: it.wordCategory,
            cefrLevel: it.cefrLevel,
            phonetic: it.phonetic,
            sentenceTranslationAr: it.sentenceTranslationAr,
            verbForms: it.verbForms,
            adjectiveForms: it.adjectiveForms,
            collections: it.collections,
          });
        }
        return { addedCount: items.length, mergedCount: 0 };
      }
    },
    [addVocab, applyServerPayload]
  );

  const reviewVocabWord = useCallback(
    async (vocabId: string, rating: VocabReviewRating) => {
      const res = await submitVocabSM2Review(vocabId, rating);
      applyServerPayload(res);
    },
    [applyServerPayload]
  );

  const updateVocabCollections = useCallback(
    async (vocabId: string, collections: string[], note?: string) => {
      const res = await updateLearnerProfilePreferences({
        vocabCollectionUpdate: { vocabId, collections, note },
      });
      applyServerPayload(res);
    },
    [applyServerPayload]
  );

  const editVocabEntry = useCallback(
    async (
      vocabId: string,
      patch: Partial<Pick<VocabItem, 'word' | 'translation' | 'translationEn' | 'article' | 'plural' | 'sentence' | 'note' | 'phonetic' | 'wordCategory' | 'cefrLevel' | 'partOfSpeech' | 'lemma'>>
    ) => {
      updateAndPersist((prev) => ({
        ...prev,
        vocabulary: prev.vocabulary.map((v) =>
          v.id === vocabId
            ? {
                ...v,
                ...patch,
                updatedAt: new Date().toISOString(),
              }
            : v
        ),
      }));
      const res = await updateLearnerProfilePreferences({ vocabEdit: { vocabId, patch } });
      applyServerPayload(res);
    },
    [updateAndPersist, applyServerPayload]
  );

  const addVocabContextSentence = useCallback(
    async (vocabId: string, params: { text: string; translationAr?: string; sourceTitle?: string; sourceUrl?: string }) => {
      if (!params.text.trim()) return;
      // Optimistic local append (server is authoritative; applyServerPayload
      // mirrors the merged result back).
      updateAndPersist((prev) => ({
        ...prev,
        vocabulary: prev.vocabulary.map((v) => {
          if (v.id !== vocabId) return v;
          const norm = params.text.trim().toLowerCase();
          const contexts = v.contextSentences || [];
          if (contexts.some((c) => c.text.trim().toLowerCase() === norm) || v.sentence.trim().toLowerCase() === norm) return v;
          return {
            ...v,
            contextSentences: [
              ...contexts,
              {
                id: `ctx_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
                text: params.text.trim(),
                translationAr: params.translationAr?.trim() || undefined,
                sourceTitle: params.sourceTitle?.trim() || undefined,
                sourceUrl: params.sourceUrl?.trim() || undefined,
                addedAt: new Date().toISOString(),
              },
            ].slice(-12),
            updatedAt: new Date().toISOString(),
          };
        }),
      }));
      try {
        const res = await updateLearnerProfilePreferences({ vocabEdit: { vocabId, addContextSentence: params } });
        applyServerPayload(res);
      } catch {
        // offline — the optimistic local copy survives until the next sync
      }
    },
    [updateAndPersist, applyServerPayload]
  );

  const updateVocabNote = useCallback(
    (id: string, note: string) => {
      updateAndPersist((prev) => ({
        ...prev,
        vocabulary: prev.vocabulary.map((v) => (v.id === id ? { ...v, note } : v)),
      }));
      const target = data.vocabulary.find((v) => v.id === id);
      void updateLearnerProfilePreferences({
        vocabCollectionUpdate: { vocabId: id, collections: target?.collections || [], note },
      })
        .then((res) => applyServerPayload(res))
        .catch(() => {});
    },
    [updateAndPersist, data.vocabulary, applyServerPayload]
  );

  const removeVocab = useCallback(
    (id: string) => {
      updateAndPersist((prev) => ({
        ...prev,
        vocabulary: prev.vocabulary.filter((v) => v.id !== id),
      }));
      void updateLearnerProfilePreferences({ deleteVocabId: id })
        .then((res) => applyServerPayload(res))
        .catch(() => {});
    },
    [updateAndPersist, applyServerPayload]
  );

  const logLearningActivity = useCallback(
    async (payload: {
      type: LearningActivityType;
      durationSeconds?: number;
      scorePct?: number;
      cefrLevel?: CEFRLevel;
      skill?: 'reading' | 'listening' | 'vocabulary' | 'grammar' | 'writing';
      sourceId?: string;
      sourceTitle?: string;
      articleCompleted?: boolean;
    }) => {
      try {
        const res = await postLearnerActivity(payload);
        applyServerPayload(res);
      } catch {
        // Ignore offline activity failure
      }
    },
    [applyServerPayload]
  );

  const completeDailyVocabChallenge = useCallback(
    async (savedWordsCount: number, quizPassed: boolean) => {
      const res = await postDailyVocabMissionComplete({ savedWordsCount, quizPassed });
      applyServerPayload(res);
    },
    [applyServerPayload]
  );

  const completeCefrCurriculumItem = useCallback(
    async (payload: {
      kind: 'lesson' | 'unit';
      targetId: string;
      scorePct: number;
      cefrLevel: CEFRLevel;
      mistakes?: Array<Omit<UserMistake, 'id' | 'count' | 'lastSeenAt'>>;
    }) => {
      const res = await completeCefrTarget(payload);
      applyServerPayload(res);
      return { passed: res.passed };
    },
    [applyServerPayload]
  );

  const submitPlacementTest = useCallback(
    async (answers: Array<{ questionId: string; selectedIndex: number }>) => {
      const res = await submitCefrPlacement(answers);
      applyServerPayload(res);
      return res.result;
    },
    [applyServerPayload]
  );

  const completeLearningEngineCourseClient = useCallback(
    async (payload: {
      lessonId: string;
      sourceTitle: string;
      cefrLevel?: CEFRLevel;
      quizScorePct: number;
      mistakes?: Array<Omit<UserMistake, 'id' | 'count' | 'lastSeenAt'>>;
    }) => {
      const res = await completeLearningEngineLesson(payload);
      applyServerPayload(res);
    },
    [applyServerPayload]
  );

  const recordMistakes = useCallback(
    async (mistakes: Array<Omit<UserMistake, 'id' | 'count' | 'lastSeenAt'>>) => {
      if (!mistakes.length) return;
      try {
        const res = await postLearningMistakes(mistakes);
        applyServerPayload(res);
      } catch {
        // Ignore offline
      }
    },
    [applyServerPayload]
  );

  const recordHistory = useCallback(
    (item: Omit<HistoryItem, 'id' | 'timestamp'>) => {
      const entry = createHistoryEntry(item);
      updateAndPersist((prev) => ({
        ...prev,
        history: [entry, ...prev.history.filter((h) => h.title !== item.title)].slice(0, 80),
      }));
    },
    [updateAndPersist]
  );

  const recordRecentStation = useCallback(
    (station: RadioStation) => {
      updateAndPersist((prev) => ({
        ...prev,
        recentStations: [station, ...prev.recentStations.filter((s) => s.id !== station.id)].slice(0, 12),
      }));
    },
    [updateAndPersist]
  );

  const savePodcastPosition = useCallback(
    (episodeId: string, seconds: number) => {
      updateAndPersist((prev) => ({
        ...prev,
        podcastPositions: {
          ...prev.podcastPositions,
          [episodeId]: Math.floor(seconds),
        },
      }));
    },
    [updateAndPersist]
  );

  const addExposureSeconds = useCallback(
    (seconds: number) => {
      const mins = seconds / 60;
      if (mins <= 0) return;
      updateAndPersist((prev) => ({
        ...prev,
        exposureMinutes: Math.round((prev.exposureMinutes + mins) * 10) / 10,
      }));
    },
    [updateAndPersist]
  );

  const toggleSourceEnabled = useCallback(
    (sourceId: string) => {
      updateAndPersist((prev) => {
        const disabled = prev.disabledSourceIds.includes(sourceId);
        return {
          ...prev,
          disabledSourceIds: disabled
            ? prev.disabledSourceIds.filter((id) => id !== sourceId)
            : [...prev.disabledSourceIds, sourceId],
        };
      });
    },
    [updateAndPersist]
  );

  const addCustomSource = useCallback(
    (params: { name: string; rssUrl: string; websiteUrl: string; category: NewsCategory }) => {
      const src: CustomRSSSource = createCustomRssSource({ ...params, enabled: true });
      updateAndPersist((prev) => ({
        ...prev,
        customSources: [src, ...prev.customSources],
      }));
    },
    [updateAndPersist]
  );

  const removeCustomSource = useCallback(
    (id: string) => {
      updateAndPersist((prev) => ({
        ...prev,
        customSources: prev.customSources.filter((s) => s.id !== id),
      }));
    },
    [updateAndPersist]
  );

  const exportBackup = useCallback(() => exportUserDataJson(data), [data]);

  const importBackup = useCallback(
    (jsonStr: string) => {
      const parsed = parseImportedUserData(jsonStr);
      updateAndPersist(() => parsed);
      if (parsed.vocabulary.length > 0) {
        void upsertLearnerVocabulary(parsed.vocabulary)
          .then((res) => applyServerPayload(res))
          .catch(() => {});
      }
    },
    [updateAndPersist, applyServerPayload]
  );

  const resetAllData = useCallback(() => {
    updateAndPersist(() => structuredClone(DEFAULT_USER_DATA));
  }, [updateAndPersist]);

  const openLearningEngine = useCallback((input: LearningContentInput) => {
    setLearningEngineInput(input);
  }, []);

  const closeLearningEngine = useCallback(() => {
    setLearningEngineInput(null);
  }, []);

  return (
    <UserDataContext.Provider
      value={{
        data,
        learnerProfile,
        weeklyReport,
        availableWeeks,
        profileLoading,
        latestXpNotice,
        dismissXpNotice,
        streakResetNotice,
        dismissStreakResetNotice,
        learningEngineInput,
        openLearningEngine,
        closeLearningEngine,
        refreshLearnerProfile,
        loadReportForWeek,
        restoreSyncCode,
        updateLearnerGoals,
        isFavorite,
        toggleFavorite,
        addVocab,
        addRichVocabItems,
        reviewVocabWord,
        updateVocabCollections,
        editVocabEntry,
        addVocabContextSentence,
        updateVocabNote,
        removeVocab,
        logLearningActivity,
        completeDailyVocabChallenge,
        completeCefrCurriculumItem,
        submitPlacementTest,
        completeLearningEngineCourseClient,
        recordMistakes,
        recordHistory,
        recordRecentStation,
        savePodcastPosition,
        addExposureSeconds,
        toggleSourceEnabled,
        addCustomSource,
        removeCustomSource,
        exportBackup,
        importBackup,
        resetAllData,
      }}
    >
      {children}
    </UserDataContext.Provider>
  );
};

export function useUserData(): UserDataContextValue {
  const ctx = useContext(UserDataContext);
  if (!ctx) throw new Error('useUserData must be used inside UserDataProvider');
  return ctx;
}
