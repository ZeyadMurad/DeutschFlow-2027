// DeutschFlow Live Community — the dedicated landing area inside the SAME
// app shell (brief §3). Clear header, short welcome line, a compact live
// status strip (real pending invitations only), and the four primary
// destinations: Live Rooms · Find a Partner · My Friends · My Classes.
// Speaking a room opens the immersive room screen in place.

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  GraduationCap,
  Loader2,
  Mic,
  Radio,
  RefreshCw,
  Send,
  UserRound,
  Users,
} from 'lucide-react';
import {
  fetchLiveCapabilities,
  fetchMyInvitations,
  fetchMyLiveRooms,
  joinLiveRoom,
  respondToInvitation,
  type LiveRoom,
  type PartnerInvitation,
} from '../../services/liveCommunityApi';
import type { UILanguage } from '../../types/media';
import { RoomsDiscovery } from './RoomsDiscovery';
import { PartnerDiscovery, FriendsTab } from './PartnerDiscovery';
import { ClassesTab } from './ClassesTab';
import { RoomScreen } from './RoomScreen';

const T = {
  ar: {
    title: 'DeutschFlow Live Community',
    welcome: 'تحدث الألمانية الآن — غرف صوتية حية مع أصدقائك وزملائك ومعلميك، بنفس حسابك ومستواك.',
    liveRooms: 'الغرف الحية', liveRoomsSub: 'اكتشف وانضم لغرف التحدث الجارية',
    findPartner: 'ابحث عن شريك', findPartnerSub: 'دعوة تحدث ثنائية خاصة',
    myFriends: 'أصدقائي', myFriendsSub: 'ادعُ أصدقاءك لجلسة تحدث',
    myClasses: 'فصولي', myClassesSub: 'غرف معلمك وجلساتك و تغذيته الراجعة',
    activeRooms: 'غرفك المفتوحة', invites: 'دعوات تحدث واردة — تنتهي بعد 5 دقائق',
    accept: 'قبول', decline: 'رفض', emptyRooms: 'أنت لست في غرفة الآن.',
    participants: 'مشاركين', back: 'عودة', leave: 'مغادرة الغرفة',
    roomClosed: 'أُغلق الغرفة.', offline: 'خدمة المجتمع غير متاحة — تحقق من اتصالك.',
    backToCommunity: 'عودة للمجتمع',
  },
  en: {
    title: 'DeutschFlow Live Community',
    welcome: 'Speak German now — live audio rooms with your friends, classmates and teachers, on the same account and level.',
    liveRooms: 'Live Rooms', liveRoomsSub: 'Discover and join running speaking rooms',
    findPartner: 'Find a Partner', findPartnerSub: 'A private 1-to-1 speaking invitation',
    myFriends: 'My Friends', myFriendsSub: 'Invite your friends to speak',
    myClasses: 'My Classes', myClassesSub: 'Your teacher rooms, sessions and feedback',
    activeRooms: 'Your open rooms', invites: 'Incoming speaking invitations — expire in 5 minutes',
    accept: 'Accept', decline: 'Decline', emptyRooms: 'You are not in a room right now.',
    participants: 'participants', back: 'Back', leave: 'Leave room',
    roomClosed: 'The room was closed.', offline: 'Community service unavailable — check your connection.',
    backToCommunity: 'Back to community',
  },
  de: {
    title: 'DeutschFlow Live Community',
    welcome: 'Sprich jetzt Deutsch — Live-Audioräume mit Freunden, Klasse und Lehrkraft, im selben Konto und Niveau.',
    liveRooms: 'Live-Räume', liveRoomsSub: 'Laufende Sprechräume entdecken und beitreten',
    findPartner: 'Partner finden', findPartnerSub: 'Private 1-zu-1-Sprecheinladung',
    myFriends: 'Meine Freunde', myFriendsSub: 'Lade Freunde zum Sprechen ein',
    myClasses: 'Meine Klassen', myClassesSub: 'Lehrerräume, Sitzungen und Rückmeldungen',
    activeRooms: 'Deine offenen Räume', invites: 'Eingegangene Sprecheinladungen — laufen in 5 Minuten ab',
    accept: 'Annehmen', decline: 'Ablehnen', emptyRooms: 'Du bist gerade in keinem Raum.',
    participants: 'Teilnehmer', back: 'Zurück', leave: 'Raum verlassen',
    roomClosed: 'Der Raum wurde geschlossen.', offline: 'Community-Dienst nicht erreichbar — Verbindung prüfen.',
    backToCommunity: 'Zurück zur Community',
  },
} as const;

type CommunityTab = 'landing' | 'rooms' | 'partner' | 'friends' | 'classes';

export const LiveCommunitySection: React.FC<{
  lang: UILanguage;
  onBack: () => void;
  initialTab?: CommunityTab;
  deepLinkRoomId?: string;
  /** Fired once the deep-linked room was consumed (so reopening the tab
   *  later does NOT auto-join a stale room). */
  onRoomConsumed?: () => void;
}> = ({ lang, onBack, initialTab = 'landing', deepLinkRoomId, onRoomConsumed }) => {
  const t = T[lang];
  const [tab, setTab] = useState<CommunityTab>(initialTab);
  const [capabilitiesOk, setCapabilitiesOk] = useState(true);
  const [invites, setInvites] = useState<PartnerInvitation[]>([]);
  const [myRooms, setMyRooms] = useState<LiveRoom[]>([]);
  const [activeRoom, setActiveRoom] = useState<{ room: LiveRoom; joinToken: string; wsPath: string; role: 'host' | 'speaker' | 'listener' } | null>(
    deepLinkRoomId ? null : null
  );
  const [entering, setEntering] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const pollRef = useRef<number | null>(null);

  const loadLanding = useCallback(async () => {
    try {
      const cap = await fetchLiveCapabilities();
      setCapabilitiesOk(cap.enabled);
      if (cap.enabled) {
        const [inv, mine] = await Promise.all([fetchMyInvitations(), fetchMyLiveRooms()]);
        setInvites(inv.incoming);
        setMyRooms(mine.rooms);
      }
    } catch {
      setCapabilitiesOk(false);
    }
  }, []);

  useEffect(() => {
    void loadLanding();
    if (deepLinkRoomId) {
      void enterById(deepLinkRoomId);
    }
    // Poll for incoming invitations while the community area is open — the
    // in-app notification surface for §5/§6 (push covers closed app states).
    pollRef.current = window.setInterval(() => {
      void loadLanding();
    }, 20_000);
    return () => {
      if (pollRef.current !== null) window.clearInterval(pollRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadLanding, deepLinkRoomId]);

  const enterById = async (roomId: string) => {
    setEntering(true);
    onRoomConsumed?.();
    try {
      const res = await joinLiveRoom(roomId);
      setActiveRoom({ room: res.room, joinToken: res.joinToken, wsPath: res.wsPath, role: res.role });
      setTab('landing');
    } catch {
      setActiveRoom(null);
    } finally {
      setEntering(false);
    }
  };

  const enterRoom = async (room: LiveRoom) => {
    setEntering(true);
    try {
      const res = await joinLiveRoom(room.id);
      setActiveRoom({ room: res.room, joinToken: res.joinToken, wsPath: res.wsPath, role: res.role });
    } catch {
      // authorization errors (full / ended / not-a-friend) surface on discovery
    } finally {
      setEntering(false);
    }
  };

  const respond = async (id: string, decision: 'accepted' | 'declined') => {
    try {
      const res = await respondToInvitation(id, decision);
      if (decision === 'accepted' && res.roomId) {
        await enterById(res.roomId);
        return;
      }
    } catch {
      // handled/expired invitations just disappear on the next poll
    }
    void loadLanding();
  };

  if (activeRoom) {
    return (
      <div className="space-y-4">
        <button type="button" onClick={() => { activeRoom && setActiveRoom(null); void loadLanding(); }}
          className="inline-flex items-center gap-1.5 rounded-xl bg-white dark:bg-[#062924] border border-[#0D4A42]/15 px-3.5 py-2 text-xs font-bold text-[#52615D] dark:text-[#A9C9C3]">
          <ArrowRight className="w-4 h-4 rtl:rotate-180" /> {t.backToCommunity}
        </button>
        <RoomScreen
          key={activeRoom.room.id}
          room={activeRoom.room}
          joinToken={activeRoom.joinToken}
          wsPath={activeRoom.wsPath}
          lang={lang}
          onLeave={() => {
            setActiveRoom(null);
            void loadLanding();
          }}
        />
      </div>
    );
  }

  const Destinations = () => (
    <div className="grid grid-cols-2 gap-3">
      {([
        { id: 'rooms' as CommunityTab, icon: <Radio className="w-6 h-6" />, title: t.liveRooms, sub: t.liveRoomsSub, primary: true },
        { id: 'partner' as CommunityTab, icon: <UserRound className="w-6 h-6" />, title: t.findPartner, sub: t.findPartnerSub },
        { id: 'friends' as CommunityTab, icon: <Users className="w-6 h-6" />, title: t.myFriends, sub: t.myFriendsSub },
        { id: 'classes' as CommunityTab, icon: <GraduationCap className="w-6 h-6" />, title: t.myClasses, sub: t.myClassesSub },
      ]).map((d) => (
        <button key={d.id} type="button" onClick={() => setTab(d.id)}
          className={`df-module-card rounded-2xl p-4 text-start ${d.primary ? 'ring-2 ring-[#C8962E]/60' : ''}`}>
          <span className={`w-11 h-11 rounded-2xl flex items-center justify-center mb-2.5 ${d.primary ? 'bg-gradient-to-br from-[#F3CF68] to-[#C8962E] text-[#041B18]' : 'bg-[#0D4A42]/10 text-[#0D4A42] dark:bg-[#3EF2DF]/10 dark:text-[#3EF2DF]'}`}>
            {d.icon}
          </span>
          <h3 className="text-sm font-bold text-[#093D38] dark:text-white">{d.title}</h3>
          <p className="text-[11px] text-[#52615D] dark:text-[#A9C9C3] mt-0.5 line-clamp-2">{d.sub}</p>
        </button>
      ))}
    </div>
  );

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#0D4A42] to-[#041B18] text-white p-5 sm:p-7">
        <div className="absolute -top-6 -end-6 w-36 h-36 rounded-full bg-[#F3CF68]/10 blur-2xl" aria-hidden="true" />
        <div className="flex items-center gap-3">
          <span className="w-12 h-12 rounded-2xl bg-gradient-to-br from-[#F3CF68] to-[#C8962E] text-[#041B18] flex items-center justify-center">
            <Mic className="w-6 h-6" />
          </span>
          <div className="min-w-0">
            <h1 className="text-lg sm:text-xl font-bold">{t.title}</h1>
            <p className="text-xs text-white/70 mt-0.5 leading-relaxed">{t.welcome}</p>
          </div>
        </div>
      </div>

      {!capabilitiesOk ? (
        <div className="rounded-2xl bg-red-50 dark:bg-red-900/25 px-4 py-3 text-xs font-semibold text-red-700 dark:text-red-300">
          {t.offline}
        </div>
      ) : null}

      {/* Pending invitations strip (real, expiring — §5/§6 in-app surface) */}
      {invites.length > 0 ? (
        <div className="rounded-2xl border-2 border-[#C8962E]/50 bg-[#FFF8E6] dark:bg-[#2A2208] p-4">
          <p className="text-[11px] font-bold uppercase text-[#8A6A14] dark:text-[#F3CF68] mb-2">{t.invites}</p>
          <div className="space-y-2">
            {invites.map((inv) => (
              <div key={inv.id} className="flex items-center justify-between gap-2">
                <span className="text-sm font-bold text-[#093D38] dark:text-white truncate">{inv.name}</span>
                <span className="flex gap-1.5">
                  <button type="button" onClick={() => void respond(inv.id, 'accepted')}
                    className="rounded-lg bg-gradient-to-br from-[#F3CF68] to-[#C8962E] text-[#041B18] px-3 py-1.5 text-[11px] font-bold">{t.accept}</button>
                  <button type="button" onClick={() => void respond(inv.id, 'declined')}
                    className="rounded-lg bg-white dark:bg-[#062924] border border-[#0D4A42]/20 text-[#52615D] px-3 py-1.5 text-[11px] font-bold">{t.decline}</button>
                </span>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {tab === 'landing' ? (
        <>
          <Destinations />
          {/* My open rooms + refresh */}
          <div className="df-module-card rounded-2xl p-4">
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#093D38] dark:text-white">{t.activeRooms}</h3>
              <button type="button" onClick={() => { void loadLanding(); setRefreshKey((k) => k + 1); }} className="w-8 h-8 rounded-lg bg-white dark:bg-[#062924] border border-[#0D4A42]/15 flex items-center justify-center" aria-label="refresh">
                <RefreshCw className="w-3.5 h-3.5 text-[#0D4A42] dark:text-[#3EF2DF]" />
              </button>
            </div>
            {myRooms.length === 0 ? (
              <p className="text-xs text-[#52615D] dark:text-[#A9C9C3]">{t.emptyRooms}</p>
            ) : (
              <div className="space-y-2">
                {myRooms.map((r) => (
                  <button key={r.id} type="button" onClick={() => void enterRoom(r)} disabled={r.status === 'scheduled'}
                    className="w-full flex items-center justify-between gap-2 rounded-xl bg-white dark:bg-[#062924] border border-[#0D4A42]/12 px-3 py-2.5 text-start disabled:opacity-55">
                    <span className="min-w-0">
                      <span className="block text-sm font-bold text-[#093D38] dark:text-white truncate">{r.title}</span>
                      <span className="block text-[11px] text-[#52615D] dark:text-[#A9C9C3]">
                        {r.status === 'live' ? t.liveRooms : t.myClasses} · {(r.liveCount || 0)}/{r.capacity} {t.participants}
                      </span>
                    </span>
                    <Send className="w-4 h-4 text-[#C8962E] rtl:-scale-x-100 shrink-0" />
                  </button>
                ))}
              </div>
            )}
          </div>
        </>
      ) : tab === 'rooms' ? (
        <RoomsDiscovery lang={lang} onEnterRoom={(r) => void enterRoom(r)} />
      ) : tab === 'partner' ? (
        <PartnerDiscovery lang={lang} onEnterPrivateRoom={(id) => void enterById(id)} refreshKey={refreshKey} />
      ) : tab === 'friends' ? (
        <FriendsTab lang={lang} onEnterPrivateRoom={(id) => void enterById(id)} refreshKey={refreshKey} />
      ) : (
        <ClassesTab lang={lang} onEnterRoom={(id) => void enterById(id)} refreshKey={refreshKey} />
      )}

      {tab !== 'landing' ? (
        <button type="button" onClick={() => setTab('landing')}
          className="w-full rounded-xl bg-white dark:bg-[#062924] border border-[#0D4A42]/15 py-2.5 text-xs font-bold text-[#52615D] dark:text-[#A9C9C3]">
          ← {t.back}
        </button>
      ) : null}

      {entering ? (
        <div className="fixed inset-0 z-50 bg-[#041B18]/70 flex items-center justify-center">
          <Loader2 className="w-9 h-9 text-[#F3CF68] animate-spin" />
        </div>
      ) : null}
    </div>
  );
};
