// Spoken captions (speech-synchronized CC) for news studio videos
// ------------------------------------------------------------------
// Publishers don't ship downloadable caption files for these clips, so the
// server produces them itself: ffmpeg extracts clean mono MP3 audio from the
// publisher's own video (progressive MP4 *or* HLS m3u8 — ZDF heute), the MP3
// is chunked with byte-precise offsets (CBR 32 kbps ⇒ exact seconds math),
// each chunk is transcribed through the existing multi-provider engine
// (Gemini → Groq Whisper → OpenAI Whisper → Deepgram), and the merged timed
// segments become CC cues whose on-screen timing matches the ACTUALLY SPOKEN
// narration — not a proportional guess over the article text.
//
// Jobs are serialized (one ffmpeg/ASR pipeline at a time — free Render
// instances), results cached 12 h, and every state is honest: processing /
// queued / unavailable with a reason.

import { execFile } from 'node:child_process';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import ffmpegPath from 'ffmpeg-static';
import { transcribeAudioBuffer } from './aiProviders.js';
import { validatePublicHttpUrl } from './transcripts.js';

export interface SpokenCue {
  /** Start time in seconds within the video. */
  t0: number;
  /** End time in seconds. */
  t1: number;
  /** Spoken German text of this cue. */
  de: string;
}

export type SpokenCaptionsState =
  | { status: 'ready'; cues: SpokenCue[]; provider: string }
  | { status: 'processing' }
  | { status: 'queued'; position: number }
  | { status: 'unavailable'; reason: string };

const UA =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';
const AUDIO_BITRATE_BPS = 32_000; // CBR mono — duration = bytes*8/bitrate
const CHUNK_BYTES = 3_400_000; // ~14 min of audio per chunk, below upload limits
const MAX_CHUNKS = 10; // covers ~2.5 h of speech
const FFMPEG_TIMEOUT_MS = 240_000;
const CACHE_TTL_MS = 12 * 60 * 60 * 1000; // ready cues
const UNAVAILABLE_TTL_MS = 10 * 60 * 1000; // transient CDN/network failures retry sooner
const MAX_CUES = 500;
const DOWNLOAD_CAP_BYTES = 90 * 1024 * 1024;
const MAX_HLS_SEGMENTS = 700;
const HLS_PARALLEL = 6;

const cache = new Map<string, { state: SpokenCaptionsState; at: number }>();
const inflight = new Set<string>();
const jobQueue: Array<{ url: string; buf?: Buffer }> = [];
let jobActive = false;

/** Only publisher video hosts — the endpoint must never become a proxy. */
const ALLOWED_VIDEO_HOST = /(\.ard-mcdn\.de|adaptive\.tagesschau\.de|\.tagesschau\.de|zdfheute\.de|\.zdf\.de|welt\.de|dw\.com|n-tv\.de)$/i;

export function isAllowedCaptionSource(raw: string): boolean {
  const u = validatePublicHttpUrl(raw);
  return Boolean(u && ALLOWED_VIDEO_HOST.test(u.hostname) && /^https?:$/.test(u.protocol));
}

function cacheKey(url: string): string {
  return url.split('?')[0].toLowerCase();
}

function cacheGet(key: string): SpokenCaptionsState | null {
  const hit = cache.get(key);
  if (!hit) return null;
  const ttl = hit.state.status === 'ready' ? CACHE_TTL_MS : UNAVAILABLE_TTL_MS;
  if (Date.now() - hit.at > ttl) {
    cache.delete(key);
    return null;
  }
  return hit.state;
}

function ffmpegBinary(): string | null {
  try {
    return typeof ffmpegPath === 'string' && ffmpegPath.length > 0 ? ffmpegPath : null;
  } catch {
    return null;
  }
}

/** Fetch helper with a browser UA, a hard timeout, and an honest ok-check —
 *  Akamai edges intermittently answer 503 with an HTML body; callers must
 *  never mistake that for playlist/video content. */
async function fetchWithUa(url: string, timeoutMs = 45_000): Promise<Response> {
  const res = await fetch(url, {
    headers: { 'User-Agent': UA, Accept: '*/*' },
    signal: AbortSignal.timeout(timeoutMs),
    redirect: 'follow',
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res;
}

/**
 * tagesschau/ARD CDNs ship one file per rendition; the smallest (480p webs)
 * carries the identical audio track at a fraction of the size.
 */
function smallestMp4Rendition(url: string): string {
  return url.replace(/\.(webxxl|webxl|webl|webm|webs)\.h264\.mp4(?=\?|$)/i, '.webs.h264.mp4');
}

function resolvePlaylistUrl(base: string, ref: string): string {
  try {
    return new URL(ref, base).href;
  } catch {
    return ref;
  }
}

async function downloadDirect(url: string, outPath: string): Promise<number> {
  const res = await fetchWithUa(url);
  if (!res.ok) throw new Error(`HTTP ${res.status} أثناء تنزيل الفيديو`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length < 20_000) throw new Error('ملف الفيديو فارغ تقريبًا');
  if (buf.length > DOWNLOAD_CAP_BYTES) throw new Error('حجم الفيديو يتجاوز حد التفريغ');
  await fs.writeFile(outPath, buf);
  return buf.length;
}

/**
 * Download an HLS stream: master → variants tried in smart order (audio-only
 * first — tiny and ideal for ASR — then lowest bandwidth up), each with a
 * small ordered segment pool and per-segment retry; concatenates the raw
 * container so a LOCAL ffmpeg can decode it (ffmpeg's own TLS fetch segfaults
 * on some builds, while Node's fetch is the transport this server trusts).
 */
async function downloadHls(masterUrl: string, outPath: string): Promise<number> {
  // Master fetch with retries — the CDN 503s intermittently; never accept a
  // non-playlist body as a master.
  let txt = '';
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      txt = await (await fetchWithUa(masterUrl)).text();
      if (txt.includes('#EXTM3U') || txt.includes('#EXT-X-')) break;
      txt = '';
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 2000));
  }
  if (!txt) throw new Error('تعذر جلب قائمة تشغيل HLS من الناشر (استجابة غير قائمة)');
  const variants: Array<{ bw: number; uri: string; audioOnly: boolean }> = [];
  if (txt.includes('#EXT-X-STREAM-INF')) {
    const lines = txt.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const l0 = lines[i];
      // I-frame playlists carry an inline URI and must NOT be treated as
      // media variants (their next line belongs to something else entirely).
      if (!l0.startsWith('#EXT-X-STREAM-INF') || l0.startsWith('#EXT-X-I-FRAME-STREAM-INF')) continue;
      const attrs = l0;
      const bw = Number(attrs.match(/BANDWIDTH=(\d+)/)?.[1] || 0);
      const codecs = attrs.match(/CODECS="([^"]*)"/)?.[1] || '';
      const audioOnly = /mp4a/.test(codecs) && !/avc1|hvc1/.test(codecs);
      for (let j = i + 1; j < lines.length; j++) {
        const l = lines[j].trim();
        if (l && !l.startsWith('#')) {
          variants.push({ bw, uri: l, audioOnly });
          break;
        }
        if (l.startsWith('#EXT-X-STREAM-INF')) break; // malformed master — bail this entry
      }
    }
    // Audio-only renditions are the cheapest path to the spoken word.
    variants.sort((a, b) => Number(b.audioOnly) - Number(a.audioOnly) || a.bw - b.bw);
    if (variants.length === 0) throw new Error('قائمة تشغيل HLS بلا مقاطع');
  } else {
    // Diagnostic: a geo/IP-dependent CDN may answer with a different body.
    console.warn('[spokenCaptions] master without STREAM-INF, head:', txt.slice(0, 200).replace(/\n/g, ' | '));
    variants.push({ bw: 0, uri: masterUrl, audioOnly: false });
  }

  const lastErrByVariant: string[] = [];
  const masterHead = txt.slice(0, 110).replace(/\s+/g, ' ');
  for (const v of variants.slice(0, 4)) {
    try {
      const playlistUrl = resolvePlaylistUrl(masterUrl, v.uri);
      const plTxt = await (await fetchWithUa(playlistUrl)).text();
      const lines = plTxt.split(/\r?\n/);
      const segs: string[] = [];
      let initUri = '';
      for (const l of lines) {
        const t = l.trim();
        if (t.startsWith('#EXT-X-MAP')) initUri = t.match(/URI="([^"]+)"/)?.[1] || '';
        else if (t && !t.startsWith('#')) segs.push(resolvePlaylistUrl(playlistUrl, t));
      }
      if (segs.length === 0) throw new Error('لا مقاطع في المسار');

      const isTs = /\.ts(\?|$)/i.test(segs[0]);
      const slots = Math.min(segs.length, MAX_HLS_SEGMENTS);
      const buffers: Array<Buffer | null> = new Array(slots).fill(null);
      if (initUri) buffers.unshift(null); // reserved slot for the init segment
      let total = 0;
      let next = 0;
      const worker = async (): Promise<void> => {
        while (next < buffers.length) {
          const idx = next++;
          const uri = idx === 0 && initUri ? resolvePlaylistUrl(playlistUrl, initUri) : segs[initUri ? idx - 1 : idx];
          if (!uri) continue;
          for (let attempt = 0; attempt < 2; attempt++) {
            try {
              const r = await fetchWithUa(uri);
              if (!r.ok) throw new Error(`HTTP ${r.status}`);
              const b = Buffer.from(await r.arrayBuffer());
              buffers[idx] = b;
              total += b.length;
              break;
            } catch (e) {
              if (attempt === 1) throw e;
              await new Promise((r2) => setTimeout(r2, 1200));
            }
          }
          if (total > DOWNLOAD_CAP_BYTES) throw new Error('حجم البث يتجاوز حد التفريغ');
        }
      };
      await Promise.all(Array.from({ length: Math.min(HLS_PARALLEL, buffers.length) }, worker));

      const rawPath = outPath.replace(/\.mp3$/, `.${isTs ? 'ts' : 'mp4'}`);
      await fs.writeFile(rawPath, Buffer.concat(buffers as Buffer[]));
      return total;
    } catch (e) {
      const tag = v.bw === 0 ? `master-nonplaylist[${masterHead}]` : v.audioOnly ? 'audio' : `bw${v.bw}`;
      lastErrByVariant.push(`${tag}: ${e instanceof Error ? e.message.slice(0, 60) : '?'}`);
      // next variant
    }
  }
  throw new Error(`تعذر تنزيل مقاطع HLS [${lastErrByVariant.join(' | ').slice(0, 220)}]`);
}

/**
 * ard-mcdn progressive MP4s sometimes reject datacenter IPs with 404/403 —
 * derive the adaptive.tagesschau.de master of the SAME clip (identical audio
 * track) so the HLS path can take over.
 */
function deriveAdaptiveMaster(url: string): string | null {
  if (!/tagesschau|ard-mcdn/i.test(url)) return null;
  const m = url.match(/\/video\/(\d{4})\/(\d{3,4})\/(TV-\d{8}-\d{4}-\d{4})\./i);
  if (!m) return null;
  return `https://adaptive.tagesschau.de/i/video/${m[1]}/${m[2]}/${m[3]},.webs.h264.mp4,.webl.h264.mp4,.webxl.h264.mp4,.webxxl.h264.mp4,.webm.h264.mp4,.csmil/master.m3u8`;
}

/**
 * Stage the publisher's video as a LOCAL container file (Node fetch, rendition
 * swap, HLS concat) and decode it with a LOCAL ffmpeg run into mono 16 kHz
 * CBR-32k MP3 — no network I/O inside ffmpeg.
 */
async function extractAudio(videoUrl: string, dir: string): Promise<string> {
  const bin = ffmpegBinary();
  if (!bin) throw new Error('ffmpeg binary unavailable');
  const mp3Path = path.join(dir, 'audio.mp3');
  const rawPath = path.join(dir, /\.m3u8(\?|$)/i.test(videoUrl) ? 'stream.ts' : 'video.mp4');
  const isHls = /\.m3u8(\?|$)/i.test(videoUrl);
  const url = isHls ? videoUrl : smallestMp4Rendition(videoUrl) || videoUrl;

  const attempts: Array<() => Promise<unknown>> = [];
  if (isHls) {
    attempts.push(() => downloadHls(videoUrl, rawPath));
  } else {
    attempts.push(() => downloadDirect(url, rawPath));
    if (url !== videoUrl) attempts.push(() => downloadDirect(videoUrl, rawPath));
    const adaptive = deriveAdaptiveMaster(videoUrl);
    if (adaptive) attempts.push(() => downloadHls(adaptive, rawPath));
  }
  let lastErr: unknown = null;
  for (const run of attempts) {
    try {
      await run();
      lastErr = null;
      break;
    } catch (e) {
      lastErr = e;
    }
  }
  if (lastErr) {
    throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
  }
  const args = [
    '-hide_banner',
    '-loglevel',
    'error',
    '-nostdin',
    '-i',
    rawPath,
    '-vn',
    '-ac',
    '1',
    '-ar',
    '16000',
    '-b:a',
    `${Math.round(AUDIO_BITRATE_BPS / 1000)}k`,
    '-f',
    'mp3',
    '-y',
    mp3Path,
  ];
  await new Promise<void>((resolve, reject) => {
    execFile(
      bin,
      args,
      { timeout: FFMPEG_TIMEOUT_MS, maxBuffer: 8 * 1024 * 1024, windowsHide: true },
      (err, _stdout, stderr) => {
        if (err) {
          const msg = String(stderr || err.message).slice(-300).trim();
          reject(new Error(`ffmpeg: ${msg || err.message}`));
        } else resolve();
      }
    );
  });
  return mp3Path;
}

/** Decode a client-staged container (dir/source.mp4) the same local way. */
async function decodeClientMedia(dir: string): Promise<string> {
  const bin = ffmpegBinary();
  if (!bin) throw new Error('ffmpeg binary unavailable');
  const mp3Path = path.join(dir, 'audio.mp3');
  const args = [
    '-hide_banner',
    '-loglevel',
    'error',
    '-nostdin',
    '-i',
    path.join(dir, 'source.mp4'),
    '-vn',
    '-ac',
    '1',
    '-ar',
    '16000',
    '-b:a',
    `${Math.round(AUDIO_BITRATE_BPS / 1000)}k`,
    '-f',
    'mp3',
    '-y',
    mp3Path,
  ];
  await new Promise<void>((resolve, reject) => {
    execFile(
      bin,
      args,
      { timeout: FFMPEG_TIMEOUT_MS, maxBuffer: 8 * 1024 * 1024, windowsHide: true },
      (err, _stdout, stderr) => {
        if (err) {
          const msg = String(stderr || err.message).slice(-300).trim();
          reject(new Error(`ffmpeg: ${msg || err.message}`));
        } else resolve();
      }
    );
  });
  return mp3Path;
}

interface SegmentLike {
  tSec: number;
  endSec?: number;
  textDe: string;
}

/** Collapse whisper segments into caption-sized cues (merge tiny, cap length). */
function toCues(segments: SegmentLike[]): SpokenCue[] {
  const cues: SpokenCue[] = [];
  for (const s of segments) {
    const text = String(s.textDe || '').trim();
    if (!text) continue;
    const t0 = Math.max(0, Number(s.tSec) || 0);
    const t1 = Math.max(t0 + 0.6, Number(s.endSec) || t0 + 2);
    const last = cues[cues.length - 1];
    // Merge fragments shorter than a natural caption (≤3 words) into the previous cue.
    if (last && text.split(/\s+/).length <= 3 && t0 - last.t1 < 1.2) {
      last.de = `${last.de} ${text}`.trim();
      last.t1 = t1;
      continue;
    }
    cues.push({ t0: Math.round(t0 * 10) / 10, t1: Math.round(t1 * 10) / 10, de: text });
    if (cues.length >= MAX_CUES) break;
  }
  return cues;
}

const TRANSIENT_RE = /HTTP \d{3}|ffmpeg|ECONN|ETIMEDOUT|fetch failed|network|فارغ تقريبًا|أثناء تنزيل/;

async function runOnce(videoUrl: string, dir: string, hasClientBuffer = false): Promise<SpokenCaptionsState> {
  const outFile = hasClientBuffer
    ? await decodeClientMedia(dir)
    : await extractAudio(videoUrl, dir);
  const stat = await fs.stat(outFile);
  if (stat.size < 20_000) {
    return { status: 'unavailable', reason: 'لا يوجد مسار صوتي منطوق داخل هذا الفيديو.' };
  }
  // CBR math: exact second offset for every byte cut.
  const totalDurationSec = (stat.size * 8) / AUDIO_BITRATE_BPS;
  const buffers: Array<{ buf: Buffer; offsetSec: number }> = [];
  const raw = await fs.readFile(outFile);
  for (let i = 0, c = 0; i < raw.length && c < MAX_CHUNKS; i += CHUNK_BYTES, c++) {
    const slice = raw.subarray(i, Math.min(raw.length, i + CHUNK_BYTES));
    if (slice.length < 8_000) break;
    buffers.push({ buf: slice, offsetSec: (i * 8) / AUDIO_BITRATE_BPS });
  }
  const segments: SegmentLike[] = [];
  let provider = '';
  for (let i = 0; i < buffers.length; i++) {
    const out = await transcribeAudioBuffer({
      audioBuffer: buffers[i].buf,
      mimeType: 'audio/mpeg',
      fileName: `cc_${i + 1}.mp3`,
      offsetSec: buffers[i].offsetSec,
    });
    provider = provider || out.providerName || '';
    segments.push(...(out.segments || []));
    if (!out.segments?.length && out.textDe?.trim()) {
      // Provider without segment timing: spread its text across the chunk window.
      const t0 = buffers[i].offsetSec;
      const t1 = Math.min(totalDurationSec, t0 + (buffers[i].buf.length * 8) / AUDIO_BITRATE_BPS);
      segments.push({ tSec: t0, endSec: t1, textDe: out.textDe.trim() });
    }
  }
  const cues = toCues(segments);
  if (cues.length === 0) {
    return { status: 'unavailable', reason: 'تعذر التعرف على كلام منطوق واضح داخل هذا المقطع.' };
  }
  return { status: 'ready', cues, provider };
}

async function processJob(videoUrl: string, clientBuffer?: Buffer): Promise<SpokenCaptionsState> {
  const key = cacheKey(videoUrl);
  const dir = path.join(os.tmpdir(), `df-cc-${key.replace(/[^a-z0-9]/gi, '').slice(-40) || 'v'}`);
  try {
    await fs.mkdir(dir, { recursive: true });
    if (clientBuffer) {
      // Client-staged media: the device (residential IP) downloaded the
      // publisher clip because some publisher CDNs block datacenter IPs.
      await fs.writeFile(path.join(dir, 'source.mp4'), clientBuffer);
    }
    let last: SpokenCaptionsState | null = null;
    // Two attempts: publisher CDNs occasionally 404/drop one request.
    for (let attempt = 0; attempt < 2; attempt++) {
      if (attempt > 0) await new Promise((r) => setTimeout(r, 3500));
      try {
        last = await runOnce(videoUrl, dir, Boolean(clientBuffer));
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        if (/GEMINI_API_KEY|GROQ_API_KEY|OPENAI_API_KEY|DEEPGRAM_API_KEY|unconfigured/i.test(msg)) {
          last = { status: 'unavailable', reason: 'التفريغ الصوتي يتطلب ضبط مفتاح مزود على الخادم.' };
          break;
        }
        last = { status: 'unavailable', reason: `تعذر تحليل الكلام المنطوق: ${msg.slice(0, 120)}` };
      }
      if (last.status === 'ready') return last;
      if (last.status === 'unavailable' && !TRANSIENT_RE.test(last.reason || '')) return last;
    }
    return last as SpokenCaptionsState;
  } finally {
    fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

function pumpQueue(): void {
  if (jobActive || jobQueue.length === 0) return;
  const job = jobQueue.shift() as { url: string; buf?: Buffer };
  jobActive = true;
  processJob(job.url, job.buf)
    .then((state) => {
      cache.set(cacheKey(job.url), { state, at: Date.now() });
    })
    .catch((e) => {
      cache.set(cacheKey(job.url), {
        state: { status: 'unavailable', reason: e instanceof Error ? e.message.slice(0, 120) : 'خطأ' },
        at: Date.now(),
      });
    })
    .finally(() => {
      jobActive = false;
      inflight.delete(cacheKey(job.url));
      pumpQueue();
    });
}

/** Public API — never throws, never blocks: returns the current honest state. */
export function getSpokenCaptions(videoUrl: string): SpokenCaptionsState {
  if (!isAllowedCaptionSource(videoUrl)) {
    return { status: 'unavailable', reason: 'مصدر الفيديو غير مسموح للتفريغ الصوتي.' };
  }
  const key = cacheKey(videoUrl);
  const cached = cacheGet(key);
  if (cached) return cached;
  if (!ffmpegBinary()) {
    return { status: 'unavailable', reason: 'محرك استخراج الصوت غير متاح على هذا الخادم.' };
  }
  if (inflight.has(key)) {
    const pos = jobQueue.findIndex((j) => cacheKey(j.url) === key);
    return pos >= 0 ? { status: 'queued', position: pos + 1 } : { status: 'processing' };
  }
  inflight.add(key);
  cache.set(key, { state: { status: 'processing' }, at: Date.now() });
  jobQueue.push({ url: videoUrl });
  pumpQueue();
  return { status: 'processing' };
}

const CLIENT_STAGE_MAX_BYTES = 48 * 1024 * 1024;

/**
 * Client-staged pipeline: some publisher CDNs (ARD/tagesschau) block
 * datacenter IPs outright, while the user's own device downloads and plays
 * the very same clip. The reader fetches the smallest rendition in the
 * browser (CORS is open on these CDNs) and hands the bytes here; the server
 * decodes and transcribes them through the normal pipeline and caches the
 * cues under the original video URL.
 */
export function stageFromClient(videoUrl: string, buf: Buffer): SpokenCaptionsState {
  if (!isAllowedCaptionSource(videoUrl)) {
    return { status: 'unavailable', reason: 'مصدر الفيديو غير مسموح للتفريغ الصوتي.' };
  }
  if (!ffmpegBinary()) {
    return { status: 'unavailable', reason: 'محرك استخراج الصوت غير متاح على هذا الخادم.' };
  }
  if (buf.length < 20_000) {
    return { status: 'unavailable', reason: 'المقطع المرفوع من الجهاز فارغ.' };
  }
  if (buf.length > CLIENT_STAGE_MAX_BYTES) {
    return {
      status: 'unavailable',
      reason: 'المقطع أطول من حد التفريغ الصوتي الآلي (يحتاج أكثر من 48 ميجابايت).',
    };
  }
  const key = cacheKey(videoUrl);
  const cached = cacheGet(key);
  if (cached && cached.status === 'ready') return cached;
  if (inflight.has(key)) return { status: 'processing' };
  inflight.add(key);
  cache.set(key, { state: { status: 'processing' }, at: Date.now() });
  jobQueue.push({ url: videoUrl, buf });
  pumpQueue();
  return { status: 'processing' };
}

/** Debug counters (wired into /api/debug/tsvideo-style introspection if needed). */
export const spokenCaptionsDebug = {
  get size() {
    return cache.size;
  },
  get queue() {
    return jobQueue.length;
  },
};
