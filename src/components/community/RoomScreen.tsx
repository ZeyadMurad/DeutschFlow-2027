// DeutschFlow Live Community — the room screen (brief §4 room experience +
// §8 screen structure). Mobile-first: speaker area, listener list, host queue
// management, compact chat, shared vocabulary board, clear bottom audio
// controls. Honest states only: connecting, reconnecting, removed, room
// ended, permission denied, room full — the UI never fakes a live session.

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  Hand,
  Loader2,
  LogOut,
  MessageSquare,
  Mic,
  MicOff,
  Radio,
  ShieldAlert,
  UserMinus,
  Users,
  Volume2,
  X,
} from 'lucide-react';
import {
  LiveAudioSession,
  type LiveAudioConnectionState,
  type LivePeerInfo,
} from '../../services/liveAudioClient';
import {
  addRoomVocab,
  changeParticipantRole,
  decideSpeakingRequest,
  endLiveRoom,
  fetchRoomVocab,
  leaveLiveRoom,
  type LiveRoom,
  type SharedVocabItem,
} from '../../services/liveCommunityApi';
import { upsertLearnerVocabulary } from '../../services/api';
import type { UILanguage } from '../../types/media';

const T = {
  ar: {
    live: 'مباشر الآن', listeners: 'المستمعون', speakers: 'المتحدثون', host: 'المضيف',
    you: 'أنت', micOn: 'الميكروفون مفتوح', micOff: 'الميكروفون مغلق', enableMic: 'تشغيل الميكروفون',
    raiseHand: 'اطلب الكلام', handSent: 'أُرسل طلبك ✓', leave: 'مغادرة', endRoom: 'إنهاء الغرفة',
    chat: 'المحادثة', send: 'إرسال', chatPlaceholder: 'اكتب رسالة…',
    vocab: 'لوحة المفردات', addWord: 'أضف كلمة', saveDict: 'حفظ في القاموس', saved: 'محفوظة ✓',
    phrase: 'الكلمة (ألماني)', meaning: 'المعنى', article: 'الأداة', plural: 'الجمع', example: 'مثال',
    connecting: 'جاري الاتصال بالغرفة…', reconnecting: 'انقطع الاتصال — جاري إعادة المحاولة…',
    ended: 'انتهت الغرفة', removed: 'أخرجك مضيف الغرفة', replaced: 'فتحت غرفة أخرى على هذا الحساب',
    hostLeft: 'غادر المضيف وانتهت الغرفة', hostEnded: 'أغلق المضيف الغرفة',
    permission: 'رُفض إذن الميكروفون — فعّله من إعدادات المتصفح ثم أعد المحاولة.',
    noDevice: 'لا يوجد ميكروفون على هذا الجهاز.',
    unavailable: 'الميكروفون غير متاح الآن.',
    muteReq: 'طلب منك المضيف كتم الميكروفون', muted: 'تم كتمه', promote: 'ترقية للتحدث', demote: 'إعادة للمستمعين',
    removeUser: 'إخراج', approve: 'قبول', decline: 'رفض', queue: 'طابور طلبات الكلام',
    emptyChat: 'لا رسائل بعد — ابدأ الحديث بلطف.', emptyVocab: 'لا مفردات مشتركة بعد.',
    peerFail: 'تعذر تأسيس الصوت مع أحد المشاركين — قد تكون شبكته مقيدة.',
    roleSpeaker: 'متحدث', roleListener: 'مستمع', roleHost: 'مضيف',
    savedDict: 'أُضيفت إلى قاموسك', alreadyDict: 'موجودة في قاموسك مسبقاً',
    close: 'إغلاق', topic: 'الموضوع', level: 'المستوى',
  },
  en: {
    live: 'Live now', listeners: 'Listeners', speakers: 'Speakers', host: 'Host',
    you: 'you', micOn: 'Microphone on', micOff: 'Microphone off', enableMic: 'Turn on microphone',
    raiseHand: 'Request to speak', handSent: 'Request sent ✓', leave: 'Leave', endRoom: 'End room',
    chat: 'Chat', send: 'Send', chatPlaceholder: 'Write a message…',
    vocab: 'Vocabulary board', addWord: 'Add word', saveDict: 'Save to dictionary', saved: 'Saved ✓',
    phrase: 'Word (German)', meaning: 'Meaning', article: 'Article', plural: 'Plural', example: 'Example',
    connecting: 'Connecting to the room…', reconnecting: 'Connection lost — reconnecting…',
    ended: 'Room ended', removed: 'The host removed you', replaced: 'You opened another room on this account',
    hostLeft: 'The host left and the room ended', hostEnded: 'The host ended the room',
    permission: 'Microphone permission denied — enable it in browser settings and retry.',
    noDevice: 'No microphone found on this device.',
    unavailable: 'Microphone unavailable right now.',
    muteReq: 'The host asked you to mute your microphone', muted: 'Muted', promote: 'Promote to speaker', demote: 'Move to listeners',
    removeUser: 'Remove', approve: 'Approve', decline: 'Decline', queue: 'Speaking requests',
    emptyChat: 'No messages yet — say hello.', emptyVocab: 'No shared vocabulary yet.',
    peerFail: 'Audio could not connect to one participant — their network may be restricted.',
    roleSpeaker: 'Speaker', roleListener: 'Listener', roleHost: 'Host',
    savedDict: 'Added to your dictionary', alreadyDict: 'Already in your dictionary',
    close: 'Close', topic: 'Topic', level: 'Level',
  },
  de: {
    live: 'Jetzt live', listeners: 'Zuhörer', speakers: 'Sprecher', host: 'Gastgeber',
    you: 'du', micOn: 'Mikrofon an', micOff: 'Mikrofon aus', enableMic: 'Mikrofon einschalten',
    raiseHand: 'Sprechen anfragen', handSent: 'Anfrage gesendet ✓', leave: 'Verlassen', endRoom: 'Raum beenden',
    chat: 'Chat', send: 'Senden', chatPlaceholder: 'Nachricht schreiben…',
    vocab: 'Vokabel-Tafel', addWord: 'Wort hinzufügen', saveDict: 'Ins Wörterbuch speichern', saved: 'Gespeichert ✓',
    phrase: 'Wort (Deutsch)', meaning: 'Bedeutung', article: 'Artikel', plural: 'Plural', example: 'Beispiel',
    connecting: 'Verbindung zum Raum…', reconnecting: 'Verbindung verloren — neuer Versuch…',
    ended: 'Raum beendet', removed: 'Der Gastgeber hat dich entfernt', replaced: 'Du hast einen anderen Raum geöffnet',
    hostLeft: 'Der Gastgeber hat den Raum verlassen', hostEnded: 'Der Gastgeber hat den Raum beendet',
    permission: 'Mikrofon-Freigabe verweigert — in den Browser-Einstellungen aktivieren.',
    noDevice: 'Kein Mikrofon gefunden.',
    unavailable: 'Mikrofon gerade nicht verfügbar.',
    muteReq: 'Der Gastgeber bittet dich, das Mikrofon stumm zu schalten', muted: 'Stumm', promote: 'Zum Sprecher machen', demote: 'Zurück zu den Zuhörern',
    removeUser: 'Entfernen', approve: 'Annehmen', decline: 'Ablehnen', queue: 'Sprech-Warteschlange',
    emptyChat: 'Noch keine Nachrichten — sag hallo.', emptyVocab: 'Noch keine gemeinsamen Vokabeln.',
    peerFail: 'Audioverbindung zu einem Teilnehmer fehlgeschlagen — dessen Netzwerk könnte eingeschränkt sein.',
    roleSpeaker: 'Sprecher', roleListener: 'Zuhörer', roleHost: 'Gastgeber',
    savedDict: 'Zu deinem Wörterbuch hinzugefügt', alreadyDict: 'Schon in deinem Wörterbuch',
    close: 'Schließen', topic: 'Thema', level: 'Niveau',
  },
} as const;

interface ChatMsg { from: string; name: string; text: string; at: string }

export const RoomScreen: React.FC<{
  room: LiveRoom;
  joinToken: string;
  wsPath: string;
  lang: UILanguage;
  onLeave: (ended: boolean) => void;
}> = ({ room, joinToken, wsPath, lang, onLeave }) => {
  const t = T[lang];
  const [participants, setParticipants] = useState<LivePeerInfo[]>([]);
  const [myRole, setMyRole] = useState<'host' | 'speaker' | 'listener'>('listener');
  const [myUserId, setMyUserId] = useState('');
  const [micState, setMicState] = useState<'off' | 'on' | 'requesting' | 'error'>('off');
  const [micError, setMicError] = useState<string>('');
  const [connState, setConnState] = useState<LiveAudioConnectionState>('connecting');
  const [closed, setClosed] = useState<{ reason: string } | null>(null);
  const [queue, setQueue] = useState<Array<{ id: number; userId: string; name: string }>>([]);
  const [handSent, setHandSent] = useState(false);
  const [chat, setChat] = useState<ChatMsg[]>([]);
  const [chatOpen, setChatOpen] = useState(false);
  const [chatDraft, setChatDraft] = useState('');
  const [vocabOpen, setVocabOpen] = useState(false);
  const [vocab, setVocab] = useState<SharedVocabItem[]>([]);
  const [vocabDraft, setVocabDraft] = useState({ phrase: '', meaning: '', article: '', plural: '', example: '' });
  const [dictSaved, setDictSaved] = useState<Record<number, string>>({});
  const [peerFailToast, setPeerFailToast] = useState(false);
  const [muteReqToast, setMuteReqToast] = useState('');
  const sessionRef = useRef<LiveAudioSession | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  const nameOf = useCallback((userId: string) => {
    const p = participants.find((x) => x.userId === userId);
    return p?.name || '';
  }, [participants]);

  useEffect(() => {
    const session = new LiveAudioSession({
      onJoined: ({ you, participants: ps, queue: q }) => {
        setMyUserId(you.userId);
        setMyRole(you.role);
        setParticipants(ps);
        setQueue(q);
      },
      onPresence: (ps) => setParticipants(ps),
      onChat: (m) => setChat((prev) => [...prev, m]),
      onQueue: (items) => setQueue(items),
      onRoleChange: (userId, role) => {
        if (userId === myUserId) setMyRole(role);
        setParticipants((prev) => prev.map((p) => (p.userId === userId ? { ...p, role } : p)));
      },
      onMicState: () => undefined,
      onMuteRequest: (by) => {
        setMuteReqToast(by);
        window.setTimeout(() => setMuteReqToast(''), 6000);
        sessionRef.current?.disableMic();
        setMicState('off');
      },
      onRemoved: (reason) => setClosed({ reason }),
      onRoomEnded: (reason) => setClosed({ reason: reason === 'host_left' ? 'hostLeft' : 'hostEnded' }),
      onHandRaised: () => undefined,
      onError: (m) => setMicError(m),
      onPeerFailed: () => {
        setPeerFailToast(true);
        window.setTimeout(() => setPeerFailToast(false), 8000);
      },
      onConnectionState: (s) => setConnState(s),
    });
    sessionRef.current = session;
    session.connect({ joinToken, wsPath, roomId: room.id });
    void fetchRoomVocab(room.id).then((r) => setVocab(r.items)).catch(() => undefined);
    return () => {
      session.destroy();
      void leaveLiveRoom(room.id).catch(() => undefined).finally(() => undefined);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room.id]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [chat, chatOpen]);

  const speakers = useMemo(() => participants.filter((p) => p.role === 'host' || p.role === 'speaker'), [participants]);
  const listeners = useMemo(() => participants.filter((p) => p.role === 'listener'), [participants]);

  const attachAudio = useCallback((userId: string, el: HTMLAudioElement | null) => {
    if (!el) return;
    const stream = sessionRef.current?.getRemoteStream(userId);
    if (stream && el.srcObject !== stream) {
      el.srcObject = stream;
      el.play().catch(() => undefined);
    }
  }, []);

  const toggleMic = async () => {
    const session = sessionRef.current;
    if (!session) return;
    if (micState === 'on') {
      session.disableMic();
      setMicState('off');
      return;
    }
    setMicState('requesting');
    const res = await session.enableMic();
    if (res.ok) {
      setMicState('on');
      setMicError('');
    } else {
      setMicState('error');
      setMicError(res.reason === 'permission' ? t.permission : res.reason === 'no-device' ? t.noDevice : t.unavailable);
    }
  };

  const raiseHand = () => {
    sessionRef.current?.raiseHand();
    setHandSent(true);
    window.setTimeout(() => setHandSent(false), 4000);
  };

  const sendChat = () => {
    const text = chatDraft.trim();
    if (!text) return;
    sessionRef.current?.sendChat(text);
    setChatDraft('');
  };

  const addVocab = async () => {
    if (!vocabDraft.phrase.trim()) return;
    const res = await addRoomVocab(room.id, vocabDraft);
    if (res.item) {
      setVocab((prev) => [
        { ...res.item!, creator: '' },
        ...prev.filter((v) => v.id !== res.item!.id),
      ]);
    }
    setVocabDraft({ phrase: '', meaning: '', article: '', plural: '', example: '' });
  };

  const saveToDictionary = async (item: SharedVocabItem) => {
    try {
      const res = await upsertLearnerVocabulary([
        {
          word: item.phrase,
          translation: item.meaning,
          article: item.article || undefined,
          note: item.note || (item.creator ? `Live Community — ${item.creator}` : 'Live Community'),
          ...(item.example ? {} : {}),
        } as never,
      ]);
      setDictSaved((prev) => ({ ...prev, [item.id]: res.addedCount > 0 ? 'added' : 'merged' }));
    } catch {
      // offline — the board item stays; the learner can retry later
    }
  };

  const doLeave = async () => {
    const res = await leaveLiveRoom(room.id);
    onLeave(Boolean(res.ended));
  };

  const doEnd = async () => {
    sessionRef.current?.hostEndRoom();
    await endLiveRoom(room.id).catch(() => undefined);
    onLeave(true);
  };

  const roleLabel = (role: string) => (role === 'host' ? t.roleHost : role === 'speaker' ? t.roleSpeaker : t.roleListener);

  const overlay =
    closed ? { kind: 'closed' as const }
      : connState === 'reconnecting' || connState === 'connecting' ? { kind: 'connecting' as const }
      : null;

  return (
    <div className="relative flex flex-col gap-4">
      {/* Room header */}
      <div className="df-module-card rounded-2xl p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#0D4A42] text-white text-[11px] font-bold px-2.5 py-1">
                <Radio className="w-3 h-3" /> {t.live}
              </span>
              <span className="text-[11px] font-semibold text-[#52615D] dark:text-[#A9C9C3]">
                {t.level}: {room.cefr} {room.topic ? `· ${t.topic}: ${room.topic}` : ''}
              </span>
            </div>
            <h2 className="mt-1.5 text-lg font-bold text-[#093D38] dark:text-white truncate">{room.title}</h2>
          </div>
          {myRole === 'host' ? (
            <button
              type="button"
              onClick={doEnd}
              className="shrink-0 rounded-xl bg-red-50 text-red-700 dark:bg-red-900/25 dark:text-red-300 px-3 py-2 text-xs font-bold"
            >
              {t.endRoom}
            </button>
          ) : null}
        </div>
      </div>

      {/* Honest status overlays (never fake a live room) */}
      {overlay ? (
        <div className="absolute inset-0 z-30 flex items-center justify-center rounded-2xl bg-[#041B18]/85 backdrop-blur-sm">
          <div className="flex flex-col items-center gap-3 px-6 text-center">
            <Loader2 className="w-8 h-8 text-[#F3CF68] animate-spin" />
            <p className="text-sm font-bold text-white">{overlay.kind === 'connecting' ? (connState === 'reconnecting' ? t.reconnecting : t.connecting) : ''}</p>
          </div>
        </div>
      ) : null}
      {closed ? (
        <div className="absolute inset-0 z-40 flex items-center justify-center rounded-2xl bg-[#041B18]/92">
          <div className="flex flex-col items-center gap-4 px-6 text-center">
            <ShieldAlert className="w-10 h-10 text-[#F3CF68]" />
            <p className="text-sm font-bold text-white">
              {closed.reason === 'removed' ? t.removed
                : closed.reason === 'replaced' ? t.replaced
                : closed.reason === 'hostLeft' ? t.hostLeft
                : closed.reason === 'hostEnded' ? t.hostEnded
                : t.ended}
            </p>
            <button type="button" onClick={() => onLeave(true)} className="rounded-xl bg-gradient-to-br from-[#F3CF68] to-[#C8962E] text-[#041B18] px-5 py-2.5 text-sm font-bold">
              {t.close}
            </button>
          </div>
        </div>
      ) : null}

      {peerFailToast ? (
        <div className="rounded-xl border border-amber-300/50 bg-amber-50 dark:bg-amber-900/25 px-3.5 py-2.5 text-xs font-semibold text-amber-800 dark:text-amber-200">
          {t.peerFail}
        </div>
      ) : null}
      {muteReqToast ? (
        <div className="rounded-xl border border-[#C8962E]/40 bg-[#FFF8E6] dark:bg-[#2A2208] px-3.5 py-2.5 text-xs font-semibold text-[#8A6A14] dark:text-[#F3CF68]">
          {t.muteReq}
        </div>
      ) : null}

      {/* Speakers */}
      <div className="df-module-card rounded-2xl p-4">
        <h3 className="text-xs font-bold uppercase tracking-wider text-[#093D38] dark:text-white mb-3 flex items-center gap-2">
          <Volume2 className="w-4 h-4 text-[#C8962E]" /> {t.speakers} ({speakers.length})
        </h3>
        <div className="flex flex-wrap gap-2.5">
          {speakers.map((p) => (
            <div key={p.userId} className="relative">
              <div className="flex items-center gap-2 rounded-full bg-[#0D4A42]/8 dark:bg-[#3EF2DF]/10 px-3 py-2">
                {p.role === 'host' ? <Radio className="w-4 h-4 text-[#C8962E]" /> : <Volume2 className="w-4 h-4 text-[#0D4A42] dark:text-[#3EF2DF]" />}
                <span className="text-sm font-bold text-[#093D38] dark:text-white">
                  {p.name} {p.userId === myUserId ? <span className="text-[11px] font-semibold text-[#52615D]">({t.you})</span> : null}
                </span>
                <span className="text-[10px] font-bold uppercase text-[#C8962E]">{roleLabel(p.role)}</span>
              </div>
              {myRole === 'host' && p.userId !== myUserId ? (
                <div className="absolute -top-1.5 -end-1.5 flex gap-1">
                  <button type="button" title={t.demote} onClick={() => void changeRole(p.userId, 'listener')} className="w-6 h-6 rounded-full bg-white dark:bg-[#062924] border border-[#0D4A42]/20 flex items-center justify-center">
                    <MicOff className="w-3 h-3 text-[#52615D]" />
                  </button>
                  <button type="button" title={t.removeUser} onClick={() => sessionRef.current?.hostRemove(p.userId)} className="w-6 h-6 rounded-full bg-red-600 text-white flex items-center justify-center">
                    <UserMinus className="w-3 h-3" />
                  </button>
                </div>
              ) : null}
            </div>
          ))}
          {speakers.length === 0 ? <p className="text-xs text-[#52615D] dark:text-[#A9C9C3]">—</p> : null}
        </div>
        {/* Remote audio mounts (hidden players) */}
        {participants.filter((p) => p.userId !== myUserId).map((p) => (
          <audio key={p.userId} ref={(el) => attachAudio(p.userId, el)} autoPlay className="hidden" />
        ))}
      </div>

      {/* Listeners */}
      <div className="df-module-card rounded-2xl p-4">
        <h3 className="text-xs font-bold uppercase tracking-wider text-[#093D38] dark:text-white mb-3 flex items-center gap-2">
          <Users className="w-4 h-4 text-[#C8962E]" /> {t.listeners} ({listeners.length})
        </h3>
        {myRole === 'host' && queue.length > 0 ? (
          <div className="mb-3 rounded-xl border border-[#C8962E]/30 bg-[#FFF8E6] dark:bg-[#2A2208] p-3">
            <p className="text-[11px] font-bold uppercase text-[#8A6A14] dark:text-[#F3CF68] mb-2">{t.queue}</p>
            <div className="space-y-2">
              {queue.map((q) => (
                <div key={q.id} className="flex items-center justify-between gap-2">
                  <span className="text-sm font-bold text-[#093D38] dark:text-white truncate">{q.name}</span>
                  <span className="flex gap-1.5">
                    <button type="button" onClick={() => void decide(q.id, 'approved')} className="rounded-lg bg-[#0D4A42] text-white px-2.5 py-1 text-[11px] font-bold">{t.approve}</button>
                    <button type="button" onClick={() => void decide(q.id, 'declined')} className="rounded-lg bg-white dark:bg-[#062924] border border-[#0D4A42]/20 text-[#52615D] px-2.5 py-1 text-[11px] font-bold">{t.decline}</button>
                  </span>
                </div>
              ))}
            </div>
          </div>
        ) : null}
        <div className="flex flex-wrap gap-2">
          {listeners.map((p) => (
            <div key={p.userId} className="relative">
              <div className="flex items-center gap-2 rounded-full bg-white dark:bg-[#062924] border border-[#0D4A42]/12 px-3 py-1.5">
                <MicOff className="w-3.5 h-3.5 text-[#52615D]" />
                <span className="text-xs font-semibold text-[#172320] dark:text-[#E8F3F0]">
                  {p.name} {p.userId === myUserId ? <span className="text-[10px] text-[#52615D]">({t.you})</span> : null}
                </span>
              </div>
              {myRole === 'host' && p.userId !== myUserId ? (
                <div className="absolute -top-1.5 -end-1.5 flex gap-1">
                  <button type="button" title={t.promote} onClick={() => void changeRole(p.userId, 'speaker')} className="w-6 h-6 rounded-full bg-[#0D4A42] text-white flex items-center justify-center">
                    <Mic className="w-3 h-3" />
                  </button>
                  <button type="button" title={t.removeUser} onClick={() => sessionRef.current?.hostRemove(p.userId)} className="w-6 h-6 rounded-full bg-red-600 text-white flex items-center justify-center">
                    <UserMinus className="w-3 h-3" />
                  </button>
                </div>
              ) : null}
            </div>
          ))}
          {listeners.length === 0 ? <p className="text-xs text-[#52615D] dark:text-[#A9C9C3]">—</p> : null}
        </div>
      </div>

      {micError ? (
        <div className="rounded-xl border border-red-300/50 bg-red-50 dark:bg-red-900/25 px-3.5 py-2.5 text-xs font-semibold text-red-700 dark:text-red-300">{micError}</div>
      ) : null}

      {/* Bottom audio controls — thumb-friendly (§8) */}
      <div className="sticky bottom-20 z-20 mx-auto flex items-center gap-3 rounded-full bg-white dark:bg-[#062924] border border-[#0D4A42]/15 dark:border-[#3EF2DF]/20 shadow-lg px-4 py-3">
        <button
          type="button"
          onClick={() => void toggleMic()}
          disabled={myRole === 'listener'}
          title={myRole === 'listener' ? t.raiseHand : micState === 'on' ? t.micOn : t.micOff}
          className={`w-12 h-12 rounded-full flex items-center justify-center transition-colors ${
            myRole === 'listener'
              ? 'bg-[#0D4A42]/10 text-[#0D4A42]/40 dark:text-[#3EF2DF]/40 cursor-not-allowed'
              : micState === 'on'
              ? 'bg-[#0D4A42] text-white'
              : micState === 'requesting'
              ? 'bg-[#C8962E]/40 text-white animate-pulse'
              : 'bg-red-600 text-white'
          }`}
        >
          {micState === 'on' ? <Mic className="w-5 h-5" /> : <MicOff className="w-5 h-5" />}
        </button>
        {myRole === 'listener' ? (
          <button
            type="button"
            onClick={raiseHand}
            disabled={handSent}
            className={`h-12 rounded-full px-4 flex items-center gap-2 text-sm font-bold ${
              handSent ? 'bg-[#0D4A42]/10 text-[#0D4A42]/50 dark:text-[#3EF2DF]/40' : 'bg-gradient-to-br from-[#F3CF68] to-[#C8962E] text-[#041B18]'
            }`}
          >
            <Hand className="w-5 h-5" /> {handSent ? t.handSent : t.raiseHand}
          </button>
        ) : null}
        <button type="button" onClick={() => { setChatOpen((v) => !v); setVocabOpen(false); }} className={`w-12 h-12 rounded-full flex items-center justify-center ${chatOpen ? 'bg-[#0D4A42] text-white' : 'bg-[#0D4A42]/8 dark:bg-[#3EF2DF]/10 text-[#0D4A42] dark:text-[#3EF2DF]'}`}>
          <MessageSquare className="w-5 h-5" />
        </button>
        <button type="button" onClick={() => { setVocabOpen((v) => !v); setChatOpen(false); }} className={`w-12 h-12 rounded-full flex items-center justify-center ${vocabOpen ? 'bg-[#0D4A42] text-white' : 'bg-[#0D4A42]/8 dark:bg-[#3EF2DF]/10 text-[#0D4A42] dark:text-[#3EF2DF]'}`}>
          <ChevronDown className="w-5 h-5 rotate-180" />
        </button>
        <button type="button" onClick={() => void doLeave()} className="w-12 h-12 rounded-full bg-red-600 text-white flex items-center justify-center">
          <LogOut className="w-5 h-5" />
        </button>
      </div>

      {/* Chat panel */}
      {chatOpen ? (
        <div className="df-module-card rounded-2xl p-4">
          <div className="flex items-center justify-between mb-2">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#093D38] dark:text-white">{t.chat}</h3>
            <button type="button" onClick={() => setChatOpen(false)}><X className="w-4 h-4 text-[#52615D]" /></button>
          </div>
          <div className="max-h-52 overflow-y-auto space-y-2 mb-3">
            {chat.map((m, i) => (
              <div key={`${m.at}-${i}`} className="text-sm">
                <span className="font-bold text-[#C8962E]">{m.name}</span>{' '}
                <span className="text-[#172320] dark:text-[#E8F3F0]">{m.text}</span>
              </div>
            ))}
            {chat.length === 0 ? <p className="text-xs text-[#52615D] dark:text-[#A9C9C3]">{t.emptyChat}</p> : null}
            <div ref={chatEndRef} />
          </div>
          <div className="flex gap-2">
            <input
              value={chatDraft}
              onChange={(e) => setChatDraft(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') sendChat(); }}
              placeholder={t.chatPlaceholder}
              maxLength={500}
              className="flex-1 rounded-xl border border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 bg-white dark:bg-[#041B18] px-3 py-2 text-sm"
            />
            <button type="button" onClick={sendChat} className="rounded-xl bg-[#0D4A42] text-white px-4 text-sm font-bold">{t.send}</button>
          </div>
        </div>
      ) : null}

      {/* Shared vocabulary board (§7B) */}
      {vocabOpen ? (
        <div className="df-module-card rounded-2xl p-4">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#093D38] dark:text-white">{t.vocab}</h3>
            <button type="button" onClick={() => setVocabOpen(false)}><X className="w-4 h-4 text-[#52615D]" /></button>
          </div>
          {myRole === 'host' || myRole === 'speaker' ? (
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 mb-3">
              <input value={vocabDraft.phrase} onChange={(e) => setVocabDraft((d) => ({ ...d, phrase: e.target.value }))} placeholder={t.phrase} className="col-span-2 sm:col-span-1 rounded-lg border border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 bg-white dark:bg-[#041B18] px-2.5 py-1.5 text-xs" />
              <input value={vocabDraft.meaning} onChange={(e) => setVocabDraft((d) => ({ ...d, meaning: e.target.value }))} placeholder={t.meaning} className="col-span-2 sm:col-span-1 rounded-lg border border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 bg-white dark:bg-[#041B18] px-2.5 py-1.5 text-xs" />
              <input value={vocabDraft.article} onChange={(e) => setVocabDraft((d) => ({ ...d, article: e.target.value }))} placeholder={t.article} className="rounded-lg border border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 bg-white dark:bg-[#041B18] px-2.5 py-1.5 text-xs" />
              <input value={vocabDraft.plural} onChange={(e) => setVocabDraft((d) => ({ ...d, plural: e.target.value }))} placeholder={t.plural} className="rounded-lg border border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 bg-white dark:bg-[#041B18] px-2.5 py-1.5 text-xs" />
              <button type="button" onClick={() => void addVocab()} className="rounded-lg bg-gradient-to-br from-[#F3CF68] to-[#C8962E] text-[#041B18] text-xs font-bold px-3">{t.addWord}</button>
              <input value={vocabDraft.example} onChange={(e) => setVocabDraft((d) => ({ ...d, example: e.target.value }))} placeholder={t.example} className="col-span-2 sm:col-span-4 rounded-lg border border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 bg-white dark:bg-[#041B18] px-2.5 py-1.5 text-xs" />
            </div>
          ) : null}
          <div className="space-y-2 max-h-60 overflow-y-auto">
            {vocab.map((v) => (
              <div key={v.id} className="rounded-xl bg-white dark:bg-[#062924] border border-[#0D4A42]/12 p-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-[#093D38] dark:text-white">
                      {v.article ? <span className="text-[#C8962E] me-1">{v.article}</span> : null}
                      {v.phrase} {v.plural ? <span className="text-[11px] font-semibold text-[#52615D]">({v.plural})</span> : null}
                    </p>
                    {v.meaning ? <p className="text-xs text-[#52615D] dark:text-[#A9C9C3]">{v.meaning}</p> : null}
                    {v.example ? <p className="text-[11px] italic text-[#52615D] dark:text-[#A9C9C3] mt-0.5">{v.example}</p> : null}
                  </div>
                  <button
                    type="button"
                    onClick={() => void saveToDictionary(v)}
                    disabled={Boolean(dictSaved[v.id])}
                    className={`shrink-0 rounded-lg px-2.5 py-1.5 text-[11px] font-bold ${
                      dictSaved[v.id] ? 'bg-[#0D4A42]/10 text-[#0D4A42]/50 dark:text-[#3EF2DF]/40' : 'bg-[#0D4A42] text-white'
                    }`}
                  >
                    {dictSaved[v.id] ? t.saved : t.saveDict}
                  </button>
                </div>
              </div>
            ))}
            {vocab.length === 0 ? <p className="text-xs text-[#52615D] dark:text-[#A9C9C3]">{t.emptyVocab}</p> : null}
          </div>
        </div>
      ) : null}
    </div>
  );

  async function changeRole(userId: string, role: 'speaker' | 'listener') {
    await changeParticipantRole(room.id, userId, role);
  }

  async function decide(requestId: number, decision: 'approved' | 'declined') {
    await decideSpeakingRequest(room.id, requestId, decision);
  }
};
