// DeutschFlow Phase 3 — Social Learning: Leaderboard & Friends (Brief §6).
// Social dashboard with daily/weekly/monthly rankings (global & friends),
// the friend-request workflow and privacy controls. Motivation-first design:
// weekly milestones and personal improvement — never punishment (§6.6).

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BadgeCheck,
  Clock3,
  Crown,
  Eye,
  EyeOff,
  Flame,
  Heart,
  Loader2,
  Lock,
  Search,
  Settings2,
  ShieldCheck,
  Trophy,
  UserMinus,
  UserPlus,
  Users,
} from 'lucide-react';
import {
  fetchFriends,
  fetchLeaderboard,
  fetchSocialMe,
  removeFriend,
  respondFriendRequest,
  sendFriendRequest,
  updateSocialPrivacy,
  type FriendsPayload,
  type LeaderboardEntry,
  type SocialMe,
  type SocialPrefs,
} from '../../services/phase3Api';
import { avatarUrl } from '../../services/accountApi';
import type { UILanguage } from '../../types/media';

const T = {
  ar: {
    title: 'لوحة التعلم الاجتماعي',
    subtitle: 'تقدم حقيقي، منافسة ودية، وتحفيز مستمر مع متعلمين آخرين',
    leaderboard: 'لوحة الترتيب',
    friends: 'الأصدقاء',
    privacy: 'الخصوصية',
    daily: 'يومي',
    weekly: 'أسبوعي',
    monthly: 'شهري',
    globalScope: 'عالمي',
    friendsScope: 'أصدقائي',
    rank: 'الترتيب',
    points: 'نقاط',
    activityXp: 'نشاط التعلم',
    scenarioBonus: 'سيناريوهات',
    streak: 'سلسلة',
    you: 'أنت',
    emptyLeaderboard: 'لا توجد نقاط في هذه الفترة بعد — أكمل نشاطاً تعليمياً حقيقياً لتظهر هنا!',
    searchPlaceholder: 'أضف صديقاً بالاسم المستخدم…',
    sendRequest: 'إرسال طلب',
    incoming: 'طلبات واردة',
    outgoing: 'طلبات مُرسلة',
    accept: 'قبول',
    reject: 'رفض',
    remove: 'إزالة',
    noFriends: 'لا أصدقاء بعد. أضف متعلمين لترى تقدمهم ومقارنة النشاط الأسبوعي!',
    weekXp: 'أسبوعيًا',
    level: 'المستوى',
    pending: 'بانتظار الرد',
    autoAccepted: 'أنتما صديقان الآن!',
    requestSent: 'تم إرسال الطلب ✓',
    friendRequestsDisabled: 'هذا المتعلم لا يستقبل طلبات حالياً',
    notFound: 'لا يوجد متعلم بهذا الاسم',
    privacyDesc: 'تحكم فيما يراه الآخرون عنك. لا يظهر بريدك أو بياناتك الخاصة أبداً.',
    showOnLeaderboard: 'ظهور في لوحة الترتيب',
    showDisplayName: 'إظهار اسمي المعروض',
    showLevel: 'إظهار المستوى',
    showStreak: 'إظهار السلسلة',
    allowRequests: 'استقبال طلبات الصداقة',
    saved: 'تم الحفظ ✓',
    myStats: 'إحصائياتي هذا الأسبوع',
    weekXpLabel: 'XP هذا الأسبوع',
    weekMinutesLabel: 'دقائق النشاط',
    friendsCount: 'أصدقاء',
    weeklyRank: 'ترتيبي الأسبوعي',
    scoringTitle: 'كيف تُحسب النقاط؟',
    scoringDesc: 'النقاط = نشاط تعليمي حقيقي مُسجّل على الخادم: دروس، مراجعات مفردات SM-2، قراءة، استماع، وسيناريوهات مكتملة. لا نقاط للنقر أو فتح الصفحات، ومنع مزدوج للحوافز.',
    requiresDb: 'الميزات الاجتماعية تحتاج تفعيل قاعدة البيانات (DATABASE_URL) على الخادم.',
    requiresAccount: 'سجّل حساباً باسم مستخدم لتستخدم الميزات الاجتماعية.',
    loginRequired: 'يتطلب حساباً مفعّلاً',
  },
  en: {
    title: 'Social Learning Dashboard',
    subtitle: 'Real progress, friendly competition and lasting motivation',
    leaderboard: 'Leaderboard',
    friends: 'Friends',
    privacy: 'Privacy',
    daily: 'Daily',
    weekly: 'Weekly',
    monthly: 'Monthly',
    globalScope: 'Global',
    friendsScope: 'My friends',
    rank: 'Rank',
    points: 'Points',
    activityXp: 'Learning activity',
    scenarioBonus: 'Scenarios',
    streak: 'Streak',
    you: 'You',
    emptyLeaderboard: 'No points in this period yet — complete real learning activity to appear here!',
    searchPlaceholder: 'Add a friend by username…',
    sendRequest: 'Send request',
    incoming: 'Incoming requests',
    outgoing: 'Sent requests',
    accept: 'Accept',
    reject: 'Reject',
    remove: 'Remove',
    noFriends: 'No friends yet. Add learners to compare weekly activity!',
    weekXp: 'weekly',
    level: 'Level',
    pending: 'Pending',
    autoAccepted: 'You are friends now!',
    requestSent: 'Request sent ✓',
    friendRequestsDisabled: 'This learner is not accepting requests',
    notFound: 'No learner with this username',
    privacyDesc: 'Control what others can see about you. Your email and private data are never shown.',
    showOnLeaderboard: 'Appear on the leaderboard',
    showDisplayName: 'Show my display name',
    showLevel: 'Show my level',
    showStreak: 'Show my streak',
    allowRequests: 'Allow friend requests',
    saved: 'Saved ✓',
    myStats: 'My stats this week',
    weekXpLabel: 'XP this week',
    weekMinutesLabel: 'Active minutes',
    friendsCount: 'Friends',
    weeklyRank: 'My weekly rank',
    scoringTitle: 'How are points calculated?',
    scoringDesc: 'Points = real, server-recorded learning activity: lessons, SM-2 vocabulary reviews, reading, listening and completed scenarios. No points for clicks or page views; duplicate rewards are structurally prevented.',
    requiresDb: 'Social features require the persistent database (DATABASE_URL) to be configured on the server.',
    requiresAccount: 'Sign in with a username account to use social features.',
    loginRequired: 'Account required',
  },
  de: {
    title: 'Soziales Lern-Dashboard',
    subtitle: 'Echter Fortschritt, freundschaftlicher Wettbewerb und nachhaltige Motivation',
    leaderboard: 'Rangliste',
    friends: 'Freunde',
    privacy: 'Datenschutz',
    daily: 'Täglich',
    weekly: 'Wöchentlich',
    monthly: 'Monatlich',
    globalScope: 'Global',
    friendsScope: 'Meine Freunde',
    rank: 'Rang',
    points: 'Punkte',
    activityXp: 'Lernaktivität',
    scenarioBonus: 'Szenarien',
    streak: 'Serie',
    you: 'Du',
    emptyLeaderboard: 'Noch keine Punkte in diesem Zeitraum — absolviere echte Lernaktivität!',
    searchPlaceholder: 'Freund per Benutzername hinzufügen…',
    sendRequest: 'Anfrage senden',
    incoming: 'Eingehende Anfragen',
    outgoing: 'Gesendete Anfragen',
    accept: 'Annehmen',
    reject: 'Ablehnen',
    remove: 'Entfernen',
    noFriends: 'Noch keine Freunde. Füge Lernende hinzu, um die Wochenaktivität zu vergleichen!',
    weekXp: 'wöchentlich',
    level: 'Niveau',
    pending: 'Ausstehend',
    autoAccepted: 'Ihr seid jetzt Freunde!',
    requestSent: 'Anfrage gesendet ✓',
    friendRequestsDisabled: 'Dieser Lernende nimmt keine Anfragen an',
    notFound: 'Kein Lernender mit diesem Namen',
    privacyDesc: 'Bestimme, was andere über dich sehen. Deine E-Mail und private Daten bleiben immer privat.',
    showOnLeaderboard: 'In der Rangliste erscheinen',
    showDisplayName: 'Anzeigename zeigen',
    showLevel: 'Niveau zeigen',
    showStreak: 'Serie zeigen',
    allowRequests: 'Freundschaftsanfragen erlauben',
    saved: 'Gespeichert ✓',
    myStats: 'Meine Woche',
    weekXpLabel: 'XP diese Woche',
    weekMinutesLabel: 'Aktive Minuten',
    friendsCount: 'Freunde',
    weeklyRank: 'Mein Wochenrang',
    scoringTitle: 'Wie werden Punkte berechnet?',
    scoringDesc: 'Punkte = echte, serverseitig erfasste Lernaktivität: Lektionen, SM-2-Vokabelreviews, Lesen, Hören und abgeschlossene Szenarien. Keine Punkte für Klicks; doppelte Prämien sind ausgeschlossen.',
    requiresDb: 'Soziale Funktionen benötigen die Datenbank (DATABASE_URL).',
    requiresAccount: 'Melde dich mit einem Benutzerkonto an, um soziale Funktionen zu nutzen.',
    loginRequired: 'Konto erforderlich',
  },
} as const;

type Period = 'daily' | 'weekly' | 'monthly';

function RankBadge({ rank }: { rank: number }) {
  if (rank === 1) {
    return (
      <span className="w-8 h-8 rounded-full bg-gradient-to-br from-[#F3CF68] to-[#C8962E] text-[#041B18] flex items-center justify-center font-mono-num font-extrabold shadow-md">
        <Crown className="w-4 h-4" />
      </span>
    );
  }
  const color =
    rank === 2
      ? 'from-[#D7DBE0] to-[#9DA7B2]'
      : rank === 3
        ? 'from-[#E0A878] to-[#B8743C]'
        : 'from-[#0D4A42]/12 to-[#0D4A42]/25 dark:from-[#3EF2DF]/15 dark:to-[#3EF2DF]/30 text-[#093D38] dark:text-[#CFE5E0]';
  return (
    <span className={`w-8 h-8 rounded-full bg-gradient-to-br ${color} text-white flex items-center justify-center font-mono-num font-bold text-xs`}>
      {rank}
    </span>
  );
}

export const SocialSection: React.FC<{ lang: UILanguage; onBack: () => void; embedded?: boolean }> = ({ lang, onBack, embedded = false }) => {
  const t = T[lang];
  const [tab, setTab] = useState<'leaderboard' | 'friends' | 'privacy'>('leaderboard');
  const [me, setMe] = useState<SocialMe | null>(null);
  const [meError, setMeError] = useState<string | null>(null);
  const [period, setPeriod] = useState<Period>('weekly');
  const [scope, setScope] = useState<'global' | 'friends'>('global');
  const [entries, setEntries] = useState<LeaderboardEntry[]>([]);
  const [lbLoading, setLbLoading] = useState(false);
  const [friends, setFriends] = useState<FriendsPayload | null>(null);
  const [searchUsername, setSearchUsername] = useState('');
  const [searchStatus, setSearchStatus] = useState<{ kind: 'idle' | 'sending' | 'ok' | 'pending' | 'auto' | 'error'; message?: string }>({ kind: 'idle' });
  const [privacySaving, setPrivacySaving] = useState(false);
  const [privacySavedTick, setPrivacySavedTick] = useState(false);

  const loadMe = useCallback(async () => {
    try {
      const data = await fetchSocialMe();
      setMe(data);
      setMeError(null);
    } catch (err) {
      const status = (err as { status?: number }).status;
      setMe(null);
      setMeError(
        status === 401
          ? t.loginRequired
          : (err as { code?: string }).code === 'DB_NOT_CONFIGURED'
            ? t.requiresDb
            : t.requiresAccount
      );
    }
  }, [t]);

  const loadLeaderboard = useCallback(async () => {
    setLbLoading(true);
    try {
      const res = await fetchLeaderboard({ period, scope });
      setEntries(res.entries);
    } catch {
      setEntries([]);
    } finally {
      setLbLoading(false);
    }
  }, [period, scope]);

  const loadFriends = useCallback(async () => {
    try {
      setFriends(await fetchFriends());
    } catch {
      setFriends(null);
    }
  }, []);

  useEffect(() => {
    void loadMe();
    void loadFriends();
    const syncAll = () => {
      void loadMe();
      void loadFriends();
    };
    window.addEventListener('deutschflow:friends-changed', syncAll);
    window.addEventListener('deutschflow:profile-updated', syncAll);
    return () => {
      window.removeEventListener('deutschflow:friends-changed', syncAll);
      window.removeEventListener('deutschflow:profile-updated', syncAll);
    };
  }, [loadMe, loadFriends]);

  useEffect(() => {
    if (me) void loadLeaderboard();
  }, [me, loadLeaderboard]);

  const authed = Boolean(me);

  const handleSendRequest = useCallback(
    async (username: string) => {
      if (!username.trim()) return;
      setSearchStatus({ kind: 'sending' });
      try {
        const res = await sendFriendRequest(username.trim().toLowerCase());
        if (res.autoAccepted) {
          setSearchStatus({ kind: 'auto', message: t.autoAccepted });
        } else {
          setSearchStatus({ kind: 'pending', message: t.requestSent });
        }
        setSearchUsername('');
        void loadFriends();
      } catch (err) {
        setSearchStatus({ kind: 'error', message: (err as Error).message || t.notFound });
      }
    },
    [t, loadFriends]
  );

  const handleRespond = useCallback(
    async (id: number, action: 'accept' | 'reject') => {
      try {
        await respondFriendRequest(id, action);
        void loadFriends();
        void loadMe();
      } catch {
        /* keep list as-is */
      }
    },
    [loadFriends, loadMe]
  );

  const handleRemove = useCallback(
    async (username: string) => {
      try {
        await removeFriend(username);
        void loadFriends();
      } catch {
        /* keep list */
      }
    },
    [loadFriends]
  );

  const updatePrivacy = useCallback(
    async (patch: Partial<SocialPrefs>) => {
      if (!me) return;
      setPrivacySaving(true);
      try {
        const res = await updateSocialPrivacy(patch);
        setMe({ ...me, prefs: res.prefs });
        setPrivacySavedTick(true);
        window.setTimeout(() => setPrivacySavedTick(false), 2000);
      } finally {
        setPrivacySaving(false);
      }
    },
    [me]
  );

  const myRankEntry = useMemo(() => entries.find((e) => e.isMe) || null, [entries]);

  return (
    <div className={embedded ? 'space-y-4' : 'max-w-5xl mx-auto px-3 sm:px-6 lg:px-8 pt-4 sm:pt-6 pb-32'}>
      {/* Header (hidden when embedded inside the account modal) */}
      {!embedded && (
        <div className="flex items-center justify-between gap-3 mb-4">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onBack}
              className="w-9 h-9 rounded-xl bg-white dark:bg-[#08302B] border border-[#0D4A42]/15 dark:border-[#3EF2DF]/28 flex items-center justify-center cursor-pointer hover:border-[#C8962E]"
              aria-label="back"
            >
              {lang === 'ar' ? <ArrowRight className="w-4 h-4" /> : <ArrowLeft className="w-4 h-4" />}
            </button>
            <div>
              <h1 className="text-lg sm:text-xl font-editorial font-bold text-[#093D38] dark:text-white">{t.title}</h1>
              <p className="text-xs text-[#52615D] dark:text-[#9EC5BE]">{t.subtitle}</p>
            </div>
          </div>
        </div>
      )}

      {!authed && meError && (
        <div className="mb-4 rounded-2xl bg-[#FFF9E8] dark:bg-[#3A2E05]/50 border border-[#C8962E]/35 px-4 py-3 text-sm text-[#6E4F12] dark:text-[#FBE8A6] inline-flex items-center gap-2">
          <Lock className="w-4 h-4 shrink-0" /> {meError}
        </div>
      )}

      {/* My weekly stats strip */}
      {me && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 mb-4">
          {[
            { label: t.weekXpLabel, value: me.weekXp, icon: <Trophy className="w-4 h-4" />, accent: 'text-[#C8962E] dark:text-[#E8C35A]' },
            { label: t.weekMinutesLabel, value: me.weekMinutes, icon: <Clock3 className="w-4 h-4" />, accent: 'text-[#0D4A42] dark:text-[#7FF9EB]' },
            { label: t.friendsCount, value: me.friendsCount, icon: <Users className="w-4 h-4" />, accent: 'text-[#7C2D5C] dark:text-[#DB8FB8]' },
            { label: t.weeklyRank, value: me.weeklyRank ?? '—', icon: <BadgeCheck className="w-4 h-4" />, accent: 'text-[#093D38] dark:text-white' },
          ].map((s) => (
            <div key={s.label} className="df-card rounded-2xl px-3.5 py-3">
              <p className={`inline-flex items-center gap-1.5 text-[11px] font-semibold ${s.accent}`}>
                {s.icon} {s.label}
              </p>
              <p className="text-xl font-mono-num font-extrabold text-[#093D38] dark:text-white mt-1">{s.value}</p>
            </div>
          ))}
        </div>
      )}

      {/* Tabs */}
      <div className="flex items-center gap-1.5 mb-4">
        {(
          [
            { id: 'leaderboard', label: t.leaderboard, icon: <Trophy className="w-3.5 h-3.5" /> },
            { id: 'friends', label: t.friends, icon: <Users className="w-3.5 h-3.5" /> },
            { id: 'privacy', label: t.privacy, icon: <ShieldCheck className="w-3.5 h-3.5" /> },
          ] as const
        ).map((tb) => (
          <button
            key={tb.id}
            type="button"
            onClick={() => setTab(tb.id)}
            disabled={!authed}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors disabled:opacity-50 ${
              tab === tb.id
                ? 'bg-[#093D38] text-white dark:bg-[#E8C35A] dark:text-[#041B18]'
                : 'bg-white dark:bg-[#062924] border border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 text-[#52615D] dark:text-[#CFE5E0]'
            }`}
          >
            {tb.icon}
            {tb.label}
            {tb.id === 'friends' && friends && friends.incomingRequests.length > 0 && (
              <span className="px-1.5 rounded-full bg-[#B0463C] text-white text-[10px] font-mono-num">{friends.incomingRequests.length}</span>
            )}
          </button>
        ))}
      </div>

      {/* Leaderboard */}
      {tab === 'leaderboard' && authed && (
        <div>
          <div className="flex flex-wrap items-center gap-1.5 mb-3">
            {(['daily', 'weekly', 'monthly'] as Period[]).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setPeriod(p)}
                className={`px-3 py-1.5 rounded-full text-xs font-bold cursor-pointer border transition-colors ${
                  period === p
                    ? 'bg-[#093D38] text-white dark:bg-[#E8C35A] dark:text-[#041B18] border-transparent'
                    : 'bg-white dark:bg-[#062924] border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 text-[#52615D] dark:text-[#CFE5E0]'
                }`}
              >
                {p === 'daily' ? t.daily : p === 'weekly' ? t.weekly : t.monthly}
              </button>
            ))}
            <span className="mx-1 w-px h-5 bg-[#0D4A42]/15 dark:bg-[#3EF2DF]/25" />
            {(['global', 'friends'] as const).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setScope(s)}
                className={`px-3 py-1.5 rounded-full text-xs font-bold cursor-pointer border transition-colors ${
                  scope === s
                    ? 'bg-[#0D4A42] text-white dark:bg-[#3EF2DF]/20 dark:text-[#7FF9EB] border-transparent'
                    : 'bg-white dark:bg-[#062924] border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 text-[#52615D] dark:text-[#CFE5E0]'
                }`}
              >
                {s === 'global' ? t.globalScope : t.friendsScope}
              </button>
            ))}
          </div>

          <div className="df-card rounded-2xl overflow-hidden border border-[#0D4A42]/10 dark:border-[#3EF2DF]/18">
            {lbLoading ? (
              <div className="flex items-center justify-center gap-2 py-12 text-sm text-[#52615D]">
                <Loader2 className="w-4 h-4 animate-spin" /> …
              </div>
            ) : entries.length === 0 ? (
              <p className="text-center text-sm text-[#52615D] dark:text-[#9EC5BE] py-12 px-6">{t.emptyLeaderboard}</p>
            ) : (
              <ul className="divide-y divide-[#0D4A42]/8 dark:divide-[#3EF2DF]/12">
                {entries.map((e) => (
                  <li
                    key={`${e.rank}-${e.username}`}
                    className={`flex items-center gap-3 px-3.5 py-3 ${e.isMe ? 'bg-[#E8C35A]/12 dark:bg-[#E8C35A]/10' : ''}`}
                  >
                    <RankBadge rank={e.rank} />
                    <img
                      src={e.isMe ? avatarUrl(me?.me.user_id || '') : e.avatarUrl}
                      alt=""
                      className="w-9 h-9 rounded-full object-cover border-2 border-[#E8C35A]/60 bg-[#0E4F47]"
                      onError={(ev) => {
                        ev.currentTarget.style.display = 'none';
                      }}
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-bold text-[#093D38] dark:text-white truncate">
                        {e.displayName}
                        {e.isMe && <span className="ms-1.5 text-[10px] font-bold text-[#C8962E] dark:text-[#E8C35A]">({t.you})</span>}
                      </p>
                      <p className="text-[11px] text-[#52615D] dark:text-[#9EC5BE] font-mono-num">
                        {e.level ? `${t.level} ${e.level} · ` : ''}
                        <Flame className="w-3 h-3 inline text-[#D85A40]" /> {e.streak}
                      </p>
                    </div>
                    <div className="text-end">
                      <p className="text-sm font-mono-num font-extrabold text-[#C8962E] dark:text-[#E8C35A]">
                        {e.points} <span className="text-[10px]">{t.points}</span>
                      </p>
                      <p className="text-[10px] text-[#52615D]/80 dark:text-[#9EC5BE]/80 font-mono-num">
                        {e.activityPoints} + {e.scenarioPoints}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {myRankEntry && myRankEntry.rank > 3 && (
            <div className="mt-2.5 rounded-xl bg-[#093D38]/6 dark:bg-[#3EF2DF]/8 border border-[#0D4A42]/12 dark:border-[#3EF2DF]/20 px-3.5 py-2.5 text-xs text-[#52615D] dark:text-[#9EC5BE]">
              {lang === 'ar'
                ? `موقعك الحالي ${myRankEntry.rank} — استمر بنشاط يومي بسيط وستتقدم بثبات!`
                : lang === 'de'
                ? `Dein aktueller Rang: ${myRankEntry.rank} — kleine tägliche Aktivität bringt dich stetig voran!`
                : `Your current position is ${myRankEntry.rank} — small daily activity moves you up steadily!`}
            </div>
          )}

          {/* Transparent scoring explanation */}
          <details className="mt-3 df-card rounded-xl px-3.5 py-2.5 text-xs">
            <summary className="cursor-pointer font-bold text-[#093D38] dark:text-white">{t.scoringTitle}</summary>
            <p className="mt-2 text-[#52615D] dark:text-[#9EC5BE] leading-relaxed">{t.scoringDesc}</p>
          </details>
        </div>
      )}

      {/* Friends */}
      {tab === 'friends' && authed && (
        <div className="space-y-4">
          <div className="df-card rounded-2xl p-4">
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Search className="w-4 h-4 absolute start-3 top-1/2 -translate-y-1/2 text-[#52615D]" />
                <input
                  value={searchUsername}
                  onChange={(e) => setSearchUsername(e.target.value.replace(/\s/g, '').toLowerCase())}
                  onKeyDown={(e) => e.key === 'Enter' && void handleSendRequest(searchUsername)}
                  placeholder={t.searchPlaceholder}
                  className="w-full ps-9 pe-3 py-2.5 rounded-xl bg-white dark:bg-[#062924] border border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 text-sm focus:outline-none focus:border-[#C8962E]"
                />
              </div>
              <button
                type="button"
                onClick={() => void handleSendRequest(searchUsername)}
                disabled={!searchUsername.trim() || searchStatus.kind === 'sending'}
                className="px-4 py-2.5 rounded-xl bg-[#093D38] dark:bg-[#08332E] text-white dark:text-[#E8C35A] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {searchStatus.kind === 'sending' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <UserPlus className="w-3.5 h-3.5" />}
                {t.sendRequest}
              </button>
            </div>
            {searchStatus.kind === 'error' && searchStatus.message && (
              <p className="mt-2 text-xs text-[#B0463C] dark:text-[#FF957E]">{searchStatus.message}</p>
            )}
            {searchStatus.kind === 'pending' && searchStatus.message && (
              <p className="mt-2 text-xs text-[#1F7A46] dark:text-[#7FE8B0] font-bold">{searchStatus.message}</p>
            )}
            {searchStatus.kind === 'auto' && searchStatus.message && (
              <p className="mt-2 text-xs text-[#1F7A46] dark:text-[#7FE8B0] font-bold">{searchStatus.message}</p>
            )}
          </div>

          {friends && friends.incomingRequests.length > 0 && (
            <div>
              <h3 className="text-sm font-bold text-[#093D38] dark:text-white mb-2">{t.incoming}</h3>
              <div className="space-y-2">
                {friends.incomingRequests.map((r) => (
                  <div key={r.id} className="df-card rounded-xl px-3.5 py-3 flex items-center gap-3">
                    <Users className="w-4 h-4 text-[#C8962E] shrink-0" />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-bold text-[#093D38] dark:text-white truncate">{r.requester_display}</p>
                      <p className="text-[11px] text-[#52615D] dark:text-[#9EC5BE]">@{r.requester_username}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleRespond(r.id, 'accept')}
                      className="px-3 py-1.5 rounded-lg bg-[#1F7A46] text-white text-xs font-bold cursor-pointer"
                    >
                      {t.accept}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleRespond(r.id, 'reject')}
                      className="px-3 py-1.5 rounded-lg border border-[#B0463C]/40 text-[#B0463C] text-xs font-bold cursor-pointer"
                    >
                      {t.reject}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {friends && friends.outgoingRequests.length > 0 && (
            <div>
              <h3 className="text-sm font-bold text-[#093D38] dark:text-white mb-2">{t.outgoing}</h3>
              <div className="flex flex-wrap gap-2">
                {friends.outgoingRequests.map((r) => (
                  <span key={r.id} className="px-3 py-1.5 rounded-full border border-[#C8962E]/40 text-xs text-[#C8962E] dark:text-[#E8C35A] font-semibold inline-flex items-center gap-1.5">
                    <Clock3 className="w-3 h-3" /> @{r.addressee_username} · {t.pending}
                  </span>
                ))}
              </div>
            </div>
          )}

          <div>
            <h3 className="text-sm font-bold text-[#093D38] dark:text-white mb-2">{t.friends}</h3>
            {!friends || friends.friends.length === 0 ? (
              <p className="text-xs text-[#52615D] dark:text-[#9EC5BE]">{t.noFriends}</p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {friends.friends.map((f) => (
                  <div key={f.username} className="df-card rounded-2xl px-3.5 py-3 flex items-center gap-3">
                    <img
                      src={f.avatarUrl}
                      alt=""
                      className="w-10 h-10 rounded-full object-cover border-2 border-[#E8C35A]/60 bg-[#0E4F47]"
                      onError={(ev) => {
                        ev.currentTarget.style.display = 'none';
                      }}
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-bold text-[#093D38] dark:text-white truncate">{f.displayName}</p>
                      <p className="text-[11px] text-[#52615D] dark:text-[#9EC5BE] font-mono-num">
                        @{f.username}
                        {f.level ? ` · ${t.level} ${f.level}` : ''} · <Flame className="w-3 h-3 inline text-[#D85A40]" /> {f.streak} ·{' '}
                        <strong className="text-[#C8962E] dark:text-[#E8C35A]">{f.weekXp}</strong> {t.weekXp}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleRemove(f.username)}
                      className="w-8 h-8 rounded-lg border border-[#B0463C]/30 text-[#B0463C] flex items-center justify-center cursor-pointer hover:bg-[#B0463C]/10"
                      title={t.remove}
                    >
                      <UserMinus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Privacy */}
      {tab === 'privacy' && authed && me && (
        <div className="df-card rounded-2xl p-4 sm:p-5">
          <div className="flex items-start gap-2.5 mb-4">
            <ShieldCheck className="w-5 h-5 text-[#1F7A46] dark:text-[#7FE8B0] shrink-0 mt-0.5" />
            <div>
              <h3 className="text-sm font-bold text-[#093D38] dark:text-white">{t.privacy}</h3>
              <p className="text-xs text-[#52615D] dark:text-[#9EC5BE] mt-1">{t.privacyDesc}</p>
            </div>
          </div>
          {(
            [
              { key: 'leaderboardVisible', label: t.showOnLeaderboard, icon: <Trophy className="w-4 h-4" /> },
              { key: 'showDisplayName', label: t.showDisplayName, icon: <Eye className="w-4 h-4" /> },
              { key: 'showLevel', label: t.showLevel, icon: <BadgeCheck className="w-4 h-4" /> },
              { key: 'showStreak', label: t.showStreak, icon: <Flame className="w-4 h-4" /> },
              { key: 'friendRequestsEnabled', label: t.allowRequests, icon: <UserPlus className="w-4 h-4" /> },
            ] as Array<{ key: keyof SocialPrefs; label: string; icon: React.ReactNode }>
          ).map((row) => {
            const checked = Boolean(me.prefs[row.key]);
            return (
              <label
                key={row.key}
                className="flex items-center justify-between gap-3 py-3 border-t border-[#0D4A42]/8 dark:border-[#3EF2DF]/12 cursor-pointer"
              >
                <span className="text-sm font-semibold text-[#172320] dark:text-[#E8F3F0] inline-flex items-center gap-2">
                  <span className="text-[#C8962E] dark:text-[#E8C35A]">{row.icon}</span>
                  {row.label}
                </span>
                <span className="flex items-center gap-2">
                  {privacySaving && <Loader2 className="w-3.5 h-3.5 animate-spin text-[#52615D]" />}
                  {privacySavedTick && <span className="text-[11px] text-[#1F7A46] font-bold">{t.saved}</span>}
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={(e) => void updatePrivacy({ [row.key]: e.target.checked } as Partial<SocialPrefs>)}
                    className="w-5 h-5 accent-[#0D4A42] dark:accent-[#3EF2DF] cursor-pointer"
                  />
                </span>
              </label>
            );
          })}
          <p className="text-[11px] text-[#52615D]/80 dark:text-[#9EC5BE]/80 mt-3 inline-flex items-center gap-1.5">
            <EyeOff className="w-3 h-3" />
            {lang === 'ar'
              ? 'بريدك الإلكتروني وبيانات حسابك الخاصة لا تظهر أبداً لأي مستخدم آخر.'
              : lang === 'de'
              ? 'Deine E-Mail und private Kontodaten werden nie anderen Nutzern angezeigt.'
              : 'Your email and private account data are never shown to other users.'}
          </p>
        </div>
      )}

      {/* Settings hint */}
      {authed && tab !== 'privacy' && (
        <p className="mt-4 text-[11px] text-[#52615D]/80 dark:text-[#9EC5BE]/80 inline-flex items-center gap-1.5">
          <Settings2 className="w-3 h-3" /> {t.privacyDesc}
        </p>
      )}
    </div>
  );
};
