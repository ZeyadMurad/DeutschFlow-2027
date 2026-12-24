// DeutschFlow Live Community — HOISTED room-session provider (§5 persistent session).
//
// The audio engine + WebSocket + participants/chat/vocab state live HERE at
// app level so navigating elsewhere in DeutschFlow keeps the audio live and
// renders a floating mini-bar. Hidden <audio> elements play remote speaker audio.

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Loader2, Mic, MicOff, X } from 'lucide-react';
import {
  LiveAudioSession,
  type ActiveScreenShare,
  type CameraInviteInfo,
  type LiveAudioConnectionState,
  type LivePeerInfo,
  type RoomBoardMediaState,
  type RoomNewsState,
  type RoomRecordingState,
  type ScreenShareRequest,
  type SeatOccupantInfo,
  type SpeakingQueueItem,
} from './liveAudioClient';
import {
  detectScreenCaptureCapabilities,
  enumerateAudioDevices,
  enumerateVideoDevices,
  isOutputSelectionSupported,
  type AudioDevicesSnapshot,
  type ScreenCaptureCapabilities,
  type VideoDevicesSnapshot,
} from './audioDeviceManager';
import { LiveRecordingPipeline } from './liveRecordingPipeline';
import {
  budgetForTier,
  emptyNetworkStats,
  type AudioDiagnosticCategory,
  type AudioDiagnosticEventType,
  type AudioDiagnosticReport,
  type AudioDiagnosticSeverity,
  type AudioRouteKind,
  type NetworkStatsSnapshot,
  type PresentationBudget,
} from './audioDiagnostics';
import {
  addRoomVocab,
  beginRoomRecording,
  cancelSpeakingRequest,
  changeParticipantRole,
  decideSpeakingRequest,
  endLiveRoom,
  fetchLiveIceServers,
  fetchRoomVocab,
  inviteListenerToStage,
  inviteParticipantCamera,
  joinLiveRoom,
  leaveLiveRoom,
  mintNativeScreenTokenApi,
  pauseRoomRecording,
  respondCameraInvite,
  respondToStageInvite,
  resumeRoomRecording,
  setRoomCameraLock,
  startRoomRecording,
  stepDownFromStage,
  stopParticipantCamera,
  stopRoomRecording,
  stopRoomScreenShareApi,
  submitRecordingConsent,
  toggleModerator,
  updateLiveRoom,
  type LiveRoom,
  type SharedVocabItem,
  type StageInviteInfo,
} from './liveCommunityApi';
import {
  getNativeScreenShareCapabilities,
  startNativeBroadcast,
  stopNativeBroadcast,
  subscribeNativeBroadcastState,
  type NativeScreenShareCapabilities,
} from './nativeScreenShare';
import {
  buildDeviceCapabilitySnapshot,
  subscribeDeviceCapabilityChanges,
  type DeviceCapabilitySnapshot,
} from './deviceCapabilities';
import { useUserData } from '../context/UserDataContext';
import type { CEFRLevel, UILanguage } from '../types/media';

export type RoomRequestState = 'idle' | 'pending' | 'stage';
export type RoomClosedInfo = { reason: string } | null;

export interface RoomChatMsg {
  from: string;
  name: string;
  username?: string;
  text: string;
  at: string;
}

interface ActiveRoom {
  room: LiveRoom;
  joinedRole: 'host' | 'speaker' | 'listener';
}

export interface ScreenFrameState {
  from: string;
  seq: number;
  dataUrl: string;
  label?: string;
}

export type ScreenPermissionToast = {
  kind: 'approved' | 'declined' | 'locked' | 'revoked' | 'stopped' | 'busy';
  by?: string;
} | null;

interface LiveRoomContextValue {
  active: ActiveRoom | null;
  entering: boolean;
  connState: LiveAudioConnectionState;
  closed: RoomClosedInfo;
  myUserId: string;
  myRole: 'host' | 'speaker' | 'listener';
  myIsModerator: boolean;
  canModerate: boolean;
  participants: LivePeerInfo[];
  queue: SpeakingQueueItem[];
  chat: RoomChatMsg[];
  unreadChatCount: number;
  clearUnreadChat: () => void;
  micState: 'off' | 'on' | 'requesting' | 'error';
  micError: string;
  micMutedPeers: Record<string, boolean>;
  requestState: RoomRequestState;
  stageWelcome: boolean;
  declineToast: boolean;
  peerFailToast: boolean;
  muteReqToast: string;
  audioBlocked: boolean;
  enableAudioPlayback: () => Promise<void>;
  resyncAudio: () => Promise<void>;
  activeScreenShare: ActiveScreenShare | null;
  localScreenStream: MediaStream | null;
  remoteScreenStream: MediaStream | null;
  screenFrame: ScreenFrameState | null;
  screenShareApproved: boolean;
  screenRequestState: 'idle' | 'pending';
  screenShareLocked: boolean;
  screenRequests: ScreenShareRequest[];
  screenPermissionToast: ScreenPermissionToast;
  clearScreenPermissionToast: () => void;
  requestScreenShare: () => void;
  cancelScreenShareRequest: () => void;
  decideScreenShare: (targetUserId: string, decision: 'approved' | 'declined') => void;
  startNativeScreenShare: (
    title?: string,
    opts?: { withAudio?: boolean }
  ) => Promise<{
    ok: boolean;
    reason?:
      | 'unsupported'
      | 'insecure'
      | 'iframe-blocked'
      | 'policy-blocked'
      | 'denied'
      | 'cancelled'
      | 'capture-failed'
      | 'publish-failed'
      | 'unauthorized'
      | 'busy';
  }>;
  screenCaptureCaps: ScreenCaptureCapabilities;
  nativeScreenCaps: NativeScreenShareCapabilities;
  deviceCapabilitySnapshot: DeviceCapabilitySnapshot;
  hasPresentationAudio: boolean;
  startCustomScreenStream: (
    stream: MediaStream,
    opts: { mode: 'screen' | 'file'; title: string; sendSnapshots?: boolean }
  ) => Promise<boolean>;
  setMediaAudioTrack: (track: MediaStreamTrack | null) => Promise<void>;
  pushMediaAudioFrame: (ch0: Float32Array, ch1: Float32Array | null, sampleRate: number) => void;
  pushScreenFrame: (dataUrl: string, label?: string, force?: boolean) => void;
  newsState: RoomNewsState | null;
  sendNewsState: (
    state:
      | null
      | ({ full: true } & Omit<RoomNewsState, 'updatedAt'>)
      | { full?: false; playing: boolean; timeSec: number }
  ) => void;
  mediaState: RoomBoardMediaState | null;
  sendMediaState: (state: null | Omit<RoomBoardMediaState, 'updatedAt'>) => void;
  stageResyncSignal: number;
  nudgeStage: () => void;
  getScreenFrameAgeMs: () => number;
  stopScreenShare: () => void;
  hostForceStopScreenShare: (targetUserId?: string, lockRoom?: boolean) => void;
  // Camera video publishing & moderation (§3 & §4)
  cameraState: 'off' | 'on' | 'requesting' | 'locked' | 'error';
  cameraError: string;
  localCameraStream: MediaStream | null;
  remoteCameraStreams: Record<string, MediaStream>;
  cameraEnabledPeers: Record<string, boolean>;
  cameraFacing: 'user' | 'environment' | 'unknown';
  videoDevices: VideoDevicesSnapshot;
  selectedCameraId: string;
  cameraLocked: boolean;
  cameraAllLocked: boolean;
  lockedCameraUserIds: string[];
  incomingCameraInvite: CameraInviteInfo | null;
  cameraInviteSentToast: string;
  cameraInviteResultToast: { name: string; decision: 'accepted' | 'declined' } | null;
  cameraModerationToast: string;
  toggleCamera: () => Promise<void>;
  switchCameraFacing: () => Promise<void>;
  selectCameraDevice: (deviceId: string) => Promise<void>;
  refreshVideoDevices: () => Promise<VideoDevicesSnapshot>;
  inviteCamera: (userId: string) => Promise<void>;
  respondCameraInviteAction: (decision: 'accepted' | 'declined') => Promise<void>;
  hostStopCamera: (userId: string) => Promise<void>;
  hostToggleCameraLock: (targetUserId: string | undefined, locked: boolean) => Promise<void>;
  // Meeting recording & consent (§6)
  recordingState: RoomRecordingState | null;
  recordingDurationSec: number;
  recordingUploadBytes: number;
  recordingConsentNeeded: boolean;
  recordingError: string;
  startRecording: (policy?: 'all_consent' | 'continue_consented_only', title?: string) => Promise<boolean>;
  beginRecordingNow: () => Promise<boolean>;
  respondRecordingConsent: (decision: 'accepted' | 'declined') => Promise<void>;
  pauseRecording: () => Promise<void>;
  resumeRecording: () => Promise<void>;
  stopRecording: () => Promise<void>;
  vocab: SharedVocabItem[];
  dictSaved: Record<number, string>;
  lastInvitation: { invitationId: string; from: string; senderId: string } | null;
  incomingStageInvite: StageInviteInfo | null;
  stageInviteSentToast: string;
  stageInviteResultToast: { name: string; decision: 'accepted' | 'declined' } | null;
  roomViewOpen: boolean;
  joinRoom: (roomId: string) => Promise<boolean>;
  setRoomViewOpen: (open: boolean) => void;
  leaveRoom: (opts?: { endRoom?: boolean }) => Promise<void>;
  dismissClosed: () => void;
  clearLastInvitation: () => void;
  toggleMic: () => Promise<void>;
  requestToSpeak: (note?: string) => void;
  cancelRequest: () => Promise<void>;
  respondStageInvite: (decision: 'accepted' | 'declined') => Promise<void>;
  stepDownToListener: () => Promise<void>;
  sendChat: (text: string) => void;
  hostPromote: (userId: string) => Promise<void>;
  hostDemote: (userId: string) => Promise<void>;
  hostToggleModerator: (userId: string, isModerator: boolean) => Promise<void>;
  hostRemove: (userId: string) => void;
  hostMute: (userId: string) => void;
  hostEnd: () => Promise<void>;
  updateRoomSettings: (patch: {
    title?: string;
    topic?: string;
    description?: string;
    cefr?: string;
    capacity?: number;
    durationMinutes?: number;
    allowRequests?: boolean;
  }) => Promise<boolean>;
  decideRequest: (requestId: number, decision: 'approved' | 'declined') => Promise<void>;
  addVocab: (item: { phrase: string; meaning?: string; article?: string; plural?: string; example?: string; note?: string }) => Promise<boolean>;
  saveVocabToDictionary: (item: SharedVocabItem) => Promise<'added' | 'merged' | 'error'>;
  saveAllVocabToDictionary: () => Promise<{ added: number; merged: number }>;
  localLevel: () => number;
  // Audio routing, Bluetooth/headphone, adaptive budget & diagnostics
  audioDevices: AudioDevicesSnapshot;
  selectedInputId: string;
  selectedOutputId: string;
  audioRouteKind: AudioRouteKind;
  networkStats: NetworkStatsSnapshot;
  presentationBudget: PresentationBudget;
  refreshAudioDevices: () => Promise<AudioDevicesSnapshot>;
  setInputDevice: (deviceId: string) => Promise<{ ok: boolean; reason?: string }>;
  setOutputDevice: (deviceId: string) => Promise<void>;
  getDiagnosticReport: () => AudioDiagnosticReport | null;
  recordDiagnostic: (
    type: AudioDiagnosticEventType,
    category: AudioDiagnosticCategory,
    severity: AudioDiagnosticSeverity,
    detail: string
  ) => void;
  setAudiencePersona: (personaId: string) => void;
  /** Authoritative hall-seat occupancy (§5 canonical 58-seat registry). */
  seatOccupancy: SeatOccupantInfo[];
  /** The seat currently held by me ("" when none). */
  mySeatId: string;
  /** Atomically claim a seat; resolves the server's conflict/error verdict. */
  claimSeat: (seatId: string, personaId?: string) => Promise<{ ok: boolean; code?: string; message?: string }>;
  /** Release my seat (picker cancel / explicit unseat). */
  releaseSeat: () => void;
}

const Ctx = createContext<LiveRoomContextValue | null>(null);

export function useLiveRoom(): LiveRoomContextValue {
  const v = useContext(Ctx);
  if (!v) throw new Error('useLiveRoom must be used inside LiveRoomProvider');
  return v;
}

const M = {
  ar: {
    inRoom: 'أنت الآن في غرفة',
    back: 'عودة للغرفة',
    leaveBar: 'مغادرة',
    reconnect: 'اتصال الغرفة ضعيف — إعادة الاتصال…',
    noMicPerm: 'رُفض إذن الميكروفون — فعّله من إعدادات المتصفح.',
    noMicDev: 'لا يوجد ميكروفون على هذا الجهاز.',
    noMicAuth: 'الميكروفون متاح فقط بعد موافقة المضيف.',
    noMicUnavail: 'الميكروفون غير متاح الآن.',
    noCamPerm: 'رُفض إذن الكاميرا — فعّله من إعدادات المتصفح.',
    noCamDev: 'لا توجد كاميرا متصلة على هذا الجهاز.',
    noCamInUse: 'الكاميرا مستخدمة حالياً من تطبيق آخر.',
    noCamLocked: 'الكاميرا مقفلة من المضيف حالياً.',
    noCamUnsup: 'المتصفح لا يدعم تشغيل الكاميرا هنا (يتطلب HTTPS).',
    noCamUnavail: 'تعذر تشغيل الكاميرا الآن.',
    camForceStopped: 'أوقف المضيف بث الكاميرا لديك.',
    camLockedToast: 'قام المضيف بقفل الكاميرا.',
    camUnlockedToast: 'سمح المضيف بفتح الكاميرا.',
    camCooldown: 'تم إرسال دعوة كاميرا مؤخراً — يرجى الانتظار قليلاً.',
  },
  en: {
    inRoom: 'You are in',
    back: 'Return to room',
    leaveBar: 'Leave',
    reconnect: 'Room connection unstable — reconnecting…',
    noMicPerm: 'Microphone permission was denied — allow it in browser settings.',
    noMicDev: 'No microphone was found on this device.',
    noMicAuth: 'Microphone is available only after host approval.',
    noMicUnavail: 'Microphone is currently unavailable.',
    noCamPerm: 'Camera permission was denied — allow it in browser settings.',
    noCamDev: 'No camera was found on this device.',
    noCamInUse: 'Camera is already in use by another application.',
    noCamLocked: 'Your camera is currently locked by the host.',
    noCamUnsup: 'Camera is unsupported here (HTTPS required).',
    noCamUnavail: 'Camera is currently unavailable.',
    camForceStopped: 'The host stopped your active camera video.',
    camLockedToast: 'The host locked camera publishing.',
    camUnlockedToast: 'The host unlocked camera publishing.',
    camCooldown: 'A camera invitation was sent recently — please wait a few seconds.',
  },
  de: {
    inRoom: 'Du bist im Raum',
    back: 'Zurück zum Raum',
    leaveBar: 'Verlassen',
    reconnect: 'Raumverbindung instabil — Neuverbindung…',
    noMicPerm: 'Mikrofonberechtigung verweigert — bitte im Browser erlauben.',
    noMicDev: 'Kein Mikrofon auf diesem Gerät gefunden.',
    noMicAuth: 'Mikrofon erst nach Freigabe durch den Gastgeber verfügbar.',
    noMicUnavail: 'Mikrofon ist derzeit nicht verfügbar.',
    noCamPerm: 'Kameraberechtigung verweigert — bitte im Browser erlauben.',
    noCamDev: 'Keine Kamera auf diesem Gerät gefunden.',
    noCamInUse: 'Die Kamera wird bereits von einer anderen App verwendet.',
    noCamLocked: 'Deine Kamera wurde vom Gastgeber gesperrt.',
    noCamUnsup: 'Kamera wird hier nicht unterstützt (HTTPS erforderlich).',
    noCamUnavail: 'Kamera ist derzeit nicht verfügbar.',
    camForceStopped: 'Der Gastgeber hat dein Kameravideo gestoppt.',
    camLockedToast: 'Der Gastgeber hat Kameras gesperrt.',
    camUnlockedToast: 'Der Gastgeber hat Kameras freigegeben.',
    camCooldown: 'Kamera-Einladung wurde kürzlich gesendet — bitte kurz warten.',
  },
} as const;

function normalizePhrase(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/^(der|die|das)\s+/i, '')
    .trim();
}

const RemoteVoiceAudioEl: React.FC<{
  peerId: string;
  stream: MediaStream;
  outputDeviceId: string;
  registerEl: (peerId: string, el: HTMLAudioElement | null) => void;
  onBlocked: (blocked: boolean) => void;
  onPlaybackStart: (peerId: string) => void;
}> = React.memo(({ peerId, stream, outputDeviceId, registerEl, onBlocked, onPlaybackStart }) => {
  const elRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    const el = elRef.current;
    if (!el) return;
    registerEl(peerId, el);
    el.muted = false;
    el.volume = 1;
    if (el.srcObject !== stream) {
      el.srcObject = stream;
    }
    if (el.paused) {
      el.play()
        .then(() => {
          onBlocked(false);
          onPlaybackStart(peerId);
        })
        .catch(() => onBlocked(true));
    }
    return () => {
      registerEl(peerId, null);
    };
  }, [peerId, stream, registerEl, onBlocked, onPlaybackStart]);

  useEffect(() => {
    const el = elRef.current as (HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> }) | null;
    if (!el || !isOutputSelectionSupported() || typeof el.setSinkId !== 'function') return;
    el.setSinkId(outputDeviceId || '').catch(() => undefined);
  }, [outputDeviceId]);

  return (
    <audio
      ref={elRef}
      autoPlay
      playsInline
      onPlaying={() => {
        onBlocked(false);
        onPlaybackStart(peerId);
      }}
      aria-hidden="true"
      style={{ position: 'fixed', width: 1, height: 1, opacity: 0, pointerEvents: 'none' }}
    />
  );
});

const RemoteMediaAudioEl: React.FC<{
  peerId: string;
  stream: MediaStream;
  outputDeviceId: string;
  registerEl: (peerId: string, el: HTMLAudioElement | null) => void;
  onBlocked: (blocked: boolean) => void;
  onPlayingState: (peerId: string, stream: MediaStream, playing: boolean) => void;
}> = React.memo(({ peerId, stream, outputDeviceId, registerEl, onBlocked, onPlayingState }) => {
  const elRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    const el = elRef.current;
    if (!el) return;
    registerEl(peerId, el);
    el.muted = false;
    el.volume = 1;
    if (el.srcObject !== stream) {
      el.srcObject = stream;
    }
    if (el.paused) {
      el.play()
        .then(() => {
          onBlocked(false);
          onPlayingState(peerId, stream, true);
        })
        .catch(() => {
          onBlocked(true);
          onPlayingState(peerId, stream, false);
        });
    } else if (!el.muted) {
      onPlayingState(peerId, stream, true);
    }
    return () => {
      registerEl(peerId, null);
      onPlayingState(peerId, stream, false);
    };
  }, [peerId, stream, registerEl, onBlocked, onPlayingState]);

  useEffect(() => {
    const el = elRef.current as (HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> }) | null;
    if (!el || !isOutputSelectionSupported() || typeof el.setSinkId !== 'function') return;
    el.setSinkId(outputDeviceId || '').catch(() => undefined);
  }, [outputDeviceId]);

  return (
    <audio
      ref={elRef}
      autoPlay
      playsInline
      onPlaying={() => {
        onBlocked(false);
        onPlayingState(peerId, stream, true);
      }}
      onPause={() => onPlayingState(peerId, stream, false)}
      aria-hidden="true"
      style={{ position: 'fixed', width: 1, height: 1, opacity: 0, pointerEvents: 'none' }}
    />
  );
});

export const LiveRoomProvider: React.FC<{
  lang: UILanguage;
  children: React.ReactNode;
  onReturnToRoom?: () => void;
}> = ({ lang, children, onReturnToRoom }) => {
  const t = M[lang];
  const { data: userData, addRichVocabItems } = useUserData();
  const [active, setActive] = useState<ActiveRoom | null>(null);
  const [entering, setEntering] = useState(false);
  const [connState, setConnState] = useState<LiveAudioConnectionState>('idle');
  const [closed, setClosed] = useState<RoomClosedInfo>(null);
  const [myUserId, setMyUserId] = useState('');
  const [myRole, setMyRole] = useState<'host' | 'speaker' | 'listener'>('listener');
  const [myIsModerator, setMyIsModerator] = useState(false);
  const [participants, setParticipants] = useState<LivePeerInfo[]>([]);
  const [queue, setQueue] = useState<SpeakingQueueItem[]>([]);
  // Canonical hall-seat registry mirror (§5): occupancy snapshot + my seat.
  const [seatOccupancy, setSeatOccupancy] = useState<SeatOccupantInfo[]>([]);
  const [mySeatId, setMySeatId] = useState('');
  const seatClaimResolverRef = useRef<((r: { ok: boolean; code?: string; message?: string }) => void) | null>(null);
  const [chat, setChat] = useState<RoomChatMsg[]>([]);
  const [unreadChatCount, setUnreadChatCount] = useState(0);
  const [micState, setMicState] = useState<'off' | 'on' | 'requesting' | 'error'>('off');
  const [micError, setMicError] = useState('');
  const [micMutedPeers, setMicMutedPeers] = useState<Record<string, boolean>>({});
  const [stageWelcome, setStageWelcome] = useState(false);
  const [declineToast, setDeclineToast] = useState(false);
  const [peerFailToast, setPeerFailToast] = useState(false);
  const [muteReqToast, setMuteReqToast] = useState('');
  const [audioBlocked, setAudioBlocked] = useState(false);
  const [vocab, setVocab] = useState<SharedVocabItem[]>([]);
  const [manualDictSaved, setManualDictSaved] = useState<Record<number, string>>({});
  const [lastInvitation, setLastInvitation] = useState<{ invitationId: string; from: string; senderId: string } | null>(null);
  const [incomingStageInvite, setIncomingStageInvite] = useState<StageInviteInfo | null>(null);
  const [stageInviteSentToast, setStageInviteSentToast] = useState('');
  const [stageInviteResultToast, setStageInviteResultToast] = useState<{ name: string; decision: 'accepted' | 'declined' } | null>(null);
  const [roomViewOpen, setRoomViewOpen] = useState(false);

  // Audio device routing, adaptive network QoS & stable per-peer audio streams
  const [audioDevices, setAudioDevices] = useState<AudioDevicesSnapshot>(() => ({
    inputs: [],
    outputs: [],
    outputSelectionSupported: isOutputSelectionSupported(),
    detectedRoute: 'speaker',
  }));
  const [selectedInputId, setSelectedInputId] = useState('');
  const [selectedOutputId, setSelectedOutputId] = useState('');
  const [audioRouteKind, setAudioRouteKind] = useState<AudioRouteKind>('speaker');
  const [networkStats, setNetworkStats] = useState<NetworkStatsSnapshot>(emptyNetworkStats);
  const [presentationBudget, setPresentationBudget] = useState<PresentationBudget>(() =>
    budgetForTier('good', false)
  );
  const [remoteVoiceStreams, setRemoteVoiceStreams] = useState<Record<string, MediaStream>>({});

  // Screen share state (Zoom-style presentation + host controls)
  const [activeScreenShare, setActiveScreenShare] = useState<ActiveScreenShare | null>(null);
  const [localScreenStream, setLocalScreenStream] = useState<MediaStream | null>(null);
  const [remoteScreenStreams, setRemoteScreenStreams] = useState<Record<string, MediaStream>>({});
  const [remoteMediaAudioStreams, setRemoteMediaAudioStreams] = useState<Record<string, MediaStream>>({});
  const [screenFrame, setScreenFrame] = useState<ScreenFrameState | null>(null);
  const [screenShareApproved, setScreenShareApproved] = useState(false);
  const [screenRequestState, setScreenRequestState] = useState<'idle' | 'pending'>('idle');
  const [screenShareLocked, setScreenShareLocked] = useState(false);
  const [screenRequests, setScreenRequests] = useState<ScreenShareRequest[]>([]);
  const [screenPermissionToast, setScreenPermissionToast] = useState<ScreenPermissionToast>(null);
  const [newsState, setNewsState] = useState<RoomNewsState | null>(null);
  const [mediaState, setMediaState] = useState<RoomBoardMediaState | null>(null);
  const localScreenStartAtRef = useRef(0);

  // Camera state (§3 & §4)
  const [cameraState, setCameraState] = useState<'off' | 'on' | 'requesting' | 'locked' | 'error'>('off');
  const [cameraError, setCameraError] = useState('');
  const [localCameraStream, setLocalCameraStream] = useState<MediaStream | null>(null);
  const [remoteCameraStreams, setRemoteCameraStreams] = useState<Record<string, MediaStream>>({});
  const [cameraEnabledPeers, setCameraEnabledPeers] = useState<Record<string, boolean>>({});
  const [cameraFacing, setCameraFacing] = useState<'user' | 'environment' | 'unknown'>('user');
  const [videoDevices, setVideoDevices] = useState<VideoDevicesSnapshot>({ cameras: [], hasFrontAndRear: false });
  const [selectedCameraId, setSelectedCameraId] = useState('');
  const [cameraLocked, setCameraLocked] = useState(false);
  const [cameraAllLocked, setCameraAllLocked] = useState(false);
  const [lockedCameraUserIds, setLockedCameraUserIds] = useState<string[]>([]);
  const [incomingCameraInvite, setIncomingCameraInvite] = useState<CameraInviteInfo | null>(null);
  const [cameraInviteSentToast, setCameraInviteSentToast] = useState('');
  const [cameraInviteResultToast, setCameraInviteResultToast] = useState<{
    name: string;
    decision: 'accepted' | 'declined';
  } | null>(null);
  const [cameraModerationToast, setCameraModerationToast] = useState('');

  // Recording state (§6)
  const [recordingState, setRecordingState] = useState<RoomRecordingState | null>(null);
  const [recordingDurationSec, setRecordingDurationSec] = useState(0);
  const [recordingUploadBytes, setRecordingUploadBytes] = useState(0);
  const [recordingError, setRecordingError] = useState('');
  const [screenCaptureCaps, setScreenCaptureCaps] = useState<ScreenCaptureCapabilities>(() => detectScreenCaptureCapabilities());
  const [nativeScreenCaps, setNativeScreenCaps] = useState<NativeScreenShareCapabilities>({
    available: false,
    platform: 'web',
    supportsBackgroundApps: false,
    supportsSystemAudio: false,
  });
  const nativeScreenActiveRef = useRef(false);
  const [hasPresentationAudio, setHasPresentationAudio] = useState(false);

  const deviceCapabilitySnapshot = useMemo(
    () => buildDeviceCapabilitySnapshot(nativeScreenCaps, screenCaptureCaps),
    [nativeScreenCaps, screenCaptureCaps]
  );

  useEffect(() => {
    let alive = true;
    const refreshCaps = () => {
      if (!alive) return;
      setScreenCaptureCaps(detectScreenCaptureCapabilities());
      void getNativeScreenShareCapabilities().then((caps) => {
        if (alive) setNativeScreenCaps(caps);
      });
    };
    refreshCaps();
    const unsubResume = subscribeDeviceCapabilityChanges(refreshCaps);
    const unsub = subscribeNativeBroadcastState((event) => {
      if (!alive) return;
      if (event.state === 'live') {
        nativeScreenActiveRef.current = true;
      } else if (
        event.state === 'stopped' ||
        event.state === 'cancelled' ||
        event.state === 'denied' ||
        event.state === 'error'
      ) {
        nativeScreenActiveRef.current = false;
      }
    });
    return () => {
      alive = false;
      unsubResume();
      unsub();
    };
  }, []);

  const sessionRef = useRef<LiveAudioSession | null>(null);
  const activeRef = useRef<ActiveRoom | null>(null);
  const activeScreenShareRef = useRef<ActiveScreenShare | null>(null);
  const participantsRef = useRef<LivePeerInfo[]>([]);
  const rejoinTimerRef = useRef<number | null>(null);
  const screenToastTimerRef = useRef<number | null>(null);
  const rejoinAttemptsRef = useRef(0);
  const autoMicDoneRef = useRef(false);
  const myRoleRef = useRef<'host' | 'speaker' | 'listener'>('listener');
  const audioElsMapRef = useRef<Map<string, HTMLAudioElement>>(new Map());
  const mediaAudioElsMapRef = useRef<Map<string, HTMLAudioElement>>(new Map());
  const recorderRef = useRef<LiveRecordingPipeline | null>(null);
  const recordingStateRef = useRef<RoomRecordingState | null>(null);
  const micMutedPeersRef = useRef<Record<string, boolean>>({});
  const micStateRef = useRef<'off' | 'on' | 'requesting' | 'error'>('off');
  const localCameraStreamRef = useRef<MediaStream | null>(null);
  const remoteCameraStreamsRef = useRef<Record<string, MediaStream>>({});
  const remoteVoiceStreamsRef = useRef<Record<string, MediaStream>>({});
  const remoteMediaAudioStreamsRef = useRef<Record<string, MediaStream>>({});
  const localScreenStreamRef = useRef<MediaStream | null>(null);
  const remoteScreenStreamsRef = useRef<Record<string, MediaStream>>({});
  const screenFrameRef = useRef<ScreenFrameState | null>(null);
  const screenFrameAtRef = useRef(0);
  const [stageResyncSignal, setStageResyncSignal] = useState(0);

  recordingStateRef.current = recordingState;
  micMutedPeersRef.current = micMutedPeers;
  micStateRef.current = micState;
  localCameraStreamRef.current = localCameraStream;
  remoteCameraStreamsRef.current = remoteCameraStreams;
  remoteVoiceStreamsRef.current = remoteVoiceStreams;
  remoteMediaAudioStreamsRef.current = remoteMediaAudioStreams;
  localScreenStreamRef.current = localScreenStream;
  remoteScreenStreamsRef.current = remoteScreenStreams;
  screenFrameRef.current = screenFrame;

  const updateActiveScreenShare = useCallback((next: ActiveScreenShare | null) => {
    activeScreenShareRef.current = next;
    setActiveScreenShare(next);
  }, []);

  const showScreenToast = useCallback((toast: ScreenPermissionToast) => {
    if (screenToastTimerRef.current !== null) {
      window.clearTimeout(screenToastTimerRef.current);
      screenToastTimerRef.current = null;
    }
    setScreenPermissionToast(toast);
    if (toast) {
      screenToastTimerRef.current = window.setTimeout(() => {
        screenToastTimerRef.current = null;
        setScreenPermissionToast(null);
      }, 5500);
    }
  }, []);

  const clearScreenPermissionToast = useCallback(() => {
    showScreenToast(null);
  }, [showScreenToast]);

  const stopRecorderCleanup = useCallback(async (aborted = false) => {
    const rec = recorderRef.current;
    recorderRef.current = null;
    if (rec) {
      await rec.stopAndFinalize(aborted).catch(() => undefined);
    }
  }, []);

  const resetScreenState = useCallback(() => {
    updateActiveScreenShare(null);
    setLocalScreenStream(null);
    setRemoteVoiceStreams({});
    setRemoteScreenStreams({});
    setRemoteMediaAudioStreams({});
    setHasPresentationAudio(false);
    setScreenFrame(null);
    setScreenShareApproved(false);
    setScreenRequestState('idle');
    setScreenShareLocked(false);
    setScreenRequests([]);
    setNewsState(null);
    setMediaState(null);
    localScreenStartAtRef.current = 0;
    showScreenToast(null);
    setLocalCameraStream(null);
    setRemoteCameraStreams({});
    setCameraEnabledPeers({});
    setCameraState('off');
    setCameraError('');
    setCameraLocked(false);
    setCameraAllLocked(false);
    setLockedCameraUserIds([]);
    setIncomingCameraInvite(null);
    setCameraInviteSentToast('');
    setCameraInviteResultToast(null);
    setCameraModerationToast('');
    setRecordingState(null);
    setRecordingDurationSec(0);
    setRecordingUploadBytes(0);
    setRecordingError('');
    void stopRecorderCleanup(true);
  }, [showScreenToast, stopRecorderCleanup, updateActiveScreenShare]);

  // Pre-mark any room vocabulary words already inside the user's Smart Dictionary
  const dictSaved = useMemo(() => {
    const existingSet = new Set(
      (userData?.vocabulary || []).map((v) => normalizePhrase(v.word))
    );
    const out: Record<number, string> = { ...manualDictSaved };
    for (const item of vocab) {
      if (!out[item.id] && existingSet.has(normalizePhrase(item.phrase))) {
        out[item.id] = 'existing';
      }
    }
    return out;
  }, [userData?.vocabulary, vocab, manualDictSaved]);

  const clearUnreadChat = useCallback(() => setUnreadChatCount(0), []);

  /** Stop the engine WITHOUT the goodbye (used after removed/room-ended). */
  const finishSession = useCallback((sendLeave: boolean) => {
    if (rejoinTimerRef.current) {
      window.clearTimeout(rejoinTimerRef.current);
      rejoinTimerRef.current = null;
    }
    if (nativeScreenActiveRef.current) {
      nativeScreenActiveRef.current = false;
      void stopNativeBroadcast();
    }
    const s = sessionRef.current;
    if (s) {
      if (sendLeave) s.leave();
      else s.destroy();
    }
    sessionRef.current = null;
  }, []);

  /** Fresh REST join token + reconnect if socket fails to self-heal. */
  const scheduleRejoin = useCallback(() => {
    if (rejoinTimerRef.current) return;
    const attempt = rejoinAttemptsRef.current + 1;
    if (attempt > 24) return;
    const delay = Math.min(12000, 2000 * Math.min(attempt, 6));
    rejoinTimerRef.current = window.setTimeout(async () => {
      rejoinTimerRef.current = null;
      const act = activeRef.current;
      const s = sessionRef.current;
      if (!act || !s || rejoinAttemptsRef.current >= 24) return;
      if (s.connectionState === 'connected') return;
      rejoinAttemptsRef.current += 1;
      try {
        const res = await joinLiveRoom(act.room.id);
        s.connect({ joinToken: res.joinToken, wsPath: res.wsPath, roomId: act.room.id });
      } catch (err) {
        const code = (err as { code?: string })?.code;
        // Stop retrying if room actually ended or user is no longer authorized
        if (code === 'ROOM_ENDED' || code === 'FORBIDDEN' || code === 'NOT_FOUND') {
          return;
        }
        // Network still offline or server restarting — schedule next check automatically
        scheduleRejoin();
      }
    }, delay);
  }, []);

  useEffect(() => {
    const onOnline = () => {
      if (!activeRef.current || !sessionRef.current) return;
      void sessionRef.current.handleNetworkRecovery();
      if (sessionRef.current.connectionState !== 'connected') {
        rejoinAttemptsRef.current = 0;
        if (rejoinTimerRef.current) {
          window.clearTimeout(rejoinTimerRef.current);
          rejoinTimerRef.current = null;
        }
        scheduleRejoin();
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible' && activeRef.current && sessionRef.current) {
        void sessionRef.current.handleNetworkRecovery();
      }
    };
    window.addEventListener('online', onOnline);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('online', onOnline);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [scheduleRejoin]);

  const buildSession = useCallback((): LiveAudioSession => {
    return new LiveAudioSession({
      onJoined: ({
        you,
        participants: ps,
        queue: q,
        recentChat,
        screenShare,
        screenShareLocked: locked,
        screenRequests: reqs,
        cameraAllLocked: camAllLocked,
        lockedCameraUserIds: camLockedIds,
        recording,
        seats: seatSnapshot,
        yourSeatId,
      }) => {
        setMyUserId(you.userId);
        setMyRole(you.role);
        myRoleRef.current = you.role;
        setMyIsModerator(you.role === 'host' || Boolean(you.isModerator));
        setScreenShareApproved(you.role === 'host' || Boolean(you.screenShareApproved));
        updateActiveScreenShare(screenShare || null);
        setNewsState(screenShare?.newsState || null);
        setMediaState(screenShare?.mediaState || null);
        setScreenShareLocked(Boolean(locked));
        setScreenRequests(Array.isArray(reqs) ? reqs : []);
        setScreenRequestState('idle');
        setLocalScreenStream(null);
        setCameraAllLocked(Boolean(camAllLocked));
        const lockedIdsList = Array.isArray(camLockedIds) ? camLockedIds : [];
        setLockedCameraUserIds(lockedIdsList);
        const amLocked = you.role !== 'host' && (Boolean(camAllLocked) || lockedIdsList.includes(you.userId));
        setCameraLocked(amLocked);
        if (amLocked) setCameraState('locked');
        if (recording !== undefined) setRecordingState(recording || null);
        setScreenFrame(
          screenShare?.lastFrame
            ? {
                from: screenShare.sharerUserId,
                seq: screenShare.lastSeq || 0,
                dataUrl: screenShare.lastFrame,
                label: screenShare.lastLabel || screenShare.title,
              }
            : null
        );
        participantsRef.current = ps;
        setParticipants(ps);
        setSeatOccupancy(Array.isArray(seatSnapshot) ? seatSnapshot : []);
        setMySeatId(yourSeatId || '');
        setMicMutedPeers((prev) => {
          const next = { ...prev };
          for (const p of ps) {
            if (typeof p.micMuted === 'boolean') next[p.userId] = p.micMuted;
          }
          return next;
        });
        setCameraEnabledPeers(() => {
          const next: Record<string, boolean> = {};
          for (const p of ps) {
            if (typeof p.cameraEnabled === 'boolean') next[p.userId] = p.cameraEnabled;
          }
          return next;
        });
        setQueue(q);
        if (Array.isArray(recentChat) && recentChat.length > 0) {
          setChat(recentChat);
        }
        rejoinAttemptsRef.current = 0;
        // Host / pre-authorized speaker can open mic cleanly after join; listeners stay receive-only.
        if (!autoMicDoneRef.current && you.role !== 'listener') {
          autoMicDoneRef.current = true;
          window.setTimeout(() => {
            void sessionRef.current?.enableMic().then((r) => {
              if (r.ok) {
                setMicState('on');
                setMicError('');
              } else {
                setMicState('error');
                setMicError(
                  r.reason === 'permission'
                    ? t.noMicPerm
                    : r.reason === 'no-device'
                      ? t.noMicDev
                      : t.noMicUnavail
                );
              }
            });
          }, 350);
        }
        void enumerateAudioDevices().then((snap) => {
          setAudioDevices(snap);
          setAudioRouteKind(snap.detectedRoute);
        });
        void enumerateVideoDevices().then((vSnap) => {
          setVideoDevices(vSnap);
        });
      },
      onPresence: (ps) => {
        participantsRef.current = ps;
        setParticipants(ps);
        setMicMutedPeers((prev) => {
          const next = { ...prev };
          for (const p of ps) {
            if (typeof p.micMuted === 'boolean') next[p.userId] = p.micMuted;
          }
          return next;
        });
        setCameraEnabledPeers((prev) => {
          const next = { ...prev };
          for (const p of ps) {
            if (typeof p.cameraEnabled === 'boolean') next[p.userId] = p.cameraEnabled;
          }
          return next;
        });
      },
      onSeatState: (seats) => {
        setSeatOccupancy(Array.isArray(seats) ? seats : []);
      },
      onSeatClaimResult: (info) => {
        if (Array.isArray(info.seats) && info.seats.length > 0) {
          setSeatOccupancy(info.seats);
        }
        if (info.ok && info.seatId) {
          setMySeatId(info.seatId);
        }
        const resolver = seatClaimResolverRef.current;
        seatClaimResolverRef.current = null;
        resolver?.({ ok: info.ok, code: info.code, message: info.message });
      },
      onChat: (m) => {
        setChat((prev) => [...prev.slice(-199), m]);
        if (m.from !== myUserIdOf()) {
          setUnreadChatCount((c) => c + 1);
        }
      },
      onQueue: (items) => {
        setQueue(items);
      },
      onQueueUpdate: () => undefined,
      onRequestResult: ({ status }) => {
        if (status === 'declined') {
          setDeclineToast(true);
          window.setTimeout(() => setDeclineToast(false), 6500);
        } else if (status === 'cancelled') {
          setDeclineToast(false);
        }
      },
      onRoleChange: (userId, role, isMod) => {
        if (userId === myUserIdOf() && role !== 'listener') {
          // Promoted to the stage: my audience seat is freed by the server; mirror it.
          setMySeatId('');
        }
        if (userId === myUserIdOf() && role !== 'listener' && myRoleRef.current === 'listener') {
          setStageWelcome(true);
          setDeclineToast(false);
          setIncomingStageInvite(null);
          window.setTimeout(() => setStageWelcome(false), 4200);
          window.setTimeout(() => {
            void sessionRef.current?.enableMic().then((r) => {
              if (r.ok) {
                setMicState('on');
                setMicError('');
              } else {
                setMicState('error');
                setMicError(
                  r.reason === 'permission'
                    ? t.noMicPerm
                    : r.reason === 'no-device'
                      ? t.noMicDev
                      : t.noMicUnavail
                );
              }
            });
          }, 550);
        }
        if (userId === myUserIdOf()) {
          setMyRole(role);
          myRoleRef.current = role;
          if (role === 'host') setScreenShareApproved(true);
          if (role === 'listener') setMicState('off');
          if (typeof isMod === 'boolean' || role === 'host') {
            setMyIsModerator(role === 'host' || Boolean(isMod));
          }
        }
        setParticipants((prev) => {
          const next = prev.map((p) => (p.userId === userId ? { ...p, role } : p));
          participantsRef.current = next;
          return next;
        });
      },
      onModeratorChange: (userId, isMod) => {
        if (userId === myUserIdOf()) {
          setMyIsModerator(myRoleRef.current === 'host' || isMod);
        }
        setParticipants((prev) =>
          prev.map((p) => (p.userId === userId ? { ...p, isModerator: isMod } : p))
        );
      },
      onTokenRefresh: ({ role, isModerator }) => {
        setMyRole(role);
        myRoleRef.current = role;
        setMyIsModerator(role === 'host' || isModerator);
        if (role === 'host') setScreenShareApproved(true);
        if (role === 'listener') setMicState('off');
      },
      onRoomUpdated: (updatedRoom) => {
        setActive((prev) => {
          if (!prev) return prev;
          const next = { ...prev, room: { ...prev.room, ...updatedRoom } };
          activeRef.current = next;
          return next;
        });
      },
      onVocabNew: (item) => {
        setVocab((prev) => [item, ...prev.filter((v) => v.id !== item.id)]);
      },
      onMicState: (userId, muted) => {
        setMicMutedPeers((prev) => ({ ...prev, [userId]: muted }));
      },
      onMuteRequest: (by) => {
        setMuteReqToast(by);
        window.setTimeout(() => setMuteReqToast(''), 6000);
        sessionRef.current?.disableMic();
        setMicState('off');
      },
      onRemoved: (reason) => {
        resetScreenState();
        setClosed({ reason: reason === 'removed' ? 'removed' : reason === 'replaced' ? 'replaced' : 'removed' });
        finishSession(false);
      },
      onRoomEnded: (reason) => {
        if (nativeScreenActiveRef.current) {
          nativeScreenActiveRef.current = false;
          void stopNativeBroadcast();
        }
        resetScreenState();
        setClosed({ reason: reason === 'host_left' ? 'hostLeft' : 'hostEnded' });
        finishSession(false);
      },
      onHandRaised: () => undefined,
      onError: (m) => setMicError(m),
      onPeerAudio: (userId, stream) => {
        setRemoteVoiceStreams((prev) => {
          if (prev[userId] === stream) return prev;
          return { ...prev, [userId]: stream };
        });
      },
      onPeerMediaAudio: (userId, stream) => {
        setRemoteMediaAudioStreams((prev) => {
          const next = { ...prev };
          if (stream) next[userId] = stream;
          else delete next[userId];
          setHasPresentationAudio(Object.keys(next).length > 0 || Boolean(sessionRef.current?.getLocalMediaAudioStream()));
          return next;
        });
      },
      onDevicesChanged: (snap) => {
        setAudioDevices(snap);
        setAudioRouteKind(snap.detectedRoute);
      },
      onVideoDevicesChanged: (vSnap) => {
        setVideoDevices(vSnap);
      },
      onRouteChanged: (route) => {
        setAudioRouteKind(route);
      },
      onNetworkStats: (stats, budget) => {
        setNetworkStats(stats);
        setPresentationBudget(budget);
      },
      onPeerScreenStream: (userId, stream) => {
        setRemoteScreenStreams((prev) => {
          const next = { ...prev };
          if (stream) next[userId] = stream;
          else delete next[userId];
          return next;
        });
      },
      onLocalCameraStream: (stream) => {
        setLocalCameraStream(stream);
        if (!stream) {
          setCameraState((prev) => (prev === 'locked' ? 'locked' : 'off'));
        } else {
          setCameraState('on');
          setCameraFacing(sessionRef.current?.currentCameraFacing || 'user');
          setSelectedCameraId(sessionRef.current?.selectedCameraId || '');
        }
      },
      onPeerCameraStream: (userId, stream) => {
        setRemoteCameraStreams((prev) => {
          const next = { ...prev };
          if (stream) next[userId] = stream;
          else delete next[userId];
          return next;
        });
      },
      onCameraState: ({ userId, enabled }) => {
        setCameraEnabledPeers((prev) => ({ ...prev, [userId]: enabled }));
      },
      onCameraInvite: (info) => {
        setIncomingCameraInvite(info);
      },
      onCameraInviteResult: (info) => {
        setCameraInviteResultToast({
          name: info.targetName || info.targetUserId,
          decision: info.decision,
        });
        window.setTimeout(() => setCameraInviteResultToast(null), 5000);
      },
      onCameraForceStopped: () => {
        setLocalCameraStream(null);
        setCameraState('off');
        setCameraModerationToast(t.camForceStopped);
        window.setTimeout(() => setCameraModerationToast(''), 5500);
      },
      onCameraLockState: ({ allLocked, targetUserId, locked }) => {
        if (typeof allLocked === 'boolean') {
          setCameraAllLocked(allLocked);
        }
        if (targetUserId) {
          setLockedCameraUserIds((prev) => {
            const set = new Set(prev);
            if (locked) set.add(targetUserId);
            else set.delete(targetUserId);
            return [...set];
          });
        }
        const mine = sessionRef.current?.isCameraLocked || false;
        setCameraLocked(mine);
        if (mine) {
          setCameraState('locked');
          setCameraModerationToast(t.camLockedToast);
          window.setTimeout(() => setCameraModerationToast(''), 4500);
        } else if (!locked && (!targetUserId || targetUserId === myUserIdOf())) {
          setCameraState((prev) => (prev === 'locked' ? 'off' : prev));
          setCameraModerationToast(t.camUnlockedToast);
          window.setTimeout(() => setCameraModerationToast(''), 4000);
        }
      },
      onRecordingState: (state) => {
        setRecordingState(state);
        if (!state || state.status === 'ready' || state.status === 'failed') {
          if (recorderRef.current) {
            void stopRecorderCleanup(state?.status === 'failed');
          }
        }
      },
      onScreenShareState: ({ share, locked, stoppedByHost, stoppedUserId }) => {
        if (!share && !stoppedByHost && localScreenStartAtRef.current > 0 && Date.now() - localScreenStartAtRef.current < 1500) {
          // Ignore delayed null echo from a previous share closed immediately before reopening.
          setScreenShareLocked(locked);
          return;
        }
        const prevShare = activeScreenShareRef.current;
        updateActiveScreenShare(share);
        setScreenShareLocked(locked);
        if (!share) {
          setScreenFrame(null);
          setNewsState(null);
          setMediaState(null);
          setRemoteScreenStreams({});
          setRemoteMediaAudioStreams({});
          setLocalScreenStream(null);
        } else {
          if (prevShare && prevShare.sharerUserId !== share.sharerUserId) {
            setRemoteScreenStreams((prev) => {
              if (!(prevShare.sharerUserId in prev)) return prev;
              const next = { ...prev };
              delete next[prevShare.sharerUserId];
              return next;
            });
            setRemoteMediaAudioStreams((prev) => {
              if (!(prevShare.sharerUserId in prev)) return prev;
              const next = { ...prev };
              delete next[prevShare.sharerUserId];
              return next;
            });
            setScreenFrame((prev) => (prev && prev.from !== share.sharerUserId ? null : prev));
          }
          if (share.newsState !== undefined) {
            setNewsState(share.newsState || null);
          }
          if (share.mediaState !== undefined) {
            setMediaState(share.mediaState || null);
          }
        }
        if (stoppedByHost && stoppedUserId && stoppedUserId === myUserIdOf()) {
          localScreenStartAtRef.current = 0;
          setLocalScreenStream(null);
        }
      },
      onScreenSharePermission: ({ approved, reason, by }) => {
        const isAllowed = myRoleRef.current === 'host' || approved;
        setScreenShareApproved(isAllowed);
        setScreenRequestState('idle');
        if (!approved) {
          if (nativeScreenActiveRef.current) {
            nativeScreenActiveRef.current = false;
            void stopNativeBroadcast();
          }
          setLocalScreenStream(null);
          if (activeScreenShareRef.current?.sharerUserId === myUserIdOf()) {
            updateActiveScreenShare(null);
            setScreenFrame(null);
          }
          showScreenToast({
            kind: reason === 'locked' ? 'locked' : reason === 'revoked' ? 'revoked' : 'declined',
            by,
          });
        } else if (myRoleRef.current !== 'host') {
          showScreenToast({ kind: 'approved', by });
        }
      },
      onScreenShareRequestStatus: (status) => {
        setScreenRequestState(status);
      },
      onScreenShareRequests: (requests) => {
        setScreenRequests(requests);
      },
      onScreenShareForceStopped: ({ byHost, by }) => {
        if (nativeScreenActiveRef.current) {
          nativeScreenActiveRef.current = false;
          void stopNativeBroadcast();
        }
        setLocalScreenStream(null);
        if (activeScreenShareRef.current?.sharerUserId === myUserIdOf()) {
          updateActiveScreenShare(null);
          setScreenFrame(null);
        }
        if (myRoleRef.current !== 'host') {
          setScreenShareApproved(false);
        }
        if (byHost) {
          showScreenToast({ kind: 'stopped', by });
        }
      },
      onScreenShareBusy: ({ sharerName }) => {
        localScreenStartAtRef.current = 0;
        setLocalScreenStream(null);
        setScreenRequestState('idle');
        showScreenToast({ kind: 'busy', by: sharerName });
      },
      onNewsState: ({ from, state, tick }) => {
        const cur = activeScreenShareRef.current;
        if (!cur || cur.sharerUserId !== from) return;
        if (state === null) {
          setNewsState(null);
        } else if (state) {
          setNewsState(state);
        } else if (tick) {
          setNewsState((prev) =>
            prev
              ? {
                  ...prev,
                  playing: tick.playing,
                  timeSec: tick.timeSec,
                  updatedAt: tick.updatedAt,
                }
              : prev
          );
        }
      },
      onMediaState: ({ from, state }) => {
        const cur = activeScreenShareRef.current;
        if (!cur || cur.sharerUserId !== from) return;
        setMediaState(state || null);
      },
      onScreenFrame: (frame) => {
        const cur = activeScreenShareRef.current;
        if (!cur || cur.sharerUserId !== frame.from) return;
        screenFrameAtRef.current = Date.now();
        setScreenFrame(frame);
      },
      onStageResync: () => {
        setStageResyncSignal((sig) => sig + 1);
      },
      onPlaybackBlocked: (blocked) => {
        setAudioBlocked(blocked);
      },
      onPeerFailed: () => {
        setPeerFailToast(true);
        window.setTimeout(() => setPeerFailToast(false), 8000);
      },
      onPeerGone: (userId) => {
        setRemoteVoiceStreams((prev) => {
          if (!(userId in prev)) return prev;
          const next = { ...prev };
          delete next[userId];
          return next;
        });
        setRemoteCameraStreams((prev) => {
          if (!(userId in prev)) return prev;
          const next = { ...prev };
          delete next[userId];
          return next;
        });
      },
      onConnectionState: (s) => {
        setConnState(s);
        if (s === 'reconnecting') scheduleRejoin();
        if (s === 'connected' && rejoinTimerRef.current) {
          window.clearTimeout(rejoinTimerRef.current);
          rejoinTimerRef.current = null;
        }
      },
      onLiveInvitation: (info) => setLastInvitation(info),
      onLiveInvitationResult: () => undefined,
      onLiveClassSession: () => undefined,
      onStageInvite: (info) => {
        if (myRoleRef.current === 'listener') {
          setIncomingStageInvite(info);
        }
      },
      onStageInviteResult: (info) => {
        setStageInviteResultToast({
          name: info.targetName || info.targetUserId,
          decision: info.decision,
        });
        window.setTimeout(() => setStageInviteResultToast(null), 5000);
      },
    });

    function myUserIdOf(): string {
      return sessionRef.current?.myId || '';
    }
  }, [
    finishSession,
    resetScreenState,
    scheduleRejoin,
    showScreenToast,
    stopRecorderCleanup,
    t.camForceStopped,
    t.camLockedToast,
    t.camUnlockedToast,
    t.noMicDev,
    t.noMicPerm,
    t.noMicUnavail,
  ]);

  // --- actions -------------------------------------------------------------

  const enableAudioPlayback = useCallback(async () => {
    const unlocked = await sessionRef.current?.resumePlayback();
    let blocked = unlocked === false;
    for (const el of audioElsMapRef.current.values()) {
      el.muted = false;
      el.volume = 1;
      if (el.srcObject && el.paused) {
        try {
          await el.play();
        } catch {
          blocked = true;
        }
      }
    }
    for (const [uid, el] of mediaAudioElsMapRef.current.entries()) {
      el.muted = false;
      el.volume = 1;
      if (el.srcObject && el.paused) {
        try {
          await el.play();
          sessionRef.current?.attachFallbackMediaOutput(uid, null);
          sessionRef.current?.setMediaElementPlaying(uid, true);
        } catch {
          sessionRef.current?.setMediaElementPlaying(uid, false);
          blocked = true;
          const stream = sessionRef.current?.getRemoteMediaAudioStream(uid) || null;
          if (stream) {
            sessionRef.current?.attachFallbackMediaOutput(uid, stream);
          }
        }
      } else if (el.srcObject && !el.paused && !el.muted) {
        sessionRef.current?.setMediaElementPlaying(uid, true);
      }
    }
    setAudioBlocked(blocked);
  }, []);

  // Automatically unlock WebAudio + remote <audio> elements on any tap/scroll/key inside an active room
  useEffect(() => {
    if (!active) return;
    const onGestureUnlock = () => {
      const hasPausedEl =
        Array.from(audioElsMapRef.current.values()).some((el) => el.srcObject && el.paused) ||
        Array.from(mediaAudioElsMapRef.current.values()).some((el) => el.srcObject && el.paused);
      if (audioBlocked || hasPausedEl) {
        void enableAudioPlayback();
      } else {
        void sessionRef.current?.resumePlayback();
      }
    };
    document.addEventListener('pointerdown', onGestureUnlock, { passive: true });
    document.addEventListener('touchstart', onGestureUnlock, { passive: true });
    document.addEventListener('keydown', onGestureUnlock, { passive: true });
    return () => {
      document.removeEventListener('pointerdown', onGestureUnlock);
      document.removeEventListener('touchstart', onGestureUnlock);
      document.removeEventListener('keydown', onGestureUnlock);
    };
  }, [active, audioBlocked, enableAudioPlayback]);

  const resyncAudio = useCallback(async () => {
    const res = await sessionRef.current?.resyncAudio();
    if (res && !res.ok && myRoleRef.current !== 'listener') {
      setMicState('error');
    }
    for (const [peerId, el] of audioElsMapRef.current.entries()) {
      const stream = sessionRef.current?.getRemoteStream(peerId);
      if (stream) {
        el.srcObject = null;
        el.srcObject = stream;
        el.muted = false;
        el.volume = 1;
        await el.play().catch(() => setAudioBlocked(true));
      }
    }
    for (const [peerId, el] of mediaAudioElsMapRef.current.entries()) {
      const stream = sessionRef.current?.getRemoteMediaAudioStream(peerId);
      if (stream) {
        el.srcObject = null;
        el.srcObject = stream;
        el.muted = false;
        el.volume = 1;
        await el
          .play()
          .then(() => {
            sessionRef.current?.attachFallbackMediaOutput(peerId, null);
            sessionRef.current?.setMediaElementPlaying(peerId, true);
          })
          .catch(() => {
            sessionRef.current?.setMediaElementPlaying(peerId, false);
            sessionRef.current?.attachFallbackMediaOutput(peerId, stream);
            setAudioBlocked(true);
          });
      }
    }
  }, []);

  const requestScreenShare = useCallback(() => {
    sessionRef.current?.requestScreenShare();
  }, []);

  const cancelScreenShareRequest = useCallback(() => {
    sessionRef.current?.cancelScreenShareRequest();
    setScreenRequestState('idle');
  }, []);

  const decideScreenShare = useCallback((targetUserId: string, decision: 'approved' | 'declined') => {
    sessionRef.current?.decideScreenShare(targetUserId, decision);
    setScreenRequests((prev) => prev.filter((r) => r.userId !== targetUserId));
  }, []);

  const startCustomScreenStream = useCallback(
    async (
      stream: MediaStream,
      opts: { mode: 'screen' | 'file'; title: string; sendSnapshots?: boolean }
    ): Promise<boolean> => {
      const s = sessionRef.current;
      if (!s) {
        stream.getTracks().forEach((tr) => tr.stop());
        return false;
      }
      localScreenStartAtRef.current = Date.now();
      const ok = await s.startScreenStream(stream, opts);
      if (!ok) {
        localScreenStartAtRef.current = 0;
        return false;
      }
      setLocalScreenStream(stream);
      const track = stream.getVideoTracks()[0];
      if (track) {
        track.addEventListener('ended', () => {
          setLocalScreenStream((cur) => (cur === stream ? null : cur));
        });
      }
      return true;
    },
    []
  );

  const startNativeScreenShare = useCallback(
    async (
      title?: string,
      opts?: { withAudio?: boolean }
    ): Promise<{
      ok: boolean;
      reason?:
        | 'unsupported'
        | 'insecure'
        | 'iframe-blocked'
        | 'policy-blocked'
        | 'denied'
        | 'cancelled'
        | 'capture-failed'
        | 'publish-failed'
        | 'unauthorized'
        | 'busy';
    }> => {
      const s = sessionRef.current;
      if (!s || !s.isScreenApproved) {
        return { ok: false, reason: 'unauthorized' };
      }
      const curShare = activeScreenShareRef.current;
      if (curShare && curShare.sharerUserId && curShare.sharerUserId !== myUserId) {
        showScreenToast({ kind: 'busy', by: curShare.sharerName });
        return { ok: false, reason: 'busy' };
      }
      const act = activeRef.current;
      // Native mobile shell path (Android MediaProjection + libwebrtc / iOS ReplayKit)
      if (nativeScreenCaps.available && act) {
        try {
          const [tokenRes, iceRes] = await Promise.all([
            mintNativeScreenTokenApi(act.room.id),
            fetchLiveIceServers().catch(() => ({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] })),
          ]);
          const proto = window.location.protocol === 'https:' ? 'wss://' : 'ws://';
          const wsUrl = `${proto}${window.location.host}${tokenRes.wsPath}`;
          const startRes = await startNativeBroadcast({
            wsUrl,
            token: tokenRes.token,
            roomId: act.room.id,
            ownerUserId: tokenRes.ownerUserId,
            publisherPeerId: tokenRes.publisherPeerId,
            title: (title || act.room.title || 'Screen').slice(0, 90),
            iceServers: iceRes.iceServers || [],
          });
          if (!startRes.ok) {
            const r = startRes.reason;
            return {
              ok: false,
              reason:
                r === 'cancelled' ||
                r === 'denied' ||
                r === 'busy' ||
                r === 'unauthorized' ||
                r === 'publish-failed' ||
                r === 'unsupported'
                  ? r
                  : 'capture-failed',
            };
          }
          nativeScreenActiveRef.current = true;
          localScreenStartAtRef.current = Date.now();
          return { ok: true };
        } catch (err) {
          const status = (err as { status?: number })?.status;
          if (status === 409) return { ok: false, reason: 'busy' };
          if (status === 403 || status === 401) return { ok: false, reason: 'unauthorized' };
          return { ok: false, reason: 'publish-failed' };
        }
      }
      const caps = detectScreenCaptureCapabilities();
      if (!caps.supported) {
        return {
          ok: false,
          reason:
            caps.reasonCode === 'insecure-context'
              ? 'insecure'
              : caps.reasonCode === 'iframe-blocked'
                ? 'iframe-blocked'
                : caps.reasonCode === 'policy-blocked'
                  ? 'policy-blocked'
                  : 'unsupported',
        };
      }
      const wantAudio = opts?.withAudio !== false && caps.supportsSystemAudioCapture;
      let stream: MediaStream | null = null;
      try {
        stream = await navigator.mediaDevices.getDisplayMedia({
          video: {
            frameRate: { ideal: 20, max: 30 },
            width: { ideal: 1280, max: 1920 },
            height: { ideal: 720, max: 1080 },
          },
          audio: wantAudio
            ? {
                echoCancellation: false,
                noiseSuppression: false,
                autoGainControl: false,
              }
            : false,
        });
      } catch (err) {
        const name = (err as { name?: string } | null)?.name || '';
        // Retry with minimal constraints when a device rejects strict max/audio constraints
        if (name === 'OverconstrainedError' || name === 'TypeError' || (wantAudio && name === 'NotSupportedError')) {
          try {
            stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
          } catch (retryErr) {
            const retryName = (retryErr as { name?: string } | null)?.name || '';
            if (retryName === 'AbortError') return { ok: false, reason: 'cancelled' };
            if (retryName === 'NotAllowedError' || retryName === 'PermissionDeniedError') {
              return { ok: false, reason: 'denied' };
            }
            if (retryName === 'NotSupportedError' || retryName === 'TypeError') {
              return { ok: false, reason: 'unsupported' };
            }
            return { ok: false, reason: 'capture-failed' };
          }
        } else if (name === 'AbortError') {
          return { ok: false, reason: 'cancelled' };
        } else if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
          return { ok: false, reason: 'denied' };
        } else if (name === 'NotSupportedError') {
          return { ok: false, reason: 'unsupported' };
        } else {
          return { ok: false, reason: 'capture-failed' };
        }
      }
      if (!stream || stream.getVideoTracks().length === 0) {
        stream?.getTracks().forEach((tr) => tr.stop());
        return { ok: false, reason: 'capture-failed' };
      }
      const label =
        (title || '').trim() ||
        stream.getVideoTracks()[0]?.label ||
        activeRef.current?.room.title ||
        'Screen';
      setHasPresentationAudio(stream.getAudioTracks().length > 0);
      const ok = await startCustomScreenStream(stream, {
        mode: 'screen',
        title: label,
        sendSnapshots: true,
      });
      if (!ok) {
        stream.getTracks().forEach((tr) => tr.stop());
        setHasPresentationAudio(false);
        return { ok: false, reason: s.isScreenApproved ? 'publish-failed' : 'unauthorized' };
      }
      return { ok: true };
    },
    [startCustomScreenStream, myUserId, nativeScreenCaps.available, showScreenToast]
  );

  const setMediaAudioTrack = useCallback(async (track: MediaStreamTrack | null) => {
    setHasPresentationAudio(Boolean(track) || Object.keys(remoteMediaAudioStreamsRef.current).length > 0);
    await sessionRef.current?.setMediaAudioTrack(track);
  }, []);

  const pushMediaAudioFrame = useCallback(
    (ch0: Float32Array, ch1: Float32Array | null, sampleRate: number) => {
      sessionRef.current?.pushExternalMediaAudio(ch0, ch1, sampleRate);
    },
    []
  );

  const pushScreenFrame = useCallback((dataUrl: string, label?: string, force = false) => {
    sessionRef.current?.pushScreenFrame(dataUrl, label, force);
  }, []);

  const sendNewsState = useCallback(
    (
      state:
        | null
        | ({ full: true } & Omit<RoomNewsState, 'updatedAt'>)
        | { full?: false; playing: boolean; timeSec: number }
    ) => {
      if (!state) {
        setNewsState(null);
      } else if (state.full) {
        setNewsState({
          title: state.title,
          audioUrl: state.audioUrl,
          segments: state.segments,
          playing: state.playing,
          timeSec: state.timeSec,
          updatedAt: Date.now(),
        });
      } else {
        setNewsState((prev) =>
          prev ? { ...prev, playing: state.playing, timeSec: state.timeSec, updatedAt: Date.now() } : prev
        );
      }
      sessionRef.current?.sendNewsState(state);
    },
    []
  );

  const sendMediaState = useCallback((state: null | Omit<RoomBoardMediaState, 'updatedAt'>) => {
    setMediaState(state ? { ...state, updatedAt: Date.now() } : null);
    sessionRef.current?.sendMediaState(state);
  }, []);

  const stopScreenShare = useCallback(() => {
    localScreenStartAtRef.current = 0;
    updateActiveScreenShare(null);
    setLocalScreenStream(null);
    setHasPresentationAudio(false);
    setScreenFrame(null);
    setNewsState(null);
    setMediaState(null);
    setRemoteScreenStreams({});
    setRemoteMediaAudioStreams({});
    if (nativeScreenActiveRef.current) {
      nativeScreenActiveRef.current = false;
      void stopNativeBroadcast();
    }
    const wsOpen = Boolean(sessionRef.current?.isWsOpen);
    sessionRef.current?.stopScreenShare();
    // Only invoke the REST fallback if WS is disconnected — avoids a racing
    // HTTP call killing a freshly reopened board or revoking presenter permission.
    if (!wsOpen) {
      const act = activeRef.current;
      if (act) {
        void stopRoomScreenShareApi(act.room.id, { voluntary: true }).catch(() => undefined);
      }
    }
  }, [updateActiveScreenShare]);

  const hostForceStopScreenShare = useCallback(
    (targetUserId?: string, lockRoom?: boolean) => {
      sessionRef.current?.forceStopScreenShare(targetUserId, lockRoom);
      if (typeof lockRoom === 'boolean') {
        setScreenShareLocked(lockRoom);
      }
      const cur = activeScreenShareRef.current;
      const stoppingActive =
        Boolean(cur) && (targetUserId === cur?.sharerUserId || typeof lockRoom !== 'boolean');
      if (stoppingActive) {
        localScreenStartAtRef.current = 0;
        if (cur?.sharerUserId === sessionRef.current?.myId) {
          sessionRef.current?.stopScreenShare();
        }
        updateActiveScreenShare(null);
        setLocalScreenStream(null);
        setScreenFrame(null);
        setNewsState(null);
        setMediaState(null);
        setRemoteScreenStreams({});
        setRemoteMediaAudioStreams({});
      }
      const act = activeRef.current;
      if (act) {
        void stopRoomScreenShareApi(act.room.id, { targetUserId, lockRoom }).catch(() => undefined);
      }
    },
    [updateActiveScreenShare]
  );

  const joinRoom = useCallback(
    async (roomId: string): Promise<boolean> => {
      setEntering(true);
      try {
        finishSession(true);
        resetScreenState();
        const session = buildSession();
        // Unlock playback AudioContext synchronously inside user's Join/Create click gesture!
        void session.resumePlayback();
        const res = await joinLiveRoom(roomId);
        autoMicDoneRef.current = false;
        setActive({ room: res.room, joinedRole: res.role });
        activeRef.current = { room: res.room, joinedRole: res.role };
        setMyRole(res.role);
        myRoleRef.current = res.role;
        setMyIsModerator(res.role === 'host' || Boolean(res.isModerator));
        setScreenShareApproved(res.role === 'host');
        setClosed(null);
        setChat([]);
        setUnreadChatCount(0);
        setQueue([]);
        setParticipants([]);
        setMicState('off');
        setMicError('');
        setAudioBlocked(false);
        setManualDictSaved({});
        setDeclineToast(false);
        setIncomingStageInvite(res.pendingStageInvite || null);
        setIncomingCameraInvite(res.pendingCameraInvite || null);
        setCameraAllLocked(Boolean(res.cameraAllLocked));
        setLockedCameraUserIds(Array.isArray(res.lockedCameraUserIds) ? res.lockedCameraUserIds : []);
        setRecordingState(res.recording || null);
        setStageInviteSentToast('');
        setStageInviteResultToast(null);
        setRoomViewOpen(true);
        void fetchRoomVocab(roomId).then((r) => setVocab(r.items)).catch(() => undefined);
        sessionRef.current = session;
        session.connect({ joinToken: res.joinToken, wsPath: res.wsPath, roomId });
        return true;
      } catch {
        return false;
      } finally {
        setEntering(false);
      }
    },
    [buildSession, finishSession, resetScreenState]
  );

  const leaveRoom = useCallback(
    async (opts: { endRoom?: boolean } = {}) => {
      const act = activeRef.current;
      if (recorderRef.current) {
        await stopRecorderCleanup(false);
      }
      finishSession(true);
      resetScreenState();
      activeRef.current = null;
      participantsRef.current = [];
      setActive(null);
      setRoomViewOpen(false);
      setClosed(null);
      setMyIsModerator(false);
      setUnreadChatCount(0);
      setIncomingStageInvite(null);
      setStageInviteSentToast('');
      setStageInviteResultToast(null);
      if (act) {
        try {
          await leaveLiveRoom(act.room.id, opts);
        } catch {
          // best-effort
        }
      }
      if (typeof sessionStorage !== 'undefined' && sessionStorage.getItem('df_guest_session_v1') === '1') {
        sessionStorage.removeItem('df_guest_session_v1');
        try {
          sessionStorage.removeItem('df_direct_join_token_v1');
        } catch {
          // ignore
        }
        window.location.replace('/');
      }
    },
    [finishSession, resetScreenState, stopRecorderCleanup]
  );

  const dismissClosed = useCallback(() => {
    resetScreenState();
    activeRef.current = null;
    participantsRef.current = [];
    setActive(null);
    setRoomViewOpen(false);
    setClosed(null);
    setMyIsModerator(false);
    setIncomingStageInvite(null);
    if (typeof sessionStorage !== 'undefined' && sessionStorage.getItem('df_guest_session_v1') === '1') {
      sessionStorage.removeItem('df_guest_session_v1');
      try {
        sessionStorage.removeItem('df_direct_join_token_v1');
      } catch {
        // ignore
      }
      window.location.replace('/');
    }
  }, [resetScreenState]);

  // --- Camera publishing, switching & host moderation (§3 & §4) ---

  const mapCameraErrMsg = useCallback(
    (reason?: string) =>
      reason === 'permission'
        ? t.noCamPerm
        : reason === 'no-device'
          ? t.noCamDev
          : reason === 'in-use'
            ? t.noCamInUse
            : reason === 'locked'
              ? t.noCamLocked
              : reason === 'unsupported'
                ? t.noCamUnsup
                : t.noCamUnavail,
    [t.noCamDev, t.noCamInUse, t.noCamLocked, t.noCamPerm, t.noCamUnavail, t.noCamUnsup]
  );

  const toggleCamera = useCallback(async () => {
    const s = sessionRef.current;
    if (!s) return;
    if (s.isCameraLocked) {
      setCameraState('locked');
      setCameraError(t.noCamLocked);
      return;
    }
    if (s.isCameraEnabled) {
      s.disableCamera();
      setCameraState('off');
      setCameraError('');
      return;
    }
    setCameraState('requesting');
    setCameraError('');
    const r = await s.enableCamera();
    if (r.ok) {
      setCameraState('on');
      setCameraError('');
    } else {
      setCameraState(r.reason === 'locked' ? 'locked' : 'error');
      setCameraError(mapCameraErrMsg(r.reason));
    }
  }, [mapCameraErrMsg, t.noCamLocked]);

  const switchCameraFacing = useCallback(async () => {
    const s = sessionRef.current;
    if (!s || !s.isCameraEnabled) return;
    setCameraState('requesting');
    const r = await s.switchCamera();
    if (r.ok) {
      setCameraState('on');
      setCameraError('');
      setCameraFacing(s.currentCameraFacing);
    } else {
      setCameraState(r.reason === 'locked' ? 'locked' : 'error');
      setCameraError(mapCameraErrMsg(r.reason));
    }
  }, [mapCameraErrMsg]);

  const selectCameraDevice = useCallback(
    async (deviceId: string) => {
      setSelectedCameraId(deviceId);
      const s = sessionRef.current;
      if (!s) return;
      if (!s.isCameraEnabled) return;
      setCameraState('requesting');
      const r = await s.switchCamera({ deviceId });
      if (r.ok) {
        setCameraState('on');
        setCameraError('');
      } else {
        setCameraState('error');
        setCameraError(mapCameraErrMsg(r.reason));
      }
    },
    [mapCameraErrMsg]
  );

  const refreshVideoDevices = useCallback(async (): Promise<VideoDevicesSnapshot> => {
    const vSnap = sessionRef.current
      ? await sessionRef.current.listVideoDevices()
      : await enumerateVideoDevices();
    setVideoDevices(vSnap);
    return vSnap;
  }, []);

  const inviteCamera = useCallback(
    async (userId: string) => {
      const act = activeRef.current;
      if (!act) return;
      const targetName = participantsRef.current.find((p) => p.userId === userId)?.name || '';
      try {
        await inviteParticipantCamera(act.room.id, userId);
        setCameraInviteSentToast(targetName || ' ');
        window.setTimeout(() => setCameraInviteSentToast(''), 4200);
      } catch (err) {
        const status = (err as { status?: number })?.status;
        setCameraModerationToast(status === 429 ? t.camCooldown : (err as Error)?.message || '');
        window.setTimeout(() => setCameraModerationToast(''), 4500);
      }
    },
    [t.camCooldown]
  );

  const respondCameraInviteAction = useCallback(
    async (decision: 'accepted' | 'declined') => {
      const inv = incomingCameraInvite;
      if (!inv) return;
      setIncomingCameraInvite(null);
      // Capture user gesture SYNCHRONOUSLY before awaiting REST when participant explicitly clicks Accept!
      const camPromise =
        decision === 'accepted' && sessionRef.current
          ? sessionRef.current.enableCamera()
          : Promise.resolve(null);
      try {
        await respondCameraInvite(inv.roomId, inv.inviteId, decision);
      } catch {
        // notification may already be expired
      }
      if (decision === 'accepted') {
        const res = await camPromise;
        if (res && !res.ok) {
          setCameraState(res.reason === 'locked' ? 'locked' : 'error');
          setCameraError(mapCameraErrMsg(res.reason));
        } else if (res?.ok) {
          setCameraState('on');
          setCameraError('');
        }
      }
    },
    [incomingCameraInvite, mapCameraErrMsg]
  );

  const hostStopCamera = useCallback(async (userId: string) => {
    const act = activeRef.current;
    if (!act) return;
    try {
      await stopParticipantCamera(act.room.id, userId);
    } catch {
      // ignore
    }
  }, []);

  const hostToggleCameraLock = useCallback(async (targetUserId: string | undefined, locked: boolean) => {
    const act = activeRef.current;
    if (!act) return;
    try {
      await setRoomCameraLock(act.room.id, { targetUserId, locked });
    } catch {
      // ignore
    }
  }, []);

  // --- Meeting recording & consent lifecycle (§6) ---

  useEffect(() => {
    if (!recordingState || (recordingState.status !== 'recording' && recordingState.status !== 'paused')) {
      return;
    }
    const tick = window.setInterval(() => {
      if (recordingState.status === 'recording' && recordingState.startedAt) {
        setRecordingDurationSec(Math.max(0, Math.floor((Date.now() - recordingState.startedAt) / 1000)));
      }
    }, 1000);
    return () => window.clearInterval(tick);
  }, [recordingState]);

  const startRecording = useCallback(
    async (
      policy: 'all_consent' | 'continue_consented_only' = 'continue_consented_only',
      title?: string
    ): Promise<boolean> => {
      const act = activeRef.current;
      if (!act) return false;
      setRecordingError('');
      try {
        const res = await startRoomRecording(act.room.id, { title: title || act.room.title, policy });
        setRecordingState(res.recording);
        return true;
      } catch (err) {
        setRecordingError((err as Error)?.message || 'Unable to start recording consent flow.');
        return false;
      }
    },
    []
  );

  const beginRecordingNow = useCallback(async (): Promise<boolean> => {
    const act = activeRef.current;
    const recState = recordingStateRef.current;
    if (!act || !recState) return false;
    setRecordingError('');
    try {
      const res = await beginRoomRecording(act.room.id, recState.recordingId);
      setRecordingState(res.recording);
      setRecordingUploadBytes(0);
      setRecordingDurationSec(0);

      const pipeline = new LiveRecordingPipeline({
        roomId: act.room.id,
        recordingId: recState.recordingId,
        getSnapshot: () => ({
          roomTitle: activeRef.current?.room.title || 'DeutschFlow Live',
          myUserId: sessionRef.current?.myId || '',
          participants: participantsRef.current,
          consents: recordingStateRef.current?.consents || {},
          localCameraStream: localCameraStreamRef.current,
          remoteCameraStreams: remoteCameraStreamsRef.current,
          localVoiceStream: sessionRef.current?.getLocalVoiceStream() || null,
          remoteVoiceStreams: remoteVoiceStreamsRef.current,
          localMediaAudioStream: sessionRef.current?.getLocalMediaAudioStream() || null,
          remoteMediaAudioStreams: remoteMediaAudioStreamsRef.current,
          activeScreenShare: activeScreenShareRef.current,
          localScreenStream: localScreenStreamRef.current,
          remoteScreenStream:
            activeScreenShareRef.current &&
            activeScreenShareRef.current.sharerUserId !== (sessionRef.current?.myId || '')
              ? remoteScreenStreamsRef.current[activeScreenShareRef.current.sharerUserId] || null
              : null,
          screenFrameDataUrl: screenFrameRef.current?.dataUrl || '',
          micMutedPeers: micMutedPeersRef.current,
          micEnabled: micStateRef.current === 'on',
        }),
        onUploadBytes: (bytes) => setRecordingUploadBytes(bytes),
        onError: (msg) => setRecordingError(msg),
      });
      const started = await pipeline.start();
      if (!started.ok) {
        setRecordingError(started.reason || 'Recorder could not initialize.');
        await pipeline.stopAndFinalize(true);
        return false;
      }
      recorderRef.current = pipeline;
      return true;
    } catch (err) {
      setRecordingError((err as Error)?.message || 'Failed to begin recording.');
      return false;
    }
  }, []);

  const respondRecordingConsent = useCallback(async (decision: 'accepted' | 'declined') => {
    const act = activeRef.current;
    const recState = recordingStateRef.current;
    if (!act || !recState) return;
    try {
      const res = await submitRecordingConsent(act.room.id, recState.recordingId, decision);
      setRecordingState(res.recording);
    } catch {
      // ignore stale consent
    }
  }, []);

  const pauseRecording = useCallback(async () => {
    const act = activeRef.current;
    const recState = recordingStateRef.current;
    if (!act || !recState) return;
    recorderRef.current?.pause();
    await pauseRoomRecording(act.room.id, recState.recordingId).then((r) => setRecordingState(r.recording)).catch(() => undefined);
  }, []);

  const resumeRecording = useCallback(async () => {
    const act = activeRef.current;
    const recState = recordingStateRef.current;
    if (!act || !recState) return;
    recorderRef.current?.resume();
    await resumeRoomRecording(act.room.id, recState.recordingId).then((r) => setRecordingState(r.recording)).catch(() => undefined);
  }, []);

  const stopRecording = useCallback(async () => {
    const act = activeRef.current;
    const recState = recordingStateRef.current;
    if (!act || !recState) return;
    await stopRoomRecording(act.room.id, recState.recordingId).catch(() => undefined);
    if (recorderRef.current) {
      const fin = await recorderRef.current.stopAndFinalize(false);
      recorderRef.current = null;
      if (!fin.ok && fin.error) {
        setRecordingError(fin.error);
      }
    }
    setRecordingState((prev) => (prev ? { ...prev, status: 'processing' } : null));
  }, []);

  const setAudiencePersona = useCallback((personaId: string) => {
    sessionRef.current?.setAudiencePersona(personaId);
  }, []);

  /** Atomic seat claim; the server verdict arrives via onSeatClaimResult. */
  const claimSeat = useCallback((seatId: string, personaId?: string) => {
    return new Promise<{ ok: boolean; code?: string; message?: string }>((resolve) => {
      const session = sessionRef.current;
      if (!session) {
        resolve({ ok: false, code: 'NO_SESSION', message: 'غير متصل بغرفة حالياً.' });
        return;
      }
      seatClaimResolverRef.current = resolve;
      window.setTimeout(() => {
        if (seatClaimResolverRef.current === resolve) {
          seatClaimResolverRef.current = null;
          resolve({ ok: false, code: 'SEAT_TIMEOUT', message: 'تعذر حجز المقعد — حاول مرة أخرى.' });
        }
      }, 6000);
      session.claimSeat(seatId, personaId);
    });
  }, []);

  const releaseSeat = useCallback(() => {
    setMySeatId('');
    sessionRef.current?.releaseSeat();
  }, []);

  const toggleMic = useCallback(async () => {
    const s = sessionRef.current;
    if (!s || myRoleRef.current === 'listener') return;
    if (micState === 'on') {
      s.disableMic();
      setMicState('off');
      return;
    }
    setMicState('requesting');
    const r = await s.enableMic();
    setMicState(r.ok ? 'on' : 'error');
    if (!r.ok) {
      setMicError(
        r.reason === 'permission'
          ? t.noMicPerm
          : r.reason === 'no-device'
            ? t.noMicDev
            : r.reason === 'unauthorized'
              ? t.noMicAuth
              : t.noMicUnavail
      );
    } else {
      setMicError('');
    }
  }, [micState, t.noMicAuth, t.noMicDev, t.noMicPerm, t.noMicUnavail]);

  const requestToSpeak = useCallback((note?: string) => {
    const s = sessionRef.current;
    if (!s || myRoleRef.current !== 'listener') return;
    setDeclineToast(false);
    s.raiseHand(note);
  }, []);

  const cancelRequest = useCallback(async () => {
    const act = activeRef.current;
    if (!act) return;
    try {
      await cancelSpeakingRequest(act.room.id);
      setQueue((prev) => prev.filter((q) => q.userId !== (sessionRef.current?.myId || '')));
    } catch {
      // request may already be handled
    }
  }, []);

  const respondStageInvite = useCallback(
    async (decision: 'accepted' | 'declined') => {
      const inv = incomingStageInvite;
      if (!inv) return;
      try {
        await respondToStageInvite(inv.roomId, inv.inviteId, decision);
        setIncomingStageInvite(null);
      } catch {
        setIncomingStageInvite(null);
      }
    },
    [incomingStageInvite]
  );

  const stepDownToListener = useCallback(async () => {
    const act = activeRef.current;
    if (!act || myRoleRef.current !== 'speaker') return;
    try {
      await stepDownFromStage(act.room.id);
      sessionRef.current?.applyRoleChange('listener');
      setMyRole('listener');
      myRoleRef.current = 'listener';
      setMicState('off');
      setMicError('');
    } catch {
      // keep current state on error
    }
  }, []);

  const sendChat = useCallback((text: string) => {
    const clean = text.trim();
    if (!clean) return;
    sessionRef.current?.sendChat(clean);
  }, []);

  const hostPromote = useCallback(async (userId: string) => {
    const act = activeRef.current;
    if (!act) return;
    const targetName =
      participantsRef.current.find((p) => p.userId === userId)?.name || '';
    try {
      await inviteListenerToStage(act.room.id, userId);
      setStageInviteSentToast(targetName || ' ');
      window.setTimeout(() => setStageInviteSentToast(''), 4200);
    } catch {
      // authorization failures stay silent / via WS
    }
  }, []);

  const hostDemote = useCallback(async (userId: string) => {
    const act = activeRef.current;
    if (!act) return;
    try {
      await changeParticipantRole(act.room.id, userId, 'listener');
    } catch {
      // ignore
    }
  }, []);

  const hostToggleModerator = useCallback(async (userId: string, isModerator: boolean) => {
    const act = activeRef.current;
    if (!act) return;
    try {
      await toggleModerator(act.room.id, userId, isModerator);
    } catch {
      // ignore
    }
  }, []);

  const hostRemove = useCallback((userId: string) => {
    sessionRef.current?.hostRemove(userId);
  }, []);

  const hostMute = useCallback((userId: string) => {
    sessionRef.current?.hostMuteRequest(userId);
  }, []);

  const hostEnd = useCallback(async () => {
    const act = activeRef.current;
    if (recorderRef.current) {
      await stopRecorderCleanup(false);
    }
    sessionRef.current?.hostEndRoom();
    if (act) {
      await endLiveRoom(act.room.id).catch(() => undefined);
    }
    finishSession(false);
    resetScreenState();
    activeRef.current = null;
    setActive(null);
    setRoomViewOpen(false);
    setMyIsModerator(false);
  }, [finishSession, resetScreenState, stopRecorderCleanup]);

  const updateRoomSettings = useCallback(
    async (patch: {
      title?: string;
      topic?: string;
      description?: string;
      cefr?: string;
      capacity?: number;
      durationMinutes?: number;
      allowRequests?: boolean;
    }): Promise<boolean> => {
      const act = activeRef.current;
      if (!act) return false;
      try {
        const res = await updateLiveRoom(act.room.id, patch);
        if (res.room) {
          setActive((prev) => {
            if (!prev) return prev;
            const next = { ...prev, room: { ...prev.room, ...res.room } };
            activeRef.current = next;
            return next;
          });
        }
        return true;
      } catch {
        return false;
      }
    },
    []
  );

  const decideRequest = useCallback(async (requestId: number, decision: 'approved' | 'declined') => {
    const act = activeRef.current;
    if (!act) return;
    try {
      await decideSpeakingRequest(act.room.id, requestId, decision);
    } catch {
      // already handled
    }
  }, []);

  const addVocab = useCallback(
    async (item: {
      phrase: string;
      meaning?: string;
      article?: string;
      plural?: string;
      example?: string;
      note?: string;
    }): Promise<boolean> => {
      const act = activeRef.current;
      if (!act) return false;
      try {
        const res = await addRoomVocab(act.room.id, item);
        if (res.item) {
          setVocab((prev) => [res.item!, ...prev.filter((v) => v.id !== res.item!.id)]);
          return true;
        }
        return false;
      } catch {
        return false;
      }
    },
    []
  );

  const buildSmartDictItem = useCallback(
    (item: SharedVocabItem) => {
      const act = activeRef.current;
      const roomCefr = act?.room.cefr && act.room.cefr !== 'mixed' ? (act.room.cefr as CEFRLevel) : undefined;
      return {
        word: item.phrase,
        translation: item.meaning || '—',
        article: item.article || undefined,
        plural: item.plural || undefined,
        sentence: item.example || '',
        sourceTitle: act?.room.title || 'Live Community',
        wordCategory: (item.article ? 'noun' : 'other') as 'noun' | 'other',
        cefrLevel: roomCefr,
        note: item.note || (item.creator ? `Live Community — ${item.creator}` : 'Live Community'),
        collections: ['Live Community'],
      };
    },
    []
  );

  const saveVocabToDictionary = useCallback(
    async (item: SharedVocabItem): Promise<'added' | 'merged' | 'error'> => {
      try {
        const res = await addRichVocabItems([buildSmartDictItem(item)]);
        const status = res.addedCount > 0 ? 'added' : 'merged';
        setManualDictSaved((prev) => ({ ...prev, [item.id]: status }));
        return status;
      } catch {
        return 'error';
      }
    },
    [addRichVocabItems, buildSmartDictItem]
  );

  const saveAllVocabToDictionary = useCallback(async (): Promise<{ added: number; merged: number }> => {
    const unsaved = vocab.filter((item) => !dictSaved[item.id]);
    if (unsaved.length === 0) return { added: 0, merged: 0 };
    try {
      const res = await addRichVocabItems(unsaved.map((item) => buildSmartDictItem(item)));
      setManualDictSaved((prev) => {
        const next = { ...prev };
        for (const item of unsaved) {
          next[item.id] = 'added';
        }
        return next;
      });
      return { added: res.addedCount, merged: res.mergedCount };
    } catch {
      return { added: 0, merged: 0 };
    }
  }, [vocab, dictSaved, addRichVocabItems, buildSmartDictItem]);

  const localLevel = useCallback(() => sessionRef.current?.localLevel() || 0, []);

  const clearLastInvitation = useCallback(() => setLastInvitation(null), []);

  const refreshAudioDevices = useCallback(async (): Promise<AudioDevicesSnapshot> => {
    const snap = sessionRef.current
      ? await sessionRef.current.listDevices()
      : await enumerateAudioDevices();
    setAudioDevices(snap);
    setAudioRouteKind(snap.detectedRoute);
    return snap;
  }, []);

  const setInputDevice = useCallback(async (deviceId: string): Promise<{ ok: boolean; reason?: string }> => {
    setSelectedInputId(deviceId || '');
    if (!sessionRef.current) return { ok: true };
    return await sessionRef.current.setInputDevice(deviceId);
  }, []);

  const setOutputDevice = useCallback(async (deviceId: string): Promise<void> => {
    setSelectedOutputId(deviceId || '');
    sessionRef.current?.setOutputDevice(deviceId);
  }, []);

  const getDiagnosticReport = useCallback((): AudioDiagnosticReport | null => {
    return sessionRef.current?.getDiagnosticReport() || null;
  }, []);

  const recordDiagnostic = useCallback(
    (
      type: AudioDiagnosticEventType,
      category: AudioDiagnosticCategory,
      severity: AudioDiagnosticSeverity,
      detail: string
    ) => {
      sessionRef.current?.recordDiagnostic(type, category, severity, detail);
    },
    []
  );

  const registerVoiceEl = useCallback((peerId: string, el: HTMLAudioElement | null) => {
    if (el) audioElsMapRef.current.set(peerId, el);
    else audioElsMapRef.current.delete(peerId);
  }, []);

  const registerMediaEl = useCallback((peerId: string, el: HTMLAudioElement | null) => {
    if (el) mediaAudioElsMapRef.current.set(peerId, el);
    else mediaAudioElsMapRef.current.delete(peerId);
  }, []);

  const handleVoicePlaybackStart = useCallback((peerId: string) => {
    sessionRef.current?.recordDiagnostic(
      'remote_playback_started',
      'playback',
      'info',
      `Remote speaker playback started (${peerId.slice(0, 8)})`
    );
  }, []);

  const handleMediaPlayingState = useCallback(
    (peerId: string, stream: MediaStream, playing: boolean) => {
      if (playing) {
        sessionRef.current?.attachFallbackMediaOutput(peerId, null);
        sessionRef.current?.setMediaElementPlaying(peerId, true);
      } else {
        sessionRef.current?.setMediaElementPlaying(peerId, false);
        sessionRef.current?.attachFallbackMediaOutput(peerId, stream);
      }
    },
    []
  );

  // Remote voices keep playing while browsing elsewhere in DeutschFlow.
  // Each peer uses an isolated memoized <audio> component so presence ticks NEVER reset srcObject or playback.
  const audioEls = useMemo(() => {
    if (!active) return null;
    return (
      <>
        {Object.entries(remoteVoiceStreams)
          .filter(([uid]) => uid && uid !== myUserId)
          .map(([uid, stream]) => (
            <RemoteVoiceAudioEl
              key={`voice-${uid}-${stream.id}`}
              peerId={uid}
              stream={stream}
              outputDeviceId={selectedOutputId}
              registerEl={registerVoiceEl}
              onBlocked={setAudioBlocked}
              onPlaybackStart={handleVoicePlaybackStart}
            />
          ))}
        {Object.entries(remoteMediaAudioStreams)
          .filter(([uid]) => uid !== myUserId)
          .map(([uid, mStream]) => (
            <RemoteMediaAudioEl
              key={`media-${uid}-${mStream.id}`}
              peerId={uid}
              stream={mStream}
              outputDeviceId={selectedOutputId}
              registerEl={registerMediaEl}
              onBlocked={setAudioBlocked}
              onPlayingState={handleMediaPlayingState}
            />
          ))}
      </>
    );
  }, [
    active,
    remoteVoiceStreams,
    remoteMediaAudioStreams,
    myUserId,
    selectedOutputId,
    registerVoiceEl,
    registerMediaEl,
    handleVoicePlaybackStart,
    handleMediaPlayingState,
  ]);

  const canModerate = myRole === 'host' || myIsModerator;
  const remoteScreenStream =
    activeScreenShare && activeScreenShare.sharerUserId !== myUserId
      ? remoteScreenStreams[activeScreenShare.sharerUserId] || null
      : null;

  const recordingConsentNeeded = Boolean(
    recordingState &&
      (recordingState.status === 'consent_pending' ||
        recordingState.status === 'recording' ||
        recordingState.status === 'paused') &&
      myUserId &&
      (recordingState.consents[myUserId] || 'pending') === 'pending' &&
      recordingState.hostUserId !== myUserId
  );

  const value: LiveRoomContextValue = useMemo(
    () => ({
      active,
      entering,
      connState,
      closed,
      myUserId,
      myRole,
      myIsModerator,
      canModerate,
      participants,
      queue,
      chat,
      unreadChatCount,
      clearUnreadChat,
      micState,
      micError,
      micMutedPeers,
      requestState:
        myRole === 'listener' ? (queue.some((q) => q.userId === myUserId) ? 'pending' : 'idle') : 'stage',
      stageWelcome,
      declineToast,
      peerFailToast,
      muteReqToast,
      audioBlocked,
      enableAudioPlayback,
      resyncAudio,
      activeScreenShare,
      localScreenStream,
      remoteScreenStream,
      screenFrame,
      screenShareApproved,
      screenRequestState,
      screenShareLocked,
      screenRequests,
      screenPermissionToast,
      clearScreenPermissionToast,
      requestScreenShare,
      cancelScreenShareRequest,
      decideScreenShare,
      startNativeScreenShare,
      screenCaptureCaps,
      nativeScreenCaps,
      deviceCapabilitySnapshot,
      hasPresentationAudio,
      startCustomScreenStream,
      setMediaAudioTrack,
      pushMediaAudioFrame,
      stageResyncSignal,
      nudgeStage: () => {
        sessionRef.current?.nudgeStage();
      },
      getScreenFrameAgeMs: () =>
        screenFrameAtRef.current ? Date.now() - screenFrameAtRef.current : Number.MAX_SAFE_INTEGER,
      pushScreenFrame,
      newsState,
      sendNewsState,
      mediaState,
      sendMediaState,
      stopScreenShare,
      hostForceStopScreenShare,
      cameraState,
      cameraError,
      localCameraStream,
      remoteCameraStreams,
      cameraEnabledPeers,
      cameraFacing,
      videoDevices,
      selectedCameraId,
      cameraLocked,
      cameraAllLocked,
      lockedCameraUserIds,
      incomingCameraInvite,
      cameraInviteSentToast,
      cameraInviteResultToast,
      cameraModerationToast,
      toggleCamera,
      switchCameraFacing,
      selectCameraDevice,
      refreshVideoDevices,
      inviteCamera,
      respondCameraInviteAction,
      hostStopCamera,
      hostToggleCameraLock,
      recordingState,
      recordingDurationSec,
      recordingUploadBytes,
      recordingConsentNeeded,
      recordingError,
      startRecording,
      beginRecordingNow,
      respondRecordingConsent,
      pauseRecording,
      resumeRecording,
      stopRecording,
      vocab,
      dictSaved,
      lastInvitation,
      incomingStageInvite,
      stageInviteSentToast,
      stageInviteResultToast,
      roomViewOpen,
      setAudiencePersona,
      seatOccupancy,
      mySeatId,
      claimSeat,
      releaseSeat,
      joinRoom,
      setRoomViewOpen,
      leaveRoom,
      dismissClosed,
      clearLastInvitation,
      toggleMic,
      requestToSpeak,
      cancelRequest,
      respondStageInvite,
      stepDownToListener,
      sendChat,
      hostPromote,
      hostDemote,
      hostToggleModerator,
      hostRemove,
      hostMute,
      hostEnd,
      updateRoomSettings,
      decideRequest,
      addVocab,
      saveVocabToDictionary,
      saveAllVocabToDictionary,
      localLevel,
      audioDevices,
      selectedInputId,
      selectedOutputId,
      audioRouteKind,
      networkStats,
      presentationBudget,
      refreshAudioDevices,
      setInputDevice,
      setOutputDevice,
      getDiagnosticReport,
      recordDiagnostic,
    }),
    [
      active,
      entering,
      connState,
      closed,
      myUserId,
      myRole,
      myIsModerator,
      canModerate,
      participants,
      queue,
      chat,
      unreadChatCount,
      clearUnreadChat,
      micState,
      micError,
      micMutedPeers,
      stageWelcome,
      declineToast,
      peerFailToast,
      muteReqToast,
      audioBlocked,
      enableAudioPlayback,
      resyncAudio,
      activeScreenShare,
      localScreenStream,
      remoteScreenStream,
      screenFrame,
      screenShareApproved,
      screenRequestState,
      screenShareLocked,
      screenRequests,
      screenPermissionToast,
      clearScreenPermissionToast,
      requestScreenShare,
      cancelScreenShareRequest,
      decideScreenShare,
      startNativeScreenShare,
      screenCaptureCaps,
      nativeScreenCaps,
      deviceCapabilitySnapshot,
      hasPresentationAudio,
      startCustomScreenStream,
      setMediaAudioTrack,
      pushMediaAudioFrame,
      pushScreenFrame,
      newsState,
      sendNewsState,
      mediaState,
      sendMediaState,
      stopScreenShare,
      hostForceStopScreenShare,
      cameraState,
      cameraError,
      localCameraStream,
      remoteCameraStreams,
      cameraEnabledPeers,
      cameraFacing,
      videoDevices,
      selectedCameraId,
      cameraLocked,
      cameraAllLocked,
      lockedCameraUserIds,
      incomingCameraInvite,
      cameraInviteSentToast,
      cameraInviteResultToast,
      cameraModerationToast,
      toggleCamera,
      switchCameraFacing,
      selectCameraDevice,
      refreshVideoDevices,
      inviteCamera,
      respondCameraInviteAction,
      hostStopCamera,
      hostToggleCameraLock,
      recordingState,
      recordingDurationSec,
      recordingUploadBytes,
      recordingConsentNeeded,
      recordingError,
      startRecording,
      beginRecordingNow,
      respondRecordingConsent,
      pauseRecording,
      resumeRecording,
      stopRecording,
      vocab,
      dictSaved,
      lastInvitation,
      incomingStageInvite,
      stageInviteSentToast,
      stageInviteResultToast,
      roomViewOpen,
      joinRoom,
      leaveRoom,
      dismissClosed,
      clearLastInvitation,
      toggleMic,
      requestToSpeak,
      cancelRequest,
      respondStageInvite,
      stepDownToListener,
      sendChat,
      hostPromote,
      hostDemote,
      hostToggleModerator,
      hostRemove,
      hostMute,
      hostEnd,
      updateRoomSettings,
      decideRequest,
      addVocab,
      saveVocabToDictionary,
      saveAllVocabToDictionary,
      localLevel,
      audioDevices,
      selectedInputId,
      selectedOutputId,
      audioRouteKind,
      networkStats,
      presentationBudget,
      refreshAudioDevices,
      setInputDevice,
      setOutputDevice,
      getDiagnosticReport,
      recordDiagnostic,
      setAudiencePersona,
      seatOccupancy,
      mySeatId,
      claimSeat,
      releaseSeat,
    ]
  );

  return (
    <Ctx.Provider value={value}>
      {children}
      {audioEls}
      {/* Floating mini-bar when user browses away from an active live room */}
      {active && !roomViewOpen && !closed ? (
        <div className="fixed bottom-[76px] inset-x-3 z-[70] mx-auto max-w-md">
          <div className="flex items-center gap-2.5 rounded-2xl bg-gradient-to-br from-[#062924] to-[#0D4A42] text-white shadow-2xl border border-[#C8962E]/40 px-3.5 py-2.5">
            <span className="relative flex h-2.5 w-2.5 shrink-0">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#3EF2DF] opacity-60" />
              <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-[#3EF2DF]" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[10px] font-bold uppercase tracking-wider text-[#F3CF68]">{t.inRoom}</span>
              <span className="block text-xs font-bold truncate">{active.room.title}</span>
            </span>
            {myRole !== 'listener' ? (
              <button
                type="button"
                onClick={() => void toggleMic()}
                title="mic"
                className={`w-9 h-9 rounded-full flex items-center justify-center ${
                  micState === 'on' ? 'bg-[#3EF2DF] text-[#041B18]' : 'bg-white/10 text-white'
                }`}
              >
                {micState === 'on' ? <Mic className="w-4 h-4" /> : <MicOff className="w-4 h-4" />}
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => {
                setRoomViewOpen(true);
                onReturnToRoom?.();
              }}
              className="rounded-xl bg-gradient-to-br from-[#F3CF68] to-[#C8962E] text-[#041B18] px-3 py-2 text-[11px] font-bold"
            >
              {t.back}
            </button>
            <button
              type="button"
              onClick={() => void leaveRoom()}
              title={t.leaveBar}
              className="w-9 h-9 rounded-full bg-red-600 text-white flex items-center justify-center"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      ) : null}
      {entering ? (
        <div className="fixed inset-0 z-[80] bg-[#041B18]/70 flex items-center justify-center">
          <Loader2 className="w-9 h-9 text-[#F3CF68] animate-spin" />
        </div>
      ) : null}
      {active && connState === 'reconnecting' && roomViewOpen && !closed ? (
        <div className="fixed top-3 inset-x-3 z-[80] mx-auto max-w-sm">
          <div className="flex items-center justify-center gap-2 rounded-xl bg-amber-400/95 text-amber-950 px-3 py-2 text-xs font-bold shadow-lg">
            <Loader2 className="w-4 h-4 animate-spin" /> {t.reconnect}
          </div>
        </div>
      ) : null}
    </Ctx.Provider>
  );
};
