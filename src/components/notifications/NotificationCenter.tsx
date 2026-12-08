// DeutschFlow — the unified notification center (🔔 bottom-nav destination).
// ONE private inbox for the signed-in learner:
//   • ردود المالك الخاصّة على اقتراحاتي وردودي (in-place private thread)
//   • الإشعارات العامة من إدارة المنصة (with a private quick answer box)
//   • تذكير اليوم الذكي (due SM-2 reviews, daily goal, streak) + device push
//     status with a direct shortcut to enable Duolingo-style reminders
// Opening the panel marks everything read — the bell badge disappears.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  BellOff,
  BellRing,
  Check,
  ChevronDown,
  Flame,
  GraduationCap,
  Loader2,
  Megaphone,
  Mic,
  Send,
  ShieldCheck,
  Sparkles,
  Zap,
} from 'lucide-react';
import { respondToInvitation } from '../../services/liveCommunityApi';
import {
  buildNotificationItems,
  markAllNotificationsRead,
  type NotificationCenterData,
  type NotificationItem,
} from '../../services/notificationCenter';
import { supportApi, type SupportThread } from '../../services/supportApi';
import type { UILanguage } from '../../types/media';

interface NotificationCenterProps {
  lang: UILanguage;
  userId: string;
  onBack: () => void;
  /** Jump into the app from reminder actions (review cards / home). */
  onNavigate: (target: 'home' | 'review-cards') => void;
  /** Opens the settings panel section (device push opt-in lives there). */
  onOpenNotificationSettings: () => void;
  /** Tells App the badge changed (after open-marking or replies). */
  onUnreadChange: (count: number) => void;
  /** Opens a Live Community room directly from an invitation/reminder. */
  onOpenLiveRoom?: (roomId: string) => void;
}

const T = {
  ar: {
    title: 'الإشعارات',
    subtitle: 'ردودك الخاصة، إشعارات الإدارة، وتذكيرك اليومي — في صندوق واحد',
    liveAccept: 'موافقة وانضمام', liveDecline: 'رفض', liveJoin: 'انضم الآن', liveWasDeclined: 'تم رفض الدعوة', liveHandled: 'تمت معالجة هذه الدعوة',
    back: 'العودة',
    markAll: 'تحديد الكل كمقروء',
    marked: 'تم ✓',
    empty: 'لا توجد إشعارات بعد',
    emptySub: 'ستظهر هنا ردود المالك على اقتراحاتك، الإشعارات العامة، وتذكيرك اليومي',
    ownerReply: 'رد المالك على اقتراحك',
    ownerReplyNotice: 'رد المالك على ردّك على الإشعار',
    you: 'أنت',
    owner: 'المالك',
    replyPlaceholder: 'ردّ خاص للمالك…',
    replySent: 'وصل ردّك للمالك بشكل خاص ✓',
    notice: 'إشعار عام من إدارة المنصة',
    noticeAnswered: 'ردت عليه',
    ownerAnswered: 'المالك ردّ عليك',
    noticeReplyPlaceholder: 'ردّ سري على الإدارة…',
    reminder: 'تذكير اليوم الذكي',
    dueReviews: (n: number) => `${n} كلمة بانتظار مراجعتك الآن`,
    goalLeft: (m: number) => `بقيت ${m} دقيقة لهدف اليوم`,
    goalDone: 'هدف اليوم مكتمل 🎉',
    streak: (n: number) => `سلسلة ${n} يوم`,
    startReviews: 'ابدأ المراجعة',
    goHome: 'الواجهة الرئيسية',
    pushOn: 'الإشعارات على جهازك مفعّلة — ستصلك تذكيراتك في وقتك المحدد',
    pushOff: 'فعّل التذكير اليومي على جهازك (مثل دولينجو) — نقرة واحدة من الإعدادات',
    pushSetup: 'تفعيل التذكير اليومي',
    loadFail: 'تعذر تحميل الإشعارات — أعد المحاولة.',
    privateNote: 'خاص بينك وبين إدارة المنصة فقط',
  },
  en: {
    title: 'Notifications',
    subtitle: 'Private answers, platform notices and your daily nudge — one inbox',
    liveAccept: 'Accept & join', liveDecline: 'Decline', liveJoin: 'Join now', liveWasDeclined: 'Invitation declined', liveHandled: 'Invitation already handled',
    back: 'Back',
    markAll: 'Mark all read',
    marked: 'Done ✓',
    empty: 'No notifications yet',
    emptySub: 'Owner replies to your suggestions, general notices and your daily reminder appear here',
    ownerReply: 'Owner replied to your suggestion',
    ownerReplyNotice: 'Owner replied to your notice answer',
    you: 'You',
    owner: 'Owner',
    replyPlaceholder: 'Private reply to the owner…',
    replySent: 'Your reply reached the owner privately ✓',
    notice: 'General notice from the platform',
    noticeAnswered: 'You answered',
    ownerAnswered: 'Owner answered you',
    noticeReplyPlaceholder: 'Quick private reply…',
    reminder: "Today's smart reminder",
    dueReviews: (n: number) => `${n} words are due for review now`,
    goalLeft: (m: number) => `${m} minutes left of today's goal`,
    goalDone: "Today's goal complete 🎉",
    streak: (n: number) => `${n}-day streak`,
    startReviews: 'Start reviewing',
    goHome: 'Home',
    pushOn: 'Device notifications are on — reminders arrive at your set time',
    pushOff: 'Enable daily device reminders (Duolingo-style) — one tap in settings',
    pushSetup: 'Enable daily reminders',
    loadFail: 'Could not load notifications — try again.',
    privateNote: 'Private between you and the platform owner only',
  },
  de: {
    title: 'Benachrichtigungen',
    subtitle: 'Private Antworten, Plattform-Hinweise und dein Tages-Nudge — ein Posteingang',
    liveAccept: 'Annehmen & beitreten', liveDecline: 'Ablehnen', liveJoin: 'Jetzt beitreten', liveWasDeclined: 'Einladung abgelehnt', liveHandled: 'Einladung bereits bearbeitet',
    back: 'Zurück',
    markAll: 'Alle als gelesen',
    marked: 'Erledigt ✓',
    empty: 'Noch keine Benachrichtigungen',
    emptySub: 'Antworten des Inhabers, allgemeine Hinweise und deine Tageserinnerung erscheinen hier',
    ownerReply: 'Der Inhaber hat auf deinen Vorschlag geantwortet',
    ownerReplyNotice: 'Der Inhaber hat auf deine Hinweis-Antwort geantwortet',
    you: 'Du',
    owner: 'Inhaber',
    replyPlaceholder: 'Private Antwort an den Inhaber…',
    replySent: 'Deine Antwort erreichte den Inhaber privat ✓',
    notice: 'Allgemeiner Hinweis der Plattform',
    noticeAnswered: 'Beantwortet',
    ownerAnswered: 'Inhaber hat geantwortet',
    noticeReplyPlaceholder: 'Schnelle private Antwort…',
    reminder: 'Smarte Tageserinnerung',
    dueReviews: (n: number) => `${n} Wörter sind jetzt zur Wiederholung fällig`,
    goalLeft: (m: number) => `${m} Minuten bis zum Tagesziel übrig`,
    goalDone: 'Tagesziel erreicht 🎉',
    streak: (n: number) => `${n}-Tage-Serie`,
    startReviews: 'Wiederholen starten',
    goHome: 'Start',
    pushOn: 'Geräte-Benachrichtigungen sind aktiv — Erinnerungen kommen zur gesetzten Zeit',
    pushOff: 'Tägliche Geräte-Erinnerungen aktivieren (Duolingo-Stil) — ein Tipp in den Einstellungen',
    pushSetup: 'Tageserinnerung aktivieren',
    loadFail: 'Benachrichtigungen konnten nicht geladen werden.',
    privateNote: 'Privat zwischen dir und dem Plattform-Inhaber',
  },
} as const;

function kindIcon(item: NotificationItem): typeof Megaphone {
  if (item.kind === 'notice') return Megaphone;
  if (item.kind === 'reminder') return Sparkles;
  if (item.kind === 'live-class') return GraduationCap;
  if (item.kind === 'live-reminder') return BellRing;
  if (item.kind.startsWith('live')) return Mic;
  return ShieldCheck;
}

function fmtAt(iso: string, lang: UILanguage): string {
  const locale = lang === 'ar' ? 'ar-EG' : lang === 'de' ? 'de-DE' : 'en-GB';
  const d = new Date(iso);
  return d.toLocaleDateString(locale, { day: 'numeric', month: 'short' }) +
    ' · ' + d.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
}

export const NotificationCenter: React.FC<NotificationCenterProps> = ({
  lang,
  userId,
  onBack,
  onNavigate,
  onOpenNotificationSettings,
  onUnreadChange,
  onOpenLiveRoom,
}) => {
  const t = T[lang];
  const dir = lang === 'ar' ? 'rtl' : 'ltr';
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [data, setData] = useState<NotificationCenterData | null>(null);
  const [flash, setFlash] = useState('');
  const [openThread, setOpenThread] = useState<string | null>(null);
  const [liveBusyId, setLiveBusyId] = useState<string | null>(null);

  /** Respond to a Live speaking invitation right from the bell. */
  const handleLiveRespond = useCallback(async (item: NotificationItem, decision: 'accepted' | 'declined') => {
    const invitationId = item.live?.invitationId;
    if (!invitationId) return;
    setLiveBusyId(item.id);
    try {
      const res = await respondToInvitation(invitationId, decision);
      if (decision === 'accepted' && res.roomId && onOpenLiveRoom) {
        onOpenLiveRoom(res.roomId);
        return;
      }
      void load(); // refresh statuses in place
    } catch {
      void load();
    } finally {
      setLiveBusyId(null);
    }
  }, [onOpenLiveRoom]);
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const markedRef = useRef(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const { data: d } = await buildNotificationItems(userId);
      setData(d);
      onUnreadChange(d.items.filter((i) => i.unread).length);
      // Opening the inbox IS reading it (Duolingo behaviour): stamp once per mount.
      if (!markedRef.current) {
        markedRef.current = true;
        await markAllNotificationsRead(userId, d);
        onUnreadChange(0);
      }
    } catch {
      setError(t.loadFail);
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, onUnreadChange]);

  useEffect(() => {
    void load();
  }, [load]);

  const refreshBadge = useCallback(
    (d: NotificationCenterData | null) => {
      if (d) onUnreadChange(d.items.filter((i) => i.unread).length);
    },
    [onUnreadChange]
  );

  const sendThreadReply = async (threadId: string) => {
    const text = (replyDrafts[threadId] || '').trim();
    if (!text || busy) return;
    setBusy(true);
    try {
      await supportApi.sendThreadMessage(threadId, text);
      setReplyDrafts((p) => ({ ...p, [threadId]: '' }));
      setFlash(t.replySent);
      const { data: d } = await buildNotificationItems(userId);
      setData(d);
      refreshBadge(d);
    } catch {
      setError(t.loadFail);
    } finally {
      setBusy(false);
    }
  };

  const sendNoticeReply = async (noticeId: string) => {
    const text = (replyDrafts[`notice:${noticeId}`] || '').trim();
    if (!text || busy) return;
    setBusy(true);
    try {
      await supportApi.createThread({ kind: 'notice-reply', noticeId, text });
      setReplyDrafts((p) => ({ ...p, [`notice:${noticeId}`]: '' }));
      setFlash(t.replySent);
      const { data: d } = await buildNotificationItems(userId);
      setData(d);
      refreshBadge(d);
    } catch {
      setError(t.loadFail);
    } finally {
      setBusy(false);
    }
  };

  const markAllNow = async () => {
    if (!data) return;
    await markAllNotificationsRead(userId, data);
    setData({ ...data, items: data.items.map((i) => ({ ...i, unread: false })) });
    onUnreadChange(0);
    setFlash(t.marked);
  };

  const reminder = data?.reminder || null;

  return (
    <section className="pb-28" dir={dir}>
      <div className="max-w-3xl mx-auto px-3 sm:px-6 pt-4 space-y-3.5">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-[12.5px] font-bold text-[#093D38] dark:text-[#E8C35A] cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4 rtl:rotate-180" /> {t.back}
        </button>

        {/* Header */}
        <div className="rounded-3xl bg-gradient-to-br from-[#0A463E] to-[#041B18] border border-[#E8C35A]/35 p-4 sm:p-5">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-3 min-w-0">
              <span className="w-11 h-11 rounded-2xl bg-gradient-to-br from-[#F3CF68] to-[#C8962E] flex items-center justify-center shrink-0 relative">
                <BellRing className="w-6 h-6 text-[#041B18]" />
              </span>
              <div className="min-w-0">
                <h1 className="text-base sm:text-lg font-bold text-white">{t.title}</h1>
                <p className="text-[11.5px] text-[#CFE5E0] leading-snug">{t.subtitle}</p>
              </div>
            </div>
            {data && data.items.some((i) => i.unread) && (
              <button
                type="button"
                onClick={() => void markAllNow()}
                className="px-3 py-1.5 rounded-xl bg-black/25 border border-white/15 text-[11px] font-bold text-[#E8C35A] cursor-pointer shrink-0"
              >
                {t.markAll}
              </button>
            )}
          </div>
        </div>

        {flash && (
          <p className="rounded-xl bg-emerald-500/10 border border-emerald-400/30 px-3 py-2 text-[12px] text-emerald-600 dark:text-emerald-400">
            {flash}
          </p>
        )}
        {error && !loading && (
          <p className="rounded-xl bg-red-500/10 border border-red-400/30 px-3 py-2 text-[12px] text-red-500">{error}</p>
        )}

        {loading ? (
          <div className="flex items-center justify-center py-12 text-[#52615D] dark:text-[#A9C9C3]">
            <Loader2 className="w-5 h-5 animate-spin" />
          </div>
        ) : (
          <div className="space-y-2.5">
            {!data || data.items.length === 0 ? (
              <div className="rounded-3xl bg-white dark:bg-[#07302B] border border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 p-6 text-center">
                <BellOff className="w-7 h-7 text-[#52615D] dark:text-[#A9C9C3] mx-auto mb-2" />
                <p className="text-[13px] font-bold text-[#093D38] dark:text-white">{t.empty}</p>
                <p className="text-[11.5px] text-[#52615D] dark:text-[#A9C9C3] mt-1">{t.emptySub}</p>
              </div>
            ) : (
              data.items.map((item) => {
                const Icon = kindIcon(item);
                const isReply = item.kind === 'owner-reply';
                const isNotice = item.kind === 'notice';
                const threadOpen = isReply && openThread === item.id;
                return (
                  <div
                    key={item.id}
                    className={`rounded-2xl border overflow-hidden transition-colors ${
                      item.unread
                        ? 'bg-white dark:bg-[#07302B] border-[#E8C35A]/45 shadow-[0_1px_10px_rgba(232,195,90,0.12)]'
                        : 'bg-white dark:bg-[#07302B] border-[#0D4A42]/15 dark:border-[#3EF2DF]/25'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        if (isReply) setOpenThread(threadOpen ? null : item.id);
                      }}
                      className={`w-full px-3.5 py-3 flex items-start gap-2.5 text-start ${isReply ? 'cursor-pointer hover:bg-[#0D4A42]/5 dark:hover:bg-[#3EF2DF]/5' : 'cursor-default'}`}
                    >
                      <span
                        className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                          item.kind === 'notice'
                            ? 'bg-[#E8C35A]/20 text-[#B8821D] dark:text-[#E8C35A]'
                            : item.kind === 'reminder'
                            ? 'bg-[#3EF2DF]/15 text-[#0A8F7F] dark:text-[#3EF2DF]'
                            : 'bg-[#093D38] text-[#E8C35A] dark:bg-[#0B463F]'
                        }`}
                      >
                        <Icon className="w-4 h-4" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-[12.5px] font-bold text-[#093D38] dark:text-white">{item.title}</span>
                          {item.unread && (
                            <span className="w-2 h-2 rounded-full bg-[#E8C35A] inline-block" aria-label="new" />
                          )}
                          {isNotice && item.notice?.replied && (
                            <span className="px-1.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 text-[9px] font-bold">
                              {t.noticeAnswered}
                            </span>
                          )}
                          {isNotice && item.notice?.adminReplied && (
                            <span className="px-1.5 py-0.5 rounded-full bg-[#E8C35A]/20 text-[#B8821D] dark:text-[#E8C35A] text-[9px] font-bold">
                              {t.ownerAnswered}
                            </span>
                          )}
                        </span>
                        <span className="block text-[11.5px] leading-relaxed text-[#52615D] dark:text-[#A9C9C3] mt-0.5 whitespace-pre-wrap">
                          {item.preview}
                        </span>
                        <span className="block text-[9.5px] text-[#52615D]/70 dark:text-[#A9C9C3]/70 mt-1">
                          {fmtAt(item.at, lang)}
                          {(isReply || isNotice) && ` · ${t.privateNote}`}
                        </span>
                      </span>
                      {isReply && <ChevronDown className={`w-4 h-4 text-[#52615D] shrink-0 transition-transform ${threadOpen ? 'rotate-180' : ''}`} />}
                    </button>

                    {/* Live Community actions — accept/decline/join in place */}
                    {item.live && (item.kind === 'live-invite' || item.kind === 'live-invite-result' || item.kind === 'live-class' || item.kind === 'live-room' || item.kind === 'live-reminder') && (
                      <div className="px-3.5 pb-3 flex items-center gap-2 flex-wrap">
                        {item.kind === 'live-invite' && item.live.status === 'pending' ? (
                          <>
                            <button
                              type="button"
                              disabled={liveBusyId === item.id}
                              onClick={() => void handleLiveRespond(item, 'accepted')}
                              className="rounded-xl bg-gradient-to-br from-[#F3CF68] to-[#C8962E] text-[#041B18] px-4 py-2 text-[11.5px] font-extrabold disabled:opacity-50"
                            >
                              {liveBusyId === item.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : t.liveAccept}
                            </button>
                            <button
                              type="button"
                              disabled={liveBusyId === item.id}
                              onClick={() => void handleLiveRespond(item, 'declined')}
                              className="rounded-xl bg-white dark:bg-[#062924] border border-[#0D4A42]/25 dark:border-[#3EF2DF]/25 text-[#52615D] dark:text-[#A9C9C3] px-4 py-2 text-[11.5px] font-bold disabled:opacity-50"
                            >
                              {t.liveDecline}
                            </button>
                          </>
                        ) : item.live.roomId && item.kind !== 'live-invite-result' && (item.live.status || 'accepted') !== 'declined' ? (
                          <button
                            type="button"
                            onClick={() => onOpenLiveRoom?.(item.live!.roomId!)}
                            className="rounded-xl bg-[#0D4A42] text-white px-4 py-2 text-[11.5px] font-extrabold"
                          >
                            {t.liveJoin}
                          </button>
                        ) : null}
                        {item.kind === 'live-invite-result' && item.live.result === 'declined' ? (
                          <span className="text-[10.5px] font-bold text-[#52615D] dark:text-[#A9C9C3]">{t.liveWasDeclined}</span>
                        ) : null}
                        {item.kind === 'live-invite' && item.live.status && item.live.status !== 'pending' ? (
                          <span className="text-[10.5px] font-bold text-[#52615D] dark:text-[#A9C9C3]">{t.liveHandled}</span>
                        ) : null}
                      </div>
                    )}

                    {/* Private thread expansion — continue the conversation in place */}
                    {isReply && threadOpen && item.thread && (
                      <ThreadBody
                        thread={item.thread}
                        lang={lang}
                        you={t.you}
                        owner={t.owner}
                        replyPlaceholder={t.replyPlaceholder}
                        replyValue={replyDrafts[item.thread.id] || ''}
                        onReplyChange={(v) => setReplyDrafts((p) => ({ ...p, [item.thread!.id]: v }))}
                        onSend={() => void sendThreadReply(item.thread!.id)}
                        busy={busy}
                      />
                    )}

                    {/* General notice: private quick answer box */}
                    {isNotice && item.notice && (
                      <div className="px-3.5 pb-3.5 pt-0.5">
                        <div className="flex gap-1.5">
                          <input
                            value={replyDrafts[`notice:${item.notice.id}`] || ''}
                            onChange={(e) => {
                              const nid = item.notice!.id;
                              setReplyDrafts((p) => ({ ...p, [`notice:${nid}`]: e.target.value }));
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') void sendNoticeReply(item.notice!.id);
                            }}
                            placeholder={t.noticeReplyPlaceholder}
                            className="flex-1 rounded-xl bg-[#F4F1E8] dark:bg-[#052522] border border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 px-3 py-2 text-[12px] text-[#093D38] dark:text-white outline-none focus:border-[#C8962E]"
                          />
                          <button
                            type="button"
                            disabled={busy || !(replyDrafts[`notice:${item.notice.id}`] || '').trim()}
                            onClick={() => void sendNoticeReply(item.notice!.id)}
                            className="px-3 rounded-xl bg-[#093D38] dark:bg-[#0B463F] text-[#E8C35A] disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                            aria-label="send"
                          >
                            <Send className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })
            )}

            {/* Daily reminder status card (always actionable) */}
            {reminder && (
              <div className="rounded-2xl bg-white dark:bg-[#07302B] border border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 p-3.5 space-y-2.5">
                <div className="flex items-center gap-2">
                  <span className="w-8 h-8 rounded-xl bg-[#3EF2DF]/15 flex items-center justify-center">
                    <Sparkles className="w-4 h-4 text-[#0A8F7F] dark:text-[#3EF2DF]" />
                  </span>
                  <h3 className="text-[12.5px] font-bold text-[#093D38] dark:text-white flex-1">{t.reminder}</h3>
                  {reminder.streak > 0 && (
                    <span className="px-2 py-1 rounded-full bg-orange-500/12 text-orange-600 dark:text-orange-400 text-[10px] font-bold inline-flex items-center gap-1">
                      <Flame className="w-3 h-3" /> {t.streak(reminder.streak)}
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {reminder.dueReviews > 0 ? (
                    <span className="px-2.5 py-1 rounded-full bg-[#E8C35A]/15 text-[#B8821D] dark:text-[#E8C35A] text-[11px] font-bold">
                      <Zap className="w-3 h-3 inline" /> {t.dueReviews(reminder.dueReviews)}
                    </span>
                  ) : (
                    <span className="px-2.5 py-1 rounded-full bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 text-[11px] font-bold inline-flex items-center gap-1">
                      <Check className="w-3 h-3" /> {reminder.goalDone ? t.goalDone : t.dueReviews(0)}
                    </span>
                  )}
                  {!reminder.goalDone && reminder.dailyGoalMinutes > 0 && (
                    <span className="px-2.5 py-1 rounded-full bg-[#0A8F7F]/12 text-[#0A8F7F] dark:text-[#3EF2DF] text-[11px] font-bold">
                      {t.goalLeft(Math.max(1, reminder.dailyGoalMinutes - reminder.completedMinutesToday))}
                    </span>
                  )}
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => onNavigate('review-cards')}
                    className="flex-1 py-2 rounded-xl bg-gradient-to-l from-[#0E4F47] to-[#0B3D37] text-[#E8C35A] text-[12px] font-bold cursor-pointer"
                  >
                    {t.startReviews}
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('home')}
                    className="flex-1 py-2 rounded-xl bg-white dark:bg-[#08302B] border border-[#0D4A42]/15 dark:border-[#3EF2DF]/28 text-[12px] font-bold text-[#093D38] dark:text-white cursor-pointer"
                  >
                    {t.goHome}
                  </button>
                </div>
                <div
                  className={`rounded-xl px-3 py-2 text-[11.5px] font-semibold leading-relaxed ${
                    reminder.pushEnabled
                      ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                      : 'bg-[#FFF9E8]/90 dark:bg-[#3A2E05]/45 text-[#6E4F12] dark:text-[#FBE8A6]'
                  }`}
                >
                  {reminder.pushEnabled ? (
                    <>
                      <BellRing className="w-3.5 h-3.5 inline align-[-2px]" /> {t.pushOn}
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={onOpenNotificationSettings}
                      className="underline decoration-dotted underline-offset-4 font-bold cursor-pointer"
                    >
                      <BellOff className="w-3.5 h-3.5 inline align-[-2px]" /> {t.pushOff} → {t.pushSetup}
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
};

/** In-place private conversation between this user and the owner. */
function ThreadBody(props: {
  thread: SupportThread;
  lang: UILanguage;
  you: string;
  owner: string;
  replyPlaceholder: string;
  replyValue: string;
  onReplyChange: (v: string) => void;
  onSend: () => void;
  busy: boolean;
}) {
  const dir = props.lang === 'ar' ? 'rtl' : 'ltr';
  const locale = props.lang === 'ar' ? 'ar-EG' : props.lang === 'de' ? 'de-DE' : 'en-GB';
  return (
    <div className="px-3.5 pb-3.5 space-y-2 border-t border-[#0D4A42]/10 dark:border-[#3EF2DF]/12 pt-3" dir={dir}>
      {props.thread.messages.map((m) => (
        <div
          key={m.id}
          className={`rounded-xl px-3 py-2 text-[12px] leading-relaxed max-w-[88%] ${
            m.from === 'admin'
              ? 'ms-auto bg-[#E8C35A]/12 border border-[#C8962E]/35 text-[#33453F] dark:text-[#F2E8C9]'
              : 'me-auto bg-[#F4F1E8] dark:bg-[#052522] text-[#33453F] dark:text-[#CFE5E0]'
          }`}
        >
          <span className="text-[10px] font-bold text-[#52615D] dark:text-[#A9C9C3] block mb-0.5">
            {m.from === 'admin' ? props.owner : props.you} ·{' '}
            {new Date(m.at).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })}
          </span>
          {m.text}
        </div>
      ))}
      <div className="flex gap-1.5 pt-1">
        <input
          value={props.replyValue}
          onChange={(e) => props.onReplyChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') props.onSend();
          }}
          placeholder={props.replyPlaceholder}
          className="flex-1 rounded-xl bg-[#F4F1E8] dark:bg-[#052522] border border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 px-3 py-2 text-[12px] text-[#093D38] dark:text-white outline-none focus:border-[#C8962E]"
        />
        <button
          type="button"
          disabled={props.busy || !props.replyValue.trim()}
          onClick={props.onSend}
          className="px-3.5 rounded-xl bg-gradient-to-br from-[#F3CF68] to-[#C8962E] text-[#041B18] disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
          aria-label="send"
        >
          <Send className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}
