// DeutschFlow Live Community — Find a Partner (IMG_e4f21970 + §8) & Friends/Invitations (§9).
//
// - Find a Partner: dark emerald hero with starry chat-bubble + German flag artwork,
//   clean light Soft Ivory filter sheet (Friends First, CEFR level, Online Now, Interests tag filter,
//   searchable query), real user profile cards with honest status (liveNow or lastSeenAt — NEVER
//   faked), and ALWAYS-enabled emerald "Invite to Speak" actions delivering Inbox + WS invitations.
// - Friends & Invitations: Search, All / Online Friends, Add Friend by Username, Incoming/Sent
//   friend requests AND Incoming/Sent speaking invitations (Accept / Decline / Cancel), clickable
//   profile sheets, and direct "Invite to Speak".

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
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
import { fetchFriends, sendFriendRequest, respondFriendRequest, cancelFriendRequest } from '../../services/phase3Api';
import { usernameAvatarUrl } from '../../services/accountApi';
import type { UILanguage } from '../../types/media';

const T = {
  ar: {
    partnerTitle: 'ابحث عن شريك',
    partnerSub: 'ابحث عن شخص للتدرب على الألمانية معه',
    friendsTitle: 'أصدقائي',
    friendsSub: 'تواصل مع أصدقائك وادعُهم لجلسة تحدث',
    searchPh: 'ابحث بالاسم أو الاهتمام…',
    friendsFirst: 'الأصدقاء أولاً',
    allLearners: 'كل المتعلمين',
    level: 'المستوى',
    onlineNow: 'متصل الآن',
    interestsFilter: 'الاهتمامات',
    allTopics: 'كل الاهتمامات',
    invite: 'ادعُ للتحدث',
    invited: 'أُرسلت الدعوة ✓',
    inviteFail: 'تعذر الإرسال',
    onlineInRoom: 'متصل في غرفة',
    availableInbox: 'متاح عبر الإشعارات',
    lastActive: 'آخر نشاط',
    myInterestsBtn: 'عدّل اهتمامات التحدث الخاصة بك',
    saveInterests: 'حفظ',
    interestsSaved: 'حُفظت ✓',
    empty: 'لا متعلمين مطابقين للبحث — جرّب توسيع الفلاتر.',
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
    inviteSpeak: 'ابدأ جلسة تحدث',
    noFriends: 'لا أصدقاء بعد — أضفهم من الأعلى ثم ادعُهم لجلسة تحدث.',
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
    searchPh: 'Search by name or interest…',
    friendsFirst: 'Friends First',
    allLearners: 'All Learners',
    level: 'Level',
    onlineNow: 'Online Now',
    interestsFilter: 'Interests',
    allTopics: 'All Topics',
    invite: 'Invite to Speak',
    invited: 'Invitation Sent ✓',
    inviteFail: 'Could not send',
    onlineInRoom: 'Live in room',
    availableInbox: 'Available via Inbox',
    lastActive: 'Active',
    myInterestsBtn: 'Edit your speaking interests',
    saveInterests: 'Save',
    interestsSaved: 'Saved ✓',
    empty: 'No matching learners — try broadening your filters.',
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
    noFriends: 'No friends yet — add friends above to start speaking together.',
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
    searchPh: 'Nach Name oder Interesse suchen…',
    friendsFirst: 'Freunde zuerst',
    allLearners: 'Alle Lernenden',
    level: 'Niveau',
    onlineNow: 'Jetzt online',
    interestsFilter: 'Interessen',
    allTopics: 'Alle Themen',
    invite: 'Zum Sprechen einladen',
    invited: 'Einladung gesendet ✓',
    inviteFail: 'Fehlgeschlagen',
    onlineInRoom: 'Live im Raum',
    availableInbox: 'Per Posteingang erreichbar',
    lastActive: 'Aktiv',
    myInterestsBtn: 'Eigene Sprechinteressen bearbeiten',
    saveInterests: 'Speichern',
    interestsSaved: 'Gespeichert ✓',
    empty: 'Keine passenden Lernenden — Filter erweitern.',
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
    inviteSpeak: 'Sprechstunde starten',
    noFriends: 'Noch keine Freunde — füge oben jemanden hinzu.',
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
  const diffMin = Math.max(1, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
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

export const PartnerDiscovery: React.FC<{
  lang: UILanguage;
  onBack: () => void;
  refreshKey: number;
}> = ({ lang, onBack, refreshKey }) => {
  const t = T[lang];
  const [partners, setPartners] = useState<PartnerCandidate[]>([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState('');
  const [level, setLevel] = useState('');
  const [friendsFirst, setFriendsFirst] = useState(true);
  const [onlineOnly, setOnlineOnly] = useState(false);
  const [interestFilter, setInterestFilter] = useState('');
  const [filtersExpanded, setFiltersExpanded] = useState(false);
  const [sentTo, setSentTo] = useState<Record<string, 'sent' | 'fail'>>({});
  const [editingInterests, setEditingInterests] = useState(false);
  const [myInterests, setMyInterests] = useState('');
  const [interestsSaved, setInterestsSaved] = useState(false);
  const [profileModal, setProfileModal] = useState<PartnerCandidate | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchPartnerCandidates({
        cefr: level,
        q: q.trim(),
        friendsFirst,
        interest: interestFilter,
      });
      let list = res.partners;
      if (onlineOnly) list = list.filter((p) => p.liveNow);
      setPartners(list);
    } catch {
      setPartners([]);
    } finally {
      setLoading(false);
    }
  }, [level, q, friendsFirst, onlineOnly, interestFilter]);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  const invite = async (userId: string) => {
    try {
      await sendPartnerInvitation(userId);
      setSentTo((s) => ({ ...s, [userId]: 'sent' }));
    } catch {
      setSentTo((s) => ({ ...s, [userId]: 'fail' }));
    }
    window.setTimeout(() => {
      setSentTo((s) => {
        const next = { ...s };
        delete next[userId];
        return next;
      });
    }, 5000);
  };

  const saveInterests = async () => {
    try {
      await saveMyInterests(myInterests);
      setInterestsSaved(true);
      window.setTimeout(() => {
        setInterestsSaved(false);
        setEditingInterests(false);
        void load();
      }, 1000);
    } catch {
      // keep open
    }
  };

  return (
    <div className="overflow-hidden rounded-[28px] bg-[#071C2B] shadow-2xl border border-[#3EF2DF]/15">
      {/* ======== DARK HERO HEADER (IMG_e4f21970) ======== */}
      <div className="relative bg-gradient-to-b from-[#071C2B] via-[#032F2A] to-[#064E42] px-4 pt-4 pb-7 text-white">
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
        <p className="mt-1 text-center text-xs text-white/75">{t.partnerSub}</p>

        {/* Starry speech bubble + German Flag orb artwork (IMG_e4f21970) */}
        <div className="relative mt-4 flex items-center justify-center py-2">
          <span className="absolute left-10 top-1 h-1.5 w-1.5 rounded-full bg-[#F3CF68]" />
          <span className="absolute right-12 top-3 h-1.5 w-1.5 rounded-full bg-[#3EF2DF]" />
          <span className="absolute left-1/4 bottom-1 h-1 w-1 rounded-full bg-white/70" />
          <span className="relative inline-grid h-16 w-24 place-items-center rounded-3xl bg-gradient-to-b from-[#69B4F6] to-[#3A84D0] shadow-[0_8px_24px_rgba(62,242,223,0.22)]">
            <span className="absolute -start-2 bottom-2 h-0 w-0 border-t-[10px] border-e-[12px] border-t-transparent border-e-[#3A84D0]" />
            <span className="flex gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-[#071C2B]" />
              <span className="h-2.5 w-2.5 rounded-full bg-[#071C2B]" />
              <span className="h-2.5 w-2.5 rounded-full bg-[#071C2B]" />
            </span>
          </span>
          <span className="-ms-3 translate-y-2 h-12 w-12 rounded-full border-2 border-white/80 bg-gradient-to-b from-neutral-950 via-red-600 to-amber-400 shadow-lg" />
        </div>
      </div>

      {/* ======== ROUNDED LIGHT SHEET WITH FILTERS & PARTNER CARDS ======== */}
      <div className="-mt-4 rounded-t-[28px] bg-[#F8F6EF] dark:bg-[#041B18] px-4 pt-4 pb-5 space-y-3.5">
        {/* Top filter pills matching IMG_e4f21970 */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setFriendsFirst((v) => !v)}
            className="rounded-full bg-white dark:bg-[#062924] border border-[#064E42]/15 px-3.5 py-2 text-xs font-extrabold text-[#071C2B] dark:text-white shadow-sm"
          >
            {friendsFirst ? t.friendsFirst : t.allLearners} ▾
          </button>

          <select
            value={level}
            onChange={(e) => setLevel(e.target.value)}
            className="rounded-full bg-white dark:bg-[#062924] border border-[#064E42]/15 px-3.5 py-2 text-xs font-extrabold text-[#071C2B] dark:text-white shadow-sm"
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
            className="ms-auto grid h-9 w-9 place-items-center rounded-full bg-white dark:bg-[#062924] border border-[#064E42]/15 text-[#064E42] dark:text-[#3EF2DF] shadow-sm"
            aria-label="refresh"
          >
            <RefreshCw className="h-4 w-4" />
          </button>
        </div>

        {/* Second pill strip: Online Now / Interests */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setOnlineOnly((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-extrabold transition ${
              onlineOnly
                ? 'bg-[#064E42] text-white shadow'
                : 'bg-white dark:bg-[#062924] border border-[#064E42]/15 text-[#071C2B] dark:text-white'
            }`}
          >
            <span className="h-2 w-2 rounded-full bg-emerald-500" /> {t.onlineNow}
          </button>

          <select
            value={interestFilter}
            onChange={(e) => setInterestFilter(e.target.value)}
            className="rounded-full bg-white dark:bg-[#062924] border border-[#064E42]/15 px-3.5 py-1.5 text-xs font-extrabold text-[#071C2B] dark:text-white"
          >
            <option value="">{t.interestsFilter}: {t.allTopics}</option>
            {INTEREST_TAGS.map((tag) => (
              <option key={tag} value={tag}>
                {tag}
              </option>
            ))}
          </select>
        </div>

        {/* Expandable Search & My Interests Editor */}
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

        <div className="rounded-2xl bg-white dark:bg-[#062924] border border-[#064E42]/12 px-3.5 py-2.5 shadow-sm">
          {editingInterests ? (
            <div className="flex gap-2">
              <input
                value={myInterests}
                onChange={(e) => setMyInterests(e.target.value)}
                placeholder="Reisen, Fußball, Technik…"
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

        {/* Partner Cards matching IMG_e4f21970 */}
        {loading ? (
          <div className="grid place-items-center py-8">
            <Loader2 className="h-7 w-7 animate-spin text-[#E5B94F]" />
          </div>
        ) : partners.length === 0 ? (
          <div className="rounded-2xl bg-white dark:bg-[#062924] border border-[#064E42]/12 p-6 text-center text-sm font-semibold text-[#77817E] dark:text-[#A9C9C3]">
            {t.empty}
          </div>
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {partners.slice(0, 24).map((p) => {
              const seenText = formatLastSeen(p.lastSeenAt, lang);
              return (
                <div
                  key={p.userId}
                  className="flex items-start gap-3 rounded-2xl bg-white dark:bg-[#062924] border border-[#064E42]/10 p-3.5 shadow-sm"
                >
                  <button
                    type="button"
                    onClick={() => setProfileModal(p)}
                    className="relative shrink-0"
                  >
                    <span className="block h-16 w-16 overflow-hidden rounded-full ring-2 ring-[#E5B94F]/70 bg-[#064E42]">
                      <img
                        src={usernameAvatarUrl(p.username, p.avatarV)}
                        alt={p.displayName}
                        loading="lazy"
                        className="h-full w-full object-cover"
                      />
                    </span>
                    {p.liveNow ? (
                      <span className="absolute bottom-0 end-0 h-3.5 w-3.5 rounded-full border-2 border-white dark:border-[#062924] bg-emerald-500" />
                    ) : null}
                  </button>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => setProfileModal(p)}
                        className="min-w-0 text-start"
                      >
                        <p className="truncate text-sm font-extrabold text-[#071C2B] dark:text-white">
                          {p.displayName}
                        </p>
                      </button>
                      <span className="shrink-0 rounded-full bg-[#FFF3D1] dark:bg-[#231D08] px-2.5 py-0.5 text-[11px] font-extrabold text-[#8A6A14] dark:text-[#F3CF68]">
                        {p.germanLevel || 'A1'}
                      </span>
                    </div>

                    <p className="mt-0.5 truncate text-xs font-medium text-[#77817E] dark:text-[#A9C9C3]">
                      {p.liveNow ? (
                        <span className="font-bold text-emerald-600 dark:text-emerald-400">{t.onlineInRoom}</span>
                      ) : seenText ? (
                        <span>{t.lastActive} · {seenText}</span>
                      ) : (
                        <span>{t.availableInbox}</span>
                      )}
                      {p.country ? ` · ${p.country}` : ''}
                    </p>

                    {p.interests ? (
                      <p className="mt-0.5 truncate text-[11px] text-[#77817E] dark:text-[#A9C9C3]">{p.interests}</p>
                    ) : null}

                    <div className="mt-2.5">
                      {sentTo[p.userId] === 'sent' ? (
                        <span className="block w-full rounded-full bg-emerald-500/15 py-2 text-center text-xs font-extrabold text-emerald-700 dark:text-emerald-300">
                          {t.invited}
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void invite(p.userId)}
                          className="w-full rounded-full bg-[#064E42] py-2 text-xs font-extrabold text-white shadow-sm transition hover:bg-[#032F2A]"
                        >
                          {sentTo[p.userId] === 'fail' ? t.inviteFail : t.invite}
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
        <div className="fixed inset-0 z-[90] flex items-end justify-center bg-black/55 sm:items-center" onClick={() => setProfileModal(null)}>
          <div
            className="w-full max-w-sm rounded-t-[28px] sm:rounded-[28px] bg-white dark:bg-[#062924] p-5 pb-7 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-3">
              <img
                src={usernameAvatarUrl(profileModal.username, profileModal.avatarV)}
                alt={profileModal.displayName}
                className="h-16 w-16 rounded-full object-cover ring-2 ring-[#E5B94F] bg-[#064E42]"
              />
              <div className="min-w-0 flex-1">
                <h4 className="truncate text-base font-extrabold text-[#071C2B] dark:text-white">
                  {profileModal.displayName}
                </h4>
                <p className="text-xs font-semibold text-[#77817E] dark:text-[#A9C9C3]">
                  @{profileModal.username} · {profileModal.germanLevel}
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
  username: string;
  displayName: string;
  avatarUrl: string;
  level: string | null;
  streak: number;
  weekXp: number;
  liveNow?: boolean;
  userId?: string;
}

export const FriendsTab: React.FC<{
  lang: UILanguage;
  onBack: () => void;
  refreshKey: number;
}> = ({ lang, onBack, refreshKey }) => {
  const t = T[lang];
  const ctx = useLiveRoom();
  const [friends, setFriends] = useState<FriendRow[]>([]);
  const [incoming, setIncoming] = useState<Array<{ id: number; requester_username: string; requester_display: string }>>([]);
  const [outgoing, setOutgoing] = useState<Array<{ id: number; addressee_username: string; addressee_display: string }>>([]);
  const [speakIncoming, setSpeakIncoming] = useState<PartnerInvitation[]>([]);
  const [speakOutgoing, setSpeakOutgoing] = useState<PartnerInvitation[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQ, setSearchQ] = useState('');
  const [onlineFilter, setOnlineFilter] = useState(false);
  const [addName, setAddName] = useState('');
  const [addStatus, setAddStatus] = useState('');
  const [cancelledReq, setCancelledReq] = useState<Record<number, boolean>>({});
  const [invitedFriend, setInvitedFriend] = useState<Record<string, boolean>>({});

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [f, inv, partnersRes] = await Promise.all([
        fetchFriends(),
        fetchMyInvitations().catch(() => ({ incoming: [], outgoing: [] })),
        fetchPartnerCandidates({ friendsFirst: true }).catch(() => ({ partners: [] })),
      ]);
      const partnerMap = new Map(partnersRes.partners.map((p) => [p.username, p]));
      setFriends(
        f.friends.map((x) => {
          const match = partnerMap.get(x.username);
          return {
            username: x.username,
            displayName: x.displayName,
            avatarUrl: x.avatarUrl,
            level: x.level,
            streak: x.streak,
            weekXp: x.weekXp,
            liveNow: match?.liveNow || false,
            userId: match?.userId,
          };
        })
      );
      setIncoming(f.incomingRequests);
      setOutgoing(f.outgoingRequests);
      setSpeakIncoming(inv.incoming);
      setSpeakOutgoing(inv.outgoing);
    } catch {
      setFriends([]);
      setIncoming([]);
      setOutgoing([]);
      setSpeakIncoming([]);
      setSpeakOutgoing([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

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
    try {
      let uid = friend.userId;
      if (!uid) {
        const res = await fetchPartnerCandidates({ q: friend.username });
        uid = res.partners.find((p) => p.username === friend.username)?.userId;
      }
      if (uid) {
        await sendPartnerInvitation(uid);
        setInvitedFriend((prev) => ({ ...prev, [friend.username]: true }));
        void load();
      }
    } catch {
      // handled cleanly
    }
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
            <RefreshCw className="h-4 w-4" />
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
            {t.myFriends} ({friends.length})
          </button>
          <button
            type="button"
            onClick={() => setOnlineFilter(true)}
            className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-extrabold ${
              onlineFilter ? 'bg-[#064E42] text-white' : 'bg-white dark:bg-[#062924] text-[#52615D] border border-[#064E42]/15'
            }`}
          >
            <span className="h-2 w-2 rounded-full bg-emerald-500" /> {t.onlineFriends} ({onlineFriendsCount})
          </button>
        </div>

        {loading ? (
          <div className="grid place-items-center py-8">
            <Loader2 className="h-7 w-7 animate-spin text-[#E5B94F]" />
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
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {filteredFriends.map((f) => (
                  <div
                    key={f.username}
                    className="flex flex-col items-center rounded-2xl bg-white dark:bg-[#062924] border border-[#064E42]/10 p-4 text-center shadow-sm"
                  >
                    <span className="relative block h-16 w-16 overflow-hidden rounded-full ring-2 ring-[#E5B94F]/80 bg-[#064E42]">
                      <img src={f.avatarUrl} alt={f.displayName} loading="lazy" className="h-full w-full object-cover" />
                      {f.liveNow ? (
                        <span className="absolute bottom-0 end-0 h-3.5 w-3.5 rounded-full border-2 border-white bg-emerald-500" />
                      ) : null}
                    </span>
                    <p className="mt-2.5 w-full truncate text-sm font-extrabold text-[#071C2B] dark:text-white">
                      {f.displayName}
                    </p>
                    <p className="text-[10px] font-bold text-[#77817E] dark:text-[#A9C9C3]">
                      {f.level || '—'} · {f.weekXp} {t.weekXp}
                    </p>
                    {invitedFriend[f.username] ? (
                      <span className="mt-3 block w-full rounded-full bg-emerald-500/15 py-2 text-[11px] font-extrabold text-emerald-700 dark:text-emerald-300">
                        {t.invited}
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void openPrivateRoom(f)}
                        className="mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded-full bg-[#064E42] px-3 py-2 text-[11px] font-extrabold text-white transition hover:bg-[#032F2A]"
                      >
                        <Send className="h-3 w-3 rtl:-scale-x-100" /> {t.inviteSpeak}
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};
