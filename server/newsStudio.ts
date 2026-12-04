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
  const videoUrl = titleOk ? extractVideoFromHtml(html) : null;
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
