import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { ProviderCancelledError, getBestActiveTextProvider } from './aiProviders.js';
import {
  JobCancelledError,
  generateLearningLesson,
  makeContentHash,
} from './learningEngine.js';
import type {
  ExtractionStatus,
  LearningContentInput,
  LearningJobStage,
  LearningJobStatus,
  LearningLesson,
} from '../src/types/media.js';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const JOBS_STORE_PATH = path.join(DATA_DIR, 'deutschflow-learning-jobs.json');
const MAX_PERSISTED_LESSONS = 60;
const MAX_STORED_JOBS = 100;
const FALLBACK_DISK_TTL_MS = 20 * 60 * 1000;

interface PersistedJobStore {
  lessons: Record<string, LearningLesson>;
  jobs: Record<string, LearningJobStatus>;
}

const STAGE_LABELS: Record<LearningJobStage, { ar: string; en: string }> = {
  queued: { ar: 'في قائمة الانتظار...', en: 'Queued...' },
  extracting: { ar: 'استخراج النص الحقيقي للمصدر...', en: 'Extracting authentic source text...' },
  transcribing: { ar: 'تفريغ الصوت الألماني حرفياً...', en: 'Transcribing German audio...' },
  analyzing_language: { ar: 'المرحلة 1: فهم المصدر وتحليل السياق...', en: 'Stage 1: Understanding source & context...' },
  translating_arabic: { ar: 'المرحلة 2–3: التحليل اللغوي والشرح العربي...', en: 'Stages 2–3: Linguistic & Arabic analysis...' },
  generating_modules: { ar: 'المرحلة 4–5: بناء الوحدات والاختبارات...', en: 'Stages 4–5: Building modules & assessments...' },
  validating: { ar: 'المرحلة 6: التحقق من القواعد والأمانة اللغوية...', en: 'Stage 6: Validating grounding & accuracy...' },
  finalizing: { ar: 'اللمسات الأخيرة وحفظ الدرس...', en: 'Finalizing interactive lesson...' },
  completed: { ar: 'اكتمل بناء الدرس التفاعلي بنجاح.', en: 'Interactive lesson ready.' },
  failed: { ar: 'تعذر إكمال بناء الدرس.', en: 'Lesson generation failed.' },
  cancelled: { ar: 'تم إيقاف بناء الدرس.', en: 'Lesson generation cancelled.' },
};

const jobsMap = new Map<string, LearningJobStatus>();
const lessonsMap = new Map<string, LearningLesson>();
const abortControllers = new Map<string, AbortController>();
let loadedFromDisk = false;
let writePending: ReturnType<typeof setTimeout> | null = null;

function ensureLoaded() {
  if (loadedFromDisk) return;
  loadedFromDisk = true;
  try {
    if (!fs.existsSync(JOBS_STORE_PATH)) return;
    const raw = fs.readFileSync(JOBS_STORE_PATH, 'utf8');
    const parsed = JSON.parse(raw) as Partial<PersistedJobStore>;
    const now = Date.now();
    if (parsed.lessons && typeof parsed.lessons === 'object') {
      for (const [k, lesson] of Object.entries(parsed.lessons)) {
        if (!lesson?.lessonId) continue;
        // Do not keep stale offline_fallback lessons forever across quota/key fixes
        if (lesson.aiStatus === 'offline_fallback') {
          const age = now - new Date(lesson.createdAt || 0).getTime();
          if (age > FALLBACK_DISK_TTL_MS) continue;
        }
        lessonsMap.set(k, lesson);
      }
    }
    if (parsed.jobs && typeof parsed.jobs === 'object') {
      for (const [id, job] of Object.entries(parsed.jobs)) {
        if (!job?.jobId) continue;
        // Any previously 'running' job from before a server restart cannot resume
        if (job.status === 'running') {
          job.status = 'failed';
          job.stage = 'failed';
          job.stageLabelAr = 'توقفت العملية بسبب إعادة تشغيل الخادم؛ يرجى إعادة المحاولة.';
          job.stageLabelEn = 'Interrupted by server restart; please retry.';
        }
        jobsMap.set(id, job);
      }
    }
  } catch {
    // Corrupted store should never crash boot
  }
}

function schedulePersist() {
  if (writePending) return;
  writePending = setTimeout(() => {
    writePending = null;
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      while (lessonsMap.size > MAX_PERSISTED_LESSONS) {
        const oldest = lessonsMap.keys().next().value;
        if (oldest) lessonsMap.delete(oldest);
      }
      while (jobsMap.size > MAX_STORED_JOBS) {
        const oldest = jobsMap.keys().next().value;
        if (oldest) jobsMap.delete(oldest);
      }
      const payload: PersistedJobStore = {
        lessons: Object.fromEntries(lessonsMap.entries()),
        jobs: Object.fromEntries(jobsMap.entries()),
      };
      const tmp = `${JOBS_STORE_PATH}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(payload), 'utf8');
      fs.renameSync(tmp, JOBS_STORE_PATH);
    } catch {
      // Best effort persistence
    }
  }, 400);
}

function updateJobStage(
  jobId: string,
  stage: LearningJobStage,
  progressPct: number,
  extractionStatus?: ExtractionStatus
) {
  const job = jobsMap.get(jobId);
  if (!job || job.status !== 'running') return;
  const labels = STAGE_LABELS[stage];
  if (!job.completedStages.includes(job.stage) && job.stage !== stage) {
    job.completedStages.push(job.stage);
  }
  job.stage = stage;
  job.stageLabelAr = labels.ar;
  job.stageLabelEn = labels.en;
  job.progressPct = Math.max(job.progressPct, Math.min(99, progressPct));
  if (extractionStatus) job.extractionStatus = extractionStatus;
  job.updatedAt = new Date().toISOString();
}

export function enqueueOrGetLearningJob(
  input: LearningContentInput,
  rateKey: string
): LearningJobStatus {
  ensureLoaded();
  const contentKey = makeContentHash(input);
  const now = new Date().toISOString();

  // 1. Check persistent/memory lesson cache unless forceRefresh
  if (!input.forceRefresh) {
    const cachedLesson = lessonsMap.get(contentKey);
    if (cachedLesson) {
      const bestActive = getBestActiveTextProvider();
      const shouldBypassStaleFallback =
        cachedLesson.aiStatus === 'offline_fallback' && bestActive?.healthStatus === 'verified';
      const isFreshFallback =
        cachedLesson.aiStatus !== 'offline_fallback' ||
        (!shouldBypassStaleFallback &&
          Date.now() - new Date(cachedLesson.createdAt || 0).getTime() < FALLBACK_DISK_TTL_MS);
      if (isFreshFallback) {
        const jobId = `job_hit_${crypto.randomBytes(4).toString('hex')}`;
        const completedJob: LearningJobStatus = {
          jobId,
          contentKey,
          status: 'completed',
          stage: 'completed',
          stageLabelAr: STAGE_LABELS.completed.ar,
          stageLabelEn: STAGE_LABELS.completed.en,
          progressPct: 100,
          completedStages: [
            'queued',
            'extracting',
            'analyzing_language',
            'translating_arabic',
            'generating_modules',
            'validating',
            'finalizing',
          ],
          extractionStatus: cachedLesson.extractionReport?.status,
          createdAt: now,
          updatedAt: now,
          lesson: { ...cachedLesson, cached: true },
        };
        jobsMap.set(jobId, completedJob);
        return completedJob;
      }
    }

    // 2. Coalesce onto an already-running job for the exact same contentKey
    for (const existing of jobsMap.values()) {
      if (existing.contentKey === contentKey && existing.status === 'running') {
        return { ...existing, duplicateCoalesced: true };
      }
    }
  }

  // 3. Create new async job
  const jobId = `job_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
  const job: LearningJobStatus = {
    jobId,
    contentKey,
    status: 'running',
    stage: 'queued',
    stageLabelAr: STAGE_LABELS.queued.ar,
    stageLabelEn: STAGE_LABELS.queued.en,
    progressPct: 5,
    completedStages: [],
    createdAt: now,
    updatedAt: now,
  };
  jobsMap.set(jobId, job);

  const controller = new AbortController();
  abortControllers.set(jobId, controller);
  schedulePersist();

  void (async () => {
    try {
      const result = await generateLearningLesson(input, rateKey, {
        signal: controller.signal,
        onProgress: (stage, pct, extStatus) => {
          updateJobStage(jobId, stage, pct, extStatus);
        },
      });

      const target = jobsMap.get(jobId);
      if (!target || target.status === 'cancelled') return;

      if (result.ok) {
        if (!target.completedStages.includes(target.stage)) {
          target.completedStages.push(target.stage);
        }
        target.status = 'completed';
        target.stage = 'completed';
        target.stageLabelAr = STAGE_LABELS.completed.ar;
        target.stageLabelEn = STAGE_LABELS.completed.en;
        target.progressPct = 100;
        target.extractionStatus = result.lesson.extractionReport?.status;
        target.lesson = result.lesson;
        target.updatedAt = new Date().toISOString();
        lessonsMap.set(contentKey, result.lesson);
      } else {
        target.status = 'failed';
        target.stage = 'failed';
        target.stageLabelAr = STAGE_LABELS.failed.ar;
        target.stageLabelEn = STAGE_LABELS.failed.en;
        target.error = result.error;
        target.updatedAt = new Date().toISOString();
      }
      schedulePersist();
    } catch (err) {
      const target = jobsMap.get(jobId);
      if (!target) return;
      if (
        err instanceof JobCancelledError ||
        err instanceof ProviderCancelledError ||
        target.status === 'cancelled'
      ) {
        target.status = 'cancelled';
        target.stage = 'cancelled';
        target.stageLabelAr = STAGE_LABELS.cancelled.ar;
        target.stageLabelEn = STAGE_LABELS.cancelled.en;
      } else {
        target.status = 'failed';
        target.stage = 'failed';
        target.stageLabelAr = STAGE_LABELS.failed.ar;
        target.stageLabelEn = STAGE_LABELS.failed.en;
        target.error = err instanceof Error ? err.message : 'Unexpected lesson engine failure';
      }
      target.updatedAt = new Date().toISOString();
      schedulePersist();
    } finally {
      abortControllers.delete(jobId);
    }
  })();

  return job;
}

export function getLearningJob(jobId: string): LearningJobStatus | null {
  ensureLoaded();
  return jobsMap.get(jobId) || null;
}

export function cancelLearningJob(jobId: string): LearningJobStatus | null {
  ensureLoaded();
  const job = jobsMap.get(jobId);
  if (!job) return null;
  if (job.status === 'running') {
    const controller = abortControllers.get(jobId);
    controller?.abort();
    abortControllers.delete(jobId);
    job.status = 'cancelled';
    job.stage = 'cancelled';
    job.stageLabelAr = STAGE_LABELS.cancelled.ar;
    job.stageLabelEn = STAGE_LABELS.cancelled.en;
    job.updatedAt = new Date().toISOString();
    schedulePersist();
  }
  return job;
}
