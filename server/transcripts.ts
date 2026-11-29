// Real-Content Extraction & Transcription Pipeline (server-only)
// ------------------------------------------------------------------
// Retrieves the ACTUAL German content behind any media item with explicit
// status & provenance reporting:
//   - articles / reading     -> full article body, headings, ordered paragraphs + paywall detection
//   - videos / documentaries -> authorized German YouTube captions (json3 / srv1 XML) with timestamps,
//                               or official publisher story fallback (tagged PARTIAL, never COMPLETE)
//   - podcasts               -> decoupled multi-provider audio transcription engine (server/transcriptionEngine.ts)
import type {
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

    // Path 2: InnerTube Android player endpoint (best effort when HTML watch page hides captions)
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 12000);
      const res = await fetch('https://www.youtube.com/youtubei/v1/player?prettyPrint=false', {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': 'com.google.android.youtube/20.10.38 (Linux; U; Android 14) gzip',
          'Accept-Language': 'de-DE,de;q=0.9',
        },
        body: JSON.stringify({
          videoId,
          context: {
            client: {
              clientName: 'ANDROID',
              clientVersion: '20.10.38',
              androidSdkVersion: 34,
              hl: 'de',
              gl: 'DE',
            },
          },
        }),
      }).finally(() => clearTimeout(timer));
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

/** Legacy-compatible helper preserved for scripts/dev-test-enrichment.ts. */
export async function enrichLearningContent(args: {
  contentType: LearningContentType;
  title: string;
  currentText: string;
  sourceUrl?: string;
  videoId?: string;
  audioUrl?: string;
  sourceName?: string;
  ai?: unknown;
  model?: string;
}): Promise<ContentEnrichment | null> {
  if (args.currentText.length >= 400 && args.contentType === 'manual') return null;
  const { extractAuthenticContent } = await import('./transcriptionEngine.js');
  const res = await extractAuthenticContent({
    sourceId: args.videoId || args.sourceUrl || 'manual',
    contentType: args.contentType,
    title: args.title,
    currentText: args.currentText,
    sourceUrl: args.sourceUrl,
    videoId: args.videoId,
    audioUrl: args.audioUrl,
    sourceName: args.sourceName,
  });
  if (!res.didEnrich) return null;
  return {
    textDe: res.textDe,
    segments: res.segments,
    sourceKindAr: res.sourceKindAr,
    report: res.report,
  };
}
