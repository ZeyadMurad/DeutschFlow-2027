// DeutschFlow Live Community — Private Meeting Recording Storage & FFmpeg Validation (§6, §11).
//
// Security guarantees:
// - Strict regex sanitization of recording IDs (zero path traversal).
// - Private storage outside static/public folders (local disk or optional S3/R2).
// - Signed time-limited HMAC playback/download tokens (never guessable public URLs).
// - ffmpeg-static verification before marking any recording 'ready'.

import { spawn } from 'child_process';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type express from 'express';
import ffmpegPath from 'ffmpeg-static';
import { getAuthSigningSecret } from './webauthn.js';

const SAFE_ID_RE = /^[A-Za-z0-9_-]{6,64}$/;

export function getRecordingsRootDir(): string {
  const custom = (process.env.RECORDINGS_STORAGE_DIR || '').trim();
  if (custom) return path.resolve(custom);
  return path.resolve(process.cwd(), 'data', 'live-recordings');
}

export function getMaxRecordingBytes(): number {
  const mb = Math.min(1024, Math.max(10, Number(process.env.RECORDING_MAX_MB || 250) || 250));
  return mb * 1024 * 1024;
}

export function getRecordingRetentionDays(): number {
  return Math.min(365, Math.max(1, Number(process.env.RECORDING_RETENTION_DAYS || 30) || 30));
}

export function isS3RecordingConfigured(): boolean {
  return Boolean(
    process.env.RECORDING_S3_ENDPOINT &&
      process.env.RECORDING_S3_BUCKET &&
      process.env.RECORDING_S3_ACCESS_KEY_ID &&
      process.env.RECORDING_S3_SECRET_ACCESS_KEY
  );
}

export function sanitizeRecordingId(raw: string): string | null {
  const s = String(raw || '').trim();
  return SAFE_ID_RE.test(s) ? s : null;
}

function ensurePrivateDir(dir: string): void {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
}

export function getTempChunksDir(recId: string): string {
  const safe = sanitizeRecordingId(recId);
  if (!safe) throw new Error('Invalid recording id');
  const dir = path.join(getRecordingsRootDir(), 'tmp', safe);
  ensurePrivateDir(dir);
  return dir;
}

export function getFinalLocalPath(recId: string, ext = 'webm'): string {
  const safe = sanitizeRecordingId(recId);
  if (!safe) throw new Error('Invalid recording id');
  const cleanExt = ext === 'mp4' ? 'mp4' : 'webm';
  const dir = path.join(getRecordingsRootDir(), 'files');
  ensurePrivateDir(dir);
  return path.join(dir, `${safe}.${cleanExt}`);
}

export async function writeRecordingChunk(
  recId: string,
  seq: number,
  bytes: Buffer
): Promise<{ totalBytes: number; path: string }> {
  const safe = sanitizeRecordingId(recId);
  if (!safe) throw new Error('Invalid recording id');
  if (!Number.isInteger(seq) || seq < 0 || seq > 100_000) {
    throw new Error('Invalid chunk sequence');
  }
  const maxBytes = getMaxRecordingBytes();
  const dir = getTempChunksDir(safe);
  const existing = fs.readdirSync(dir);
  let total = 0;
  for (const name of existing) {
    try {
      const st = fs.statSync(path.join(dir, name));
      total += st.size;
    } catch {
      // ignore race
    }
  }
  if (total + bytes.length > maxBytes) {
    throw new Error('RECORDING_SIZE_LIMIT_EXCEEDED');
  }
  const chunkFile = path.join(dir, `${String(seq).padStart(7, '0')}.part`);
  await fs.promises.writeFile(chunkFile, bytes, { mode: 0o600 });
  return { totalBytes: total + bytes.length, path: chunkFile };
}

export async function cleanupTempChunks(recId: string): Promise<void> {
  const safe = sanitizeRecordingId(recId);
  if (!safe) return;
  const dir = path.join(getRecordingsRootDir(), 'tmp', safe);
  try {
    await fs.promises.rm(dir, { recursive: true, force: true });
  } catch {
    // ignore cleanup failure
  }
}

export async function deleteLocalRecordingFile(storageKey: string): Promise<void> {
  if (!storageKey) return;
  const baseDir = path.join(getRecordingsRootDir(), 'files');
  const resolved = path.resolve(baseDir, path.basename(storageKey));
  if (!resolved.startsWith(baseDir + path.sep)) return;
  try {
    await fs.promises.rm(resolved, { force: true });
  } catch {
    // ignore
  }
}

function runFfmpeg(args: string[], timeoutMs = 45_000): Promise<{ code: number; stderr: string }> {
  return new Promise((resolve) => {
    const bin = typeof ffmpegPath === 'string' && ffmpegPath ? ffmpegPath : 'ffmpeg';
    let stderr = '';
    const proc = spawn(bin, args, { stdio: ['ignore', 'ignore', 'pipe'] });
    const timer = setTimeout(() => {
      try {
        proc.kill('SIGKILL');
      } catch {
        // ignore
      }
      resolve({ code: -1, stderr: stderr + '\nffmpeg timed out' });
    }, timeoutMs);
    proc.stderr?.on('data', (d) => {
      if (stderr.length < 16_000) stderr += d.toString();
    });
    proc.on('error', (err) => {
      clearTimeout(timer);
      resolve({ code: -1, stderr: err.message });
    });
    proc.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code: code ?? -1, stderr });
    });
  });
}

function parseDurationFromFfmpegStderr(stderr: string): number {
  const m = /Duration:\s*(\d{2}):(\d{2}):(\d{2}(?:\.\d+)?)/.exec(stderr);
  if (m) {
    const h = Number(m[1]) || 0;
    const min = Number(m[2]) || 0;
    const sec = Number(m[3]) || 0;
    return Math.max(0, Math.round(h * 3600 + min * 60 + sec));
  }
  const timeMatches = [...stderr.matchAll(/time=(\d{2}):(\d{2}):(\d{2}(?:\.\d+)?)/g)];
  if (timeMatches.length > 0) {
    const last = timeMatches[timeMatches.length - 1];
    const h = Number(last[1]) || 0;
    const min = Number(last[2]) || 0;
    const sec = Number(last[3]) || 0;
    return Math.max(0, Math.round(h * 3600 + min * 60 + sec));
  }
  return 0;
}

// ---------------------------------------------------------------------------
// Minimal AWS SigV4 client for S3 / Cloudflare R2 (when configured via env)
// ---------------------------------------------------------------------------

function hmacSha256(key: Buffer | string, data: string): Buffer {
  return crypto.createHmac('sha256', key).update(data).digest();
}

function sha256Hex(data: Buffer | string): string {
  return crypto.createHash('sha256').update(data).digest('hex');
}

function getSigV4Key(secretKey: string, dateStamp: string, region: string, service: string): Buffer {
  const kDate = hmacSha256(`AWS4${secretKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, region);
  const kService = hmacSha256(kRegion, service);
  return hmacSha256(kService, 'aws4_request');
}

function encodeS3Key(key: string): string {
  return key
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/');
}

async function s3SignedRequest(
  method: 'PUT' | 'GET' | 'DELETE',
  objectKey: string,
  body?: Buffer,
  contentType?: string
): Promise<Response> {
  const endpoint = new URL(process.env.RECORDING_S3_ENDPOINT!);
  const bucket = process.env.RECORDING_S3_BUCKET!;
  const region = (process.env.RECORDING_S3_REGION || 'auto').trim();
  const accessKey = process.env.RECORDING_S3_ACCESS_KEY_ID!;
  const secretKey = process.env.RECORDING_S3_SECRET_ACCESS_KEY!;

  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const payloadHash = body ? sha256Hex(body) : sha256Hex('');
  const basePath = endpoint.pathname.replace(/\/+$/, '');
  const canonicalUri = `${basePath}/${encodeURIComponent(bucket)}/${encodeS3Key(objectKey)}`;
  const host = endpoint.host;

  const headers: Record<string, string> = {
    host,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
  };
  if (contentType) headers['content-type'] = contentType;

  const sortedKeys = Object.keys(headers).sort();
  const canonicalHeaders = sortedKeys.map((k) => `${k}:${headers[k]}\n`).join('');
  const signedHeaders = sortedKeys.join(';');
  const canonicalRequest = [method, canonicalUri, '', canonicalHeaders, signedHeaders, payloadHash].join('\n');
  const credentialScope = `${dateStamp}/${region}/s3/aws4_request`;
  const stringToSign = ['AWS4-HMAC-SHA256', amzDate, credentialScope, sha256Hex(canonicalRequest)].join('\n');
  const signingKey = getSigV4Key(secretKey, dateStamp, region, 's3');
  const signature = crypto.createHmac('sha256', signingKey).update(stringToSign).digest('hex');
  const authorization = `AWS4-HMAC-SHA256 Credential=${accessKey}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

  const targetUrl = `${endpoint.origin}${canonicalUri}`;
  const reqHeaders: Record<string, string> = {
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
    Authorization: authorization,
  };
  if (contentType) reqHeaders['content-type'] = contentType;

  return fetch(targetUrl, {
    method,
    headers: reqHeaders,
    body: body ? new Uint8Array(body) : undefined,
  });
}

export function generateS3PresignedGetUrl(objectKey: string, ttlSeconds = 300): string | null {
  if (!isS3RecordingConfigured()) return null;
  const endpoint = new URL(process.env.RECORDING_S3_ENDPOINT!);
  const bucket = process.env.RECORDING_S3_BUCKET!;
  const region = (process.env.RECORDING_S3_REGION || 'auto').trim();
  const accessKey = process.env.RECORDING_S3_ACCESS_KEY_ID!;
  const secretKey = process.env.RECORDING_S3_SECRET_ACCESS_KEY!;

  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const credentialScope = `${dateStamp}/${region}/s3/aws4_request`;
  const basePath = endpoint.pathname.replace(/\/+$/, '');
  const canonicalUri = `${basePath}/${encodeURIComponent(bucket)}/${encodeS3Key(objectKey)}`;
  const qp = new URLSearchParams({
    'X-Amz-Algorithm': 'AWS4-HMAC-SHA256',
    'X-Amz-Credential': `${accessKey}/${credentialScope}`,
    'X-Amz-Date': amzDate,
    'X-Amz-Expires': String(Math.min(3600, Math.max(60, ttlSeconds))),
    'X-Amz-SignedHeaders': 'host',
  });
  // Sort query params by key per SigV4
  const sortedParams = [...qp.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join('&');
  const canonicalRequest = ['GET', canonicalUri, sortedParams, `host:${endpoint.host}\n`, 'host', 'UNSIGNED-PAYLOAD'].join(
    '\n'
  );
  const stringToSign = ['AWS4-HMAC-SHA256', amzDate, credentialScope, sha256Hex(canonicalRequest)].join('\n');
  const signingKey = getSigV4Key(secretKey, dateStamp, region, 's3');
  const signature = crypto.createHmac('sha256', signingKey).update(stringToSign).digest('hex');
  return `${endpoint.origin}${canonicalUri}?${sortedParams}&X-Amz-Signature=${signature}`;
}

export async function deleteS3RecordingObject(objectKey: string): Promise<void> {
  if (!isS3RecordingConfigured() || !objectKey) return;
  try {
    await s3SignedRequest('DELETE', objectKey);
  } catch {
    // best-effort cleanup
  }
}

// ---------------------------------------------------------------------------
// Finalization & Validation
// ---------------------------------------------------------------------------

export async function finalizeUploadedRecording(
  recId: string,
  mimeTypeHint = 'video/webm',
  durationHintSec = 0
): Promise<{
  ok: boolean;
  driver: 'local' | 's3';
  storageKey: string;
  sizeBytes: number;
  durationSeconds: number;
  mimeType: string;
  errorReason?: string;
}> {
  const safe = sanitizeRecordingId(recId);
  if (!safe) {
    return { ok: false, driver: 'local', storageKey: '', sizeBytes: 0, durationSeconds: 0, mimeType: 'video/webm', errorReason: 'Invalid recording ID' };
  }
  const tmpDir = getTempChunksDir(safe);
  const files = (await fs.promises.readdir(tmpDir))
    .filter((f) => f.endsWith('.part'))
    .sort();

  if (files.length === 0) {
    await cleanupTempChunks(safe);
    return {
      ok: false,
      driver: 'local',
      storageKey: '',
      sizeBytes: 0,
      durationSeconds: 0,
      mimeType: 'video/webm',
      errorReason: 'NO_MEDIA_CHUNKS',
    };
  }

  const rawJoined = path.join(tmpDir, 'raw.webm');
  const finalExt = mimeTypeHint.includes('mp4') ? 'mp4' : 'webm';
  const finalLocal = getFinalLocalPath(safe, finalExt);

  try {
    const outStream = fs.createWriteStream(rawJoined, { mode: 0o600 });
    for (const f of files) {
      const data = await fs.promises.readFile(path.join(tmpDir, f));
      if (!outStream.write(data)) {
        await new Promise<void>((resolve) => outStream.once('drain', resolve));
      }
    }
    await new Promise<void>((resolve, reject) => {
      outStream.on('error', reject);
      outStream.end(() => resolve());
    });

    const rawStat = await fs.promises.stat(rawJoined);
    if (rawStat.size < 512) {
      await cleanupTempChunks(safe);
      return {
        ok: false,
        driver: 'local',
        storageKey: '',
        sizeBytes: 0,
        durationSeconds: 0,
        mimeType: 'video/webm',
        errorReason: 'EMPTY_RECORDING_STREAM',
      };
    }

    // Remux via ffmpeg-static to normalize seekable cluster/duration cues and verify valid media
    const remuxArgs =
      finalExt === 'mp4'
        ? ['-y', '-i', rawJoined, '-c', 'copy', '-movflags', '+faststart', finalLocal]
        : ['-y', '-i', rawJoined, '-c', 'copy', finalLocal];
    const remux = await runFfmpeg(remuxArgs);

    let validatedFile = finalLocal;
    let detectedDuration = parseDurationFromFfmpegStderr(remux.stderr);
    if (remux.code !== 0 || !fs.existsSync(finalLocal) || fs.statSync(finalLocal).size < 512) {
      // Fallback: inspect rawJoined directly with ffmpeg null-muxer to confirm integrity
      const probe = await runFfmpeg(['-v', 'info', '-i', rawJoined, '-f', 'null', '-']);
      if (probe.code !== 0) {
        await cleanupTempChunks(safe);
        await deleteLocalRecordingFile(path.basename(finalLocal));
        return {
          ok: false,
          driver: 'local',
          storageKey: '',
          sizeBytes: 0,
          durationSeconds: 0,
          mimeType: 'video/webm',
          errorReason: 'CORRUPT_OR_INVALID_MEDIA',
        };
      }
      detectedDuration = detectedDuration || parseDurationFromFfmpegStderr(probe.stderr);
      await fs.promises.copyFile(rawJoined, finalLocal);
      validatedFile = finalLocal;
    }

    if (detectedDuration <= 0 && durationHintSec > 0) {
      detectedDuration = Math.round(durationHintSec);
    }
    const stat = await fs.promises.stat(validatedFile);
    const mimeType = finalExt === 'mp4' ? 'video/mp4' : 'video/webm';

    if (isS3RecordingConfigured()) {
      const s3Key = `live-recordings/${safe}.${finalExt}`;
      const body = await fs.promises.readFile(validatedFile);
      const putRes = await s3SignedRequest('PUT', s3Key, body, mimeType);
      if (putRes.ok) {
        await cleanupTempChunks(safe);
        await deleteLocalRecordingFile(path.basename(validatedFile));
        return {
          ok: true,
          driver: 's3',
          storageKey: s3Key,
          sizeBytes: stat.size,
          durationSeconds: detectedDuration,
          mimeType,
        };
      }
      // If S3 upload failed, preserve validated local file as safe fallback instead of losing recording
      console.warn('[recordings] S3 PUT failed with status', putRes.status, '— keeping local validated file');
    }

    await cleanupTempChunks(safe);
    return {
      ok: true,
      driver: 'local',
      storageKey: path.basename(validatedFile),
      sizeBytes: stat.size,
      durationSeconds: detectedDuration,
      mimeType,
    };
  } catch (err) {
    await cleanupTempChunks(safe);
    return {
      ok: false,
      driver: 'local',
      storageKey: '',
      sizeBytes: 0,
      durationSeconds: 0,
      mimeType: 'video/webm',
      errorReason: err instanceof Error ? err.message.slice(0, 120) : 'FINALIZE_FAILED',
    };
  }
}

// ---------------------------------------------------------------------------
// Signed time-limited playback / download URL tokens
// ---------------------------------------------------------------------------

export interface RecordingStreamClaims {
  recId: string;
  userId: string;
  download: boolean;
  exp: number;
}

export function signRecordingStreamToken(claims: Omit<RecordingStreamClaims, 'exp'>, ttlMs = 15 * 60_000): string {
  const payload: RecordingStreamClaims = {
    recId: claims.recId,
    userId: claims.userId,
    download: Boolean(claims.download),
    exp: Date.now() + ttlMs,
  };
  const b64 = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto
    .createHmac('sha256', getAuthSigningSecret())
    .update(`rec_stream:${b64}`)
    .digest('base64url');
  return `${b64}.${sig}`;
}

export function verifyRecordingStreamToken(token: string): RecordingStreamClaims | null {
  try {
    const parts = String(token || '').split('.');
    if (parts.length !== 2) return null;
    const [b64, sig] = parts;
    const expected = crypto
      .createHmac('sha256', getAuthSigningSecret())
      .update(`rec_stream:${b64}`)
      .digest('base64url');
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    const parsed = JSON.parse(Buffer.from(b64, 'base64url').toString('utf8')) as RecordingStreamClaims;
    if (!parsed.recId || !parsed.userId || typeof parsed.exp !== 'number' || parsed.exp < Date.now()) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function streamLocalRecordingFile(
  req: express.Request,
  res: express.Response,
  storageKey: string,
  mimeType: string,
  downloadFilename?: string
): boolean {
  const baseDir = path.join(getRecordingsRootDir(), 'files');
  const fullPath = path.resolve(baseDir, path.basename(storageKey));
  if (!fullPath.startsWith(baseDir + path.sep) || !fs.existsSync(fullPath)) {
    return false;
  }
  const stat = fs.statSync(fullPath);
  const total = stat.size;
  res.setHeader('Content-Type', mimeType || 'video/webm');
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (downloadFilename) {
    const safeName = downloadFilename.replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 80) || 'meeting-recording.webm';
    res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
  }

  const rangeHeader = req.headers.range;
  if (rangeHeader && /^bytes=\d*-\d*$/.test(rangeHeader)) {
    const [startStr, endStr] = rangeHeader.replace('bytes=', '').split('-');
    const start = startStr ? Math.min(total - 1, Math.max(0, Number(startStr))) : 0;
    const end = endStr ? Math.min(total - 1, Math.max(start, Number(endStr))) : total - 1;
    res.status(206);
    res.setHeader('Content-Range', `bytes ${start}-${end}/${total}`);
    res.setHeader('Content-Length', String(end - start + 1));
    fs.createReadStream(fullPath, { start, end }).pipe(res);
  } else {
    res.status(200);
    res.setHeader('Content-Length', String(total));
    fs.createReadStream(fullPath).pipe(res);
  }
  return true;
}
