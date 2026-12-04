import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BookmarkPlus,
  BookOpen,
  ExternalLink,
  Headphones,
  Heart,
  Play,
  Radio,
  Search,
  Sparkles,
  Volume2,
} from 'lucide-react';
import { fetchCustomNewsFeeds, fetchNewsFeed } from '../../services/api';
import type {
  AppSectionId,
  NewsArticle,
  NewsCategory,
  NewsSourceMeta,
  SourceHealthStatus,
  UILanguage,
} from '../../types/media';
import { useUserData } from '../../context/UserDataContext';
import { useGlobalAudio } from '../players/GlobalAudioContext';
import { SectionShell } from './SectionShell';

interface NewsSectionProps {
  sectionId?: Exclude<AppSectionId, 'home'>;
  lang: UILanguage;
  onBack: () => void;
  defaultCategory?: NewsCategory;
  initialSourceId?: string;
  onOpenArticle: (article: NewsArticle) => void;
}

/** Arabic relative time — "أولاً بأول" studio feel. */
function relativeTimeAr(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  if (Number.isNaN(diff)) return '';
  const mins = Math.max(0, Math.floor(diff / 60000));
  if (mins < 1) return 'الآن';
  if (mins < 60) return `قبل ${mins} د`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `قبل ${hours} سا`;
  const days = Math.floor(hours / 24);
  return `قبل ${days} ي`;
}

/** Publisher-declared video length — m:ss (matches the channel's own site). */
function fmtDur(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

const NEWS_CATEGORIES: Array<{ id: NewsCategory; labelAr: string; labelDe: string }> = [
  { id: 'all', labelAr: 'الكل', labelDe: 'Alle' },
  { id: 'politics', labelAr: 'السياسة', labelDe: 'Politik' },
  { id: 'business', labelAr: 'الاقتصاد', labelDe: 'Wirtschaft' },
  { id: 'society', labelAr: 'المجتمع', labelDe: 'Gesellschaft' },
  { id: 'science', labelAr: 'العلوم', labelDe: 'Wissenschaft' },
  { id: 'health', labelAr: 'الطب والصحة', labelDe: 'Medizin' },
  { id: 'tech', labelAr: 'التكنولوجيا', labelDe: 'Technik' },
  { id: 'culture', labelAr: 'الثقافة', labelDe: 'Kultur' },
  { id: 'sports', labelAr: 'الرياضة', labelDe: 'Sport' },
  { id: 'international', labelAr: 'الدولية', labelDe: 'International' },
  { id: 'simplified', labelAr: 'ألمانية مبسطة', labelDe: 'Einfache Sprache' },
];

export const NewsSection: React.FC<NewsSectionProps> = ({
  sectionId = 'news',
  lang,
  onBack,
  defaultCategory = 'all',
  initialSourceId = '',
  onOpenArticle,
}) => {
  const { data, isFavorite, toggleFavorite, openLearningEngine } = useUserData();
  const { playArticleAudio } = useGlobalAudio();

  const [articles, setArticles] = useState<NewsArticle[]>([]);
  const [sources, setSources] = useState<NewsSourceMeta[]>([]);
  const [health, setHealth] = useState<SourceHealthStatus[]>([]);
  const [category, setCategory] = useState<NewsCategory>(defaultCategory);
  const [sourceFilter, setSourceFilter] = useState(initialSourceId);
  const [videosOnly, setVideosOnly] = useState(false);
  const [query, setQuery] = useState('');
  const [dateFilter, setDateFilter] = useState<'all' | 'today' | 'week'>('all');
  const [loading, setLoading] = useState(true);
  const [lastUpdated, setLastUpdated] = useState<string>('');
  const [offlineCache, setOfflineCache] = useState(false);

  const loadNews = useCallback(
    async (force = false) => {
      setLoading(true);
      try {
        const [mainRes, customArticles] = await Promise.all([
          fetchNewsFeed({ force }),
          fetchCustomNewsFeeds(data.customSources),
        ]);
        // The German News icon is a LIVE VIDEO STUDIO: only broadcaster
        // publishers (pressKind 'video_studio') stream news video here.
        // Text-first newspapers/magazines (pressKind 'reading') live in the
        // Newspapers & Magazines reading section instead. User-added custom
        // feeds always stay visible.
        const studioSourceIds = new Set(
          mainRes.sources.filter((s) => s.pressKind !== 'reading').map((s) => s.id)
        );
        const studioArticles = mainRes.articles.filter((a) => studioSourceIds.has(a.sourceId));
        const merged = [...customArticles, ...studioArticles].sort(
          (a, b) => new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime()
        );
        setArticles(merged);
        setSources(mainRes.sources);
        setHealth(mainRes.health);
        setLastUpdated(mainRes.lastUpdated);
        setOfflineCache(Boolean(mainRes.fromOfflineCache));
      } catch {
        setOfflineCache(true);
      } finally {
        setLoading(false);
      }
    },
    [data.customSources]
  );

  useEffect(() => {
    void loadNews(false);
    // Periodic auto-refresh every 5 minutes
    const interval = window.setInterval(() => {
      void loadNews(true);
    }, 5 * 60 * 1000);
    return () => window.clearInterval(interval);
  }, [loadNews]);

  const filtered = useMemo(() => {
    const now = Date.now();
    return articles.filter((a) => {
      if (data.disabledSourceIds.includes(a.sourceId)) return false;
      if (category !== 'all' && a.category !== category) return false;
      if (sourceFilter && a.sourceId !== sourceFilter) return false;
      if (videosOnly && !(a.videoUrl || a.link.includes('/video/'))) return false;
      if (dateFilter === 'today') {
        if (now - new Date(a.publishedAt).getTime() > 24 * 60 * 60 * 1000) return false;
      } else if (dateFilter === 'week') {
        if (now - new Date(a.publishedAt).getTime() > 7 * 24 * 60 * 60 * 1000) return false;
      }
      if (query.trim()) {
        const q = query.trim().toLowerCase();
        const hay = `${a.title} ${a.excerpt} ${a.sourceName}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [articles, category, data.disabledSourceIds, dateFilter, query, sourceFilter, videosOnly]);

  const videoCount = useMemo(
    () => articles.filter((a) => !data.disabledSourceIds.includes(a.sourceId) && (a.videoUrl || a.link.includes('/video/'))).length,
    [articles, data.disabledSourceIds]
  );

  const errorSourcesCount = health.filter((h) => h.status === 'error').length;

  // Studio channel stats: every magazine present in the imported feed
  const magazineStats = useMemo(() => {
    const map = new Map<string, { name: string; count: number; videos: number; latest: string }>();
    for (const a of articles) {
      const cur = map.get(a.sourceId) || {
        name: a.sourceName,
        count: 0,
        videos: 0,
        latest: a.publishedAt,
      };
      cur.count += 1;
      // video badge counts resolved streams AND /video/ article pages
      if (a.videoUrl || a.link.includes('/video/')) cur.videos += 1;
      if (new Date(a.publishedAt).getTime() > new Date(cur.latest).getTime()) {
        cur.latest = a.publishedAt;
      }
      map.set(a.sourceId, cur);
    }
    return [...map.entries()]
      .map(([id, v]) => ({ id, ...v }))
      .sort((x, y) => new Date(y.latest).getTime() - new Date(x.latest).getTime());
  }, [articles]);

  // Lead story: newest video article (the studio's "top story")
  const lead = useMemo(() => {
    const withVideo = articles.filter(
      (a) => a.videoUrl && !data.disabledSourceIds.includes(a.sourceId)
    );
    return withVideo[0] || null;
  }, [articles, data.disabledSourceIds]);

  return (
    <SectionShell
      sectionId={sectionId}
      lang={lang}
      onBack={onBack}
      onRefresh={() => void loadNews(true)}
      refreshing={loading}
      lastUpdated={lastUpdated}
      offlineCache={offlineCache}
    >
      {/* Studio LIVE bar */}
      <div className="bg-gradient-to-r from-[#093D38] to-[#0E4B4B] dark:from-[#041B18] dark:to-[#093D38] rounded-2xl border border-[#E8C35A]/30 px-4 sm:px-5 py-3.5 mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <span className="relative flex h-3 w-3 shrink-0">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#FF5A4E] opacity-70" />
            <span className="relative inline-flex rounded-full h-3 w-3 bg-[#FF5A4E]" />
          </span>
          <div className="min-w-0">
            <p className="text-sm font-bold text-[#F7F3EA] flex items-center gap-2">
              <Radio className="w-4 h-4 text-[#E8C35A]" />
              <span>استيديو الأخبار الألمانية — مباشر</span>
            </p>
            <p className="text-[11px] text-[#F7F3EA]/75 font-mono-num">
              {magazineStats.length} مجلة · {articles.length} خبراً · تحديث تلقائي كل 5 دقائق · أولًا بأول
            </p>
          </div>
        </div>
        <span className="text-xs px-2.5 py-1 rounded-lg bg-[#E8C35A]/20 text-[#E8C35A] font-semibold shrink-0">
          فيديو حقيقي داخل الخبر
        </span>
      </div>

      {/* Lead story */}
      {lead && (
        <button
          type="button"
          onClick={() => onOpenArticle(lead)}
          className="w-full mb-5 text-start df-card df-card-hover rounded-2xl overflow-hidden relative cursor-pointer group"
        >
          <div className="relative aspect-[16/9] max-h-[340px] bg-black overflow-hidden">
            {lead.videoPoster && (
              <img
                src={lead.videoPoster}
                alt={lead.title}
                referrerPolicy="no-referrer"
                loading="lazy"
                className="w-full h-full object-cover opacity-90 group-hover:scale-[1.02] transition-transform duration-500"
              />
            )}
            <span className="absolute top-3 start-3 px-2.5 py-1 rounded-lg bg-[#FF5A4E] text-white text-[11px] font-bold inline-flex items-center gap-1.5">
              <Play className="w-3 h-3 fill-current" />
              خبر رئيسي بالفيديو
              {lead.videoDurationSec ? (
                <span className="bg-white/25 px-1.5 rounded font-mono-num">
                  {fmtDur(lead.videoDurationSec)}
                </span>
              ) : null}
            </span>
            <span className="absolute bottom-3 end-3 px-2.5 py-1 rounded-lg bg-black/70 text-white text-[11px] font-mono-num">
              {relativeTimeAr(lead.publishedAt)}
            </span>
          </div>
          <div className="p-4 sm:p-5">
            {lead.kicker && (
              <p className="text-xs font-medium text-[#52615D] dark:text-[#9EC5BE] mb-1" dir="ltr" lang="de">
                {lead.kicker}
              </p>
            )}
            <h2
              className="text-lg sm:text-xl font-bold text-[#1A2421] dark:text-[#F4EFE3] leading-snug font-german"
              dir="ltr"
              lang="de"
            >
              {lead.title}
            </h2>
            <p className="text-xs text-[#0E4B4B] dark:text-[#7FF9EB] font-semibold mt-1.5">
              {lead.sourceName} · افتح الخبر: الفيديو يشتغل بالأعلى والنص الكامل تحته
            </p>
          </div>
        </button>
      )}

      {/* Magazine channels */}
      {magazineStats.length > 0 && (
        <div className="mb-5 flex gap-2 overflow-x-auto pb-1.5 -mx-1 px-1">
          <button
            type="button"
            onClick={() => setVideosOnly(!videosOnly)}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 cursor-pointer border ${
              videosOnly
                ? 'bg-[#FF5A4E] text-white border-[#FF5A4E] shadow-md'
                : 'bg-white dark:bg-[#072B26] text-[#FF5A4E] border-[#FF5A4E]/40 dark:border-[#FF5A4E]/50 hover:bg-[#FF5A4E]/10'
            }`}
          >
            <Play className="w-3 h-3 fill-current" />
            الأخبار المرئية
            <span className={`px-1.5 py-0.5 rounded-md text-[10px] font-bold ${videosOnly ? 'bg-white/25' : 'bg-[#FF5A4E]/15'}`}>
              {videoCount}
            </span>
          </button>
          <button
            type="button"
            onClick={() => {
              setSourceFilter('');
              setVideosOnly(false);
            }}
            className={`px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 cursor-pointer border ${
              !sourceFilter && !videosOnly
                ? 'bg-[#0E4B4B] text-white border-[#0E4B4B]'
                : 'bg-white dark:bg-[#072B26] text-[#1A2421] dark:text-[#F4EFE3] border-[#0E4B4B]/15 dark:border-[#3EF2DF]/24 hover:border-[#0E4B4B]/40'
            }`}
          >
            كل القنوات
          </button>
          {magazineStats.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => setSourceFilter(sourceFilter === m.id ? '' : m.id)}
              className={`px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 cursor-pointer border ${
                sourceFilter === m.id
                  ? 'bg-[#0E4B4B] text-white border-[#0E4B4B]'
                  : 'bg-white dark:bg-[#072B26] text-[#1A2421] dark:text-[#F4EFE3] border-[#0E4B4B]/15 dark:border-[#3EF2DF]/24 hover:border-[#0E4B4B]/40'
              }`}
            >
              <span>{m.name}</span>
              {m.videos > 0 && (
                <span className="px-1.5 py-0.5 rounded-md bg-[#FF5A4E]/15 text-[#FF5A4E] text-[10px] font-bold inline-flex items-center gap-0.5">
                  <Play className="w-2.5 h-2.5 fill-current" />
                  {m.videos}
                </span>
              )}
              <span className="text-[10px] opacity-70 font-mono-num">{m.count}</span>
            </button>
          ))}
        </div>
      )}
      {/* Filters */}
      <div className="bg-white dark:bg-[#072B26] rounded-2xl border border-[#0E4B4B]/12 dark:border-[#3EF2DF]/24 p-4 sm:p-5 mb-6 space-y-4">
        <div className="flex flex-col md:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-[#52615D] dark:text-[#9EC5BE] absolute top-1/2 -translate-y-1/2 start-3" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="ابحث بالكلمات الألمانية أو اسم الصحيفة..."
              className="w-full ps-9 pe-3 py-2.5 rounded-xl bg-[#F7F3EA] dark:bg-[#041B18] border border-[#0E4B4B]/15 dark:border-[#3EF2DF]/24 text-sm"
            />
          </div>

          <select
            value={sourceFilter}
            onChange={(e) => setSourceFilter(e.target.value)}
            aria-label="Filter by source"
            className="px-3 py-2.5 rounded-xl bg-[#F7F3EA] dark:bg-[#041B18] border border-[#0E4B4B]/15 dark:border-[#3EF2DF]/24 text-sm min-w-[180px]"
          >
            <option value="">كل المصادر ({sources.length})</option>
            {sources.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>

          <select
            value={dateFilter}
            onChange={(e) => setDateFilter(e.target.value as 'all' | 'today' | 'week')}
            aria-label="Filter by date"
            className="px-3 py-2.5 rounded-xl bg-[#F7F3EA] dark:bg-[#041B18] border border-[#0E4B4B]/15 dark:border-[#3EF2DF]/24 text-sm"
          >
            <option value="all">كل التواريخ</option>
            <option value="today">آخر 24 ساعة</option>
            <option value="week">آخر 7 أيام</option>
          </select>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {NEWS_CATEGORIES.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => setCategory(c.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                category === c.id
                  ? 'bg-[#0E4B4B] text-white'
                  : 'bg-[#F7F3EA] dark:bg-[#041B18] text-[#1A2421] dark:text-[#F4EFE3] hover:bg-[#EFE8D8] dark:hover:bg-[#0B3C35]'
              }`}
            >
              {lang === 'de' ? c.labelDe : c.labelAr}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center justify-between text-xs text-[#52615D] dark:text-[#9EC5BE]">
          <span>
            العناوين المستوردة: <strong className="font-mono-num text-[#0E4B4B] dark:text-[#7FF9EB]">{filtered.length}</strong>
          </span>
          {errorSourcesCount > 0 && (
            <span className="text-[#B68934]">
              تعذّر تحديث {errorSourcesCount} مصدر حالياً — بقية المصادر تعمل بصورة طبيعية.
            </span>
          )}
        </div>
      </div>

      {/* Articles */}
      {loading && articles.length === 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {Array.from({ length: 9 }).map((_, idx) => (
            <div key={idx} className="h-60 rounded-2xl bg-white/70 dark:bg-[#072B26]/65 border border-[#0E4B4B]/8 dark:border-[#3EF2DF]/24 animate-pulse" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="bg-white dark:bg-[#072B26] rounded-2xl border border-[#0E4B4B]/12 dark:border-[#3EF2DF]/24 p-10 text-center text-sm text-[#52615D] dark:text-[#9EC5BE]">
          لا توجد أخبار مطابقة للتصفية الحالية.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {filtered.slice(0, 60).map((art) => {
            const fav = isFavorite('articles', art.id);
            const readLater = isFavorite('readLater', art.id);

            return (
              <article
                key={art.id}
                className="df-card df-card-hover rounded-2xl overflow-hidden flex flex-col justify-between"
              >
                <div>
                  {art.imageUrl && (
                    <div className="aspect-[16/9] bg-[#EFE8D8] overflow-hidden relative">
                      <img
                        src={art.imageUrl}
                        alt={art.title}
                        referrerPolicy="no-referrer"
                        loading="lazy"
                        onError={(e) => {
                          (e.currentTarget.parentElement as HTMLElement).style.display = 'none';
                        }}
                        className="w-full h-full object-cover"
                      />
                      {/* video badge: resolved stream OR a /video/ article page
                          (ZDF heute etc. resolve the full stream on open) */}
                      {(art.videoUrl || art.link.includes('/video/')) && (
                        <span className="absolute top-2.5 start-2.5 px-2 py-1 rounded-lg bg-[#FF5A4E] text-white text-[10px] font-bold inline-flex items-center gap-1">
                          <Play className="w-3 h-3 fill-current" />
                          فيديو
                          {art.videoDurationSec ? (
                            <span className="bg-white/25 px-1 rounded font-mono-num">
                              {fmtDur(art.videoDurationSec)}
                            </span>
                          ) : null}
                        </span>
                      )}
                      <span className="absolute bottom-2.5 end-2.5 px-2 py-0.5 rounded-md bg-black/65 text-white text-[10px] font-mono-num">
                        {relativeTimeAr(art.publishedAt)}
                      </span>
                    </div>
                  )}

                  <div className="p-4 sm:p-5">
                    <div className="text-xs text-[#52615D] dark:text-[#9EC5BE] flex flex-wrap items-center gap-1.5 mb-2">
                      <span className="font-semibold text-[#0E4B4B] dark:text-[#7FF9EB]">{art.sourceName}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-num">
                        {new Date(art.publishedAt).toLocaleDateString('de-DE')}
                      </span>
                      {art.cefrLevel && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-semibold text-[#D85A40]">{art.cefrLevel}</span>
                        </>
                      )}
                    </div>

                    {art.kicker && (
                      <p
                        className="text-[11px] font-medium text-[#52615D] dark:text-[#9EC5BE] mb-1 truncate"
                        dir="ltr"
                        lang="de"
                      >
                        {art.kicker}
                      </p>
                    )}
                    <h3
                      onClick={() => onOpenArticle(art)}
                      className="text-base font-semibold text-[#1A2421] dark:text-[#F4EFE3] leading-snug mb-2 cursor-pointer hover:text-[#0E4B4B] dark:hover:text-[#E8C35A] dark:text-[#7FF9EB] font-german"
                      dir="ltr"
                      lang="de"
                    >
                      {art.title}
                    </h3>

                    <p
                      className="text-xs text-[#52615D] dark:text-[#9EC5BE] leading-relaxed line-clamp-3 font-german"
                      dir="ltr"
                      lang="de"
                    >
                      {art.excerpt}
                    </p>
                  </div>
                </div>

                <div className="px-4 sm:px-5 py-3 bg-[#FAF7F0] dark:bg-[#05231F] border-t border-[#0E4B4B]/8 dark:border-[#3EF2DF]/24 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onOpenArticle(art)}
                      className="px-3 py-1.5 rounded-lg bg-[#0E4B4B] text-white text-xs font-medium inline-flex items-center gap-1 hover:bg-[#093535] cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <BookOpen className="w-3.5 h-3.5" />
                      <span>قراءة</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => playArticleAudio(art, false)}
                      className="px-2.5 py-1.5 rounded-lg bg-[#D85A40]/12 text-[#D85A40] text-xs font-medium inline-flex items-center gap-1 hover:bg-[#D85A40]/20 cursor-pointer whitespace-nowrap shrink-0"
                      title={art.audioUrl ? 'تشغيل الصوت الأصلي' : 'استماع بالنطق الألماني TTS'}
                    >
                      {art.audioUrl ? (
                        <Headphones className="w-3.5 h-3.5" />
                      ) : (
                        <Volume2 className="w-3.5 h-3.5" />
                      )}
                      <span>{art.audioUrl ? 'صوت أصلي' : 'استماع'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        openLearningEngine({
                          sourceId: art.id,
                          contentType: sectionId === 'reading' ? 'reading' : 'article',
                          title: art.title,
                          text: `${art.title}. ${art.excerpt}`.trim(),
                          sourceName: art.sourceName,
                          sourceUrl: art.link,
                          audioUrl: art.audioUrl,
                          difficulty: 'original',
                          targetCefr: art.cefrLevel,
                        })
                      }
                      className="px-2.5 py-1.5 rounded-lg bg-[#E8C35A]/22 text-[#7A5710] dark:text-[#E8C35A] text-xs font-bold inline-flex items-center gap-1 hover:bg-[#E8C35A]/35 cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>تعلّم</span>
                    </button>
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => toggleFavorite({ kind: 'articles', item: art })}
                      aria-label="Favorite article"
                      className={`p-1.5 rounded-lg cursor-pointer ${
                        fav ? 'text-[#D85A40]' : 'text-[#52615D] dark:text-[#9EC5BE] hover:text-[#0E4B4B] dark:hover:text-[#E8C35A] dark:text-[#7FF9EB]'
                      }`}
                    >
                      <Heart className={`w-4 h-4 ${fav ? 'fill-current' : ''}`} />
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleFavorite({ kind: 'readLater', item: art })}
                      aria-label="Read later"
                      className={`p-1.5 rounded-lg cursor-pointer ${
                        readLater ? 'text-[#0E4B4B] dark:text-[#7FF9EB]' : 'text-[#52615D] dark:text-[#9EC5BE] hover:text-[#0E4B4B] dark:hover:text-[#E8C35A] dark:text-[#7FF9EB]'
                      }`}
                    >
                      <BookmarkPlus className="w-4 h-4" />
                    </button>
                    <a
                      href={art.link}
                      target="_blank"
                      rel="noopener noreferrer"
                      title="المقال الأصلي"
                      className="p-1.5 rounded-lg text-[#52615D] dark:text-[#9EC5BE] hover:text-[#0E4B4B] dark:hover:text-[#E8C35A] dark:text-[#7FF9EB]"
                    >
                      <ExternalLink className="w-4 h-4" />
                    </a>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </SectionShell>
  );
};
