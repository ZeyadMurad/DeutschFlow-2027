import assert from 'assert';
import crypto from 'crypto';
import http from 'http';
import express from 'express';
import { WebSocket } from 'ws';

import {
  buildHmacTurnServer,
  hasServerTurnConfigured,
  resolveLiveIceServers,
} from '../server/liveIceConfig.js';
import { createLiveCommunityRouter } from '../server/liveCommunity.js';
import { attachLiveSignaling, sdpPublishesAudio, sdpPublishesVideo } from '../server/liveSignaling.js';
import { signLiveJoinToken, verifyLiveJoinToken } from '../server/liveJoinToken.js';
import { getAuthSigningSecret } from '../server/webauthn.js';

import {
  AudioDiagnosticsCollector,
  budgetForTier,
  emptyNetworkStats,
} from '../src/services/audioDiagnostics.js';
import {
  buildSafeMicConstraints,
  classifyAudioDeviceLabel,
  isOutputSelectionSupported,
} from '../src/services/audioDeviceManager.js';
import {
  decodePcm16,
  encodeMulaw,
  encodePcm16,
  tuneOpusSdp,
} from '../src/services/liveAudioClient.js';

let passed = 0;
let failed = 0;

async function test(name: string, fn: () => void | Promise<void>): Promise<void> {
  try {
    await fn();
    passed += 1;
    console.log(`PASS — ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`FAIL — ${name}:`, err instanceof Error ? err.message : err);
  }
}

function makeSignedUserToken(sub: string): string {
  const payload = {
    sub,
    role: 'user',
    iat: Date.now(),
    exp: Date.now() + 60_000,
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', getAuthSigningSecret()).update(payloadB64).digest('base64url');
  return `${payloadB64}.${sig}`;
}

async function run(): Promise<void> {
  await test('ICE/TURN resolver defaults to STUN without secrets when env unconfigured', async () => {
    delete process.env.TURN_URLS;
    delete process.env.TURN_SHARED_SECRET;
    delete process.env.TURN_USER;
    delete process.env.TURN_PASS;
    assert.strictEqual(hasServerTurnConfigured(), false);
    const res = await resolveLiveIceServers('user-123');
    assert.strictEqual(res.hasTurn, false);
    assert.deepStrictEqual(res.providers, ['stun']);
    assert.ok(res.iceServers.length >= 1);
  });

  await test('buildHmacTurnServer generates valid time-limited coturn HMAC-SHA1 credentials without leaking secret', async () => {
    const fixedNow = 1_760_000_000_000;
    const secret = 'super-secret-coturn-key';
    const entry = buildHmacTurnServer(
      ['turn:turn.example.com:3478?transport=udp', 'turns:turn.example.com:5349?transport=tcp'],
      secret,
      'teacher_42',
      3600,
      fixedNow
    );
    assert.ok(typeof entry.username === 'string' && entry.username.endsWith(':teacher_42'));
    const expectedCred = crypto.createHmac('sha1', secret).update(entry.username!).digest('base64');
    assert.strictEqual(entry.credential, expectedCred);
    assert.ok(!JSON.stringify(entry).includes(secret));
  });

  await test('Express GET /api/live/ice-servers enforces auth (401 unauth, 200 auth with no-store + HMAC TURN)', async () => {
    process.env.TURN_URLS = 'turn:relay.deutschflow.test:3478?transport=udp,turns:relay.deutschflow.test:5349?transport=tcp';
    process.env.TURN_SHARED_SECRET = 'test-turn-shared-secret-value';

    const app = express();
    app.use(express.json());
    app.use(createLiveCommunityRouter());
    const server = http.createServer(app);
    attachLiveSignaling(server);

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    assert.ok(addr && typeof addr === 'object');
    const base = `http://127.0.0.1:${addr.port}`;

    try {
      const capsRes = await fetch(`${base}/api/live/capabilities`);
      assert.strictEqual(capsRes.status, 200);
      const capsJson = (await capsRes.json()) as { hasTurn?: boolean };
      assert.strictEqual(capsJson.hasTurn, true);

      const unauthRes = await fetch(`${base}/api/live/ice-servers`);
      assert.strictEqual(unauthRes.status, 401);

      const token = makeSignedUserToken('11111111-2222-3333-4444-555555555555');
      const authRes = await fetch(`${base}/api/live/ice-servers`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      assert.strictEqual(authRes.status, 200);
      assert.strictEqual(authRes.headers.get('cache-control'), 'no-store');
      const body = (await authRes.json()) as {
        hasTurn: boolean;
        ttlSeconds: number;
        iceServers: Array<{ urls: string | string[]; username?: string; credential?: string }>;
      };
      assert.strictEqual(body.hasTurn, true);
      assert.ok(body.ttlSeconds >= 300);
      assert.ok(body.iceServers.some((s) => s.username?.endsWith(':11111111-2222-3333-4444-555555555555')));
      const serialized = JSON.stringify(body);
      assert.ok(!serialized.includes('test-turn-shared-secret-value'));

      // Real WebSocket handshake rejects missing/invalid join token cleanly
      const wsClosed = await new Promise<{ code: number; errMsg: string }>((resolve) => {
        const ws = new WebSocket(`ws://127.0.0.1:${addr.port}/ws/live`);
        let errMsg = '';
        ws.on('message', (d) => {
          errMsg = String(d);
        });
        ws.on('close', (code) => {
          resolve({ code, errMsg });
        });
        ws.on('open', () => {
          ws.send(JSON.stringify({ type: 'join', token: 'forged.invalid.token' }));
        });
      });
      assert.strictEqual(wsClosed.code, 1008);
      assert.ok(wsClosed.errMsg.includes('غير صالح'));
    } finally {
      delete process.env.TURN_URLS;
      delete process.env.TURN_SHARED_SECRET;
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  await test('Opus SDP tuning applies 20ms packetization, FEC, adaptive DTX & strips stereo', () => {
    const rawSdp = [
      'v=0',
      'm=audio 9 UDP/TLS/RTP/SAVPF 111 0',
      'a=rtpmap:111 opus/48000/2',
      'a=fmtp:111 minptime=10;useinbandfec=1;stereo=1',
      '',
    ].join('\r\n');

    const healthy = tuneOpusSdp(rawSdp, { lowBandwidth: false, dtx: false });
    assert.ok(healthy.includes('minptime=10'));
    assert.ok(healthy.includes('ptime=20'));
    assert.ok(healthy.includes('useinbandfec=1'));
    assert.ok(healthy.includes('usedtx=0'));
    assert.ok(healthy.includes('maxaveragebitrate=64000'));
    assert.ok(!healthy.includes('stereo=1'));

    const degraded = tuneOpusSdp(rawSdp, { lowBandwidth: true, dtx: true });
    assert.ok(degraded.includes('usedtx=1'));
    assert.ok(degraded.includes('maxaveragebitrate=32000'));
    assert.ok(degraded.includes('useinbandfec=1'));
  });

  await test('PCM16 & G.711 u-law codecs encode accurately and u-law cuts WS payload by 50%', () => {
    const samples = new Float32Array(480);
    for (let i = 0; i < samples.length; i++) {
      samples[i] = 0.65 * Math.sin((2 * Math.PI * 440 * i) / 24000);
    }
    const b64Pcm = encodePcm16(samples);
    const decoded = decodePcm16(Buffer.from(b64Pcm, 'base64'));
    assert.strictEqual(decoded.length, 480);
    for (let i = 0; i < decoded.length; i++) {
      assert.ok(Math.abs(decoded[i] - samples[i]) < 0.002);
    }

    const b64Mulaw = encodeMulaw(samples);
    const pcmBytes = Buffer.from(b64Pcm, 'base64').byteLength;
    const mulawBytes = Buffer.from(b64Mulaw, 'base64').byteLength;
    assert.strictEqual(pcmBytes, 960);
    assert.strictEqual(mulawBytes, 480);
  });

  await test('Headphone / Bluetooth label classification & constraint builder avoids legacy goog*2 stacking', () => {
    assert.strictEqual(classifyAudioDeviceLabel('AirPods Pro Hands-Free'), 'bluetooth');
    assert.strictEqual(classifyAudioDeviceLabel('Jabra EVOLVE USB'), 'usb');
    assert.strictEqual(classifyAudioDeviceLabel('Apple 3.5mm Wired Headset'), 'wired');
    assert.strictEqual(classifyAudioDeviceLabel('Internal Microphone'), 'speaker');
    assert.strictEqual(isOutputSelectionSupported(), false);

    const bt = buildSafeMicConstraints({ isBluetooth: true }) as Record<string, unknown>;
    assert.strictEqual('googAutoGainControl2' in bt, false);
    assert.strictEqual('googEchoCancellation2' in bt, false);
    assert.strictEqual('sampleRate' in bt, false);
    assert.deepStrictEqual(bt.autoGainControl, { ideal: false });

    const wired = buildSafeMicConstraints({ isBluetooth: false }) as Record<string, unknown>;
    assert.deepStrictEqual(wired.autoGainControl, { ideal: true });
    assert.deepStrictEqual(wired.echoCancellation, { ideal: true });
    assert.deepStrictEqual(wired.noiseSuppression, { ideal: true });
  });

  await test('SDP media direction checks enforce listener mute & sharer authorization', () => {
    const listenerRecvOnly = [
      'm=audio 9 UDP/TLS/RTP/SAVPF 111',
      'a=recvonly',
      'm=video 9 UDP/TLS/RTP/SAVPF 96',
      'a=inactive',
    ].join('\r\n');
    assert.strictEqual(sdpPublishesAudio(listenerRecvOnly), false);
    assert.strictEqual(sdpPublishesVideo(listenerRecvOnly), false);

    const listenerTamperedAudio = [
      'm=audio 9 UDP/TLS/RTP/SAVPF 111',
      'a=sendrecv',
      'm=video 9 UDP/TLS/RTP/SAVPF 96',
      'a=recvonly',
    ].join('\r\n');
    assert.strictEqual(sdpPublishesAudio(listenerTamperedAudio), true);
    assert.strictEqual(sdpPublishesVideo(listenerTamperedAudio), false);

    const speakerWithVideo = [
      'm=audio 9 UDP/TLS/RTP/SAVPF 111',
      'a=sendonly',
      'm=video 9 UDP/TLS/RTP/SAVPF 96',
      'a=sendonly',
    ].join('\r\n');
    assert.strictEqual(sdpPublishesAudio(speakerWithVideo), true);
    assert.strictEqual(sdpPublishesVideo(speakerWithVideo), true);
  });

  await test('Join token minting & verification prevents tampering', () => {
    const tok = signLiveJoinToken({
      roomId: 'room-abc',
      userId: 'user-xyz',
      role: 'speaker',
      isModerator: false,
    });
    const parsed = verifyLiveJoinToken(tok);
    assert.ok(parsed);
    assert.strictEqual(parsed!.role, 'speaker');
    assert.strictEqual(verifyLiveJoinToken(tok.replace(/^./, (c) => (c === 'a' ? 'b' : 'a'))), null);
  });

  await test('Adaptive presentation budget protects Priority-1 speech under weak networks & disables redundant WS snapshots', () => {
    const goodRtc = budgetForTier('good', true);
    assert.strictEqual(goodRtc.targetFps, 24);
    assert.strictEqual(goodRtc.disableSnapshots, true);

    const critWs = budgetForTier('critical', false);
    assert.strictEqual(critWs.targetFps, 5);
    assert.strictEqual(critWs.disableSnapshots, false);
    assert.ok(critWs.snapshotIntervalMs >= 3000);
    assert.strictEqual(critWs.maxWidth, 854);
  });

  await test('AudioDiagnosticsCollector covers all 7 categories and enforces bounded ring buffer', () => {
    const diag = new AudioDiagnosticsCollector();
    for (let i = 0; i < 230; i++) {
      diag.record('mic_initialized', 'mic_capture', 'info', `tick ${i}`);
    }
    assert.strictEqual(diag.getEvents(500).length, 200);

    diag.record('stats_warning', 'network_transmission', 'warn', 'RTT spike 410ms');
    diag.record('remote_playback_blocked', 'playback', 'error', 'Autoplay blocked');
    diag.record('presentation_overload', 'presentation_overload', 'warn', 'Slow encode');
    diag.updateNetwork({ ...emptyNetworkStats(), tier: 'critical', rttMs: 650, lossPct: 12 });
    diag.updateRouteKind('bluetooth');

    const rep = diag.buildReport();
    assert.strictEqual(rep.routeKind, 'bluetooth');
    assert.strictEqual(Object.keys(rep.categories).length, 7);
    assert.strictEqual(rep.categories.network_transmission.status, 'fail');
    assert.strictEqual(rep.categories.playback.status, 'fail');
    assert.strictEqual(rep.categories.presentation_overload.status, 'warn');
    assert.strictEqual(rep.categories.device_routing.status, 'ok');
  });

  console.log(`\n=== AUDIO ENGINE VERIFICATION: ${passed}/${passed + failed} passed ===`);
  if (failed > 0) process.exitCode = 1;
}

void run();
