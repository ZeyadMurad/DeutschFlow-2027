// DeutschFlow Live Community — HOISTED room-session provider (owner request §5:
// "الغرفة تبقى شغالة ما دمت لم تغادرها، والمستخدم يبقى داخلها أثناء التنقل").
//
// The audio engine + WebSocket + participants/chat/vocab state live HERE, at
// app level — NOT inside the community section. Navigating anywhere in the app
// keeps the room fully alive: audio keeps playing, the session stays connected,
// and a floating room bar (mockup §4 experience) offers Return / Mic / Leave.
// Leaving is an explicit action only (Leave button or room end/removal).
//
// The hidden <audio> elements are rendered by this provider — so remote voices
// keep playing even when the room stage is not on screen.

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
  type LiveAudioConnectionState,
  type LivePeerInfo,
} from './liveAudioClient';
import {
  addRoomVocab,
  cancelSpeakingRequest,
  changeParticipantRole,
  decideSpeakingRequest,
  endLiveRoom,
  fetchRoomVocab,
  joinLiveRoom,
  leaveLiveRoom,
  type LiveRoom,
  type SharedVocabItem,
} from './liveCommunityApi';
import { upsertLearnerVocabulary } from './api';
import type { UILanguage } from '../types/media';

export type RoomRequestState = 'idle' | 'pending' | 'stage';
export type RoomClosedInfo = { reason: string } | null;

export interface RoomChatMsg {
  from: string;
  name: string;
  text: string;
  at: string;
}

interface ActiveRoom {
  room: LiveRoom;
  joinedRole: 'host' | 'speaker' | 'listener';
}

interface LiveRoomContextValue {
  active: ActiveRoom | null;
  entering: boolean;
  connState: LiveAudioConnectionState;
  closed: RoomClosedInfo;
  myUserId: string;
  myRole: 'host' | 'speaker' | 'listener';
  participants: LivePeerInfo[];
  queue: Array<{ id: number; userId: string; name: string; note?: string }>;
  chat: RoomChatMsg[];
  micState: 'off' | 'on' | 'requesting' | 'error';
  micError: string;
  micMutedPeers: Record<string, boolean>;
  requestState: RoomRequestState;
  stageWelcome: boolean;
  declineToast: boolean;
  peerFailToast: boolean;
  muteReqToast: string;
  vocab: SharedVocabItem[];
  dictSaved: Record<number, string>;
  lastInvitation: { invitationId: string; from: string; senderId: string } | null;
  roomViewOpen: boolean;
  joinRoom: (roomId: string) => Promise<boolean>;
  setRoomViewOpen: (open: boolean) => void;
  leaveRoom: () => Promise<void>;
  dismissClosed: () => void;
  clearLastInvitation: () => void;
  toggleMic: () => Promise<void>;
  requestToSpeak: (note?: string) => void;
  cancelRequest: () => Promise<void>;
  sendChat: (text: string) => void;
  hostPromote: (userId: string) => Promise<void>;
  hostDemote: (userId: string) => Promise<void>;
  hostRemove: (userId: string) => void;
  hostMute: (userId: string) => void;
  hostEnd: () => Promise<void>;
  decideRequest: (requestId: number, decision: 'approved' | 'declined') => Promise<void>;
  addVocab: (item: { phrase: string; meaning?: string; article?: string; plural?: string; example?: string; note?: string }) => Promise<boolean>;
  saveVocabToDictionary: (item: SharedVocabItem) => Promise<'added' | 'merged' | 'error'>;
  localLevel: () => number;
}

const Ctx = createContext<LiveRoomContextValue | null>(null);

export function useLiveRoom(): LiveRoomContextValue {
  const v = useContext(Ctx);
  if (!v) throw new Error('useLiveRoom must be used inside LiveRoomProvider');
  return v;
}

const M = {
  ar: {
    inRoom: 'أنت الآن في غرفة', back: 'عودة للغرفة', leaveBar: 'مغادرة',
    inviteToast: 'دعوة تحدث جديدة من', reqSent: 'أُرسل طلبك — انتظر موافقة المضيف',
    stageWelcome: 'تمت دعوتك إلى المسرح! 🎤', declined: 'اعتذر المضيف عن طلبك الآن — يمكنك المحاولة لاحقاً.',
    reconnect: 'اتصال الغرفة ضعيف — إعادة الاتصال…', leftRoom: 'غادرت الغرفة.',
  },
  en: {
    inRoom: 'You are in', back: 'Return to room', leaveBar: 'Leave',
    inviteToast: 'New speaking invitation from', reqSent: 'Request sent — waiting for the host',
    stageWelcome: "You're invited to the stage! 🎤", declined: 'The host declined for now — you can ask again later.',
    reconnect: 'Room connection unstable — reconnecting…', leftRoom: 'You left the room.',
  },
  de: {
    inRoom: 'Du bist im Raum', back: 'Zurück zum Raum', leaveBar: 'Verlassen',
    inviteToast: 'Neue Sprecheinladung von', reqSent: 'Anfrage gesendet — warte auf den Gastgeber',
    stageWelcome: 'Du bist auf die Bühne eingeladen! 🎤', declined: 'Der Gastgeber hat abgelehnt — versuche es später erneut.',
    reconnect: 'Raumverbindung instabil — Neuverbindung…', leftRoom: 'Du hast den Raum verlassen.',
  },
} as const;

export const LiveRoomProvider: React.FC<{
  lang: UILanguage;
  children: React.ReactNode;
  /** App hook: surface the room stage again (navigate to the community tab). */
  onReturnToRoom?: () => void;
}> = ({ lang, children, onReturnToRoom }) => {
  const t = M[lang];
  const [active, setActive] = useState<ActiveRoom | null>(null);
  const [entering, setEntering] = useState(false);
  const [connState, setConnState] = useState<LiveAudioConnectionState>('idle');
  const [closed, setClosed] = useState<RoomClosedInfo>(null);
  const [myUserId, setMyUserId] = useState('');
  const [myRole, setMyRole] = useState<'host' | 'speaker' | 'listener'>('listener');
  const [participants, setParticipants] = useState<LivePeerInfo[]>([]);
  const [queue, setQueue] = useState<Array<{ id: number; userId: string; name: string; note?: string }>>([]);
  const [chat, setChat] = useState<RoomChatMsg[]>([]);
  const [micState, setMicState] = useState<'off' | 'on' | 'requesting' | 'error'>('off');
  const [micError, setMicError] = useState('');
  const [micMutedPeers, setMicMutedPeers] = useState<Record<string, boolean>>({});
  const [stageWelcome, setStageWelcome] = useState(false);
  const [declineToast, setDeclineToast] = useState(false);
  const [peerFailToast, setPeerFailToast] = useState(false);
  const [muteReqToast, setMuteReqToast] = useState('');
  const [vocab, setVocab] = useState<SharedVocabItem[]>([]);
  const [dictSaved, setDictSaved] = useState<Record<number, string>>({});
  const [lastInvitation, setLastInvitation] = useState<{ invitationId: string; from: string; senderId: string } | null>(null);
  const [roomViewOpen, setRoomViewOpen] = useState(false);
  const [audioTick, setAudioTick] = useState(0); // forces <audio> mounts when streams arrive

  const sessionRef = useRef<LiveAudioSession | null>(null);
  const activeRef = useRef<ActiveRoom | null>(null);
  const rejoinTimerRef = useRef<number | null>(null);
  const rejoinAttemptsRef = useRef(0);
  const wasPendingRef = useRef(false);
  const autoMicDoneRef = useRef(false);
  const myRoleRef = useRef<'host' | 'speaker' | 'listener'>('listener');

  // --- stable handler closures (session is built once per join) ------------
  const buildSession = useCallback((): LiveAudioSession => {
    return new LiveAudioSession({
      onJoined: ({ you, participants: ps, queue: q }) => {
        setMyUserId(you.userId);
        setMyRole(you.role);
        myRoleRef.current = you.role;
        setParticipants(ps);
        setQueue(q);
        rejoinAttemptsRef.current = 0;
        wasPendingRef.current = false;
        // Host (and pre-approved speakers) start with an open mic — the room
        // was created to speak. Listeners stay silent until promoted (§5).
        if (!autoMicDoneRef.current && you.role !== 'listener') {
          autoMicDoneRef.current = true;
          window.setTimeout(() => {
            void sessionRef.current?.enableMic().then((r) => {
              if (r.ok) setMicState('on');
              else setMicState('error');
            });
          }, 350);
        }
        setAudioTick((k) => k + 1);
      },
      onPresence: (ps) => {
        setParticipants(ps);
        setAudioTick((k) => k + 1);
      },
      onChat: (m) => setChat((prev) => [...prev.slice(-199), m]),
      onQueue: (items) => {
        const stillPending = items.some((q) => q.userId === myUserIdOf());
        const wasPending = wasPendingRef.current;
        wasPendingRef.current = stillPending;
        if (wasPending && !stillPending && myRoleRef.current === 'listener') {
          // my request vanished from the queue WITHOUT a role promotion → polite decline
          setDeclineToast(true);
          window.setTimeout(() => setDeclineToast(false), 6500);
        }
        setQueue(items);
      },
      onQueueUpdate: () => undefined,
      onRoleChange: (userId, role) => {
        if (userId === myUserIdOf() && role !== 'listener' && myRoleRef.current === 'listener') {
          // State 4 — the stage invitation (§5): a rewarding golden transition
          wasPendingRef.current = false;
          setStageWelcome(true);
          window.setTimeout(() => setStageWelcome(false), 4200);
          window.setTimeout(() => {
            void sessionRef.current?.enableMic().then((r) => {
              if (r.ok) setMicState('on');
              else setMicState('error');
            });
          }, 600);
        }
        if (userId === myUserIdOf()) {
          setMyRole(role);
          myRoleRef.current = role;
        }
        setParticipants((prev) => prev.map((p) => (p.userId === userId ? { ...p, role } : p)));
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
        setClosed({ reason: reason === 'removed' ? 'removed' : reason === 'replaced' ? 'replaced' : 'removed' });
        finishSession(false);
      },
      onRoomEnded: (reason) => {
        setClosed({ reason: reason === 'host_left' ? 'hostLeft' : 'hostEnded' });
        finishSession(false);
      },
      onHandRaised: () => undefined,
      onError: (m) => setMicError(m),
      onPeerAudio: () => {
        // Remote track arrived AFTER the last presence render (v1 silence bug)
        setAudioTick((k) => k + 1);
      },
      onPeerFailed: () => {
        setPeerFailToast(true);
        window.setTimeout(() => setPeerFailToast(false), 8000);
      },
      onPeerGone: () => setAudioTick((k) => k + 1),
      onConnectionState: (s) => {
        setConnState(s);
        if (s === 'reconnecting') scheduleRejoin();
        if (s === 'connected') {
          if (rejoinTimerRef.current) {
            window.clearTimeout(rejoinTimerRef.current);
            rejoinTimerRef.current = null;
          }
        }
      },
      onLiveInvitation: (info) => setLastInvitation(info),
      onLiveInvitationResult: () => undefined,
      onLiveClassSession: () => undefined,
    });

    function myUserIdOf(): string {
      return sessionRef.current?.myId || '';
    }
  }, []);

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

  /** Fresh join token + reconnect while the room is still active (§8 §). */
  const scheduleRejoin = useCallback(() => {
    if (rejoinTimerRef.current) return;
    rejoinTimerRef.current = window.setTimeout(async () => {
      rejoinTimerRef.current = null;
      const act = activeRef.current;
      const s = sessionRef.current;
      if (!act || !s || rejoinAttemptsRef.current >= 5) return;
      rejoinAttemptsRef.current += 1;
      try {
        const res = await joinLiveRoom(act.room.id);
        s.connect({ joinToken: res.joinToken, wsPath: res.wsPath, roomId: act.room.id });
      } catch {
        // room ended / kicked while offline — the overlay path will surface it
      }
    }, 2200);
  }, []);

  // --- actions -------------------------------------------------------------

  const joinRoom = useCallback(async (roomId: string): Promise<boolean> => {
    setEntering(true);
    try {
      // leaving any previous session first (server enforces one room per user)
      finishSession(true);
      const res = await joinLiveRoom(roomId);
      autoMicDoneRef.current = false;
      wasPendingRef.current = false;
      setActive({ room: res.room, joinedRole: res.role });
      activeRef.current = { room: res.room, joinedRole: res.role };
      setMyRole(res.role);
      myRoleRef.current = res.role;
      setClosed(null);
      setChat([]);
      setQueue([]);
      setParticipants([]);
      setMicState('off');
      setMicError('');
      setDictSaved({});
      setRoomViewOpen(true);
      void fetchRoomVocab(roomId).then((r) => setVocab(r.items)).catch(() => undefined);
      const session = buildSession();
      sessionRef.current = session;
      session.connect({ joinToken: res.joinToken, wsPath: res.wsPath, roomId });
      return true;
    } catch {
      return false;
    } finally {
      setEntering(false);
    }
  }, [buildSession, finishSession]);

  const leaveRoom = useCallback(async () => {
    const act = activeRef.current;
    finishSession(true);
    activeRef.current = null;
    setActive(null);
    setRoomViewOpen(false);
    setClosed(null);
    if (act) {
      try {
        await leaveLiveRoom(act.room.id);
      } catch {
        // best-effort — the socket goodbye already told the server
      }
    }
  }, [finishSession]);

  const dismissClosed = useCallback(() => {
    activeRef.current = null;
    setActive(null);
    setRoomViewOpen(false);
    setClosed(null);
  }, []);

  const toggleMic = useCallback(async () => {
    const s = sessionRef.current;
    if (!s) return;
    if (micState === 'on') {
      s.disableMic();
      setMicState('off');
      return;
    }
    setMicState('requesting');
    const r = await s.enableMic();
    setMicState(r.ok ? 'on' : 'error');
    if (!r.ok) {
      setMicError(r.reason === 'permission'
        ? 'رُفض إذن الميكروفون — فعّله من إعدادات المتصفح.'
        : r.reason === 'no-device' ? 'لا يوجد ميكروفون على هذا الجهاز.' : 'الميكروفون غير متاح الآن.');
    } else {
      setMicError('');
    }
  }, [micState]);

  const requestToSpeak = useCallback((note?: string) => {
    const s = sessionRef.current;
    if (!s || myRoleRef.current !== 'listener') return;
    s.raiseHand(note);
    wasPendingRef.current = true; // optimistic — the queue confirms it
  }, []);

  const cancelRequest = useCallback(async () => {
    const act = activeRef.current;
    if (!act) return;
    wasPendingRef.current = false;
    try {
      await cancelSpeakingRequest(act.room.id);
    } catch {
      // request may already be handled
    }
  }, []);

  const sendChat = useCallback((text: string) => {
    sessionRef.current?.sendChat(text);
  }, []);

  const hostPromote = useCallback(async (userId: string) => {
    const act = activeRef.current;
    if (!act) return;
    try {
      await changeParticipantRole(act.room.id, userId, 'speaker');
    } catch {
      // authorization failures surface via WS errors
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
    activeRef.current = null;
    setActive(null);
    setRoomViewOpen(false);
  }, [finishSession]);

  const decideRequest = useCallback(async (requestId: number, decision: 'approved' | 'declined') => {
    const act = activeRef.current;
    if (!act) return;
    try {
      await decideSpeakingRequest(act.room.id, requestId, decision);
    } catch {
      // already handled by another moderator
    }
  }, []);

  const addVocab = useCallback(async (item: { phrase: string; meaning?: string; article?: string; plural?: string; example?: string; note?: string }): Promise<boolean> => {
    const act = activeRef.current;
    if (!act) return false;
    try {
      const res = await addRoomVocab(act.room.id, item);
      if (res.item) {
        setVocab((prev) => [{ ...res.item!, creator: '' }, ...prev.filter((v) => v.id !== res.item!.id)]);
        return true;
      }
      return false;
    } catch {
      return false;
    }
  }, []);

  const saveVocabToDictionary = useCallback(async (item: SharedVocabItem): Promise<'added' | 'merged' | 'error'> => {
    try {
      const res = await upsertLearnerVocabulary([
        {
          word: item.phrase,
          translation: item.meaning,
          article: item.article || undefined,
          note: item.note || (item.creator ? `Live Community — ${item.creator}` : 'Live Community'),
        } as never,
      ]);
      const status = res.addedCount > 0 ? 'added' : 'merged';
      setDictSaved((prev) => ({ ...prev, [item.id]: status }));
      return status;
    } catch {
      return 'error';
    }
  }, []);

  const localLevel = useCallback(() => sessionRef.current?.localLevel() || 0, []);

  const clearLastInvitation = useCallback(() => setLastInvitation(null), []);

  // Remote voices keep playing no matter where the user navigates.
  const audioEls = useMemo(() => {
    if (!active) return null;
    void audioTick;
    return participants
      .filter((p) => p.userId && p.userId !== myUserId)
      .map((p) => (
        <audio
          key={p.userId}
          ref={(el) => {
            if (!el) return;
            const stream = sessionRef.current?.getRemoteStream(p.userId);
            if (stream && el.srcObject !== stream) {
              el.srcObject = stream;
              el.play().catch(() => undefined);
            }
          }}
          autoPlay
          playsInline
          className="hidden"
        />
      ));
  }, [active, audioTick, participants, myUserId]);

  const value: LiveRoomContextValue = {
    active,
    entering,
    connState,
    closed,
    myUserId,
    myRole,
    participants,
    queue,
    chat,
    micState,
    micError,
    micMutedPeers,
    requestState: myRole === 'listener' ? (queue.some((q) => q.userId === myUserId) ? 'pending' : 'idle') : 'stage',
    stageWelcome,
    declineToast,
    peerFailToast,
    muteReqToast,
    vocab,
    dictSaved,
    lastInvitation,
    roomViewOpen,
    joinRoom,
    setRoomViewOpen,
    leaveRoom,
    dismissClosed,
    clearLastInvitation,
    toggleMic,
    requestToSpeak,
    cancelRequest,
    sendChat,
    hostPromote,
    hostDemote,
    hostRemove,
    hostMute,
    hostEnd,
    decideRequest,
    addVocab,
    saveVocabToDictionary,
    localLevel,
  };

  return (
    <Ctx.Provider value={value}>
      {children}
      {/* Hidden audio mounts — room audio survives ANY navigation (§5) */}
      {audioEls}
      {/* Floating room bar: visible while in a room and browsing elsewhere */}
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
            <button
              type="button"
              onClick={() => void toggleMic()}
              title="mic"
              className={`w-9 h-9 rounded-full flex items-center justify-center ${micState === 'on' ? 'bg-[#3EF2DF] text-[#041B18]' : 'bg-white/10 text-white'}`}
            >
              {micState === 'on' ? <Mic className="w-4 h-4" /> : <MicOff className="w-4 h-4" />}
            </button>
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
            <button type="button" onClick={() => void leaveRoom()} title={t.leaveBar} className="w-9 h-9 rounded-full bg-red-600 text-white flex items-center justify-center">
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
