import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Clock,
  Download,
  Film,
  HardDrive,
  Loader2,
  Pause,
  Play,
  Radio,
  ShieldCheck,
  Square,
  Trash2,
  Video,
  X,
} from 'lucide-react';
import type { RoomRecordingState } from '../../services/liveAudioClient';
import {
  deleteRecordingApi,
  fetchAllMyRecordings,
  fetchRoomRecordings,
  type LiveRecordingItem,
} from '../../services/liveCommunityApi';
import type { UILanguage } from '../../types/media';

function formatSec(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

// ============================================================================
// 1. Mandatory Privacy & Consent Modal (§6 + §11 — Never Secretly Record)
// ============================================================================

export const RecordingConsentModal: React.FC<{
  lang: UILanguage;
  open: boolean;
  recordingState: RoomRecordingState | null;
  roomTitle: string;
  onDecision: (decision: 'accepted' | 'declined') => Promise<void>;
}> = ({ lang, open, recordingState, roomTitle, onDecision }) => {
  const [busy, setBusy] = useState(false);

  if (!open || !recordingState) return null;

  const isAllRequired =
    recordingState.policy === 'all_consent' || recordingState.policy === 'require_all';
  const labels =
    lang === 'ar'
      ? {
          title: 'إشعار بدء تسجيل الاجتماع',
          startedBy: 'طلب المضيف تسجيل هذه الجلسة:',
          policyAll: 'يتطلب التسجيل موافقة جميع المشاركين. عند الرفض لن يبدأ التسجيل.',
          policyConsented:
            'سيتم التقاط صوت وصورة الموافقين فقط. إذا رفضت فلن يتم التقاط صوتك أو صورتك في التسجيل.',
          privateNote: 'الرسائل الخاصة ومحتوى النظام خارج الغرفة لا تُسجّل أبداً.',
          accept: 'أوافق على المشاركة والتسجيل',
          decline: 'أرفض التسجيل',
        }
      : lang === 'de'
        ? {
            title: 'Einwilligung zur Sitzungsaufnahme',
            startedBy: 'Der Gastgeber möchte diese Sitzung aufnehmen:',
            policyAll: 'Alle Teilnehmer müssen zustimmen. Bei Ablehnung wird nicht aufgenommen.',
            policyConsented:
              'Nur zustimmende Teilnehmer werden aufgenommen. Bei Ablehnung bleiben dein Ton und Bild ausgeschlossen.',
            privateNote: 'Private Nachrichten und Systemdaten außerhalb des Raums werden nie erfasst.',
            accept: 'Aufnahme zustimmen',
            decline: 'Ablehnen',
          }
        : {
            title: 'Session Recording Consent',
            startedBy: 'The host requested to record this session:',
            policyAll: 'All participants must consent. If anyone declines, recording will not start.',
            policyConsented:
              'Only consenting participants are recorded. If you decline, your audio and camera are excluded.',
            privateNote: 'Private messages and unrelated system content are never recorded.',
            accept: 'Accept & Allow Recording',
            decline: 'Decline Recording',
          };

  const handle = async (d: 'accepted' | 'declined') => {
    setBusy(true);
    try {
      await onDecision(d);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-[98] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
    >
      <div className="w-full max-w-md rounded-[28px] border border-red-400/50 bg-[#071C2B] p-5 text-white shadow-2xl space-y-4">
        <div className="flex items-center gap-3">
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-red-600/20 text-red-400 border border-red-400/40">
            <Radio className="h-5 w-5 animate-pulse" />
          </span>
          <div className="min-w-0">
            <h3 className="text-base font-extrabold text-white">{labels.title}</h3>
            <p className="truncate text-xs text-white/70">{roomTitle}</p>
          </div>
        </div>

        <div className="rounded-2xl border border-white/10 bg-white/5 p-3.5 space-y-2 text-xs leading-relaxed text-white/90">
          <p>
            {labels.startedBy}{' '}
            <strong className="text-[#F3CF68]">{recordingState.hostName || 'Host'}</strong>
          </p>
          <p>{isAllRequired ? labels.policyAll : labels.policyConsented}</p>
          <p className="flex items-center gap-1.5 text-[11px] text-[#3EF2DF]">
            <ShieldCheck className="h-4 w-4 shrink-0" />
            <span>{labels.privateNote}</span>
          </p>
        </div>

        <div className="space-y-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => void handle('accepted')}
            className="flex w-full items-center justify-center gap-2 rounded-full bg-gradient-to-r from-[#F3CF68] to-[#E5B94F] py-2.5 text-sm font-extrabold text-[#041B18] disabled:opacity-60"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
            <span>{labels.accept}</span>
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void handle('declined')}
            className="w-full rounded-full border border-white/25 bg-white/5 py-2.5 text-xs font-bold text-white/85 hover:bg-white/10 disabled:opacity-60"
          >
            {labels.decline}
          </button>
        </div>
      </div>
    </div>
  );
};

// ============================================================================
// 2. Host Recording Control Modal
// ============================================================================

export const HostRecordingModal: React.FC<{
  lang: UILanguage;
  open: boolean;
  onClose: () => void;
  recordingState: RoomRecordingState | null;
  recordingDurationSec: number;
  recordingUploadBytes: number;
  recordingError: string | null;
  onStartConsent: (policy: 'all_consent' | 'continue_consented_only') => Promise<unknown>;
  onBeginCapture: () => Promise<unknown>;
  onPause: () => Promise<unknown>;
  onResume: () => Promise<unknown>;
  onStop: () => Promise<unknown>;
}> = ({
  lang,
  open,
  onClose,
  recordingState,
  recordingDurationSec,
  recordingUploadBytes,
  recordingError,
  onStartConsent,
  onBeginCapture,
  onPause,
  onResume,
  onStop,
}) => {
  const [policy, setPolicy] = useState<'all_consent' | 'continue_consented_only'>('continue_consented_only');
  const [busy, setBusy] = useState(false);

  if (!open) return null;

  const t =
    lang === 'ar'
      ? {
          title: 'التحكم في تسجيل الاجتماع',
          sub: 'التسجيل يعمل بمسار مشفر ومعزول عن الميكروفون مع موافقة صريحة للمشاركين.',
          policyTitle: 'سياسة الموافقة',
          pConsented: 'تسجيل الموافقين فقط (مستحسن — يستبعد الرافضين تلقائياً)',
          pAll: 'يتطلب موافقة الجميع قبل البدء',
          requestConsent: 'إرسال إشعار الموافقة للمشاركين',
          beginNow: 'بدء التقاط التسجيل الآن',
          pause: 'إيقاف مؤقت',
          resume: 'استئناف التسجيل',
          stop: 'إنهاء وحفظ التسجيل',
          consentList: 'حالة موافقة المشاركين',
          accepted: 'موافق',
          pending: 'بانتظار الرد',
          declined: 'رافض (مستبعد)',
          recording: 'جاري التسجيل',
          paused: 'متوقف مؤقتاً',
          awaiting: 'بانتظار بدء الالتقاط',
          close: 'إغلاق',
        }
      : lang === 'de'
        ? {
            title: 'Aufnahmesteuerung',
            sub: 'Sichere Aufnahme mit ausdrücklicher Einwilligung aller Teilnehmer.',
            policyTitle: 'Einwilligungsrichtlinie',
            pConsented: 'Nur zustimmende Teilnehmer aufnehmen (Empfohlen)',
            pAll: 'Zustimmung aller Teilnehmer erforderlich',
            requestConsent: 'Einwilligungsabfrage senden',
            beginNow: 'Aufnahme jetzt starten',
            pause: 'Pausieren',
            resume: 'Fortsetzen',
            stop: 'Aufnahme beenden & speichern',
            consentList: 'Teilnehmer-Einwilligung',
            accepted: 'Zugestimmt',
            pending: 'Ausstehend',
            declined: 'Abgelehnt',
            recording: 'Aufnahme läuft',
            paused: 'Pausiert',
            awaiting: 'Bereit zum Start',
            close: 'Schließen',
          }
        : {
            title: 'Meeting Recording Controls',
            sub: 'Explicit-consent recording pipeline isolated from live call audio.',
            policyTitle: 'Consent Policy',
            pConsented: 'Continue with consented participants only (recommended)',
            pAll: 'Require all participants to consent',
            requestConsent: 'Send Consent Prompt to Participants',
            beginNow: 'Start Recording Capture Now',
            pause: 'Pause',
            resume: 'Resume',
            stop: 'Stop & Finalize Recording',
            consentList: 'Participant Consent Status',
            accepted: 'Accepted',
            pending: 'Pending',
            declined: 'Declined (excluded)',
            recording: 'Recording',
            paused: 'Paused',
            awaiting: 'Consent Ready',
            close: 'Close',
          };

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await fn();
    } finally {
      setBusy(false);
    }
  };

  const active = Boolean(
    recordingState &&
      (recordingState.status === 'consent_pending' ||
        recordingState.status === 'recording' ||
        recordingState.status === 'paused')
  );
  const consents = Object.entries(recordingState?.consents || {});

  return (
    <div
      className="fixed inset-0 z-[95] flex items-end justify-center bg-black/65 sm:items-center"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-t-[28px] sm:rounded-[28px] bg-[#071C2B] text-white border border-red-400/25 p-5 pb-7 shadow-2xl space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h3 className="flex items-center gap-2 text-base font-extrabold text-white">
            <Video className="h-4 w-4 text-red-400" />
            <span>{t.title}</span>
          </h3>
          <button type="button" onClick={onClose} aria-label={t.close} className="text-white/70">
            <X className="h-5 w-5" />
          </button>
        </div>

        <p className="text-xs leading-relaxed text-white/75">{t.sub}</p>

        {recordingError ? (
          <div className="rounded-2xl border border-amber-400/45 bg-amber-950/75 px-3 py-2 text-xs font-semibold text-amber-200 flex items-start gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{recordingError}</span>
          </div>
        ) : null}

        {!active ? (
          <div className="space-y-3">
            <div className="space-y-2 rounded-2xl border border-white/10 bg-white/5 p-3">
              <p className="text-[11px] font-extrabold text-[#F3CF68]">{t.policyTitle}</p>
              <label className="flex items-start gap-2 text-xs cursor-pointer">
                <input
                  type="radio"
                  name="recPolicy"
                  checked={policy === 'continue_consented_only'}
                  onChange={() => setPolicy('continue_consented_only')}
                  className="mt-0.5 accent-[#E5B94F]"
                />
                <span>{t.pConsented}</span>
              </label>
              <label className="flex items-start gap-2 text-xs cursor-pointer">
                <input
                  type="radio"
                  name="recPolicy"
                  checked={policy === 'all_consent'}
                  onChange={() => setPolicy('all_consent')}
                  className="mt-0.5 accent-[#E5B94F]"
                />
                <span>{t.pAll}</span>
              </label>
            </div>

            <button
              type="button"
              disabled={busy}
              onClick={() => void run(() => onStartConsent(policy))}
              className="flex w-full items-center justify-center gap-2 rounded-full bg-red-600 py-2.5 text-sm font-extrabold text-white hover:bg-red-700 disabled:opacity-60"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Radio className="h-4 w-4" />}
              <span>{t.requestConsent}</span>
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            {/* Live status & metrics */}
            <div className="flex items-center justify-between rounded-2xl border border-red-400/35 bg-red-950/35 px-3.5 py-2.5">
              <div className="flex items-center gap-2">
                <span
                  className={`h-2.5 w-2.5 rounded-full ${
                    recordingState?.status === 'recording'
                      ? 'bg-red-500 animate-pulse'
                      : 'bg-amber-400'
                  }`}
                />
                <span className="text-xs font-extrabold">
                  {recordingState?.status === 'recording'
                    ? t.recording
                    : recordingState?.status === 'paused'
                      ? t.paused
                      : t.awaiting}
                </span>
              </div>
              <span className="font-mono text-xs font-bold text-[#F3CF68]">
                {formatSec(recordingDurationSec)} · {formatBytes(recordingUploadBytes)}
              </span>
            </div>

            {/* Participant consent statuses */}
            <div className="rounded-2xl border border-white/10 bg-white/5 p-3 space-y-1.5">
              <p className="text-[11px] font-extrabold text-white/75">{t.consentList}</p>
              <div className="max-h-32 space-y-1 overflow-y-auto">
                {consents.map(([uid, status]) => (
                  <div key={uid} className="flex items-center justify-between text-xs">
                    <span className="truncate text-white/85">{uid.slice(0, 14)}…</span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        status === 'accepted'
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : status === 'declined'
                            ? 'bg-red-500/20 text-red-300'
                            : 'bg-amber-500/20 text-amber-200'
                      }`}
                    >
                      {status === 'accepted' ? t.accepted : status === 'declined' ? t.declined : t.pending}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              {recordingState?.status === 'consent_pending' ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void run(onBeginCapture)}
                  className="flex w-full items-center justify-center gap-2 rounded-full bg-red-600 py-2.5 text-sm font-extrabold text-white hover:bg-red-700 disabled:opacity-60"
                >
                  {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Radio className="h-4 w-4" />}
                  <span>{t.beginNow}</span>
                </button>
              ) : null}

              {recordingState?.status === 'recording' ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void run(onPause)}
                  className="flex w-full items-center justify-center gap-2 rounded-full border border-white/25 bg-white/10 py-2 text-xs font-extrabold text-white"
                >
                  <Pause className="h-4 w-4" />
                  <span>{t.pause}</span>
                </button>
              ) : recordingState?.status === 'paused' ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void run(onResume)}
                  className="flex w-full items-center justify-center gap-2 rounded-full bg-[#064E42] py-2 text-xs font-extrabold text-[#3EF2DF]"
                >
                  <Play className="h-4 w-4" />
                  <span>{t.resume}</span>
                </button>
              ) : null}

              <button
                type="button"
                disabled={busy}
                onClick={() => void run(onStop)}
                className="flex w-full items-center justify-center gap-2 rounded-full bg-gradient-to-r from-[#F3CF68] to-[#E5B94F] py-2.5 text-xs font-extrabold text-[#041B18]"
              >
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Square className="h-3.5 w-3.5 fill-current" />}
                <span>{t.stop}</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

// ============================================================================
// 3. Recordings Library & Signed Playback/Download/Delete Modal (§6)
// ============================================================================

export const RecordingsLibraryModal: React.FC<{
  lang: UILanguage;
  open: boolean;
  onClose: () => void;
  roomId?: string;
}> = ({ lang, open, onClose, roomId }) => {
  const [recordings, setRecordings] = useState<LiveRecordingItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string>('');
  const [playingRec, setPlayingRec] = useState<LiveRecordingItem | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = roomId ? await fetchRoomRecordings(roomId) : await fetchAllMyRecordings();
      setRecordings(res.recordings);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load recordings');
    } finally {
      setLoading(false);
    }
  }, [roomId]);

  useEffect(() => {
    if (open) {
      void load();
    } else {
      setPlayingRec(null);
      setConfirmDeleteId(null);
    }
  }, [open, load]);

  if (!open) return null;

  const t =
    lang === 'ar'
      ? {
          title: 'مكتبة تسجيلات الجلسات',
          empty: 'لا توجد تسجيلات متاحة بعد.',
          storageLocal: 'تخزين الخادم المحلي المؤقت',
          storageS3: 'تخزين سحابي خاص S3',
          play: 'تشغيل',
          download: 'تنزيل',
          del: 'حذف',
          confirmDel: 'تأكيد الحذف؟',
          cancel: 'إلغاء',
          statusReady: 'جاهز',
          statusProcessing: 'قيد المعالجة',
          statusFailed: 'فشل',
          statusExpired: 'منتهي الصلاحية',
          close: 'إغلاق',
        }
      : lang === 'de'
        ? {
            title: 'Sitzungsaufnahmen',
            empty: 'Noch keine Aufnahmen vorhanden.',
            storageLocal: 'Lokaler Server-Speicher',
            storageS3: 'Privater S3-Cloudspeicher',
            play: 'Abspielen',
            download: 'Laden',
            del: 'Löschen',
            confirmDel: 'Endgültig löschen?',
            cancel: 'Abbrechen',
            statusReady: 'Bereit',
            statusProcessing: 'Verarbeitung',
            statusFailed: 'Fehlgeschlagen',
            statusExpired: 'Abgelaufen',
            close: 'Schließen',
          }
        : {
            title: 'Session Recordings',
            empty: 'No recordings available yet.',
            storageLocal: 'Server Local Storage',
            storageS3: 'Private S3 Storage',
            play: 'Play',
            download: 'Download',
            del: 'Delete',
            confirmDel: 'Confirm Delete?',
            cancel: 'Cancel',
            statusReady: 'Ready',
            statusProcessing: 'Processing',
            statusFailed: 'Failed',
            statusExpired: 'Expired',
            close: 'Close',
          };

  const handleDelete = async (recId: string) => {
    setDeletingId(recId);
    try {
      await deleteRecordingApi(recId);
      setRecordings((prev) => prev.filter((r) => r.id !== recId));
      if (playingRec?.id === recId) setPlayingRec(null);
      setConfirmDeleteId(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed');
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[96] flex items-end justify-center bg-black/70 sm:items-center"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg max-h-[88vh] overflow-y-auto rounded-t-[28px] sm:rounded-[28px] bg-[#071C2B] text-white border border-[#3EF2DF]/20 p-5 pb-7 shadow-2xl space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h3 className="flex items-center gap-2 text-base font-extrabold text-white">
            <Film className="h-4 w-4 text-[#F3CF68]" />
            <span>{t.title}</span>
          </h3>
          <button type="button" onClick={onClose} aria-label={t.close} className="text-white/70">
            <X className="h-5 w-5" />
          </button>
        </div>

        {playingRec?.streamUrl ? (
          <div className="rounded-2xl border border-[#3EF2DF]/30 bg-black overflow-hidden">
            <video
              key={playingRec.id}
              src={playingRec.streamUrl}
              controls
              playsInline
              autoPlay
              className="w-full max-h-[260px]"
            />
            <div className="flex items-center justify-between bg-[#041B18] px-3 py-2 text-xs">
              <span className="truncate font-bold text-[#F3CF68]">{playingRec.title}</span>
              <button
                type="button"
                onClick={() => setPlayingRec(null)}
                className="text-white/70 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
        ) : null}

        {error ? (
          <p className="rounded-xl bg-red-950/70 border border-red-400/40 px-3 py-2 text-xs text-red-200">
            {error}
          </p>
        ) : null}

        {loading ? (
          <div className="flex justify-center py-8">
            <Loader2 className="h-6 w-6 animate-spin text-[#E5B94F]" />
          </div>
        ) : recordings.length === 0 ? (
          <p className="rounded-2xl border border-white/10 bg-white/5 py-8 text-center text-xs text-white/65">
            {t.empty}
          </p>
        ) : (
          <div className="space-y-2.5">
            {recordings.map((rec) => {
              const statusLabel =
                rec.status === 'ready'
                  ? t.statusReady
                  : rec.status === 'processing'
                    ? t.statusProcessing
                    : rec.status === 'expired'
                      ? t.statusExpired
                      : t.statusFailed;

              return (
                <div
                  key={rec.id}
                  className="rounded-2xl border border-white/10 bg-white/5 p-3 space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-extrabold text-white">{rec.title}</p>
                      <p className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-white/65">
                        <span>{rec.hostName}</span>
                        <span>
                          ·{' '}
                          {new Date(rec.startedAt || rec.createdAt).toLocaleString(
                            lang === 'ar' ? 'ar' : 'en-US'
                          )}
                        </span>
                        {rec.durationSeconds && rec.durationSeconds > 0 ? (
                          <span className="inline-flex items-center gap-0.5">
                            · <Clock className="h-3 w-3" /> {formatSec(rec.durationSeconds)}
                          </span>
                        ) : null}
                        {rec.sizeBytes > 0 ? <span>· {formatBytes(rec.sizeBytes)}</span> : null}
                      </p>
                      <p className="mt-1 inline-flex items-center gap-1 text-[10px] text-white/55">
                        <HardDrive className="h-3 w-3 text-[#3EF2DF]" />
                        <span>{rec.storageProvider === 's3' ? t.storageS3 : t.storageLocal}</span>
                      </p>
                    </div>
                    <span
                      className={`shrink-0 rounded-full px-2.5 py-0.5 text-[10px] font-extrabold ${
                        rec.status === 'ready'
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : rec.status === 'processing'
                            ? 'bg-amber-500/20 text-amber-200'
                            : 'bg-red-500/20 text-red-300'
                      }`}
                    >
                      {statusLabel}
                    </span>
                  </div>

                  {rec.errorMessage ? (
                    <p className="text-[11px] text-amber-300">{rec.errorMessage}</p>
                  ) : null}

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {rec.status === 'ready' && rec.streamUrl ? (
                      <button
                        type="button"
                        onClick={() => setPlayingRec(rec)}
                        className="inline-flex items-center gap-1.5 rounded-full bg-[#064E42] px-3 py-1.5 text-xs font-extrabold text-[#3EF2DF] hover:bg-[#086253]"
                      >
                        <Play className="h-3.5 w-3.5" />
                        <span>{t.play}</span>
                      </button>
                    ) : null}
                    {rec.status === 'ready' && rec.downloadUrl ? (
                      <a
                        href={rec.downloadUrl}
                        download
                        className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1.5 text-xs font-extrabold text-white hover:bg-white/20"
                      >
                        <Download className="h-3.5 w-3.5" />
                        <span>{t.download}</span>
                      </a>
                    ) : null}

                    {confirmDeleteId === rec.id ? (
                      <div className="ms-auto flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={deletingId === rec.id}
                          onClick={() => void handleDelete(rec.id)}
                          className="rounded-full bg-red-600 px-3 py-1 text-[11px] font-extrabold text-white"
                        >
                          {deletingId === rec.id ? '...' : t.confirmDel}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="rounded-full border border-white/20 px-2.5 py-1 text-[11px] text-white/80"
                        >
                          {t.cancel}
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(rec.id)}
                        className="ms-auto inline-flex items-center gap-1 rounded-full bg-red-600/15 px-3 py-1.5 text-[11px] font-bold text-red-300 hover:bg-red-600/30"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>{t.del}</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
