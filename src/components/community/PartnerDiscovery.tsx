// DeutschFlow Live Community — Find a Partner (§8 + owner mockup #6) and the
// Friends & Invitations interface (§9).
//
// Partner discovery: level dropdown + Online Now + Interests filters over REAL
// data, circular gold-ring cards with real portraits (usernameAvatarUrl),
// online status from the signaling hub (never fabricated), and real
// invitations that open an authorized private audio session on acceptance.
// Interests are user-editable comma tags (§8) shown on every card.
//
// Friends: my friends grid (avatars versioned server-side), incoming/sent
// requests with accept/decline/cancel, add-by-username, and Invite-to-Speak
// on every friend.

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowRight, Check, Loader2, RefreshCw, Search, Send, UserPlus, Users } from 'lucide-react';
import { useLiveRoom } from '../../services/liveRoomContext';
import {
  fetchPartnerCandidates,
  sendPartnerInvitation,
  saveMyInterests,
  type PartnerCandidate,
} from '../../services/liveCommunityApi';
import { fetchFriends, sendFriendRequest, respondFriendRequest, cancelFriendRequest } from '../../services/phase3Api';
import { usernameAvatarUrl } from '../../services/accountApi';
import type { UILanguage } from '../../types/media';

const T = {
  ar: {
    partnerTitle: 'ابحث عن شريك', partnerSub: 'ابحث عن شخص للتدرب على الألمانية معه',
    friendsTitle: 'أصدقائي', friendsSub: 'ادعُ أصدقاءك لجلسة تحدث',
    searchPh: 'ابحث بالاسم…', level: 'المستوى', onlineNow: 'متصل الآن', withInterests: 'لديه اهتمامات',
    invite: 'ادعُ للتحدث', invited: 'أُرسلت ✓', online: 'متصل', offline: 'غير متصل الآن',
    myInterestsBtn: 'عدّل اهتماماتك', saveInterests: 'حفظ', interestsSaved: 'حُفظت ✓',
    empty: 'لا متعلمين مطابقين — وسّع البحث.',
    addFriend: 'أضف صديقاً بالاسم', addBtn: 'إرسال', friendAdded: 'تم الإرسال ✓', friendAuto: 'أصبحت صديقين ✓',
    incoming: 'طلبات واردة', outgoing: 'طلبات أرسلتها', accept: 'قبول', reject: 'رفض', cancelReq: 'إلغاء',
    onlineFriends: 'متصلون الآن', myFriends: 'كل الأصدقاء', inviteSpeak: 'تحدث الآن',
    noFriends: 'لا أصدقاء بعد — أضفهم من الأعلى ثم ادعُهم لجلسة تحدث.',
    cancelOk: 'أُلغيت ✓', weekXp: 'نقاط الأسبوع', back: 'عودة', me: 'أنت',
  },
  en: {
    partnerTitle: 'Find a Partner', partnerSub: 'Find someone to practice German with',
    friendsTitle: 'My Friends', friendsSub: 'Invite your friends to speak',
    searchPh: 'Search by name…', level: 'Level', onlineNow: 'Online now', withInterests: 'Has interests',
    invite: 'Invite to Speak', invited: 'Sent ✓', online: 'Online', offline: 'Offline now',
    myInterestsBtn: 'Edit your interests', saveInterests: 'Save', interestsSaved: 'Saved ✓',
    empty: 'No matching learners — widen the search.',
    addFriend: 'Add a friend by username', addBtn: 'Send', friendAdded: 'Request sent ✓', friendAuto: 'You are friends ✓',
    incoming: 'Incoming requests', outgoing: 'Sent requests', accept: 'Accept', reject: 'Decline', cancelReq: 'Cancel',
    onlineFriends: 'Online now', myFriends: 'All friends', inviteSpeak: 'Speak now',
    noFriends: 'No friends yet — add them above, then invite them to speak.',
    cancelOk: 'Cancelled ✓', weekXp: 'week XP', back: 'Back', me: 'you',
  },
  de: {
    partnerTitle: 'Partner finden', partnerSub: 'Finde jemanden zum Deutsch-Üben',
    friendsTitle: 'Meine Freunde', friendsSub: 'Lade Freunde zum Sprechen ein',
    searchPh: 'Nach Name suchen…', level: 'Niveau', onlineNow: 'Jetzt online', withInterests: 'Mit Interessen',
    invite: 'Zum Sprechen einladen', invited: 'Gesendet ✓', online: 'Online', offline: 'Jetzt offline',
    myInterestsBtn: 'Interessen bearbeiten', saveInterests: 'Speichern', interestsSaved: 'Gespeichert ✓',
    empty: 'Keine passenden Lernenden — Suche erweitern.',
    addFriend: 'Freund nach Name hinzufügen', addBtn: 'Senden', friendAdded: 'Anfrage gesendet ✓', friendAuto: 'Ihr seid Freunde ✓',
    incoming: 'Eingegangene Anfragen', outgoing: 'Gesendete Anfragen', accept: 'Annehmen', reject: 'Ablehnen', cancelReq: 'Abbrechen',
    onlineFriends: 'Jetzt online', myFriends: 'Alle Freunde', inviteSpeak: 'Jetzt sprechen',
    noFriends: 'Noch keine Freunde — füge sie oben hinzu und lade sie ein.',
    cancelOk: 'Abgebrochen ✓', weekXp: 'Wochen-XP', back: 'Zurück', me: 'du',
  },
} as const;

const LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];

function initials(name: string): string {
  const s = (name || '?').trim();
  return s ? s[0].toUpperCase() : '?';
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
  const [onlineOnly, setOnlineOnly] = useState(false);
  const [withInterests, setWithInterests] = useState(false);
  const [sentTo, setSentTo] = useState<Record<string, 'sent' | 'fail'>>({});
  const [editingInterests, setEditingInterests] = useState(false);
  const [myInterests, setMyInterests] = useState('');
  const [interestsSaved, setInterestsSaved] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchPartnerCandidates({ cefr: level, q, friendsFirst: false });
      let list = res.partners;
      if (onlineOnly) list = list.filter((p) => p.liveNow);
      if (withInterests) list = list.filter((p) => p.interests.trim().length > 0);
      setPartners(list);
    } catch {
      setPartners([]);
    } finally {
      setLoading(false);
    }
  }, [level, q, onlineOnly, withInterests]);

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
    window.setTimeout(() => setSentTo((s) => {
      const next = { ...s };
      delete next[userId];
      return next;
    }), 5000);
  };

  const saveInterests = async () => {
    try {
      await saveMyInterests(myInterests);
      setInterestsSaved(true);
      window.setTimeout(() => { setInterestsSaved(false); setEditingInterests(false); void load(); }, 1100);
    } catch {
      // editor stays open on failure
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2.5">
        <button type="button" onClick={onBack} className="grid h-9 w-9 place-items-center rounded-xl border border-[#0D4A42]/15 bg-white dark:bg-[#062924]" aria-label={t.back}>
          <ArrowRight className="h-4 w-4 rtl:-scale-x-100 text-[#0D4A42] dark:text-[#3EF2DF]" />
        </button>
        <div>
          <h2 className="text-lg font-bold text-[#093D38] dark:text-white">{t.partnerTitle}</h2>
          <p className="text-xs text-[#52615D] dark:text-[#A9C9C3]">{t.partnerSub}</p>
        </div>
      </div>

      {/* hero illustration — chat bubble + German flag disc (mockup #6) */}
      <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#032F2A] to-[#071C2B] py-6 text-center">
        <div className="absolute inset-0 opacity-50" aria-hidden="true">
          <span className="absolute left-8 top-4 h-1.5 w-1.5 rounded-full bg-[#F3CF68]" />
          <span className="absolute right-12 top-8 h-1 w-1 rounded-full bg-white/60" />
          <span className="absolute bottom-4 right-1/4 h-1.5 w-1.5 rounded-full bg-[#3EF2DF]" />
          <span className="absolute bottom-6 left-1/4 h-1 w-1 rounded-full bg-white/50" />
        </div>
        <span className="relative inline-grid h-16 w-24 place-items-center rounded-3xl bg-[#0D4A42] shadow-xl">
          <span className="absolute -left-2 top-3 h-0 w-0 border-b-[12px] border-l-[14px] border-b-transparent border-l-[#0D4A42]" />
          <span className="flex gap-1.5">
            <span className="h-2 w-2 rounded-full bg-[#F3CF68]" />
            <span className="h-2 w-2 rounded-full bg-[#F3CF68]" />
            <span className="h-2 w-2 rounded-full bg-[#F3CF68]" />
          </span>
        </span>
        <span className="relative ms-2 inline-grid h-11 w-11 -translate-y-3 place-items-center overflow-hidden rounded-full shadow-xl ring-2 ring-[#041B18]/50 bg-gradient-to-b from-black via-red-600 to-yellow-400" />
      </div>

      {/* filters (mockup #6) */}
      <div className="df-module-card rounded-2xl p-3.5">
        <div className="mb-2.5 flex gap-2">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute start-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#52615D]" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t.searchPh} maxLength={40}
              className="w-full rounded-xl border border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 bg-white dark:bg-[#041B18] ps-8 pe-3 py-2 text-sm" />
          </div>
          <select value={level} onChange={(e) => setLevel(e.target.value)}
            className="rounded-xl border border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 bg-white dark:bg-[#041B18] px-3 py-2 text-sm font-bold">
            <option value="">{t.level}</option>
            {LEVELS.map((l) => <option key={l} value={l}>{l}</option>)}
          </select>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <button type="button" onClick={() => setOnlineOnly((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] font-bold ${onlineOnly ? 'bg-[#0D4A42] text-white' : 'border border-[#0D4A42]/15 bg-white text-[#52615D] dark:bg-[#062924] dark:text-[#A9C9C3]'}`}>
            <span className="h-2 w-2 rounded-full bg-emerald-500" /> {t.onlineNow}
          </button>
          <button type="button" onClick={() => setWithInterests((v) => !v)}
            className={`rounded-full px-3 py-1.5 text-[11px] font-bold ${withInterests ? 'bg-gradient-to-br from-[#F3CF68] to-[#C8962E] text-[#041B18]' : 'border border-[#0D4A42]/15 bg-white text-[#52615D] dark:bg-[#062924] dark:text-[#A9C9C3]'}`}>
            {t.withInterests}
          </button>
          <button type="button" onClick={() => void load()} className="ms-auto grid h-7 w-7 place-items-center rounded-lg border border-[#0D4A42]/15 bg-white dark:bg-[#062924]" aria-label="refresh">
            <RefreshCw className="h-3.5 w-3.5 text-[#0D4A42] dark:text-[#3EF2DF]" />
          </button>
        </div>
      </div>

      {/* my interests editor (§8 — real, user-editable, shown on my card) */}
      <div className="df-module-card rounded-2xl p-3.5">
        {editingInterests ? (
          <div className="flex gap-2">
            <input value={myInterests} onChange={(e) => setMyInterests(e.target.value)} placeholder="Reisen, Fußball, Technik…" maxLength={120}
              className="flex-1 rounded-xl border border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 bg-white dark:bg-[#041B18] px-3 py-2 text-sm" />
            <button type="button" onClick={() => void saveInterests()} className="rounded-xl bg-[#0D4A42] px-4 text-xs font-bold text-white">
              {interestsSaved ? <Check className="h-4 w-4" /> : t.saveInterests}
            </button>
          </div>
        ) : (
          <button type="button" onClick={() => setEditingInterests(true)} className="flex w-full items-center justify-between text-xs font-bold text-[#0D4A42] dark:text-[#3EF2DF]">
            <span>✏️ {t.myInterestsBtn}</span>
            {interestsSaved ? <span className="text-emerald-600">{t.interestsSaved}</span> : null}
          </button>
        )}
      </div>

      {loading ? (
        <div className="grid place-items-center py-8"><Loader2 className="h-7 w-7 animate-spin text-[#C8962E]" /></div>
      ) : partners.length === 0 ? (
        <div className="df-module-card rounded-2xl p-6 text-center text-sm font-semibold text-[#52615D] dark:text-[#A9C9C3]">{t.empty}</div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {partners.slice(0, 24).map((p) => (
            <div key={p.userId} className="df-module-card flex items-center gap-3 rounded-2xl p-3.5">
              <span className="relative shrink-0">
                <span className="block h-14 w-14 overflow-hidden rounded-full p-[3px] bg-gradient-to-br from-[#F3CF68] to-[#C8962E]">
                  <span className="grid h-full w-full place-items-center overflow-hidden rounded-full bg-[#062924]">
                    <img src={usernameAvatarUrl(p.username, p.avatarV)} alt={p.displayName} loading="lazy" className="h-full w-full object-cover" />
                  </span>
                </span>
                <span className={`absolute bottom-0 end-0 h-3.5 w-3.5 rounded-full border-2 border-white dark:border-[#041B18] ${p.liveNow ? 'bg-emerald-500' : 'bg-slate-400'}`} />
              </span>
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-1.5 truncate text-sm font-bold text-[#093D38] dark:text-white">
                  {p.displayName}
                  <span className="rounded-md bg-[#C8962E]/15 px-1.5 py-0.5 text-[9px] font-extrabold text-[#8A6A14] dark:text-[#F3CF68]">{p.germanLevel}</span>
                </p>
                <p className="truncate text-[11px] text-[#52615D] dark:text-[#A9C9C3]">
                  <span className={`font-bold ${p.liveNow ? 'text-emerald-600' : ''}`}>{p.liveNow ? `● ${t.online}` : t.offline}</span>
                  {p.country ? ` · ${p.country}` : ''}
                </p>
                {p.interests ? <p className="truncate text-[10px] italic text-[#52615D]/80 dark:text-[#A9C9C3]/80">✨ {p.interests}</p> : null}
              </div>
              {sentTo[p.userId] === 'sent' ? (
                <span className="shrink-0 rounded-xl bg-emerald-500/15 px-3 py-2 text-[11px] font-bold text-emerald-700 dark:text-emerald-300">{t.invited}</span>
              ) : (
                <button type="button" onClick={() => void invite(p.userId)} disabled={!p.liveNow}
                  title={p.liveNow ? t.invite : t.offline}
                  className="shrink-0 rounded-xl bg-[#0D4A42] px-3.5 py-2 text-[11px] font-extrabold text-white disabled:opacity-40">
                  {t.invite}
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

// ============================================================================
// FRIENDS & INVITATIONS (§9)
// ============================================================================

interface FriendRow {
  username: string;
  displayName: string;
  avatarUrl: string;
  level: string | null;
  streak: number;
  weekXp: number;
}

export const FriendsTab: React.FC<{
  lang: UILanguage;
  onBack: () => void;
  refreshKey: number;
}> = ({ lang, onBack, refreshKey }) => {
  const t = T[lang];
  const [friends, setFriends] = useState<FriendRow[]>([]);
  const [incoming, setIncoming] = useState<Array<{ id: number; requester_username: string; requester_display: string }>>([]);
  const [outgoing, setOutgoing] = useState<Array<{ id: number; addressee_username: string; addressee_display: string }>>([]);
  const [loading, setLoading] = useState(true);
  const [addName, setAddName] = useState('');
  const [addStatus, setAddStatus] = useState('');
  const [cancelled, setCancelled] = useState<Record<number, boolean>>({});

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const f = await fetchFriends();
      setFriends(f.friends.map((x) => ({ username: x.username, displayName: x.displayName, avatarUrl: x.avatarUrl, level: x.level, streak: x.streak, weekXp: x.weekXp })));
      setIncoming(f.incomingRequests);
      setOutgoing(f.outgoingRequests);
    } catch {
      setFriends([]);
      setIncoming([]);
      setOutgoing([]);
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

  const openPrivateRoom = async (username: string) => {
    // resolve the friend's userId from the partner directory, then invite:
    // acceptance opens the authorized private audio session (§8 flow step 4)
    try {
      const res = await fetchPartnerCandidates({ q: username });
      const target = res.partners.find((p) => p.username === username);
      if (target) await sendPartnerInvitation(target.userId);
    } catch {
      // failures surface on the recipient's inbox path
    }
  };

  const respond = async (id: number, action: 'accept' | 'reject') => {
    await respondFriendRequest(id, action).catch(() => undefined);
    void load();
  };

  const cancel = async (id: number) => {
    await cancelFriendRequest(id).catch(() => undefined);
    setCancelled((c) => ({ ...c, [id]: true }));
  };

  const onlineCount = useMemo(() => friends.length, [friends]);

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2.5">
        <button type="button" onClick={onBack} className="grid h-9 w-9 place-items-center rounded-xl border border-[#0D4A42]/15 bg-white dark:bg-[#062924]" aria-label={t.back}>
          <ArrowRight className="h-4 w-4 rtl:-scale-x-100 text-[#0D4A42] dark:text-[#3EF2DF]" />
        </button>
        <div>
          <h2 className="text-lg font-bold text-[#093D38] dark:text-white">{t.friendsTitle}</h2>
          <p className="text-xs text-[#52615D] dark:text-[#A9C9C3]">{t.friendsSub}</p>
        </div>
      </div>

      {/* add by username */}
      <div className="df-module-card rounded-2xl p-3.5">
        <p className="mb-2 text-[11px] font-bold uppercase text-[#52615D] dark:text-[#A9C9C3]">{t.addFriend}</p>
        <div className="flex gap-2">
          <div className="relative flex-1">
            <UserPlus className="pointer-events-none absolute start-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#52615D]" />
            <input value={addName} onChange={(e) => setAddName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void addFriend(); }}
              placeholder="username" maxLength={32}
              className="w-full rounded-xl border border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 bg-white dark:bg-[#041B18] ps-8 pe-3 py-2 text-sm" />
          </div>
          <button type="button" onClick={() => void addFriend()} className="rounded-xl bg-gradient-to-br from-[#F3CF68] to-[#C8962E] px-4 text-xs font-bold text-[#041B18]">{t.addBtn}</button>
        </div>
        {addStatus ? <p className="mt-1.5 text-[11px] font-bold text-[#8A6A14] dark:text-[#F3CF68]">{addStatus}</p> : null}
      </div>

      {loading ? (
        <div className="grid place-items-center py-8"><Loader2 className="h-7 w-7 animate-spin text-[#C8962E]" /></div>
      ) : (
        <>
          {incoming.length > 0 ? (
            <div className="df-module-card rounded-2xl p-3.5">
              <p className="mb-2 flex items-center gap-1.5 text-[11px] font-bold uppercase text-[#52615D] dark:text-[#A9C9C3]">
                <Users className="h-3.5 w-3.5 text-[#C8962E]" /> {t.incoming} ({incoming.length})
              </p>
              <div className="space-y-2">
                {incoming.map((r) => (
                  <div key={r.id} className="flex items-center justify-between gap-2 rounded-xl bg-white dark:bg-[#062924] border border-[#0D4A42]/10 px-2.5 py-2">
                    <span className="min-w-0">
                      <span className="block truncate text-xs font-bold text-[#093D38] dark:text-white">{r.requester_display}</span>
                      <span className="block text-[10px] text-[#52615D]">@{r.requester_username}</span>
                    </span>
                    <span className="flex gap-1.5">
                      <button type="button" onClick={() => void respond(r.id, 'accept')} className="rounded-lg bg-[#0D4A42] px-3 py-1.5 text-[11px] font-bold text-white">{t.accept}</button>
                      <button type="button" onClick={() => void respond(r.id, 'reject')} className="rounded-lg border border-[#0D4A42]/20 px-3 py-1.5 text-[11px] font-bold text-[#52615D] dark:text-[#A9C9C3]">{t.reject}</button>
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          {outgoing.length > 0 ? (
            <div className="df-module-card rounded-2xl p-3.5">
              <p className="mb-2 text-[11px] font-bold uppercase text-[#52615D] dark:text-[#A9C9C3]">{t.outgoing} ({outgoing.length})</p>
              <div className="space-y-2">
                {outgoing.map((r) => (
                  <div key={r.id} className="flex items-center justify-between gap-2 rounded-xl bg-white dark:bg-[#062924] border border-[#0D4A42]/10 px-2.5 py-2">
                    <span className="min-w-0 truncate text-xs font-bold text-[#093D38] dark:text-white">{r.addressee_display} <span className="text-[10px] font-semibold text-[#52615D]">@{r.addressee_username}</span></span>
                    {!cancelled[r.id] ? (
                      <button type="button" onClick={() => void cancel(r.id)} className="rounded-lg border border-[#0D4A42]/20 px-3 py-1.5 text-[11px] font-bold text-[#52615D] dark:text-[#A9C9C3]">{t.cancelReq}</button>
                    ) : (
                      <span className="text-[11px] font-bold text-[#52615D]">{t.cancelOk}</span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          <p className="text-[11px] font-bold uppercase text-[#52615D] dark:text-[#A9C9C3]">
            {t.myFriends} ({onlineCount})
          </p>
          {friends.length === 0 ? (
            <div className="df-module-card rounded-2xl p-6 text-center text-sm font-semibold text-[#52615D] dark:text-[#A9C9C3]">{t.noFriends}</div>
          ) : (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {friends.map((f) => (
                <div key={f.username} className="df-module-card flex flex-col items-center rounded-2xl p-4 text-center">
                  <span className="block h-16 w-16 overflow-hidden rounded-full p-[3px] bg-gradient-to-br from-[#F3CF68] to-[#C8962E]">
                    <span className="grid h-full w-full place-items-center overflow-hidden rounded-full bg-[#062924]">
                      <img src={f.avatarUrl} alt={f.displayName} loading="lazy" className="h-full w-full object-cover" />
                    </span>
                  </span>
                  <p className="mt-2 w-full truncate text-sm font-bold text-[#093D38] dark:text-white">{f.displayName}</p>
                  <p className="text-[10px] font-bold text-[#52615D] dark:text-[#A9C9C3]">{f.level || '—'} · {f.weekXp} {t.weekXp}</p>
                  <button type="button" onClick={() => void openPrivateRoom(f.username)}
                    className="mt-2.5 inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-[#0D4A42] px-3 py-2 text-[11px] font-extrabold text-white">
                    <Send className="h-3.5 w-3.5 rtl:-scale-x-100" /> {t.inviteSpeak}
                  </button>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
};
