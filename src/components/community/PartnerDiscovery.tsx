// DeutschFlow Live Community — Find a Partner (reference-matched UI + §8) & My Friends (§9).
//
// - Find a Partner:
//   * Dark emerald-to-midnight starry hero with speech-bubble + German flag artwork.
//   * Clean light Soft Ivory sheet with compact 2-row filters matching reference:
//     Row 1: Scope (All Learners default / Friends First / Friends Only), CEFR Level, Refresh/Advance.
//     Row 2: Online Now toggle pill, Interests filter, Time recency filter (Anytime / Today / Week).
//   * Partner cards matching reference: circular portrait + clean initial fallback (never broken image),
//     optional live indicator, bold display name + German flag dot + soft gold CEFR pill, honest
//     real-time availability/country/interests, and full-width deep emerald #064E42 "Invite to Speak".
// - My Friends:
//   * Unified directly with the official DeutschFlow account friendships (/api/social/friends),
//     real-time sync on main-app friend or profile changes, explicit error & retry handling,
//     All/Online filters, search, Add Friend by username, incoming/outgoing friend requests &
//     speaking invitations (Accept / Decline / Cancel), and direct "Invite to Speak".

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  Clock,
  Flame,
  Loader2,
  Mic,
  RefreshCw,
  Search,
  Send,
  SlidersHorizontal,
  Sparkles,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { useLiveRoom } from '../../services/liveRoomContext';
import { useAuth } from '../../context/AuthContext';
import {
  cancelInvitation,
  fetchMyInvitations,
  fetchPartnerCandidates,
  respondToInvitation,
  saveMyInterests,
  sendPartnerInvitation,
  type PartnerCandidate,
  type PartnerInvitation,
} from '../../services/liveCommunityApi';
import {
  cancelFriendRequest,
  fetchFriends,
  respondFriendRequest,
  sendFriendRequest,
} from '../../services/phase3Api';
import { usernameAvatarUrl } from '../../services/accountApi';
import type { UILanguage } from '../../types/media';

const T = {
  ar: {
    partnerTitle: 'ابحث عن شريك',
    partnerSub: 'ابحث عن شخص للتدرب على الألمانية معه',
    friendsTitle: 'أصدقائي',
    friendsSub: 'تواصل مع أصدقائك وادعُهم لجلسة تحدث',
    searchPh: 'ابحث بالاسم أو الدولة أو الاهتمام…',
    allLearners: 'كل المتعلمين',
    friendsFirst: 'الأصدقاء أولاً',
    onlyFriends: 'أصدقائي فقط',
    level: 'المستوى',
    onlineNow: 'متصل الآن',
    interestsFilter: 'الاهتمامات',
    allTopics: 'الكل',
    timeFilter: 'الوقت',
    timeAny: 'أي وقت',
    timeToday: 'اليوم',
    timeWeek: 'هذا الأسبوع',
    invite: 'ادعُ للتحدث',
    inviting: 'جارٍ الإرسال…',
    invited: 'أُرسلت الدعوة ✓',
    inviteExists: 'توجد دعوة معلّقة ✓',
    inviteFail: 'تعذر الإرسال — حاول مجدداً',
    onlineInRoom: 'متصل الآن',
    availableInbox: 'متاح عبر الإشعارات',
    lastActive: 'نشط',
    friendTag: 'صديق',
    myInterestsBtn: 'عدّل اهتمامات التحدث الخاصة بك',
    saveInterests: 'حفظ',
    interestsSaved: 'حُفظت ✓',
    empty: 'لا متعلمين مطابقين للبحث — جرّب توسيع الفلاتر.',
    loadFail: 'تعذر تحميل البيانات من الخادم.',
    retry: 'إعادة المحاولة',
    addFriend: 'أضف صديقاً باسم المستخدم',
    addBtn: 'إرسال',
    friendAdded: 'تم إرسال طلب الصداقة ✓',
    friendAuto: 'أصبحتما صديقين ✓',
    incomingFriends: 'طلبات صداقة واردة',
    outgoingFriends: 'طلبات صداقة مرسلة',
    incomingSpeak: 'دعوات تحدث واردة',
    outgoingSpeak: 'دعوات تحدث أرسلتها',
    accept: 'قبول',
    reject: 'رفض',
    cancelReq: 'إلغاء',
    onlineFriends: 'المتصلون',
    myFriends: 'كل الأصدقاء',
    inviteSpeak: 'ادعُ للتحدث',
    noFriends: 'لا أصدقاء بعد — أضفهم من الأعلى أو من الحساب ثم ادعُهم لجلسة تحدث.',
    cancelOk: 'أُلغيت ✓',
    weekXp: 'نقاط الأسبوع',
    totalXp: 'نقاط XP',
    streak: 'سلسلة أيام',
    back: 'عودة',
    close: 'إغلاق',
  },
  en: {
    partnerTitle: 'Find a Partner',
    partnerSub: 'Find someone to practice German with',
    friendsTitle: 'My Friends',
    friendsSub: 'Connect and invite friends to speak',
    searchPh: 'Search by name, country, or interest…',
    allLearners: 'All Learners',
    friendsFirst: 'Friends First',
    onlyFriends: 'Friends Only',
    level: 'Level',
    onlineNow: 'Online Now',
    interestsFilter: 'Interests',
    allTopics: 'All',
    timeFilter: 'Time',
    timeAny: 'Anytime',
    timeToday: 'Today',
    timeWeek: 'This Week',
    invite: 'Invite to Speak',
    inviting: 'Sending…',
    invited: 'Invitation Sent ✓',
    inviteExists: 'Invitation Pending ✓',
    inviteFail: 'Failed — Tap to retry',
    onlineInRoom: 'Online',
    availableInbox: 'Available via Inbox',
    lastActive: 'Active',
    friendTag: 'Friend',
    myInterestsBtn: 'Edit your speaking interests',
    saveInterests: 'Save',
    interestsSaved: 'Saved ✓',
    empty: 'No matching learners — try broadening your filters.',
    loadFail: 'Could not load learners right now.',
    retry: 'Retry',
    addFriend: 'Add a friend by username',
    addBtn: 'Send',
    friendAdded: 'Friend request sent ✓',
    friendAuto: 'You are now friends ✓',
    incomingFriends: 'Incoming Friend Requests',
    outgoingFriends: 'Sent Friend Requests',
    incomingSpeak: 'Incoming Speaking Invitations',
    outgoingSpeak: 'Sent Speaking Invitations',
    accept: 'Accept',
    reject: 'Decline',
    cancelReq: 'Cancel',
    onlineFriends: 'Online Now',
    myFriends: 'All Friends',
    inviteSpeak: 'Invite to Speak',
    noFriends: 'No friends yet — add friends above or in your Account panel to speak together.',
    cancelOk: 'Cancelled ✓',
    weekXp: 'Week XP',
    totalXp: 'Total XP',
    streak: 'Day streak',
    back: 'Back',
    close: 'Close',
  },
  de: {
    partnerTitle: 'Partner finden',
    partnerSub: 'Finde jemanden zum Deutsch-Üben',
    friendsTitle: 'Meine Freunde',
    friendsSub: 'Verbinde dich und lade Freunde zum Sprechen ein',
    searchPh: 'Nach Name, Land oder Interesse suchen…',
    allLearners: 'Alle Lernenden',
    friendsFirst: 'Freunde zuerst',
    onlyFriends: 'Nur Freunde',
    level: 'Niveau',
    onlineNow: 'Jetzt online',
    interestsFilter: 'Interessen',
    allTopics: 'Alle',
    timeFilter: 'Zeit',
    timeAny: 'Jederzeit',
    timeToday: 'Heute',
    timeWeek: 'Diese Woche',
    invite: 'Zum Sprechen einladen',
    inviting: 'Wird gesendet…',
    invited: 'Einladung gesendet ✓',
    inviteExists: 'Einladung ausstehend ✓',
    inviteFail: 'Fehlgeschlagen — Erneut versuchen',
    onlineInRoom: 'Online',
    availableInbox: 'Per Posteingang erreichbar',
    lastActive: 'Aktiv',
    friendTag: 'Freund',
    myInterestsBtn: 'Eigene Sprechinteressen bearbeiten',
    saveInterests: 'Speichern',
    interestsSaved: 'Gespeichert ✓',
    empty: 'Keine passenden Lernenden — Filter erweitern.',
    loadFail: 'Lernende konnten gerade nicht geladen werden.',
    retry: 'Erneut laden',
    addFriend: 'Freund nach Benutzername hinzufügen',
    addBtn: 'Senden',
    friendAdded: 'Freundschaftsanfrage gesendet ✓',
    friendAuto: 'Ihr seid jetzt Freunde ✓',
    incomingFriends: 'Eingegangene Freundesanfragen',
    outgoingFriends: 'Gesendete Freundesanfragen',
    incomingSpeak: 'Eingegangene Sprecheinladungen',
    outgoingSpeak: 'Gesendete Sprecheinladungen',
    accept: 'Annehmen',
    reject: 'Ablehnen',
    cancelReq: 'Abbrechen',
    onlineFriends: 'Jetzt online',
    myFriends: 'Alle Freunde',
    inviteSpeak: 'Zum Sprechen einladen',
    noFriends: 'Noch keine Freunde — füge oben oder im Konto jemanden hinzu.',
    cancelOk: 'Abgebrochen ✓',
    weekXp: 'Wochen-XP',
    totalXp: 'Gesamt-XP',
    streak: 'Tage-Serie',
    back: 'Zurück',
    close: 'Schließen',
  },
} as const;

const LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];
const INTEREST_TAGS = ['Reisen', 'Kultur', 'Beruf', 'Technik', 'Alltag', 'Filme', 'Fußball', 'Musik'];

function formatLastSeen(iso: string | null | undefined, lang: UILanguage): string {
  if (!iso) return '';
  const ts = new Date(iso).getTime();
  if (!Number.isFinite(ts)) return '';
  const diffMin = Math.max(1, Math.round((Date.now() - ts) / 60000));
  if (diffMin < 60) {
    return lang === 'ar' ? `منذ ${diffMin} د` : lang === 'de' ? `vor ${diffMin} Min.` : `${diffMin}m ago`;
  }
  const diffHr = Math.round(diffMin / 60);
  if (diffHr < 24) {
    return lang === 'ar' ? `منذ ${diffHr} س` : lang === 'de' ? `vor ${diffHr} Std.` : `${diffHr}h ago`;
  }
  const diffDay = Math.round(diffHr / 24);
  return lang === 'ar' ? `منذ ${diffDay} ي` : lang === 'de' ? `vor ${diffDay} T.` : `${diffDay}d ago`;
}

const AvatarThumb: React.FC<{
  src: string;
  name: string;
  liveNow?: boolean;
  sizeClass?: string;
}> = ({ src, name, liveNow, sizeClass = 'h-16 w-16' }) => {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  const initial = (name || 'D').trim().charAt(0).toUpperCase() || 'D';

  return (
    <span className={`relative inline-block shrink-0 ${sizeClass}`}>
      <span className="relative flex h-full w-full items-center justify-center overflow-hidden rounded-full ring-2 ring-[#E5B94F]/75 bg-gradient-to-br from-[#0B5A50] to-[#041E1A] text-white shadow-sm">
        <span className="text-lg font-extrabold text-[#F3CF68]">{initial}</span>
        {!failed && src ? (
          <img
            src={src}
            alt={name}
            loading="lazy"
            referrerPolicy="no-referrer"
            onError={() => setFailed(true)}
            className="absolute inset-0 h-full w-full object-cover"
          />
        ) : null}
      </span>
      {liveNow ? (
        <span className="absolute bottom-0.5 end-0.5 h-3.5 w-3.5 rounded-full border-2 border-white dark:border-[#062924] bg-emerald-500 shadow" />
      ) : null}
    </span>
  );
};

const GermanFlagDot: React.FC = () => (
  <span
    aria-hidden="true"
    className="inline-block h-3.5 w-3.5 shrink-0 rounded-full border border-black/15 bg-gradient-to-b from-neutral-900 via-red-600 to-amber-400 shadow-2xs"
  />
);

export const PartnerDiscovery: React.FC<{
  lang: UILanguage;
  onBack: () => void;
  refreshKey: number;
}> = ({ lang, onBack, refreshKey }) => {
  const t = T[lang];
  const { profileVersion } = useAuth();
  const [partners, setPartners] = useState<PartnerCandidate[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [q, setQ] = useState('');
  const [level, setLevel] = useState('');
  const [scope, setScope] = useState<'all' | 'friendsFirst' | 'onlyFriends'>('all');
  const [onlineOnly, setOnlineOnly] = useState(false);
  const [interestFilter, setInterestFilter] = useState('');
  const [timeFilter, setTimeFilter] = useState<'' | 'today' | 'week'>('');
  const [filtersExpanded, setFiltersExpanded] = useState(false);
  const [inviteStatus, setInviteStatus] = useState<Record<string, 'sending' | 'sent' | 'exists' | 'fail'>>({});
  const [editingInterests, setEditingInterests] = useState(false);
  const [myInterests, setMyInterests] = useState('');
  const [interestsSaved, setInterestsSaved] = useState(false);
  const [profileModal, setProfileModal] = useState<PartnerCandidate | null>(null);
  const [syncVersion, setSyncVersion] = useState(0);

  useEffect(() => {
    const bump = () => setSyncVersion((v) => v + 1);
    window.addEventListener('deutschflow:profile-updated', bump);
    window.addEventListener('deutschflow:friends-changed', bump);
    window.addEventListener('focus', bump);
    return () => {
      window.removeEventListener('deutschflow:profile-updated', bump);
      window.removeEventListener('deutschflow:friends-changed', bump);
      window.removeEventListener('focus', bump);
    };
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const res = await fetchPartnerCandidates({
        cefr: level,
        q: q.trim(),
        friendsFirst: scope === 'friendsFirst',
        onlyFriends: scope === 'onlyFriends',
        time: onlineOnly ? 'online' : timeFilter,
        interest: interestFilter,
      });
      setPartners(res.partners);
    } catch (err) {
      setPartners([]);
      setLoadError(err instanceof Error && err.message ? err.message : t.loadFail);
    } finally {
      setLoading(false);
    }
  }, [level, q, scope, onlineOnly, timeFilter, interestFilter, t.loadFail]);

  useEffect(() => {
    void load();
  }, [load, refreshKey, profileVersion, syncVersion]);

  const invite = async (userId: string) => {
    setInviteStatus((s) => ({ ...s, [userId]: 'sending' }));
    try {
      await sendPartnerInvitation(userId);
      setInviteStatus((s) => ({ ...s, [userId]: 'sent' }));
    } catch (err) {
      const code = (err as { code?: string })?.code;
      setInviteStatus((s) => ({ ...s, [userId]: code === 'INVITE_EXISTS' ? 'exists' : 'fail' }));
    }
    window.setTimeout(() => {
      setInviteStatus((s) => {
        const next = { ...s };
        delete next[userId];
        return next;
      });
    }, 6000);
  };

  const saveInterests = async () => {
    try {
      await saveMyInterests(myInterests);
      setInterestsSaved(true);
      window.setTimeout(() => {
        setInterestsSaved(false);
        setEditingInterests(false);
        void load();
      }, 900);
    } catch {
      // keep open
    }
  };

  return (
    <div className="overflow-hidden rounded-[28px] bg-[#071C2B] shadow-2xl border border-[#3EF2DF]/15">
      {/* ======== DARK HERO HEADER MATCHING REFERENCE ======== */}
      <div className="relative bg-gradient-to-b from-[#071C2B] via-[#032F2A] to-[#064E42] px-4 pt-4 pb-8 text-white">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onBack}
            className="grid h-9 w-9 place-items-center rounded-full bg-white/10 text-white hover:bg-white/20"
            aria-label={t.back}
          >
            {lang === 'ar' ? <ArrowRight className="h-4 w-4" /> : <ArrowLeft className="h-4 w-4" />}
          </button>
          <h2 className="text-lg font-extrabold tracking-tight">{t.partnerTitle}</h2>
          <button
            type="button"
            onClick={() => setFiltersExpanded((v) => !v)}
            className={`grid h-9 w-9 place-items-center rounded-full transition ${
              filtersExpanded ? 'bg-[#E5B94F] text-[#041B18]' : 'bg-white/10 text-white hover:bg-white/20'
            }`}
            aria-label="filters"
          >
            <SlidersHorizontal className="h-4 w-4" />
          </button>
        </div>
        <p className="mt-1 text-center text-xs text-white/80">{t.partnerSub}</p>

        {/* Starry speech bubble + German Flag orb artwork matching reference */}
        <div className="relative mt-4 flex items-center justify-center py-2">
          <span className="pointer-events-none absolute left-8 top-1 text-[#F3CF68] text-xs">✦</span>
          <span className="pointer-events-none absolute right-10 top-2 text-[#3EF2DF] text-xs">✦</span>
          <span className="pointer-events-none absolute left-14 bottom-1 h-1.5 w-1.5 rounded-full bg-[#F3CF68]/80" />
          <span className="pointer-events-none absolute right-14 bottom-2 h-1.5 w-1.5 rounded-full bg-white/60" />
          <div className="relative inline-flex items-center rounded-3xl bg-[#041E22]/55 px-5 py-2.5 ring-1 ring-white/10 shadow-[0_12px_32px_rgba(3,47,42,0.6)]">
            <span className="relative inline-grid h-14 w-20 place-items-center rounded-2xl bg-gradient-to-b from-[#77C0FC] to-[#3B82D6] shadow-[0_8px_20px_rgba(62,242,223,0.22)]">
              <span className="absolute -start-2 bottom-2 h-0 w-0 border-t-[9px] border-e-[11px] border-t-transparent border-e-[#3B82D6]" />
              <span className="flex gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-[#071C2B]" />
                <span className="h-2.5 w-2.5 rounded-full bg-[#071C2B]" />
                <span className="h-2.5 w-2.5 rounded-full bg-[#071C2B]" />
              </span>
            </span>
            <span className="-ms-3 translate-y-2.5 h-11 w-11 rounded-full border-2 border-white/85 bg-gradient-to-b from-neutral-950 via-red-600 to-amber-400 shadow-lg" />
          </div>
        </div>
      </div>

      {/* ======== ROUNDED SOFT IVORY SHEET WITH COMPACT 2-ROW FILTERS & CARDS ======== */}
      <div className="-mt-4 rounded-t-[28px] bg-[#F8F6EF] dark:bg-[#041B18] px-4 pt-4 pb-6 space-y-3">
        {/* Filter Row 1: Relation scope | CEFR level | Refresh */}
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={scope}
            onChange={(e) => setScope(e.target.value as 'all' | 'friendsFirst' | 'onlyFriends')}
            className="rounded-full bg-white dark:bg-[#062924] border border-[#064E42]/12 px-3.5 py-2 text-xs font-extrabold text-[#071C2B] dark:text-white shadow-sm"
          >
            <option value="all">{t.allLearners}</option>
            <option value="friendsFirst">{t.friendsFirst}</option>
            <option value="onlyFriends">{t.onlyFriends}</option>
          </select>

          <select
            value={level}
            onChange={(e) => setLevel(e.target.value)}
            className="rounded-full bg-white dark:bg-[#062924] border border-[#064E42]/12 px-3.5 py-2 text-xs font-extrabold text-[#071C2B] dark:text-white shadow-sm"
          >
            <option value="">{t.level}</option>
            {LEVELS.map((l) => (
              <option key={l} value={l}>
                {l}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => void load()}
            className="ms-auto grid h-9 w-9 place-items-center rounded-full bg-white dark:bg-[#062924] border border-[#064E42]/12 text-[#064E42] dark:text-[#3EF2DF] shadow-sm transition hover:border-[#064E42]/35"
            aria-label="refresh"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>

        {/* Filter Row 2: Online Now | Interests | Time */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setOnlineOnly((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-extrabold transition shadow-sm ${
              onlineOnly
                ? 'bg-[#064E42] text-white'
                : 'bg-white dark:bg-[#062924] border border-[#064E42]/12 text-[#071C2B] dark:text-white'
            }`}
          >
            <span className="h-2 w-2 rounded-full bg-emerald-500" /> {t.onlineNow}
          </button>

          <select
            value={interestFilter}
            onChange={(e) => setInterestFilter(e.target.value)}
            className="rounded-full bg-white dark:bg-[#062924] border border-[#064E42]/12 px-3.5 py-1.5 text-xs font-extrabold text-[#071C2B] dark:text-white shadow-sm"
          >
            <option value="">{t.interestsFilter}</option>
            {INTEREST_TAGS.map((tag) => (
              <option key={tag} value={tag}>
                {tag}
              </option>
            ))}
          </select>

          <select
            value={timeFilter}
            onChange={(e) => setTimeFilter(e.target.value as '' | 'today' | 'week')}
            className="rounded-full bg-white dark:bg-[#062924] border border-[#064E42]/12 px-3.5 py-1.5 text-xs font-extrabold text-[#071C2B] dark:text-white shadow-sm"
          >
            <option value="">{t.timeFilter}: {t.timeAny}</option>
            <option value="today">{t.timeToday}</option>
            <option value="week">{t.timeWeek}</option>
          </select>
        </div>

        {/* Search + Speaking Interests Editor (always expandable) */}
        {filtersExpanded || q ? (
          <div className="relative">
            <Search className="pointer-events-none absolute start-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#77817E]" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={t.searchPh}
              maxLength={40}
              className="w-full rounded-2xl border border-[#064E42]/15 bg-white dark:bg-[#062924] ps-10 pe-4 py-2.5 text-sm text-[#071C2B] dark:text-white"
            />
          </div>
        ) : null}

        {filtersExpanded || editingInterests ? (
          <div className="rounded-2xl bg-white dark:bg-[#062924] border border-[#064E42]/12 px-3.5 py-2.5 shadow-sm">
            {editingInterests ? (
              <div className="flex gap-2">
                <input
                  value={myInterests}
                  onChange={(e) => setMyInterests(e.target.value)}
                  placeholder="Reisen, Kultur, Fußball, Technik…"
                  maxLength={120}
                  className="flex-1 rounded-xl border border-[#064E42]/15 bg-[#F8F6EF] dark:bg-[#041B18] px-3 py-1.5 text-xs text-[#071C2B] dark:text-white"
                />
                <button
                  type="button"
                  onClick={() => void saveInterests()}
                  className="rounded-xl bg-[#064E42] px-3.5 py-1.5 text-xs font-bold text-white"
                >
                  {interestsSaved ? <Check className="h-4 w-4" /> : t.saveInterests}
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setEditingInterests(true)}
                className="flex w-full items-center justify-between text-xs font-bold text-[#064E42] dark:text-[#3EF2DF]"
              >
                <span className="flex items-center gap-1.5">
                  <Sparkles className="h-3.5 w-3.5 text-[#E5B94F]" /> {t.myInterestsBtn}
                </span>
                {interestsSaved ? <span className="text-emerald-600">{t.interestsSaved}</span> : null}
              </button>
            )}
          </div>
        ) : (
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setEditingInterests(true)}
              className="inline-flex items-center gap-1 text-[11px] font-bold text-[#064E42] dark:text-[#3EF2DF] hover:underline"
            >
              <Sparkles className="h-3 w-3 text-[#E5B94F]" /> {t.myInterestsBtn}
            </button>
          </div>
        )}

        {/* Partner Cards matching reference screenshot */}
        {loading ? (
          <div className="space-y-3 py-2">
            {[0, 1, 2].map((i) => (
              <div
                key={i}
                className="flex items-center gap-3 rounded-2xl bg-white/80 dark:bg-[#062924]/70 border border-[#064E42]/8 p-3.5 animate-pulse"
              >
                <span className="h-16 w-16 shrink-0 rounded-full bg-[#064E42]/12 dark:bg-white/10" />
                <div className="flex-1 space-y-2">
                  <span className="block h-3.5 w-32 rounded bg-[#064E42]/12 dark:bg-white/10" />
                  <span className="block h-2.5 w-40 rounded bg-[#064E42]/10 dark:bg-white/8" />
                  <span className="block h-8 w-full rounded-full bg-[#064E42]/12 dark:bg-white/10" />
                </div>
              </div>
            ))}
          </div>
        ) : loadError ? (
          <div className="rounded-2xl bg-white dark:bg-[#062924] border border-red-300/60 p-5 text-center space-y-2.5">
            <AlertCircle className="mx-auto h-6 w-6 text-red-500" />
            <p className="text-xs font-semibold text-red-700 dark:text-red-300">{loadError}</p>
            <button
              type="button"
              onClick={() => void load()}
              className="rounded-full bg-[#064E42] px-4 py-1.5 text-xs font-bold text-white"
            >
              {t.retry}
            </button>
          </div>
        ) : partners.length === 0 ? (
          <div className="rounded-2xl bg-white dark:bg-[#062924] border border-[#064E42]/12 p-6 text-center text-sm font-semibold text-[#77817E] dark:text-[#A9C9C3]">
            {t.empty}
          </div>
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {partners.slice(0, 30).map((p) => {
              const seenText = formatLastSeen(p.lastSeenAt, lang);
              const status = inviteStatus[p.userId];
              return (
                <div
                  key={p.userId}
                  className="flex items-start gap-3.5 rounded-2xl bg-white dark:bg-[#062924] border border-[#064E42]/10 p-3.5 shadow-sm transition hover:border-[#064E42]/25"
                >
                  <button
                    type="button"
                    onClick={() => setProfileModal(p)}
                    className="shrink-0"
                    aria-label={p.displayName}
                  >
                    <AvatarThumb
                      src={usernameAvatarUrl(p.username, p.avatarV + profileVersion)}
                      name={p.displayName}
                      liveNow={p.liveNow}
                    />
                  </button>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => setProfileModal(p)}
                        className="flex min-w-0 items-center gap-1.5 text-start"
                      >
                        <span className="truncate text-[15px] font-extrabold text-[#071C2B] dark:text-white">
                          {p.displayName}
                        </span>
                        <GermanFlagDot />
                        {p.isFriend ? (
                          <span className="shrink-0 rounded-full bg-[#064E42]/10 dark:bg-[#3EF2DF]/15 px-1.5 py-0.5 text-[9px] font-extrabold text-[#064E42] dark:text-[#3EF2DF]">
                            {t.friendTag}
                          </span>
                        ) : null}
                      </button>

                      <span className="shrink-0 rounded-full bg-[#FFF3D1] dark:bg-[#231D08] px-2.5 py-0.5 text-[11px] font-extrabold text-[#8A6A14] dark:text-[#F3CF68]">
                        {p.germanLevel || 'A1'}
                      </span>
                    </div>

                    <p className="mt-0.5 truncate text-xs font-semibold text-[#77817E] dark:text-[#A9C9C3]">
                      {p.liveNow ? (
                        <span className="font-extrabold text-emerald-600 dark:text-emerald-400">
                          {t.onlineInRoom}
                        </span>
                      ) : seenText ? (
                        <span>
                          {t.lastActive} · {seenText}
                        </span>
                      ) : (
                        <span>{t.availableInbox}</span>
                      )}
                      {p.country ? ` • ${p.country}` : ''}
                    </p>

                    <p className="mt-0.5 truncate text-[11px] text-[#77817E] dark:text-[#A9C9C3]">
                      {p.interests ? p.interests : `@${p.username}`}
                    </p>

                    <div className="mt-2.5">
                      {status === 'sent' ? (
                        <span className="block w-full rounded-full bg-emerald-500/15 py-2 text-center text-xs font-extrabold text-emerald-700 dark:text-emerald-300">
                          {t.invited}
                        </span>
                      ) : status === 'exists' ? (
                        <span className="block w-full rounded-full bg-[#FFF8E6] dark:bg-[#231D08] py-2 text-center text-xs font-extrabold text-[#8A6A14] dark:text-[#F3CF68]">
                          {t.inviteExists}
                        </span>
                      ) : (
                        <button
                          type="button"
                          disabled={status === 'sending'}
                          onClick={() => void invite(p.userId)}
                          className="inline-flex w-full items-center justify-center gap-1.5 rounded-full bg-[#064E42] py-2 text-xs font-extrabold text-white shadow-sm transition hover:bg-[#032F2A] disabled:opacity-65"
                        >
                          {status === 'sending' ? (
                            <>
                              <Loader2 className="h-3.5 w-3.5 animate-spin" /> {t.inviting}
                            </>
                          ) : status === 'fail' ? (
                            t.inviteFail
                          ) : (
                            t.invite
                          )}
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Partner Profile Detail Modal */}
      {profileModal ? (
        <div
          className="fixed inset-0 z-[90] flex items-end justify-center bg-black/55 sm:items-center"
          onClick={() => setProfileModal(null)}
        >
          <div
            className="w-full max-w-sm rounded-t-[28px] sm:rounded-[28px] bg-white dark:bg-[#062924] p-5 pb-7 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-3">
              <AvatarThumb
                src={usernameAvatarUrl(profileModal.username, profileModal.avatarV + profileVersion)}
                name={profileModal.displayName}
                liveNow={profileModal.liveNow}
              />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <h4 className="truncate text-base font-extrabold text-[#071C2B] dark:text-white">
                    {profileModal.displayName}
                  </h4>
                  <GermanFlagDot />
                </div>
                <p className="text-xs font-semibold text-[#77817E] dark:text-[#A9C9C3]">
                  @{profileModal.username}
                  {profileModal.germanLevel ? ` · ${profileModal.germanLevel}` : ''}
                  {profileModal.country ? ` · ${profileModal.country}` : ''}
                </p>
              </div>
              <button type="button" onClick={() => setProfileModal(null)} className="text-[#77817E]">
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="rounded-2xl bg-[#F8F6EF] dark:bg-[#041B18] p-3 text-center">
                <p className="text-base font-extrabold text-[#064E42] dark:text-[#3EF2DF]">{profileModal.totalXp}</p>
                <p className="text-[10px] font-bold text-[#77817E]">{t.totalXp}</p>
              </div>
              <div className="rounded-2xl bg-[#FFF8E6] dark:bg-[#231D08] p-3 text-center">
                <p className="flex items-center justify-center gap-1 text-base font-extrabold text-[#C8962E]">
                  <Flame className="h-4 w-4" /> {profileModal.streak}
                </p>
                <p className="text-[10px] font-bold text-[#77817E]">{t.streak}</p>
              </div>
            </div>

            {profileModal.interests ? (
              <div className="flex flex-wrap gap-1.5">
                {profileModal.interests
                  .split(',')
                  .map((x) => x.trim())
                  .filter(Boolean)
                  .map((tag) => (
                    <span
                      key={tag}
                      className="rounded-full bg-[#064E42]/10 dark:bg-[#3EF2DF]/15 px-3 py-1 text-xs font-bold text-[#064E42] dark:text-[#3EF2DF]"
                    >
                      {tag}
                    </span>
                  ))}
              </div>
            ) : null}

            <button
              type="button"
              onClick={() => {
                void invite(profileModal.userId);
                setProfileModal(null);
              }}
              className="w-full rounded-full bg-[#064E42] py-3 text-sm font-extrabold text-white"
            >
              <Mic className="me-1.5 inline h-4 w-4" /> {t.invite}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
};

// ============================================================================
// FRIENDS & INVITATIONS (§9 — complete friends & speaking invitations)
// ============================================================================

interface FriendRow {
  userId?: string;
  username: string;
  displayName: string;
  avatarUrl: string;
  level: string | null;
  country?: string;
  streak: number;
  weekXp: number;
  liveNow?: boolean;
}

export const FriendsTab: React.FC<{
  lang: UILanguage;
  onBack: () => void;
  refreshKey: number;
}> = ({ lang, onBack, refreshKey }) => {
  const t = T[lang];
  const ctx = useLiveRoom();
  const { profileVersion } = useAuth();
  const [friends, setFriends] = useState<FriendRow[]>([]);
  const [incoming, setIncoming] = useState<Array<{ id: number; requester_username: string; requester_display: string }>>([]);
  const [outgoing, setOutgoing] = useState<Array<{ id: number; addressee_username: string; addressee_display: string }>>([]);
  const [speakIncoming, setSpeakIncoming] = useState<PartnerInvitation[]>([]);
  const [speakOutgoing, setSpeakOutgoing] = useState<PartnerInvitation[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadedOnce, setLoadedOnce] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [searchQ, setSearchQ] = useState('');
  const [onlineFilter, setOnlineFilter] = useState(false);
  const [addName, setAddName] = useState('');
  const [addStatus, setAddStatus] = useState('');
  const [cancelledReq, setCancelledReq] = useState<Record<number, boolean>>({});
  const [invitedFriend, setInvitedFriend] = useState<Record<string, 'sending' | 'sent' | 'exists' | 'fail'>>({});
  const [syncVersion, setSyncVersion] = useState(0);

  useEffect(() => {
    const bump = () => setSyncVersion((v) => v + 1);
    window.addEventListener('deutschflow:friends-changed', bump);
    window.addEventListener('deutschflow:profile-updated', bump);
    window.addEventListener('focus', bump);
    return () => {
      window.removeEventListener('deutschflow:friends-changed', bump);
      window.removeEventListener('deutschflow:profile-updated', bump);
      window.removeEventListener('focus', bump);
    };
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const [f, inv, partnersRes] = await Promise.all([
        fetchFriends(),
        fetchMyInvitations().catch(() => ({ incoming: [], outgoing: [] })),
        fetchPartnerCandidates({ onlyFriends: true }).catch(() => ({ partners: [] })),
      ]);
      const partnerMap = new Map(partnersRes.partners.map((p) => [p.username, p]));
      setFriends(
        f.friends.map((x) => {
          const match = partnerMap.get(x.username);
          const effectiveAvatarV = (x.avatarV || match?.avatarV || 0) + profileVersion;
          return {
            userId: x.userId || match?.userId,
            username: x.username,
            displayName: x.displayName,
            avatarUrl: usernameAvatarUrl(x.username, effectiveAvatarV),
            level: x.level || match?.germanLevel || null,
            country: x.country || match?.country || '',
            streak: x.streak,
            weekXp: x.weekXp,
            liveNow: Boolean(x.liveNow || match?.liveNow),
          };
        })
      );
      setIncoming(f.incomingRequests);
      setOutgoing(f.outgoingRequests);
      setSpeakIncoming(inv.incoming);
      setSpeakOutgoing(inv.outgoing);
      setLoadedOnce(true);
    } catch (err) {
      setLoadError(err instanceof Error && err.message ? err.message : t.loadFail);
    } finally {
      setLoading(false);
    }
  }, [profileVersion, t.loadFail]);

  useEffect(() => {
    void load();
  }, [load, refreshKey, syncVersion]);

  const addFriend = async () => {
    const name = addName.trim().toLowerCase();
    if (!name) return;
    setAddStatus('');
    try {
      const res = await sendFriendRequest(name);
      setAddStatus(res.autoAccepted ? t.friendAuto : t.friendAdded);
      setAddName('');
      void load();
    } catch (err) {
      setAddStatus(err instanceof Error && err.message ? err.message : '—');
    }
  };

  const openPrivateRoom = async (friend: FriendRow) => {
    setInvitedFriend((prev) => ({ ...prev, [friend.username]: 'sending' }));
    try {
      let uid = friend.userId;
      if (!uid) {
        const res = await fetchPartnerCandidates({ q: friend.username });
        uid = res.partners.find((p) => p.username === friend.username)?.userId;
      }
      if (!uid) {
        setInvitedFriend((prev) => ({ ...prev, [friend.username]: 'fail' }));
        return;
      }
      await sendPartnerInvitation(uid);
      setInvitedFriend((prev) => ({ ...prev, [friend.username]: 'sent' }));
      void load();
    } catch (err) {
      const code = (err as { code?: string })?.code;
      setInvitedFriend((prev) => ({
        ...prev,
        [friend.username]: code === 'INVITE_EXISTS' ? 'exists' : 'fail',
      }));
    }
    window.setTimeout(() => {
      setInvitedFriend((prev) => {
        const next = { ...prev };
        delete next[friend.username];
        return next;
      });
    }, 6000);
  };

  const respondFriend = async (id: number, action: 'accept' | 'reject') => {
    await respondFriendRequest(id, action).catch(() => undefined);
    void load();
  };

  const cancelFriend = async (id: number) => {
    await cancelFriendRequest(id).catch(() => undefined);
    setCancelledReq((c) => ({ ...c, [id]: true }));
  };

  const respondSpeak = async (id: string, decision: 'accepted' | 'declined') => {
    try {
      const res = await respondToInvitation(id, decision);
      if (decision === 'accepted' && res.roomId) {
        await ctx.joinRoom(res.roomId);
        return;
      }
    } catch {
      // ignore
    }
    void load();
  };

  const cancelSpeak = async (id: string) => {
    await cancelInvitation(id).catch(() => undefined);
    void load();
  };

  const filteredFriends = useMemo(() => {
    const ql = searchQ.trim().toLowerCase();
    return friends.filter((f) => {
      if (onlineFilter && !f.liveNow) return false;
      if (ql && !f.displayName.toLowerCase().includes(ql) && !f.username.toLowerCase().includes(ql)) {
        return false;
      }
      return true;
    });
  }, [friends, searchQ, onlineFilter]);

  const onlineFriendsCount = useMemo(() => friends.filter((f) => f.liveNow).length, [friends]);

  return (
    <div className="overflow-hidden rounded-[28px] bg-[#071C2B] shadow-2xl border border-[#3EF2DF]/15">
      {/* Header */}
      <div className="bg-gradient-to-b from-[#071C2B] via-[#032F2A] to-[#064E42] px-4 pt-4 pb-6 text-white">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onBack}
            className="grid h-9 w-9 place-items-center rounded-full bg-white/10 text-white hover:bg-white/20"
            aria-label={t.back}
          >
            {lang === 'ar' ? <ArrowRight className="h-4 w-4" /> : <ArrowLeft className="h-4 w-4" />}
          </button>
          <div className="text-center">
            <h2 className="text-lg font-extrabold tracking-tight">{t.friendsTitle}</h2>
            <p className="text-xs text-white/75">{t.friendsSub}</p>
          </div>
          <button
            type="button"
            onClick={() => void load()}
            className="grid h-9 w-9 place-items-center rounded-full bg-white/10 text-white hover:bg-white/20"
            aria-label="refresh"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Body Sheet */}
      <div className="-mt-3 rounded-t-[28px] bg-[#F8F6EF] dark:bg-[#041B18] px-4 pt-4 pb-6 space-y-4">
        {/* Add friend by username */}
        <div className="rounded-2xl bg-white dark:bg-[#062924] border border-[#064E42]/12 p-3.5 shadow-sm">
          <p className="mb-2 text-[11px] font-extrabold uppercase tracking-wider text-[#77817E] dark:text-[#A9C9C3]">
            {t.addFriend}
          </p>
          <div className="flex gap-2">
            <div className="relative flex-1">
              <UserPlus className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#77817E]" />
              <input
                value={addName}
                onChange={(e) => setAddName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void addFriend();
                }}
                placeholder="username"
                maxLength={32}
                className="w-full rounded-xl border border-[#064E42]/15 bg-[#F8F6EF] dark:bg-[#041B18] ps-9 pe-3 py-2 text-sm text-[#071C2B] dark:text-white"
              />
            </div>
            <button
              type="button"
              onClick={() => void addFriend()}
              className="rounded-xl bg-gradient-to-r from-[#F3CF68] to-[#E5B94F] px-4 text-xs font-extrabold text-[#041B18]"
            >
              {t.addBtn}
            </button>
          </div>
          {addStatus ? <p className="mt-1.5 text-xs font-bold text-[#8A6A14] dark:text-[#F3CF68]">{addStatus}</p> : null}
        </div>

        {/* Search + Online / All filter */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[160px]">
            <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#77817E]" />
            <input
              value={searchQ}
              onChange={(e) => setSearchQ(e.target.value)}
              placeholder={t.searchPh}
              className="w-full rounded-full border border-[#064E42]/15 bg-white dark:bg-[#062924] ps-9 pe-3 py-2 text-xs text-[#071C2B] dark:text-white"
            />
          </div>
          <button
            type="button"
            onClick={() => setOnlineFilter(false)}
            className={`rounded-full px-3.5 py-2 text-xs font-extrabold ${
              !onlineFilter ? 'bg-[#064E42] text-white' : 'bg-white dark:bg-[#062924] text-[#52615D] border border-[#064E42]/15'
            }`}
          >
            {t.myFriends} ({loadedOnce ? friends.length : '…'})
          </button>
          <button
            type="button"
            onClick={() => setOnlineFilter(true)}
            className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-extrabold ${
              onlineFilter ? 'bg-[#064E42] text-white' : 'bg-white dark:bg-[#062924] text-[#52615D] border border-[#064E42]/15'
            }`}
          >
            <span className="h-2 w-2 rounded-full bg-emerald-500" /> {t.onlineFriends} ({loadedOnce ? onlineFriendsCount : '…'})
          </button>
        </div>

        {loading && !loadedOnce ? (
          <div className="grid place-items-center py-8">
            <Loader2 className="h-7 w-7 animate-spin text-[#E5B94F]" />
          </div>
        ) : loadError ? (
          <div className="rounded-2xl bg-white dark:bg-[#062924] border border-red-300/60 p-5 text-center space-y-2.5">
            <AlertCircle className="mx-auto h-6 w-6 text-red-500" />
            <p className="text-xs font-semibold text-red-700 dark:text-red-300">{loadError}</p>
            <button
              type="button"
              onClick={() => void load()}
              className="rounded-full bg-[#064E42] px-4 py-1.5 text-xs font-bold text-white"
            >
              {t.retry}
            </button>
          </div>
        ) : (
          <>
            {/* Incoming & Outgoing Speaking Invitations (§9) */}
            {speakIncoming.length > 0 ? (
              <div className="rounded-2xl border border-[#E5B94F]/50 bg-[#FFF8E6] dark:bg-[#231D08] p-3.5">
                <p className="mb-2 flex items-center gap-1.5 text-[11px] font-extrabold uppercase text-[#8A6A14] dark:text-[#F3CF68]">
                  <Mic className="h-3.5 w-3.5" /> {t.incomingSpeak} ({speakIncoming.length})
                </p>
                <div className="space-y-2">
                  {speakIncoming.map((inv) => (
                    <div
                      key={inv.id}
                      className="flex items-center justify-between gap-2 rounded-xl bg-white dark:bg-[#062924] px-3 py-2"
                    >
                      <span className="truncate text-xs font-bold text-[#071C2B] dark:text-white">{inv.name}</span>
                      <span className="flex gap-1.5">
                        <button
                          type="button"
                          onClick={() => void respondSpeak(inv.id, 'accepted')}
                          className="rounded-lg bg-[#064E42] px-3 py-1.5 text-[11px] font-extrabold text-white"
                        >
                          {t.accept}
                        </button>
                        <button
                          type="button"
                          onClick={() => void respondSpeak(inv.id, 'declined')}
                          className="rounded-lg border border-[#064E42]/20 px-3 py-1.5 text-[11px] font-bold text-[#77817E]"
                        >
                          {t.reject}
                        </button>
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}

            {speakOutgoing.length > 0 ? (
              <div className="rounded-2xl bg-white dark:bg-[#062924] border border-[#064E42]/12 p-3.5">
                <p className="mb-2 flex items-center gap-1.5 text-[11px] font-extrabold uppercase text-[#77817E] dark:text-[#A9C9C3]">
                  <Clock className="h-3.5 w-3.5 text-[#E5B94F]" /> {t.outgoingSpeak} ({speakOutgoing.length})
                </p>
                <div className="space-y-2">
                  {speakOutgoing.map((inv) => (
                    <div
                      key={inv.id}
                      className="flex items-center justify-between gap-2 rounded-xl bg-[#F8F6EF] dark:bg-[#041B18] px-3 py-2"
                    >
                      <span className="truncate text-xs font-bold text-[#071C2B] dark:text-white">{inv.name}</span>
                      <button
                        type="button"
                        onClick={() => void cancelSpeak(inv.id)}
                        className="rounded-lg border border-[#064E42]/20 px-3 py-1 text-[11px] font-bold text-[#77817E]"
                      >
                        {t.cancelReq}
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}

            {/* Incoming & Outgoing Friend Requests */}
            {incoming.length > 0 ? (
              <div className="rounded-2xl bg-white dark:bg-[#062924] border border-[#064E42]/12 p-3.5">
                <p className="mb-2 flex items-center gap-1.5 text-[11px] font-extrabold uppercase text-[#77817E] dark:text-[#A9C9C3]">
                  <Users className="h-3.5 w-3.5 text-[#E5B94F]" /> {t.incomingFriends} ({incoming.length})
                </p>
                <div className="space-y-2">
                  {incoming.map((r) => (
                    <div
                      key={r.id}
                      className="flex items-center justify-between gap-2 rounded-xl bg-[#F8F6EF] dark:bg-[#041B18] px-3 py-2"
                    >
                      <span className="min-w-0">
                        <span className="block truncate text-xs font-bold text-[#071C2B] dark:text-white">
                          {r.requester_display}
                        </span>
                        <span className="block text-[10px] text-[#77817E]">@{r.requester_username}</span>
                      </span>
                      <span className="flex gap-1.5">
                        <button
                          type="button"
                          onClick={() => void respondFriend(r.id, 'accept')}
                          className="rounded-lg bg-[#064E42] px-3 py-1.5 text-[11px] font-bold text-white"
                        >
                          {t.accept}
                        </button>
                        <button
                          type="button"
                          onClick={() => void respondFriend(r.id, 'reject')}
                          className="rounded-lg border border-[#064E42]/20 px-3 py-1.5 text-[11px] font-bold text-[#77817E]"
                        >
                          {t.reject}
                        </button>
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}

            {outgoing.length > 0 ? (
              <div className="rounded-2xl bg-white dark:bg-[#062924] border border-[#064E42]/12 p-3.5">
                <p className="mb-2 text-[11px] font-extrabold uppercase text-[#77817E] dark:text-[#A9C9C3]">
                  {t.outgoingFriends} ({outgoing.length})
                </p>
                <div className="space-y-2">
                  {outgoing.map((r) => (
                    <div
                      key={r.id}
                      className="flex items-center justify-between gap-2 rounded-xl bg-[#F8F6EF] dark:bg-[#041B18] px-3 py-2"
                    >
                      <span className="min-w-0 truncate text-xs font-bold text-[#071C2B] dark:text-white">
                        {r.addressee_display}{' '}
                        <span className="text-[10px] font-semibold text-[#77817E]">@{r.addressee_username}</span>
                      </span>
                      {!cancelledReq[r.id] ? (
                        <button
                          type="button"
                          onClick={() => void cancelFriend(r.id)}
                          className="rounded-lg border border-[#064E42]/20 px-3 py-1 text-[11px] font-bold text-[#77817E]"
                        >
                          {t.cancelReq}
                        </button>
                      ) : (
                        <span className="text-[11px] font-bold text-[#77817E]">{t.cancelOk}</span>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            ) : null}

            {/* My Friends Grid */}
            {filteredFriends.length === 0 ? (
              <div className="rounded-2xl bg-white dark:bg-[#062924] border border-[#064E42]/12 p-6 text-center text-sm font-semibold text-[#77817E] dark:text-[#A9C9C3]">
                {t.noFriends}
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {filteredFriends.map((f) => {
                  const invState = invitedFriend[f.username];
                  return (
                    <div
                      key={f.username}
                      className="flex items-center gap-3 rounded-2xl bg-white dark:bg-[#062924] border border-[#064E42]/10 p-3.5 shadow-sm"
                    >
                      <AvatarThumb src={f.avatarUrl} name={f.displayName} liveNow={f.liveNow} />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="flex min-w-0 items-center gap-1.5">
                            <span className="truncate text-sm font-extrabold text-[#071C2B] dark:text-white">
                              {f.displayName}
                            </span>
                            <GermanFlagDot />
                          </span>
                          <span className="shrink-0 rounded-full bg-[#FFF3D1] dark:bg-[#231D08] px-2 py-0.5 text-[10px] font-extrabold text-[#8A6A14] dark:text-[#F3CF68]">
                            {f.level || 'A1'}
                          </span>
                        </div>
                        <p className="mt-0.5 truncate text-[11px] font-semibold text-[#77817E] dark:text-[#A9C9C3]">
                          {f.liveNow ? (
                            <span className="font-bold text-emerald-600 dark:text-emerald-400">{t.onlineInRoom}</span>
                          ) : (
                            <span>@{f.username}</span>
                          )}
                          {f.country ? ` · ${f.country}` : ''} · {f.weekXp} {t.weekXp}
                        </p>

                        <div className="mt-2.5">
                          {invState === 'sent' ? (
                            <span className="block w-full rounded-full bg-emerald-500/15 py-1.5 text-center text-[11px] font-extrabold text-emerald-700 dark:text-emerald-300">
                              {t.invited}
                            </span>
                          ) : invState === 'exists' ? (
                            <span className="block w-full rounded-full bg-[#FFF8E6] dark:bg-[#231D08] py-1.5 text-center text-[11px] font-extrabold text-[#8A6A14] dark:text-[#F3CF68]">
                              {t.inviteExists}
                            </span>
                          ) : (
                            <button
                              type="button"
                              disabled={invState === 'sending'}
                              onClick={() => void openPrivateRoom(f)}
                              className="inline-flex w-full items-center justify-center gap-1.5 rounded-full bg-[#064E42] px-3 py-1.5 text-[11px] font-extrabold text-white transition hover:bg-[#032F2A] disabled:opacity-65"
                            >
                              {invState === 'sending' ? (
                                <Loader2 className="h-3 w-3 animate-spin" />
                              ) : (
                                <Send className="h-3 w-3 rtl:-scale-x-100" />
                              )}
                              {invState === 'fail' ? t.inviteFail : t.inviteSpeak}
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};
