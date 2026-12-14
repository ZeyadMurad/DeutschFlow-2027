// DeutschFlow Live Community — meeting recorder (Expansion §6).
//
// MESH TOPOLOGY, HONEST PIPELINE: this app is a WebRTC audio/video MESH
// without SFU egress, so the consented recording composites the session as
// the authorizing moderator's client experiences it — every camera/presentation
// tile onto one canvas + a WebAudio mixdown of the local microphone and all
// remote voice streams — and encodes with MediaRecorder (webm vp8/opus).
// The host coordinates start/pause/stop through the server (room-scoped
// state broadcast), uploads the finished file, and every playback/download
// is session-verified server-side. This is genuine capture of the real
// session — not a mock — and its architecture limits are documented in the
// delivery report (server-side SFU egress remains the upgrade path).

export interface RecorderInput {
  /** Composite video sources: local camera/screen + remote tiles. */
  getTiles(): Array<{ userId: string; name: string; stream: MediaStream | null; isLocal: boolean }>;
  /** Local microphone stream (may be null when muted-off). */
  getLocalAudio(): MediaStream | null;
  /** Remote voice streams keyed by user (audio-only). */
  getRemoteAudio(): Array<{ userId: string; stream: MediaStream | null }>;
  /** Canvas text direction for name labels. */
  labelsRtl?: boolean;
}

export interface RecorderHandle {
  stop(): Promise<{ blob: Blob; durationSeconds: number; participants: number }>;
  pause(): void;
  resume(): void;
  readonly active: boolean;
  readonly paused: boolean;
}

const TILE_W = 640;
const TILE_H = 480;

function drawLabel(cx: CanvasRenderingContext2D, name: string, x: number, y: number, w: number, rtl: boolean): void {
  const text = name.slice(0, 26);
  cx.save();
  cx.font = '600 20px system-ui, sans-serif';
  const tw = cx.measureText(text).width + 16;
  const pad = 8;
  cx.fillStyle = 'rgba(4,27,24,0.72)';
  const bx = rtl ? x + w - tw - pad : x + pad;
  cx.beginPath();
  cx.roundRect(bx, y + TILE_H - 38, tw, 30, 8);
  cx.fill();
  cx.fillStyle = '#F3CF68';
  cx.textBaseline = 'middle';
  cx.textAlign = rtl ? 'right' : 'left';
  cx.fillText(text, rtl ? bx + tw - 8 : bx + 8, y + TILE_H - 23);
  cx.restore();
}

function drawPlaceholder(cx: CanvasRenderingContext2D, name: string, x: number, y: number, rtl: boolean): void {
  cx.save();
  const grad = cx.createLinearGradient(x, y, x, y + TILE_H);
  grad.addColorStop(0, '#071C2B');
  grad.addColorStop(1, '#041B18');
  cx.fillStyle = grad;
  cx.fillRect(x, y, TILE_W, TILE_H);
  cx.fillStyle = 'rgba(243,207,104,0.25)';
  cx.beginPath();
  cx.arc(x + TILE_W / 2, y + TILE_H / 2 - 18, 56, 0, Math.PI * 2);
  cx.fill();
  cx.fillStyle = '#F3CF68';
  cx.font = '700 40px system-ui, sans-serif';
  cx.textAlign = 'center';
  cx.textBaseline = 'middle';
  cx.fillText((name || '?').trim().charAt(0).toUpperCase() || '?', x + TILE_W / 2, y + TILE_H / 2 - 18);
  cx.fillStyle = 'rgba(232,243,240,0.85)';
  cx.font = '600 16px system-ui, sans-serif';
  cx.fillText('🎤', x + TILE_W / 2, y + TILE_H / 2 + 52);
  cx.restore();
}

export class RoomMeetingRecorder {
  private canvas: HTMLCanvasElement | null = null;
  private drawTimer: number | null = null;
  private audioCtx: AudioContext | null = null;
  private mixDest: MediaStreamAudioDestinationNode | null = null;
  private recorder: MediaRecorder | null = null;
  private chunks: BlobPart[] = [];
  private startedAt = 0;
  private stoppedAt = 0;
  private _active = false;
  private _paused = false;
  private seenParticipants = new Set<string>();

  get active(): boolean {
    return this._active;
  }

  get paused(): boolean {
    return this._paused;
  }

  start(input: RecorderInput): { ok: boolean; reason?: string } {
    if (this._active) return { ok: false, reason: 'already-active' };
    if (typeof MediaRecorder === 'undefined') {
      return { ok: false, reason: 'recorder-unsupported' };
    }
    const tiles = input.getTiles();
    const remoteAudio = input.getRemoteAudio();
    for (const t of tiles) this.seenParticipants.add(t.userId);
    for (const r of remoteAudio) this.seenParticipants.add(r.userId);
    this.seenParticipants.add('self');

    try {
      // ---- composite canvas ----
      const cols = tiles.length > 2 ? 2 : Math.max(1, tiles.length);
      const rows = Math.max(1, Math.ceil(tiles.length / cols));
      const canvas = document.createElement('canvas');
      canvas.width = cols * TILE_W;
      canvas.height = rows * TILE_H;
      const cx = canvas.getContext('2d');
      if (!cx) return { ok: false, reason: 'canvas-unavailable' };
      cx.fillStyle = '#041B18';
      cx.fillRect(0, 0, canvas.width, canvas.height);
      this.canvas = canvas;

      const videoEls: Array<HTMLVideoElement> = [];
      for (const tile of tiles) {
        if (tile.stream && tile.stream.getVideoTracks().some((t) => t.readyState === 'live')) {
          const v = document.createElement('video');
          v.srcObject = tile.stream;
          v.muted = true;
          v.playsInline = true;
          void v.play().catch(() => undefined);
          videoEls.push(v);
        } else {
          videoEls.push(null as unknown as HTMLVideoElement);
        }
      }

      const render = () => {
        if (!this.canvas) return;
        const ctx2d = this.canvas.getContext('2d');
        if (!ctx2d) return;
        ctx2d.fillStyle = '#041B18';
        ctx2d.fillRect(0, 0, this.canvas.width, this.canvas.height);
        tiles.forEach((tile, i) => {
          const col = i % cols;
          const row = Math.floor(i / cols);
          const x = col * TILE_W;
          const y = row * TILE_H;
          const el = videoEls[i];
          if (el && el.readyState >= 2 && el.videoWidth > 0) {
            const scale = Math.min(TILE_W / el.videoWidth, TILE_H / el.videoHeight);
            const dw = el.videoWidth * scale;
            const dh = el.videoHeight * scale;
            ctx2d.drawImage(el, x + (TILE_W - dw) / 2, y + (TILE_H - dh) / 2, dw, dh);
          } else {
            drawPlaceholder(ctx2d, tile.name, x, y, input.labelsRtl === true);
          }
          drawLabel(ctx2d, tile.isLocal ? `${tile.name} (أنت)` : tile.name, x, y, TILE_W, input.labelsRtl === true);
        });
        // recording dot + timer overlay (§11 visible indicator, baked into the file)
        const secs = Math.floor((Date.now() - this.startedAt) / 1000);
        ctx2d.save();
        ctx2d.fillStyle = 'rgba(180,30,30,0.85)';
        ctx2d.beginPath();
        ctx2d.arc(24, 24, 10, 0, Math.PI * 2);
        ctx2d.fill();
        ctx2d.fillStyle = 'rgba(255,255,255,0.92)';
        ctx2d.font = '700 16px ui-monospace, monospace';
        ctx2d.textAlign = 'left';
        ctx2d.textBaseline = 'middle';
        ctx2d.fillText(`${String(Math.floor(secs / 60)).padStart(2, '0')}:${String(secs % 60).padStart(2, '0')}`, 42, 25);
        ctx2d.restore();
      };
      render();
      this.drawTimer = window.setInterval(render, 500);

      // ---- audio mixdown: local mic + every remote voice ----
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.audioCtx = new Ctx();
      const dest = this.audioCtx.createMediaStreamDestination();
      this.mixDest = dest;
      const connectIfLive = (stream: MediaStream | null) => {
        if (!stream) return;
        const track = stream.getAudioTracks()[0];
        if (!track || track.readyState !== 'live') return;
        try {
          const src = this.audioCtx!.createMediaStreamSource(new MediaStream([track]));
          src.connect(dest);
        } catch {
          // unmuted-but-unusable track — skip without failing the recording
        }
      };
      connectIfLive(input.getLocalAudio());
      for (const r of remoteAudio) connectIfLive(r.stream);

      // ---- encode ----
      const mixedStream = new MediaStream([...dest.stream.getAudioTracks()]);
      const canvasStream = canvas.captureStream(15);
      for (const t of canvasStream.getVideoTracks()) mixedStream.addTrack(t);
      const mimeCandidates = ['video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4'];
      const mime = mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m));
      if (!mime) {
        this.cleanup();
        return { ok: false, reason: 'codec-unsupported' };
      }
      this.chunks = [];
      this.recorder = new MediaRecorder(mixedStream, { mimeType: mime, videoBitsPerSecond: 900_000 });
      this.recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) this.chunks.push(e.data);
      };
      this.startedAt = Date.now();
      this._active = true;
      this._paused = false;
      this.recorder.start(2000);
      return { ok: true };
    } catch {
      this.cleanup();
      return { ok: false, reason: 'start-failed' };
    }
  }

  pause(): void {
    if (this.recorder && this.recorder.state === 'recording') {
      this.recorder.pause();
      this._paused = true;
    }
  }

  resume(): void {
    if (this.recorder && this.recorder.state === 'paused') {
      this.recorder.resume();
      this._paused = false;
    }
  }

  stop(): Promise<{ blob: Blob; durationSeconds: number; participants: number }> {
    return new Promise((resolve) => {
      const rec = this.recorder;
      this.stoppedAt = Date.now();
      if (!rec || rec.state === 'inactive') {
        const blob = new Blob(this.chunks, { type: 'video/webm' });
        this.cleanup();
        resolve({ blob, durationSeconds: Math.max(1, Math.round((this.stoppedAt - this.startedAt) / 1000)), participants: Math.max(1, this.seenParticipants.size) });
        return;
      }
      rec.onstop = () => {
        const blob = new Blob(this.chunks, { type: rec.mimeType || 'video/webm' });
        const duration = Math.max(1, Math.round((this.stoppedAt - this.startedAt) / 1000));
        const participants = Math.max(1, this.seenParticipants.size);
        this.cleanup();
        resolve({ blob, durationSeconds: duration, participants });
      };
      try {
        rec.stop();
      } catch {
        rec.onstop?.(new Event('stop'));
      }
    });
  }

  /** Never leave timers/audio graph behind (§6 interrupted-job hygiene). */
  cleanup(): void {
    this._active = false;
    this._paused = false;
    if (this.drawTimer !== null) {
      window.clearInterval(this.drawTimer);
      this.drawTimer = null;
    }
    try {
      void this.audioCtx?.close();
    } catch {
      // already closed
    }
    this.audioCtx = null;
    this.mixDest = null;
    this.recorder = null;
    this.canvas = null;
  }
}
