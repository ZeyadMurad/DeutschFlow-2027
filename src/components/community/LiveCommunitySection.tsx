// DeutschFlow Live Community — reference-faithful Home & Hub (§4 + IMG_738f3cbe).
//
// Composition:
// - Dark emerald/midnight hero with Berlin skyline artwork (/assets/illustrations/culture.webp),
//   German flag ribbon, luminous golden microphone orb (/assets/illustrations/community.webp),
//   "DeutschFlow Live Community", "Speak. Connect. Improve.", and Champagne Gold CTA.
// - 4 Feature Navigation cards: Live Rooms · Find a Partner · My Friends · My Classes.
// - Live Invitations banner when incoming invitations exist.
// - Available Live Rooms preview with square covers, participant avatars, real online counts, and Join.
// - Speaking Activity & Progress stats (real backend counts only — zero invented stats).

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CalendarClock,
  Clock,
  Crown,
  Film,
  GraduationCap,
  Handshake,
  Loader2,
  Mic,
  Plus,
  Radio,
  RefreshCw,
  Sparkles,
  UserRound,
  Users,
} from 'lucide-react';
import { useLiveRoom } from '../../services/liveRoomContext';
import {
  fetchLiveCapabilities,
  fetchLiveRooms,
  fetchMyInvitations,
  fetchSpeakingHistory,
  respondToInvitation,
  type LiveRoom,
  type PartnerInvitation,
  type SpeakingHistoryResponse,
} from '../../services/liveCommunityApi';
import { avatarUrl, fetchAccountMe, usernameAvatarUrl, type AccountProfile } from '../../services/accountApi';
import { useAuth } from '../../context/AuthContext';
import type { UILanguage } from '../../types/media';
import tileLiveRooms from '../../assets/images/tile_live_rooms_1796859253477.jpg';
import tileFindPartner from '../../assets/images/tile_find_partner_1796859252950.jpg';
import tileMyFriends from '../../assets/images/tile_my_friends_1796859253962.jpg';
import tileMyClasses from '../../assets/images/tile_my_classes_1796859253413.jpg';
import { RoomsDiscovery } from './RoomsDiscovery';
import { PartnerDiscovery, FriendsTab } from './PartnerDiscovery';
import { ClassesTab } from './ClassesTab';
import { RoomScreen } from './RoomScreen';
import { RecordingsLibraryModal } from './RecordingControlsAndModal';

const T = {
  ar: {
    brand: 'DeutschFlow',
    heroTitle: 'DeutschFlow Live Community',
    heroSub: 'تحدث. تواصل. تقدّم.',
    heroLine: 'تدرّب على الألمانية مع أصدقائك وزملائك ومعلميك — في غرف صوتية حية.',
    enter: 'دخول المجتمع',
    liveRooms: 'الغرف الحية',
    liveRoomsSub: 'انضم وتحدث الآن',
    findPartner: 'ابحث عن شريك',
    findPartnerSub: 'تحدث ثنائي 1-to-1',
    myFriends: 'أصدقائي',
    myFriendsSub: 'تواصلوا معاً',
    myClasses: 'فصولي',
    myClassesSub: 'تدرّب مباشرة مع معلمك',
    availableRooms: 'الغرف المتاحة',
    viewAll: 'عرض الكل',
    createRoom: 'أنشئ غرفة',
    join: 'دخول',
    online: 'متصل',
    speakers: 'متحدث',
    live: 'مباشر',
    scheduled: 'مجدولة',
    noRooms: 'لا توجد غرف مفتوحة حالياً — كن أول من يفتح غرفة!',
    invites: 'دعوات تحدث واردة — تنتهي خلال 5 دقائق',
    accept: 'قبول',
    decline: 'رفض',
    activity: 'نشاط التحدث والتقدم',
    minutes: 'دقيقة',
    asHost: 'مضيفاً',
    asSpeaker: 'متحدثاً',
    asListener: 'مستمعاً',
    noActivity: 'لا جلسات بعد — أول غرفة تبدأها تكتب أول سطر في سجلك.',
    totalSessions: 'جلسة تحدث',
    totalMinutes: 'دقائق التحدث',
    roomsAttended: 'غرفة حضرتها',
    feedbackCount: 'تقييمات المعلم',
    topicsPracticed: 'مواضيع تدربت عليها',
    back: 'عودة',
    offline: 'خدمة المجتمع غير متاحة مؤقتاً — تحقق من الاتصال.',
    rejoin: 'إعادة الانضمام',
    ownerLiveBannerTitle: 'غرفتك ما زالت مفتوحة مباشر الآن — يمكنك إعادة الانضمام',
    ownerLiveRejoinBtn: 'إعادة الانضمام للغرفة',
    recordings: 'التسجيلات',
  },
  en: {
    brand: 'DeutschFlow',
    heroTitle: 'DeutschFlow Live Community',
    heroSub: 'Speak. Connect. Improve.',
    heroLine: 'Practice German with friends, classmates, and teachers in live audio rooms.',
    enter: 'Enter Community',
    liveRooms: 'Live Rooms',
    liveRoomsSub: 'Join & Speak',
    findPartner: 'Find a Partner',
    findPartnerSub: 'Chat 1-to-1',
    myFriends: 'My Friends',
    myFriendsSub: 'Connect Together',
    myClasses: 'My Classes',
    myClassesSub: 'Practice Live',
    availableRooms: 'Available Rooms',
    viewAll: 'View All',
    createRoom: 'Create Room',
    join: 'Join',
    online: 'online',
    speakers: 'speakers',
    live: 'Live',
    scheduled: 'Scheduled',
    noRooms: 'No live rooms open right now — open the first room!',
    invites: 'Incoming speaking invitations — expire in 5 minutes',
    accept: 'Accept',
    decline: 'Decline',
    activity: 'Speaking Activity & Progress',
    minutes: 'min',
    asHost: 'as host',
    asSpeaker: 'as speaker',
    asListener: 'as listener',
    noActivity: 'No sessions yet — joining your first room starts your speaking log.',
    totalSessions: 'Sessions',
    totalMinutes: 'Speaking min',
    roomsAttended: 'Rooms',
    feedbackCount: 'Feedback',
    topicsPracticed: 'Topics practiced',
    back: 'Back',
    offline: 'Community service is currently unavailable — check your connection.',
    rejoin: 'Rejoin',
    ownerLiveBannerTitle: 'Your room is still live — you can rejoin anytime',
    ownerLiveRejoinBtn: 'Rejoin Room',
    recordings: 'Recordings',
  },
  de: {
    brand: 'DeutschFlow',
    heroTitle: 'DeutschFlow Live Community',
    heroSub: 'Sprechen. Verbinden. Verbessern.',
    heroLine: 'Übe Deutsch mit Freunden, Mitschülern und Lehrkräften in Live-Audioräumen.',
    enter: 'Community betreten',
    liveRooms: 'Live-Räume',
    liveRoomsSub: 'Beitreten & Sprechen',
    findPartner: 'Partner finden',
    findPartnerSub: '1-zu-1 sprechen',
    myFriends: 'Meine Freunde',
    myFriendsSub: 'Gemeinsam üben',
    myClasses: 'Meine Klassen',
    myClassesSub: 'Live unterrichtet',
    availableRooms: 'Verfügbare Räume',
    viewAll: 'Alle ansehen',
    createRoom: 'Raum erstellen',
    join: 'Beitreten',
    online: 'online',
    speakers: 'Sprecher',
    live: 'Live',
    scheduled: 'Geplant',
    noRooms: 'Gerade keine Live-Räume offen — starte den ersten Raum!',
    invites: 'Eingegangene Sprecheinladungen — laufen in 5 Min. ab',
    accept: 'Annehmen',
    decline: 'Ablehnen',
    activity: 'Sprechaktivität & Fortschritt',
    minutes: 'Min.',
    asHost: 'als Gastgeber',
    asSpeaker: 'als Sprecher',
    asListener: 'als Zuhörer',
    noActivity: 'Noch keine Sitzungen — dein erster Raum startet deinen Verlauf.',
    totalSessions: 'Sitzungen',
    totalMinutes: 'Sprechmin.',
    roomsAttended: 'Räume',
    feedbackCount: 'Feedback',
    topicsPracticed: 'Geübte Themen',
    back: 'Zurück',
    offline: 'Community-Dienst vorübergehend nicht erreichbar.',
    rejoin: 'Erneut beitreten',
    ownerLiveBannerTitle: 'Dein Raum ist noch live — du kannst jederzeit wieder beitreten',
    ownerLiveRejoinBtn: 'Raum wieder betreten',
    recordings: 'Aufnahmen',
  },
} as const;

type CommunityTab = 'landing' | 'rooms' | 'partner' | 'friends' | 'classes';

function roomFallbackCover(room: LiveRoom): string {
  if (room.roomType === 'class') return '/assets/illustrations/podcasts.webp';
  if (room.roomType === 'friends') return '/assets/illustrations/community.webp';
  return '/assets/illustrations/culture.webp';
}

export const LiveCommunitySection: React.FC<{
  lang: UILanguage;
  onBack: () => void;
  initialTab?: CommunityTab;
  deepLinkRoomId?: string;
  onRoomConsumed?: () => void;
}> = ({ lang, onBack, initialTab = 'landing', deepLinkRoomId, onRoomConsumed }) => {
  const t = T[lang];
  const ctx = useLiveRoom();
  const { profileVersion } = useAuth();
  const [tab, setTab] = useState<CommunityTab>(initialTab);
  const [openCreateOnRooms, setOpenCreateOnRooms] = useState(false);
  const [capabilitiesOk, setCapabilitiesOk] = useState(true);
  const [invites, setInvites] = useState<PartnerInvitation[]>([]);
  const [rooms, setRooms] = useState<LiveRoom[]>([]);
  const [roomsLoading, setRoomsLoading] = useState(true);
  const [history, setHistory] = useState<SpeakingHistoryResponse | null>(null);
  const [me, setMe] = useState<AccountProfile | null>(null);
  const [meAvatarFailed, setMeAvatarFailed] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [wsInviteToast, setWsInviteToast] = useState<string>('');
  const [recordingsOpen, setRecordingsOpen] = useState(false);

  const loadLanding = useCallback(async () => {
    try {
      const cap = await fetchLiveCapabilities();
      setCapabilitiesOk(cap.enabled);
      if (cap.enabled) {
        const [inv, rms, hist, acct] = await Promise.all([
          fetchMyInvitations().catch(() => ({ incoming: [], outgoing: [] })),
          fetchLiveRooms({}),
          fetchSpeakingHistory().catch(() => null),
          fetchAccountMe().catch(() => null),
        ]);
        setInvites(inv.incoming);
        setRooms(rms.rooms.slice(0, 4));
        if (hist) setHistory(hist);
        if (acct?.profile) {
          setMe(acct.profile);
          setMeAvatarFailed(false);
        }
      }
    } catch {
      setCapabilitiesOk(false);
    } finally {
      setRoomsLoading(false);
    }
  }, []);

  useEffect(() => {
    return () => ctx.setRoomViewOpen(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    void loadLanding();
    if (deepLinkRoomId) {
      onRoomConsumed?.();
      void ctx.joinRoom(deepLinkRoomId);
    }
    const poll = window.setInterval(() => void loadLanding(), 20_000);
    return () => window.clearInterval(poll);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadLanding, deepLinkRoomId, refreshKey, profileVersion]);

  useEffect(() => {
    const bumpRefresh = () => {
      setRefreshKey((k) => k + 1);
      void loadLanding();
    };
    window.addEventListener('deutschflow:profile-updated', bumpRefresh);
    window.addEventListener('deutschflow:friends-changed', bumpRefresh);
    return () => {
      window.removeEventListener('deutschflow:profile-updated', bumpRefresh);
      window.removeEventListener('deutschflow:friends-changed', bumpRefresh);
    };
  }, [loadLanding]);

  useEffect(() => {
    if (ctx.lastInvitation) {
      setWsInviteToast(ctx.lastInvitation.from);
      void loadLanding();
      const timer = window.setTimeout(() => setWsInviteToast(''), 8000);
      return () => window.clearTimeout(timer);
    }
  }, [ctx.lastInvitation, loadLanding]);

  const respond = async (id: string, decision: 'accepted' | 'declined') => {
    try {
      const res = await respondToInvitation(id, decision);
      if (decision === 'accepted' && res.roomId) {
        await ctx.joinRoom(res.roomId);
        ctx.clearLastInvitation();
        return;
      }
    } catch {
      // handled/expired invitations clear on next fetch
    }
    void loadLanding();
  };

  const roomsPreview = useMemo(() => rooms, [rooms]);

  // Immersive Virtual Auditorium view when in a room
  if (ctx.active && ctx.roomViewOpen) {
    return (
      <div className="w-full">
        <RoomScreen lang={lang} />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      {tab === 'landing' ? (
        <>
          {/* ======== HERO SECTION + 4 FEATURE TILES (IMG_738f3cbe) ======== */}
          <div className="relative overflow-hidden rounded-[28px] bg-gradient-to-b from-[#071C2B] via-[#032F2A] to-[#064E42] text-white shadow-2xl border border-[#3EF2DF]/15">
            {/* Berlin Gate backdrop */}
            <img
              src="/assets/illustrations/culture.webp"
              alt=""
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0 h-72 w-full object-cover opacity-35 mix-blend-lighten"
            />
            <div
              className="pointer-events-none absolute inset-0 bg-gradient-to-b from-[#071C2B]/65 via-[#032F2A]/85 to-[#032F2A]"
              aria-hidden="true"
            />
            {/* Warm golden halo behind mic */}
            <div
              className="pointer-events-none absolute left-1/2 top-12 h-48 w-64 -translate-x-1/2 rounded-full bg-[radial-gradient(ellipse,rgba(229,185,79,0.28),transparent_68%)]"
              aria-hidden="true"
            />
            {/* Corner German-flag ribbon */}
            <div
              className="pointer-events-none absolute -start-7 top-12 h-3.5 w-28 -rotate-45 bg-gradient-to-r from-neutral-950 via-red-600 to-amber-400 opacity-90 shadow-md"
              aria-hidden="true"
            />

            {/* Top bar */}
            <div className="relative z-10 flex items-center justify-between px-4 pt-4">
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={onBack}
                  className="grid h-9 w-9 place-items-center rounded-full bg-white/10 text-white backdrop-blur-sm transition hover:bg-white/20"
                  aria-label={t.back}
                >
                  {lang === 'ar' ? <ArrowRight className="h-4 w-4" /> : <ArrowLeft className="h-4 w-4" />}
                </button>
                <span className="text-base font-extrabold tracking-tight">
                  <span className="text-white">Deutsch</span>
                  <span className="text-[#E5B94F]">Flow</span>
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setRecordingsOpen(true)}
                  className="inline-flex h-9 items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-3 text-xs font-extrabold text-[#F3CF68] backdrop-blur-sm transition hover:bg-white/20"
                  title={t.recordings}
                >
                  <Film className="h-3.5 w-3.5" />
                  <span>{t.recordings}</span>
                </button>
                {me ? (
                  <span
                    title={me.display_name || me.username}
                    className="relative flex h-9 w-9 items-center justify-center overflow-hidden rounded-full ring-2 ring-[#E5B94F]/70 bg-[#064E42]"
                  >
                    <span className="text-xs font-extrabold text-[#F3CF68]">
                      {(me.display_name || me.username || 'D')[0].toUpperCase()}
                    </span>
                    {me.has_avatar && !meAvatarFailed ? (
                      <img
                        src={avatarUrl(
                          me.user_id,
                          (Date.parse(String(me.updated_at || '')) || 0) + profileVersion
                        )}
                        alt={me.display_name || me.username}
                        referrerPolicy="no-referrer"
                        onError={() => setMeAvatarFailed(true)}
                        className="absolute inset-0 h-full w-full object-cover"
                      />
                    ) : null}
                  </span>
                ) : null}
              </div>
            </div>

            {/* Golden Microphone centerpiece + Title + CTA */}
            <div className="relative z-10 flex flex-col items-center px-5 pt-4 pb-6 text-center">
              <div className="relative mb-3">
                <span
                  className="absolute -inset-2 rounded-full bg-[radial-gradient(circle,rgba(229,185,79,0.4),transparent_70%)] blur-sm"
                  aria-hidden="true"
                />
                <div className="relative h-24 w-24 overflow-hidden rounded-full border-2 border-[#E5B94F]/80 bg-[#071C2B] shadow-[0_12px_36px_rgba(229,185,79,0.35)]">
                  <img
                    src="/assets/illustrations/community.webp"
                    alt=""
                    className="h-full w-full object-cover scale-110"
                  />
                </div>
                <span
                  className="absolute -bottom-2 left-1/2 h-3 w-24 -translate-x-1/2 rounded-[50%] bg-[radial-gradient(ellipse,rgba(229,185,79,0.55),transparent_70%)]"
                  aria-hidden="true"
                />
              </div>

              <h1 className="text-xl font-extrabold tracking-tight text-white sm:text-2xl">
                <span className="text-[#F3CF68]">DeutschFlow</span> Live Community
              </h1>
              <p className="mt-1 text-sm font-bold text-[#F3CF68]">{t.heroSub}</p>
              <p className="mt-1.5 max-w-sm text-xs leading-relaxed text-white/75">{t.heroLine}</p>

              <button
                type="button"
                onClick={() => {
                  setOpenCreateOnRooms(false);
                  setTab('rooms');
                }}
                className="mt-4 inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-[#F3CF68] via-[#E5B94F] to-[#D4A238] px-7 py-3 text-sm font-extrabold text-[#041B18] shadow-[0_8px_24px_rgba(229,185,79,0.35)] transition hover:brightness-105 active:scale-[0.98]"
              >
                {t.enter}
                <ArrowRight className="h-4 w-4 rtl:-scale-x-100" />
              </button>

              {/* 4 Feature Navigation Cards with real thematic photography backgrounds */}
              <div className="mt-6 grid w-full grid-cols-2 gap-3 sm:grid-cols-4">
                {[
                  {
                    id: 'rooms' as CommunityTab,
                    icon: <Radio className="h-6 w-6 text-[#3EF2DF]" />,
                    title: t.liveRooms,
                    sub: t.liveRoomsSub,
                    bg: tileLiveRooms,
                    accent: 'from-[#064E42]/60 via-[#032F2A]/75 to-[#021917]/95 border-[#3EF2DF]/30',
                  },
                  {
                    id: 'partner' as CommunityTab,
                    icon: <Handshake className="h-6 w-6 text-[#F3CF68]" />,
                    title: t.findPartner,
                    sub: t.findPartnerSub,
                    bg: tileFindPartner,
                    accent: 'from-[#071C2B]/55 via-[#032F2A]/75 to-[#021917]/95 border-[#E5B94F]/30',
                  },
                  {
                    id: 'friends' as CommunityTab,
                    icon: <Users className="h-6 w-6 text-[#F3CF68]" />,
                    title: t.myFriends,
                    sub: t.myFriendsSub,
                    bg: tileMyFriends,
                    accent: 'from-[#064E42]/55 via-[#032F2A]/75 to-[#021917]/95 border-[#3EF2DF]/25',
                  },
                  {
                    id: 'classes' as CommunityTab,
                    icon: <GraduationCap className="h-6 w-6 text-[#F3CF68]" />,
                    title: t.myClasses,
                    sub: t.myClassesSub,
                    bg: tileMyClasses,
                    accent: 'from-[#071C2B]/55 via-[#042420]/75 to-[#021917]/95 border-[#E5B94F]/30',
                  },
                ].map((card) => (
                  <button
                    key={card.id}
                    type="button"
                    onClick={() => {
                      setOpenCreateOnRooms(false);
                      setTab(card.id);
                    }}
                    className="group relative flex min-h-[124px] flex-col items-center justify-center overflow-hidden rounded-2xl border border-white/15 bg-[#032F2A] px-3 py-4 text-center shadow-lg transition hover:-translate-y-0.5 hover:border-[#E5B94F]/70 active:scale-[0.98]"
                  >
                    <img
                      src={card.bg}
                      alt=""
                      aria-hidden="true"
                      referrerPolicy="no-referrer"
                      className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-55 transition-transform duration-500 group-hover:scale-105"
                    />
                    <div
                      aria-hidden="true"
                      className={`pointer-events-none absolute inset-0 bg-gradient-to-b ${card.accent}`}
                    />
                    <span className="relative z-10 mb-2 grid h-11 w-11 place-items-center rounded-2xl border border-white/15 bg-[#041B18]/65 backdrop-blur-sm shadow-sm transition group-hover:scale-105">
                      {card.icon}
                    </span>
                    <span className="relative z-10 text-sm font-extrabold text-white drop-shadow-sm">
                      {card.title}
                    </span>
                    <span className="relative z-10 mt-0.5 line-clamp-1 text-[11px] font-medium text-white/80 drop-shadow-sm">
                      {card.sub}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </div>

          {!capabilitiesOk ? (
            <div className="rounded-2xl border border-red-300/60 bg-red-50 dark:bg-red-950/30 px-4 py-3 text-xs font-semibold text-red-700 dark:text-red-300">
              {t.offline}
            </div>
          ) : null}

          {/* Real incoming speaking invitations banner */}
          {invites.length > 0 ? (
            <div className="rounded-2xl border border-[#E5B94F]/50 bg-[#FFF8E6] dark:bg-[#231D08] p-4 shadow-sm">
              <p className="mb-2.5 flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-[#8A6A14] dark:text-[#F3CF68]">
                <Mic className="h-3.5 w-3.5" /> {t.invites}
              </p>
              <div className="space-y-2">
                {invites.map((inv) => (
                  <div
                    key={inv.id}
                    className="flex items-center justify-between gap-2 rounded-xl bg-white dark:bg-[#062924] px-3 py-2 border border-[#E5B94F]/25"
                  >
                    <span className="truncate text-sm font-bold text-[#071C2B] dark:text-white">{inv.name}</span>
                    <span className="flex gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => void respond(inv.id, 'accepted')}
                        className="rounded-xl bg-[#064E42] px-3.5 py-1.5 text-xs font-bold text-white hover:bg-[#032F2A]"
                      >
                        {t.accept}
                      </button>
                      <button
                        type="button"
                        onClick={() => void respond(inv.id, 'declined')}
                        className="rounded-xl border border-[#064E42]/20 bg-white dark:bg-[#041B18] px-3 py-1.5 text-xs font-bold text-[#52615D] dark:text-[#A9C9C3]"
                      >
                        {t.decline}
                      </button>
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          {/* ======== HOST OWN LIVE ROOM REJOIN BANNER ======== */}
          {(() => {
            const ownerLiveRoom = roomsPreview.find(
              (r) => r.isOwner && r.status === 'live' && ctx.active?.room.id !== r.id
            );
            if (!ownerLiveRoom) return null;
            return (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-3xl border-2 border-[#E5B94F]/75 bg-gradient-to-r from-[#071C2B] via-[#064E42] to-[#032F2A] p-4 text-white shadow-lg">
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-extrabold text-[#F3CF68]">{t.ownerLiveBannerTitle}</p>
                  <p className="mt-0.5 truncate text-sm font-bold text-white">{ownerLiveRoom.title}</p>
                </div>
                <button
                  type="button"
                  onClick={() => void ctx.joinRoom(ownerLiveRoom.id)}
                  className="shrink-0 rounded-full bg-gradient-to-r from-[#F3CF68] to-[#E5B94F] px-4 py-2 text-xs font-extrabold text-[#041B18] shadow transition hover:brightness-105"
                >
                  {t.ownerLiveRejoinBtn}
                </button>
              </div>
            );
          })()}

          {/* ======== AVAILABLE LIVE ROOMS PREVIEW ======== */}
          <div className="rounded-3xl bg-[#F8F6EF] dark:bg-[#062924]/80 border border-[#064E42]/12 dark:border-[#3EF2DF]/15 p-4 shadow-sm">
            <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h2 className="text-base font-extrabold text-[#071C2B] dark:text-white">{t.availableRooms}</h2>
                <span className="rounded-full bg-[#064E42]/10 dark:bg-[#3EF2DF]/15 px-2.5 py-0.5 text-xs font-extrabold text-[#064E42] dark:text-[#3EF2DF]">
                  {rooms.length}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setOpenCreateOnRooms(true);
                    setTab('rooms');
                  }}
                  className="inline-flex items-center gap-1 rounded-full bg-gradient-to-r from-[#F3CF68] to-[#E5B94F] px-3 py-1.5 text-[11px] font-extrabold text-[#041B18] shadow-sm"
                >
                  <Plus className="h-3.5 w-3.5" /> {t.createRoom}
                </button>
                <button
                  type="button"
                  onClick={() => setRefreshKey((k) => k + 1)}
                  className="grid h-8 w-8 place-items-center rounded-full border border-[#064E42]/15 bg-white dark:bg-[#041B18]"
                  aria-label="refresh"
                >
                  <RefreshCw className="h-3.5 w-3.5 text-[#064E42] dark:text-[#3EF2DF]" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setOpenCreateOnRooms(false);
                    setTab('rooms');
                  }}
                  className="text-xs font-extrabold text-[#064E42] dark:text-[#F3CF68] hover:underline"
                >
                  {t.viewAll} →
                </button>
              </div>
            </div>

            {roomsLoading ? (
              <div className="grid place-items-center py-8">
                <Loader2 className="h-6 w-6 animate-spin text-[#E5B94F]" />
              </div>
            ) : roomsPreview.length === 0 ? (
              <div className="rounded-2xl bg-white dark:bg-[#041B18] border border-[#064E42]/10 p-6 text-center">
                <Radio className="mx-auto mb-2 h-8 w-8 text-[#E5B94F]" />
                <p className="text-xs font-semibold text-[#52615D] dark:text-[#A9C9C3]">{t.noRooms}</p>
                <button
                  type="button"
                  onClick={() => {
                    setOpenCreateOnRooms(true);
                    setTab('rooms');
                  }}
                  className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-[#064E42] px-4 py-2 text-xs font-bold text-white"
                >
                  <Plus className="h-3.5 w-3.5" /> {t.createRoom}
                </button>
              </div>
            ) : (
              <div className="space-y-2.5">
                {roomsPreview.map((r) => {
                  const isFull = (r.liveCount || 0) >= r.capacity && r.roomType !== 'class';
                  const previews = r.participantPreviews || [];
                  const countLive = r.liveCount || 0;
                  const isOwnedLive = Boolean(r.isOwner && r.status === 'live');
                  return (
                    <div
                      key={r.id}
                      className={`flex items-center gap-3 rounded-2xl bg-white dark:bg-[#041B18] p-2.5 shadow-sm transition hover:border-[#E5B94F]/60 ${
                        isOwnedLive
                          ? 'border-2 border-[#E5B94F]/75'
                          : 'border border-[#064E42]/10 dark:border-[#3EF2DF]/15'
                      }`}
                    >
                      <div className="relative h-16 w-20 shrink-0 overflow-hidden rounded-xl bg-[#032F2A]">
                        <img
                          src={r.hasCover ? `/api/live/rooms/${encodeURIComponent(r.id)}/cover` : roomFallbackCover(r)}
                          alt={r.title}
                          className="h-full w-full object-cover"
                          loading="lazy"
                        />
                        {r.status === 'live' ? (
                          <span className="absolute end-1 top-1 rounded-full bg-red-600 px-1.5 py-0.5 text-[9px] font-extrabold text-white shadow">
                            {t.live}
                          </span>
                        ) : (
                          <span className="absolute end-1 top-1 inline-flex items-center gap-0.5 rounded-full bg-[#E5B94F] px-1.5 py-0.5 text-[9px] font-extrabold text-[#041B18]">
                            <CalendarClock className="h-2.5 w-2.5" /> {t.scheduled}
                          </span>
                        )}
                      </div>

                      <div className="min-w-0 flex-1">
                        <h3 className="truncate text-sm font-extrabold text-[#071C2B] dark:text-white">{r.title}</h3>
                        <p className="mt-0.5 truncate text-[11px] font-medium text-[#77817E] dark:text-[#A9C9C3]">
                          <Crown className="me-1 inline h-3 w-3 text-[#E5B94F]" />
                          {r.hostName || r.hostUsername} · {r.cefr}
                          {r.topic ? ` · ${r.topic}` : ''}
                        </p>
                        <div className="mt-1.5 flex items-center gap-2">
                          {previews.length > 0 ? (
                            <span className="flex -space-x-1.5 rtl:space-x-reverse">
                              {previews.slice(0, 3).map((pv) => (
                                <img
                                  key={pv.userId}
                                  src={usernameAvatarUrl(pv.username, pv.avatarV)}
                                  alt={pv.displayName}
                                  className="h-5 w-5 rounded-full border border-white dark:border-[#041B18] object-cover bg-[#064E42]"
                                />
                              ))}
                            </span>
                          ) : null}
                          <span className="text-[11px] font-bold text-[#064E42] dark:text-[#3EF2DF]">
                            {countLive} {t.online}
                          </span>
                          {(r.speakerCount || 0) > 0 ? (
                            <span className="text-[10px] font-semibold text-[#77817E] dark:text-[#A9C9C3]">
                              · {r.speakerCount} {t.speakers}
                            </span>
                          ) : null}
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => void ctx.joinRoom(r.id)}
                        disabled={(isFull && !isOwnedLive) || r.status !== 'live'}
                        className={`shrink-0 rounded-full px-4 py-2 text-xs font-extrabold shadow-sm transition disabled:opacity-45 ${
                          isOwnedLive
                            ? 'bg-gradient-to-r from-[#F3CF68] to-[#E5B94F] text-[#041B18] hover:brightness-105'
                            : 'bg-[#064E42] text-white hover:bg-[#032F2A]'
                        }`}
                      >
                        {isOwnedLive ? t.rejoin : t.join}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* ======== RECENT SPEAKING ACTIVITY & PROGRESS (§14 — honest real data) ======== */}
          <div className="rounded-3xl bg-white dark:bg-[#062924]/80 border border-[#064E42]/12 dark:border-[#3EF2DF]/15 p-4 shadow-sm">
            <h3 className="mb-3 flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-[#071C2B] dark:text-white">
              <Sparkles className="h-4 w-4 text-[#E5B94F]" /> {t.activity}
            </h3>
            {history && history.totalSessions > 0 ? (
              <>
                <div className="mb-3 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                  <div className="rounded-2xl bg-[#F8F6EF] dark:bg-[#041B18] p-3 text-center">
                    <p className="text-xl font-extrabold text-[#064E42] dark:text-[#3EF2DF]">{history.totalSessions}</p>
                    <p className="text-[10px] font-bold text-[#77817E] dark:text-[#A9C9C3]">{t.totalSessions}</p>
                  </div>
                  <div className="rounded-2xl bg-[#F8F6EF] dark:bg-[#041B18] p-3 text-center">
                    <p className="text-xl font-extrabold text-[#064E42] dark:text-[#3EF2DF]">{history.totalMinutes}</p>
                    <p className="text-[10px] font-bold text-[#77817E] dark:text-[#A9C9C3]">{t.totalMinutes}</p>
                  </div>
                  <div className="rounded-2xl bg-[#F8F6EF] dark:bg-[#041B18] p-3 text-center">
                    <p className="text-xl font-extrabold text-[#064E42] dark:text-[#3EF2DF]">{history.roomsAttended}</p>
                    <p className="text-[10px] font-bold text-[#77817E] dark:text-[#A9C9C3]">{t.roomsAttended}</p>
                  </div>
                  <div className="rounded-2xl bg-[#FFF8E6] dark:bg-[#231D08] p-3 text-center">
                    <p className="text-xl font-extrabold text-[#C8962E]">{history.feedbackCount}</p>
                    <p className="text-[10px] font-bold text-[#77817E] dark:text-[#A9C9C3]">{t.feedbackCount}</p>
                  </div>
                </div>

                {history.topicsPracticed.length > 0 ? (
                  <div className="mb-3">
                    <p className="mb-1.5 text-[10px] font-bold uppercase text-[#77817E] dark:text-[#A9C9C3]">
                      {t.topicsPracticed}
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {history.topicsPracticed.slice(0, 6).map((tp) => (
                        <span
                          key={tp}
                          className="rounded-full bg-[#064E42]/8 dark:bg-[#3EF2DF]/10 px-2.5 py-1 text-[11px] font-semibold text-[#064E42] dark:text-[#3EF2DF]"
                        >
                          {tp}
                        </span>
                      ))}
                    </div>
                  </div>
                ) : null}

                <div className="space-y-2">
                  {history.sessions.slice(0, 4).map((s, i) => (
                    <div
                      key={`${s.roomId}-${i}`}
                      className="flex items-center justify-between gap-2 rounded-xl bg-[#F8F6EF] dark:bg-[#041B18] px-3 py-2"
                    >
                      <span className="min-w-0">
                        <span className="block truncate text-xs font-bold text-[#071C2B] dark:text-white">{s.title}</span>
                        <span className="flex items-center gap-1.5 text-[10px] text-[#77817E] dark:text-[#A9C9C3]">
                          <span>{s.role === 'host' ? t.asHost : s.role === 'speaker' ? t.asSpeaker : t.asListener}</span>
                          {s.cefr ? <span>· {s.cefr}</span> : null}
                          {s.durationMinutes !== null ? (
                            <span className="inline-flex items-center gap-0.5">
                              · <Clock className="h-2.5 w-2.5" /> {s.durationMinutes} {t.minutes}
                            </span>
                          ) : null}
                        </span>
                      </span>
                      <UserRound className="h-4 w-4 shrink-0 text-[#E5B94F]" />
                    </div>
                  ))}
                </div>
              </>
            ) : (
              <p className="py-3 text-center text-xs text-[#77817E] dark:text-[#A9C9C3]">{t.noActivity}</p>
            )}
          </div>
        </>
      ) : tab === 'rooms' ? (
        <RoomsDiscovery
          lang={lang}
          onBack={() => {
            setOpenCreateOnRooms(false);
            setTab('landing');
          }}
          initialCreateOpen={openCreateOnRooms}
        />
      ) : tab === 'partner' ? (
        <PartnerDiscovery lang={lang} onBack={() => setTab('landing')} refreshKey={refreshKey} />
      ) : tab === 'friends' ? (
        <FriendsTab lang={lang} onBack={() => setTab('landing')} refreshKey={refreshKey} />
      ) : (
        <ClassesTab lang={lang} onBack={() => setTab('landing')} refreshKey={refreshKey} />
      )}

      {/* Real-time WS invitation prompt (interactive even across tabs) */}
      {wsInviteToast && !ctx.active && ctx.lastInvitation ? (
        <div className="fixed top-16 inset-x-3 z-[75] mx-auto max-w-sm rounded-2xl border border-[#E5B94F]/70 bg-[#032F2A]/98 p-3.5 text-white shadow-2xl backdrop-blur-md">
          <p className="text-xs font-extrabold text-[#F3CF68]">
            {t.invites.split('—')[0].trim()} · {wsInviteToast}
          </p>
          <div className="mt-2.5 flex gap-2">
            <button
              type="button"
              onClick={() => void respond(ctx.lastInvitation!.invitationId, 'accepted')}
              className="flex-1 rounded-xl bg-gradient-to-r from-[#F3CF68] to-[#E5B94F] py-1.5 text-xs font-extrabold text-[#041B18]"
            >
              {t.accept}
            </button>
            <button
              type="button"
              onClick={() => {
                void respond(ctx.lastInvitation!.invitationId, 'declined');
                ctx.clearLastInvitation();
                setWsInviteToast('');
              }}
              className="rounded-xl border border-white/20 px-3 py-1.5 text-xs font-bold text-white/85"
            >
              {t.decline}
            </button>
          </div>
        </div>
      ) : null}
      {/* Session Recordings Library Modal (§6) */}
      <RecordingsLibraryModal
        lang={lang}
        open={recordingsOpen}
        onClose={() => setRecordingsOpen(false)}
      />
    </div>
  );
};
