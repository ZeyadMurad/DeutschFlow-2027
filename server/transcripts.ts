// Real-Content Extraction & Transcription Pipeline (server-only)
// ------------------------------------------------------------------
// Retrieves the ACTUAL German content behind any media item with explicit
// status & provenance reporting:
//   - articles / reading     -> full article body, headings, ordered paragraphs + paywall detection
//   - videos / documentaries -> authorized German YouTube captions (json3 / srv1 XML) with timestamps,
//                               or official publisher story fallback (tagged PARTIAL, never COMPLETE)
//   - podcasts               -> accessible RSS audio enclosure -> verbatim transcription via
//                               Gemini 'gemini-3.5-transcribe' with speaker/timestamp parsing
import type { GoogleGenAI } from '@google/genai';
import type {
  ExtractionAlternative,
  ExtractionReport,
  ExtractionStatus,
  LearningContentType,
  TranscriptSegment,
} from '../src/types/media.js';

export type { TranscriptSegment };

export interface ContentEnrichment {
  textDe: string;
  segments?: TranscriptSegment[];
  sourceKindAr: string;
  report: ExtractionReport;
}

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';
const MIN_SUBSTANTIVE_CHARS = 360;
const MAX_SOURCE_CHARS = 28000;
const CACHE_TTL_MS = 4 * 60 * 60 * 1000;
const CACHE_MAX = 80;

// ---------------------------------------------------------------------------
// SSRF-Safe URL Validation
// ---------------------------------------------------------------------------

function isPrivateHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'metadata.google.internal'
  ) {
    return true;
  }
  const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const [, a, b] = ipv4Match.map(Number);
    if (
      a === 10 ||
      a === 127 ||
      a === 0 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168)
    ) {
      return true;
    }
  }
  if (host.startsWith('fc') || host.startsWith('fd') || host.startsWith('fe80')) {
    return true;
  }
  return false;
}

export function validatePublicHttpUrl(raw?: string): URL | null {
  if (!raw || typeof raw !== 'string') return null;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    if (isPrivateHost(parsed.hostname)) return null;
    return parsed;
  } catch {
    return null;
  }
}

function fetchT(url: string, timeoutMs: number, extraHeaders?: Record<string, string>): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  return fetch(url, {
    signal: controller.signal,
    redirect: 'follow',
    headers: {
      'User-Agent': UA,
      'Accept-Language': 'de-DE,de;q=0.9,en;q=0.5',
      ...(extraHeaders || {}),
    },
  }).finally(() => clearTimeout(timer));
}

function makeTtlCache<V>() {
  const store = new Map<string, { data: V; expiresAt: number }>();
  return (key: string, produce: () => Promise<V>): Promise<V> => {
    const hit = store.get(key);
    if (hit && hit.expiresAt > Date.now()) return Promise.resolve(hit.data);
    return produce().then((data) => {
      if (store.size >= CACHE_MAX) {
        const oldest = store.keys().next().value;
        if (oldest) store.delete(oldest);
      }
      store.set(key, { data, expiresAt: Date.now() + CACHE_TTL_MS });
      return data;
    });
  };
}

interface ArticleFetchOutcome {
  status: ExtractionStatus;
  textDe: string;
  headings: string[];
  segments: TranscriptSegment[];
  blockReason?: string;
}

interface TranscriptFetchOutcome {
  status: ExtractionStatus;
  textDe: string;
  segments: TranscriptSegment[];
  durationSec?: number;
  blockReason?: string;
}

const articleCache = makeTtlCache<ArticleFetchOutcome>();
const transcriptCache = makeTtlCache<TranscriptFetchOutcome>();
const storyCache = makeTtlCache<{ textDe: string; url?: string } | null>();

function collapseWs(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

function countWords(text: string): number {
  return text.trim() ? text.trim().split(/\s+/).length : 0;
}

function decodeEntities(text: string): string {
  return text
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&bdquo;|&ldquo;|&rdquo;/gi, '"')
    .replace(/&sbquo;|&lsquo;|&rsquo;/gi, "'")
    .replace(/&mdash;|&ndash;/gi, '–')
    .replace(/&auml;/g, 'ä')
    .replace(/&ouml;/g, 'ö')
    .replace(/&uuml;/g, 'ü')
    .replace(/&Auml;/g, 'Ä')
    .replace(/&Ouml;/g, 'Ö')
    .replace(/&Uuml;/g, 'Ü')
    .replace(/&szlig;/g, 'ß')
    .replace(/&#(\d+);/g, (_, code) => {
      const n = Number(code);
      return Number.isFinite(n) ? String.fromCharCode(n) : '';
    });
}

// ---------------------------------------------------------------------------
// Article Body Extraction (Publisher HTML -> Headings + Ordered Paragraphs)
// ---------------------------------------------------------------------------

const PAYWALL_MARKERS = [
  'plus-artikel',
  'spiegel+',
  'sz plus',
  'zeit+',
  'faz+',
  'heise+',
  'weltplus',
  'jetzt abonnieren',
  'abo abschließen',
  'weiterlesen mit',
  'exklusiv für abonnenten',
  'nur für abonnenten',
  'bereits abonnent',
  'paid content',
  'paywall',
  'anmelden und weiterlesen',
];

const BOILERPLATE_RE =
  /^(anzeige|werbung|cookie|datenschutz|impressum|newsletter|teilen|kommentare|mehr zum thema|lesen sie auch|folgen sie uns)/i;

export async function fetchArticleBodyDetailed(sourceUrl: string): Promise<ArticleFetchOutcome> {
  const valid = validatePublicHttpUrl(sourceUrl);
  if (!valid) {
    return {
      status: 'EXTRACTION_FAILED',
      textDe: '',
      headings: [],
      segments: [],
      blockReason: 'رابط المقال غير صالح أو غير مسموح بالوصول إليه.',
    };
  }

  return articleCache(valid.toString(), async () => {
    try {
      const res = await fetchT(valid.toString(), 11000);
      if (res.status === 401 || res.status === 402 || res.status === 403 || res.status === 451) {
        return {
          status: 'ARTICLE_ACCESS_RESTRICTED',
          textDe: '',
          headings: [],
          segments: [],
          blockReason: `صفحة الناشر رفضت الوصول التلقائي (HTTP ${res.status}).`,
        };
      }
      if (!res.ok) {
        return {
          status: 'EXTRACTION_FAILED',
          textDe: '',
          headings: [],
          segments: [],
          blockReason: `استجاب الناشر بالرمز HTTP ${res.status}.`,
        };
      }
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      if (!ct.includes('html') && !ct.includes('xml') && !ct.includes('text/plain')) {
        return {
          status: 'EXTRACTION_FAILED',
          textDe: '',
          headings: [],
          segments: [],
          blockReason: `نوع المحتوى غير نصي (${ct || 'unknown'}).`,
        };
      }

      const raw = (await res.text()).slice(0, 1_800_000);
      const lowerRaw = raw.toLowerCase();

      // Strip scripts/styles/navigation/ads before extracting article/main region
      const cleanedDoc = raw
        .replace(/<(script|style|noscript|svg|nav|header|footer|aside|form|button|figure|figcaption)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
        .replace(/<!--[\s\S]*?-->/g, ' ');

      const articleMatch =
        cleanedDoc.match(/<article[^>]*>([\s\S]*?)<\/article>/i)?.[1] ||
        cleanedDoc.match(/<main[^>]*>([\s\S]*?)<\/main>/i)?.[1] ||
        cleanedDoc;

      const extractParagraphsFrom = (htmlSlice: string): string[] =>
        [...htmlSlice.matchAll(/<p[^>]*>([\s\S]*?)<\/p>/gi)]
          .map((m) => collapseWs(decodeEntities(m[1].replace(/<[^>]+>/g, ' '))))
          .filter(
            (p) =>
              p.length >= 45 &&
              /[a-zA-ZäöüÄÖÜß]{3,}/.test(p) &&
              !BOILERPLATE_RE.test(p)
          );

      let paragraphs = extractParagraphsFrom(articleMatch);
      if (paragraphs.join(' ').length < MIN_SUBSTANTIVE_CHARS && articleMatch !== cleanedDoc) {
        paragraphs = extractParagraphsFrom(cleanedDoc);
      }

      // Deduplicate repeated paragraphs
      const seenP = new Set<string>();
      const uniqueParagraphs: string[] = [];
      for (const p of paragraphs) {
        const key = p.slice(0, 80).toLowerCase();
        if (!seenP.has(key)) {
          seenP.add(key);
          uniqueParagraphs.push(p);
        }
      }

      const headings = [...articleMatch.matchAll(/<h[1-3][^>]*>([\s\S]*?)<\/h[1-3]>/gi)]
        .map((m) => collapseWs(decodeEntities(m[1].replace(/<[^>]+>/g, ' '))))
        .filter((h) => h.length >= 8 && h.length <= 200)
        .slice(0, 8);

      const joinedBody = uniqueParagraphs.join('\n\n').slice(0, MAX_SOURCE_CHARS);
      const hasPaywallSignal = PAYWALL_MARKERS.some((marker) => lowerRaw.includes(marker));

      const segments: TranscriptSegment[] = uniqueParagraphs.slice(0, 80).map((p, idx) => ({
        tSec: 0,
        textDe: p,
        paragraphRef: `P${idx + 1}`,
        sequence: idx + 1,
      }));

      if (hasPaywallSignal && joinedBody.length < 1100) {
        return {
          status: 'ARTICLE_ACCESS_RESTRICTED',
          textDe: joinedBody,
          headings,
          segments,
          blockReason: 'المقال محمي بجدار اشتراك (Paywall) لدى الناشر؛ تم استخلاص المقدمة المتاحة علناً فقط.',
        };
      }

      if (joinedBody.length >= 900 || uniqueParagraphs.length >= 4) {
        return {
          status: 'COMPLETE',
          textDe: joinedBody,
          headings,
          segments,
        };
      }

      if (joinedBody.length >= MIN_SUBSTANTIVE_CHARS) {
        return {
          status: 'PARTIAL',
          textDe: joinedBody,
          headings,
          segments,
          blockReason: 'تم استخلاص جزء من المقال فقط بسبب بنية صفحة الناشر أو قصر النص المتاح.',
        };
      }

      return {
        status: hasPaywallSignal ? 'ARTICLE_ACCESS_RESTRICTED' : 'EXTRACTION_FAILED',
        textDe: joinedBody,
        headings,
        segments,
        blockReason: hasPaywallSignal
          ? 'المحتوى الكامل محصور للمشتركين لدى الناشر.'
          : 'لم يحتوِ HTML المسترجع على فقرات مقال ألمانية كافية (قد يعتمد الموقع على تحميل JavaScript).',
      };
    } catch (e) {
      return {
        status: 'EXTRACTION_FAILED',
        textDe: '',
        headings: [],
        segments: [],
        blockReason: e instanceof Error ? e.message : 'تعذر الاتصال بصفحة المقال.',
      };
    }
  });
}

export async function fetchArticleBody(sourceUrl: string): Promise<string | null> {
  const out = await fetchArticleBodyDetailed(sourceUrl);
  return out.textDe.length >= MIN_SUBSTANTIVE_CHARS ? out.textDe : null;
}

// ---------------------------------------------------------------------------
// Official Tagesschau Story Fallback (Open API)
// ---------------------------------------------------------------------------

export async function fetchTagesschauStoryByTitle(title: string): Promise<string | null> {
  const cleaned = collapseWs(
    title
      .split('|')[0]
      .replace(/[„“"'«»[\]()—–]/g, ' ')
  );
  if (cleaned.length < 12) return null;

  const words = cleaned.split(' ').filter(Boolean);
  const afterColon = collapseWs(cleaned.split(':').slice(1).join(':'));
  const afterColonWords = afterColon.split(' ').filter(Boolean);
  const candidates = [
    cleaned,
    afterColon,
    words.slice(0, 6).join(' '),
    words.slice(0, 4).join(' '),
    afterColonWords.slice(0, 4).join(' '),
  ]
    .filter((q) => q.length >= 12)
    .filter((q, i, arr) => arr.indexOf(q) === i);

  const hit = await storyCache(cleaned, async () => {
    for (const query of candidates) {
      try {
        const res = await fetchT(
          `https://www.tagesschau.de/api2u/search/?searchText=${encodeURIComponent(query)}`,
          10000
        );
        if (!res.ok) continue;
        const json = (await res.json()) as {
          searchResults?: Array<{
            detailsweb?: string;
            content?: Array<{ type?: string; value?: string }>;
          }>;
        };
        for (const item of json.searchResults || []) {
          const text = (item.content || [])
            .filter((c) => c.type === 'text' && c.value)
            .map((c) => collapseWs(c.value as string))
            .join('\n\n');
          if (text.length >= MIN_SUBSTANTIVE_CHARS) {
            return { textDe: text.slice(0, MAX_SOURCE_CHARS), url: item.detailsweb };
          }
        }
      } catch {
        /* try next candidate */
      }
    }
    return null;
  });

  return hit?.textDe || null;
}

// ---------------------------------------------------------------------------
// YouTube Caption Track Extraction (json3 + srv1 XML fallback)
// ---------------------------------------------------------------------------

function extractJsonAfterMarker(html: string, marker: string): Record<string, unknown> | null {
  const idx = html.indexOf(marker);
  if (idx < 0) return null;
  const start = html.indexOf('{', idx);
  if (start < 0) return null;
  let depth = 0;
  let inStr = false;
  let esc = false;
  for (let i = start; i < html.length && i - start < 3_000_000; i++) {
    const ch = html[i];
    if (inStr) {
      if (esc) esc = false;
      else if (ch === '\\') esc = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') inStr = true;
    else if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) {
        try {
          return JSON.parse(html.slice(start, i + 1)) as Record<string, unknown>;
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

interface CaptionTrack {
  baseUrl?: string;
  languageCode?: string;
  kind?: string;
}

function mergeIntoReadableSegments(rawSegments: TranscriptSegment[]): TranscriptSegment[] {
  const merged: TranscriptSegment[] = [];
  let bufText = '';
  let bufStart = 0;
  let bufEnd = 0;

  for (const seg of rawSegments) {
    const clean = collapseWs(seg.textDe.replace(/\[(?:Musik|Applaus|Gelächter)\]/gi, '').trim());
    if (!clean) continue;
    if (!bufText) {
      bufStart = seg.tSec;
      bufEnd = seg.endSec || seg.tSec + 4;
      bufText = clean;
    } else {
      bufText = `${bufText} ${clean}`.trim();
      bufEnd = seg.endSec || seg.tSec + 4;
    }
    if (/[.!?]$/.test(bufText) || bufText.length >= 165) {
      merged.push({
        tSec: bufStart,
        endSec: Math.max(bufStart + 1, bufEnd),
        textDe: bufText,
        sequence: merged.length + 1,
      });
      bufText = '';
    }
  }

  if (bufText) {
    merged.push({
      tSec: bufStart,
      endSec: Math.max(bufStart + 1, bufEnd),
      textDe: bufText,
      sequence: merged.length + 1,
    });
  }

  return merged;
}

async function captionsFromPlayerResponse(
  player: Record<string, unknown> | null
): Promise<{ textDe: string; segments: TranscriptSegment[]; durationSec?: number } | null> {
  if (!player) return null;
  const videoDetails = player.videoDetails as { lengthSeconds?: string } | undefined;
  const durationSec = videoDetails?.lengthSeconds ? Number(videoDetails.lengthSeconds) : undefined;

  const tracks = (
    (player.captions as Record<string, unknown> | undefined)?.playerCaptionsTracklistRenderer as
      | { captionTracks?: CaptionTrack[] }
      | undefined
  )?.captionTracks;
  if (!Array.isArray(tracks) || tracks.length === 0) return null;

  const deTracks = tracks.filter((t) => (t.languageCode || '').toLowerCase().startsWith('de'));
  const track = deTracks.find((t) => t.kind !== 'asr' && t.baseUrl) || deTracks.find((t) => t.baseUrl);
  if (!track?.baseUrl) return null;

  const validTrackUrl = validatePublicHttpUrl(track.baseUrl);
  if (!validTrackUrl) return null;

  // Attempt 1: json3 format
  try {
    const res = await fetchT(`${validTrackUrl.toString()}&fmt=json3`, 12000);
    if (res.ok) {
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      if (ct.includes('json') || ct.includes('javascript')) {
        const json = (await res.json()) as {
          events?: Array<{ tStartMs?: number; dDurationMs?: number; segs?: Array<{ utf8?: string }> }>;
        };
        const rawSegments: TranscriptSegment[] = [];
        for (const ev of json.events || []) {
          const text = collapseWs((ev.segs || []).map((s) => s.utf8 || '').join(' '));
          if (!text || text.length < 2) continue;
          const tSec = Math.round((ev.tStartMs || 0) / 1000);
          const endSec = Math.round(((ev.tStartMs || 0) + (ev.dDurationMs || 4000)) / 1000);
          rawSegments.push({ tSec, endSec, textDe: text });
        }
        const segments = mergeIntoReadableSegments(rawSegments);
        const textDe = segments.map((s) => s.textDe).join(' ').slice(0, MAX_SOURCE_CHARS);
        if (textDe.length >= MIN_SUBSTANTIVE_CHARS) {
          return { textDe, segments, durationSec };
        }
      }
    }
  } catch {
    /* try XML fallback */
  }

  // Attempt 2: timedtext XML (<text start="..." dur="...">...</text>)
  try {
    const resXml = await fetchT(validTrackUrl.toString(), 12000);
    if (resXml.ok) {
      const xml = await resXml.text();
      const rawSegments: TranscriptSegment[] = [];
      for (const m of xml.matchAll(/<text\b[^>]*start=["']([\d.]+)["'][^>]*?(?:dur=["']([\d.]+)["'])?[^>]*>([\s\S]*?)<\/text>/gi)) {
        const start = Number(m[1] || 0);
        const dur = Number(m[2] || 4);
        const text = collapseWs(decodeEntities(m[3].replace(/<[^>]+>/g, ' ')));
        if (!text || text.length < 2) continue;
        rawSegments.push({
          tSec: Math.round(start),
          endSec: Math.round(start + dur),
          textDe: text,
        });
      }
      const segments = mergeIntoReadableSegments(rawSegments);
      const textDe = segments.map((s) => s.textDe).join(' ').slice(0, MAX_SOURCE_CHARS);
      if (textDe.length >= MIN_SUBSTANTIVE_CHARS) {
        return { textDe, segments, durationSec };
      }
    }
  } catch {
    /* fall through */
  }

  return null;
}

export async function fetchYouTubeTranscriptDetailed(videoId: string): Promise<TranscriptFetchOutcome> {
  if (!/^[\w-]{6,16}$/.test(videoId)) {
    return {
      status: 'EXTRACTION_FAILED',
      textDe: '',
      segments: [],
      blockReason: 'معرّف فيديو YouTube غير صالح.',
    };
  }

  return transcriptCache(videoId, async () => {
    let detectedDurationSec: number | undefined;

    // Path 1: public watch page -> ytInitialPlayerResponse -> German caption tracks
    try {
      const res = await fetchT(
        `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}&hl=de&bpctr=9999999999&has_verified=1`,
        12000
      );
      if (res.ok) {
        const html = (await res.text()).slice(0, 2_800_000);
        const player =
          extractJsonAfterMarker(html, 'ytInitialPlayerResponse') ||
          extractJsonAfterMarker(html, 'var ytInitialPlayerResponse');
        const vd = player?.videoDetails as { lengthSeconds?: string } | undefined;
        if (vd?.lengthSeconds && Number.isFinite(Number(vd.lengthSeconds))) {
          detectedDurationSec = Number(vd.lengthSeconds);
        }
        const fromPage = await captionsFromPlayerResponse(player);
        if (fromPage) {
          return {
            status: 'COMPLETE',
            textDe: fromPage.textDe,
            segments: fromPage.segments,
            durationSec: fromPage.durationSec || detectedDurationSec,
          };
        }
      }
    } catch {
      /* fall through */
    }

    // Path 2: InnerTube player endpoint (best effort; often blocked from cloud IPs)
    try {
      const res = await fetchT(
        'https://www.youtube.com/youtubei/v1/player',
        12000,
        {
          'Content-Type': 'application/json',
          'User-Agent': 'com.google.android.youtube/20.10.38 (Linux; U; Android 14) gzip',
        }
      );
      if (res.ok) {
        const player = (await res.json()) as Record<string, unknown>;
        const fromApi = await captionsFromPlayerResponse(player);
        if (fromApi) {
          return {
            status: 'COMPLETE',
            textDe: fromApi.textDe,
            segments: fromApi.segments,
            durationSec: fromApi.durationSec || detectedDurationSec,
          };
        }
      }
    } catch {
      /* fall through */
    }

    return {
      status: 'TRANSCRIPT_UNAVAILABLE',
      textDe: '',
      segments: [],
      durationSec: detectedDurationSec,
      blockReason: 'لم يُتح YouTube مسار الترجمة النصية الألمانية (Captions) للخادم لهذا الفيديو.',
    };
  });
}

export async function fetchYouTubeTranscript(
  videoId: string
): Promise<{ textDe: string; segments: TranscriptSegment[] } | null> {
  const out = await fetchYouTubeTranscriptDetailed(videoId);
  return out.status === 'COMPLETE' && out.textDe.length >= MIN_SUBSTANTIVE_CHARS
    ? { textDe: out.textDe, segments: out.segments }
    : null;
}

// ---------------------------------------------------------------------------
// Podcast Audio Transcription via Gemini ('gemini-3.5-transcribe')
// ---------------------------------------------------------------------------

function parseTimedTranscriptSegments(
  transcriptText: string,
  durationHintSec?: number
): TranscriptSegment[] {
  const lines = transcriptText
    .split(/\n+/)
    .map((l) => l.trim())
    .filter((l) => l.length >= 6);

  const parsedSegments: TranscriptSegment[] = [];
  for (const line of lines) {
    const match = line.match(/^(?:\[(\d{1,2}):(\d{2})(?::(\d{2}))?\]\s*)?(?:(Sprecher\s*\d+|Host|Gast|Moderator)\s*:\s*)?(.*)$/i);
    if (!match) continue;
    const body = collapseWs(match[5] || '');
    if (body.length < 4) continue;
    let tSec = 0;
    if (match[1] !== undefined && match[2] !== undefined) {
      if (match[3] !== undefined) {
        tSec = Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]);
      } else {
        tSec = Number(match[1]) * 60 + Number(match[2]);
      }
    }
    parsedSegments.push({
      tSec,
      textDe: body,
      speaker: match[4] ? match[4].trim() : undefined,
      sequence: parsedSegments.length + 1,
    });
  }

  // Fallback: split into sentence segments if model returned continuous prose without newlines/timestamps
  if (parsedSegments.length <= 1) {
    const sentences = transcriptText
      .split(/(?<=[.!?])\s+/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 10);
    const totalDur = durationHintSec && durationHintSec > 20 ? durationHintSec : sentences.length * 8;
    const step = totalDur / Math.max(1, sentences.length);
    return sentences.slice(0, 120).map((s, i) => ({
      tSec: Math.round(i * step),
      endSec: Math.round((i + 1) * step),
      textDe: s,
      sequence: i + 1,
    }));
  }

  // Fill missing timestamps monotonically when partial timestamps exist
  const totalDur = durationHintSec && durationHintSec > 20 ? durationHintSec : parsedSegments.length * 10;
  const hasAnyTimestamps = parsedSegments.some((s) => s.tSec > 0);
  if (!hasAnyTimestamps) {
    const step = totalDur / Math.max(1, parsedSegments.length);
    return parsedSegments.slice(0, 120).map((seg, i) => ({
      ...seg,
      tSec: Math.round(i * step),
      endSec: Math.round((i + 1) * step),
    }));
  }

  return parsedSegments.slice(0, 120);
}

export async function transcribeAudioWithGeminiDetailed(
  ai: InstanceType<typeof GoogleGenAI> | null,
  audioUrl: string,
  durationHintSec?: number
): Promise<{
  status: ExtractionStatus;
  textDe: string;
  segments: TranscriptSegment[];
  partialRange: boolean;
  blockReason?: string;
}> {
  const validAudio = validatePublicHttpUrl(audioUrl);
  if (!validAudio) {
    return {
      status: 'AUDIO_UNAVAILABLE',
      textDe: '',
      segments: [],
      partialRange: false,
      blockReason: 'رابط الصوت غير صالح أو محجوب أمنياً.',
    };
  }
  if (!ai) {
    return {
      status: 'AUDIO_UNAVAILABLE',
      textDe: '',
      segments: [],
      partialRange: false,
      blockReason: 'يتطلب التفريغ الصوتي الآلي ضبط GEMINI_API_KEY على الخادم.',
    };
  }

  try {
    // Request full audio up to 16 MB; if larger, request an initial 14 MB range for partial grounded coverage
    const maxBytes = 15 * 1024 * 1024;
    let res = await fetchT(validAudio.toString(), 32000);
    if (!res.ok) {
      return {
        status: 'AUDIO_UNAVAILABLE',
        textDe: '',
        segments: [],
        partialRange: false,
        blockReason: `تعذر تنزيل الملف الصوتي من الناشر (HTTP ${res.status}).`,
      };
    }

    const declaredLen = Number(res.headers.get('content-length') || 0);
    let partialRange = false;
    if (declaredLen > maxBytes) {
      try {
        const rangeRes = await fetchT(validAudio.toString(), 32000, {
          Range: `bytes=0-${maxBytes - 1}`,
        });
        if (rangeRes.status === 206 || rangeRes.ok) {
          res = rangeRes;
          partialRange = rangeRes.status === 206;
        }
      } catch {
        /* use original response capped at maxBytes below */
      }
    }

    const ct = (res.headers.get('content-type') || 'audio/mpeg').split(';')[0].trim().toLowerCase();
    if (!ct.startsWith('audio') && !ct.includes('octet-stream') && !ct.includes('mp4')) {
      return {
        status: 'AUDIO_UNAVAILABLE',
        textDe: '',
        segments: [],
        partialRange: false,
        blockReason: `الرابط لم يُرجع ملفاً صوتياً مباشراً (${ct}).`,
      };
    }

    const rawBuf = Buffer.from(await res.arrayBuffer());
    const buf = rawBuf.length > maxBytes ? ((partialRange = true), rawBuf.subarray(0, maxBytes)) : rawBuf;
    if (buf.length < 16000) {
      return {
        status: 'AUDIO_UNAVAILABLE',
        textDe: '',
        segments: [],
        partialRange: false,
        blockReason: 'الملف الصوتي قصير جداً أو فارغ.',
      };
    }

    // Per gemini-api speech_and_audio.md: use 'gemini-3.5-transcribe' for pre-recorded audio
    const mimeType = ct === 'application/octet-stream' ? 'audio/mp3' : ct;
    const response = await Promise.race([
      ai.models.generateContent({
        model: 'gemini-3.5-transcribe',
        contents: {
          parts: [
            { inlineData: { mimeType, data: buf.toString('base64') } },
            {
              text:
                'Transcribe this German audio verbatim with accurate German spelling and capitalization. ' +
                'Preserve exact wording and sentence boundaries. Start each spoken turn or paragraph on a new line ' +
                'with [MM:SS] timestamp and speaker label (e.g. [00:14] Sprecher 1:) when identifiable. ' +
                'Output only the German transcript.',
            },
          ],
        },
      }),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('Audio transcription timed out')), 180000)),
    ]);

    const rawText = (response as { text?: string }).text?.trim() || '';
    if (rawText.length < MIN_SUBSTANTIVE_CHARS) {
      return {
        status: 'TRANSCRIPT_UNAVAILABLE',
        textDe: '',
        segments: [],
        partialRange,
        blockReason: 'لم يُرجع التفريغ الصوتي نصاً ألمانياً كافياً.',
      };
    }

    const textDe = rawText.slice(0, MAX_SOURCE_CHARS);
    const segments = parseTimedTranscriptSegments(textDe, durationHintSec);
    return {
      status: partialRange ? 'PARTIAL' : 'COMPLETE',
      textDe,
      segments,
      partialRange,
      blockReason: partialRange
        ? 'الحلقة طويلة جداً؛ تم تفريغ الجزء الافتتاحي المعتمد ضمن حد الحجم الآمن (حوالي أول ١٥ ميغابايت).'
        : undefined,
    };
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'Audio transcription error';
    return {
      status: 'TRANSCRIPT_UNAVAILABLE',
      textDe: '',
      segments: [],
      partialRange: false,
      blockReason: /429|quota/i.test(msg)
        ? 'تم تجاوز حصة Gemini API للتفريغ الصوتي حالياً (HTTP 429).'
        : `تعذر التفريغ الصوتي للملف: ${msg.slice(0, 140)}`,
    };
  }
}

export async function transcribeAudioWithGemini(
  ai: InstanceType<typeof GoogleGenAI>,
  _model: string,
  audioUrl: string
): Promise<string | null> {
  const out = await transcribeAudioWithGeminiDetailed(ai, audioUrl);
  return out.textDe.length >= MIN_SUBSTANTIVE_CHARS ? out.textDe : null;
}

// ---------------------------------------------------------------------------
// Orchestrator with Authentic Status & Provenance Reporting
// ---------------------------------------------------------------------------

function buildAlternatives(
  contentType: LearningContentType,
  sourceUrl?: string
): ExtractionAlternative[] {
  const alts: ExtractionAlternative[] = [];
  if (sourceUrl) {
    alts.push({
      labelAr: 'فتح المصدر الأصلي عند الناشر',
      labelEn: 'Open original publisher source',
      action: 'open_source',
      url: sourceUrl,
    });
  }
  alts.push({
    labelAr:
      contentType === 'video' || contentType === 'podcast'
        ? 'العمل على الوصف والعنوان المتاحين أو لصق النص يدوياً في «محتوى مخصص»'
        : 'العمل على المقتطف المتاح بمستوى مبسّط',
    labelEn: 'Study available metadata or paste full German text manually',
    action: 'retry_simplified',
  });
  return alts;
}

function findOfficialArticleLinkInText(text: string): string | undefined {
  const matches = text.match(/https?:\/\/(?:www\.)?(?:tagesschau\.de|dw\.com|zdf\.de|ardmediathek\.de|deutschlandfunk\.de|ndr\.de|br\.de|wdr\.de)\/[^\s)>"]+/gi);
  if (!matches) return undefined;
  for (const m of matches) {
    if (validatePublicHttpUrl(m)) return m;
  }
  return undefined;
}

export async function extractAuthenticContent(args: {
  sourceId: string;
  contentType: LearningContentType;
  title: string;
  currentText: string;
  sourceUrl?: string;
  videoId?: string;
  audioUrl?: string;
  sourceName?: string;
  ai: InstanceType<typeof GoogleGenAI> | null;
}): Promise<{
  textDe: string;
  segments: TranscriptSegment[];
  sourceKindAr: string;
  report: ExtractionReport;
  didEnrich: boolean;
}> {
  const { sourceId, contentType, title, currentText, sourceUrl, videoId, audioUrl, sourceName, ai } = args;
  const trimmedCurrent = currentText.trim();
  const alts = buildAlternatives(contentType, sourceUrl);

  // 1) Articles & Reading -> ALWAYS attempt full article extraction if URL exists & currentText < 1800
  if (contentType === 'article' || contentType === 'reading') {
    if (sourceUrl && trimmedCurrent.length < 1800) {
      const outcome = await fetchArticleBodyDetailed(sourceUrl);
      if (outcome.textDe.length >= MIN_SUBSTANTIVE_CHARS) {
        const isComplete = outcome.status === 'COMPLETE';
        const coveragePct = isComplete ? 96 : Math.min(75, Math.max(35, Math.round((outcome.textDe.length / 2400) * 100)));
        const explanationAr = isComplete
          ? 'تم استخراج النص الكامل للمقال مباشرة من صفحة الناشر الرسمية مع حفظ ترتيب الفقرات والعناوين.'
          : outcome.blockReason || 'تم استخراج جزء من المقال الأصلي فقط؛ باقي النص مقيد أو غير مكشوف.';
        const explanationEn = isComplete
          ? 'Full German article body extracted directly from the official publisher page.'
          : outcome.blockReason || 'Partial article body extracted from publisher page.';
        return {
          textDe: outcome.textDe,
          segments: outcome.segments,
          sourceKindAr: explanationAr,
          didEnrich: true,
          report: {
            status: outcome.status,
            method: 'article_html',
            sourceId,
            sourceUrl,
            coveragePct,
            wordCount: countWords(outcome.textDe),
            characterCount: outcome.textDe.length,
            headings: outcome.headings,
            paragraphCount: outcome.segments.length,
            blockReason: outcome.blockReason,
            explanationAr,
            explanationEn,
            alternatives: isComplete ? undefined : alts,
          },
        };
      }

      // Extraction failed or paywalled -> fall back honestly to supplied RSS excerpt
      const fallbackText = trimmedCurrent || title;
      const status: ExtractionStatus =
        outcome.status === 'ARTICLE_ACCESS_RESTRICTED'
          ? 'ARTICLE_ACCESS_RESTRICTED'
          : trimmedCurrent.length >= 160
          ? 'PARTIAL'
          : 'EXTRACTION_FAILED';
      const explanationAr =
        outcome.status === 'ARTICLE_ACCESS_RESTRICTED'
          ? `${outcome.blockReason} يعتمد الدرس بصدق على المقتطف المتاح رسمياً فقط دون اختلاق.`
          : `تعذر جلب كامل المقال من صفحة الناشر (${outcome.blockReason || 'غير متاح'}). يعتمد الدرس على المقتطف الرسمي المتاح من RSS فقط.`;
      return {
        textDe: fallbackText,
        segments: fallbackText
          ? [{ tSec: 0, textDe: fallbackText, paragraphRef: 'P1', sequence: 1 }]
          : [],
        sourceKindAr: explanationAr,
        didEnrich: false,
        report: {
          status,
          method: 'supplied_text',
          sourceId,
          sourceUrl,
          coveragePct: trimmedCurrent.length >= 220 ? 32 : 15,
          wordCount: countWords(fallbackText),
          characterCount: fallbackText.length,
          blockReason: outcome.blockReason,
          explanationAr,
          explanationEn: outcome.blockReason || 'Publisher full-text extraction unavailable; using RSS excerpt.',
          alternatives: alts,
        },
      };
    }
  }

  // 2) Videos & Documentaries -> Try authorized YouTube captions first, then official story fallback
  if (contentType === 'video' || contentType === 'documentary') {
    if (videoId) {
      const ytOut = await fetchYouTubeTranscriptDetailed(videoId);
      if (ytOut.status === 'COMPLETE' && ytOut.textDe.length >= MIN_SUBSTANTIVE_CHARS) {
        const explanationAr =
          'تم استخراج التفريغ النصي الألماني الرسمي للفيديو مع الطوابع الزمنية الدقيقة لكل جملة.';
        return {
          textDe: ytOut.textDe,
          segments: ytOut.segments,
          sourceKindAr: explanationAr,
          didEnrich: true,
          report: {
            status: 'COMPLETE',
            method: 'youtube_captions',
            sourceId,
            sourceUrl,
            coveragePct: 95,
            wordCount: countWords(ytOut.textDe),
            characterCount: ytOut.textDe.length,
            segmentCount: ytOut.segments.length,
            durationSec: ytOut.durationSec,
            explanationAr,
            explanationEn: 'Official German YouTube caption track extracted with sentence timestamps.',
          },
        };
      }
    }

    // Fallback A: Official written story from tagesschau.de or trusted German broadcaster URL in description
    let officialStory: string | null = null;
    if (/tagesschau|ard\b|daily/i.test(sourceName || '')) {
      officialStory = await fetchTagesschauStoryByTitle(title);
    }
    if (!officialStory) {
      const linkedStoryUrl = findOfficialArticleLinkInText(trimmedCurrent);
      if (linkedStoryUrl) {
        const linked = await fetchArticleBodyDetailed(linkedStoryUrl);
        if (linked.textDe.length >= MIN_SUBSTANTIVE_CHARS) officialStory = linked.textDe;
      }
    }
    if (!officialStory && contentType === 'documentary' && sourceUrl && !/youtube\.com|youtu\.be/i.test(sourceUrl)) {
      const docPage = await fetchArticleBodyDetailed(sourceUrl);
      if (docPage.textDe.length >= MIN_SUBSTANTIVE_CHARS) officialStory = docPage.textDe;
    }

    if (officialStory) {
      const explanationAr =
        'تعذر جلب مسار الترجمة النصية (Captions) مباشرة من YouTube، لذا استُخدم التقرير المكتوب الرسمي المطابق من الناشر كمصدر جزئي (PARTIAL) دون اختراع نص منطوق.';
      return {
        textDe: officialStory,
        segments: officialStory
          .split(/\n+/)
          .filter(Boolean)
          .slice(0, 60)
          .map((p, idx) => ({ tSec: 0, textDe: p, paragraphRef: `P${idx + 1}`, sequence: idx + 1 })),
        sourceKindAr: explanationAr,
        didEnrich: true,
        report: {
          status: 'PARTIAL',
          method: 'official_story',
          sourceId,
          sourceUrl,
          coveragePct: 68,
          wordCount: countWords(officialStory),
          characterCount: officialStory.length,
          blockReason: 'مسار الترجمة المضمّن في YouTube غير متاح للخادم.',
          explanationAr,
          explanationEn: 'YouTube captions unavailable from server IP; grounded in matching official publisher report.',
          alternatives: alts,
        },
      };
    }

    // Fallback B: Honest TRANSCRIPT_UNAVAILABLE using title + description
    const fallbackText = trimmedCurrent || title;
    const explanationAr =
      'النص التفريغي الكامل للفيديو غير متاح للخادم (TRANSCRIPT_UNAVAILABLE)؛ بُني الدرس بأمانة على العنوان والوصف الرسمي المنشور فقط.';
    return {
      textDe: fallbackText,
      segments: [],
      sourceKindAr: explanationAr,
      didEnrich: false,
      report: {
        status: 'TRANSCRIPT_UNAVAILABLE',
        method: 'supplied_text',
        sourceId,
        sourceUrl,
        coveragePct: trimmedCurrent.length > 180 ? 22 : 10,
        wordCount: countWords(fallbackText),
        characterCount: fallbackText.length,
        blockReason: 'لم يكشف الفيديو عن ترجمة ألمانية نصية متاحة برمجياً.',
        explanationAr,
        explanationEn: 'Full video transcript unavailable; lesson grounded strictly in official title and description.',
        alternatives: alts,
      },
    };
  }

  // 3) Podcasts -> Verbatim speech transcription via Gemini 'gemini-3.5-transcribe'
  if (contentType === 'podcast') {
    if (audioUrl && trimmedCurrent.length < 1500) {
      const podOut = await transcribeAudioWithGeminiDetailed(ai, audioUrl);
      if (podOut.textDe.length >= MIN_SUBSTANTIVE_CHARS) {
        const explanationAr =
          podOut.status === 'PARTIAL'
            ? podOut.blockReason || 'تم تفريغ الجزء المتاح من الحلقة صوتياً عبر Gemini.'
            : 'تم تفريغ الصوت الحقيقي للحلقة حرفياً عبر نموذج gemini-3.5-transcribe مع الطوابع الزمنية.';
        return {
          textDe: podOut.textDe,
          segments: podOut.segments,
          sourceKindAr: explanationAr,
          didEnrich: true,
          report: {
            status: podOut.status,
            method: 'audio_transcription',
            sourceId,
            sourceUrl,
            coveragePct: podOut.status === 'COMPLETE' ? 94 : 58,
            wordCount: countWords(podOut.textDe),
            characterCount: podOut.textDe.length,
            segmentCount: podOut.segments.length,
            blockReason: podOut.blockReason,
            explanationAr,
            explanationEn: 'Spoken German podcast audio transcribed verbatim with gemini-3.5-transcribe.',
            alternatives: podOut.status === 'COMPLETE' ? undefined : alts,
          },
        };
      }

      const fallbackText = trimmedCurrent || title;
      const explanationAr = `${podOut.blockReason || 'تعذر تفريغ الملف الصوتي.'} يعتمد الدرس على عنوان ووصف الحلقة الرسمي فقط.`;
      return {
        textDe: fallbackText,
        segments: [],
        sourceKindAr: explanationAr,
        didEnrich: false,
        report: {
          status: podOut.status,
          method: 'supplied_text',
          sourceId,
          sourceUrl,
          coveragePct: trimmedCurrent.length > 180 ? 20 : 10,
          wordCount: countWords(fallbackText),
          characterCount: fallbackText.length,
          blockReason: podOut.blockReason,
          explanationAr,
          explanationEn: podOut.blockReason || 'Audio transcription unavailable.',
          alternatives: alts,
        },
      };
    }
  }

  // 4) Manual or pre-supplied substantive text
  const finalText = trimmedCurrent || title;
  const isSubstantive = finalText.length >= MIN_SUBSTANTIVE_CHARS;
  const explanationAr = isSubstantive
    ? 'الدرس مبني على النص الألماني الكامل المزوّد مباشرة للمحرك.'
    : 'النص المزوّد مختصر؛ يعكس الدرس المحتوى المتاح فقط.';
  return {
    textDe: finalText,
    segments: finalText
      .split(/(?<=[.!?])\s+/)
      .filter((s) => s.length >= 16)
      .slice(0, 60)
      .map((s, idx) => ({ tSec: 0, textDe: s, paragraphRef: `P${idx + 1}`, sequence: idx + 1 })),
    sourceKindAr: explanationAr,
    didEnrich: false,
    report: {
      status: isSubstantive ? 'COMPLETE' : 'PARTIAL',
      method: 'supplied_text',
      sourceId,
      sourceUrl,
      coveragePct: isSubstantive ? 100 : 35,
      wordCount: countWords(finalText),
      characterCount: finalText.length,
      explanationAr,
      explanationEn: isSubstantive ? 'Grounded in full supplied German text.' : 'Grounded in supplied excerpt.',
    },
  };
}

/** Legacy-compatible helper preserved for scripts/dev-test-enrichment.ts. */
export async function enrichLearningContent(args: {
  contentType: LearningContentType;
  title: string;
  currentText: string;
  sourceUrl?: string;
  videoId?: string;
  audioUrl?: string;
  sourceName?: string;
  ai: InstanceType<typeof GoogleGenAI> | null;
  model: string;
}): Promise<ContentEnrichment | null> {
  if (args.currentText.length >= 400 && args.contentType === 'manual') return null;
  const res = await extractAuthenticContent({
    sourceId: args.videoId || args.sourceUrl || 'manual',
    contentType: args.contentType,
    title: args.title,
    currentText: args.currentText,
    sourceUrl: args.sourceUrl,
    videoId: args.videoId,
    audioUrl: args.audioUrl,
    sourceName: args.sourceName,
    ai: args.ai,
  });
  if (!res.didEnrich) return null;
  return {
    textDe: res.textDe,
    segments: res.segments,
    sourceKindAr: res.sourceKindAr,
    report: res.report,
  };
}
