// Decoupled Media Extraction, URL Resolution & Multi-Provider German Transcription Engine
// --------------------------------------------------------------------------------------
// Completely decoupled from pedagogical lesson generation:
//   - Resolves arbitrary YouTube URLs, Podcast RSS feeds, direct MP3/M4A URLs, or Article URLs
//   - Downloads long podcast audio cleanly in bounded chunks using HTTP Range when supported
//   - Transcribes chunks via multi-provider failover (Gemini -> Groq Whisper -> OpenAI Whisper -> Deepgram)
//   - Verifies German language detection, cleans segment boundaries, and keeps monotonic timestamps
import { XMLParser } from 'fast-xml-parser';
import {
  AllProvidersUnavailableError,
  transcribeAudioBuffer,
} from './aiProviders.js';
import {
  fetchArticleBodyDetailed,
  fetchTagesschauStoryByTitle,
  fetchYouTubeTranscriptDetailed,
  validatePublicHttpUrl,
} from './transcripts.js';
import type {
  ExtractionAlternative,
  ExtractionReport,
  ExtractionStatus,
  LearningContentInput,
  LearningContentType,
  ResolvedMediaClassroomTarget,
  TranscriptSegment,
} from '../src/types/media.js';

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';
const MIN_SUBSTANTIVE_CHARS = 360;
const MAX_SOURCE_CHARS = 28000;
const CHUNK_SIZE_BYTES = 3_800_000;
const MAX_CHUNKS = 3;

const xmlParser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  textNodeName: '#text',
  trimValues: true,
  parseTagValue: false,
  ignorePiTags: true,
});

const COMMON_GERMAN_WORDS = new Set([
  'der', 'die', 'das', 'und', 'in', 'zu', 'den', 'von', 'mit', 'ist', 'sind',
  'auf', 'für', 'im', 'dem', 'des', 'ein', 'eine', 'nicht', 'auch', 'als', 'es',
  'sich', 'bei', 'nach', 'wie', 'wir', 'ich', 'sie', 'über', 'dass', 'war', 'wird',
  'aber', 'oder', 'noch', 'man', 'aus', 'wenn', 'nur', 'kann', 'mehr', 'heute',
]);

export function verifyGermanLanguageRatio(text: string): {
  isGerman: boolean;
  germanSignalRatio: number;
} {
  const words = (text.toLowerCase().match(/[a-zäöüß]{2,}/g) || []);
  if (words.length < 10) return { isGerman: words.length >= 3, germanSignalRatio: 0.5 };
  let hits = 0;
  for (const w of words) {
    if (COMMON_GERMAN_WORDS.has(w) || /[äöüß]/.test(w)) hits += 1;
  }
  const ratio = hits / words.length;
  return { isGerman: ratio >= 0.08, germanSignalRatio: Number(ratio.toFixed(2)) };
}

function collapseWs(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

function stripTags(raw: unknown): string {
  if (!raw) return '';
  const str = typeof raw === 'string' ? raw : typeof raw === 'object' && raw !== null && '#text' in raw ? String((raw as any)['#text']) : String(raw);
  return collapseWs(str.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/<[^>]+>/g, ' '));
}

function asArray<T>(val: T | T[] | undefined | null): T[] {
  if (!val) return [];
  return Array.isArray(val) ? val : [val];
}

function fetchT(url: string, timeoutMs: number, init?: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  return fetch(url, {
    ...init,
    signal: controller.signal,
    redirect: 'follow',
    headers: {
      'User-Agent': UA,
      'Accept-Language': 'de-DE,de;q=0.9,en;q=0.5',
      ...(init?.headers || {}),
    },
  }).finally(() => clearTimeout(timer));
}

// ---------------------------------------------------------------------------
// YouTube Video ID Extraction
// ---------------------------------------------------------------------------

export function extractYouTubeVideoId(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (/^[\w-]{11}$/.test(trimmed)) return trimmed;
  try {
    const u = new URL(trimmed);
    const host = u.hostname.toLowerCase().replace(/^www\./, '');
    if (host === 'youtu.be') {
      const seg = u.pathname.split('/').filter(Boolean)[0];
      return seg && /^[\w-]{6,16}$/.test(seg) ? seg : null;
    }
    if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'music.youtube.com') {
      const v = u.searchParams.get('v');
      if (v && /^[\w-]{6,16}$/.test(v)) return v;
      const parts = u.pathname.split('/').filter(Boolean);
      if ((parts[0] === 'embed' || parts[0] === 'shorts' || parts[0] === 'live') && parts[1]) {
        return /^[\w-]{6,16}$/.test(parts[1]) ? parts[1] : null;
      }
    }
  } catch {
    return null;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Arbitrary Classroom Media URL Resolver (YouTube / Audio / RSS / Article)
// ---------------------------------------------------------------------------

export async function resolveClassroomMediaUrl(rawUrl: string): Promise<ResolvedMediaClassroomTarget> {
  const trimmed = (rawUrl || '').trim();
  const valid = validatePublicHttpUrl(trimmed);
  if (!valid) {
    throw new Error('الرابط غير صالح أو غير مسموح بالوصول إليه (يرجى إدخال رابط HTTP/HTTPS عام).');
  }

  // 1) YouTube URL
  const ytId = extractYouTubeVideoId(valid.toString());
  if (ytId) {
    const watchUrl = `https://www.youtube.com/watch?v=${ytId}`;
    let title = `YouTube Video (${ytId})`;
    let sourceName = 'YouTube Deutsch';
    let thumbnailUrl = `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`;
    let description = '';

    try {
      const oembedRes = await fetchT(
        `https://www.youtube.com/oembed?url=${encodeURIComponent(watchUrl)}&format=json`,
        7000
      );
      if (oembedRes.ok) {
        const meta = (await oembedRes.json()) as {
          title?: string;
          author_name?: string;
          thumbnail_url?: string;
        };
        if (meta.title) title = meta.title.trim();
        if (meta.author_name) sourceName = meta.author_name.trim();
        if (meta.thumbnail_url) thumbnailUrl = meta.thumbnail_url;
      }
    } catch {
      /* continue with watch metadata fallback */
    }

    // Grab official short description if available + pre-check caption availability silently
    const ytTranscript = await fetchYouTubeTranscriptDetailed(ytId);
    if (ytTranscript.status === 'COMPLETE' && ytTranscript.textDe.length >= 120) {
      description = ytTranscript.textDe.slice(0, 800);
    }

    const contentInput: LearningContentInput = {
      sourceId: `custom_yt_${ytId}`,
      contentType: 'video',
      title,
      text: description || title,
      sourceName,
      sourceUrl: watchUrl,
      videoId: ytId,
      difficulty: 'original',
    };

    return {
      resolvedKind: 'youtube_video',
      contentInput,
      displayMeta: {
        title,
        sourceName,
        thumbnailUrl,
        durationHint: ytTranscript.durationSec
          ? `${Math.floor(ytTranscript.durationSec / 60)}:${String(ytTranscript.durationSec % 60).padStart(2, '0')}`
          : undefined,
      },
    };
  }

  // 2) Direct audio file check via extension or HEAD request
  const isAudioExt = /\.(mp3|m4a|ogg|aac|wav|opus)(\?|$)/i.test(valid.pathname);
  let headContentType = '';
  if (!isAudioExt) {
    try {
      const head = await fetchT(valid.toString(), 6000, { method: 'HEAD' });
      headContentType = (head.headers.get('content-type') || '').toLowerCase();
    } catch {
      /* fall through to GET */
    }
  }

  if (isAudioExt || headContentType.startsWith('audio/')) {
    const fileBase = decodeURIComponent(valid.pathname.split('/').pop() || 'German Podcast Episode')
      .replace(/\.(mp3|m4a|ogg|aac|wav|opus)$/i, '')
      .replace(/[_-]+/g, ' ')
      .trim();
    const title = fileBase.length >= 4 ? fileBase : `Podcast Audio (${valid.hostname})`;

    return {
      resolvedKind: 'podcast_audio',
      contentInput: {
        sourceId: `custom_audio_${Buffer.from(valid.toString()).toString('base64url').slice(0, 18)}`,
        contentType: 'podcast',
        title,
        text: `${title} — German Podcast Audio Episode from ${valid.hostname}`,
        sourceName: valid.hostname.replace(/^www\./, ''),
        sourceUrl: valid.toString(),
        audioUrl: valid.toString(),
        difficulty: 'original',
      },
      displayMeta: {
        title,
        sourceName: valid.hostname.replace(/^www\./, ''),
      },
    };
  }

  // 3) Inspect response body -> Podcast RSS XML or German Web Article HTML
  const res = await fetchT(valid.toString(), 11000);
  if (!res.ok) {
    throw new Error(`تعذر الوصول إلى الرابط (استجاب الخادم بالرمز HTTP ${res.status}).`);
  }
  const ct = (res.headers.get('content-type') || '').toLowerCase();
  if (ct.startsWith('audio/')) {
    const title = `Podcast Audio (${valid.hostname})`;
    return {
      resolvedKind: 'podcast_audio',
      contentInput: {
        sourceId: `custom_audio_${Buffer.from(valid.toString()).toString('base64url').slice(0, 18)}`,
        contentType: 'podcast',
        title,
        text: title,
        sourceName: valid.hostname.replace(/^www\./, ''),
        sourceUrl: valid.toString(),
        audioUrl: valid.toString(),
        difficulty: 'original',
      },
      displayMeta: { title, sourceName: valid.hostname.replace(/^www\./, '') },
    };
  }

  const bodyText = (await res.text()).slice(0, 1_500_000);
  const looksXml =
    ct.includes('xml') || ct.includes('rss') || /^<\?xml|<rss\b|<feed\b/i.test(bodyText.trimStart());

  if (looksXml) {
    const cleanXml = bodyText.replace(/<\?[\s\S]*?\?>/g, '').trim();
    const parsed = xmlParser.parse(cleanXml) as { rss?: { channel?: Record<string, unknown> } };
    const channel = parsed.rss?.channel;
    if (channel) {
      const showTitle = stripTags(channel.title) || valid.hostname;
      const items = asArray(channel.item as Record<string, unknown>[]).slice(0, 10);
      const episodesPreview = items.map((item, idx) => {
        const epTitle = stripTags(item.title) || `Folge ${idx + 1}`;
        const enc = asArray(item.enclosure as Record<string, unknown>[]);
        const audioRaw = enc.find((e) => e?.['@_url'])?.['@_url'];
        const audioUrl = typeof audioRaw === 'string' ? validatePublicHttpUrl(audioRaw)?.toString() : undefined;
        const epDesc = stripTags(item.description || item['itunes:summary'] || '').slice(0, 320);
        const epLink = stripTags(item.link) || valid.toString();
        const duration = item['itunes:duration'] ? String(item['itunes:duration']) : undefined;
        return {
          id: `rss_ep_${idx}_${Buffer.from(audioUrl || epTitle).toString('base64url').slice(0, 12)}`,
          title: epTitle,
          audioUrl,
          publishedAt: item.pubDate ? String(item.pubDate) : new Date().toISOString(),
          duration,
          description: epDesc,
          link: validatePublicHttpUrl(epLink)?.toString() || valid.toString(),
        };
      });

      const primaryEp = episodesPreview.find((e) => e.audioUrl) || episodesPreview[0];
      if (!primaryEp) {
        throw new Error('خلاصة RSS لا تحتوي على حلقات متاحة.');
      }

      return {
        resolvedKind: 'podcast_rss',
        contentInput: {
          sourceId: primaryEp.id,
          contentType: primaryEp.audioUrl ? 'podcast' : 'article',
          title: primaryEp.title,
          text: `${primaryEp.title}. ${primaryEp.description || showTitle}`.trim(),
          sourceName: showTitle,
          sourceUrl: primaryEp.link,
          audioUrl: primaryEp.audioUrl,
          difficulty: 'original',
        },
        displayMeta: {
          title: showTitle,
          sourceName: valid.hostname.replace(/^www\./, ''),
          episodeCount: episodesPreview.length,
        },
        episodesPreview,
      };
    }
  }

  // 4) Article HTML URL
  const pageTitleMatch = bodyText.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const htmlTitle = pageTitleMatch ? stripTags(pageTitleMatch[1]).slice(0, 180) : valid.hostname;
  const article = await fetchArticleBodyDetailed(valid.toString());
  const finalTitle = article.headings[0] || htmlTitle;

  return {
    resolvedKind: 'article',
    contentInput: {
      sourceId: `custom_art_${Buffer.from(valid.toString()).toString('base64url').slice(0, 18)}`,
      contentType: 'article',
      title: finalTitle,
      text: article.textDe || finalTitle,
      sourceName: valid.hostname.replace(/^www\./, ''),
      sourceUrl: valid.toString(),
      difficulty: 'original',
    },
    displayMeta: {
      title: finalTitle,
      sourceName: valid.hostname.replace(/^www\./, ''),
    },
  };
}

// ---------------------------------------------------------------------------
// Long Audio Chunked Multi-Provider German Transcription
// ---------------------------------------------------------------------------

function normalizeTranscriptSegments(
  rawSegs: TranscriptSegment[],
  fullText: string,
  durationHintSec?: number
): TranscriptSegment[] {
  if (rawSegs.length > 0) {
    const out: TranscriptSegment[] = [];
    let prevStart = 0;
    for (const seg of rawSegs) {
      const clean = collapseWs(seg.textDe);
      if (!clean) continue;
      const tSec = Math.max(prevStart, Math.round(seg.tSec || 0));
      const endSec = seg.endSec ? Math.max(tSec + 1, Math.round(seg.endSec)) : tSec + 5;
      prevStart = tSec;
      out.push({
        ...seg,
        tSec,
        endSec,
        textDe: clean,
        sequence: out.length + 1,
      });
    }
    if (out.length > 0) return out.slice(0, 140);
  }

  const sentences = fullText
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 10);
  const totalDur = durationHintSec && durationHintSec > 20 ? durationHintSec : Math.max(30, sentences.length * 8);
  const step = totalDur / Math.max(1, sentences.length);
  return sentences.slice(0, 140).map((s, idx) => ({
    tSec: Math.round(idx * step),
    endSec: Math.round((idx + 1) * step),
    textDe: s,
    sequence: idx + 1,
  }));
}

export interface MultiProviderAudioResult {
  status: ExtractionStatus;
  textDe: string;
  segments: TranscriptSegment[];
  partialRange: boolean;
  chunkCount: number;
  providerUsed?: string;
  providerModel?: string;
  failoverTriggered: boolean;
  failoverNotes: string[];
  blockReason?: string;
}

export async function transcribeAudioStreamMultiProvider(
  audioUrl: string,
  durationHintSec?: number
): Promise<MultiProviderAudioResult> {
  const validAudio = validatePublicHttpUrl(audioUrl);
  if (!validAudio) {
    return {
      status: 'AUDIO_UNAVAILABLE',
      textDe: '',
      segments: [],
      partialRange: false,
      chunkCount: 0,
      failoverTriggered: false,
      failoverNotes: [],
      blockReason: 'رابط الصوت غير صالح أو محجوب أمنياً.',
    };
  }

  // Probe content-length & range support safely
  let declaredLen = 0;
  let acceptsRanges = false;
  let contentType = 'audio/mpeg';

  try {
    const head = await fetchT(validAudio.toString(), 10000, { method: 'HEAD' });
    if (head.ok) {
      declaredLen = Number(head.headers.get('content-length') || 0);
      acceptsRanges = (head.headers.get('accept-ranges') || '').toLowerCase().includes('bytes');
      const ctHeader = (head.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
      if (ctHeader) contentType = ctHeader;
    }
  } catch {
    /* fallback directly to GET below */
  }

  const isKnownAudio =
    contentType.startsWith('audio') ||
    contentType.includes('octet-stream') ||
    contentType.includes('mp4') ||
    /\.(mp3|m4a|ogg|aac|wav)(\?|$)/i.test(validAudio.pathname);

  if (!isKnownAudio) {
    return {
      status: 'AUDIO_UNAVAILABLE',
      textDe: '',
      segments: [],
      partialRange: false,
      chunkCount: 0,
      failoverTriggered: false,
      failoverNotes: [],
      blockReason: `الرابط لم يُرجع ملفاً صوتياً مباشراً (${contentType}).`,
    };
  }

  const mimeType = contentType === 'application/octet-stream' ? 'audio/mp3' : contentType;
  const ext = mimeType.includes('mp4') || mimeType.includes('m4a') ? 'm4a' : mimeType.includes('ogg') ? 'ogg' : 'mp3';

  const buffers: Array<{ buf: Buffer; offsetSec: number }> = [];
  let partialRange = false;

  try {
    if (declaredLen > CHUNK_SIZE_BYTES && acceptsRanges) {
      // Download long podcast in bounded chunks (up to MAX_CHUNKS * 3.8 MB = ~11.4 MB)
      const maxWindow = CHUNK_SIZE_BYTES * MAX_CHUNKS;
      partialRange = declaredLen > maxWindow;
      const numChunks = Math.min(MAX_CHUNKS, Math.ceil(declaredLen / CHUNK_SIZE_BYTES));

      for (let c = 0; c < numChunks; c++) {
        const start = c * CHUNK_SIZE_BYTES;
        const end = Math.min(declaredLen - 1, start + CHUNK_SIZE_BYTES - 1);
        const r = await fetchT(validAudio.toString(), 28000, {
          headers: { Range: `bytes=${start}-${end}` },
        });
        if (!r.ok && r.status !== 206) break;
        const chunkBuf = Buffer.from(await r.arrayBuffer());
        if (chunkBuf.length < 8000) break;
        // ~16 KB/sec heuristic if total duration not supplied
        const estOffsetSec = durationHintSec
          ? Math.round((start / declaredLen) * durationHintSec)
          : Math.round(start / 16000);
        buffers.push({ buf: chunkBuf, offsetSec: estOffsetSec });
      }
    } else {
      const res = await fetchT(validAudio.toString(), 30000);
      if (!res.ok) {
        return {
          status: 'AUDIO_UNAVAILABLE',
          textDe: '',
          segments: [],
          partialRange: false,
          chunkCount: 0,
          failoverTriggered: false,
          failoverNotes: [],
          blockReason: `تعذر تنزيل الملف الصوتي من الناشر (HTTP ${res.status}).`,
        };
      }
      const rawBuf = Buffer.from(await res.arrayBuffer());
      const maxSingleWindow = CHUNK_SIZE_BYTES * MAX_CHUNKS;
      const capped = rawBuf.length > maxSingleWindow ? ((partialRange = true), rawBuf.subarray(0, maxSingleWindow)) : rawBuf;

      // Split into <= 3.8MB buffers cleanly for Whisper/Gemini limits
      for (let i = 0; i < capped.length; i += CHUNK_SIZE_BYTES) {
        const slice = capped.subarray(i, Math.min(capped.length, i + CHUNK_SIZE_BYTES));
        if (slice.length < 8000) continue;
        const estOffsetSec = durationHintSec
          ? Math.round((i / Math.max(1, rawBuf.length)) * durationHintSec)
          : Math.round(i / 16000);
        buffers.push({ buf: slice, offsetSec: estOffsetSec });
      }
    }
  } catch (e) {
    return {
      status: 'AUDIO_UNAVAILABLE',
      textDe: '',
      segments: [],
      partialRange: false,
      chunkCount: 0,
      failoverTriggered: false,
      failoverNotes: [],
      blockReason: `تعذر جلب الملف الصوتي: ${e instanceof Error ? e.message : 'Network error'}`,
    };
  }

  if (buffers.length === 0) {
    return {
      status: 'AUDIO_UNAVAILABLE',
      textDe: '',
      segments: [],
      partialRange: false,
      chunkCount: 0,
      failoverTriggered: false,
      failoverNotes: [],
      blockReason: 'الملف الصوتي قصير جداً أو فارغ.',
    };
  }

  const allTextParts: string[] = [];
  const allSegments: TranscriptSegment[] = [];
  const failoverNotes: string[] = [];
  let failoverTriggered = false;
  let lastProviderName: string | undefined;
  let lastProviderModel: string | undefined;

  for (let i = 0; i < buffers.length; i++) {
    const chunk = buffers[i];
    try {
      const out = await transcribeAudioBuffer({
        audioBuffer: chunk.buf,
        mimeType,
        fileName: `chunk_${i + 1}.${ext}`,
        offsetSec: chunk.offsetSec,
      });
      if (out.failoverTriggered) failoverTriggered = true;
      failoverNotes.push(...out.failoverNotes);
      lastProviderName = out.providerName;
      lastProviderModel = out.model;
      if (out.textDe.trim()) allTextParts.push(out.textDe.trim());
      if (out.segments.length) allSegments.push(...out.segments);
    } catch (err) {
      if (err instanceof AllProvidersUnavailableError) {
        if (allTextParts.length === 0) {
          const isQuota = err.reason === 'quota_exceeded';
          const isUnconfigured = err.reason === 'unconfigured';
          return {
            status: 'TRANSCRIPT_UNAVAILABLE',
            textDe: '',
            segments: [],
            partialRange,
            chunkCount: buffers.length,
            failoverTriggered: true,
            failoverNotes: err.attempts.map((a) => `${a.name}: ${a.reason}`),
            blockReason: isUnconfigured
              ? 'يتطلب التفريغ الصوتي الآلي ضبط أحد مفاتيح مزودي التفريغ على الخادم (GEMINI_API_KEY أو GROQ_API_KEY أو OPENAI_API_KEY أو DEEPGRAM_API_KEY).'
              : isQuota
              ? 'نفدت حصة مزودي التفريغ الصوتي حالياً (HTTP 429)؛ يعتمد الدرس بصدق على العنوان والوصف الرسمي فقط.'
              : `تعذر إكمال التفريغ الصوتي الآلي: ${err.message.slice(0, 140)}`,
          };
        }
        // Preserve earlier successfully transcribed chunks as PARTIAL
        partialRange = true;
        break;
      }
      throw err;
    }
  }

  const combinedText = collapseWs(allTextParts.join(' ')).slice(0, MAX_SOURCE_CHARS);
  if (combinedText.length < MIN_SUBSTANTIVE_CHARS) {
    return {
      status: 'TRANSCRIPT_UNAVAILABLE',
      textDe: '',
      segments: [],
      partialRange,
      chunkCount: buffers.length,
      providerUsed: lastProviderName,
      providerModel: lastProviderModel,
      failoverTriggered,
      failoverNotes,
      blockReason: 'لم يُرجع التفريغ الصوتي نصاً ألمانياً كافياً.',
    };
  }

  const langCheck = verifyGermanLanguageRatio(combinedText);
  if (!langCheck.isGerman) {
    return {
      status: 'TRANSCRIPT_UNAVAILABLE',
      textDe: '',
      segments: [],
      partialRange,
      chunkCount: buffers.length,
      providerUsed: lastProviderName,
      providerModel: lastProviderModel,
      failoverTriggered,
      failoverNotes,
      blockReason: 'المحتوى الصوتي المفرغ لا يبدو باللغة الألمانية بشكل واضح.',
    };
  }

  const normalizedSegments = normalizeTranscriptSegments(allSegments, combinedText, durationHintSec);
  return {
    status: partialRange ? 'PARTIAL' : 'COMPLETE',
    textDe: combinedText,
    segments: normalizedSegments,
    partialRange,
    chunkCount: buffers.length,
    providerUsed: lastProviderName,
    providerModel: lastProviderModel,
    failoverTriggered,
    failoverNotes: Array.from(new Set(failoverNotes)),
    blockReason: partialRange
      ? `تم تفريغ ${buffers.length} مقطع صوتي من بداية الحلقة بنجاح عبر ${lastProviderName || 'مزود التفريغ'}.`
      : undefined,
  };
}

// ---------------------------------------------------------------------------
// Decoupled Content Extraction Orchestrator (Articles, Videos, Podcasts)
// ---------------------------------------------------------------------------

function countWords(text: string): number {
  return text.trim() ? text.trim().split(/\s+/).length : 0;
}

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
  const matches = text.match(
    /https?:\/\/(?:www\.)?(?:tagesschau\.de|dw\.com|zdf\.de|ardmediathek\.de|deutschlandfunk\.de|ndr\.de|br\.de|wdr\.de)\/[^\s)>"]+/gi
  );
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
}): Promise<{
  textDe: string;
  segments: TranscriptSegment[];
  sourceKindAr: string;
  report: ExtractionReport;
  didEnrich: boolean;
  audioProviderUsed?: string;
  audioProviderModel?: string;
  failoverTriggered?: boolean;
  failoverNotes?: string[];
}> {
  const { sourceId, contentType, title, currentText, sourceUrl, videoId, audioUrl, sourceName } = args;
  const trimmedCurrent = currentText.trim();
  const alts = buildAlternatives(contentType, sourceUrl);

  // 1) Articles & Reading -> full article extraction when URL exists & currentText < 1800
  if (contentType === 'article' || contentType === 'reading') {
    if (sourceUrl && trimmedCurrent.length < 1800) {
      const outcome = await fetchArticleBodyDetailed(sourceUrl);
      if (outcome.textDe.length >= MIN_SUBSTANTIVE_CHARS) {
        const isComplete = outcome.status === 'COMPLETE';
        const coveragePct = isComplete
          ? 96
          : Math.min(75, Math.max(35, Math.round((outcome.textDe.length / 2400) * 100)));
        const explanationAr = isComplete
          ? 'تم استخراج النص الكامل للمقال مباشرة من صفحة الناشر الرسمية مع حفظ ترتيب الفقرات.'
          : outcome.blockReason || 'تم استخراج جزء من المقال الأصلي فقط.';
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

      const fallbackText = trimmedCurrent || title;
      const status: ExtractionStatus =
        outcome.status === 'ARTICLE_ACCESS_RESTRICTED'
          ? 'ARTICLE_ACCESS_RESTRICTED'
          : trimmedCurrent.length >= 160
          ? 'PARTIAL'
          : 'EXTRACTION_FAILED';
      const explanationAr =
        outcome.status === 'ARTICLE_ACCESS_RESTRICTED'
          ? `${outcome.blockReason} يعتمد الدرس بصدق على المقتطف المتاح رسمياً فقط.`
          : `تعذر جلب كامل المقال (${outcome.blockReason || 'غير متاح'}). يعتمد الدرس على المقتطف الرسمي المتاح فقط.`;
      return {
        textDe: fallbackText,
        segments: fallbackText ? [{ tSec: 0, textDe: fallbackText, paragraphRef: 'P1', sequence: 1 }] : [],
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
          explanationEn: outcome.blockReason || 'Publisher full-text extraction unavailable.',
          alternatives: alts,
        },
      };
    }
  }

  // 2) Videos & Documentaries -> Authorized YouTube captions first, then official broadcaster story fallback
  if (contentType === 'video' || contentType === 'documentary') {
    const resolvedVideoId = videoId || (sourceUrl ? extractYouTubeVideoId(sourceUrl) || undefined : undefined);
    if (resolvedVideoId) {
      const ytOut = await fetchYouTubeTranscriptDetailed(resolvedVideoId);
      if (ytOut.status === 'COMPLETE' && ytOut.textDe.length >= MIN_SUBSTANTIVE_CHARS) {
        const explanationAr = 'تم استخراج التفريغ النصي الألماني الرسمي للفيديو مع الطوابع الزمنية الدقيقة.';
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
            explanationEn: 'Official German YouTube caption track extracted with timestamps.',
          },
        };
      }
    }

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
        'تعذر جلب مسار الترجمة النصية مباشرة من YouTube، فتم الاعتماد على التقرير المكتوب الرسمي المطابق كمصدر جزئي (PARTIAL).';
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
          explanationEn: 'YouTube captions unavailable from server IP; grounded in matching official report.',
          alternatives: alts,
        },
      };
    }

    const fallbackText = trimmedCurrent || title;
    const explanationAr =
      'النص التفريغي الكامل للفيديو غير متاح للخادم (TRANSCRIPT_UNAVAILABLE)؛ بُني الدرس بأمانة على العنوان والوصف المتاح فقط.';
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
        explanationEn: 'Full video transcript unavailable; lesson grounded strictly in available metadata.',
        alternatives: alts,
      },
    };
  }

  // 3) Podcasts -> Multi-provider chunked audio transcription
  if (contentType === 'podcast') {
    if (audioUrl && trimmedCurrent.length < 1500) {
      const podOut = await transcribeAudioStreamMultiProvider(audioUrl);
      if (podOut.textDe.length >= MIN_SUBSTANTIVE_CHARS) {
        const providerTag = podOut.providerUsed
          ? `${podOut.providerUsed}${podOut.providerModel ? ` (${podOut.providerModel})` : ''}`
          : 'محرك التفريغ الصوتي';
        const explanationAr =
          podOut.status === 'PARTIAL'
            ? podOut.blockReason || `تم تفريغ الجزء الافتتاحي من الحلقة صوتياً عبر ${providerTag}.`
            : `تم تفريغ الصوت الحقيقي للحلقة عبر ${providerTag} (${podOut.chunkCount} مقاطع) مع الطوابع الزمنية.`;
        return {
          textDe: podOut.textDe,
          segments: podOut.segments,
          sourceKindAr: explanationAr,
          didEnrich: true,
          audioProviderUsed: podOut.providerUsed,
          audioProviderModel: podOut.providerModel,
          failoverTriggered: podOut.failoverTriggered,
          failoverNotes: podOut.failoverNotes,
          report: {
            status: podOut.status,
            method: 'audio_transcription',
            sourceId,
            sourceUrl,
            coveragePct: podOut.status === 'COMPLETE' ? 94 : 60,
            wordCount: countWords(podOut.textDe),
            characterCount: podOut.textDe.length,
            segmentCount: podOut.segments.length,
            blockReason: podOut.blockReason,
            explanationAr,
            explanationEn: `Spoken German podcast audio transcribed via ${providerTag}.`,
            alternatives: podOut.status === 'COMPLETE' ? undefined : alts,
          },
        };
      }

      const fallbackText = trimmedCurrent || title;
      const explanationAr = `${podOut.blockReason || 'تعذر تفريغ الملف الصوتي.'} يعتمد الدرس على عنوان ووصف الحلقة المتاح فقط.`;
      return {
        textDe: fallbackText,
        segments: [],
        sourceKindAr: explanationAr,
        didEnrich: false,
        failoverTriggered: podOut.failoverTriggered,
        failoverNotes: podOut.failoverNotes,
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
