// DeutschFlow Live Community — Privacy-Enforcing Composite Meeting Recorder Pipeline.
//
// Architecture notes:
// - Captures ONLY consented participants' live audio & camera streams plus active room
//   presentations (screen share / whiteboard / slides / presentation audio).
// - Never renders chat messages or private user UI into the recorded video frame.
// - Never routes mixed audio to AudioContext.destination, so active WebRTC voice playback
//   and hardware OS echo cancellation remain 100% undisturbed.
// - Uploads binary chunks sequentially in 3-second slices with transient retry backoff,
//   then invokes /finalize where the server validates/remuxes via ffmpeg-static before ready.

import {
  finalizeRoomRecording,
  uploadRecordingChunk,
  type LiveRecordingItem,
} from './liveCommunityApi';
import type { ActiveScreenShare, LivePeerInfo } from './liveAudioClient';

export interface RecordingPipelineSnapshot {
  roomTitle: string;
  myUserId: string;
  participants: LivePeerInfo[];
  consents: Record<string, 'pending' | 'accepted' | 'declined'>;
  localCameraStream: MediaStream | null;
  remoteCameraStreams: Record<string, MediaStream>;
  localVoiceStream: MediaStream | null;
  remoteVoiceStreams: Record<string, MediaStream>;
  localMediaAudioStream: MediaStream | null;
  remoteMediaAudioStreams: Record<string, MediaStream>;
  activeScreenShare: ActiveScreenShare | null;
  localScreenStream: MediaStream | null;
  remoteScreenStream: MediaStream | null;
  screenFrameDataUrl: string;
  micMutedPeers: Record<string, boolean>;
  micEnabled: boolean;
}

function pickRecorderMimeType(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  const candidates = [
    'video/webm;codecs=vp8,opus',
    'video/webm;codecs=vp9,opus',
    'video/webm',
    'video/mp4;codecs=avc1,mp4a.40.2',
    'video/mp4',
  ];
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) return mime;
  }
  return '';
}

function drawRoundedPanel(
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

function fitCoverImageOrVideo(
  g: CanvasRenderingContext2D,
  el: HTMLVideoElement | HTMLImageElement,
  srcW: number,
  srcH: number,
  x: number,
  y: number,
  w: number,
  h: number,
  contain: boolean
): void {
  if (!srcW || !srcH) return;
  const scale = contain ? Math.min(w / srcW, h / srcH) : Math.max(w / srcW, h / srcH);
  const dw = srcW * scale;
  const dh = srcH * scale;
  const dx = x + (w - dw) / 2;
  const dy = y + (h - dh) / 2;
  g.save();
  drawRoundedPanel(g, x, y, w, h, 14);
  g.clip();
  g.drawImage(el, dx, dy, dw, dh);
  g.restore();
}

export class LiveRecordingPipeline {
  private readonly roomId: string;
  private readonly recordingId: string;
  private readonly getSnapshot: () => RecordingPipelineSnapshot;
  private readonly onUploadBytes?: (totalBytes: number) => void;
  private readonly onError?: (msg: string) => void;

  private canvas: HTMLCanvasElement | null = null;
  private ctx2d: CanvasRenderingContext2D | null = null;
  private captureStream: MediaStream | null = null;
  private audioCtx: AudioContext | null = null;
  private mixDest: MediaStreamAudioDestinationNode | null = null;
  private audioSources = new Map<string, { streamId: string; source: MediaStreamAudioSourceNode; gain: GainNode }>();
  private videoEls = new Map<string, { streamId: string; el: HTMLVideoElement }>();
  private frameImg: HTMLImageElement | null = null;
  private lastFrameUrl = '';

  private recorder: MediaRecorder | null = null;
  private mimeType = 'video/webm';
  private renderTimer: number | null = null;
  private audioSyncTimer: number | null = null;
  private startedAt = 0;
  private activeMs = 0;
  private lastResumedAt = 0;
  private paused = false;
  private stopped = false;

  private seqCounter = 0;
  private totalBytes = 0;
  private uploadChain: Promise<void> = Promise.resolve();
  private uploadErrorCount = 0;

  constructor(opts: {
    roomId: string;
    recordingId: string;
    getSnapshot: () => RecordingPipelineSnapshot;
    onUploadBytes?: (totalBytes: number) => void;
    onError?: (msg: string) => void;
  }) {
    this.roomId = opts.roomId;
    this.recordingId = opts.recordingId;
    this.getSnapshot = opts.getSnapshot;
    this.onUploadBytes = opts.onUploadBytes;
    this.onError = opts.onError;
  }

  async start(): Promise<{ ok: boolean; mimeType?: string; reason?: string }> {
    if (typeof document === 'undefined' || typeof MediaRecorder === 'undefined') {
      return { ok: false, reason: 'MediaRecorder is not supported in this browser.' };
    }
    try {
      const canvas = document.createElement('canvas');
      canvas.width = 1280;
      canvas.height = 720;
      const g = canvas.getContext('2d');
      if (!g) {
        return { ok: false, reason: 'Canvas 2D context unavailable.' };
      }
      this.canvas = canvas;
      this.ctx2d = g;

      // Dedicated off-speaker AudioContext (zero connection to audioCtx.destination!)
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const audioCtx = new Ctx({ sampleRate: 48000, latencyHint: 'playback' });
      if (audioCtx.state === 'suspended') {
        await audioCtx.resume().catch(() => undefined);
      }
      const mixDest = audioCtx.createMediaStreamDestination();
      // Keep audio stream clock alive even when everyone temporarily mutes
      const keepAliveOsc = audioCtx.createOscillator();
      const keepAliveGain = audioCtx.createGain();
      keepAliveGain.gain.value = 0.00001;
      keepAliveOsc.connect(keepAliveGain);
      keepAliveGain.connect(mixDest);
      keepAliveOsc.start();

      this.audioCtx = audioCtx;
      this.mixDest = mixDest;

      // Initial render so frame 0 isn't blank black
      this.renderFrame();
      this.syncAudioInputs();

      const canvasStream = canvas.captureStream(15);
      const combined = new MediaStream();
      for (const vt of canvasStream.getVideoTracks()) {
        combined.addTrack(vt);
      }
      for (const at of mixDest.stream.getAudioTracks()) {
        combined.addTrack(at);
      }
      this.captureStream = combined;

      const mime = pickRecorderMimeType();
      this.mimeType = mime || 'video/webm';
      const rec = mime
        ? new MediaRecorder(combined, {
            mimeType: mime,
            videoBitsPerSecond: 1_200_000,
            audioBitsPerSecond: 96_000,
          })
        : new MediaRecorder(combined);

      rec.ondataavailable = (ev) => {
        if (!ev.data || ev.data.size === 0) return;
        const seq = this.seqCounter++;
        const blob = ev.data;
        this.uploadChain = this.uploadChain.then(() => this.uploadChunkWithRetry(seq, blob));
      };

      rec.onerror = () => {
        this.onError?.('Recorder stream error encountered.');
      };

      this.startedAt = Date.now();
      this.lastResumedAt = this.startedAt;
      this.paused = false;
      this.stopped = false;
      rec.start(3000);
      this.recorder = rec;

      this.renderTimer = window.setInterval(() => {
        if (!this.stopped && !this.paused) {
          this.renderFrame();
        }
      }, 66); // ~15 fps steady without starving main thread

      this.audioSyncTimer = window.setInterval(() => {
        if (!this.stopped) {
          this.syncAudioInputs();
        }
      }, 500);

      return { ok: true, mimeType: this.mimeType };
    } catch (err) {
      this.cleanupMedia();
      return {
        ok: false,
        reason: err instanceof Error ? err.message : 'Unable to start composite recorder.',
      };
    }
  }

  pause(): void {
    if (!this.recorder || this.paused || this.stopped) return;
    if (this.recorder.state === 'recording') {
      try {
        this.recorder.pause();
        this.activeMs += Math.max(0, Date.now() - this.lastResumedAt);
        this.paused = true;
      } catch {
        // unsupported pause
      }
    }
  }

  resume(): void {
    if (!this.recorder || !this.paused || this.stopped) return;
    if (this.recorder.state === 'paused') {
      try {
        this.recorder.resume();
        this.lastResumedAt = Date.now();
        this.paused = false;
      } catch {
        // unsupported resume
      }
    }
  }

  async stopAndFinalize(aborted = false): Promise<{ ok: boolean; recording?: LiveRecordingItem; error?: string }> {
    if (this.stopped) {
      return { ok: true };
    }
    this.stopped = true;
    if (!this.paused && this.lastResumedAt > 0) {
      this.activeMs += Math.max(0, Date.now() - this.lastResumedAt);
    }

    if (this.renderTimer !== null) {
      window.clearInterval(this.renderTimer);
      this.renderTimer = null;
    }
    if (this.audioSyncTimer !== null) {
      window.clearInterval(this.audioSyncTimer);
      this.audioSyncTimer = null;
    }

    const rec = this.recorder;
    this.recorder = null;
    if (rec && rec.state !== 'inactive') {
      await new Promise<void>((resolve) => {
        const timer = window.setTimeout(resolve, 2500);
        rec.addEventListener(
          'stop',
          () => {
            window.clearTimeout(timer);
            resolve();
          },
          { once: true }
        );
        try {
          rec.stop();
        } catch {
          window.clearTimeout(timer);
          resolve();
        }
      });
    }

    // Flush all pending sequential chunk uploads before calling finalize
    await this.uploadChain;
    this.cleanupMedia();

    const durationSec = Math.max(1, Math.round(this.activeMs / 1000));
    try {
      const res = await finalizeRoomRecording(this.roomId, this.recordingId, {
        durationSec,
        mimeType: this.mimeType,
        aborted: aborted || this.uploadErrorCount > 3,
        error: this.uploadErrorCount > 3 ? 'Chunk upload failures interrupted recording.' : undefined,
      });
      return { ok: true, recording: res.recording };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Finalize failed' };
    }
  }

  abort(): void {
    void this.stopAndFinalize(true);
  }

  private async uploadChunkWithRetry(seq: number, blob: Blob): Promise<void> {
    let attempt = 0;
    while (attempt < 3) {
      try {
        await uploadRecordingChunk(this.roomId, this.recordingId, seq, blob);
        this.totalBytes += blob.size;
        this.onUploadBytes?.(this.totalBytes);
        return;
      } catch {
        attempt += 1;
        await new Promise((r) => window.setTimeout(r, 350 * attempt));
      }
    }
    this.uploadErrorCount += 1;
    this.onError?.('Chunk upload failed after retries.');
  }

  private ensureVideoEl(key: string, stream: MediaStream): HTMLVideoElement | null {
    const existing = this.videoEls.get(key);
    if (existing && existing.streamId === stream.id) {
      return existing.el;
    }
    if (existing) {
      try {
        existing.el.pause();
        existing.el.srcObject = null;
      } catch {
        // ignore
      }
      this.videoEls.delete(key);
    }
    const v = document.createElement('video');
    v.muted = true;
    v.playsInline = true;
    v.autoplay = true;
    v.srcObject = stream;
    void v.play().catch(() => undefined);
    this.videoEls.set(key, { streamId: stream.id, el: v });
    return v;
  }

  private syncAudioInputs(): void {
    const audioCtx = this.audioCtx;
    const dest = this.mixDest;
    if (!audioCtx || !dest) return;
    const snap = this.getSnapshot();
    const wanted = new Map<string, MediaStream>();

    // Only capture streams for participants whose consent === 'accepted'
    const isConsented = (uid: string) => snap.consents[uid] === 'accepted';

    if (snap.myUserId && isConsented(snap.myUserId)) {
      if (snap.micEnabled && snap.localVoiceStream && snap.localVoiceStream.getAudioTracks().length > 0) {
        wanted.set(`voice:${snap.myUserId}`, snap.localVoiceStream);
      }
      if (snap.localMediaAudioStream && snap.localMediaAudioStream.getAudioTracks().length > 0) {
        wanted.set(`media:${snap.myUserId}`, snap.localMediaAudioStream);
      }
    }

    for (const [uid, st] of Object.entries(snap.remoteVoiceStreams)) {
      if (isConsented(uid) && st.getAudioTracks().length > 0) {
        wanted.set(`voice:${uid}`, st);
      }
    }
    for (const [uid, st] of Object.entries(snap.remoteMediaAudioStreams)) {
      if (isConsented(uid) && st.getAudioTracks().length > 0) {
        wanted.set(`media:${uid}`, st);
      }
    }

    for (const [key, entry] of this.audioSources) {
      const nextStream = wanted.get(key);
      if (!nextStream || nextStream.id !== entry.streamId) {
        try {
          entry.source.disconnect();
          entry.gain.disconnect();
        } catch {
          // ignore
        }
        this.audioSources.delete(key);
      }
    }

    for (const [key, stream] of wanted) {
      if (this.audioSources.has(key)) continue;
      try {
        const source = audioCtx.createMediaStreamSource(stream);
        const gain = audioCtx.createGain();
        gain.gain.value = 1;
        source.connect(gain);
        gain.connect(dest);
        this.audioSources.set(key, { streamId: stream.id, source, gain });
      } catch {
        // stream temporarily lacking active tracks
      }
    }
  }

  private renderFrame(): void {
    const g = this.ctx2d;
    const canvas = this.canvas;
    if (!g || !canvas) return;
    const W = canvas.width;
    const H = canvas.height;
    const snap = this.getSnapshot();

    // Dark emerald backdrop
    const grad = g.createLinearGradient(0, 0, W, H);
    grad.addColorStop(0, '#031715');
    grad.addColorStop(0.55, '#062924');
    grad.addColorStop(1, '#041B18');
    g.fillStyle = grad;
    g.fillRect(0, 0, W, H);

    // Subtle header bar
    g.fillStyle = 'rgba(4, 27, 24, 0.85)';
    g.fillRect(0, 0, W, 52);
    g.fillStyle = '#3EF2DF';
    g.beginPath();
    g.arc(32, 26, 6, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#FFFFFF';
    g.font = 'bold 20px system-ui, -apple-system, sans-serif';
    g.textAlign = 'left';
    g.textBaseline = 'middle';
    g.fillText(`DeutschFlow · ${snap.roomTitle || 'Live Session'}`.slice(0, 58), 50, 26);

    const elapsedSec = Math.max(
      0,
      Math.floor((this.activeMs + (this.paused ? 0 : Date.now() - this.lastResumedAt)) / 1000)
    );
    const mm = String(Math.floor(elapsedSec / 60)).padStart(2, '0');
    const ss = String(elapsedSec % 60).padStart(2, '0');
    g.fillStyle = '#EF4444';
    drawRoundedPanel(g, W - 140, 12, 118, 28, 14);
    g.fill();
    g.fillStyle = '#FFFFFF';
    g.font = 'bold 14px system-ui, -apple-system, sans-serif';
    g.textAlign = 'center';
    g.fillText(`● REC  ${mm}:${ss}`, W - 81, 26);

    // Filter participants strictly to consented ones (never draw declined/pending participants!)
    const consentedPeers = snap.participants.filter(
      (p) => p.userId && snap.consents[p.userId] === 'accepted'
    );

    const sharerConsented =
      snap.activeScreenShare && snap.consents[snap.activeScreenShare.sharerUserId] === 'accepted';
    const activeScreenStream = sharerConsented
      ? snap.activeScreenShare!.sharerUserId === snap.myUserId
        ? snap.localScreenStream
        : snap.remoteScreenStream
      : null;

    if (sharerConsented && (activeScreenStream || snap.screenFrameDataUrl)) {
      const stageX = 20;
      const stageY = 66;
      const stageW = 940;
      const stageH = H - 86;
      g.fillStyle = '#031018';
      drawRoundedPanel(g, stageX, stageY, stageW, stageH, 16);
      g.fill();

      if (activeScreenStream) {
        const vEl = this.ensureVideoEl(`screen:${snap.activeScreenShare!.sharerUserId}`, activeScreenStream);
        if (vEl && vEl.videoWidth > 0 && vEl.videoHeight > 0) {
          fitCoverImageOrVideo(g, vEl, vEl.videoWidth, vEl.videoHeight, stageX, stageY, stageW, stageH, true);
        }
      } else if (snap.screenFrameDataUrl) {
        if (this.lastFrameUrl !== snap.screenFrameDataUrl) {
          this.lastFrameUrl = snap.screenFrameDataUrl;
          const img = new Image();
          img.src = snap.screenFrameDataUrl;
          this.frameImg = img;
        }
        if (this.frameImg && this.frameImg.complete && this.frameImg.naturalWidth > 0) {
          fitCoverImageOrVideo(
            g,
            this.frameImg,
            this.frameImg.naturalWidth,
            this.frameImg.naturalHeight,
            stageX,
            stageY,
            stageW,
            stageH,
            true
          );
        }
      }

      // Filmstrip column on the right for consented speakers/cameras
      const stripX = 978;
      const stripW = W - stripX - 20;
      const shown = consentedPeers.slice(0, 4);
      const tileH = shown.length > 0 ? Math.min(148, Math.floor((H - 86 - (shown.length - 1) * 10) / shown.length)) : 148;
      shown.forEach((p, idx) => {
        this.drawParticipantTile(g, p, snap, stripX, 66 + idx * (tileH + 10), stripW, tileH);
      });
    } else {
      // Responsive grid layout for consented participants
      const shown = consentedPeers.slice(0, 9);
      if (shown.length === 0) {
        g.fillStyle = 'rgba(255,255,255,0.65)';
        g.font = 'bold 22px system-ui, -apple-system, sans-serif';
        g.textAlign = 'center';
        g.fillText('Waiting for consented participant streams…', W / 2, H / 2);
        return;
      }
      const cols = shown.length === 1 ? 1 : shown.length <= 4 ? 2 : 3;
      const rows = Math.ceil(shown.length / cols);
      const pad = 20;
      const gap = 14;
      const areaW = W - pad * 2;
      const areaH = H - 82;
      const tileW = Math.floor((areaW - (cols - 1) * gap) / cols);
      const tileH = Math.floor((areaH - (rows - 1) * gap) / rows);
      shown.forEach((p, idx) => {
        const col = idx % cols;
        const row = Math.floor(idx / cols);
        this.drawParticipantTile(g, p, snap, pad + col * (tileW + gap), 66 + row * (tileH + gap), tileW, tileH);
      });
    }
  }

  private drawParticipantTile(
    g: CanvasRenderingContext2D,
    p: LivePeerInfo,
    snap: RecordingPipelineSnapshot,
    x: number,
    y: number,
    w: number,
    h: number
  ): void {
    const camStream =
      p.userId === snap.myUserId ? snap.localCameraStream : snap.remoteCameraStreams[p.userId] || null;
    g.fillStyle = '#072C27';
    drawRoundedPanel(g, x, y, w, h, 14);
    g.fill();
    g.strokeStyle = p.role === 'host' ? 'rgba(243, 207, 104, 0.5)' : 'rgba(62, 242, 223, 0.25)';
    g.lineWidth = 2;
    g.stroke();

    let drewVideo = false;
    if (camStream && camStream.getVideoTracks().some((t) => t.readyState === 'live')) {
      const vEl = this.ensureVideoEl(`cam:${p.userId}`, camStream);
      if (vEl && vEl.videoWidth > 0 && vEl.videoHeight > 0) {
        fitCoverImageOrVideo(g, vEl, vEl.videoWidth, vEl.videoHeight, x, y, w, h, false);
        drewVideo = true;
      }
    }

    if (!drewVideo) {
      const r = Math.max(22, Math.min(44, Math.min(w, h) * 0.22));
      g.fillStyle = '#0D4A42';
      g.beginPath();
      g.arc(x + w / 2, y + h / 2 - 8, r, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = '#F3CF68';
      g.lineWidth = 2;
      g.stroke();

      g.fillStyle = '#F3CF68';
      g.font = `bold ${Math.round(r * 0.72)}px system-ui, -apple-system, sans-serif`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      const initial = (p.name || '?').trim().slice(0, 1).toUpperCase();
      g.fillText(initial, x + w / 2, y + h / 2 - 7);
    }

    // Bottom name pill
    const barH = 30;
    g.fillStyle = 'rgba(3, 19, 29, 0.78)';
    drawRoundedPanel(g, x + 8, y + h - barH - 8, Math.min(w - 16, 260), barH, 10);
    g.fill();
    g.fillStyle = '#FFFFFF';
    g.font = 'bold 13px system-ui, -apple-system, sans-serif';
    g.textAlign = 'left';
    g.textBaseline = 'middle';
    const muted = snap.micMutedPeers[p.userId] ?? true;
    g.fillText(`${muted ? '🔇' : '🎙️'} ${(p.name || '').slice(0, 22)}`, x + 16, y + h - barH / 2 - 8);
  }

  private cleanupMedia(): void {
    if (this.captureStream) {
      this.captureStream.getTracks().forEach((t) => t.stop());
      this.captureStream = null;
    }
    for (const entry of this.audioSources.values()) {
      try {
        entry.source.disconnect();
        entry.gain.disconnect();
      } catch {
        // ignore
      }
    }
    this.audioSources.clear();
    for (const entry of this.videoEls.values()) {
      try {
        entry.el.pause();
        entry.el.srcObject = null;
      } catch {
        // ignore
      }
    }
    this.videoEls.clear();
    if (this.audioCtx && this.audioCtx.state !== 'closed') {
      void this.audioCtx.close().catch(() => undefined);
    }
    this.audioCtx = null;
    this.mixDest = null;
    this.canvas = null;
    this.ctx2d = null;
    this.frameImg = null;
  }
}
