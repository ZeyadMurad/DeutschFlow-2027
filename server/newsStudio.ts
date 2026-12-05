// DeutschFlow — News Studio: multi-magazine article detail (video + full text).
//
// Opens ANY magazine article (tagesschau, DW, ZEIT, FAZ, SZ, Stern, n-tv, …)
// the same way: real video on top when the publisher embeds one (extracted
// from JSON-LD VideoObject / direct MP4 URLs in the article HTML), poster,
// media caption, and the full article text below. tagesschau keeps its
// dedicated JSON API path; every other source goes through a generic
// HTML extraction pipeline. Results are cached per link for 10 minutes.

import express from 'express';
import {
  fetchTagesschauArticleDetail,
  type TsArticleDetail,
} from './tagesschau.js';
import type { NewsArticle } from '../src/types/media.js';
import { getSpokenCaptions, stageFromClient } from './spokenCaptions.js';

const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36';
const CACHE_TTL_MS = 10 * 60 * 1000;

export interface ArticleDetail extends TsArticleDetail {
  /** Caption under the player, e.g. "Jan-Peter Bartels, ARD Berlin, …" */
  mediaCaption?: string;
  /** Source attribution line, e.g. "tagesschau, Das Erste, 28.11.2026 • 20:00 Uhr" */
  attribution?: string;
  /** Full-length video duration in seconds (ZDF ISO PT23M42S → 1422) */
  videoDuration?: number;
}

// ---------------------------------------------------------------------------
// HTML helpers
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
    .replace(/&auml;/g, 'ä')
    .replace(/&ouml;/g, 'ö')
    .replace(/&uuml;/g, 'ü')
    .replace(/&Auml;/g, 'Ä')
    .replace(/&Ouml;/g, 'Ö')
    .replace(/&Uuml;/g, 'Ü')
    .replace(/&szlig;/g, 'ß')
    .replace(/\s+/g, ' ')
    .trim();
}

function decodeEntities(s: string): string {
  return s
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&auml;/g, 'ä')
    .replace(/&ouml;/g, 'ö')
    .replace(/&uuml;/g, 'ü')
    .replace(/&szlig;/g, 'ß')
    .trim();
}

async function fetchHtml(link: string): Promise<string> {
  const res = await fetch(link, {
    headers: { 'User-Agent': UA, Accept: 'text/html' },
    signal: AbortSignal.timeout(13_000),
  });
  if (!res.ok) throw new Error(`article page ${res.status}`);
  return await res.text();
}

/** Find the best real video stream inside an article page. */
function extractVideoFromHtml(html: string): string | null {
  // 1) JSON-LD VideoObject.contentUrl (most publishers)
  const jsonLd = html.match(
    /<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/i
  );
  if (jsonLd) {
    try {
      const parsed = JSON.parse(jsonLd[1]);
      for (const node of Array.isArray(parsed) ? parsed : [parsed]) {
        const type = String(node['@type'] || '');
        const url = node.contentUrl || node.embedUrl;
        if (/video/i.test(type) && typeof url === 'string' && url.startsWith('https://')) {
          return url;
        }
      }
    } catch {
      // fall through to regex extraction
    }
  }
  // 2) og:video / twitter player stream meta
  const ogVideo = html.match(
    /<meta[^>]+property=["']og:video(?:\.secure_url)?["'][^>]+content=["']([^"']+)["']/i
  );
  if (ogVideo?.[1]?.startsWith('https://') && /\.(mp4|m3u8)/i.test(ogVideo[1])) {
    return ogVideo[1];
  }
  // 3) <video>/<source> tags
  const sourceTag = html.match(
    /<(?:video|source)[^>]+(?:src|data-src)=["'](https:\/\/[^"']+?)["']/i
  );
  if (sourceTag?.[1] && /\.(mp4|m3u8)/i.test(sourceTag[1])) {
    return sourceTag[1];
  }
  // 4) Direct progressive MP4 URLs — prefer high resolution.
  const mp4s = [...html.matchAll(/https:\/\/[^\s"'\\<>]+\.mp4[^\s"'\\<>]*/g)].map((m) => m[0]);
  const scored = mp4s
    .filter((u) => !u.includes('.smil') && !u.includes('image'))
    .map((u) => {
      let score = 0;
      if (/1920|1080/.test(u)) score += 5;
      else if (/1280|720|xl/.test(u)) score += 4;
      else if (/960|640|m\b/.test(u)) score += 3;
      else score += 1;
      if (u.includes('progressive') || u.includes('download')) score += 1;
      return { u, score };
    })
    .sort((a, b) => b.score - a.score);
  if (scored.length) return scored[0].u;
  // 5) HLS fallback
  const m3u8 = html.match(/https:\/\/[^\s"'\\<>]+\.m3u8[^\s"'\\<>]*/i);
  return m3u8?.[0] || null;
}

function extractPosterFromHtml(html: string): string | null {
  const og = html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i);
  if (og?.[1]?.startsWith('https://')) return og[1];
  return null;
}

function extractCaptionFromHtml(html: string): string | null {
  const cap = html.match(/<figcaption[^>]*>([\s\S]*?)<\/figcaption>/i);
  if (cap?.[1]) {
    const t = stripHtml(cap[1]);
    if (t.length > 15) return t.slice(0, 300);
  }
  return null;
}

function extractTitleFromHtml(html: string): string | null {
  const og = html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i);
  if (og?.[1]) return decodeEntities(og[1]);
  const t = html.match(/<title[^>]*>([^<]+)<\/title>/i);
  return t?.[1] ? decodeEntities(t[1]) : null;
}

function extractDateFromHtml(html: string): string | null {
  const meta = html.match(
    /<meta[^>]+(?:property=["']article:published_time["']|name=["']date["'])[^>]+content=["']([^"']+)["']/i
  );
  if (meta?.[1]) {
    const d = new Date(meta[1]);
    if (!Number.isNaN(d.getTime())) return d.toISOString();
  }
  const dt = html.match(/<time[^>]+datetime=["']([^"']+)["']/i);
  if (dt?.[1]) {
    const d = new Date(dt[1]);
    if (!Number.isNaN(d.getTime())) return d.toISOString();
  }
  return null;
}

/**
 * Generic full-text extraction: the largest cluster of substantial <p>
 * paragraphs inside the page (works across ZEIT/FAZ/SZ/DW/n-tv/Stern CMSs).
 */
function extractParagraphsFromHtml(html: string): Array<{ type: 'paragraph' | 'headline'; text: string }> {
  const body = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<nav[\s\S]*?<\/nav>/gi, ' ')
    .replace(/<footer[\s\S]*?<\/footer>/gi, ' ')
    .replace(/<header[\s\S]*?<\/header>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ');

  const paras: string[] = [];
  const re = /<p[^>]*>([\s\S]*?)<\/p>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(body)) !== null) {
    const t = stripHtml(m[1]);
    if (t.length < 70 || t.split(' ').length < 10) continue;
    // Hide non-article boilerplate: newsletter plugs, related-story links,
    // service notices — only real body paragraphs survive.
    if (/^(Mehr (zum|über)|Weitere (Meldungen|Nachrichten|Themen|Artikel)|Nachrichten von|Newsletter|Anzeige\b|Copyright|©|Alle Rechte|Zur Startseite|Jetzt (abonnieren|testen)|Folgen Sie|Stand:|Quelle:|Redaktion|Themenseite|Mehr Infos|Hinweis:|Diese Seite|Teilen|Kommentare|E-Mail|Drucken|Artikel merken|Feedback)/i.test(t)) continue;
    if (/(Newsletter|Abonnieren Sie|geistiges Eigentum|Urheberrecht)/i.test(t) && t.length < 220) continue;
    paras.push(t);
    if (paras.length >= 40) break;
  }
  // Drop nav/boilerplate duplicates
  const seen = new Set<string>();
  const unique = paras.filter((p) => {
    const k = p.slice(0, 80);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  return unique.slice(0, 30).map((text) => ({ type: 'paragraph' as const, text }));
}

// ---------------------------------------------------------------------------
// Detail cache + generic pipeline
// ---------------------------------------------------------------------------

const detailCache = new Map<string, { data: ArticleDetail; fetchedAt: number }>();

/** ISO-8601 duration (PT23M42S) → total seconds, for full-length ZDF-style videos. */
function extractDurationFromHtml(html: string): number | null {
  const m = html.match(/"duration"\s*:\s*"PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?"/i);
  if (!m) return null;
  const h = Number(m[1] || 0), mi = Number(m[2] || 0), s = Number(m[3] || 0);
  const total = h * 3600 + mi * 60 + s;
  return total > 0 ? total : null;
}

/**
 * Playable video pick for German broadcaster pages. ZDF's own CDN
 * (zdfheute.de/api/video/*.m3u8) serves cross-origin; the zdfvod.akamaized.net
 * masters answer 403 without the broadcaster's Referer — a player on such a
 * master always errors, so honest text-only beats a broken player.
 */
function pickPlayableVideo(html: string): string | null {
  const own = html.match(
    /https:\/\/(?:www\.)?zdfheute\.de\/api\/video\/[^\s"'\\<>]+\.m3u8[^\s"'\\<>]*/i
  );
  if (own) return own[0];
  const generic = extractVideoFromHtml(html);
  if (generic && /akamaized\.net/i.test(generic)) return null;
  return generic;
}

async function genericArticleDetail(
  link: string,
  expectTitle?: string
): Promise<ArticleDetail | null> {
  const html = await fetchHtml(link);
  const title = extractTitleFromHtml(html);
  if (!title) return null;
  // Publisher pages often embed a PROMOTIONAL player (newest programme
  // teaser, other stories' videos). Only trust a stream when the page is
  // really about the requested article: ≥45% title-token overlap.
  let titleOk = true;
  if (expectTitle) {
    const toks = (s: string) =>
      s.toLowerCase().replace(/[^a-zäöüß\s]/gi, ' ').split(/\s+/).filter((t) => t.length > 3);
    const a = new Set(toks(expectTitle));
    const b = toks(title);
    const hit = b.filter((t) => a.has(t)).length;
    titleOk = b.length > 0 && hit / Math.max(1, a.size) >= 0.45;
  }
  const videoUrl = titleOk ? pickPlayableVideo(html) : null;
  const paragraphs = extractParagraphsFromHtml(html);
  if (!videoUrl && paragraphs.length === 0) return null;
  const caption = extractCaptionFromHtml(html);
  return {
    kicker: '',
    title,
    dateIso: extractDateFromHtml(html) || '',
    videoUrl,
    videoPoster: titleOk ? extractPosterFromHtml(html) : null,
    paragraphs,
    shareUrl: link,
    mediaCaption: caption || undefined,
    videoDuration: extractDurationFromHtml(html) || undefined,
    attribution: undefined,
  };
}

export async function fetchArticleDetail(
  link: string,
  expectTitle?: string
): Promise<ArticleDetail | null> {
  if (!/^https:\/\//.test(link)) return null;
  const now = Date.now();
  const cached = detailCache.get(link);
  if (cached && now - cached.fetchedAt < CACHE_TTL_MS) return cached.data;

  let detail: ArticleDetail | null = null;
  if (link.includes('tagesschau.de/')) {
    const ts = await fetchTagesschauArticleDetail(link).catch(() => null);
    if (ts) detail = { ...ts };
    // Catalog-page links (…/video#TV-…) resolve ONLY through the tagesschau
    // API path above — the generic HTML extractor would grab whatever
    // programme teaser happens to be newest on the /video page (the
    // "same video everywhere" bug).
  }
  if (!detail && !link.includes('/video#')) {
    detail = await genericArticleDetail(link, expectTitle).catch(() => null);
  }
  if (detail) {
    detailCache.set(link, { data: detail, fetchedAt: now });
    if (detailCache.size > 300) detailCache.delete(detailCache.keys().next().value as string);
  }
  return detail;
}

// ---------------------------------------------------------------------------
// Router
// ---------------------------------------------------------------------------

export function createNewsStudioRouter(): express.Router {
  const router = express.Router();

  // Speech-synchronized CC cues: the client polls this while the CC layer is
  // active; the server reports processing/queued/ready/unavailable honestly
  // and cues carry the timing of the ACTUALLY SPOKEN narration (ASR output).
  router.get('/api/news/spoken-cues', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const video = String(req.query.u || '').trim();
    if (!video) {
      res.status(400).json({ status: 'unavailable', reason: 'رابط الفيديو مطلوب.' });
      return;
    }
    res.json(getSpokenCaptions(video));
  });

  // Client-staged media: ARD/tagesschau CDNs block datacenter IPs, but the
  // reader's device downloads the clip fine (CORS is open there) and hands
  // the bytes over for the same server-side ASR pipeline.
  router.post(
    '/api/news/spoken-cues/stage',
    express.raw({ type: '*/*', limit: '48mb' }),
    (req, res) => {
      res.setHeader('Cache-Control', 'no-store');
      const video = String(req.query.u || '').trim();
      if (!video || !Buffer.isBuffer(req.body)) {
        res.status(400).json({ status: 'unavailable', reason: 'بيانات المقطع مطلوبة.' });
        return;
      }
      res.json(stageFromClient(video, req.body as Buffer));
    }
  );

  router.get('/api/news/article-detail', async (req, res) => {
    res.setHeader('Cache-Control', 'public, max-age=600');
    const link = String(req.query.link || '').trim();
    const expectTitle = String(req.query.t || '').trim() || undefined;
    if (!/^https:\/\//.test(link)) {
      res.status(400).json({ error: 'رابط المقال غير صالح.' });
      return;
    }
    try {
      const detail = await fetchArticleDetail(link, expectTitle);
      if (!detail) {
        res.status(404).json({ error: 'لا يتوفر نص كامل لهذا المقال.' });
        return;
      }
      res.json(detail);
    } catch (e) {
      res.status(502).json({ error: e instanceof Error ? e.message : 'article detail failed' });
    }
  });

  return router;
}

// ---------------------------------------------------------------------------
// Import-time publisher video resolution (studio list coverage)
// ---------------------------------------------------------------------------

/**
 * Exact full-length duration of an HLS clip: the sum of #EXTINF segments of
 * the media playlist (or of the first variant of a master playlist). This is
 * the publisher's own video length — the same number their site displays.
 */
export async function hlsDurationSec(url: string): Promise<number | null> {
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': UA, Accept: '*/*' },
      signal: AbortSignal.timeout(9_000),
    });
    if (!res.ok) return null;
    const txt = await res.text();
    let sum = 0;
    for (const m of txt.matchAll(/#EXTINF:([\d.]+)/g)) sum += parseFloat(m[1]);
    if (sum > 0) return Math.round(sum);
    // Master manifest → follow the first variant playlist.
    const variant = txt.match(/#EXT-X-STREAM-INF[^\r\n]*\r?\n([^\r\n#]+)/);
    if (variant?.[1]) {
      const vUrl = new URL(variant[1].trim(), url);
      const inner = await fetch(vUrl.href, {
        headers: { 'User-Agent': UA, Accept: '*/*' },
        signal: AbortSignal.timeout(9_000),
      });
      if (inner.ok) {
        let innerSum = 0;
        for (const m of (await inner.text()).matchAll(/#EXTINF:([\d.]+)/g)) innerSum += parseFloat(m[1]);
        return innerSum > 0 ? Math.round(innerSum) : null;
      }
    }
    return null;
  } catch {
    return null;
  }
}

interface ZdfPageVideo {
  videoUrl: string;
  poster: string | null;
  durationSec: number | null;
}

// Persistent across /api/news rebuilds: the article arrays are rebuilt from
// feed caches, but resolved ZDF page results are reused for a full hour.
const zdfPageCache = new Map<string, { data: ZdfPageVideo | null; at: number }>();
const ZDF_PAGE_TTL_MS = 60 * 60 * 1000;

async function resolveZdfPageVideo(link: string, expectTitle: string): Promise<ZdfPageVideo | null> {
  const html = await fetchHtml(link);
  const title = extractTitleFromHtml(html);
  if (!title) return null;
  // Same guard as the reader: a ZDF page is trusted only when it is really
  // about the requested article (≥45% title-token overlap) — never attach a
  // programme teaser from another story.
  const toks = (s: string) =>
    s.toLowerCase().replace(/[^a-zäöüß\s]/gi, ' ').split(/\s+/).filter((t) => t.length > 3);
  const a = new Set(toks(expectTitle));
  const b = toks(title);
  const hit = b.filter((t) => a.has(t)).length;
  if (a.size === 0 || b.length === 0 || hit / Math.max(1, a.size) < 0.45) return null;
  const videoUrl = pickPlayableVideo(html);
  if (!videoUrl) return null;
  let durationSec = extractDurationFromHtml(html);
  if (!durationSec && /\.m3u8(\?|$)/i.test(videoUrl)) {
    durationSec = await hlsDurationSec(videoUrl);
  }
  return { videoUrl, poster: extractPosterFromHtml(html), durationSec };
}

/**
 * Studio list coverage: publishers like ZDF heute do not ship video URLs in
 * their RSS. For the newest still-unresolved articles (bounded per pass so a
 * cold start stays fast), fetch the article page once, verify it matches the
 * headline, and attach the page's own full-length HLS stream + duration +
 * poster. Results persist in zdfPageCache, so periodic /api/news rebuilds
 * resolve new arrivals only.
 */
export async function resolvePublisherVideos(articles: NewsArticle[], maxPerPass = 16): Promise<void> {
  const now = Date.now();
  const candidates: NewsArticle[] = [];
  for (const art of articles) {
    if (art.videoUrl || art.sourceId !== 'zdfheute') continue;
    if (!/^https:\/\/www\.zdfheute\.de\/(artikel|panorama|politik|wirtschaft|wissen|gesundheit)\//.test(art.link)) continue;
    candidates.push(art);
    if (candidates.length >= maxPerPass) break;
  }
  if (candidates.length === 0) return;

  let inflight = 0;
  const results = new Map<string, ZdfPageVideo | null>();
  const queue = candidates.map((art) => ({ art, key: art.link.split('?')[0] }));
  const run = async (job: { art: NewsArticle; key: string }): Promise<void> => {
    const cached = zdfPageCache.get(job.key);
    if (cached && now - cached.at < ZDF_PAGE_TTL_MS) {
      results.set(job.key, cached.data);
      return;
    }
    while (inflight >= 4) {
      await new Promise((r) => setTimeout(r, 150));
    }
    inflight++;
    try {
      const data = await resolveZdfPageVideo(job.art.link, job.art.title);
      results.set(job.key, data);
      zdfPageCache.set(job.key, { data, at: Date.now() });
      if (zdfPageCache.size > 500) zdfPageCache.delete(zdfPageCache.keys().next().value as string);
    } catch {
      results.set(job.key, null);
      zdfPageCache.set(job.key, { data: null, at: Date.now() });
    } finally {
      inflight--;
    }
  };
  await Promise.all(queue.map(run));

  for (const job of queue) {
    const v = results.get(job.key);
    if (!v) continue;
    job.art.videoUrl = v.videoUrl;
    if (v.poster) job.art.videoPoster = v.poster;
    if (v.durationSec) job.art.videoDurationSec = v.durationSec;
  }
}
