// DeutschFlow Live Community — Find a Partner (brief §5) + My Friends
// destination (§3). Simple discovery-and-invitation flow over existing
// DeutschFlow accounts: search, level filter, friends-first, REAL live
// presence only. Private e-mail / phone / location are never exposed.
// On acceptance the server opens a private 1-to-1 room for both sides.

import React, { useCallback, useEffect, useState } from 'react';
import { Loader2, Mic, RefreshCw, Search, Send, UserRound, X, Zap } from 'lucide-react';
import {
  cancelInvitation,
  fetchMyInvitations,
  fetchPartnerCandidates,
  respondToInvitation,
  sendPartnerInvitation,
  type PartnerCandidate,
  type PartnerInvitation,
} from '../../services/liveCommunityApi';
import { fetchFriends } from '../../services/phase3Api';
import { usernameAvatarUrl } from '../../services/accountApi';
import type { UILanguage } from '../../types/media';

const T = {
  ar: {
    title: 'ابحث عن شريك تحدث', subtitle: 'اختر مستخدماً وأرسل دعوة تحدث ثنائية — الرد يفتح غرفة خاصة',
    search: 'ابحث بالاسم…', level: 'المستوى', friendsOnly: 'أصدقائي فقط', all: 'الكل',
    invite: 'دعوة للتحدث', invited: 'أُرسلت الدعوة ✓', liveNow: 'في غرفة الآن',
    friend: 'صديق', empty: 'لا نتائج — جرب فلتراً آخر.', cancel: 'إلغاء',
    incoming: 'دعوات واردة', outgoing: 'دعوات صادرة', accept: 'قبول', decline: 'رفض',
    none: 'لا دعوات قائمة.', myFriends: 'أصدقائي', inviteFriend: 'دعوة للتحدث',
    noFriends: 'لا أصدقاء بعد — أضف أصدقاء من لوحة الأصدقاء ثم ادعُهم للتحدث.',
    err: 'تعذر إرسال الدعوة.', exists: 'توجد دعوة قائمة بينكما بالفعل.',
    xp: 'نقطة', streak: 'سلسلة', expires: 'تنتهي بعد 5 دقائق',
  },
  en: {
    title: 'Find a speaking partner', subtitle: 'Pick a user and send a 1-to-1 invitation — acceptance opens a private room',
    search: 'Search by name…', level: 'Level', friendsOnly: 'Friends only', all: 'All',
    invite: 'Invite to speak', invited: 'Invitation sent ✓', liveNow: 'In a room now',
    friend: 'Friend', empty: 'No results — try another filter.', cancel: 'Cancel',
    incoming: 'Incoming invitations', outgoing: 'Sent invitations', accept: 'Accept', decline: 'Decline',
    none: 'No pending invitations.', myFriends: 'My friends', inviteFriend: 'Invite to speak',
    noFriends: 'No friends yet — add friends from the social board, then invite them.',
    err: 'Could not send the invitation.', exists: 'A pending invitation already exists between you.',
    xp: 'XP', streak: 'streak', expires: 'Expires in 5 minutes',
  },
  de: {
    title: 'Sprechpartner finden', subtitle: 'Nutzer wählen und 1-zu-1-Einladung senden — die Annahme öffnet einen privaten Raum',
    search: 'Nach Name suchen…', level: 'Niveau', friendsOnly: 'Nur Freunde', all: 'Alle',
    invite: 'Zum Sprechen einladen', invited: 'Einladung gesendet ✓', liveNow: 'Jetzt in einem Raum',
    friend: 'Freund', empty: 'Keine Treffer — anderen Filter versuchen.', cancel: 'Abbrechen',
    incoming: 'Eingegangene Einladungen', outgoing: 'Gesendete Einladungen', accept: 'Annehmen', decline: 'Ablehnen',
    none: 'Keine offenen Einladungen.', myFriends: 'Meine Freunde', inviteFriend: 'Zum Sprechen einladen',
    noFriends: 'Noch keine Freunde — füge Freunde hinzu und lade sie ein.',
    err: 'Einladung konnte nicht gesendet werden.', exists: 'Es besteht bereits eine offene Einladung.',
    xp: 'XP', streak: 'Serie', expires: 'Läuft in 5 Minuten ab',
  },
} as const;

export const PartnerDiscovery: React.FC<{
  lang: UILanguage;
  onEnterPrivateRoom: (roomId: string) => void;
  refreshKey?: number;
}> = ({ lang, onEnterPrivateRoom, refreshKey = 0 }) => {
  const t = T[lang];
  const [partners, setPartners] = useState<PartnerCandidate[]>([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState('');
  const [cefr, setCefr] = useState('');
  const [friendsOnly, setFriendsOnly] = useState(false);
  const [invited, setInvited] = useState<Record<string, boolean>>({});
  const [incoming, setIncoming] = useState<PartnerInvitation[]>([]);
  const [outgoing, setOutgoing] = useState<PartnerInvitation[]>([]);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [p, inv] = await Promise.all([
        fetchPartnerCandidates({ q, cefr, friendsFirst: friendsOnly }),
        fetchMyInvitations(),
      ]);
      setPartners(p.partners);
      setIncoming(inv.incoming);
      setOutgoing(inv.outgoing);
    } catch {
      setPartners([]);
    } finally {
      setLoading(false);
    }
  }, [q, cefr, friendsOnly]);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  const invite = async (userId: string) => {
    setError('');
    try {
      await sendPartnerInvitation(userId);
      setInvited((prev) => ({ ...prev, [userId]: true }));
    } catch (err) {
      setError((err as { code?: string }).code === 'INVITE_EXISTS' ? t.exists : t.err);
    }
  };

  const respond = async (id: string, decision: 'accepted' | 'declined') => {
    try {
      const res = await respondToInvitation(id, decision);
      if (decision === 'accepted' && res.roomId) {
        onEnterPrivateRoom(res.roomId);
        return;
      }
      void load();
    } catch {
      void load();
    }
  };

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-bold text-[#093D38] dark:text-white">{t.title}</h2>
        <p className="text-xs text-[#52615D] dark:text-[#A9C9C3]">{t.subtitle}</p>
      </div>

      <div className="flex flex-wrap gap-2">
        <div className="relative flex-1 min-w-40">
          <Search className="w-4 h-4 text-[#52615D] absolute top-1/2 -translate-y-1/2 start-3" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t.search}
            className="w-full rounded-xl border border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 bg-white dark:bg-[#041B18] ps-9 pe-3 py-2.5 text-sm" />
        </div>
        <select value={cefr} onChange={(e) => setCefr(e.target.value)}
          className="rounded-xl border border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 bg-white dark:bg-[#041B18] px-3 py-2.5 text-sm">
          <option value="">{t.level} — {t.all}</option>
          {['A1', 'A2', 'B1', 'B2', 'C1', 'C2'].map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
        <button type="button" onClick={() => setFriendsOnly((v) => !v)}
          className={`rounded-xl px-3.5 py-2.5 text-xs font-bold ${friendsOnly ? 'bg-[#0D4A42] text-white' : 'bg-white dark:bg-[#062924] border border-[#0D4A42]/15 text-[#52615D] dark:text-[#A9C9C3]'}`}>
          {t.friendsOnly}
        </button>
        <button type="button" onClick={() => void load()} className="w-10 h-10 rounded-xl bg-white dark:bg-[#062924] border border-[#0D4A42]/15 flex items-center justify-center" aria-label="refresh">
          <RefreshCw className="w-4 h-4 text-[#0D4A42] dark:text-[#3EF2DF]" />
        </button>
      </div>

      {error ? <div className="rounded-xl bg-red-50 dark:bg-red-900/25 px-3.5 py-2.5 text-xs font-semibold text-red-700 dark:text-red-300">{error}</div> : null}

      {incoming.length > 0 ? (
        <div className="df-module-card rounded-2xl p-4">
          <h3 className="text-xs font-bold uppercase tracking-wider text-[#093D38] dark:text-white mb-2">{t.incoming} · {t.expires}</h3>
          <div className="space-y-2">
            {incoming.map((inv) => (
              <div key={inv.id} className="flex items-center justify-between gap-2 rounded-xl bg-white dark:bg-[#062924] border border-[#C8962E]/30 px-3 py-2">
                <span className="text-sm font-bold text-[#093D38] dark:text-white truncate">{inv.name}</span>
                <span className="flex gap-1.5">
                  <button type="button" onClick={() => void respond(inv.id, 'accepted')} className="rounded-lg bg-gradient-to-br from-[#F3CF68] to-[#C8962E] text-[#041B18] px-3 py-1.5 text-[11px] font-bold">{t.accept}</button>
                  <button type="button" onClick={() => void respond(inv.id, 'declined')} className="rounded-lg bg-white dark:bg-[#062924] border border-[#0D4A42]/20 text-[#52615D] px-3 py-1.5 text-[11px] font-bold">{t.decline}</button>
                </span>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {outgoing.length > 0 ? (
        <div className="df-module-card rounded-2xl p-4">
          <h3 className="text-xs font-bold uppercase tracking-wider text-[#093D38] dark:text-white mb-2">{t.outgoing}</h3>
          <div className="space-y-2">
            {outgoing.map((inv) => (
              <div key={inv.id} className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold text-[#172320] dark:text-[#E8F3F0] truncate">{inv.name}</span>
                <button type="button" onClick={() => void cancelInvitation(inv.id).then(load)} className="rounded-lg bg-white dark:bg-[#062924] border border-[#0D4A42]/20 text-[#52615D] px-2.5 py-1 text-[11px] font-bold">
                  {t.cancel}
                </button>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {loading ? (
        <div className="flex justify-center py-10"><Loader2 className="w-7 h-7 text-[#C8962E] animate-spin" /></div>
      ) : partners.length === 0 ? (
        <div className="df-module-card rounded-2xl p-8 text-center">
          <UserRound className="w-10 h-10 text-[#C8962E] mx-auto mb-3" />
          <p className="text-sm font-semibold text-[#52615D] dark:text-[#A9C9C3]">{t.empty}</p>
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          {partners.map((p) => (
            <div key={p.userId} className="df-module-card rounded-2xl p-4 flex flex-col items-center text-center">
              {/* Circular avatar portrait — real account artwork (owner request) */}
              <div className="relative">
                {/* Initials sit BEHIND the image: opaque avatars cover them,
                    accounts without artwork show a branded letter disc. */}
                <span className="absolute inset-0 rounded-full bg-gradient-to-br from-[#0D4A42] to-[#041B18] flex items-center justify-center text-lg font-extrabold text-[#F3CF68]">
                  {(p.displayName || p.username || '?').trim().charAt(0).toUpperCase()}
                </span>
                <img
                  src={usernameAvatarUrl(p.username, p.avatarV)}
                  alt={p.displayName}
                  loading="lazy"
                  className="relative w-20 h-20 rounded-full object-cover ring-2 ring-[#C8962E]/70"
                />
                {p.liveNow ? (
                  <span className="absolute -bottom-0.5 -end-0.5 w-5 h-5 rounded-full bg-[#0D4A42] border-2 border-[#F7F3EA] dark:border-[#041B18] flex items-center justify-center">
                    <Zap className="w-3 h-3 text-[#F3CF68]" />
                  </span>
                ) : null}
              </div>
              <h3 className="mt-2.5 text-sm font-bold text-[#093D38] dark:text-white truncate max-w-full">{p.displayName}</h3>
              <p className="text-[11px] font-semibold text-[#52615D] dark:text-[#A9C9C3]">
                {p.germanLevel || '—'} · {p.totalXp} {t.xp} · 🔥 {p.streak}
              </p>
              {p.isFriend ? (
                <span className="mt-1 rounded-full bg-[#C8962E]/15 text-[#8A6A14] dark:text-[#F3CF68] text-[10px] font-bold px-2 py-0.5">{t.friend}</span>
              ) : (
                <span className="mt-1 h-[18px]" />
              )}
              <button type="button" onClick={() => void invite(p.userId)} disabled={invited[p.userId]}
                className={`mt-2.5 w-full rounded-xl py-2 text-xs font-bold inline-flex items-center justify-center gap-1.5 ${
                  invited[p.userId] ? 'bg-[#0D4A42]/10 text-[#0D4A42]/50 dark:text-[#3EF2DF]/40' : 'bg-[#0D4A42] text-white'
                }`}>
                <Mic className="w-3.5 h-3.5" /> {invited[p.userId] ? t.invited : t.invite}
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

// My Friends destination — reuse the EXISTING friend system (brief §5).
export const FriendsTab: React.FC<{
  lang: UILanguage;
  onEnterPrivateRoom: (roomId: string) => void;
  refreshKey?: number;
}> = ({ lang, onEnterPrivateRoom, refreshKey = 0 }) => {
  const t = T[lang];
  const [friends, setFriends] = useState<Array<{ username: string; displayName: string; level: string | null; streak: number; weekXp: number; userId: string; avatarUrl?: string }>>([]);
  const [loading, setLoading] = useState(true);
  const [invited, setInvited] = useState<Record<string, boolean>>({});
  const [incoming, setIncoming] = useState<PartnerInvitation[]>([]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      // The friend list carries usernames only; the partner directory maps
      // username → userId so invitations target real account ids.
      const [f, inv, dir] = await Promise.all([fetchFriends(), fetchMyInvitations(), fetchPartnerCandidates({})]);
      const idByUsername = new Map(dir.partners.map((p) => [p.username, p.userId]));
      setFriends(
        f.friends.map((fr) => ({ ...fr, userId: idByUsername.get(fr.username) || '' }))
      );
      setIncoming(inv.incoming);
    } catch {
      setFriends([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  const invite = async (userId: string) => {
    try {
      await sendPartnerInvitation(userId);
      setInvited((prev) => ({ ...prev, [userId]: true }));
    } catch {
      // invitation errors surface through the partner tab's pending state
    }
  };

  const respond = async (id: string, decision: 'accepted' | 'declined') => {
    const res = await respondToInvitation(id, decision).catch(() => null);
    if (decision === 'accepted' && res?.roomId) {
      onEnterPrivateRoom(res.roomId);
      return;
    }
    void load();
  };

  return (
    <div className="space-y-4">
      <h2 className="text-lg font-bold text-[#093D38] dark:text-white">{t.myFriends}</h2>
      {incoming.length > 0 ? (
        <div className="df-module-card rounded-2xl p-4">
          <h3 className="text-xs font-bold uppercase tracking-wider text-[#093D38] dark:text-white mb-2">{t.incoming}</h3>
          {incoming.map((inv) => (
            <div key={inv.id} className="flex items-center justify-between gap-2 py-1.5">
              <span className="text-sm font-bold text-[#093D38] dark:text-white">{inv.name}</span>
              <span className="flex gap-1.5">
                <button type="button" onClick={() => void respond(inv.id, 'accepted')} className="rounded-lg bg-[#0D4A42] text-white px-3 py-1.5 text-[11px] font-bold">{t.accept}</button>
                <button type="button" onClick={() => void respond(inv.id, 'declined')} className="rounded-lg bg-white dark:bg-[#062924] border border-[#0D4A42]/20 text-[#52615D] px-3 py-1.5 text-[11px] font-bold">{t.decline}</button>
              </span>
            </div>
          ))}
        </div>
      ) : null}
      {loading ? (
        <div className="flex justify-center py-10"><Loader2 className="w-7 h-7 text-[#C8962E] animate-spin" /></div>
      ) : friends.length === 0 ? (
        <div className="df-module-card rounded-2xl p-8 text-center">
          <UserRound className="w-10 h-10 text-[#C8962E] mx-auto mb-3" />
          <p className="text-sm font-semibold text-[#52615D] dark:text-[#A9C9C3]">{t.noFriends}</p>
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          {friends.map((f) => (
            <div key={f.username} className="df-module-card rounded-2xl p-4 flex flex-col items-center text-center">
              <span className="relative inline-flex">
                <span className="absolute inset-0 rounded-full bg-gradient-to-br from-[#0D4A42] to-[#041B18] flex items-center justify-center text-lg font-extrabold text-[#F3CF68]">
                  {(f.displayName || f.username || '?').trim().charAt(0).toUpperCase()}
                </span>
                <img
                  src={f.avatarUrl}
                  alt={f.displayName}
                  loading="lazy"
                  className="relative w-20 h-20 rounded-full object-cover ring-2 ring-[#C8962E]/70"
                />
              </span>
              <h3 className="mt-2.5 text-sm font-bold text-[#093D38] dark:text-white truncate max-w-full">{f.displayName}</h3>
              <p className="text-[11px] font-semibold text-[#52615D] dark:text-[#A9C9C3]">{f.level || '—'} · 🔥 {f.streak} · {f.weekXp} {t.xp}</p>
              <button type="button" onClick={() => f.userId && void invite(f.userId)} disabled={invited[f.username] || !f.userId}
                className={`mt-2.5 w-full rounded-xl py-2 text-xs font-bold inline-flex items-center justify-center gap-1.5 ${
                  invited[f.username] ? 'bg-[#0D4A42]/10 text-[#0D4A42]/50 dark:text-[#3EF2DF]/40' : f.userId ? 'bg-[#0D4A42] text-white' : 'bg-[#0D4A42]/10 text-[#0D4A42]/40 dark:text-[#3EF2DF]/30'
                }`}>
                <Send className="w-3.5 h-3.5" /> {invited[f.username] ? t.invited : t.inviteFriend}
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
