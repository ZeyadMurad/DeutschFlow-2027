import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  ExternalLink,
  FileText,
  Loader2,
  Newspaper,
} from 'lucide-react';
import { fetchNewsFeed } from '../../services/api';
import type {
  NewsArticle,
  NewsSourceMeta,
  SourceHealthStatus,
  UILanguage,
} from '../../types/media';
import { SectionShell } from './SectionShell';

interface NewspapersSectionProps {
  lang: UILanguage;
  onBack: () => void;
  onOpenArticle: (article: NewsArticle) => void;
}

const EXTERNAL_PRESS_CATALOG = [
  {
    name: 'GEO',
    url: 'https://www.geo.de',
    topicAr: 'العلوم والطبيعة والتاريخ والاستكشاف',
    noteAr: 'يتطلب التصفح على الموقع الرسمي (لا يوفر خلاصة RSS مفتوحة).',
  },
  {
    name: 'National Geographic Deutschland',
    url: 'https://www.nationalgeographic.de',
    topicAr: 'الجغرافيا والحياة البرية والعلوم',
    noteAr: 'تصفح خارجي في الموقع الرسمي.',
  },
  {
    name: 'FOCUS Online',
    url: 'https://www.focus.de',
    topicAr: 'أخبار ألمانيا، الاقتصاد والمجتمع',
    noteAr: 'تصفح خارجي في الموقع الرسمي.',
  },
  {
    name: 'Apotheken Umschau',
    url: 'https://www.apotheken-umschau.de',
    topicAr: 'الصحة والطب المبسط بلغة ألمانية واضحة',
    noteAr: 'تصفح خارجي في الموقع الرسمي.',
  },
];

/** Arabic relative date for the reading list. */
function pressDateAr(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('de-DE');
}

/**
 * Newspapers & Magazines — READING ONLY. Text-first German publishers
 * (newspapers, magazines, science and medical journals): news, reports,
 * educational writing and scientific/medical publications. No live studio,
 * no video cards — the news-video publishers live in the German News
 * studio instead, so the two icons never duplicate each other. Articles
 * open in the same interactive reader with the same translation pipeline.
 */
export const NewspapersSection: React.FC<NewspapersSectionProps> = ({
  lang,
  onBack,
  onOpenArticle,
}) => {
  const [articles, setArticles] = useState<NewsArticle[]>([]);
  const [readingSources, setReadingSources] = useState<NewsSourceMeta[]>([]);
  const [health, setHealth] = useState<SourceHealthStatus[]>([]);
  const [selectedSource, setSelectedSource] = useState<NewsSourceMeta | null>(null);
  const [loading, setLoading] = useState(true);
  const [lastUpdated, setLastUpdated] = useState('');
  const [offlineCache, setOfflineCache] = useState(false);

  const loadPress = useCallback(async (force = false) => {
    setLoading(true);
    try {
      const res = await fetchNewsFeed({ force });
      setReadingSources(res.sources.filter((s) => s.pressKind === 'reading'));
      setHealth(res.health);
      setArticles(res.articles);
      setLastUpdated(res.lastUpdated);
      setOfflineCache(Boolean(res.fromOfflineCache));
    } catch {
      setOfflineCache(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadPress(false);
  }, [loadPress]);

  const sourceArticles = useMemo(() => {
    if (!selectedSource) return [];
    return articles
      .filter((a) => a.sourceId === selectedSource.id)
      .sort((a, b) => new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime());
  }, [articles, selectedSource]);

  const selectedHealth = selectedSource
    ? health.find((x) => x.id === selectedSource.id)
    : null;

  /* ---------------- Reading view for one newspaper / magazine ---------------- */
  if (selectedSource) {
    return (
      <SectionShell
        sectionId="newspapers"
        lang={lang}
        onBack={() => setSelectedSource(null)}
        onRefresh={() => void loadPress(true)}
        refreshing={loading}
        lastUpdated={lastUpdated}
        offlineCache={offlineCache}
      >
        {/* Reading-only header (no live studio bar here on purpose) */}
        <div className="df-card rounded-2xl border border-[#0D4A42]/20 dark:border-[#3EF2DF]/30 px-4 sm:px-5 py-4 mb-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-11 h-11 rounded-xl bg-[#F7F3EA] dark:bg-[#041B18] border border-[#0E4B4B]/12 dark:border-[#3EF2DF]/24 flex items-center justify-center text-[#0E4B4B] dark:text-[#7FF9EB] shrink-0">
                <BookOpen className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h2 className="text-lg font-bold text-[#1A2421] dark:text-[#F4EFE3] font-german" dir="ltr">
                  {selectedSource.name}
                </h2>
                <p className="text-xs text-[#52615D] dark:text-[#9EC5BE]">
                  {lang === 'de' ? selectedSource.descriptionDe : selectedSource.descriptionAr}
                </p>
              </div>
            </div>
            <span className="inline-flex items-center gap-1.5 text-[11px] font-bold px-2.5 py-1 rounded-lg bg-[#0E4B4B]/10 dark:bg-[#3EF2DF]/12 text-[#0E4B4B] dark:text-[#7FF9EB] shrink-0">
              <BookOpen className="w-3.5 h-3.5" />
              قراءة خالصة — دون فيديو
            </span>
          </div>
          <p className="text-[11px] text-[#52615D]/80 dark:text-[#9EC5BE]/80 mt-2.5 font-mono-num">
            {sourceArticles.length} خبراً وتقريراً ودراسة للقراءة · أخبار وتقارير وكتابات تعليمية ومنشورات علمية وطبية
            {selectedHealth?.itemCount ? ` · ${selectedHealth.itemCount} عنوان في الخلاصة` : ''}
          </p>
        </div>

        {loading ? (
          <div className="flex items-center justify-center py-10 text-[#52615D] dark:text-[#9EC5BE]">
            <Loader2 className="w-6 h-6 animate-spin" />
          </div>
        ) : sourceArticles.length === 0 ? (
          <div className="df-card rounded-2xl px-5 py-8 text-center text-sm text-[#52615D] dark:text-[#9EC5BE]">
            لا توجد عناوين متاحة الآن من هذه الخلاصة — جرّب التحديث بعد قليل، أو افتح الموقع الرسمي للمجلة.
          </div>
        ) : (
          <div className="space-y-3">
            {sourceArticles.map((a) => (
              <article
                key={a.id}
                className="df-card df-card-hover rounded-2xl p-4 sm:p-5 flex flex-col gap-2.5"
              >
                <div className="flex items-center gap-2 text-[11px] text-[#52615D] dark:text-[#9EC5BE] font-mono-num">
                  <span>{pressDateAr(a.publishedAt)}</span>
                  <span aria-hidden="true">·</span>
                  <span>{a.sourceName}</span>
                </div>
                {a.kicker && (
                  <p className="text-xs font-medium text-[#52615D] dark:text-[#9EC5BE]" dir="ltr" lang="de">
                    {a.kicker}
                  </p>
                )}
                <h3
                  className="text-base font-bold text-[#1A2421] dark:text-[#F4EFE3] leading-snug font-german"
                  dir="ltr"
                  lang="de"
                >
                  {a.title}
                </h3>
                {a.excerpt && (
                  <p
                    className="text-xs text-[#52615D] dark:text-[#9EC5BE] leading-relaxed line-clamp-3 font-german"
                    dir="ltr"
                    lang="de"
                  >
                    {a.excerpt}
                  </p>
                )}
                <div className="flex items-center gap-2 pt-2 border-t border-[#0E4B4B]/8 dark:border-[#3EF2DF]/24">
                  <button
                    type="button"
                    onClick={() => onOpenArticle(a)}
                    className="flex-1 py-2 px-3 rounded-xl bg-[#0E4B4B] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:bg-[#093535] cursor-pointer"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    <span>اقرأ المقال</span>
                  </button>
                  <a
                    href={a.link}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-3 py-2 rounded-xl bg-[#F7F3EA] dark:bg-[#041B18] text-[#0E4B4B] dark:text-[#7FF9EB] text-xs font-medium inline-flex items-center gap-1.5 hover:bg-[#EFE8D8] dark:hover:bg-[#0B3C35]"
                  >
                    <span>المصدر</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>
              </article>
            ))}
          </div>
        )}
      </SectionShell>
    );
  }

  /* ---------------- Grid of reading publishers ---------------- */
  return (
    <SectionShell
      sectionId="newspapers"
      lang={lang}
      onBack={onBack}
      onRefresh={() => void loadPress(true)}
      refreshing={loading}
      lastUpdated={lastUpdated}
      offlineCache={offlineCache}
    >
      <div className="mb-3 rounded-2xl border border-[#E8C35A]/35 bg-[#E8C35A]/10 px-4 py-3 text-xs text-[#6E4F12] dark:text-[#FBE8A6] inline-flex items-center gap-2">
        <BookOpen className="w-4 h-4 shrink-0" />
        هذه الأيقونة للقراءة فقط: أخبار وتقارير وكتابات تعليمية ومنشورات علمية وطبية ألمانية نصية — بلا فيديو. بث الفيديوهات
        الإخبارية موجود كاملًا في أيقونة الأخبار الألمانية (الاستوديو المباشر).
      </div>

      <div className="mb-8">
        <h2 className="text-base font-semibold text-[#0E4B4B] dark:text-[#7FF9EB] mb-4">
          الصحف والمجلات الألمانية للقراءة ({readingSources.length})
        </h2>

        {loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="h-36 rounded-2xl bg-white/70 dark:bg-[#072B26]/65 animate-pulse" />
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {readingSources.map((src) => {
              const h = health.find((x) => x.id === src.id);
              return (
                <article
                  key={src.id}
                  className="df-card df-card-hover rounded-2xl p-5 flex flex-col justify-between gap-4"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2 mb-2">
                      <div className="flex items-center gap-2.5">
                        <div className="w-10 h-10 rounded-xl bg-[#F7F3EA] dark:bg-[#041B18] border border-[#0E4B4B]/12 dark:border-[#3EF2DF]/24 flex items-center justify-center text-[#0E4B4B] dark:text-[#7FF9EB] font-bold text-xs shrink-0">
                          <Newspaper className="w-5 h-5" />
                        </div>
                        <div>
                          <h3 className="text-base font-semibold text-[#1A2421] dark:text-[#F4EFE3] font-german" dir="ltr">
                            {src.name}
                          </h3>
                          <p className="text-xs text-[#52615D] dark:text-[#9EC5BE]">
                            {src.accessType === 'simplified'
                              ? 'محتوى مبسط للمتعلمين'
                              : src.accessType === 'excerpt_only'
                              ? 'مقتطف RSS · قراءة كاملة عند الناشر'
                              : 'خلاصة RSS رسمية'}
                            {h?.itemCount ? ` · ${h.itemCount} عنوان` : ''}
                          </p>
                        </div>
                      </div>
                    </div>
                    <p className="text-xs text-[#52615D] dark:text-[#9EC5BE] leading-relaxed">
                      {lang === 'de' ? src.descriptionDe : src.descriptionAr}
                    </p>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-3 border-t border-[#0E4B4B]/8 dark:border-[#3EF2DF]/24">
                    <button
                      type="button"
                      onClick={() => setSelectedSource(src)}
                      className="flex-1 py-2 px-3 rounded-xl bg-[#0E4B4B] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:bg-[#093535] cursor-pointer"
                    >
                      <BookOpen className="w-3.5 h-3.5" />
                      <span>استعراض للقراءة</span>
                    </button>
                    <a
                      href={src.websiteUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-3 py-2 rounded-xl bg-[#F7F3EA] dark:bg-[#041B18] text-[#0E4B4B] dark:text-[#7FF9EB] text-xs font-medium inline-flex items-center gap-1 hover:bg-[#EFE8D8] dark:hover:bg-[#0B3C35]"
                    >
                      <span>الموقع</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>

      {/* Additional major magazines (external official links) */}
      <div>
        <h2 className="text-base font-semibold text-[#0E4B4B] dark:text-[#7FF9EB] mb-3">
          مجلات ألمانية إضافية (تصفح مباشر عبر الموقع الرسمي)
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {EXTERNAL_PRESS_CATALOG.map((item) => (
            <div key={item.name} className="df-card rounded-2xl p-4 flex flex-col justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-[#1A2421] dark:text-[#F4EFE3] font-german" dir="ltr">
                  {item.name}
                </h3>
                <p className="text-xs text-[#0E4B4B] dark:text-[#7FF9EB] mt-1">{item.topicAr}</p>
                <p className="text-[11px] text-[#52615D] dark:text-[#9EC5BE] mt-1">{item.noteAr}</p>
              </div>
              <a
                href={item.url}
                target="_blank"
                rel="noopener noreferrer"
                className="py-2 px-3 rounded-xl bg-[#F7F3EA] dark:bg-[#041B18] text-[#0E4B4B] dark:text-[#7FF9EB] hover:bg-[#EFE8D8] dark:hover:bg-[#0B3C35] text-xs font-semibold inline-flex items-center justify-center gap-1.5"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>فتح الموقع الرسمي</span>
              </a>
            </div>
          ))}
        </div>
      </div>
    </SectionShell>
  );
};
