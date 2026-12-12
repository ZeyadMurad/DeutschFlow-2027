// AudioWorklet off-main-thread PCM/u-law capture helper with safe fallback to ScriptProcessorNode.
// Keeps audio frame capture off the React / Canvas / PDF main thread whenever the browser
// supports AudioWorklet, while preserving identical output framing on older WebViews.

const WORKLET_CODE = `
class DeutschFlowPcmCaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.fracPos = 0;
    this.prevSample = 0;
    this.hpPrevIn = 0;
    this.hpPrevOut = 0;
    this.targetSr = 24000;
    this.highPass = false;
    this.frameSamples = 480;
    this.buf = new Float32Array(480);
    this.bufLen = 0;
    this.port.onmessage = (ev) => {
      const d = ev.data || {};
      if (typeof d.targetSr === 'number' && d.targetSr >= 8000) this.targetSr = d.targetSr;
      if (typeof d.highPass === 'boolean') this.highPass = d.highPass;
      if (typeof d.frameSamples === 'number' && d.frameSamples >= 120) {
        this.frameSamples = d.frameSamples;
        this.buf = new Float32Array(this.frameSamples);
        this.bufLen = 0;
      }
    };
  }

  process(inputs) {
    const input = inputs[0];
    if (!input || !input.length) return true;
    const ch0 = input[0];
    if (!ch0 || !ch0.length) return true;
    const ch1 = input.length > 1 ? input[1] : null;
    const len = ch0.length;
    const step = sampleRate / this.targetSr;
    const rcAlpha = 0.96;
    let pos = this.fracPos;

    while (pos < len) {
      const idx = Math.floor(pos);
      const frac = pos - idx;
      const m0 = idx === 0 ? this.prevSample : (ch1 ? (ch0[idx - 1] + ch1[idx - 1]) * 0.5 : ch0[idx - 1]);
      const m1 = ch1 ? (ch0[idx] + ch1[idx]) * 0.5 : ch0[idx];
      const m2 = idx + 1 < len ? (ch1 ? (ch0[idx + 1] + ch1[idx + 1]) * 0.5 : ch0[idx + 1]) : m1;
      const lp0 = 0.25 * m0 + 0.5 * m1 + 0.25 * m2;
      const lp1 = 0.25 * m1 + 0.5 * m2 + 0.25 * m2;
      let sample = lp0 + (lp1 - lp0) * frac * 0.5;
      if (this.highPass) {
        const hp = rcAlpha * (this.hpPrevOut + sample - this.hpPrevIn);
        this.hpPrevIn = sample;
        this.hpPrevOut = hp;
        sample = hp;
      }
      this.buf[this.bufLen++] = sample;
      if (this.bufLen >= this.frameSamples) {
        const out = this.buf.slice(0, this.frameSamples);
        this.port.postMessage(out.buffer, [out.buffer]);
        this.bufLen = 0;
      }
      pos += step;
    }

    this.fracPos = pos - len;
    this.prevSample = ch1 ? (ch0[len - 1] + ch1[len - 1]) * 0.5 : ch0[len - 1];
    return true;
  }
}
registerProcessor('df-pcm-capture', DeutschFlowPcmCaptureProcessor);
`;

const loadedContexts = new WeakMap<AudioContext, Promise<boolean>>();

function loadWorkletModule(ctx: AudioContext): Promise<boolean> {
  const existing = loadedContexts.get(ctx);
  if (existing) return existing;

  const task = (async () => {
    try {
      if (!ctx.audioWorklet || typeof AudioWorkletNode === 'undefined' || typeof Blob === 'undefined') {
        return false;
      }
      const blob = new Blob([WORKLET_CODE], { type: 'application/javascript' });
      const url = URL.createObjectURL(blob);
      try {
        await ctx.audioWorklet.addModule(url);
        return true;
      } finally {
        URL.revokeObjectURL(url);
      }
    } catch {
      return false;
    }
  })();

  loadedContexts.set(ctx, task);
  return task;
}

export interface PcmCaptureHandle {
  updateTargetSampleRate: (sr: number) => void;
  dispose: () => void;
}

export async function createPcmWorkletCapture(opts: {
  ctx: AudioContext;
  source: AudioNode;
  targetSr: number;
  frameSamples: number;
  highPass: boolean;
  onFrame: (frame: Float32Array, sr: number) => void;
}): Promise<PcmCaptureHandle> {
  let disposed = false;
  let currentSr = opts.targetSr;
  const silenceGain = opts.ctx.createGain();
  silenceGain.gain.value = 0;

  const ok = await loadWorkletModule(opts.ctx);
  if (disposed) {
    try {
      silenceGain.disconnect();
    } catch {
      // ignore
    }
    return { updateTargetSampleRate: () => undefined, dispose: () => undefined };
  }

  if (ok) {
    try {
      const worklet = new AudioWorkletNode(opts.ctx, 'df-pcm-capture', {
        numberOfInputs: 1,
        numberOfOutputs: 1,
        channelCount: 2,
      });
      worklet.port.postMessage({
        targetSr: opts.targetSr,
        frameSamples: opts.frameSamples,
        highPass: opts.highPass,
      });
      worklet.port.onmessage = (ev) => {
        if (disposed || !(ev.data instanceof ArrayBuffer)) return;
        opts.onFrame(new Float32Array(ev.data), currentSr);
      };
      opts.source.connect(worklet);
      worklet.connect(silenceGain);
      silenceGain.connect(opts.ctx.destination);
      return {
        updateTargetSampleRate: (sr: number) => {
          currentSr = sr;
          try {
            worklet.port.postMessage({ targetSr: sr });
          } catch {
            // ignore
          }
        },
        dispose: () => {
          if (disposed) return;
          disposed = true;
          try {
            worklet.port.onmessage = null;
            opts.source.disconnect(worklet);
          } catch {
            // ignore
          }
          try {
            worklet.disconnect();
            silenceGain.disconnect();
          } catch {
            // ignore
          }
        },
      };
    } catch {
      // Fall through cleanly to ScriptProcessorNode below
    }
  }

  // Fallback for environments without AudioWorklet support
  if (typeof opts.ctx.createScriptProcessor !== 'function') {
    return { updateTargetSampleRate: () => undefined, dispose: () => undefined };
  }
  const proc = opts.ctx.createScriptProcessor(1024, 2, 1);
  let fracPos = 0;
  let prevSample = 0;
  let hpPrevIn = 0;
  let hpPrevOut = 0;
  const buf: number[] = [];
  const rcAlpha = 0.96;

  proc.onaudioprocess = (ev) => {
    if (disposed) return;
    const ch0 = ev.inputBuffer.getChannelData(0);
    const ch1 = ev.inputBuffer.numberOfChannels > 1 ? ev.inputBuffer.getChannelData(1) : null;
    const len = ch0.length;
    if (len === 0) return;
    const step = (opts.ctx.sampleRate || 48000) / currentSr;
    let pos = fracPos;
    while (pos < len) {
      const idx = Math.floor(pos);
      const frac = pos - idx;
      const m0 = idx === 0 ? prevSample : ch1 ? (ch0[idx - 1] + ch1[idx - 1]) * 0.5 : ch0[idx - 1];
      const m1 = ch1 ? (ch0[idx] + ch1[idx]) * 0.5 : ch0[idx];
      const m2 = idx + 1 < len ? (ch1 ? (ch0[idx + 1] + ch1[idx + 1]) * 0.5 : ch0[idx + 1]) : m1;
      const lp0 = 0.25 * m0 + 0.5 * m1 + 0.25 * m2;
      const lp1 = 0.25 * m1 + 0.5 * m2 + 0.25 * m2;
      let s = lp0 + (lp1 - lp0) * frac * 0.5;
      if (opts.highPass) {
        const hp = rcAlpha * (hpPrevOut + s - hpPrevIn);
        hpPrevIn = s;
        hpPrevOut = hp;
        s = hp;
      }
      buf.push(s);
      if (buf.length >= opts.frameSamples) {
        opts.onFrame(new Float32Array(buf.splice(0, opts.frameSamples)), currentSr);
      }
      pos += step;
    }
    fracPos = pos - len;
    prevSample = ch1 ? (ch0[len - 1] + ch1[len - 1]) * 0.5 : ch0[len - 1];
  };

  opts.source.connect(proc);
  proc.connect(silenceGain);
  silenceGain.connect(opts.ctx.destination);

  return {
    updateTargetSampleRate: (sr: number) => {
      currentSr = sr;
    },
    dispose: () => {
      if (disposed) return;
      disposed = true;
      try {
        proc.onaudioprocess = null;
        opts.source.disconnect(proc);
      } catch {
        // ignore
      }
      try {
        proc.disconnect();
        silenceGain.disconnect();
      } catch {
        // ignore
      }
    },
  };
}
