import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertCircle,
  BookOpen,
  CheckCircle2,
  Headphones,
  Link2,
  Loader2,
  Play,
  RefreshCw,
  Sparkles,
  Volume2,
} from 'lucide-react';
import {
  fetchLearningEngineProviders,
  fetchNewsFeed,
  fetchPodcasts,
  fetchYouTubeVideos,
  resolveClassroomMediaUrlClient,
} from '../../services/api';
import type {
  AIProviderSnapshot,
  CEFRLevel,
  NewsArticle,
  PodcastShowWithEpisodes,
  ResolvedMediaClassroomTarget,
  UILanguage,
  YouTubeVideo,
} from '../../types/media';
import { useUserData } from '../../context/UserDataContext';
import { useGlobalAudio } from '../players/GlobalAudioContext';
import { SectionShell } from './SectionShell';

interface LearningSectionProps {
  lang: UILanguage;
  onBack: () => void;
  onOpenArticle: (article: NewsArticle) => void;
  onSelectVideo: (video: YouTubeVideo, related: YouTubeVideo[]) => void;
}

const CEFR_FILTERS: Array<{ id: 'all' | CEFRLevel; label: string }> = [
  { id: 'all', label: 'كل المستويات التعليمية' },
  { id: 'A1', label: 'A1 مبتدئ' },
  { id: 'A2', label: 'A2 أساسي' },
  { id: 'B1', label: 'B1 متوسط' },
  { id: 'B2', label: 'B2 فوق المتوسط' },
  { id: 'C1', label: 'C1 متقدم' },
  { id: 'C2', label: 'C2 إتقان' },
];

function resolvedKindLabelAr(kind: ResolvedMediaClassroomTarget['resolvedKind']): string {
  switch (kind) {
    case 'youtube_video':
      return 'فيديو YouTube';
    case 'podcast_audio':
      return 'ملف بودكاست صوتي';
    case 'podcast_rss':
      return 'خلاصة بودكاست RSS';
    default:
      return 'مقال ألماني';
  }
}

export const LearningSection: React.FC<LearningSectionProps> = ({
  lang,
  onBack,
  onOpenArticle,
  onSelectVideo,
}) => {
  const { playPodcastEpisode, playArticleAudio } = useGlobalAudio();
  const { openLearningEngine, learnerProfile } = useUserData();
  const [cefr, setCefr] = useState<'all' | CEFRLevel>('all');
  const [simplifiedNews, setSimplifiedNews] = useState<NewsArticle[]>([]);
  const [learningPodcasts, setLearningPodcasts] = useState<PodcastShowWithEpisodes[]>([]);
  const [learningVideos, setLearningVideos] = useState<YouTubeVideo[]>([]);
  const [loading, setLoading] = useState(true);

  // Smart Media Classroom URL Launcher + Provider Readiness State
  const [classroomUrl, setClassroomUrl] = useState('');
  const [resolvingUrl, setResolvingUrl] = useState(false);
  const [resolveError, setResolveError] = useState('');
  const [resolvedTarget, setResolvedTarget] = useState<ResolvedMediaClassroomTarget | null>(null);
  const [providers, setProviders] = useState<AIProviderSnapshot[]>([]);
  const [probingProviders, setProbingProviders] = useState(false);

  const loadAll = async (force = false) => {
    setLoading(true);
    try {
      const [newsRes, podRes, ytRes] = await Promise.all([
        fetchNewsFeed({ category: 'simplified', force }),
        fetchPodcasts({ category: 'learning', force }),
        fetchYouTubeVideos({ category: 'learning', force }),
      ]);
      setSimplifiedNews(newsRes.articles);
      setLearningPodcasts(podRes.shows);
      setLearningVideos(ytRes.videos);
    } finally {
      setLoading(false);
    }
  };

  const loadProviders = async (probe = false) => {
    if (probe) setProbingProviders(true);
    try {
      const list = await fetchLearningEngineProviders(probe);
      setProviders(list);
    } catch {
      // Non-blocking
    } finally {
      if (probe) setProbingProviders(false);
    }
  };

  useEffect(() => {
    void loadAll(false);
    void loadProviders(false);
  }, []);

  const handleResolveUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!classroomUrl.trim()) return;
    setResolvingUrl(true);
    setResolveError('');
    setResolvedTarget(null);
    try {
      const target = await resolveClassroomMediaUrlClient(classroomUrl);
      setResolvedTarget(target);
    } catch (err) {
      setResolveError(err instanceof Error ? err.message : 'تعذر تحليل الرابط حالياً.');
    } finally {
      setResolvingUrl(false);
    }
  };

  const filteredNews = useMemo(
    () => simplifiedNews.filter((a) => cefr === 'all' || a.cefrLevel === cefr),
    [cefr, simplifiedNews]
  );

  const filteredPodcasts = useMemo(
    () => learningPodcasts.filter((p) => cefr === 'all' || p.cefrLevel === cefr),
    [cefr, learningPodcasts]
  );

  const filteredVideos = useMemo(
    () => learningVideos.filter((v) => cefr === 'all' || v.cefrLevel === cefr),
    [cefr, learningVideos]
  );

  const configuredProviders = useMemo(() => providers.filter((p) => p.configured), [providers]);

  return (
    <SectionShell
      sectionId="learning"
      lang={lang}
      onBack={onBack}
      onRefresh={() => void loadAll(true)}
      refreshing={loading}
    >
      {/* Smart Media Classroom URL Launcher & Provider Readiness */}
      <div className="bg-white dark:bg-[#072B26] rounded-2xl border border-[#0E4B4B]/14 dark:border-[#3EF2DF]/28 p-4 sm:p-5 mb-5 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm sm:text-base font-bold text-[#0E4B4B] dark:text-[#E8C35A] flex items-center gap-2">
              <Sparkles className="w-4 h-4 shrink-0" />
              <span>غرفة الوسائط الذكية — حوّل أي رابط إلى درس ألماني تفاعلي</span>
            </h2>
            <p className="text-xs text-[#52615D] dark:text-[#9EC5BE] mt-0.5">
              الصق رابط فيديو YouTube أو حلقة بودكاست (MP3 / RSS) أو مقال ألماني لتحليله واستخراج مفرداته وقواعده واختباره.
            </p>
          </div>
          <button
            type="button"
            disabled={probingProviders}
            onClick={() => void loadProviders(true)}
            className="px-3 py-1.5 rounded-xl bg-[#F7F3EA] dark:bg-[#041B18] border border-[#0E4B4B]/15 dark:border-[#3EF2DF]/25 text-[11px] font-semibold text-[#0E4B4B] dark:text-[#7FF9EB] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
          >
            {probingProviders ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <RefreshCw className="w-3.5 h-3.5" />
            )}
            <span>فحص المزودين الآن</span>
          </button>
        </div>

        <form onSubmit={handleResolveUrl} className="flex flex-col sm:flex-row gap-2">
          <div className="relative flex-1 min-w-0">
            <Link2 className="w-4 h-4 text-[#52615D] dark:text-[#9EC5BE] absolute top-1/2 -translate-y-1/2 start-3 pointer-events-none" />
            <input
              type="url"
              value={classroomUrl}
              onChange={(e) => setClassroomUrl(e.target.value)}
              dir="ltr"
              placeholder="https://www.youtube.com/watch?v=... | https://.../podcast.mp3 | https://.../feed.xml | https://..."
              className="w-full ps-9 pe-3 py-2.5 rounded-xl bg-[#F7F3EA] dark:bg-[#041B18] border border-[#0E4B4B]/18 dark:border-[#3EF2DF]/25 text-xs sm:text-sm font-german"
            />
          </div>
          <button
            type="submit"
            disabled={resolvingUrl || !classroomUrl.trim()}
            className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-[#E8C35A] to-[#C8962E] text-[#041B18] text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0 disabled:opacity-50"
          >
            {resolvingUrl ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Sparkles className="w-4 h-4" />
            )}
            <span>{resolvingUrl ? 'جارٍ التحليل...' : 'تحليل وفتح الدرس'}</span>
          </button>
        </form>

        {resolveError && (
          <div className="rounded-xl bg-[#D85A40]/12 border border-[#D85A40]/30 px-3 py-2 text-xs text-[#D85A40] flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{resolveError}</span>
          </div>
        )}

        {resolvedTarget && (
          <div className="rounded-xl bg-[#FAF7F0] dark:bg-[#041B18] border border-[#0E4B4B]/15 dark:border-[#3EF2DF]/25 p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0 flex-1">
                {resolvedTarget.displayMeta.thumbnailUrl && (
                  <img
                    src={resolvedTarget.displayMeta.thumbnailUrl}
                    alt={resolvedTarget.displayMeta.title}
                    referrerPolicy="no-referrer"
                    className="w-20 h-12 rounded-lg object-cover shrink-0"
                  />
                )}
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    <span className="px-2 py-0.5 rounded-md bg-[#0E4B4B] text-white font-semibold">
                      {resolvedKindLabelAr(resolvedTarget.resolvedKind)}
                    </span>
                    <span className="text-[#52615D] dark:text-[#9EC5BE]">
                      {resolvedTarget.displayMeta.sourceName}
                      {resolvedTarget.displayMeta.durationHint
                        ? ` · ${resolvedTarget.displayMeta.durationHint}`
                        : ''}
                    </span>
                  </div>
                  <p className="text-sm font-bold font-german text-[#1A2421] dark:text-white truncate mt-1" dir="ltr">
                    {resolvedTarget.displayMeta.title}
                  </p>
                </div>
              </div>

              {resolvedTarget.resolvedKind !== 'podcast_rss' && (
                <button
                  type="button"
                  onClick={() =>
                    openLearningEngine({
                      ...resolvedTarget.contentInput,
                      targetCefr: learnerProfile?.cefrLevel || 'B1',
                    })
                  }
                  className="px-4 py-2 rounded-xl bg-[#0E4B4B] dark:bg-[#3EF2DF] text-white dark:text-[#041B18] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>بدء الدرس التفاعلي</span>
                </button>
              )}
            </div>

            {resolvedTarget.resolvedKind === 'podcast_rss' && resolvedTarget.episodesPreview && (
              <div className="space-y-1.5 pt-2 border-t border-[#0E4B4B]/10 dark:border-[#3EF2DF]/20">
                <p className="text-[11px] font-semibold text-[#52615D] dark:text-[#9EC5BE]">
                  اختر حلقة من الخلاصة ({resolvedTarget.episodesPreview.length}):
                </p>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                  {resolvedTarget.episodesPreview.slice(0, 6).map((ep) => (
                    <div
                      key={ep.id}
                      className="p-2.5 rounded-xl bg-white dark:bg-[#072B26] border border-[#0E4B4B]/10 dark:border-[#3EF2DF]/20 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-semibold font-german truncate" dir="ltr">
                          {ep.title}
                        </p>
                        {ep.duration && (
                          <span className="text-[10px] font-mono-num text-[#52615D] dark:text-[#9EC5BE]">
                            {ep.duration}
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          openLearningEngine({
                            sourceId: ep.id,
                            contentType: ep.audioUrl ? 'podcast' : 'article',
                            title: ep.title,
                            text: `${ep.title}. ${ep.description}`.trim(),
                            sourceName: resolvedTarget.displayMeta.title,
                            sourceUrl: ep.link,
                            audioUrl: ep.audioUrl,
                            difficulty: 'original',
                            targetCefr: learnerProfile?.cefrLevel || 'B1',
                          })
                        }
                        className="px-2.5 py-1.5 rounded-lg bg-[#E8C35A]/24 text-[#7A5710] dark:text-[#E8C35A] text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer shrink-0"
                      >
                        <Sparkles className="w-3 h-3" />
                        <span>بدء الدرس</span>
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Honest Multi-Provider AI Readiness Strip */}
        <div className="flex flex-wrap items-center gap-1.5 pt-1 text-[11px]">
          <span className="inline-flex items-center gap-1 text-[#52615D] dark:text-[#9EC5BE] font-semibold me-1">
            <Activity className="w-3.5 h-3.5" />
            <span>جاهزية المحرك:</span>
          </span>
          {configuredProviders.map((p) => {
            const cls =
              p.healthStatus === 'verified'
                ? 'bg-emerald-500/14 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                : p.healthStatus === 'quota_exceeded'
                ? 'bg-amber-500/14 text-amber-800 dark:text-amber-300 border-amber-500/30'
                : p.healthStatus === 'down'
                ? 'bg-[#D85A40]/14 text-[#D85A40] border-[#D85A40]/30'
                : 'bg-[#F7F3EA] dark:bg-[#041B18] text-[#52615D] dark:text-[#CFE5E0] border-[#0E4B4B]/12';
            const statusText =
              p.healthStatus === 'verified'
                ? 'مُختبَر ونشط'
                : p.healthStatus === 'quota_exceeded'
                ? 'حصة منتهية 429'
                : p.healthStatus === 'down'
                ? 'متوقف مؤقتاً'
                : 'مهيأ (اضغط فحص)';
            return (
              <span key={p.id} className={`px-2 py-0.5 rounded-lg border ${cls}`}>
                {p.name}: {statusText}
              </span>
            );
          })}
          <span className="px-2 py-0.5 rounded-lg border bg-[#0E4B4B]/10 dark:bg-[#3EF2DF]/12 text-[#0E4B4B] dark:text-[#7FF9EB] border-[#0E4B4B]/20 inline-flex items-center gap-1">
            <CheckCircle2 className="w-3 h-3" />
            <span>محلّل لغوي مدمج: جاهز دائماً</span>
          </span>
        </div>
      </div>

      {/* Level selector */}
      <div className="bg-white dark:bg-[#072B26] rounded-2xl border border-[#0E4B4B]/12 dark:border-[#3EF2DF]/24 p-4 sm:p-5 mb-6 space-y-3">
        <p className="text-xs text-[#52615D] dark:text-[#9EC5BE]">
          يعرض هذا القسم حصراً المصادر التعليمية والمحتوى الألماني المبسط المصنّف فعلياً للمتعلمين (مثل DW Learn German و Nachrichtenleicht و Langsam gesprochene Nachrichten و Easy German و Slow German)، دون تخمين مستويات على الصحف العامة.
        </p>

        <div className="flex flex-wrap gap-1.5">
          {CEFR_FILTERS.map((lvl) => (
            <button
              key={lvl.id}
              type="button"
              onClick={() => setCefr(lvl.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
                cefr === lvl.id
                  ? 'bg-[#0E4B4B] text-white'
                  : 'bg-[#F7F3EA] dark:bg-[#041B18] text-[#1A2421] dark:text-[#F4EFE3] hover:bg-[#EFE8D8] dark:hover:bg-[#0B3C35]'
              }`}
            >
              {lvl.label}
            </button>
          ))}
        </div>
      </div>

      {/* 1. Simplified Reading & Audio News */}
      <div className="mb-8">
        <h2 className="text-base font-semibold text-[#0E4B4B] dark:text-[#7FF9EB] mb-3">
          1. أخبار وقراءة بالألمانية المبسطة — استمع واقرأ واحفظ الكلمات
        </h2>
        {loading && filteredNews.length === 0 ? (
          <div className="h-32 rounded-2xl bg-white/70 dark:bg-[#072B26]/65 animate-pulse" />
        ) : filteredNews.length === 0 ? (
          <div className="bg-white dark:bg-[#072B26] rounded-2xl border border-[#0E4B4B]/10 dark:border-[#3EF2DF]/24 p-6 text-xs text-[#52615D] dark:text-[#9EC5BE]">
            لا توجد نشرات مبسطة لهذا المستوى حالياً. للمستويات المتقدمة B2/C1/C2 جرّب غرفة الأخبار والصحف والبودكاست العام!
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {filteredNews.slice(0, 9).map((art) => (
              <article key={art.id} className="df-card rounded-2xl p-4 flex flex-col justify-between gap-3">
                <div>
                  <div className="text-xs text-[#52615D] dark:text-[#9EC5BE] mb-1.5">
                    <span className="font-semibold text-[#0E4B4B] dark:text-[#7FF9EB]">{art.sourceName}</span>
                    {art.cefrLevel && ` · ${art.cefrLevel}`}
                    {' · '}
                    <span className="font-mono-num">
                      {new Date(art.publishedAt).toLocaleDateString('de-DE')}
                    </span>
                  </div>
                  <h3
                    onClick={() => onOpenArticle(art)}
                    className="text-sm font-semibold text-[#1A2421] dark:text-[#F4EFE3] cursor-pointer hover:text-[#0E4B4B] dark:hover:text-[#E8C35A] dark:text-[#7FF9EB] font-german"
                    dir="ltr"
                  >
                    {art.title}
                  </h3>
                  <p className="text-xs text-[#52615D] dark:text-[#9EC5BE] line-clamp-3 mt-1.5 font-german" dir="ltr">
                    {art.excerpt}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-[#0E4B4B]/8 dark:border-[#3EF2DF]/24">
                  <button
                    type="button"
                    onClick={() => onOpenArticle(art)}
                    className="flex-1 py-1.5 px-3 rounded-lg bg-[#0E4B4B] text-white text-xs font-medium inline-flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap"
                  >
                    <BookOpen className="w-3.5 h-3.5" />
                    <span>قراءة وحفظ</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => playArticleAudio(art, false)}
                    className="px-2.5 py-1.5 rounded-lg bg-[#D85A40]/12 text-[#D85A40] text-xs font-medium inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                  >
                    {art.audioUrl ? <Headphones className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                    <span>استماع</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      openLearningEngine({
                        sourceId: art.id,
                        contentType: 'article',
                        title: art.title,
                        text: `${art.title}. ${art.excerpt}`.trim(),
                        sourceName: art.sourceName,
                        sourceUrl: art.link,
                        audioUrl: art.audioUrl,
                        difficulty: 'simplified',
                        targetCefr: art.cefrLevel,
                      })
                    }
                    className="px-2.5 py-1.5 rounded-lg bg-[#E8C35A]/22 text-[#7A5710] dark:text-[#E8C35A] text-xs font-bold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>تعلّم</span>
                  </button>
                </div>
              </article>
            ))}
          </div>
        )}
      </div>

      {/* 2. Learner Podcasts */}
      <div className="mb-8">
        <h2 className="text-base font-semibold text-[#0E4B4B] dark:text-[#7FF9EB] mb-3">
          2. بودكاست مخصص لمتعلمي الألمانية
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {filteredPodcasts.map((show) => (
            <div key={show.id} className="df-card rounded-2xl p-4 space-y-3">
              <div className="flex items-center gap-3">
                {show.coverUrl && (
                  <img
                    src={show.coverUrl}
                    alt={show.title}
                    referrerPolicy="no-referrer"
                    className="w-14 h-14 rounded-xl object-cover shrink-0"
                  />
                )}
                <div className="min-w-0">
                  <h3 className="text-sm font-semibold text-[#1A2421] dark:text-[#F4EFE3] font-german truncate" dir="ltr">
                    {show.title}
                  </h3>
                  <p className="text-xs text-[#52615D] dark:text-[#9EC5BE]">
                    {show.publisher} {show.cefrLevel ? `· ${show.cefrLevel}` : ''}
                  </p>
                </div>
              </div>

              <div className="space-y-2">
                {show.episodes.slice(0, 3).map((ep) => (
                  <div
                    key={ep.id}
                    className="p-2.5 rounded-xl bg-[#FAF7F0] dark:bg-[#05231F] flex items-center justify-between gap-2"
                  >
                    <span className="text-xs font-german text-[#1A2421] dark:text-[#F4EFE3] line-clamp-1 flex-1 min-w-0" dir="ltr">
                      {ep.title}
                    </span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          openLearningEngine({
                            sourceId: ep.id,
                            contentType: 'podcast',
                            title: ep.title,
                            text: `${ep.title}. ${ep.description}`.trim(),
                            sourceName: show.title,
                            sourceUrl: ep.link,
                            audioUrl: ep.audioUrl,
                            difficulty: 'simplified',
                            targetCefr: show.cefrLevel,
                          })
                        }
                        className="px-2 py-1 rounded-lg bg-[#E8C35A]/22 text-[#7A5710] dark:text-[#E8C35A] text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                        title="تحويل الحلقة إلى درس تفاعلي"
                      >
                        <Sparkles className="w-3 h-3" />
                        <span>تعلّم</span>
                      </button>
                      {ep.hasAudio && (
                        <button
                          type="button"
                          onClick={() => playPodcastEpisode(ep, show.episodes)}
                          className="p-1.5 rounded-lg bg-[#0E4B4B] text-white shrink-0 cursor-pointer"
                          title="تشغيل الحلقة"
                        >
                          <Play className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* 3. Learner YouTube Channels */}
      <div>
        <h2 className="text-base font-semibold text-[#0E4B4B] dark:text-[#7FF9EB] mb-3">
          3. فيديوهات تعلم الألمانية (Easy German, DW Learn German, 24h Deutsch, Slow German, lingoni, Herr Antrim)
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredVideos.slice(0, 18).map((video) => (
            <article key={video.id} className="df-card df-card-hover rounded-2xl overflow-hidden">
              <button
                type="button"
                onClick={() =>
                  onSelectVideo(
                    video,
                    filteredVideos.filter((v) => v.channelId === video.channelId)
                  )
                }
                className="relative block w-full aspect-video bg-black cursor-pointer group"
              >
                <img
                  src={video.thumbnailUrl}
                  alt={video.title}
                  referrerPolicy="no-referrer"
                  loading="lazy"
                  className="w-full h-full object-cover"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-transparent" />
                <div className="absolute inset-0 flex items-center justify-center">
                  <span className="w-11 h-11 rounded-full bg-[#D85A40]/95 text-white flex items-center justify-center">
                    <Play className="w-4 h-4 fill-current ms-0.5" />
                  </span>
                </div>
                <span className="absolute bottom-2 start-3 text-[11px] font-semibold text-white">
                  {video.channelName} {video.cefrLevel ? `· ${video.cefrLevel}` : ''}
                </span>
              </button>
              <div className="p-3.5 flex items-start justify-between gap-2">
                <h3
                  onClick={() =>
                    onSelectVideo(
                      video,
                      filteredVideos.filter((v) => v.channelId === video.channelId)
                    )
                  }
                  className="text-sm font-semibold text-[#1A2421] dark:text-[#F4EFE3] line-clamp-2 cursor-pointer font-german"
                  dir="ltr"
                >
                  {video.title}
                </h3>
                <button
                  type="button"
                  onClick={() =>
                    openLearningEngine({
                      sourceId: video.id,
                      contentType: 'video',
                      title: video.title,
                      text: `${video.title}. ${video.description}`.trim(),
                      sourceName: video.channelName,
                      sourceUrl: video.watchUrl,
                      videoId: video.videoId,
                      difficulty: 'simplified',
                      targetCefr: video.cefrLevel,
                    })
                  }
                  className="px-2.5 py-1 rounded-lg bg-[#E8C35A]/22 text-[#7A5710] dark:text-[#E8C35A] text-xs font-bold inline-flex items-center gap-1 cursor-pointer shrink-0 whitespace-nowrap"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>تعلّم</span>
                </button>
              </div>
            </article>
          ))}
        </div>
      </div>
    </SectionShell>
  );
};
