import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  Bluetooth,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Headphones,
  Mic,
  RefreshCw,
  ShieldCheck,
  Speaker,
  Usb,
  Volume2,
  AlertTriangle,
} from 'lucide-react';
import {
  startAudioSelfTest,
  type AudioDevicesSnapshot,
  type AudioSelfTestController,
} from '../../services/audioDeviceManager';
import type {
  AudioDiagnosticCategory,
  AudioDiagnosticReport,
  AudioRouteKind,
  NetworkStatsSnapshot,
} from '../../services/audioDiagnostics';
import type { UILanguage } from '../../types/media';

const T_DEV = {
  ar: {
    routeLabel: 'مسار الصوت النشط',
    routeSpeaker: 'مكبر الصوت المدمج',
    routeWired: 'سماعة سلكية',
    routeUsb: 'سماعة USB',
    routeBluetooth: 'بلوتوث (HFP/صوت المكالمات)',
    btHint: 'يضبط النظام الميكروفون التوافقي لملف المكالمات تلقائياً للحفاظ على ثبات الصوت وعزل الصدى.',
    inputMic: 'الميكروفون',
    outputSpk: 'مخرج الصوت (السماعة)',
    defaultDev: 'الافتراضي للنظام',
    nativeRouteOnly: 'يُدار اختيار السماعة تلقائياً بواسطة المتصفح ونظام التشغيل على هذا الجهاز.',
    startMicTest: 'اختبار الميكروفون',
    stopMicTest: 'إيقاف الاختبار',
    playChime: 'اختبار السماعة (نغمة)',
    chimePlayed: 'تم إرسال نغمة الاختبار ✓',
    micSignalGood: 'إشارة الميكروفون واضحة ✓',
    micSpeakHint: 'تحدث الآن لمراقبة مستوى الصوت…',
    errPerm: 'إذن الميكروفون مرفوض من المتصفح.',
    errNoDev: 'لم يتم العثور على ميكروفون متصل.',
    errUnavail: 'تعذر تشغيل الميكروفون للاختبار.',
    netTitle: 'حالة الشبكة والتكيّف التلقائي',
    turnActive: 'TURN Relay',
    p2pActive: 'P2P STUN',
    turnConfigured: 'TURN متاح',
    turnMissing: 'STUN فقط (أضف متغيرات TURN)',
    diagBtn: 'التشخيص الفني الداخلي (7 محاور)',
    refreshDevs: 'تحديث الأجهزة',
  },
  en: {
    routeLabel: 'Active Audio Route',
    routeSpeaker: 'Built-in Speaker',
    routeWired: 'Wired Headset',
    routeUsb: 'USB Headset',
    routeBluetooth: 'Bluetooth (Hands-Free Profile)',
    btHint: 'Bluetooth mic profile uses speech-band tuning with relaxed constraints to prevent attenuation and jitter.',
    inputMic: 'Microphone Input',
    outputSpk: 'Audio Output (Speaker)',
    defaultDev: 'System Default',
    nativeRouteOnly: 'Output speaker routing is managed natively by this browser/OS.',
    startMicTest: 'Test Microphone',
    stopMicTest: 'Stop Test',
    playChime: 'Test Speaker Chime',
    chimePlayed: 'Test chime played ✓',
    micSignalGood: 'Microphone signal detected ✓',
    micSpeakHint: 'Speak now to verify input level…',
    errPerm: 'Microphone permission denied by browser.',
    errNoDev: 'No microphone device detected.',
    errUnavail: 'Microphone unavailable for testing.',
    netTitle: 'Live Network & Adaptation',
    turnActive: 'TURN Relay',
    p2pActive: 'P2P STUN',
    turnConfigured: 'TURN ready',
    turnMissing: 'STUN only (configure TURN env)',
    diagBtn: 'Internal Audio Diagnostics (7 Categories)',
    refreshDevs: 'Refresh devices',
  },
  de: {
    routeLabel: 'Aktiver Audioweg',
    routeSpeaker: 'Geräte-Lautsprecher',
    routeWired: 'Kabel-Headset',
    routeUsb: 'USB-Headset',
    routeBluetooth: 'Bluetooth (Freisprechprofil)',
    btHint: 'Für Bluetooth-Headsets werden kompatible Abtastraten und sanfte Verstärkung automatisch aktiviert.',
    inputMic: 'Mikrofon',
    outputSpk: 'Audioausgang (Lautsprecher)',
    defaultDev: 'Systemstandard',
    nativeRouteOnly: 'Die Lautsprecherwahl wird auf diesem Gerät nativ vom Browser gesteuert.',
    startMicTest: 'Mikrofon testen',
    stopMicTest: 'Test stoppen',
    playChime: 'Lautsprecher-Ton testen',
    chimePlayed: 'Testton abgespielt ✓',
    micSignalGood: 'Mikrofonsignal erkannt ✓',
    micSpeakHint: 'Jetzt sprechen, um den Pegel zu prüfen…',
    errPerm: 'Mikrofonberechtigung verweigert.',
    errNoDev: 'Kein Mikrofon erkannt.',
    errUnavail: 'Mikrofon für Test nicht verfügbar.',
    netTitle: 'Netzwerkstatus & Anpassung',
    turnActive: 'TURN-Relay',
    p2pActive: 'P2P STUN',
    turnConfigured: 'TURN bereit',
    turnMissing: 'Nur STUN (TURN konfigurieren)',
    diagBtn: 'Interne Audiodiagnose (7 Bereiche)',
    refreshDevs: 'Geräte aktualisieren',
  },
} as const;

const CAT_LABELS: Record<AudioDiagnosticCategory, Record<UILanguage, string>> = {
  mic_capture: { ar: 'التقاط الميكروفون', en: 'Mic Capture', de: 'Mikrofonaufnahme' },
  publish: { ar: 'بث الصوت الصادر', en: 'Publish Uplink', de: 'Sende-Stream' },
  network_transmission: { ar: 'جودة الشبكة والنقل', en: 'Network / ICE', de: 'Netzwerk / ICE' },
  remote_subscription: { ar: 'استقبال المشاركين', en: 'Remote Subscriptions', de: 'Empfang' },
  playback: { ar: 'التشغيل والسماعة', en: 'Audio Playback', de: 'Wiedergabe' },
  device_routing: { ar: 'تبديل الأجهزة والبلوتوث', en: 'Device Routing', de: 'Gerätewahl' },
  presentation_overload: { ar: 'حمل العرض والسبورة', en: 'Presentation Load', de: 'Präsentationslast' },
};

export interface AudioDeviceTestPanelProps {
  lang: UILanguage;
  devices: AudioDevicesSnapshot;
  selectedInputId: string;
  selectedOutputId: string;
  routeKind: AudioRouteKind;
  onRefreshDevices: () => Promise<AudioDevicesSnapshot>;
  onSelectInput: (deviceId: string) => Promise<unknown> | void;
  onSelectOutput: (deviceId: string) => Promise<unknown> | void;
  networkStats?: NetworkStatsSnapshot;
  canViewDiagnostics?: boolean;
  getDiagnosticReport?: () => AudioDiagnosticReport | null;
}

export const AudioDeviceTestPanel: React.FC<AudioDeviceTestPanelProps> = ({
  lang,
  devices,
  selectedInputId,
  selectedOutputId,
  routeKind,
  onRefreshDevices,
  onSelectInput,
  onSelectOutput,
  networkStats,
  canViewDiagnostics = false,
  getDiagnosticReport,
}) => {
  const t = T_DEV[lang];
  const [testingMic, setTestingMic] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [peakSeen, setPeakSeen] = useState(false);
  const [testErr, setTestErr] = useState('');
  const [chimeStatus, setChimeStatus] = useState(false);
  const [diagOpen, setDiagOpen] = useState(false);
  const [diagReport, setDiagReport] = useState<AudioDiagnosticReport | null>(null);
  const ctrlRef = useRef<AudioSelfTestController | null>(null);

  const stopTest = () => {
    ctrlRef.current?.stop();
    ctrlRef.current = null;
    setTestingMic(false);
    setMicLevel(0);
  };

  useEffect(() => {
    void onRefreshDevices();
    return () => {
      ctrlRef.current?.stop();
      ctrlRef.current = null;
    };
  }, [onRefreshDevices]);

  const toggleMicTest = async () => {
    if (testingMic) {
      stopTest();
      return;
    }
    setTestErr('');
    setPeakSeen(false);
    setTestingMic(true);
    const ctrl = await startAudioSelfTest({
      inputDeviceId: selectedInputId || undefined,
      outputDeviceId: selectedOutputId || undefined,
      onLevel: (lvl) => {
        setMicLevel(lvl);
        if (lvl >= 0.08) setPeakSeen(true);
      },
      onError: (reason) => {
        setTestErr(reason === 'permission' ? t.errPerm : reason === 'no-device' ? t.errNoDev : t.errUnavail);
        setTestingMic(false);
      },
    });
    ctrlRef.current = ctrl;
  };

  const triggerChime = async () => {
    setChimeStatus(false);
    if (ctrlRef.current) {
      const ok = await ctrlRef.current.playTestTone(selectedOutputId || undefined);
      setChimeStatus(ok);
    } else {
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return;
      try {
        const ctx = new Ctx({ latencyHint: 'interactive' });
        if (ctx.state === 'suspended') await ctx.resume();
        const setSink = (ctx as AudioContext & { setSinkId?: (id: string) => Promise<void> }).setSinkId;
        if (selectedOutputId && devices.outputSelectionSupported && typeof setSink === 'function') {
          await setSink.call(ctx, selectedOutputId).catch(() => undefined);
        }
        const now = ctx.currentTime;
        const note = (freq: number, start: number, dur: number) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(freq, start);
          gain.gain.setValueAtTime(0.0001, start);
          gain.gain.exponentialRampToValueAtTime(0.14, start + 0.03);
          gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(start);
          osc.stop(start + dur + 0.02);
        };
        note(523.25, now + 0.02, 0.22);
        note(783.99, now + 0.24, 0.28);
        setChimeStatus(true);
        window.setTimeout(() => {
          if (ctx.state !== 'closed') void ctx.close().catch(() => undefined);
        }, 700);
      } catch {
        setChimeStatus(false);
      }
    }
    window.setTimeout(() => setChimeStatus(false), 2600);
  };

  const toggleDiagnostics = () => {
    const next = !diagOpen;
    setDiagOpen(next);
    if (next && getDiagnosticReport) {
      setDiagReport(getDiagnosticReport());
    }
  };

  const routeBadge = (() => {
    switch (routeKind) {
      case 'bluetooth':
        return { icon: <Bluetooth className="h-3.5 w-3.5 text-sky-300" />, text: t.routeBluetooth };
      case 'usb':
        return { icon: <Usb className="h-3.5 w-3.5 text-[#3EF2DF]" />, text: t.routeUsb };
      case 'wired':
        return { icon: <Headphones className="h-3.5 w-3.5 text-emerald-300" />, text: t.routeWired };
      default:
        return { icon: <Speaker className="h-3.5 w-3.5 text-[#F3CF68]" />, text: t.routeSpeaker };
    }
  })();

  return (
    <div className="space-y-3 text-xs">
      {/* Detected Route Indicator */}
      <div className="rounded-2xl border border-white/10 bg-[#051B27] px-3 py-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[10px] font-bold uppercase tracking-wider text-white/55">{t.routeLabel}</span>
          <button
            type="button"
            onClick={() => void onRefreshDevices()}
            className="inline-flex items-center gap-1 rounded-full bg-white/8 px-2 py-0.5 text-[10px] font-bold text-[#3EF2DF] hover:bg-white/15"
          >
            <RefreshCw className="h-3 w-3" /> {t.refreshDevs}
          </button>
        </div>
        <div className="mt-1.5 flex items-center gap-2 font-extrabold text-white">
          {routeBadge.icon}
          <span>{routeBadge.text}</span>
        </div>
        {routeKind === 'bluetooth' ? (
          <p className="mt-1.5 text-[10px] leading-relaxed text-sky-200/80">{t.btHint}</p>
        ) : null}
      </div>

      {/* Input Microphone Selector */}
      <div>
        <label className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-white/60">
          {t.inputMic}
        </label>
        <select
          value={selectedInputId}
          onChange={(e) => void onSelectInput(e.target.value)}
          className="w-full rounded-xl border border-white/15 bg-[#041B18] px-3 py-2 text-xs font-semibold text-white focus:border-[#3EF2DF] focus:outline-none"
        >
          <option value="">{t.defaultDev}</option>
          {devices.inputs.map((d) => (
            <option key={d.deviceId} value={d.deviceId}>
              {d.label}
            </option>
          ))}
        </select>
      </div>

      {/* Capability-gated Output Speaker Selector (never renders fake controls on iOS/Android) */}
      <div>
        <label className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-white/60">
          {t.outputSpk}
        </label>
        {devices.outputSelectionSupported ? (
          <select
            value={selectedOutputId}
            onChange={(e) => void onSelectOutput(e.target.value)}
            className="w-full rounded-xl border border-white/15 bg-[#041B18] px-3 py-2 text-xs font-semibold text-white focus:border-[#3EF2DF] focus:outline-none"
          >
            <option value="">{t.defaultDev}</option>
            {devices.outputs.map((d) => (
              <option key={d.deviceId} value={d.deviceId}>
                {d.label}
              </option>
            ))}
          </select>
        ) : (
          <p className="rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-[10px] text-white/70">
            {t.nativeRouteOnly}
          </p>
        )}
      </div>

      {/* Real Microphone & Speaker Self-Test */}
      <div className="rounded-2xl border border-[#3EF2DF]/20 bg-[#051B27]/90 p-3 space-y-2.5">
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => void toggleMicTest()}
            className={`flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-extrabold transition ${
              testingMic
                ? 'bg-red-600/90 text-white'
                : 'bg-white/10 text-white hover:bg-white/20'
            }`}
          >
            <Mic className="h-3.5 w-3.5" />
            <span>{testingMic ? t.stopMicTest : t.startMicTest}</span>
          </button>
          <button
            type="button"
            onClick={() => void triggerChime()}
            className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#F3CF68]/20 border border-[#F3CF68]/45 px-3 py-2 text-xs font-extrabold text-[#F3CF68] hover:bg-[#F3CF68]/30"
          >
            <Volume2 className="h-3.5 w-3.5" />
            <span>{chimeStatus ? t.chimePlayed : t.playChime}</span>
          </button>
        </div>

        {testingMic ? (
          <div className="space-y-1">
            <div className="h-2 w-full overflow-hidden rounded-full bg-white/10">
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#3EF2DF] to-[#F3CF68] transition-all duration-75"
                style={{ width: `${Math.max(4, Math.round(micLevel * 100))}%` }}
              />
            </div>
            <p className="text-[10px] font-semibold text-white/75">
              {peakSeen ? t.micSignalGood : t.micSpeakHint}
            </p>
          </div>
        ) : null}

        {testErr ? (
          <p className="text-[10px] font-bold text-amber-300">{testErr}</p>
        ) : null}
      </div>

      {/* Live WebRTC Stats & Network Adaptation Summary */}
      {networkStats && networkStats.updatedAt > 0 ? (
        <div className="rounded-2xl border border-white/10 bg-[#051B27] px-3 py-2.5 space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-white/60">
              <Activity className="h-3 w-3 text-[#3EF2DF]" /> {t.netTitle}
            </span>
            <span className="rounded-full bg-[#064E42] px-2 py-0.5 text-[10px] font-extrabold uppercase text-[#3EF2DF]">
              {networkStats.tier}
            </span>
          </div>
          <div className="grid grid-cols-3 gap-1.5 text-[10px] text-white/80">
            <div className="rounded-lg bg-white/5 px-2 py-1">RTT: {networkStats.rttMs}ms</div>
            <div className="rounded-lg bg-white/5 px-2 py-1">Loss: {networkStats.lossPct}%</div>
            <div className="rounded-lg bg-white/5 px-2 py-1">Jitter: {networkStats.jitterMs}ms</div>
          </div>
          <div className="flex items-center justify-between text-[10px] text-white/65">
            <span>{networkStats.usingTurn ? t.turnActive : t.p2pActive}</span>
            <span>{networkStats.hasServerTurn ? t.turnConfigured : t.turnMissing}</span>
          </div>
        </div>
      ) : null}

      {/* Host / Moderator Internal 7-Category Audio Diagnostics (privacy-safe, zero PII/raw audio) */}
      {canViewDiagnostics && getDiagnosticReport ? (
        <div className="rounded-2xl border border-white/10 bg-[#051B27] px-3 py-2">
          <button
            type="button"
            onClick={toggleDiagnostics}
            className="flex w-full items-center justify-between text-[11px] font-bold text-white/85"
          >
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck className="h-3.5 w-3.5 text-[#3EF2DF]" />
              <span>{t.diagBtn}</span>
            </span>
            {diagOpen ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
          </button>
          {diagOpen && diagReport ? (
            <div className="mt-2 space-y-1 border-t border-white/10 pt-2">
              {(Object.keys(diagReport.categories) as AudioDiagnosticCategory[]).map((cat) => {
                const entry = diagReport.categories[cat];
                return (
                  <div key={cat} className="flex items-center justify-between gap-2 text-[10px]">
                    <span className="truncate text-white/80">{CAT_LABELS[cat][lang]}</span>
                    <span
                      className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 font-bold ${
                        entry.status === 'fail'
                          ? 'bg-red-500/20 text-red-300'
                          : entry.status === 'warn'
                            ? 'bg-amber-500/20 text-amber-300'
                            : 'bg-emerald-500/15 text-emerald-300'
                      }`}
                    >
                      {entry.status === 'ok' ? (
                        <CheckCircle2 className="h-2.5 w-2.5" />
                      ) : (
                        <AlertTriangle className="h-2.5 w-2.5" />
                      )}
                      {entry.status.toUpperCase()}
                      {entry.count > 0 ? ` (${entry.count})` : ''}
                    </span>
                  </div>
                );
              })}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
};
