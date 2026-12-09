// DeutschFlow Live Community — THE AUDIO STAGE (§5 signature experience).
//
// Mobile-first immersive stage per the owner's reference mockups: golden
// spotlight platform, host centered with a gold ring, speakers flanking with
// teal rings, listener audience row, and the golden "Request to Speak"
// microphone with the full six-state flow (listener → request pending →
// host panel → accepted → declined → no response). Chat is a bottom sheet,
// the shared vocabulary board follows mockup #9, and every control performs
// its real action against the hoisted session (liveRoomContext).
//
// NOTE: all room STATE and the audio engine live in LiveRoomProvider — this
// component is purely presentational and survives… nothing: navigating away
// never unmounts the session, only this view.

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CalendarClock,
  Check,
  Crown,
  Hand,
  Loader2,
  MessageSquare,
  Mic,
  MicOff,
  PhoneOff,
  Plus,
  Radio,
  Send,
  ShieldAlert,
  Sparkles,
  UserMinus,
  Users,
  Volume2,
  X,
} from 'lucide-react';
import { useLiveRoom } from '../../services/liveRoomContext';
import { usernameAvatarUrl } from '../../services/accountApi';
import { fetchPartnerCandidates, sendPartnerInvitation, type PartnerCandidate } from '../../services/liveCommunityApi';
import type { UILanguage } from '../../types/media';

const T = {
  ar: {
    live: 'مباشر', listeners: 'المستمعون', stage: 'على المسرح', host: 'المضيف', you: 'أنت',
    micOn: 'الميكروفون مفتوح', micOff: 'الميكروفون مغلق', muted: 'مكتوم',
    reqTitle: 'أطلب التحدث', reqIntro: 'مقدمة قصيرة (اختياري)', reqSend: 'أرسل الطلب',
    reqPending: 'أُرسل طلبك!', reqPendingSub: 'سيعلمك المضيف حين يحين دورك.',
    reqCancel: 'إلغاء الطلب', stageWelcome: 'تمت دعوتك إلى المسرح!', declinedToast: 'اعتذر المضيف الآن — يمكنك المحاولة لاحقاً.',
    tapToSpeak: 'المس للتحدث', joinStage: 'انضم إلى المسرح', micClosedHint: 'الميكروفون مغلق — أنت مستمع',
    chat: 'المحادثة', send: 'إرسال', chatPlaceholder: 'اكتب رسالة…', emptyChat: 'لا رسائل بعد — ابدأ بلطف.',
    invite: 'دعوة', vocab: 'مفردات الغرفة', leave: 'خروج',
    queueTitle: 'طلبات الكلام', approve: 'قبول', decline: 'رفض',
    promote: 'ترقية للمسرح', demote: 'إعادة للمستمعين', mute: 'كتم', removeUser: 'إخراج',
    all: 'الكل', new: 'جديد', saved: 'محفوظة', saveDict: 'حفظ', savedDict: 'أُضيفت ✓', alreadyDict: 'في قاموسك ✓',
    addWord: 'أضف كلمة', phrase: 'الكلمة (ألماني)', meaning: 'المعنى', article: 'الأداة', plural: 'الجمع', example: 'مثال',
    emptyVocab: 'لا مفردات بعد — أضف أول كلمة من الحوار.',
    closedTitle: 'انتهت الجلسة', removed: 'أخرجك مضيف الغرفة', replaced: 'فتحت غرفة أخرى على هذا الحساب',
    hostLeft: 'غادر المضيف وانتهت الغرفة', hostEnded: 'أغلق المضيف الغرفة', ended: 'انتهت الغرفة',
    close: 'إغلاق', groupChat: 'حوار جماعي', speakingNow: 'يتحدث الآن', micOpen: 'الميكروفون مفتوح',
    noFriends: 'لا أصدقاء بعد — أضف أصدقاء من تبويب أصدقائي.', invited: 'أُرسلت الدعوة ✓', inviteFail: 'تعذر إرسال الدعوة.',
    connecting: 'جاري الاتصال…', peerFail: 'تعذر الصوت مع أحد المشاركين — شبكته مقيدة.',
    muteReq: 'طلب منك المضيف كتم الميكروفون', hostTools: 'أدوات المضيف',
  },
  en: {
    live: 'Live', listeners: 'Listeners', stage: 'On stage', host: 'Host', you: 'you',
    micOn: 'Microphone on', micOff: 'Microphone muted', muted: 'muted',
    reqTitle: 'Request to Speak', reqIntro: 'Short introduction (optional)', reqSend: 'Send request',
    reqPending: 'Your request is sent!', reqPendingSub: "The host will let you know when it's your turn.",
    reqCancel: 'Cancel request', stageWelcome: "You're invited to the stage!", declinedToast: 'The host declined for now — you can ask again later.',
    tapToSpeak: 'Tap to Request to Speak', joinStage: 'Join the stage', micClosedHint: 'Mic muted — you are listening',
    chat: 'Chat', send: 'Send', chatPlaceholder: 'Type a message…', emptyChat: 'No messages yet — say hello.',
    invite: 'Invite', vocab: 'Room vocabulary', leave: 'Leave',
    queueTitle: 'Speaking requests', approve: 'Accept', decline: 'Decline',
    promote: 'Invite to stage', demote: 'Move to listeners', mute: 'Mute', removeUser: 'Remove',
    all: 'All', new: 'New', saved: 'Saved', saveDict: 'Save', savedDict: 'Added ✓', alreadyDict: 'In dictionary ✓',
    addWord: 'Add word', phrase: 'Word (German)', meaning: 'Meaning', article: 'Article', plural: 'Plural', example: 'Example',
    emptyVocab: 'No vocabulary yet — add the first word from the conversation.',
    closedTitle: 'Session ended', removed: 'The host removed you', replaced: 'You opened another room on this account',
    hostLeft: 'The host left and the room ended', hostEnded: 'The host ended the room', ended: 'Room ended',
    close: 'Close', groupChat: 'Group conversation', speakingNow: 'speaking now', micOpen: 'mic open',
    noFriends: 'No friends yet — add friends from the My Friends tab.', invited: 'Invitation sent ✓', inviteFail: 'Could not send the invitation.',
    connecting: 'Connecting…', peerFail: 'Audio failed with one participant — their network is restricted.',
    muteReq: 'The host asked you to mute your microphone', hostTools: 'Host tools',
  },
  de: {
    live: 'Live', listeners: 'Zuhörer', stage: 'Auf der Bühne', host: 'Gastgeber', you: 'du',
    micOn: 'Mikrofon an', micOff: 'Mikrofon stumm', muted: 'stumm',
    reqTitle: 'Sprechen anfragen', reqIntro: 'Kurze Vorstellung (optional)', reqSend: 'Anfrage senden',
    reqPending: 'Anfrage gesendet!', reqPendingSub: 'Der Gastgeber meldet sich, wenn du dran bist.',
    reqCancel: 'Anfrage abbrechen', stageWelcome: 'Du bist auf die Bühne eingeladen!', declinedToast: 'Der Gastgeber hat abgelehnt — versuche es später erneut.',
    tapToSpeak: 'Zum Sprechen tippen', joinStage: 'Auf die Bühne', micClosedHint: 'Mikrofon stumm — du hörst zu',
    chat: 'Chat', send: 'Senden', chatPlaceholder: 'Nachricht schreiben…', emptyChat: 'Noch keine Nachrichten — sag hallo.',
    invite: 'Einladen', vocab: 'Raum-Vokabeln', leave: 'Verlassen',
    queueTitle: 'Sprechanfragen', approve: 'Annehmen', decline: 'Ablehnen',
    promote: 'Auf die Bühne', demote: 'Zu den Zuhörern', mute: 'Stumm', removeUser: 'Entfernen',
    all: 'Alle', new: 'Neu', saved: 'Gespeichert', saveDict: 'Speichern', savedDict: 'Hinzugefügt ✓', alreadyDict: 'Im Wörterbuch ✓',
    addWord: 'Wort hinzufügen', phrase: 'Wort (Deutsch)', meaning: 'Bedeutung', article: 'Artikel', plural: 'Plural', example: 'Beispiel',
    emptyVocab: 'Noch keine Vokabeln — füge das erste Wort aus dem Gespräch hinzu.',
    closedTitle: 'Sitzung beendet', removed: 'Der Gastgeber hat dich entfernt', replaced: 'Du hast einen anderen Raum geöffnet',
    hostLeft: 'Der Gastgeber hat den Raum verlassen', hostEnded: 'Der Gastgeber hat den Raum beendet', ended: 'Raum beendet',
    close: 'Schließen', groupChat: 'Gruppengespräch', speakingNow: 'spricht gerade', micOpen: 'Mikrofon offen',
    noFriends: 'Noch keine Freunde — füge Freunde im Tab „Meine Freunde“ hinzu.', invited: 'Einladung gesendet ✓', inviteFail: 'Einladung fehlgeschlagen.',
    connecting: 'Verbinde…', peerFail: 'Audio mit einem Teilnehmer fehlgeschlagen — dessen Netzwerk ist eingeschränkt.',
    muteReq: 'Der Gastgeber bittet dich, stumm zu schalten', hostTools: 'Gastgeber-Werkzeuge',
  },
} as const;

const ARTICLE_COLORS: Record<string, string> = {
  der: 'bg-sky-500/15 text-sky-700 dark:text-sky-300',
  die: 'bg-red-500/15 text-red-700 dark:text-red-300',
  das: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
};

function initials(name: string): string {
  const s = (name || '?').trim();
  return s ? s[0].toUpperCase() : '?';
}

export const RoomScreen: React.FC<{ lang: UILanguage }> = ({ lang }) => {
  const t = T[lang];
  const ctx = useLiveRoom();
  const room = ctx.active?.room;
  const [reqSheet, setReqSheet] = useState(false);
  const [reqIntro, setReqIntro] = useState('');
  const [chatOpen, setChatOpen] = useState(false);
  const [chatDraft, setChatDraft] = useState('');
  const [vocabOpen, setVocabOpen] = useState(false);
  const [vocabFilter, setVocabFilter] = useState<'all' | 'new' | 'saved'>('all');
  const [vocabDraft, setVocabDraft] = useState({ phrase: '', meaning: '', article: '', plural: '', example: '' });
  const [vocabBusy, setVocabBusy] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [friends, setFriends] = useState<PartnerCandidate[]>([]);
  const [friendsLoading, setFriendsLoading] = useState(false);
  const [inviteStatus, setInviteStatus] = useState<Record<string, 'sent' | 'fail'>>({});
  const [speakingPulse, setSpeakingPulse] = useState(false);
  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const rafRef = useRef<number | null>(null);

  // Local voice-activity ring (§5 speaking animation) — rAF while mic is on.
  useEffect(() => {
    if (ctx.micState !== 'on') {
      setSpeakingPulse(false);
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
      return;
    }
    const loop = () => {
      setSpeakingPulse(ctx.localLevel() > 0.09);
      rafRef.current = requestAnimationFrame(loop);
    };
    rafRef.current = requestAnimationFrame(loop);
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, [ctx.micState, ctx.localLevel]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [ctx.chat, chatOpen]);

  const speakers = useMemo(() => ctx.participants.filter((p) => p.role === 'host' || p.role === 'speaker'), [ctx.participants]);
  const listeners = useMemo(() => ctx.participants.filter((p) => p.role === 'listener'), [ctx.participants]);
  const isHost = ctx.myRole === 'host';
  const isStage = ctx.myRole !== 'listener';

  const avatarFor = (username?: string) => (username ? usernameAvatarUrl(username) : '');
  const micOpen = (userId: string) => (userId === ctx.myUserId ? ctx.micState === 'on' : ctx.micMutedPeers[userId] === false);

  const openInvite = async () => {
    setInviteOpen(true);
    setFriendsLoading(true);
    try {
      const res = await fetchPartnerCandidates({});
      setFriends(res.partners.filter((p) => p.isFriend));
    } catch {
      setFriends([]);
    } finally {
      setFriendsLoading(false);
    }
  };

  const inviteFriend = async (userId: string) => {
    try {
      await sendPartnerInvitation(userId);
      setInviteStatus((s) => ({ ...s, [userId]: 'sent' }));
    } catch {
      setInviteStatus((s) => ({ ...s, [userId]: 'fail' }));
    }
    window.setTimeout(() => setInviteStatus((s) => ({ ...s, [userId]: 'sent' === s[userId] ? 'sent' : s[userId] })), 4000);
  };

  const submitVocab = async () => {
    if (!vocabDraft.phrase.trim()) return;
    setVocabBusy(true);
    const ok = await ctx.addVocab(vocabDraft);
    setVocabBusy(false);
    if (ok) setVocabDraft({ phrase: '', meaning: '', article: '', plural: '', example: '' });
  };

  if (!room) return null;

  const closedReasonText = ctx.closed
    ? ctx.closed.reason === 'removed' ? t.removed
      : ctx.closed.reason === 'replaced' ? t.replaced
        : ctx.closed.reason === 'hostLeft' ? t.hostLeft
          : ctx.closed.reason === 'hostEnded' ? t.hostEnded
            : t.ended
    : '';

  const visibleVocab = ctx.vocab.filter((v) =>
    vocabFilter === 'all' ? true : vocabFilter === 'saved' ? Boolean(ctx.dictSaved[v.id]) : !ctx.dictSaved[v.id]
  );

  return (
    <div className="relative select-none">
      {/* ======== immersive stage shell ======== */}
      <div className="relative overflow-hidden rounded-3xl bg-gradient-to-b from-[#071C2B] via-[#032F2A] to-[#041B18] text-white shadow-2xl">
        {/* stage-light ambience */}
        <div className="pointer-events-none absolute inset-0" aria-hidden="true">
          <div className="absolute -top-24 left-1/2 h-72 w-[130%] -translate-x-1/2 bg-[radial-gradient(ellipse_at_center,rgba(229,185,79,0.16),transparent_60%)]" />
          <div className="absolute -bottom-28 left-1/2 h-64 w-[120%] -translate-x-1/2 bg-[radial-gradient(ellipse_at_center,rgba(62,242,223,0.08),transparent_65%)]" />
        </div>

        {/* ---- compact header ---- */}
        <div className="relative z-10 flex items-center gap-2 px-4 pt-4">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#0D4A42] px-2.5 py-1 text-[11px] font-bold">
            <span className="h-2 w-2 rounded-full bg-[#3EF2DF] animate-pulse" /> {t.live}
          </span>
          <span className="inline-flex items-center gap-1 text-xs font-bold text-white/75">
            <Users className="h-3.5 w-3.5" /> {ctx.participants.length}
          </span>
          <span className="ms-auto" />
          <button
            type="button"
            onClick={() => void ctx.leaveRoom()}
            className="grid h-9 w-9 place-items-center rounded-full bg-white/10 text-white/85 hover:bg-white/15"
            aria-label={t.leave}
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="relative z-10 px-4 pb-1 pt-2 text-center">
          <h2 className="truncate text-lg font-bold">{room.title}</h2>
          <p className="text-[11px] font-semibold text-[#F3CF68]/90">
            {room.roomType === 'class' ? t.groupChat : room.topic || t.groupChat} · {room.cefr}
          </p>
        </div>

        {/* ---- THE SPEAKER STAGE (§5B) ---- */}
        <div className="relative z-10 mt-2 px-4">
          <div className="relative mx-auto max-w-md pb-2">
            {/* spotlight cones + golden platform */}
            <div className="pointer-events-none absolute inset-x-0 top-0 h-56" aria-hidden="true">
              <div className="absolute left-[12%] top-0 h-44 w-24 -skew-x-6 bg-gradient-to-b from-white/10 to-transparent" />
              <div className="absolute right-[12%] top-0 h-44 w-24 skew-x-6 bg-gradient-to-b from-white/10 to-transparent" />
              <div className="absolute left-1/2 top-0 h-52 w-36 -translate-x-1/2 bg-gradient-to-b from-[#E5B94F]/18 to-transparent" />
              <div className="absolute bottom-1 left-1/2 h-14 w-72 -translate-x-1/2 rounded-[50%] bg-[radial-gradient(ellipse_at_center,rgba(229,185,79,0.35),transparent_70%)]" />
              <div className="absolute bottom-4 left-1/2 h-9 w-60 -translate-x-1/2 rounded-[50%] border border-[#E5B94F]/45" />
              <div className="absolute bottom-6 left-1/2 h-7 w-44 -translate-x-1/2 rounded-[50%] border border-[#E5B94F]/30" />
            </div>
            {/* host centered, speakers flanking (adapts to count) */}
            <div className="relative flex items-end justify-center gap-3 pt-6">
              {[...speakers].sort((a, b) => (a.role === 'host' ? -1 : b.role === 'host' ? 1 : 0)).slice(0, 5).map((p) => {
                const isHostP = p.role === 'host';
                const open = micOpen(p.userId);
                const meSpeaking = p.userId === ctx.myUserId && speakingPulse;
                return (
                  <div key={p.userId} className={`flex w-[30%] flex-col items-center ${isHostP ? 'z-10' : ''}`}>
                    <div className="relative">
                      <span
                        className={`absolute -inset-1.5 rounded-full transition-opacity duration-200 ${meSpeaking || (!isHostP && open && p.userId !== ctx.myUserId) ? 'opacity-100 animate-pulse ring-2 ring-[#3EF2DF]' : 'opacity-0'}`}
                      />
                      <div className={`relative h-16 w-16 overflow-hidden rounded-full p-[3px] ${isHostP ? 'h-20 w-20 bg-gradient-to-br from-[#F3CF68] via-[#E5B94F] to-[#C8962E]' : 'bg-gradient-to-br from-[#3EF2DF]/70 to-[#0D4A42]'}`}>
                        <div className="flex h-full w-full items-center justify-center overflow-hidden rounded-full bg-[#062924]">
                          {avatarFor(p.username) ? (
                            <img src={avatarFor(p.username)} alt={p.name} className="h-full w-full object-cover" />
                          ) : (
                            <span className="text-lg font-bold text-[#F3CF68]">{initials(p.name)}</span>
                          )}
                        </div>
                        <span className={`absolute -bottom-0.5 -end-0.5 grid h-6 w-6 place-items-center rounded-full border-2 border-[#041B18] ${open ? 'bg-[#0D4A42]' : 'bg-white/85 text-[#041B18]'}`}>
                          {open ? <Mic className="h-3 w-3 text-[#3EF2DF]" /> : <MicOff className="h-3 w-3" />}
                        </span>
                      </div>
                      {isHostP ? (
                        <span className="absolute -bottom-2.5 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-gradient-to-br from-[#F3CF68] to-[#C8962E] px-2.5 py-0.5 text-[10px] font-extrabold text-[#041B18] shadow">
                          <Crown className="me-1 inline h-3 w-3" /> {t.host}
                        </span>
                      ) : null}
                    </div>
                    <p className="mt-3 max-w-full truncate text-xs font-bold">
                      {p.name} {p.userId === ctx.myUserId ? <span className="text-[10px] font-semibold text-white/60">({t.you})</span> : null}
                    </p>
                    {/* host-only quick actions on stage peers */}
                    {isHost && p.userId !== ctx.myUserId ? (
                      <div className="mt-1 flex gap-1">
                        <button type="button" title={t.demote} onClick={() => void ctx.hostDemote(p.userId)} className="grid h-6 w-6 place-items-center rounded-full bg-white/10 hover:bg-white/20">
                          <MicOff className="h-3 w-3" />
                        </button>
                        <button type="button" title={t.removeUser} onClick={() => ctx.hostRemove(p.userId)} className="grid h-6 w-6 place-items-center rounded-full bg-red-600/85 hover:bg-red-600">
                          <UserMinus className="h-3 w-3" />
                        </button>
                      </div>
                    ) : null}
                  </div>
                );
              })}
              {speakers.length === 0 ? (
                <p className="py-10 text-xs font-semibold text-white/50">{t.stage} — …</p>
              ) : null}
            </div>
          </div>
        </div>

        {/* ---- LISTENER AUDIENCE (§5C) ---- */}
        <div className="relative z-10 mt-3 rounded-t-3xl bg-[#041B18]/85 px-4 py-3.5 backdrop-blur-sm">
          <div className="mb-2 flex items-center justify-between">
            <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-white/70">
              <Users className="h-3.5 w-3.5 text-[#F3CF68]" /> {t.listeners} ({listeners.length})
            </p>
            {isHost ? <span className="text-[10px] font-bold text-[#F3CF68]/80">{t.hostTools}</span> : null}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {listeners.slice(0, 10).map((p) => (
              <div key={p.userId} className="group relative">
                <button
                  type="button"
                  onClick={() => { if (isHost && p.userId !== ctx.myUserId) void ctx.hostPromote(p.userId); }}
                  title={isHost && p.userId !== ctx.myUserId ? t.promote : p.name}
                  className={`flex items-center gap-1.5 rounded-full border px-2 py-1 transition-colors ${isHost && p.userId !== ctx.myUserId ? 'border-[#E5B94F]/40 hover:border-[#E5B94F] hover:bg-[#E5B94F]/10' : 'border-white/10 bg-white/5'}`}
                >
                  <span className="h-6 w-6 overflow-hidden rounded-full bg-[#0D4A42]">
                    {avatarFor(p.username) ? (
                      <img src={avatarFor(p.username)} alt={p.name} className="h-full w-full object-cover" />
                    ) : (
                      <span className="grid h-full w-full place-items-center text-[10px] font-bold text-[#F3CF68]">{initials(p.name)}</span>
                    )}
                  </span>
                  <span className="max-w-24 truncate text-[11px] font-semibold text-white/85">
                    {p.name}{p.userId === ctx.myUserId ? ` (${t.you})` : ''}
                  </span>
                  {isHost && p.userId !== ctx.myUserId ? <Plus className="h-3 w-3 text-[#F3CF68]" /> : null}
                </button>
                {isHost && p.userId !== ctx.myUserId ? (
                  <button
                    type="button"
                    onClick={() => ctx.hostRemove(p.userId)}
                    className="absolute -end-1 -top-1 hidden h-5 w-5 place-items-center rounded-full bg-red-600 text-white group-hover:grid"
                    title={t.removeUser}
                  >
                    <X className="h-3 w-3" />
                  </button>
                ) : null}
              </div>
            ))}
            {listeners.length > 10 ? (
              <span className="grid h-8 min-w-8 place-items-center rounded-full border border-[#E5B94F]/40 bg-[#E5B94F]/10 px-2 text-[11px] font-bold text-[#F3CF68]">
                +{listeners.length - 10}
              </span>
            ) : null}
            {listeners.length === 0 ? <span className="text-[11px] font-semibold text-white/40">—</span> : null}
          </div>

          {/* ---- HOST: speaking-request queue (§5 State 3) ---- */}
          {isHost && ctx.queue.length > 0 ? (
            <div className="mt-3 rounded-2xl border border-[#E5B94F]/35 bg-[#0D4A42]/60 p-3">
              <p className="mb-2 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#F3CF68]">
                <Hand className="h-3.5 w-3.5" /> {t.queueTitle} ({ctx.queue.length})
              </p>
              <div className="space-y-2">
                {ctx.queue.map((q) => (
                  <div key={q.id} className="flex items-center gap-2">
                    <span className="grid h-8 w-8 shrink-0 place-items-center overflow-hidden rounded-full bg-[#062924]">
                      <span className="text-xs font-bold text-[#F3CF68]">{initials(q.name)}</span>
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-xs font-bold text-white">{q.name}</span>
                      {q.note ? <span className="block truncate text-[10px] italic text-white/55">“{q.note}”</span> : null}
                    </span>
                    <button type="button" onClick={() => void ctx.decideRequest(q.id, 'approved')} className="rounded-lg bg-gradient-to-br from-[#F3CF68] to-[#C8962E] px-3 py-1.5 text-[11px] font-extrabold text-[#041B18]">
                      {t.approve}
                    </button>
                    <button type="button" onClick={() => void ctx.decideRequest(q.id, 'declined')} className="rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-[11px] font-bold text-white/75">
                      {t.decline}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </div>

        {/* ---- THE SIGNATURE: golden request-to-speak platform (§5D) ---- */}
        {!isStage ? (
          <div className="relative z-10 -mt-2 px-6 pb-5 pt-4 text-center">
            {ctx.requestState === 'pending' ? (
              <div className="mx-auto max-w-xs rounded-3xl bg-[#062924]/95 p-5 shadow-xl ring-1 ring-[#E5B94F]/45">
                <div className="mx-auto mb-3 h-16 w-16 rounded-full bg-[radial-gradient(circle,rgba(229,185,79,0.4),transparent_70%)] p-1">
                  <span className="grid h-full w-full place-items-center rounded-full bg-[#0D4A42]">
                    <Mic className="h-7 w-7 text-[#F3CF68]" />
                  </span>
                </div>
                <p className="text-base font-extrabold text-white">{t.reqPending}</p>
                <p className="mt-1 text-xs text-white/65">{t.reqPendingSub}</p>
                <Loader2 className="mx-auto my-3 h-5 w-5 animate-spin text-[#3EF2DF]" />
                <button
                  type="button"
                  onClick={() => { void ctx.cancelRequest(); setReqSheet(false); }}
                  className="w-full rounded-xl border-2 border-[#E5B94F]/70 py-2.5 text-sm font-bold text-[#F3CF68] hover:bg-[#E5B94F]/10"
                >
                  {t.reqCancel}
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setReqSheet(true)}
                className="group mx-auto flex flex-col items-center"
              >
                <span className="relative grid h-20 w-20 place-items-center rounded-full bg-[radial-gradient(circle,rgba(229,185,79,0.35),rgba(229,185,79,0.05)_70%)] ring-2 ring-[#E5B94F]/70 transition-transform duration-200 group-active:scale-95 group-hover:scale-105">
                  <span className="absolute inset-1.5 rounded-full bg-[radial-gradient(circle,rgba(229,185,79,0.28),transparent_75%)]" />
                  <Mic className="relative h-9 w-9 text-[#F3CF68] drop-shadow-[0_0_10px_rgba(229,185,79,0.65)]" />
                </span>
                <span className="mt-2 text-sm font-extrabold text-[#F3CF68]">{t.tapToSpeak}</span>
                <span className="text-[11px] font-semibold text-white/60">{t.joinStage}</span>
                <span className="mt-1 flex items-center gap-1 text-[10px] font-semibold text-white/40">
                  <Volume2 className="h-3 w-3" /> {t.micClosedHint}
                </span>
              </button>
            )}
          </div>
        ) : (
          <div className="relative z-10 px-6 pb-5 pt-3 text-center">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#0D4A42] px-3 py-1.5 text-[11px] font-bold text-[#3EF2DF]">
              <Sparkles className="h-3.5 w-3.5" /> {t.stage} · {speakers.length}
            </span>
          </div>
        )}

        {/* stage-welcome + declined overlays (§5 states 4 & 5) */}
        {ctx.stageWelcome ? (
          <div className="absolute inset-0 z-30 grid place-items-center bg-[#041B18]/80 backdrop-blur-sm">
            <div className="flex flex-col items-center gap-3 px-8 text-center">
              <span className="grid h-20 w-20 place-items-center rounded-full bg-gradient-to-br from-[#F3CF68] to-[#C8962E] shadow-[0_0_50px_rgba(229,185,79,0.6)]">
                <Mic className="h-9 w-9 text-[#041B18]" />
              </span>
              <p className="text-lg font-extrabold text-[#F3CF68]">{t.stageWelcome}</p>
            </div>
          </div>
        ) : null}
        {ctx.declineToast ? (
          <div className="absolute inset-x-4 top-16 z-30 rounded-xl border border-white/15 bg-[#062924]/95 px-4 py-2.5 text-center text-xs font-semibold text-white/80">
            {t.declinedToast}
          </div>
        ) : null}
        {ctx.peerFailToast ? (
          <div className="absolute inset-x-4 top-16 z-30 rounded-xl border border-amber-300/40 bg-amber-950/90 px-4 py-2.5 text-center text-xs font-semibold text-amber-200">
            {t.peerFail}
          </div>
        ) : null}
        {ctx.muteReqToast ? (
          <div className="absolute inset-x-4 top-16 z-30 rounded-xl border border-[#E5B94F]/40 bg-[#2A2208]/95 px-4 py-2.5 text-center text-xs font-semibold text-[#F3CF68]">
            {t.muteReq} — {ctx.muteReqToast}
          </div>
        ) : null}
        {ctx.connState === 'connecting' && !ctx.closed ? (
          <div className="absolute inset-0 z-30 grid place-items-center bg-[#041B18]/85">
            <div className="flex flex-col items-center gap-3">
              <Loader2 className="h-8 w-8 animate-spin text-[#F3CF68]" />
              <p className="text-sm font-bold text-white/80">{t.connecting}</p>
            </div>
          </div>
        ) : null}

        {/* room-closed honest overlay */}
        {ctx.closed ? (
          <div className="absolute inset-0 z-40 grid place-items-center bg-[#041B18]/95">
            <div className="flex flex-col items-center gap-4 px-8 text-center">
              <ShieldAlert className="h-10 w-10 text-[#F3CF68]" />
              <p className="text-sm font-bold text-white">{closedReasonText || t.closedTitle}</p>
              <button type="button" onClick={ctx.dismissClosed} className="rounded-xl bg-gradient-to-br from-[#F3CF68] to-[#C8962E] px-6 py-2.5 text-sm font-bold text-[#041B18]">
                {t.close}
              </button>
            </div>
          </div>
        ) : null}
      </div>

      {/* ======== last chat preview + bottom control bar (§6) ======== */}
      {ctx.chat.length > 0 && !chatOpen && !vocabOpen && !inviteOpen ? (
        <button type="button" onClick={() => setChatOpen(true)} className="mx-auto mt-2 flex w-full max-w-md items-center gap-2 rounded-2xl bg-white dark:bg-[#062924] border border-[#0D4A42]/12 px-3 py-2 text-start">
          <MessageSquare className="h-4 w-4 shrink-0 text-[#C8962E]" />
          <span className="min-w-0 flex-1 truncate text-xs text-[#52615D] dark:text-[#A9C9C3]">
            <b className="text-[#093D38] dark:text-white">{ctx.chat[ctx.chat.length - 1].name}: </b>
            {ctx.chat[ctx.chat.length - 1].text}
          </span>
        </button>
      ) : null}

      <div className="sticky bottom-20 z-20 mx-auto mt-2 flex max-w-md items-center justify-around gap-2 rounded-3xl bg-white dark:bg-[#062924] border border-[#0D4A42]/15 dark:border-[#3EF2DF]/20 px-3 py-2.5 shadow-xl">
        {/* mic — speakers only; listeners never see publishing controls (§6) */}
        {isStage ? (
          <button
            type="button"
            onClick={() => void ctx.toggleMic()}
            className="flex flex-col items-center gap-1"
            title={ctx.micState === 'on' ? t.micOn : t.micOff}
          >
            <span className={`grid h-11 w-11 place-items-center rounded-full transition-colors ${ctx.micState === 'on' ? 'bg-[#0D4A42] text-white' : 'bg-red-600 text-white'}`}>
              {ctx.micState === 'on' ? <Mic className="h-5 w-5" /> : <MicOff className="h-5 w-5" />}
            </span>
            <span className="text-[10px] font-bold text-[#52615D] dark:text-[#A9C9C3]">{ctx.micState === 'on' ? 'Mic' : t.muted}</span>
          </button>
        ) : null}
        <button type="button" onClick={() => { setChatOpen((v) => !v); setVocabOpen(false); setInviteOpen(false); }} className="flex flex-col items-center gap-1">
          <span className={`grid h-11 w-11 place-items-center rounded-full ${chatOpen ? 'bg-[#0D4A42] text-white' : 'bg-[#0D4A42]/8 dark:bg-[#3EF2DF]/10 text-[#0D4A42] dark:text-[#3EF2DF]'}`}>
            <MessageSquare className="h-5 w-5" />
          </span>
          <span className="text-[10px] font-bold text-[#52615D] dark:text-[#A9C9C3]">{t.chat}</span>
        </button>
        <button type="button" onClick={() => { void openInvite(); setChatOpen(false); setVocabOpen(false); }} className="flex flex-col items-center gap-1">
          <span className={`grid h-11 w-11 place-items-center rounded-full ${inviteOpen ? 'bg-[#0D4A42] text-white' : 'bg-[#0D4A42]/8 dark:bg-[#3EF2DF]/10 text-[#0D4A42] dark:text-[#3EF2DF]'}`}>
            <Users className="h-5 w-5" />
          </span>
          <span className="text-[10px] font-bold text-[#52615D] dark:text-[#A9C9C3]">{t.invite}</span>
        </button>
        <button type="button" onClick={() => { setVocabOpen((v) => !v); setChatOpen(false); setInviteOpen(false); }} className="flex flex-col items-center gap-1">
          <span className={`grid h-11 w-11 place-items-center rounded-full ${vocabOpen ? 'bg-[#0D4A42] text-white' : 'bg-[#0D4A42]/8 dark:bg-[#3EF2DF]/10 text-[#0D4A42] dark:text-[#3EF2DF]'}`}>
            <CalendarClock className="h-5 w-5" />
          </span>
          <span className="text-[10px] font-bold text-[#52615D] dark:text-[#A9C9C3]">{t.vocab}</span>
        </button>
        <button type="button" onClick={() => void ctx.leaveRoom()} className="flex flex-col items-center gap-1" title={t.leave}>
          <span className="grid h-11 w-11 place-items-center rounded-full bg-red-600 text-white">
            <PhoneOff className="h-5 w-5" />
          </span>
          <span className="text-[10px] font-bold text-red-600">{t.leave}</span>
        </button>
      </div>

      {/* ======== CHAT bottom sheet (§7) ======== */}
      {chatOpen ? (
        <div className="df-module-card mt-2 rounded-2xl p-4">
          <div className="mb-2 flex items-center justify-between">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#093D38] dark:text-white">{t.chat}</h3>
            <button type="button" onClick={() => setChatOpen(false)}><X className="h-4 w-4 text-[#52615D]" /></button>
          </div>
          <div className="mb-3 max-h-56 space-y-2.5 overflow-y-auto pe-1">
            {ctx.chat.map((m, i) => (
              <div key={`${m.at}-${i}`} className="flex items-start gap-2">
                <span className="grid h-7 w-7 shrink-0 place-items-center overflow-hidden rounded-full bg-[#0D4A42]/10 dark:bg-[#3EF2DF]/10">
                  <span className="text-[10px] font-bold text-[#0D4A42] dark:text-[#3EF2DF]">{initials(m.name)}</span>
                </span>
                <div className="min-w-0">
                  <p className="text-[11px] font-bold text-[#C8962E]">
                    {m.name}
                    <span className="ms-1.5 font-semibold text-[#52615D]/60 dark:text-[#A9C9C3]/60">
                      {new Date(m.at).toLocaleTimeString(lang === 'ar' ? 'ar' : lang === 'de' ? 'de-DE' : 'en-GB', { hour: '2-digit', minute: '2-digit' })}
                    </span>
                  </p>
                  <p className="break-words text-sm text-[#172320] dark:text-[#E8F3F0]">{m.text}</p>
                </div>
              </div>
            ))}
            {ctx.chat.length === 0 ? <p className="text-xs text-[#52615D] dark:text-[#A9C9C3]">{t.emptyChat}</p> : null}
            <div ref={chatEndRef} />
          </div>
          <div className="flex gap-2">
            <input
              value={chatDraft}
              onChange={(e) => setChatDraft(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') { ctx.sendChat(chatDraft.trim()); setChatDraft(''); } }}
              placeholder={t.chatPlaceholder}
              maxLength={500}
              className="flex-1 rounded-xl border border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 bg-white dark:bg-[#041B18] px-3 py-2 text-sm"
            />
            <button
              type="button"
              onClick={() => { ctx.sendChat(chatDraft.trim()); setChatDraft(''); }}
              className="grid h-10 w-11 place-items-center rounded-xl bg-[#0D4A42] text-white"
              aria-label={t.send}
            >
              <Send className="h-4 w-4 rtl:-scale-x-100" />
            </button>
          </div>
        </div>
      ) : null}

      {/* ======== INVITE sheet (§6 invite friends) ======== */}
      {inviteOpen ? (
        <div className="df-module-card mt-2 rounded-2xl p-4">
          <div className="mb-2 flex items-center justify-between">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#093D38] dark:text-white">{t.invite}</h3>
            <button type="button" onClick={() => setInviteOpen(false)}><X className="h-4 w-4 text-[#52615D]" /></button>
          </div>
          {friendsLoading ? (
            <div className="grid place-items-center py-6"><Loader2 className="h-6 w-6 animate-spin text-[#C8962E]" /></div>
          ) : friends.length === 0 ? (
            <p className="py-4 text-center text-xs text-[#52615D] dark:text-[#A9C9C3]">{t.noFriends}</p>
          ) : (
            <div className="max-h-56 space-y-1.5 overflow-y-auto">
              {friends.map((f) => (
                <div key={f.userId} className="flex items-center gap-2 rounded-xl bg-white dark:bg-[#062924] border border-[#0D4A42]/10 px-2.5 py-2">
                  <span className="h-8 w-8 overflow-hidden rounded-full bg-[#0D4A42]/10 dark:bg-[#3EF2DF]/10">
                    <img src={usernameAvatarUrl(f.username, f.avatarV)} alt={f.displayName} className="h-full w-full object-cover" />
                  </span>
                  <span className="min-w-0 flex-1 truncate text-xs font-bold text-[#093D38] dark:text-white">{f.displayName}</span>
                  {inviteStatus[f.userId] === 'sent' ? (
                    <span className="text-[11px] font-bold text-emerald-600">{t.invited}</span>
                  ) : (
                    <button type="button" onClick={() => void inviteFriend(f.userId)} className="rounded-lg bg-gradient-to-br from-[#F3CF68] to-[#C8962E] px-3 py-1.5 text-[11px] font-bold text-[#041B18]">
                      {t.invite}
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      ) : null}

      {/* ======== VOCABULARY board (§13, mockup #9) ======== */}
      {vocabOpen ? (
        <div className="df-module-card mt-2 rounded-2xl p-4">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#093D38] dark:text-white">{t.vocab}</h3>
            <button type="button" onClick={() => setVocabOpen(false)}><X className="h-4 w-4 text-[#52615D]" /></button>
          </div>
          <div className="mb-3 flex gap-1.5">
            {([['all', t.all], ['new', t.new], ['saved', t.saved]] as const).map(([v, label]) => (
              <button key={v} type="button" onClick={() => setVocabFilter(v)}
                className={`rounded-full px-4 py-1.5 text-[11px] font-bold ${vocabFilter === v ? 'bg-gradient-to-br from-[#F3CF68] to-[#C8962E] text-[#041B18]' : 'bg-white dark:bg-[#062924] border border-[#0D4A42]/15 text-[#52615D] dark:text-[#A9C9C3]'}`}>
                {label}
              </button>
            ))}
          </div>
          {isStage ? (
            <div className="mb-3 grid grid-cols-2 gap-2">
              <input value={vocabDraft.phrase} onChange={(e) => setVocabDraft((d) => ({ ...d, phrase: e.target.value }))} placeholder={t.phrase} className="rounded-xl border border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 bg-white dark:bg-[#041B18] px-2.5 py-2 text-xs" />
              <input value={vocabDraft.meaning} onChange={(e) => setVocabDraft((d) => ({ ...d, meaning: e.target.value }))} placeholder={t.meaning} className="rounded-xl border border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 bg-white dark:bg-[#041B18] px-2.5 py-2 text-xs" />
              <input value={vocabDraft.article} onChange={(e) => setVocabDraft((d) => ({ ...d, article: e.target.value }))} placeholder={t.article} className="rounded-xl border border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 bg-white dark:bg-[#041B18] px-2.5 py-2 text-xs" />
              <input value={vocabDraft.plural} onChange={(e) => setVocabDraft((d) => ({ ...d, plural: e.target.value }))} placeholder={t.plural} className="rounded-xl border border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 bg-white dark:bg-[#041B18] px-2.5 py-2 text-xs" />
              <input value={vocabDraft.example} onChange={(e) => setVocabDraft((d) => ({ ...d, example: e.target.value }))} placeholder={t.example} className="col-span-2 rounded-xl border border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 bg-white dark:bg-[#041B18] px-2.5 py-2 text-xs" />
              <button type="button" onClick={() => void submitVocab()} disabled={vocabBusy || !vocabDraft.phrase.trim()}
                className="col-span-2 rounded-xl bg-[#0D4A42] py-2 text-xs font-bold text-white disabled:opacity-50">
                {vocabBusy ? <Loader2 className="mx-auto h-4 w-4 animate-spin" /> : <><Plus className="me-1 inline h-3.5 w-3.5" />{t.addWord}</>}
              </button>
            </div>
          ) : null}
          <div className="max-h-72 space-y-2 overflow-y-auto">
            {visibleVocab.map((v) => (
              <div key={v.id} className="flex items-center gap-3 rounded-2xl bg-white dark:bg-[#062924] border border-[#0D4A42]/12 p-3">
                <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-[#0D4A42] to-[#041B18]">
                  <span className={`text-sm font-extrabold ${v.article === 'der' ? 'text-sky-300' : v.article === 'die' ? 'text-red-300' : v.article === 'das' ? 'text-emerald-300' : 'text-[#F3CF68]'}`}>
                    {v.article ? v.article.slice(0, 2) : (v.phrase[0] || '?').toUpperCase()}
                  </span>
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-extrabold text-[#093D38] dark:text-white">
                    {v.article ? <span className={`me-1.5 rounded-md px-1.5 py-0.5 text-[10px] font-bold ${ARTICLE_COLORS[v.article] || 'bg-[#C8962E]/15 text-[#8A6A14]'}`}>{v.article}</span> : null}
                    {v.phrase} {v.plural ? <span className="text-[11px] font-semibold text-[#52615D]">({v.plural})</span> : null}
                  </p>
                  {v.meaning ? <p className="truncate text-xs text-[#52615D] dark:text-[#A9C9C3]">{v.meaning}</p> : null}
                  {v.example ? <p className="truncate text-[10px] italic text-[#52615D]/80 dark:text-[#A9C9C3]/80">“{v.example}”</p> : null}
                </div>
                <button
                  type="button"
                  onClick={() => void ctx.saveVocabToDictionary(v)}
                  disabled={Boolean(ctx.dictSaved[v.id])}
                  className={`shrink-0 rounded-xl px-3 py-2 text-[11px] font-bold ${ctx.dictSaved[v.id] ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' : 'bg-[#0D4A42] text-white'}`}
                >
                  {ctx.dictSaved[v.id] ? <><Check className="me-1 inline h-3 w-3" />{t.savedDict}</> : t.saveDict}
                </button>
              </div>
            ))}
            {visibleVocab.length === 0 ? (
              <p className="rounded-2xl bg-emerald-500/10 px-4 py-3 text-center text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                {t.emptyVocab}
              </p>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* ======== REQUEST sheet (optional introduction, §5 State 2) ======== */}
      {reqSheet && ctx.requestState === 'idle' ? (
        <div className="fixed inset-0 z-[90] grid place-items-end bg-black/45 sm:place-items-center" onClick={() => setReqSheet(false)}>
          <div className="w-full max-w-sm rounded-t-3xl bg-white dark:bg-[#062924] p-5 pb-8 sm:rounded-3xl" onClick={(e) => e.stopPropagation()}>
            <div className="mx-auto mb-4 grid h-16 w-16 place-items-center rounded-full bg-[radial-gradient(circle,rgba(229,185,79,0.35),transparent_70%)] ring-2 ring-[#E5B94F]/60">
              <Mic className="h-7 w-7 text-[#C8962E]" />
            </div>
            <h3 className="text-center text-base font-extrabold text-[#093D38] dark:text-white">{t.reqTitle}</h3>
            <p className="mt-1 text-center text-xs text-[#52615D] dark:text-[#A9C9C3]">{t.reqPendingSub}</p>
            <input
              value={reqIntro}
              onChange={(e) => setReqIntro(e.target.value)}
              placeholder={t.reqIntro}
              maxLength={140}
              className="mt-4 w-full rounded-xl border border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 bg-white dark:bg-[#041B18] px-3 py-2.5 text-sm"
            />
            <button
              type="button"
              onClick={() => { ctx.requestToSpeak(reqIntro.trim()); setReqIntro(''); setReqSheet(false); }}
              className="mt-3 w-full rounded-xl bg-gradient-to-br from-[#F3CF68] to-[#C8962E] py-3 text-sm font-extrabold text-[#041B18]"
            >
              <Radio className="me-1.5 inline h-4 w-4" /> {t.reqSend}
            </button>
            <button type="button" onClick={() => setReqSheet(false)} className="mt-2 w-full rounded-xl border border-[#0D4A42]/15 py-2.5 text-sm font-bold text-[#52615D] dark:text-[#A9C9C3]">
              {t.reqCancel}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
};
