// DeutschFlow Phase 3 — Live Radio Karaoke transcript engine (Brief §4).
//
// Source hierarchy (§4.4) implemented honestly:
//   Priority A — Existing timed transcripts: the provider registry below is
//   extensible; when a station/content source supplies reliable timing it is
//   returned verbatim. (Currently empty — no provider invents timing.)
//   Priority B — Live speech recognition: user-initiated capture of a short
//   window (≤ 20 s) from the station stream, transcribed through the existing
//   multi-provider transcription engine. Segments carry real timestamps
//   relative to the capture start; the client aligns them with the player.
//   Priority C — Non-synchronized fallback: clearly labeled, never faked.
//
// Cost awareness (§10.3): transcription is manual, rate-limited per learner,
// and never runs continuously in the background.

import express from 'express';
import { transcribeAudioStreamMultiProvider } from './transcriptionEngine.js';
import { getBestActiveTextProvider, probeConfiguredProviders } from './aiProviders.js';
import { verifyGermanLanguageRatio } from './transcriptionEngine.js';
import { getValidatedProfileId } from './profileRequest.js';
import type { TranscriptSegment } from '../src/types/media.js';

const MAX_CAPTURE_SECONDS = 20;
const MIN_CAPTURE_SECONDS = 8;

// Priority A — registry for externally supplied timed transcripts. Add
// providers here without touching the player: each returns sentence-level
// timing that the client displays as-is (source: 'provider_timed').
export interface TimedTranscriptProvider {
  id: string;
  /** Station ids this provider can serve (exact match on station.id). */
  stationIds: string[];
  getTimedTranscript(): Promise<{ segments: TranscriptSegment[]; fetchedAt: string } | null>;
}

export const TIMED_TRANSCRIPT_PROVIDERS: TimedTranscriptProvider[] = [];

// ---------------------------------------------------------------------------
// Per-learner rate limiting (cost guard)
// ---------------------------------------------------------------------------

interface CaptureLedger {
  timestamps: number[];
  lastCapture: number;
}
const captureLedger = new Map<string, CaptureLedger>();
const COOLDOWN_MS = 15_000;
const MAX_CAPTURES_PER_HOUR = 30;

function rateLimitStatus(profileId: string): { allowed: boolean; retryAfterMs?: number; reason?: string } {
  const now = Date.now();
  const ledger = captureLedger.get(profileId) || { timestamps: [], lastCapture: 0 };
  if (now - ledger.lastCapture < COOLDOWN_MS) {
    return { allowed: false, retryAfterMs: COOLDOWN_MS - (now - ledger.lastCapture), reason: 'cooldown' };
  }
  ledger.timestamps = ledger.timestamps.filter((t) => now - t < 60 * 60 * 1000);
  if (ledger.timestamps.length >= MAX_CAPTURES_PER_HOUR) {
    return { allowed: false, retryAfterMs: undefined, reason: 'hourly_limit' };
  }
  return { allowed: true };
}

function recordCapture(profileId: string): void {
  const now = Date.now();
  const ledger = captureLedger.get(profileId) || { timestamps: [], lastCapture: 0 };
  ledger.timestamps.push(now);
  ledger.lastCapture = now;
  captureLedger.set(profileId, ledger);
}

// Periodic cleanup so idle learners never leak memory
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of captureLedger) {
    v.timestamps = v.timestamps.filter((t) => now - t < 60 * 60 * 1000);
    if (now - v.lastCapture > 3 * 60 * 60 * 1000) captureLedger.delete(k);
  }
}, 30 * 60 * 1000).unref();

// ---------------------------------------------------------------------------
// Route factory
// ---------------------------------------------------------------------------

export function createRadioKaraokeRouter(): express.Router {
  const router = express.Router();

  router.get('/api/radio-karaoke/status', async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    let providers: Array<{ id: string; name: string; model: string }> = [];
    try {
      const snaps = await probeConfiguredProviders();
      providers = snaps.filter((s) => s.configured).map((s) => ({ id: s.id, name: s.name, model: s.model }));
    } catch {
      const best = getBestActiveTextProvider();
      providers = best ? [{ id: best.id, name: best.name, model: best.model }] : [];
    }
    res.json({
      liveTranscriptionAvailable: providers.length > 0,
      transcriptionProviders: providers,
      maxCaptureSeconds: MAX_CAPTURE_SECONDS,
      capturesPerHour: MAX_CAPTURES_PER_HOUR,
      priorityATimedProviders: TIMED_TRANSCRIPT_PROVIDERS.map((p) => p.id),
    });
  });

  // ---- Priority B: capture + transcribe a short live window ---------------
  router.post('/api/radio-karaoke/transcribe', async (req, res) => {
    const profileId = getValidatedProfileId(req);
    const body = (req.body || {}) as { streamUrl?: string; seconds?: number };
    const streamUrl = String(body.streamUrl || '').trim();
    const seconds = Math.max(MIN_CAPTURE_SECONDS, Math.min(MAX_CAPTURE_SECONDS, Math.round(Number(body.seconds) || MAX_CAPTURE_SECONDS)));

    if (!streamUrl) {
      res.status(400).json({ error: 'streamUrl is required.', code: 'MISSING_URL' });
      return;
    }
    if (profileId) {
      const rl = rateLimitStatus(profileId);
      if (!rl.allowed) {
        res.status(429).json({
          error:
            rl.reason === 'cooldown'
              ? 'لحظات قليلة — محاولة أخرى بعد ثوانٍ.'
              : 'تم الوصول للحد الأقصى للتحويل في هذه الساعة (حماية التكلفة).',
          code: rl.reason === 'cooldown' ? 'COOLDOWN' : 'HOURLY_LIMIT',
          retryAfterMs: rl.retryAfterMs,
        });
        return;
      }
    }

    const captureStartedAt = new Date().toISOString();
    try {
      const result = await transcribeAudioStreamMultiProvider(streamUrl, seconds);
      const hasSpeech =
        (result.status === 'COMPLETE' || result.status === 'PARTIAL') && result.textDe.trim().length > 0;
      if (!hasSpeech) {
        res.json({
          available: false,
          source: 'live_recognition',
          reason: result.blockReason || 'لم يتم التعرف على كلام ألماني واضح في هذه اللقطة.',
          captureStartedAt,
          captureSeconds: seconds,
        });
        return;
      }
      if (profileId) recordCapture(profileId);
      const german = verifyGermanLanguageRatio(result.textDe);
      res.json({
        available: true,
        source: 'live_recognition',
        sourceLabel: 'Live-Erkennung (KI)',
        textDe: result.textDe,
        segments: result.segments.map((s, i) => ({ ...s, sequence: s.sequence ?? i })),
        captureStartedAt,
        captureSeconds: seconds,
        partialRange: result.partialRange,
        provider: result.providerUsed,
        model: result.providerModel,
        germanRatio: german.germanSignalRatio,
        germanOk: german.isGerman,
      });
    } catch (err) {
      res.status(502).json({
        available: false,
        source: 'live_recognition',
        reason: 'تعذر تحويل لقطة الصوت الآن. جرّب محطة أخرى أو حاول لاحقاً.',
        detail: err instanceof Error ? err.message.slice(0, 140) : undefined,
        captureStartedAt,
      });
    }
  });

  // ---- Priority A lookup: provider-supplied timed transcripts --------------
  router.get('/api/radio-karaoke/timed-transcript', async (req, res) => {
    const stationId = String(req.query.stationId || '');
    const provider = TIMED_TRANSCRIPT_PROVIDERS.find((p) => p.stationIds.includes(stationId));
    if (!provider) {
      res.json({ available: false, reason: 'لا يوجد نص مزامَن رسمي لهذه المحطة.' });
      return;
    }
    try {
      const t = await provider.getTimedTranscript();
      if (!t) {
        res.json({ available: false, reason: 'تعذر جلب النص المزامَن حالياً.' });
        return;
      }
      res.json({ available: true, source: 'provider_timed', sourceLabel: 'نص مزامَن من المصدر', segments: t.segments, fetchedAt: t.fetchedAt });
    } catch {
      res.json({ available: false, reason: 'تعذر جلب النص المزامَن حالياً.' });
    }
  });

  return router;
}
