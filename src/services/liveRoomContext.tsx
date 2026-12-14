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
import { RoomMeetingRecorder } from './roomRecorder';
import {
  LiveAudioSession,
  type ActiveScreenShare,
  type LiveAudioConnectionState,
  type LivePeerInfo,
  type ScreenShareRequest,
  type SpeakingQueueItem,
} from './liveAudioClient';
import {
  enumerateAudioDevices,
  isOutputSelectionSupported,
  type AudioDevicesSnapshot,
} from './audioDeviceManager';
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
  cancelSpeakingRequest,
  changeParticipantRole,
  decideSpeakingRequest,
  endLiveRoom,
  fetchRoomVocab,
  inviteListenerToStage,
  joinLiveRoom,
  leaveLiveRoom,
  respondToStageInvite,
  stepDownFromStage,
  stopRoomScreenShareApi,
  toggleModerator,
  updateLiveRoom,
  type LiveRoom,
  type SharedVocabItem,
  type StageInviteInfo,
  uploadRoomRecording,
} from './liveCommunityApi'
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
  kind: 'approved' | 'declined' | 'locked' | 'revoked' | 'stopped';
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
  // --- Expansion §3/§4 camera ---
  cameraOn: boolean;
  cameraFacing: 'user' | 'environment';
  localCameraStream: MediaStream | null;
  remoteCameraStreams: Record<string, MediaStream>;
  cameraError: string;
  cameraLocked: boolean;
  cameraLockedUsers: string[];
  cameraInvite: { by: string; byName: string; roomName: string } | null;
  cameraInviteNotice: string;
  micInvite: { by: string; byName: string } | null;
  micNotice: string;
  hostMicForceMute: (userId: string) => void;
  hostMicInvite: (userId: string) => void;
  answerMicInvite: (accepted: boolean) => void;
  dismissMicInvite: () => void;
  cameraSwitching: boolean;
  toggleCamera: (facing?: 'user' | 'environment') => Promise<void>;
  switchCameraFacing: () => Promise<void>;
  hostCameraInvite: (userId: string) => void;
  hostCameraLock: (userId: string | null, locked: boolean, lockRoom?: boolean) => void;
  answerCameraInvite: (accepted: boolean) => void;
  dismissCameraInvite: () => void;
  // --- Expansion §6 recording ---
  recording: { active: boolean; paused: boolean; startedBy: string; startedByName: string; startedAt: number } | null;
  recordingElapsed: number;
  recordingBusy: boolean;
  recordingNotice: string;
  recordingConsentNeeded: boolean;
  recordingAcked: boolean;
  startRecording: () => void;
  stopRecording: () => Promise<void>;
  pauseRecording: () => void;
  resumeRecording: () => void;
  ackRecordingConsent: () => void;
  dismissRecordingNotice: () => void;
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
  startNativeScreenShare: (title?: string) => Promise<{ ok: boolean; reason?: 'unsupported' | 'denied' | 'unauthorized' }>;
  startCustomScreenStream: (
    stream: MediaStream,
    opts: { mode: 'screen' | 'file'; title: string; sendSnapshots?: boolean }
  ) => Promise<boolean>;
  setMediaAudioTrack: (track: MediaStreamTrack | null) => Promise<void>;
  pushMediaAudioFrame: (ch0: Float32Array, ch1: Float32Array | null, sampleRate: number) => void;
  pushScreenFrame: (dataUrl: string, label?: string) => void;
  stopScreenShare: () => void;
  hostForceStopScreenShare: (targetUserId?: string, lockRoom?: boolean) => void;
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
  // --- Expansion §3/§4/§6 state ---
  const [localCameraStream, setLocalCameraStream] = useState<MediaStream | null>(null);
  const [cameraFacing, setCameraFacing] = useState<'user' | 'environment'>('user');
  const [cameraError, setCameraError] = useState('');
  const [cameraSwitching, setCameraSwitching] = useState(false);
  const [cameraLocked, setCameraLocked] = useState(false);
  const [cameraLockedUsers, setCameraLockedUsers] = useState<string[]>([]);
  const [cameraInvite, setCameraInvite] = useState<{ by: string; byName: string; roomName: string } | null>(null);
  const [micInvite, setMicInvite] = useState<{ by: string; byName: string } | null>(null);
  const [micNotice, setMicNotice] = useState('');
  const [cameraInviteNotice, setCameraInviteNotice] = useState('');
  const [recording, setRecording] = useState<{ active: boolean; paused: boolean; startedBy: string; startedByName: string; startedAt: number } | null>(null);
  const [recordingElapsed, setRecordingElapsed] = useState(0);
  const [recordingBusy, setRecordingBusy] = useState(false);
  const [recordingNotice, setRecordingNotice] = useState('');
  const [recordingConsentNeeded, setRecordingConsentNeeded] = useState(false);
  const [recordingAcked, setRecordingAcked] = useState(false);
  const recorderRef = useRef<RoomMeetingRecorder | null>(null);
  const cameraFacingRef = useRef<'user' | 'environment'>('user');
  const recordingStateRef = useRef<{ active: boolean; paused: boolean; startedBy: string; startedByName: string; startedAt: number } | null>(null);
  const localScreenStreamRef = useRef<MediaStream | null>(null);
  const recordingTimerRef = useRef<number | null>(null);
  const [remoteCameraStreams, setRemoteCameraStreams] = useState<Record<string, MediaStream>>({});

  useEffect(() => {
    cameraFacingRef.current = cameraFacing;
  }, [cameraFacing]);
  useEffect(() => {
    recordingStateRef.current = recording;
    if (!recording && recordingTimerRef.current !== null) {
      window.clearInterval(recordingTimerRef.current);
      recordingTimerRef.current = null;
    }
  }, [recording]);
  useEffect(() => {
    localScreenStreamRef.current = localScreenStream;
  }, [localScreenStream]);
  useEffect(() => {
    participantsRef.current = participants;
  }, [participants]);
  const [remoteScreenStreams, setRemoteScreenStreams] = useState<Record<string, MediaStream>>({});
  const [remoteMediaAudioStreams, setRemoteMediaAudioStreams] = useState<Record<string, MediaStream>>({});
  const [screenFrame, setScreenFrame] = useState<ScreenFrameState | null>(null);
  const [screenShareApproved, setScreenShareApproved] = useState(false);
  const [screenRequestState, setScreenRequestState] = useState<'idle' | 'pending'>('idle');
  const [screenShareLocked, setScreenShareLocked] = useState(false);
  const [screenRequests, setScreenRequests] = useState<ScreenShareRequest[]>([]);
  const [screenPermissionToast, setScreenPermissionToast] = useState<ScreenPermissionToast>(null);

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

  const resetScreenState = useCallback(() => {
    updateActiveScreenShare(null);
    setLocalScreenStream(null);
    setRemoteVoiceStreams({});
    setRemoteScreenStreams({});
    setRemoteMediaAudioStreams({});
    setScreenFrame(null);
    setScreenShareApproved(false);
    setScreenRequestState('idle');
    setScreenShareLocked(false);
    setScreenRequests([]);
    showScreenToast(null);
  }, [showScreenToast, updateActiveScreenShare]);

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
      onJoined: ({ you, participants: ps, queue: q, recentChat, screenShare, screenShareLocked: locked, screenRequests: reqs }) => {
        setMyUserId(you.userId);
        setMyRole(you.role);
        myRoleRef.current = you.role;
        setMyIsModerator(you.role === 'host' || Boolean(you.isModerator));
        setScreenShareApproved(you.role === 'host' || Boolean(you.screenShareApproved));
        updateActiveScreenShare(screenShare || null);
        setScreenShareLocked(Boolean(locked));
        setScreenRequests(Array.isArray(reqs) ? reqs : []);
        setScreenRequestState('idle');
        setLocalScreenStream(null);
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
        setMicMutedPeers((prev) => {
          const next = { ...prev };
          for (const p of ps) {
            if (typeof p.micMuted === 'boolean') next[p.userId] = p.micMuted;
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
          return next;
        });
      },
      onDevicesChanged: (snap) => {
        setAudioDevices(snap);
        setAudioRouteKind(snap.detectedRoute);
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
      onPeerCameraStream: (userId, stream) => {
        setRemoteCameraStreams((prev) => {
          const next = { ...prev };
          if (stream) next[userId] = stream;
          else delete next[userId];
          return next;
        });
      },
      onCameraBlocked: (reason) => {
        setLocalCameraStream(null);
        setCameraError(reason === 'locked' ? 'قُفلّت الكاميرا بواسطة المضيف' : 'تعذر نشر الكاميرا');
        window.setTimeout(() => setCameraError(''), 6000);
      },
      onCameraLockState: ({ locked, lockRoom, targetUserId }) => {
        if (lockRoom) {
          setCameraLocked(locked);
          if (locked) setLocalCameraStream(null);
        }
        if (targetUserId) {
          setCameraLockedUsers((prev) => (locked ? [...new Set([...prev, targetUserId])] : prev.filter((u) => u !== targetUserId)));
        }
      },
      onCameraInvite: (info) => {
        setCameraInvite(info);
      },
      onMicForceMuted: (byName) => {
        setMicState('off');
        setMicNotice(`أطفأ ${byName || 'المشرف'} الميكروفون`);
        window.setTimeout(() => setMicNotice(''), 6000);
      },
      onMicInvite: (info) => {
        setMicInvite(info);
      },
      onMicInviteSent: () => {
        setMicNotice('أُرسل طلب فتح الميكروفون');
        window.setTimeout(() => setMicNotice(''), 4000);
      },
      onMicInviteResult: ({ targetName, result }) => {
        if (result === 'accepted') setMicNotice(`${targetName || 'الطرف الآخر'} فتح الميكروفون 🎙️`);
        else if (result === 'declined') setMicNotice(`${targetName || 'الطرف الآخر'} فضّل البقاء مكتومًا الآن`);
        else if (result === 'cooldown') setMicNotice('انتظر قليلاً قبل تكرار الطلب');
        window.setTimeout(() => setMicNotice(''), 5000);
      },
      onCameraInviteSent: () => {
        setCameraInviteNotice('أُرسلت دعوة الكاميرا');
        window.setTimeout(() => setCameraInviteNotice(''), 4000);
      },
      onCameraInviteResult: ({ targetName, result }) => {
        if (result === 'accepted') setCameraInviteNotice(`${targetName || 'الطرف الآخر'} قبل دعوة الكاميرا 🎉`);
        else if (result === 'declined') setCameraInviteNotice(`${targetName || 'الطرف الآخر'} اعتذر عن الكاميرا الآن`);
        else if (result === 'cooldown') setCameraInviteNotice('انتظر قليلاً قبل دعوة نفس الطرف مجدداً');
        window.setTimeout(() => setCameraInviteNotice(''), 5000);
      },
      onRoomMediaState: ({ cameras, cameraLockedUsers: lockedUsers, cameraLocked: roomLocked, recording: rec }) => {
        if (rec?.active) {
          setRecording(rec);
          setRecordingConsentNeeded(true);
          setRecordingAcked(false);
        }
        setCameraLocked(roomLocked);
        setCameraLockedUsers(lockedUsers);
      },
      onRecordingState: ({ recording: rec, stoppedBy }) => {
        if (rec?.active) {
          setRecording(rec);
          if (rec.startedBy !== myUserIdOf()) {
            setRecordingConsentNeeded(true);
            setRecordingAcked(false);
          }
        } else {
          setRecording(null);
          setRecordingConsentNeeded(false);
          if (stoppedBy) setRecordingNotice('أوقف المضيف التسجيل');
          window.setTimeout(() => setRecordingNotice(''), 5000);
        }
      },
      onScreenShareState: ({ share, locked, stoppedByHost, stoppedUserId }) => {
        updateActiveScreenShare(share);
        setScreenShareLocked(locked);
        if (!share) {
          setScreenFrame(null);
          setRemoteScreenStreams({});
          setRemoteMediaAudioStreams({});
          setLocalScreenStream(null);
        }
        if (stoppedByHost && stoppedUserId && stoppedUserId === myUserIdOf()) {
          setLocalScreenStream(null);
        }
      },
      onScreenSharePermission: ({ approved, reason, by }) => {
        const isAllowed = myRoleRef.current === 'host' || approved;
        setScreenShareApproved(isAllowed);
        setScreenRequestState('idle');
        if (!approved) {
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
      onScreenFrame: (frame) => {
        const cur = activeScreenShareRef.current;
        if (!cur || cur.sharerUserId !== frame.from) return;
        setScreenFrame(frame);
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
  }, [finishSession, resetScreenState, scheduleRejoin, showScreenToast, t.noMicDev, t.noMicPerm, t.noMicUnavail]);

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
      const ok = await s.startScreenStream(stream, opts);
      if (!ok) return false;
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
    async (title?: string): Promise<{ ok: boolean; reason?: 'unsupported' | 'denied' | 'unauthorized' }> => {
      const s = sessionRef.current;
      if (!s || !s.isScreenApproved) {
        return { ok: false, reason: 'unauthorized' };
      }
      if (
        typeof navigator === 'undefined' ||
        !navigator.mediaDevices ||
        typeof navigator.mediaDevices.getDisplayMedia !== 'function'
      ) {
        return { ok: false, reason: 'unsupported' };
      }
      try {
        const stream = await navigator.mediaDevices.getDisplayMedia({
          video: {
            frameRate: { ideal: 20, max: 30 },
            width: { ideal: 1280, max: 1920 },
            height: { ideal: 720, max: 1080 },
          },
          audio: true,
        });
        const label =
          (title || '').trim() ||
          stream.getVideoTracks()[0]?.label ||
          activeRef.current?.room.title ||
          'Screen';
        const ok = await startCustomScreenStream(stream, {
          mode: 'screen',
          title: label,
          sendSnapshots: true,
        });
        return ok ? { ok: true } : { ok: false, reason: 'unauthorized' };
      } catch {
        return { ok: false, reason: 'denied' };
      }
    },
    [startCustomScreenStream]
  );

  // ------------------------------------------------------------------
  // Camera actions (§3/§4) — real getUserMedia publication.
  // ------------------------------------------------------------------
  const acquireCamera = useCallback(async (facing: 'user' | 'environment'): Promise<{ stream: MediaStream } | { error: string }> => {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      return { error: 'unsupported' };
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: facing === 'environment' ? { ideal: 'environment' } : { ideal: 'user' }, width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 15 } },
        audio: false, // audio stays on the existing microphone pipeline (§10)
      });
      return { stream };
    } catch (err) {
      const name = err instanceof DOMException ? err.name : '';
      if (name === 'NotAllowedError' || name === 'SecurityError') return { error: 'permission' };
      if (name === 'NotFoundError' || name === 'OverconstrainedError') return { error: 'no-device' };
      if (name === 'NotReadableError') return { error: 'in-use' };
      return { error: 'unavailable' };
    }
  }, []);

  const CAMERA_ERRORS: Record<string, string> = {
    unsupported: 'متصفحك لا يدعم الكاميرا (أو السياق غير آمن).',
    permission: 'رُفض إذن الكاميرا — فعّله من إعدادات المتصفح.',
    'no-device': 'لا توجد كاميرا متاحة على هذا الجهاز.',
    'in-use': 'الكاميرا مستخدمة بواسطة تطبيق آخر.',
    unavailable: 'الكاميرا غير متاحة الآن.',
  };

  const toggleCamera = useCallback(async (facing?: 'user' | 'environment') => {
    const session = sessionRef.current;
    if (!session) return;
    if (session.isCameraOn) {
      await session.stopCameraStream();
      setLocalCameraStream(null);
      setCameraError('');
      return;
    }
    setCameraError('');
    const want = facing || cameraFacingRef.current;
    const res = await acquireCamera(want);
    if ('error' in res) {
      setCameraError(CAMERA_ERRORS[res.error] || 'تعذر تشغيل الكاميرا.');
      window.setTimeout(() => setCameraError(''), 7000);
      return;
    }
    const ok = await session.startCameraStream(res.stream, want);
    if (ok) {
      setLocalCameraStream(res.stream);
      setCameraFacing(want);
      setCameraError('');
    } else {
      res.stream.getTracks().forEach((t) => t.stop());
      setCameraError('تعذر نشر الكاميرا — قد تكون مقفلة بواسطة المضيف.');
      window.setTimeout(() => setCameraError(''), 7000);
    }
  }, [acquireCamera]);

  const switchCameraFacing = useCallback(async () => {
    const session = sessionRef.current;
    if (!session || !session.isCameraOn || cameraSwitching) return;
    const nextFacing = cameraFacingRef.current === 'user' ? 'environment' : 'user';
    setCameraSwitching(true);
    try {
      const res = await acquireCamera(nextFacing);
      if ('error' in res) {
        setCameraError(CAMERA_ERRORS[res.error] || 'لا توجد كاميرا أخرى على هذا الجهاز.');
        window.setTimeout(() => setCameraError(''), 6000);
        return;
      }
      const ok = await session.switchCameraStream(res.stream, nextFacing);
      if (ok) {
        setLocalCameraStream(res.stream);
        setCameraFacing(nextFacing);
      } else {
        res.stream.getTracks().forEach((t) => t.stop());
      }
    } finally {
      setCameraSwitching(false);
    }
  }, [acquireCamera, cameraSwitching]);

  const hostCameraInvite = useCallback((userId: string) => {
    sessionRef.current?.hostCameraInvite(userId);
  }, []);

  const hostCameraLock = useCallback((userId: string | null, locked: boolean, lockRoom = false) => {
    sessionRef.current?.hostCameraLock(userId, locked, lockRoom);
    if (lockRoom) setCameraLocked(locked);
    if (userId) {
      setCameraLockedUsers((prev) => (locked ? [...new Set([...prev, userId])] : prev.filter((u) => u !== userId)));
    }
  }, []);

  const answerCameraInvite = useCallback((accepted: boolean) => {
    sessionRef.current?.cameraInviteAnswer(accepted ? 'accepted' : 'declined');
    setCameraInvite(null);
    // §4 Zoom parity: accepting the host's invitation opens the camera RIGHT
    // here — the accept click is the user gesture that authorizes getUserMedia.
    if (accepted) void toggleCamera();
  }, [toggleCamera]);

  const hostMicForceMute = useCallback((userId: string) => {
    sessionRef.current?.hostMicForceMute(userId);
  }, []);

  const hostMicInvite = useCallback((userId: string) => {
    sessionRef.current?.hostMicInvite(userId);
  }, []);

  const dismissCameraInvite = useCallback(() => setCameraInvite(null), []);

  // ------------------------------------------------------------------
  // Recording actions (§6) — consent-gated, moderator-authorized.
  // ------------------------------------------------------------------
  const startRecording = useCallback(() => {
    const session = sessionRef.current;
    if (!session || recording) return;
    const rec = new RoomMeetingRecorder();
    const res = rec.start({
      getTiles: () => {
        const tiles: Array<{ userId: string; name: string; stream: MediaStream | null; isLocal: boolean }> = [];
        const me = sessionRef.current?.myId || '';
        const cam = session.getLocalCameraStream();
        if (cam) tiles.push({ userId: me, name: 'أنا', stream: cam, isLocal: true });
        const screen = localScreenStreamRef.current;
        if (screen) tiles.push({ userId: `${me}-screen`, name: 'العرض المشارك', stream: screen, isLocal: true });
        for (const pr of participantsRef.current) {
          tiles.push({ userId: pr.userId, name: pr.name, stream: session.getRemoteCameraStream(pr.userId) || session.getRemoteScreenStream(pr.userId), isLocal: false });
        }
        if (tiles.length === 0) tiles.push({ userId: me, name: 'أنا', stream: null, isLocal: true });
        return tiles;
      },
      getLocalAudio: () => session.localVoiceStream() || null,
      getRemoteAudio: () => participantsRef.current.map((pr) => ({ userId: pr.userId, stream: session.getRemoteStream(pr.userId) })),
      labelsRtl: true,
    });
    if (!res.ok) {
      setRecordingNotice(res.reason === 'recorder-unsupported' || res.reason === 'codec-unsupported'
        ? 'متصفحك لا يدعم تسجيل الاجتماع.'
        : 'تعذر بدء التسجيل.');
      window.setTimeout(() => setRecordingNotice(''), 6000);
      return;
    }
    recorderRef.current = rec;
    sessionRef.current?.recordingAction('start');
    setRecordingConsentNeeded(true);
    setRecordingAcked(true);
    recordingTimerRef.current = window.setInterval(() => {
      if (recordingStateRef.current) {
        setRecordingElapsed(Math.max(0, Math.floor((Date.now() - recordingStateRef.current.startedAt) / 1000)));
      }
    }, 1000);
  }, [recording]);

  const stopRecording = useCallback(async () => {
    const rec = recorderRef.current;
    const act = activeRef.current;
    sessionRef.current?.recordingAction('stop');
    if (recordingTimerRef.current !== null) {
      window.clearInterval(recordingTimerRef.current);
      recordingTimerRef.current = null;
    }
    setRecording(null);
    setRecordingConsentNeeded(false);
    if (!rec || !act) return;
    setRecordingBusy(true);
    try {
      const { blob, durationSeconds, participants } = await rec.stop();
      if (blob.size > 0) {
        await uploadRoomRecording(act.room.id, {
          blob,
          durationSeconds,
          participants,
          title: act.room.title,
        });
        setRecordingNotice('حُفظ التسجيل ✓ — تجده في «تسجيلات الغرف»');
      } else {
        setRecordingNotice('انتهى التسجيل بلا محتوى قابل للحفظ.');
      }
    } catch (err) {
      setRecordingNotice(err instanceof Error && err.message ? `تعذر حفظ التسجيل: ${err.message}` : 'تعذر حفظ التسجيل.');
    } finally {
      setRecordingBusy(false);
      recorderRef.current = null;
      window.setTimeout(() => setRecordingNotice(''), 8000);
    }
  }, []);

  const pauseRecording = useCallback(() => {
    recorderRef.current?.pause();
    sessionRef.current?.recordingAction('pause');
  }, []);

  const resumeRecording = useCallback(() => {
    recorderRef.current?.resume();
    sessionRef.current?.recordingAction('resume');
  }, []);

  const ackRecordingConsent = useCallback(() => {
    setRecordingAcked(true);
    setRecordingConsentNeeded(false);
    sessionRef.current?.recordingConsentAck();
  }, []);

  const dismissRecordingNotice = useCallback(() => setRecordingNotice(''), []);

  const setMediaAudioTrack = useCallback(async (track: MediaStreamTrack | null) => {
    await sessionRef.current?.setMediaAudioTrack(track);
  }, []);

  const pushMediaAudioFrame = useCallback(
    (ch0: Float32Array, ch1: Float32Array | null, sampleRate: number) => {
      sessionRef.current?.pushExternalMediaAudio(ch0, ch1, sampleRate);
    },
    []
  );

  const pushScreenFrame = useCallback((dataUrl: string, label?: string) => {
    sessionRef.current?.pushScreenFrame(dataUrl, label);
  }, []);

  const stopScreenShare = useCallback(() => {
    updateActiveScreenShare(null);
    setLocalScreenStream(null);
    setScreenFrame(null);
    setRemoteScreenStreams({});
    setRemoteMediaAudioStreams({});
    sessionRef.current?.stopScreenShare();
    const act = activeRef.current;
    if (act) {
      void stopRoomScreenShareApi(act.room.id).catch(() => undefined);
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
        if (cur?.sharerUserId === sessionRef.current?.myId) {
          sessionRef.current?.stopScreenShare();
        }
        updateActiveScreenShare(null);
        setLocalScreenStream(null);
        setScreenFrame(null);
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
        setLocalCameraStream(null);
        setCameraError('');
        setCameraLocked(false);
        setCameraLockedUsers([]);
        setCameraInvite(null);
        setCameraInviteNotice('');
        setMicInvite(null);
        setMicNotice('');
        setRecording(null);
        setRecordingConsentNeeded(false);
        setRecordingAcked(false);
        setRecordingElapsed(0);
        setRemoteCameraStreams({});
        setParticipants([]);
        setMicState('off');
        setMicError('');
        setAudioBlocked(false);
        setManualDictSaved({});
        setDeclineToast(false);
        setIncomingStageInvite(res.pendingStageInvite || null);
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
    },
    [finishSession, resetScreenState]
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
  }, [resetScreenState]);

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

  const answerMicInvite = useCallback((accepted: boolean) => {
    sessionRef.current?.micInviteAnswer(accepted ? 'accepted' : 'declined');
    setMicInvite(null);
    // Accepting opens the mic directly (the click is the user gesture).
    if (accepted) void toggleMic();
  }, [toggleMic]);

  const dismissMicInvite = useCallback(() => setMicInvite(null), []);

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
  }, [finishSession, resetScreenState]);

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
      cameraOn: Boolean(sessionRef.current?.isCameraOn) || Boolean(localCameraStream),
      cameraFacing,
      localCameraStream,
      remoteCameraStreams,
      cameraError,
      cameraLocked,
      cameraLockedUsers,
      cameraInvite,
      cameraInviteNotice,
      micInvite,
      micNotice,
      hostMicForceMute,
      hostMicInvite,
      answerMicInvite,
      dismissMicInvite,
      cameraSwitching,
      toggleCamera,
      switchCameraFacing,
      hostCameraInvite,
      hostCameraLock,
      answerCameraInvite,
      dismissCameraInvite,
      recording,
      recordingElapsed,
      recordingBusy,
      recordingNotice,
      recordingConsentNeeded,
      recordingAcked,
      startRecording,
      stopRecording,
      pauseRecording,
      resumeRecording,
      ackRecordingConsent,
      dismissRecordingNotice,
      startNativeScreenShare,
      startCustomScreenStream,
      setMediaAudioTrack,
      pushMediaAudioFrame,
      pushScreenFrame,
      stopScreenShare,
      hostForceStopScreenShare,
      vocab,
      dictSaved,
      lastInvitation,
      incomingStageInvite,
      stageInviteSentToast,
      stageInviteResultToast,
      roomViewOpen,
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
      startCustomScreenStream,
      setMediaAudioTrack,
      pushMediaAudioFrame,
      pushScreenFrame,
      stopScreenShare,
      hostForceStopScreenShare,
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
