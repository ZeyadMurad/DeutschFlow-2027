// DeutschFlow — tagesschau24 news import (video-top article experience).
//
// Imports real German news from the official tagesschau JSON API
// (https://www.tagesschau.de/api2u/) exactly like the tagesschau app/site
// presents them: video on top, text below. Items carry a direct H.264 MP4
// stream (plays in a native <video> element on every device) plus the full
// article content as text blocks. Everything is cached server-side for 10
// minutes (same policy as the RSS aggregation) and normalized into the
// existing NewsArticle pipeline, so the news hub, unified search, favorites,
// word-tap dictionary, TTS and the learning engine keep working unchanged.

import express from 'express';
import type { NewsArticle, NewsCategory } from '../src/types/media.js';

const TS_API_BASE = 'https://www.tagesschau.de/api2u';
const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36';
const CACHE_TTL_MS = 10 * 60 * 1000;
const SOURCE_ID = 'tagesschau';
const SOURCE_NAME = 'tagesschau24';

const CACHE_TTL_MS_FEED = CACHE_TTL_MS;

interface TsImageVariants {
  [key: string]: string;
}

interface TsStreamBlock {
  value?: string;
  type?: string;
  gallery?: unknown;
}

interface TsItem {
  type?: string;
  title?: string;
  topline?: string;
  date?: string;
  shareURL?: string;
  sophoraId?: string;
  ressort?: string;
  firstSentence?: string;
  video?: { streams?: Record<string, string>; teaserImage?: { imageVariants?: TsImageVariants }; alttext?: string; title?: string } | null;
  teaserImage?: { imageVariants?: TsImageVariants };
  content?: TsStreamBlock[];
}

export interface TsParagraph {
  type: 'paragraph' | 'headline';
  text: string;
}

export interface TsArticleDetail {
  kicker: string;
  title: string;
  dateIso: string;
  videoUrl: string | null;
  videoPoster: string | null;
  paragraphs: TsParagraph[];
  shareUrl: string;
  /** Video caption (alt-text / media title), shown under the player */
  mediaCaption?: string;
}

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

function stripHtml(html: string): string {
  return html
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&szlig;/g, 'ß')
    .replace(/&auml;/g, 'ä')
    .replace(/&ouml;/g, 'ö')
    .replace(/&uuml;/g, 'ü')
    .replace(/\s+/g, ' ')
    .trim();
}

function mapCategory(ressort: string | undefined): NewsCategory {
  const r = (ressort || '').toLowerCase();
  if (r === 'inland') return 'politics';
  if (r === 'ausland') return 'international';
  if (r === 'wirtschaft') return 'business';
  if (r === 'sport') return 'sports';
  if (r === 'wissen' || r === 'gesundheit') return 'science';
  if (r === 'kultur') return 'culture';
  if (r === 'web' || r === 'netpolitik') return 'tech';
  return 'society';
}

function pickImage(variants: TsImageVariants | undefined): string | undefined {
  if (!variants) return undefined;
  // Prefer a 16:9 variant (video poster shape), then anything reasonably sized.
  const prefer = ['16x9-640', '16x9-512', '16x9-384', '16x9-256', '1x1-432', '1x1-256'];
  for (const k of prefer) {
    if (variants[k]) return variants[k];
  }
  const first = Object.values(variants)[0];
  return typeof first === 'string' ? first : undefined;
}

function pickVideoUrl(streams: Record<string, string> | undefined): string | null {
  if (!streams) return null;
  // h264m = webm-friendly mid-res MP4; h264s small; h264xl large. MP4 only —
  // HLS (.m3u8) variants are skipped because native playback needs iOS/AEX.
  for (const key of ['h264m', 'h264s', 'h264xl', 'h264l']) {
    const url = streams[key];
    if (typeof url === 'string' && url.includes('.mp4') && url.startsWith('https://')) return url;
  }
  return null;
}

async function tsFetchJson(path: string): Promise<{ news?: TsItem[] } & Record<string, unknown>> {
  const res = await fetch(`${TS_API_BASE}${path}`, {
    headers: { 'User-Agent': UA, Accept: 'application/json' },
    signal: AbortSignal.timeout(12_000),
  });
  if (!res.ok) throw new Error(`tagesschau API ${res.status}`);
  return (await res.json()) as { news?: TsItem[] } & Record<string, unknown>;
}

// ---------------------------------------------------------------------------
// Mediathek videos (tagesschau.de/video) — real full-length progressive MP4s
// ---------------------------------------------------------------------------

interface ArdPlayerConfig {
  mediadescription?: string;
  posterImage?: { urlS?: string; urlM?: string; urlL?: string } | string;
  mc?: {
    streams?: Array<{ media?: Array<{ url?: string; maxHResolutionPx?: number; mimeType?: string }> }>;
    meta?: Record<string, unknown>;
  };
}

function unescapeHtmlEntities(s: string): string {
  return s
    .replace(/&quot;/g, '"')
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

/** Extract the embedded ARD player configs from the /video page HTML. */
function parseArdPlayerConfigs(html: string): ArdPlayerConfig[] {
  const u = unescapeHtmlEntities(html);
  const configs: ArdPlayerConfig[] = [];
  let from = 0;
  while (configs.length < 40) {
    const p = u.indexOf('"mc":{"streams"', from);
    if (p < 0) break;
    // walk back to the enclosing top-level '{'
    let depth = 0;
    let start = -1;
    for (let k = p; k > p - 20000; k--) {
      const c = u[k];
      if (c === '}') depth++;
      else if (c === '{') {
        if (depth === 0) { start = k; break; }
        depth--;
      }
    }
    if (start < 0) { from = p + 1; continue; }
    // walk forward to the matching '}'
    let d = 0, end = -1, q = false;
    for (let k = start; k < u.length; k++) {
      const c = u[k];
      if (q) {
        if (c === '\\') { k++; continue; }
        if (c === '"') q = false;
        continue;
      }
      if (c === '"') q = true;
      else if (c === '{') d++;
      else if (c === '}') { d--; if (d === 0) { end = k + 1; break; } }
    }
    if (end < 0) break;
    try { configs.push(JSON.parse(u.slice(start, end))); } catch { /* skip malformed */ }
    from = end;
  }
  return configs;
}

// Last attempt instrumentation (visible via /api/debug/tsvideo)
export const tsvideoDebug: { at: string; ok: boolean; count: number; error: string; ms: number } = {
  at: '', ok: false, count: 0, error: '', ms: 0,
};

export async function fetchTagesschauVideoPage(): Promise<NewsArticle[]> {
  // Datacenter IPs sometimes get a consent interstitial or a slow 763 KB
  // page — retry a few times before giving up.
  const t0 = Date.now();
  let html = '';
  let ok = false;
  let lastErr = '';
  for (let attempt = 0; attempt < 3 && !ok; attempt++) {
    try {
      const res = await fetch('https://www.tagesschau.de/video', {
        headers: { 'User-Agent': UA, Accept: 'text/html' },
        signal: AbortSignal.timeout(25_000),
      });
      if (!res.ok) throw new Error(`tagesschau video page ${res.status}`);
      html = await res.text();
      ok = html.includes('"mc":{"streams"') || html.includes('&quot;mc&quot;');
      if (!ok) lastErr = `page ok but no player configs (len ${html.length})`;
    } catch (e) {
      lastErr = e instanceof Error ? e.message.slice(0, 100) : String(e).slice(0, 100);
    }
  }
  if (!ok) {
    Object.assign(tsvideoDebug, { at: new Date().toISOString(), ok: false, count: 0, error: lastErr, ms: Date.now() - t0 });
    return [];
  }
  const configs = parseArdPlayerConfigs(html);
  const articles: NewsArticle[] = [];
  const seen = new Set<string>();
  for (const cfg of configs) {
    const title = stripHtml(String(cfg.mediadescription || '')).trim();
    const media = cfg.mc?.streams?.[0]?.media || [];
    // prefer the highest progressive MP4 rendition (webxxl = 1080p)
    let best: { url: string; h: number } | null = null;
    for (const m of media) {
      const url = String(m.url || '');
      if (!url.startsWith('https://') || !url.includes('.mp4') || url.includes('?download')) continue;
      const h = Number(m.maxHResolutionPx || 0);
      if (!best || h > best.h) best = { url, h };
    }
    if (!title || !best) continue;
    const vid = (best.url.match(/TV-\d{8}-\d{4}-\d{4}/) || [])[0] || Buffer.from(best.url).toString('base64url').slice(0, 24);
    if (seen.has(vid)) continue;
    seen.add(vid);
    const poster =
      typeof cfg.posterImage === 'string'
        ? cfg.posterImage
        : cfg.posterImage?.urlL || cfg.posterImage?.urlM || cfg.posterImage?.urlS || undefined;
    const metaShare = cfg.mc?.meta && typeof cfg.mc.meta.shareURL === 'string' ? cfg.mc.meta.shareURL : '';
    // The publisher's own runtime — displayed as the same-as-site duration badge.
    const officialDuration =
      typeof cfg.mc?.meta?.durationSeconds === 'number' && cfg.mc.meta.durationSeconds > 0
        ? Math.round(cfg.mc.meta.durationSeconds)
        : undefined;
    // UNIQUE per-video link: the cross-source dedupe drops same-link items,
    // so a shared /video URL would keep only the first Mediathek item.
    const link = metaShare.startsWith('https')
      ? metaShare
      : `https://www.tagesschau.de/video#${vid}`;
    articles.push({
      id: `tsvideo_${vid}`,
      title,
      excerpt: title,
      link,
      sourceId: SOURCE_ID,
      sourceName: SOURCE_NAME,
      category: 'politics',
      publishedAt: new Date().toISOString(),
      imageUrl: poster,
      videoUrl: best.url,
      videoPoster: poster,
      videoDurationSec: officialDuration,
      isExcerpt: true,
    } as NewsArticle);
  }
  Object.assign(tsvideoDebug, { at: new Date().toISOString(), ok: true, count: articles.length, error: '', ms: Date.now() - t0 });
  return articles;
}

// ---------------------------------------------------------------------------
// Feed (homepage) — cached
// ---------------------------------------------------------------------------

let feedCache: { data: NewsArticle[]; fetchedAt: number } | null = null;

// Full tagesschau24 coverage: homepage + ticker + every section feed — the
// same sources the tagesschau24 app/site uses. Section feeds carry many
// more video entries (real full-length MP4 streams from the publisher).
const TS_FEED_PATHS = ['/homepage', '/newsticker', '/inland', '/wirtschaft', '/ausland', '/sport'];

// Mediathek cache: the /video page (763 KB) fetch is flaky when it competes
// with ~20 concurrent feed fetches on Render. It succeeds reliably in a
// quiet moment (proven by /api/debug/tsvideo), so it refreshes in the
// background and merges into the next feed build.
let tsvideoCache: { data: NewsArticle[]; fetchedAt: number } | null = null;
let tsvideoInflight = false;

export async function refreshTsvideoCache(force = false): Promise<NewsArticle[]> {
  if (tsvideoInflight) return tsvideoCache?.data || [];
  if (!force && tsvideoCache && Date.now() - tsvideoCache.fetchedAt < 10 * 60 * 1000) {
    return tsvideoCache.data;
  }
  tsvideoInflight = true;
  try {
    const v = await fetchTagesschauVideoPage();
    if (v.length > 0) {
      tsvideoCache = { data: v, fetchedAt: Date.now() };
      feedCache = null; // force the next build to merge the videos immediately
    }
    return v;
  } finally {
    tsvideoInflight = false;
  }
}

function mergeTsvideo(articles: NewsArticle[]): NewsArticle[] {
  if (!tsvideoCache) return articles;
  const seenIds = new Set(articles.map((a) => a.id));
  const merged = [...articles];
  for (const v of tsvideoCache.data) {
    if (!seenIds.has(v.id)) merged.unshift(v); // freshest broadcasts first
    seenIds.add(v.id);
  }
  return merged;
}

export async function fetchTagesschauFeed(force = false): Promise<NewsArticle[]> {
  const now = Date.now();
  if (!force && feedCache && now - feedCache.fetchedAt < CACHE_TTL_MS_FEED) return feedCache.data;
  try {
    const results = await Promise.allSettled(TS_FEED_PATHS.map((p) => tsFetchJson(p)));
    const seenSophora = new Set<string>();
    const items: any[] = [];
    for (const r of results) {
      if (r.status !== 'fulfilled') continue;
      const news = Array.isArray((r.value as any)?.news) ? (r.value as any).news : [];
      for (const it of news) {
        const key = String(it.sophoraId || it.shareURL || it.title || '');
        if (!key || seenSophora.has(key)) continue;
        seenSophora.add(key);
        items.push(it);
      }
    }
    const articles: NewsArticle[] = [];
    for (const it of items) {
      const title = stripHtml(String(it.title || ''));
      const link = String(it.shareURL || '');
      if (!title || !link.startsWith('https://www.tagesschau.de/')) continue;
      const dateIso = String(it.date || new Date().toISOString());
      const videoUrl = pickVideoUrl(it.video?.streams);
      const poster = pickImage(it.video?.teaserImage?.imageVariants || it.teaserImage?.imageVariants);
      // Teaser excerpt: firstSentence, else first content paragraph
      const firstPara =
        it.firstSentence ||
        stripHtml(
          ((it.content || []) as Array<{ value?: unknown; type?: string }>)
            .filter((b) => typeof b.value === 'string' && !b.type)
            .map((b) => String(b.value))
            .join(' ')
        ).slice(0, 460);
      articles.push({
        id: `${SOURCE_ID}_${it.sophoraId || Buffer.from(link).toString('base64url').slice(0, 20)}`,
        title,
        excerpt: firstPara || title,
        link,
        sourceId: SOURCE_ID,
        sourceName: SOURCE_NAME,
        category: mapCategory(it.ressort),
        publishedAt: dateIso,
        imageUrl: poster,
        // The video MP4 doubles as the original audio source (TTS panel).
        audioUrl: videoUrl || undefined,
        isExcerpt: true,
        cefrLevel: undefined,
        videoUrl: videoUrl || undefined,
        videoPoster: poster,
        kicker: stripHtml(String(it.topline || '')) || undefined,
      } as NewsArticle);
    }
    // Newest first, sane cap — ticker + sections together can exceed 200.
    articles.sort((a, b) => new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime());
    // Mediathek videos join the same tagesschau24 channel (full-length MP4s).
    // On the first request the background cache may still be warming — kick
    // it off and it merges into every later build (auto-refresh every 5 min).
    const finalArticles = tsvideoCache ? mergeTsvideo(articles) : articles;
    // keep the background cache fresh (10 min TTL, non-blocking)
    if (!tsvideoCache || Date.now() - tsvideoCache.fetchedAt > 10 * 60 * 1000) {
      void refreshTsvideoCache(true).catch(() => {});
    }
    feedCache = { data: finalArticles.slice(0, 110), fetchedAt: now };
    return feedCache.data;
  } catch {
    // Serve stale data rather than an empty news hub
    return feedCache?.data || [];
  }
}

// ---------------------------------------------------------------------------
// Full article detail (video URL + complete text blocks) — cached by link
// ---------------------------------------------------------------------------

const detailCache = new Map<string, { data: TsArticleDetail; fetchedAt: number }>();

/**
 * Mediathek clip links (https://www.tagesschau.de/video#TV-YYYYMMDD-…).
 * The generic HTML path MUST NOT run for these: /video is a catalog page
 * whose first embedded MP4 is whatever programme teaser (e.g. KINO) is
 * newest — matching it to every clip was the "same video everywhere" bug.
 * Instead the clip's OWN player config (cached from the /video page) gives
 * the correct MP4, poster and caption, and its full text comes from the
 * matching text article in the tagesschau JSON API feeds (title match).
 */
async function fetchTsvideoDetail(vid: string, link: string): Promise<TsArticleDetail | null> {
  const videos = await refreshTsvideoCache(false);
  const clip = videos.find((v) => v.id === `tsvideo_${vid}`) || null;
  if (!clip) return null;

  // Full text: (1) the matching TEXT article in the cached 24h feeds,
  // (2) the big /news archive endpoint (550+ items ≈ one full week),
  // (3) fall back to the clip's own description. Never borrow another
  // video's stream — the clip's OWN MP4 always wins.
  const norm = (s: string) =>
    s.toLowerCase().replace(/[„“»«"'\.\,\:\!\?\-\u2013\u2014]/g, '').replace(/\s+/g, ' ').trim();
  // Strict fuzzy title match: identical, or same first 4 words AND ≥70%
  // significant-token overlap (clip titles are often slightly shortened).
  const titleMatch = (a: string, b: string) => {
    const na = norm(a), nb = norm(b);
    if (na === nb) return true;
    const first = (s: string) => s.split(/\s+/).slice(0, 4).join(' ');
    if (first(na) !== first(nb)) return false;
    const toks = (s: string) => new Set(s.split(/\s+/).filter((t) => t.length > 3));
    const A = toks(na), B = toks(nb);
    if (!A.size || !B.size) return false;
    const hit = [...A].filter((t) => B.has(t)).length;
    return hit / Math.min(A.size, B.size) >= 0.7;
  };
  const feed = await fetchTagesschauFeed(false).catch(() => []);
  const textArticle = feed.find((a) => titleMatch(a.title, clip.title) && !a.link.includes('/video'));
  if (textArticle) {
    const textDetail = await fetchTagesschauArticleDetail(textArticle.link).catch(() => null);
    if (textDetail && textDetail.paragraphs.length > 0) {
      return {
        ...textDetail,
        videoUrl: clip.videoUrl || textDetail.videoUrl || null,
        videoPoster: clip.videoPoster || textDetail.videoPoster || null,
        mediaCaption: textDetail.mediaCaption || clip.title,
        shareUrl: link,
      };
    }
  }
  const big = await tsFetchJson('/news').catch(() => null);
  const archiveItems = Array.isArray(big?.news) ? (big!.news as TsItem[]) : [];
  const archived = archiveItems.find(
    (it) =>
      titleMatch(stripHtml(String(it.title || '')), clip.title) &&
      (it.content?.length || 0) > 0
  );
  if (archived) {
    const paragraphs: TsParagraph[] = [];
    for (const block of archived.content || []) {
      const v = typeof block.value === 'string' ? block.value : '';
      if (!v.trim()) continue;
      const isHeadline = block.type === 'headline' || /<h[1-3][\s>]/i.test(v);
      paragraphs.push({ type: isHeadline ? 'headline' : 'paragraph', text: stripHtml(v) });
    }
    if (paragraphs.length > 0) {
      return {
        kicker: stripHtml(String(archived.topline || '')),
        title: clip.title,
        dateIso: String(archived.date || clip.publishedAt),
        videoUrl: clip.videoUrl || pickVideoUrl(archived.video?.streams) || null,
        videoPoster: clip.videoPoster || pickImage(archived.video?.teaserImage?.imageVariants || archived.teaserImage?.imageVariants) || null,
        paragraphs,
        shareUrl: link,
        mediaCaption: stripHtml(String(archived.video?.alttext || '')) || clip.title,
      };
    }
  }

  // No matching text article — present the clip itself: its own MP4 plus a
  // caption paragraph. Never borrow another video's stream.
  return {
    kicker: '',
    title: clip.title,
    dateIso: clip.publishedAt,
    videoUrl: clip.videoUrl || null,
    videoPoster: clip.videoPoster || null,
    paragraphs: [
      { type: 'paragraph', text: clip.title },
      {
        type: 'paragraph',
        text: 'هذا الخبر مقطع فيديو أصلي من tagesschau24 (وسائط إذاعة ARD) — يشغَّل من الخادم بالطول الكامل، والنص الكامل يُستورد تلقائيًا عندما تنشر tagesschau صفحته النصية.',
      },
    ],
    shareUrl: link,
    mediaCaption: clip.title,
  };
}

export async function fetchTagesschauArticleDetail(link: string): Promise<TsArticleDetail | null> {
  if (!link.startsWith('https://www.tagesschau.de/')) return null;
  const now = Date.now();
  const cached = detailCache.get(link);
  if (cached && now - cached.fetchedAt < CACHE_TTL_MS_FEED) return cached.data;

  // Mediathek clip: resolve from its own player config (never generic HTML).
  const vidMatch = link.match(/\/video#(TV-\d{8}-\d{4}-\d{4})/);
  if (vidMatch) {
    const d = await fetchTsvideoDetail(vidMatch[1], link).catch(() => null);
    if (d) {
      detailCache.set(link, { data: d, fetchedAt: now });
      if (detailCache.size > 200) detailCache.delete(detailCache.keys().next().value as string);
    }
    return d;
  }

  // Resolve sophoraId: homepage cache first, else the URL slug (…-NNN.html)
  const feed = await fetchTagesschauFeed(false);
  let sophoraId = feed.find((a) => a.link === link)?.id.replace(`${SOURCE_ID}_`, '') || '';
  if (!sophoraId) {
    const slug = link.split('/').pop() || '';
    const m = slug.match(/^(.+?-\d+)\.html?$/);
    if (m) sophoraId = m[1];
  }
  if (!sophoraId) return null;

  const raw = await tsFetchJson(`/article/${encodeURIComponent(sophoraId)}`);
  const art = raw as unknown as TsItem & { news?: never };
  const title = stripHtml(String(art.title || ''));
  if (!title) return null;

  const paragraphs: TsParagraph[] = [];
  for (const block of art.content || []) {
    const v = typeof block.value === 'string' ? block.value : '';
    if (!v.trim()) continue;
    const isHeadline = block.type === 'headline' || /<h[1-3][\s>]/i.test(v);
    paragraphs.push({ type: isHeadline ? 'headline' : 'paragraph', text: stripHtml(v) });
  }

  const detail: TsArticleDetail = {
    kicker: stripHtml(String(art.topline || '')),
    title,
    dateIso: String(art.date || ''),
    videoUrl: pickVideoUrl(art.video?.streams),
    videoPoster: pickImage(art.video?.teaserImage?.imageVariants || art.teaserImage?.imageVariants) ?? null,
    paragraphs,
    shareUrl: String(art.shareURL || link),
    mediaCaption:
      stripHtml(String(art.video?.alttext || art.video?.title || '')) || undefined,
  };
  detailCache.set(link, { data: detail, fetchedAt: now });
  if (detailCache.size > 200) detailCache.delete(detailCache.keys().next().value as string);
  return detail;
}

// ---------------------------------------------------------------------------
// Router
// ---------------------------------------------------------------------------

export function createTagesschauRouter(): express.Router {
  const router = express.Router();

  router.get('/api/tagesschau/feed', async (req, res) => {
    res.setHeader('Cache-Control', 'public, max-age=300');
    try {
      const articles = await fetchTagesschauFeed(req.query.force === '1');
      res.json({ total: articles.length, articles });
    } catch (e) {
      res.status(502).json({ error: e instanceof Error ? e.message : 'tagesschau feed failed' });
    }
  });

  router.get('/api/tagesschau/article', async (req, res) => {
    res.setHeader('Cache-Control', 'public, max-age=600');
    const link = String(req.query.link || '').trim();
    if (!link.startsWith('https://www.tagesschau.de/')) {
      res.status(400).json({ error: 'رابط tagesschau غير صالح.' });
      return;
    }
    try {
      const detail = await fetchTagesschauArticleDetail(link);
      if (!detail) {
        res.status(404).json({ error: 'لم يتم العثور على المقال في خدمة tagesschau.' });
        return;
      }
      res.json(detail);
    } catch (e) {
      res.status(502).json({ error: e instanceof Error ? e.message : 'tagesschau article failed' });
    }
  });

  return router;
}
