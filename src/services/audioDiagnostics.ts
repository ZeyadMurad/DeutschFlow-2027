// Privacy-safe, structured internal Audio Diagnostics engine (§10).
//
// Collects bounded lifecycle events + WebRTC metrics without recording raw audio,
// chat content, or sensitive user PII, and classifies anomalies across 7 distinct
// diagnostic categories for troubleshooting.

export type AudioDiagnosticCategory =
  | 'mic_capture'
  | 'publish'
  | 'network_transmission'
  | 'remote_subscription'
  | 'playback'
  | 'device_routing'
  | 'presentation_overload';

export type AudioDiagnosticEventType =
  | 'room_connected'
  | 'mic_initialized'
  | 'mic_publishing'
  | 'mic_muted'
  | 'mic_unmuted'
  | 'camera_capture_started'
  | 'camera_published'
  | 'camera_stopped'
  | 'remote_subscribed'
  | 'remote_camera_subscribed'
  | 'remote_playback_started'
  | 'remote_playback_blocked'
  | 'ice_state'
  | 'reconnecting'
  | 'reconnected'
  | 'stats_warning'
  | 'track_interrupted'
  | 'track_recovered'
  | 'device_changed_input'
  | 'device_changed_output'
  | 'screen_share_started'
  | 'screen_share_stopped'
  | 'quality_degraded'
  | 'quality_recovered'
  | 'video_bitrate_adapted'
  | 'presentation_overload';

export type AudioDiagnosticSeverity = 'info' | 'warn' | 'error';

export type NetworkQualityTier = 'excellent' | 'good' | 'fair' | 'poor' | 'critical';

export type AudioRouteKind = 'speaker' | 'wired' | 'usb' | 'bluetooth';

export interface AudioDiagnosticEntry {
  seq: number;
  at: string;
  ts: number;
  type: AudioDiagnosticEventType;
  category: AudioDiagnosticCategory;
  severity: AudioDiagnosticSeverity;
  detail: string;
  metrics?: Record<string, number | string | boolean>;
}

export interface NetworkStatsSnapshot {
  tier: NetworkQualityTier;
  rttMs: number;
  jitterMs: number;
  lossPct: number;
  concealedPct: number;
  availableOutKbps: number;
  inAudioKbps: number;
  outAudioKbps: number;
  inVideoKbps: number;
  outVideoKbps: number;
  framesPerSecond: number;
  framesDropped: number;
  videoWidth: number;
  videoHeight: number;
  retransmitPct: number;
  packetsLostTotal: number;
  packetsReceivedTotal: number;
  usingTurn: boolean;
  hasServerTurn: boolean;
  connectedPeers: number;
  totalPeers: number;
  relayActive: boolean;
  updatedAt: number;
}

export interface PresentationBudget {
  tier: NetworkQualityTier;
  targetFps: number;
  snapshotIntervalMs: number;
  disableSnapshots: boolean;
  maxWidth: number;
  maxHeight: number;
  webpQuality: number;
}

export interface AudioDiagnosticReport {
  generatedAt: string;
  network: NetworkStatsSnapshot;
  routeKind: AudioRouteKind;
  categories: Record<AudioDiagnosticCategory, { status: 'ok' | 'warn' | 'fail'; count: number; lastDetail: string }>;
  recentEvents: AudioDiagnosticEntry[];
}

const MAX_DIAGNOSTIC_EVENTS = 200;

export function emptyNetworkStats(): NetworkStatsSnapshot {
  return {
    tier: 'good',
    rttMs: 0,
    jitterMs: 0,
    lossPct: 0,
    concealedPct: 0,
    availableOutKbps: 0,
    inAudioKbps: 0,
    outAudioKbps: 0,
    inVideoKbps: 0,
    outVideoKbps: 0,
    framesPerSecond: 0,
    framesDropped: 0,
    videoWidth: 0,
    videoHeight: 0,
    retransmitPct: 0,
    packetsLostTotal: 0,
    packetsReceivedTotal: 0,
    usingTurn: false,
    hasServerTurn: false,
    connectedPeers: 0,
    totalPeers: 0,
    relayActive: false,
    updatedAt: 0,
  };
}

export function budgetForTier(
  tier: NetworkQualityTier,
  allPeersRtcVideoConnected: boolean
): PresentationBudget {
  switch (tier) {
    case 'critical':
      return {
        tier,
        targetFps: 5,
        snapshotIntervalMs: 3600,
        disableSnapshots: allPeersRtcVideoConnected,
        maxWidth: 854,
        maxHeight: 480,
        webpQuality: 0.56,
      };
    case 'poor':
      return {
        tier,
        targetFps: 10,
        snapshotIntervalMs: 2400,
        disableSnapshots: allPeersRtcVideoConnected,
        maxWidth: 1024,
        maxHeight: 576,
        webpQuality: 0.64,
      };
    case 'fair':
      return {
        tier,
        targetFps: 15,
        snapshotIntervalMs: 1600,
        disableSnapshots: allPeersRtcVideoConnected,
        maxWidth: 1280,
        maxHeight: 720,
        webpQuality: 0.72,
      };
    case 'good':
    case 'excellent':
    default:
      return {
        tier,
        targetFps: 24,
        snapshotIntervalMs: 1100,
        disableSnapshots: allPeersRtcVideoConnected,
        maxWidth: 1280,
        maxHeight: 720,
        webpQuality: 0.76,
      };
  }
}

export class AudioDiagnosticsCollector {
  private events: AudioDiagnosticEntry[] = [];
  private seq = 0;
  private network: NetworkStatsSnapshot = emptyNetworkStats();
  private routeKind: AudioRouteKind = 'speaker';

  record(
    type: AudioDiagnosticEventType,
    category: AudioDiagnosticCategory,
    severity: AudioDiagnosticSeverity,
    detail: string,
    metrics?: Record<string, number | string | boolean>
  ): void {
    this.seq += 1;
    this.events.push({
      seq: this.seq,
      at: new Date().toISOString(),
      ts: Date.now(),
      type,
      category,
      severity,
      detail: detail.slice(0, 180),
      metrics,
    });
    if (this.events.length > MAX_DIAGNOSTIC_EVENTS) {
      this.events.splice(0, this.events.length - MAX_DIAGNOSTIC_EVENTS);
    }
  }

  updateNetwork(next: NetworkStatsSnapshot): void {
    this.network = next;
  }

  updateRouteKind(kind: AudioRouteKind): void {
    this.routeKind = kind;
  }

  getNetwork(): NetworkStatsSnapshot {
    return this.network;
  }

  getEvents(limit = 60): AudioDiagnosticEntry[] {
    return this.events.slice(-Math.max(1, limit));
  }

  clear(): void {
    this.events = [];
    this.network = emptyNetworkStats();
  }

  buildReport(): AudioDiagnosticReport {
    const categories: AudioDiagnosticReport['categories'] = {
      mic_capture: { status: 'ok', count: 0, lastDetail: '' },
      publish: { status: 'ok', count: 0, lastDetail: '' },
      network_transmission: { status: 'ok', count: 0, lastDetail: '' },
      remote_subscription: { status: 'ok', count: 0, lastDetail: '' },
      playback: { status: 'ok', count: 0, lastDetail: '' },
      device_routing: { status: 'ok', count: 0, lastDetail: '' },
      presentation_overload: { status: 'ok', count: 0, lastDetail: '' },
    };

    const cutoff = Date.now() - 180_000;
    for (const ev of this.events) {
      if (ev.ts < cutoff) continue;
      if (ev.severity === 'info') continue;
      const bucket = categories[ev.category];
      bucket.count += 1;
      bucket.lastDetail = ev.detail;
      if (ev.severity === 'error') {
        bucket.status = 'fail';
      } else if (bucket.status !== 'fail') {
        bucket.status = 'warn';
      }
    }

    if (this.network.tier === 'critical') {
      categories.network_transmission.status = 'fail';
      if (!categories.network_transmission.lastDetail) {
        categories.network_transmission.lastDetail = `RTT ${this.network.rttMs}ms, loss ${this.network.lossPct}%`;
      }
    } else if (this.network.tier === 'poor' && categories.network_transmission.status === 'ok') {
      categories.network_transmission.status = 'warn';
      if (!categories.network_transmission.lastDetail) {
        categories.network_transmission.lastDetail = `RTT ${this.network.rttMs}ms, jitter ${this.network.jitterMs}ms`;
      }
    }

    return {
      generatedAt: new Date().toISOString(),
      network: { ...this.network },
      routeKind: this.routeKind,
      categories,
      recentEvents: this.getEvents(40),
    };
  }
}
