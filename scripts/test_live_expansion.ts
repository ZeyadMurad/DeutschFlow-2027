import assert from 'assert';
import crypto from 'crypto';
import fs from 'fs';
import http from 'http';
import path from 'path';
import express from 'express';
import { WebSocket } from 'ws';

import {
  attachLiveSignaling,
  countSdpSendSections,
  setRoomRecordingState,
  syncRoomCameraLock,
} from '../server/liveSignaling.js';
import JSZip from 'jszip';
import { createLiveCommunityRouter, isAuthorizedForRecordingAccess } from '../server/liveCommunity.js';
import { signLiveJoinToken } from '../server/liveJoinToken.js';
import { getAuthSigningSecret } from '../server/webauthn.js';
import {
  cleanupTempChunks,
  finalizeUploadedRecording,
  getFinalLocalPath,
  signRecordingStreamToken,
  verifyRecordingStreamToken,
  writeRecordingChunk,
} from '../server/liveRecordingStorage.js';
import {
  buildSafeCameraConstraints,
  classifyCameraError,
  detectScreenCaptureCapabilities,
} from '../src/services/audioDeviceManager.js';
import { extractInviteTokenFromLocation, isValidInviteToken } from '../src/services/roomInviteHelper.js';
import { tuneOpusSdp, type LivePeerInfo } from '../src/services/liveAudioClient.js';
import { sortSpeakersWithPriority } from '../src/components/community/AuditoriumStageRails.js';
import { assignAuditoriumSeats } from '../src/components/community/AuditoriumSeatingArena.js';
import { collectOrderedSlidePaths } from '../src/components/community/pptxParser.js';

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
  await test('SDP video track counter accurately enforces camera + screen track budgets', () => {
    const audioOnly = [
      'v=0',
      'm=audio 9 UDP/TLS/RTP/SAVPF 111',
      'a=sendrecv',
      'm=video 9 UDP/TLS/RTP/SAVPF 96',
      'a=recvonly',
    ].join('\r\n');
    assert.strictEqual(countSdpSendSections(audioOnly, 'video'), 0);

    const camOnly = [
      'v=0',
      'm=audio 9 UDP/TLS/RTP/SAVPF 111',
      'a=sendrecv',
      'm=video 9 UDP/TLS/RTP/SAVPF 96',
      'a=sendonly',
    ].join('\r\n');
    assert.strictEqual(countSdpSendSections(camOnly, 'video'), 1);

    const camAndScreen = [
      'v=0',
      'm=audio 9 UDP/TLS/RTP/SAVPF 111',
      'a=sendrecv',
      'm=video 9 UDP/TLS/RTP/SAVPF 96',
      'a=sendonly',
      'm=video 9 UDP/TLS/RTP/SAVPF 98',
      'a=sendrecv',
    ].join('\r\n');
    assert.strictEqual(countSdpSendSections(camAndScreen, 'video'), 2);
  });

  await test('Safe camera constraints & error classifier protect devices without altering audio', () => {
    const relaxed = buildSafeCameraConstraints({ relaxed: true, facingMode: 'user' });
    assert.deepStrictEqual(relaxed.facingMode, { ideal: 'user' });
    assert.deepStrictEqual(relaxed.width, { ideal: 640 });
    assert.deepStrictEqual(relaxed.frameRate, { ideal: 18, max: 24 });

    const hd = buildSafeCameraConstraints({ deviceId: 'cam-abc' });
    assert.deepStrictEqual(hd.deviceId, { exact: 'cam-abc' });

    const denied = classifyCameraError(Object.assign(new Error('Permission denied'), { name: 'NotAllowedError' }));
    assert.strictEqual(denied, 'permission');
    const inUse = classifyCameraError(Object.assign(new Error('Busy'), { name: 'NotReadableError' }));
    assert.strictEqual(inUse, 'in-use');

    // Node/non-browser environment must honestly report unsupported rather than faking support
    const caps = detectScreenCaptureCapabilities();
    assert.strictEqual(caps.supported, false);
  });

  await test('Audio Opus SDP tuning stays unchanged (regression protection §10)', () => {
    const rawSdp = [
      'v=0',
      'm=audio 9 UDP/TLS/RTP/SAVPF 111 0',
      'a=rtpmap:111 opus/48000/2',
      'a=fmtp:111 minptime=10;useinbandfec=1',
      '',
    ].join('\r\n');
    const tuned = tuneOpusSdp(rawSdp, { lowBandwidth: false, dtx: false });
    assert.ok(tuned.includes('maxaveragebitrate=64000'));
    assert.ok(tuned.includes('useinbandfec=1'));
  });

  await test('Invite link token helper enforces opaque token format and rejects open-redirect inputs', () => {
    const good = 'AbCdEfGh123456_xyz';
    assert.strictEqual(isValidInviteToken(good), true);
    assert.strictEqual(isValidInviteToken('short'), false);
    assert.strictEqual(isValidInviteToken('https://evil.example.com/steal'), false);
    assert.strictEqual(isValidInviteToken('../../etc/passwd'), false);

    assert.strictEqual(extractInviteTokenFromLocation({ pathname: `/join/${good}`, search: '' }), good);
    assert.strictEqual(extractInviteTokenFromLocation({ pathname: '/', search: `?invite=${good}` }), good);
    assert.strictEqual(
      extractInviteTokenFromLocation({ pathname: '/join/javascript:alert(1)', search: '?redirect=https://evil.com' }),
      null
    );
  });

  await test('Recording HMAC stream tokens verify authenticity and reject tampering', () => {
    const tok = signRecordingStreamToken({ recId: 'rec-12345', userId: 'user-abc', download: false }, 60_000);
    const okClaims = verifyRecordingStreamToken(tok);
    assert.ok(okClaims);
    assert.strictEqual(okClaims!.recId, 'rec-12345');
    assert.strictEqual(okClaims!.userId, 'user-abc');

    const tampered = tok.slice(0, -1) + (tok.endsWith('A') ? 'B' : 'A');
    assert.strictEqual(verifyRecordingStreamToken(tampered), null);
  });

  await test('Recording chunk storage rejects invalid/empty uploads and confines paths inside storage dir', async () => {
    const testRecId = `rec_test_${Date.now()}`;
    await assert.rejects(() => writeRecordingChunk('../escape', 0, Buffer.from([1, 2, 3])));
    const written = await writeRecordingChunk(testRecId, 0, Buffer.alloc(16, 0x42));
    assert.strictEqual(written.totalBytes, 16);

    const finalized = await finalizeUploadedRecording(testRecId, 'video/webm', 5);
    assert.strictEqual(finalized.ok, false);
    assert.ok(finalized.errorReason && finalized.errorReason.length > 0);

    await cleanupTempChunks(testRecId);
    const p = getFinalLocalPath(testRecId, 'webm');
    try {
      if (fs.existsSync(p)) fs.unlinkSync(p);
      if (fs.existsSync(path.dirname(p)) && fs.readdirSync(path.dirname(p)).length === 0) {
        // leave storage dir intact
      }
    } catch {
      // Ignore cleanup errors
    }
  });

  await test('Live WS multi-client signaling: camera state sync, lock enforcement, and recording hydration', async () => {
    const app = express();
    app.use(express.json());
    app.use(createLiveCommunityRouter());
    const server = http.createServer(app);
    attachLiveSignaling(server);

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    assert.ok(addr && typeof addr === 'object');

    const roomId = `room-exp-${Date.now()}`;
    const hostTok = signLiveJoinToken({ roomId, userId: 'host-1', role: 'host', isModerator: true });
    const spkTok = signLiveJoinToken({ roomId, userId: 'spk-1', role: 'speaker', isModerator: false });
    const lstTok = signLiveJoinToken({ roomId, userId: 'lst-1', role: 'listener', isModerator: false });

    const connectClient = (tok: string) =>
      new Promise<{ ws: WebSocket; joinedMsg: Record<string, unknown>; msgs: Array<Record<string, unknown>> }>(
        (resolve, reject) => {
          const ws = new WebSocket(`ws://127.0.0.1:${addr.port}/ws/live`);
          const msgs: Array<Record<string, unknown>> = [];
          let settled = false;
          const timer = setTimeout(() => {
            if (!settled) {
              settled = true;
              try {
                ws.terminate();
              } catch {
                // ignore
              }
              reject(new Error('WS join timed out'));
            }
          }, 5000);
          ws.on('message', (raw) => {
            const m = JSON.parse(String(raw)) as Record<string, unknown>;
            msgs.push(m);
            if (m.type === 'joined' && !settled) {
              settled = true;
              clearTimeout(timer);
              resolve({ ws, joinedMsg: m, msgs });
            }
          });
          ws.on('close', (code, reason) => {
            if (!settled) {
              settled = true;
              clearTimeout(timer);
              reject(new Error(`WS closed before join: ${code} ${String(reason)} (${JSON.stringify(msgs)})`));
            }
          });
          ws.on('error', (err) => {
            if (!settled) {
              settled = true;
              clearTimeout(timer);
              reject(err);
            }
          });
          ws.on('open', () => ws.send(JSON.stringify({ type: 'join', token: tok, name: 'Test User' })));
        }
      );

    const host = await connectClient(hostTok);
    const spk = await connectClient(spkTok);
    const lst = await connectClient(lstTok);

    try {
      assert.strictEqual((host.joinedMsg.you as { role?: string } | undefined)?.role, 'host');
      assert.strictEqual((spk.joinedMsg.you as { role?: string } | undefined)?.role, 'speaker');
      assert.strictEqual((lst.joinedMsg.you as { role?: string } | undefined)?.role, 'listener');

      // Listener camera attempt must NOT broadcast enabled camera
      lst.ws.send(JSON.stringify({ type: 'camera_state', enabled: true, facing: 'user' }));
      await new Promise((r) => setTimeout(r, 60));
      const badCamEvent = host.msgs.find((m) => m.type === 'camera_state' && m.userId === 'lst-1' && m.enabled === true);
      assert.strictEqual(badCamEvent, undefined);

      // Speaker enables camera -> Host receives real-time update
      spk.ws.send(JSON.stringify({ type: 'camera_state', enabled: true, facing: 'environment' }));
      await new Promise((r) => setTimeout(r, 80));
      const spkCamEvent = host.msgs.find((m) => m.type === 'camera_state' && m.userId === 'spk-1' && m.enabled === true);
      assert.ok(spkCamEvent, 'Host did not receive speaker camera_state');
      assert.strictEqual(spkCamEvent!.facing, 'environment');

      // Server-authoritative camera lock broadcast clears speaker active camera & notifies room
      syncRoomCameraLock(roomId, 'spk-1', true, 'Host');
      await new Promise((r) => setTimeout(r, 60));
      const lockEvt = spk.msgs.find(
        (m) => m.type === 'camera_lock_state' && m.targetId === 'spk-1' && m.locked === true
      );
      assert.ok(lockEvt, 'Speaker did not receive camera_lock_state');

      // Locked speaker attempting to enable camera via WS must be rejected
      spk.ws.send(JSON.stringify({ type: 'camera_state', enabled: true, facing: 'user' }));
      await new Promise((r) => setTimeout(r, 60));
      const errEvt = spk.msgs.find((m) => m.type === 'error' && String(m.message || '').includes('مقفلة'));
      assert.ok(errEvt, 'Locked speaker should receive lock rejection error');

      // Recording state broadcast reaches all participants
      setRoomRecordingState(roomId, {
        recordingId: 'rec-test-1',
        title: 'Test Session',
        hostUserId: 'host-1',
        hostName: 'Host',
        status: 'consent_pending',
        consentPolicy: 'exclude_declined',
        startedAt: Date.now(),
        pausedAt: null,
        accumulatedMs: 0,
        consents: { 'host-1': 'accepted', 'spk-1': 'pending', 'lst-1': 'pending' },
      });
      await new Promise((r) => setTimeout(r, 60));
      const recEvt = lst.msgs.find((m) => m.type === 'recording_state');
      assert.ok(recEvt, 'Participant did not receive recording_state broadcast');

      // Audience persona change via WS syncs in real time across participants without altering role
      lst.ws.send(JSON.stringify({ type: 'set_persona', personaId: 'aisha' }));
      await new Promise((r) => setTimeout(r, 60));
      const personaPresence = host.msgs.filter((m) => m.type === 'presence').pop() as
        | { participants?: Array<{ userId: string; role: string; personaId?: string }> }
        | undefined;
      const syncedLst = personaPresence?.participants?.find((p) => p.userId === 'lst-1');
      assert.strictEqual(syncedLst?.personaId, 'aisha');
      assert.strictEqual(syncedLst?.role, 'listener');

      // Rest invite & recording stream endpoints reject unauthenticated / tampered access
      const unauthInviteRes = await fetch(`http://127.0.0.1:${addr.port}/api/live/invite/AbCdEfGh123456`);
      assert.strictEqual(unauthInviteRes.status, 401);

      const badRecStreamRes = await fetch(
        `http://127.0.0.1:${addr.port}/api/live/recordings/rec-test-1/stream?sig=forged.bad.token`
      );
      assert.strictEqual(badRecStreamRes.status, 403);

      const unauthRecListRes = await fetch(`http://127.0.0.1:${addr.port}/api/live/recordings`);
      assert.strictEqual(unauthRecListRes.status, 401);

      const unauthRoomRecRes = await fetch(`http://127.0.0.1:${addr.port}/api/live/rooms/${roomId}/recordings`);
      assert.strictEqual(unauthRoomRecRes.status, 401);

      const userTok = makeSignedUserToken('user-999');
      const capabilitiesRes = await fetch(`http://127.0.0.1:${addr.port}/api/live/capabilities`, {
        headers: { Authorization: `Bearer ${userTok}` },
      });
      assert.strictEqual(capabilitiesRes.status, 200);
      const capsJson = (await capabilitiesRes.json()) as {
        audio?: string;
        video?: boolean;
        recordingStorage?: string;
        maxRecordingMb?: number;
        retentionDays?: number;
      };
      assert.strictEqual(capsJson.audio, 'webrtc-mesh');
      assert.strictEqual(capsJson.video, true);
      assert.ok(capsJson.recordingStorage === 's3' || capsJson.recordingStorage === 'local-ephemeral');
      assert.ok((capsJson.maxRecordingMb || 0) >= 16);
      assert.ok((capsJson.retentionDays || 0) >= 1);
    } finally {
      try {
        host.ws.terminate();
        spk.ws.terminate();
        lst.ws.terminate();
      } catch {
        // ignore
      }
      server.closeAllConnections?.();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  await test('Auditorium speaker priority enforces Host -> Moderator -> Active Speaker ordering', () => {
    const peers: LivePeerInfo[] = [
      { userId: 'spk-idle', name: 'Idle Speaker', role: 'speaker', live: true },
      { userId: 'spk-active', name: 'Active Speaker', role: 'speaker', live: true },
      { userId: 'mod-1', name: 'Moderator', role: 'speaker', isModerator: true, live: true },
      { userId: 'host-1', name: 'Host', role: 'host', isModerator: true, live: true },
    ];
    const ordered = sortSpeakersWithPriority(
      peers,
      'other-user',
      false,
      false,
      { 'spk-idle': true, 'spk-active': false, 'mod-1': true, 'host-1': true },
      {}
    );
    assert.deepStrictEqual(
      ordered.map((p) => p.userId),
      ['host-1', 'mod-1', 'spk-active', 'spk-idle']
    );
  });

  await test('Auditorium seating derives capacity and preserves seat across listener <-> speaker transitions', () => {
    const seatMap = new Map<string, number>();
    const l1: LivePeerInfo = { userId: 'l1', name: 'Ahmed', role: 'listener', personaId: 'ahmed', live: true };
    const l2: LivePeerInfo = { userId: 'l2', name: 'Aisha', role: 'listener', personaId: 'aisha', live: true };
    const l3: LivePeerInfo = { userId: 'l3', name: 'David', role: 'listener', personaId: 'david', live: true };

    const initialSlots = assignAuditoriumSeats([l1, l2, l3], 14, seatMap);
    assert.strictEqual(initialSlots.length, 14);
    const l2SeatInitial = initialSlots.findIndex((p) => p?.userId === 'l2');
    assert.ok(l2SeatInitial >= 0);

    // Promote l2 to speaker (removed from listeners list) and seat a new listener l4
    const l4: LivePeerInfo = { userId: 'l4', name: 'Sara', role: 'listener', personaId: 'sara', live: true };
    const whileSpeaking = assignAuditoriumSeats([l1, l3, l4], 14, seatMap);
    assert.strictEqual(whileSpeaking[l2SeatInitial], null, 'Promoted speaker seat stays reserved');

    // Demote l2 back to listener -> must return to exact original seat with persona preserved
    const afterDemote = assignAuditoriumSeats([l1, l3, l4, l2], 14, seatMap);
    assert.strictEqual(afterDemote[l2SeatInitial]?.userId, 'l2');
    assert.strictEqual(afterDemote[l2SeatInitial]?.personaId, 'aisha');
  });

  await test('Recording access RBAC permits only Host, Room Owner, or Moderator (§09)', () => {
    const base = { hostId: 'host-1', roomOwnerId: 'owner-1' };
    assert.strictEqual(isAuthorizedForRecordingAccess({ ...base, viewerUserId: 'host-1' }), true);
    assert.strictEqual(isAuthorizedForRecordingAccess({ ...base, viewerUserId: 'owner-1' }), true);
    assert.strictEqual(
      isAuthorizedForRecordingAccess({ ...base, viewerUserId: 'mod-1', participantRole: 'speaker', participantIsModerator: true }),
      true
    );
    assert.strictEqual(
      isAuthorizedForRecordingAccess({ ...base, viewerUserId: 'host-alt', participantRole: 'host' }),
      true
    );
    assert.strictEqual(
      isAuthorizedForRecordingAccess({ ...base, viewerUserId: 'spk-1', participantRole: 'speaker', participantIsModerator: false }),
      false
    );
    assert.strictEqual(
      isAuthorizedForRecordingAccess({ ...base, viewerUserId: 'lst-1', participantRole: 'listener', participantIsModerator: false }),
      false
    );
    assert.strictEqual(
      isAuthorizedForRecordingAccess({ ...base, viewerUserId: '', participantRole: 'host', participantIsModerator: true }),
      false
    );
    assert.strictEqual(
      isAuthorizedForRecordingAccess({ ...base, viewerUserId: 'outsider-1', participantRole: null, participantIsModerator: null }),
      false
    );
  });

  await test('PPTX slide archive resolver collects all 14+ slides in numeric order without truncation (§07)', async () => {
    const zip = new JSZip();
    for (let i = 1; i <= 14; i += 1) {
      const key = i === 14 ? 'PPT/Slides/Slide14.xml' : `ppt/slides/slide${i}.xml`;
      zip.file(key, `<p:sld><p:cSld><p:spTree/></p:cSld></p:sld>`);
    }
    const buf = await zip.generateAsync({ type: 'nodebuffer' });
    const loaded = await JSZip.loadAsync(buf);
    const entryKeys = Object.keys(loaded.files).filter((k) => !loaded.files[k]?.dir);
    // Simulate partial relTargets + mixed-case slide14 fallback so all 14 slides must resolve cleanly
    const relTargets = Array.from({ length: 12 }, (_, idx) => `/ppt/slides/slide${idx + 1}.xml`);
    const resolved = collectOrderedSlidePaths(entryKeys, relTargets);
    assert.strictEqual(resolved.length, 14);
    assert.strictEqual(resolved[0], 'ppt/slides/slide1.xml');
    assert.strictEqual(resolved[12], 'ppt/slides/slide13.xml');
    assert.strictEqual(resolved[13], 'PPT/Slides/Slide14.xml');
  });

  console.log(`\n=== LIVE EXPANSION VERIFICATION: ${passed}/${passed + failed} passed ===`);
  process.exit(failed > 0 ? 1 : 0);
}

void run();
