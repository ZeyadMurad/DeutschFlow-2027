// DeutschFlow Live Community — premium landing (§4 + owner mockups #2/#3).
//
// A. Premium hero: golden microphone artwork over a Berlin skyline
//    silhouette + German-flag ribbon, "Speak. Connect. Improve.", and the
//    Enter Community action. Pure CSS/SVG — no external assets.
// B. Four feature cards: Live Rooms · Find a Partner · My Friends · My Classes.
// C. Live rooms preview: real database rooms with cover visuals, host,
//    level, topic, participant counts, live badge and Join.
// D. Recent Speaking Activity: real participation history (§14) — no
//    invented statistics.
// E. In a live room? The immersive stage renders here; leaving the section
//    keeps the session alive via LiveRoomProvider.

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  CalendarClock,
  Crown,
  GraduationCap,
  Handshake,
  Loader2,
  Mic,
  Radio,
  RefreshCw,
  UserRound,
  Users,
} from 'lucide-react';
import { useLiveRoom } from '../../services/liveRoomContext';
import {
  fetchLiveCapabilities,
  fetchLiveRooms,
  fetchMyInvitations,
  fetchSpeakingHistory,
  joinLiveRoom,
  respondToInvitation,
  type LiveRoom,
  type PartnerInvitation,
  type SpeakingHistoryEntry,
} from '../../services/liveCommunityApi';
import { usernameAvatarUrl } from '../../services/accountApi';
import type { UILanguage } from '../../types/media';
import { RoomsDiscovery } from './RoomsDiscovery';
import { PartnerDiscovery, FriendsTab } from './PartnerDiscovery';
import { ClassesTab } from './ClassesTab';
import { RoomScreen } from './RoomScreen';

const T = {
  ar: {
    heroTitle: 'DeutschFlow Live Community',
    heroSub: 'تحدث. تواصل. تقدّم.',
    heroLine: 'تدرّب على الألمانية مع أصدقائك وزملائك ومعلميك — صوتياً وفي الغرف الحية.',
    enter: 'استكشف الغرف الحية',
    liveRooms: 'الغرف الحية', liveRoomsSub: 'انضم وتحدث الآن',
    findPartner: 'ابحث عن شريك', findPartnerSub: 'دردشة وتحدث ثنائي 1-to-1',
    myFriends: 'أصدقائي', myFriendsSub: 'تواصلوا معاً',
    myClasses: 'فصولي', myClassesSub: 'تدرّب مباشرة مع معلمك',
    availableRooms: 'الغرف المتاحة', viewAll: 'عرض الكل',
    join: 'دخول', online: 'متصل', live: 'مباشر', scheduled: 'مجدولة',
    invites: 'دعوات تحدث واردة — تنتهي بعد 5 دقائق', accept: 'قبول', decline: 'رفض',
    activity: 'نشاط التحدث الأخير', minutes: 'دقيقة', asHost: 'مضيفاً', asSpeaker: 'متحدثاً', asListener: 'مستمعاً',
    noActivity: 'لا جلسات بعد — أول غرفة تبدأها تكتب أول سطر في سجلك.',
    totalSessions: 'جلسة', feedbackCount: 'تقييم معلم',
    back: 'عودة', offline: 'خدمة المجتمع غير متاحة — تحقق من اتصالك.',
  },
  en: {
    heroTitle: 'DeutschFlow Live Community',
    heroSub: 'Speak. Connect. Improve.',
    heroLine: 'Practice German with friends, classmates and teachers — live audio rooms.',
    enter: 'Explore live rooms',
    liveRooms: 'Live Rooms', liveRoomsSub: 'Join & Speak',
    findPartner: 'Find a Partner', findPartnerSub: 'Chat 1-to-1',
    myFriends: 'My Friends', myFriendsSub: 'Connect together',
    myClasses: 'My Classes', myClassesSub: 'Practice live',
    availableRooms: 'Available rooms', viewAll: 'View all',
    join: 'Join', online: 'online', live: 'Live', scheduled: 'Scheduled',
    invites: 'Incoming speaking invitations — expire in 5 minutes', accept: 'Accept', decline: 'Decline',
    activity: 'Recent speaking activity', minutes: 'min', asHost: 'as host', asSpeaker: 'as speaker', asListener: 'as listener',
    noActivity: 'No sessions yet — your first room starts your record.',
    totalSessions: 'sessions', feedbackCount: 'teacher feedback',
    back: 'Back', offline: 'Community service unavailable — check your connection.',
  },
  de: {
    heroTitle: 'DeutschFlow Live Community',
    heroSub: 'Sprechen. Verbinden. Verbessern.',
    heroLine: 'Deutsch üben mit Freunden, Klasse und Lehrkraft — live Audioräume.',
    enter: 'Live-Räume entdecken',
    liveRooms: 'Live-Räume', liveRoomsSub: 'Beitreten & Sprechen',
    findPartner: 'Partner finden', findPartnerSub: '1-zu-1 chatten',
    myFriends: 'Meine Freunde', myFriendsSub: 'Gemeinsam verbinden',
    myClasses: 'Meine Klassen', myClassesSub: 'Live üben',
    availableRooms: 'Verfügbare Räume', viewAll: 'Alle ansehen',
    join: 'Beitreten', online: 'online', live: 'Live', scheduled: 'Terminiert',
    invites: 'Eingegangene Sprecheinladungen — laufen in 5 Minuten ab', accept: 'Annehmen', decline: 'Ablehnen',
    activity: 'Letzte Sprechaktivität', minutes: 'Min.', asHost: 'als Gastgeber', asSpeaker: 'als Sprecher', asListener: 'als Zuhörer',
    noActivity: 'Noch keine Sitzungen — dein erster Raum startet deinen Verlauf.',
    totalSessions: 'Sitzungen', feedbackCount: 'Lehrer-Feedback',
    back: 'Zurück', offline: 'Community-Dienst nicht erreichbar — Verbindung prüfen.',
  },
} as const;

type CommunityTab = 'landing' | 'rooms' | 'partner' | 'friends' | 'classes';

/** Golden microphone hero — pure SVG/CSS artwork per mockup #2. */
const CommunityHero: React.FC<{ t: (typeof T)['ar'] | (typeof T)['en'] | (typeof T)['de']; onEnter: () => void }> = ({ t, onEnter }) => (
  <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#032F2A] via-[#071C2B] to-[#062924] text-white shadow-xl">
    {/* skyline silhouette */}
    <svg viewBox="0 0 400 120" preserveAspectRatio="none" className="absolute bottom-0 left-0 h-24 w-full opacity-30" aria-hidden="true">
      <path d="M0 120 L0 96 L28 96 L28 78 L44 78 L44 96 L70 96 L70 60 L76 60 L76 52 L82 52 L82 60 L88 60 L88 96 L118 96 L118 70 L126 62 L134 70 L134 96 L160 96 L160 84 L168 84 L168 96 L200 96 L200 40 L204 32 L208 40 L208 96 L238 96 L238 66 L252 66 L252 96 L278 96 L278 80 L292 80 L292 96 L320 96 L320 72 L330 64 L340 72 L340 96 L366 96 L366 86 L380 86 L380 96 L400 96 L400 120 Z" fill="#041B18" />
      <circle cx="204" cy="26" r="3" fill="#E5B94F" />
    </svg>
    {/* flag ribbon */}
    <div className="absolute -left-6 top-10 h-4 w-28 -rotate-45 rounded-full bg-gradient-to-r from-black via-red-600 to-yellow-400 opacity-80 shadow" aria-hidden="true" />
    {/* halo */}
    <div className="absolute -top-20 left-1/2 h-56 w-72 -translate-x-1/2 rounded-full bg-[radial-gradient(ellipse,rgba(229,185,79,0.22),transparent_70%)]" aria-hidden="true" />
    <div className="relative flex flex-col items-center px-5 pb-7 pt-8 text-center">
      {/* golden stage microphone */}
      <div className="relative mb-4">
        <span className="absolute inset-0 rounded-full bg-[radial-gradient(circle,rgba(229,185,79,0.35),transparent_65%)] blur-[2px]" aria-hidden="true" />
        <span className="relative grid h-24 w-24 place-items-center rounded-full bg-gradient-to-b from-[#E5B94F] to-[#C8962E] shadow-[0_10px_40px_rgba(229,185,79,0.4)] ring-4 ring-[#041B18]/40">
          <Mic className="h-11 w-11 text-[#041B18]" strokeWidth={1.8} />
        </span>
        <span className="absolute -bottom-3 left-1/2 h-4 w-24 -translate-x-1/2 rounded-[50%] bg-[radial-gradient(ellipse,rgba(229,185,79,0.45),transparent_70%)]" aria-hidden="true" />
      </div>
      <h1 className="text-xl font-extrabold tracking-tight sm:text-2xl">{t.heroTitle}</h1>
      <p className="mt-1 text-sm font-bold text-[#F3CF68]">{t.heroSub}</p>
      <p className="mt-1.5 max-w-xs text-xs leading-relaxed text-white/65">{t.heroLine}</p>
      <button
        type="button"
        onClick={onEnter}
        className="mt-4 inline-flex items-center gap-2 rounded-full bg-gradient-to-br from-[#F3CF68] to-[#C8962E] px-6 py-3 text-sm font-extrabold text-[#041B18] shadow-lg transition-transform hover:scale-[1.03] active:scale-95"
      >
        {t.enter} <ArrowRight className="h-4 w-4 rtl:-scale-x-100" />
      </button>
    </div>
  </div>
);

export const LiveCommunitySection: React.FC<{
  lang: UILanguage;
  onBack: () => void;
  initialTab?: CommunityTab;
  deepLinkRoomId?: string;
  onRoomConsumed?: () => void;
}> = ({ lang, onBack, initialTab = 'landing', deepLinkRoomId, onRoomConsumed }) => {
  const t = T[lang];
  const ctx = useLiveRoom();
  const [tab, setTab] = useState<CommunityTab>(initialTab);
  const [capabilitiesOk, setCapabilitiesOk] = useState(true);
  const [invites, setInvites] = useState<PartnerInvitation[]>([]);
  const [rooms, setRooms] = useState<LiveRoom[]>([]);
  const [roomsLoading, setRoomsLoading] = useState(true);
  const [history, setHistory] = useState<{ sessions: SpeakingHistoryEntry[]; totalSessions: number; feedbackCount: number } | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [wsInviteToast, setWsInviteToast] = useState<string>('');

  const loadLanding = useCallback(async () => {
    try {
      const cap = await fetchLiveCapabilities();
      setCapabilitiesOk(cap.enabled);
      if (cap.enabled) {
        const [inv, rms, hist] = await Promise.all([
          fetchMyInvitations(),
          fetchLiveRooms({}),
          fetchSpeakingHistory().catch(() => null),
        ]);
        setInvites(inv.incoming);
        setRooms(rms.rooms.filter((r) => r.status === 'live').slice(0, 4));
        if (hist) setHistory(hist);
      }
    } catch {
      setCapabilitiesOk(false);
    }
  }, []);

  // Leaving the community area (any navigation) keeps the ROOM ALIVE but
  // closes the stage view — the provider's floating room bar takes over (§5).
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
  }, [loadLanding, deepLinkRoomId, refreshKey]);

  // Real-time invitation nudge from the room socket (§6 in-app surface)
  useEffect(() => {
    if (ctx.lastInvitation) {
      setWsInviteToast(ctx.lastInvitation.from);
      const timer = window.setTimeout(() => setWsInviteToast(''), 6000);
      return () => window.clearTimeout(timer);
    }
  }, [ctx.lastInvitation]);

  const respond = async (id: string, decision: 'accepted' | 'declined') => {
    try {
      const res = await respondToInvitation(id, decision);
      if (decision === 'accepted' && res.roomId) {
        await ctx.joinRoom(res.roomId);
        ctx.clearLastInvitation();
        return;
      }
    } catch {
      // handled/expired invitations disappear on the next poll
    }
    void loadLanding();
  };

  const roomsPreview = useMemo(() => rooms, [rooms]);

  // ---- IN-ROOM VIEW: the immersive stage (session lives in the provider) ----
  if (ctx.active && ctx.roomViewOpen) {
    return (
      <div className="space-y-3">
        <RoomScreen lang={lang} />
      </div>
    );
  }

  const Destinations = () => (
    <div className="grid grid-cols-2 gap-3">
      {([
        { id: 'rooms' as CommunityTab, icon: <Radio className="h-6 w-6" />, title: t.liveRooms, sub: t.liveRoomsSub, primary: true },
        { id: 'partner' as CommunityTab, icon: <Handshake className="h-6 w-6" />, title: t.findPartner, sub: t.findPartnerSub, primary: false },
        { id: 'friends' as CommunityTab, icon: <Users className="h-6 w-6" />, title: t.myFriends, sub: t.myFriendsSub, primary: false },
        { id: 'classes' as CommunityTab, icon: <GraduationCap className="h-6 w-6" />, title: t.myClasses, sub: t.myClassesSub, primary: false },
      ]).map((d) => (
        <button
          key={d.id}
          type="button"
          onClick={() => setTab(d.id)}
          className={`df-module-card group rounded-2xl p-4 text-start transition-shadow hover:shadow-lg ${d.primary ? 'ring-2 ring-[#C8962E]/60' : ''}`}
        >
          <span className={`mb-2.5 grid h-11 w-11 place-items-center rounded-2xl transition-transform group-hover:scale-105 ${d.primary ? 'bg-gradient-to-br from-[#F3CF68] to-[#C8962E] text-[#041B18]' : 'bg-[#0D4A42]/10 text-[#0D4A42] dark:bg-[#3EF2DF]/10 dark:text-[#3EF2DF]'}`}>
            {d.icon}
          </span>
          <h3 className="text-sm font-bold text-[#093D38] dark:text-white">{d.title}</h3>
          <p className="mt-0.5 line-clamp-2 text-[11px] text-[#52615D] dark:text-[#A9C9C3]">{d.sub}</p>
        </button>
      ))}
    </div>
  );

  return (
    <div className="space-y-5">
      {tab === 'landing' ? (
        <>
          <CommunityHero t={t} onEnter={() => setTab('rooms')} />

          {!capabilitiesOk ? (
            <div className="rounded-2xl bg-red-50 dark:bg-red-900/25 px-4 py-3 text-xs font-semibold text-red-700 dark:text-red-300">
              {t.offline}
            </div>
          ) : null}

          {/* pending speaking invitations (real, expiring — §5/§6) */}
          {invites.length > 0 ? (
            <div className="rounded-2xl border-2 border-[#C8962E]/50 bg-[#FFF8E6] dark:bg-[#2A2208] p-4">
              <p className="mb-2 text-[11px] font-bold uppercase text-[#8A6A14] dark:text-[#F3CF68]">{t.invites}</p>
              <div className="space-y-2">
                {invites.map((inv) => (
                  <div key={inv.id} className="flex items-center justify-between gap-2">
                    <span className="truncate text-sm font-bold text-[#093D38] dark:text-white">{inv.name}</span>
                    <span className="flex gap-1.5">
                      <button type="button" onClick={() => void respond(inv.id, 'accepted')}
                        className="rounded-lg bg-gradient-to-br from-[#F3CF68] to-[#C8962E] px-3 py-1.5 text-[11px] font-bold text-[#041B18]">{t.accept}</button>
                      <button type="button" onClick={() => void respond(inv.id, 'declined')}
                        className="rounded-lg border border-[#0D4A42]/20 bg-white px-3 py-1.5 text-[11px] font-bold text-[#52615D] dark:bg-[#062924] dark:text-[#A9C9C3]">{t.decline}</button>
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          <Destinations />

          {/* Live rooms preview (real DB rooms — §4C) */}
          <div className="df-module-card rounded-2xl p-4">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#093D38] dark:text-white">{t.availableRooms}</h3>
              <div className="flex items-center gap-2">
                <button type="button" onClick={() => setRefreshKey((k) => k + 1)} className="grid h-8 w-8 place-items-center rounded-lg border border-[#0D4A42]/15 bg-white dark:bg-[#062924]" aria-label="refresh">
                  <RefreshCw className="h-3.5 w-3.5 text-[#0D4A42] dark:text-[#3EF2DF]" />
                </button>
                <button type="button" onClick={() => setTab('rooms')} className="text-[11px] font-bold text-[#C8962E]">{t.viewAll} →</button>
              </div>
            </div>
            {roomsLoading ? (
              <div className="grid place-items-center py-6"><Loader2 className="h-6 w-6 animate-spin text-[#C8962E]" /></div>
            ) : roomsPreview.length === 0 ? (
              <p className="py-4 text-center text-xs text-[#52615D] dark:text-[#A9C9C3]">—</p>
            ) : (
              <div className="space-y-2.5">
                {roomsPreview.map((r) => (
                  <button key={r.id} type="button" onClick={() => void ctx.joinRoom(r.id)} disabled={(r.liveCount || 0) >= r.capacity && r.roomType !== 'class'}
                    className="flex w-full items-center gap-3 rounded-2xl border border-[#0D4A42]/10 bg-white dark:bg-[#062924] p-2.5 text-start transition-colors hover:border-[#C8962E]/50 disabled:opacity-55">
                    <span className="relative h-12 w-16 shrink-0 overflow-hidden rounded-xl bg-gradient-to-br from-[#0D4A42] to-[#041B18]">
                      {r.hasCover ? (
                        <img src={`/api/live/rooms/${encodeURIComponent(r.id)}/cover`} alt="" className="h-full w-full object-cover" loading="lazy" />
                      ) : (
                        <span className="grid h-full w-full place-items-center"><Radio className="h-5 w-5 text-[#F3CF68]/80" /></span>
                      )}
                      {r.status === 'live' ? (
                        <span className="absolute right-1 top-1 rounded-full bg-red-600 px-1.5 py-0.5 text-[8px] font-extrabold text-white">{t.live}</span>
                      ) : (
                        <span className="absolute right-1 top-1 rounded-full bg-[#C8962E] px-1.5 py-0.5 text-[8px] font-extrabold text-[#041B18]"><CalendarClock className="inline h-2.5 w-2.5" /></span>
                      )}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-bold text-[#093D38] dark:text-white">{r.title}</span>
                      <span className="mt-0.5 block truncate text-[11px] text-[#52615D] dark:text-[#A9C9C3]">
                        <Crown className="me-0.5 inline h-3 w-3 text-[#C8962E]" />{r.hostName || r.hostUsername} · {r.cefr}
                        {r.topic ? ` · ${r.topic}` : ''}
                      </span>
                      <span className="mt-1 flex items-center gap-2">
                        <span className="inline-flex items-center gap-1 text-[10px] font-bold text-[#52615D] dark:text-[#A9C9C3]">
                          <Users className="h-3 w-3" /> {r.liveCount || 0}/{r.capacity} {t.online}
                        </span>
                      </span>
                    </span>
                    <span className="shrink-0 rounded-xl bg-gradient-to-br from-[#F3CF68] to-[#C8962E] px-4 py-2 text-xs font-extrabold text-[#041B18]">{t.join}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Recent speaking activity (§14 — real data only) */}
          <div className="df-module-card rounded-2xl p-4">
            <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-[#093D38] dark:text-white">{t.activity}</h3>
            {history && history.totalSessions > 0 ? (
              <>
                <div className="mb-3 grid grid-cols-2 gap-2">
                  <div className="rounded-2xl bg-[#0D4A42]/8 dark:bg-[#3EF2DF]/10 p-3 text-center">
                    <p className="text-xl font-extrabold text-[#0D4A42] dark:text-[#3EF2DF]">{history.totalSessions}</p>
                    <p className="text-[10px] font-bold text-[#52615D] dark:text-[#A9C9C3]">{t.totalSessions}</p>
                  </div>
                  <div className="rounded-2xl bg-[#C8962E]/10 p-3 text-center">
                    <p className="text-xl font-extrabold text-[#C8962E]">{history.feedbackCount}</p>
                    <p className="text-[10px] font-bold text-[#52615D] dark:text-[#A9C9C3]">{t.feedbackCount}</p>
                  </div>
                </div>
                <div className="space-y-2">
                  {history.sessions.slice(0, 4).map((s, i) => (
                    <div key={`${s.roomId}-${i}`} className="flex items-center justify-between gap-2 rounded-xl bg-white dark:bg-[#062924] border border-[#0D4A42]/10 px-3 py-2">
                      <span className="min-w-0">
                        <span className="block truncate text-xs font-bold text-[#093D38] dark:text-white">{s.title}</span>
                        <span className="block text-[10px] text-[#52615D] dark:text-[#A9C9C3]">
                          {s.role === 'host' ? t.asHost : s.role === 'speaker' ? t.asSpeaker : t.asListener}
                          {s.durationMinutes ? ` · ${s.durationMinutes} ${t.minutes}` : ''}
                        </span>
                      </span>
                      <UserRound className="h-4 w-4 shrink-0 text-[#C8962E]" />
                    </div>
                  ))}
                </div>
              </>
            ) : (
              <p className="py-3 text-center text-xs text-[#52615D] dark:text-[#A9C9C3]">{t.noActivity}</p>
            )}
          </div>
        </>
      ) : tab === 'rooms' ? (
        <RoomsDiscovery lang={lang} onBack={() => setTab('landing')} />
      ) : tab === 'partner' ? (
        <PartnerDiscovery lang={lang} onBack={() => setTab('landing')} refreshKey={refreshKey} />
      ) : tab === 'friends' ? (
        <FriendsTab lang={lang} onBack={() => setTab('landing')} refreshKey={refreshKey} />
      ) : (
        <ClassesTab lang={lang} onBack={() => setTab('landing')} refreshKey={refreshKey} />
      )}

      {/* real-time WS invitation toast */}
      {wsInviteToast && !ctx.active ? (
        <div className="fixed top-16 inset-x-3 z-[75] mx-auto max-w-sm rounded-2xl border border-[#E5B94F]/50 bg-[#062924]/95 px-4 py-3 text-center text-xs font-bold text-[#F3CF68] shadow-xl">
          {t.invites.split('—')[0].trim()} — {wsInviteToast}
        </div>
      ) : null}
    </div>
  );
};
