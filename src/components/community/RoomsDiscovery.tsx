// DeutschFlow Live Community — Live Rooms discovery + professional room
// creation (§4D/§4E + §10 + owner mockup #7).
//
// Owner-reported bug fix: the create-room form used to live INSIDE the parent
// component's body — every parent re-render remounted it and WIPED ALL FIELDS
// mid-typing. The panel is now a module-level component with a stable type,
// so its state survives any parent re-render.
//
// Creation supports the full §10 field set: title, topic (chips + custom),
// level, room type (public/friends/teacher), description, cover visual
// (upload), max participants, immediate-or-scheduled, and optional friend
// invitations sent right after the room record exists.

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowRight, Camera, CalendarClock, Loader2, Plus, Radio, RefreshCw, UserRound, Users, X } from 'lucide-react';
import { useLiveRoom } from '../../services/liveRoomContext';
import {
  createLiveRoom,
  fetchLiveRooms,
  fetchLiveTopics,
  fetchMyClasses,
  fetchPartnerCandidates,
  sendPartnerInvitation,
  topicTitleFor,
  type LiveRoom,
  type LiveTopic,
  type PartnerCandidate,
} from '../../services/liveCommunityApi';
import { usernameAvatarUrl } from '../../services/accountApi';
import type { UILanguage } from '../../types/media';

const T = {
  ar: {
    title: 'الغرف الحية', subtitle: 'انضم إلى غرفة تحدث جارية أو افتح غرفتك',
    create: 'أنشئ غرفة', refresh: 'تحديث', empty: 'لا توجد غرف الآن — افتح أول غرفة وادعُ أصدقاءك!',
    all: 'الكل', public: 'عامة', friends: 'أصدقاء', class: 'صفية',
    createTitle: 'إنشاء غرفة', roomTitle: 'عنوان الغرفة *', desc: 'وصف قصير (اختياري)', topic: 'الموضوع',
    customTopic: 'أو اكتب موضوعاً خاصاً', level: 'المستوى', mixed: 'مختلط',
    cover: 'صورة الغلاف', participantsCap: 'أقصى عدد للمشاركين', allowReq: 'السماح بطلبات الكلام',
    type: 'نوع الغرفة', classPick: 'الفصل', schedule: 'الجدولة', now: 'الآن', later: 'لاحقاً',
    pickTime: 'التاريخ والوقت', inviteFriends: 'ادعُ أصدقاءً (اختياري)', skip: 'تخطي',
    sendInvites: 'أرسل الدعوات وادخل', createBtn: 'إنشاء الغرفة 🚀', enterNow: 'ادخل الغرفة الآن',
    cancel: 'إلغاء', host: 'المضيف', sched: 'مجدولة', live: 'مباشر', full: 'ممتلئة',
    join: 'دخول', online: 'متصل', createErr: 'تعذر إنشاء الغرفة — حاول مرة أخرى.',
    friendsHint: 'مرئية لأصدقائك المقبولين فقط.', publicHint: 'لكل مستخدمي DeutschFlow.', classHint: 'لطلاب فصل محدد فقط.',
    coverTooBig: 'الصورة كبيرة — الحد الأقصى ≈ 200 كيلوبايت.',
  },
  en: {
    title: 'Live Rooms', subtitle: 'Join a running speaking room or open your own',
    create: 'Create a room', refresh: 'Refresh', empty: 'No rooms right now — open the first one and invite friends!',
    all: 'All', public: 'Public', friends: 'Friends', class: 'Class',
    createTitle: 'Create a Room', roomTitle: 'Room title *', desc: 'Short description (optional)', topic: 'Topic',
    customTopic: 'or type a custom topic', level: 'Level', mixed: 'mixed',
    cover: 'Cover image', participantsCap: 'Max participants', allowReq: 'Allow speaking requests',
    type: 'Room type', classPick: 'Class', schedule: 'Schedule', now: 'Now', later: 'Later',
    pickTime: 'Date & time', inviteFriends: 'Invite friends (optional)', skip: 'Skip',
    sendInvites: 'Send invites & enter', createBtn: 'Create Room 🚀', enterNow: 'Enter the room now',
    cancel: 'Cancel', host: 'Host', sched: 'Scheduled', live: 'Live', full: 'Full',
    join: 'Join', online: 'online', createErr: 'Could not create the room — try again.',
    friendsHint: 'Visible only to your accepted friends.', publicHint: 'Open to every DeutschFlow user.', classHint: 'For students of one class only.',
    coverTooBig: 'Image too large — max ≈ 200 KB.',
  },
  de: {
    title: 'Live-Räume', subtitle: 'Tritt einem laufenden Sprechraum bei oder öffne deinen eigenen',
    create: 'Raum erstellen', refresh: 'Aktualisieren', empty: 'Gerade keine Räume — öffne den ersten und lade Freunde ein!',
    all: 'Alle', public: 'Öffentlich', friends: 'Freunde', class: 'Klasse',
    createTitle: 'Raum erstellen', roomTitle: 'Raumtitel *', desc: 'Kurze Beschreibung (optional)', topic: 'Thema',
    customTopic: 'oder eigenes Thema eintippen', level: 'Niveau', mixed: 'gemischt',
    cover: 'Titelbild', participantsCap: 'Max. Teilnehmer', allowReq: 'Sprechanfragen erlauben',
    type: 'Raumtyp', classPick: 'Klasse', schedule: 'Terminierung', now: 'Jetzt', later: 'Später',
    pickTime: 'Datum & Zeit', inviteFriends: 'Freunde einladen (optional)', skip: 'Überspringen',
    sendInvites: 'Einladungen senden & eintreten', createBtn: 'Raum erstellen 🚀', enterNow: 'Raum jetzt betreten',
    cancel: 'Abbrechen', host: 'Gastgeber', sched: 'Terminiert', live: 'Live', full: 'Voll',
    join: 'Beitreten', online: 'online', createErr: 'Raum konnte nicht erstellt werden — erneut versuchen.',
    friendsHint: 'Nur für deine bestätigten Freunde sichtbar.', publicHint: 'Für alle DeutschFlow-Nutzer offen.', classHint: 'Nur für Schüler einer Klasse.',
    coverTooBig: 'Bild zu groß — max. ≈ 200 KB.',
  },
} as const;

const CEFR_FILTERS = ['mixed', 'A1', 'A2', 'B1', 'B2', 'C1', 'C2'];

/** Resize any image file to ≤ 400px and compress to JPEG ≤ ~200KB. */
async function fileToCoverDataUrl(file: File): Promise<string | null> {
  try {
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const fr = new FileReader();
      fr.onload = () => resolve(String(fr.result));
      fr.onerror = () => reject(new Error('read'));
      fr.readAsDataURL(file);
    });
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const im = new Image();
      im.onload = () => resolve(im);
      im.onerror = () => reject(new Error('decode'));
      im.src = dataUrl;
    });
    const canvas = document.createElement('canvas');
    const scale = Math.min(1, 480 / Math.max(img.width, img.height));
    canvas.width = Math.round(img.width * scale);
    canvas.height = Math.round(img.height * scale);
    const cx = canvas.getContext('2d');
    if (!cx) return null;
    cx.drawImage(img, 0, 0, canvas.width, canvas.height);
    let out = canvas.toDataURL('image/jpeg', 0.82);
    if (out.length > 260_000) out = canvas.toDataURL('image/jpeg', 0.62);
    return out.length <= 280_000 ? out : null;
  } catch {
    return null;
  }
}

export const RoomsDiscovery: React.FC<{
  lang: UILanguage;
  onBack: () => void;
}> = ({ lang, onBack }) => {
  const t = T[lang];
  const ctx = useLiveRoom();
  const [rooms, setRooms] = useState<LiveRoom[]>([]);
  const [loading, setLoading] = useState(true);
  const [cefr, setCefr] = useState('');
  const [type, setType] = useState('');
  const [creating, setCreating] = useState(false);
  const [created, setCreated] = useState<LiveRoom | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchLiveRooms({ cefr, type });
      setRooms(res.rooms);
    } catch {
      setRooms([]);
    } finally {
      setLoading(false);
    }
  }, [cefr, type]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <button type="button" onClick={onBack} className="grid h-9 w-9 place-items-center rounded-xl border border-[#0D4A42]/15 bg-white dark:bg-[#062924]" aria-label={t.cancel}>
            <ArrowRight className="h-4 w-4 rtl:-scale-x-100 text-[#0D4A42] dark:text-[#3EF2DF]" />
          </button>
          <div>
            <h2 className="text-lg font-bold text-[#093D38] dark:text-white">{t.title}</h2>
            <p className="text-xs text-[#52615D] dark:text-[#A9C9C3]">{t.subtitle}</p>
          </div>
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={() => void load()} className="grid h-9 w-9 place-items-center rounded-xl border border-[#0D4A42]/15 bg-white dark:bg-[#062924]" aria-label={t.refresh}>
            <RefreshCw className="h-4 w-4 text-[#0D4A42] dark:text-[#3EF2DF]" />
          </button>
          <button type="button" onClick={() => { setCreating((v) => !v); setCreated(null); }} className="flex h-9 items-center gap-1.5 rounded-xl bg-gradient-to-br from-[#F3CF68] to-[#C8962E] px-4 text-xs font-bold text-[#041B18]">
            <Plus className="h-4 w-4" /> {t.create}
          </button>
        </div>
      </div>

      {/* filter chips — real filtering over real rooms (§4D) */}
      <div className="flex flex-wrap gap-1.5">
        {[{ v: '', label: t.all }, { v: 'public', label: t.public }, { v: 'friends', label: t.friends }, { v: 'class', label: t.class }].map((f) => (
          <button key={f.v || 'all'} type="button" onClick={() => setType(f.v)}
            className={`rounded-full px-3 py-1.5 text-[11px] font-bold ${type === f.v ? 'bg-[#0D4A42] text-white' : 'border border-[#0D4A42]/15 bg-white text-[#52615D] dark:bg-[#062924] dark:text-[#A9C9C3]'}`}>
            {f.label}
          </button>
        ))}
        <span className="mx-1 w-px bg-[#0D4A42]/15" />
        {CEFR_FILTERS.map((c) => (
          <button key={c} type="button" onClick={() => setCefr((v) => (v === c ? '' : c))}
            className={`rounded-full px-3 py-1.5 text-[11px] font-bold ${cefr === c ? 'bg-gradient-to-br from-[#F3CF68] to-[#C8962E] text-[#041B18]' : 'border border-[#0D4A42]/15 bg-white text-[#52615D] dark:bg-[#062924] dark:text-[#A9C9C3]'}`}>
            {c === 'mixed' ? t.all : c}
          </button>
        ))}
      </div>

      {creating ? (
        <CreateRoomPanel
          lang={lang}
          onCreated={(room) => { setCreated(room); void load(); }}
          onCancel={() => setCreating(false)}
        />
      ) : null}

      {created ? (
        <div className="rounded-2xl border-2 border-[#C8962E]/50 bg-[#FFF8E6] dark:bg-[#2A2208] p-4 text-center">
          <p className="text-sm font-bold text-[#8A6A14] dark:text-[#F3CF68]">✓ {created.title}</p>
          <button type="button" onClick={() => void ctx.joinRoom(created.id)} className="mt-3 w-full rounded-xl bg-[#0D4A42] py-2.5 text-sm font-bold text-white">
            {t.enterNow}
          </button>
        </div>
      ) : null}

      {loading ? (
        <div className="grid place-items-center py-10"><Loader2 className="h-7 w-7 animate-spin text-[#C8962E]" /></div>
      ) : rooms.length === 0 ? (
        <div className="df-module-card rounded-2xl p-8 text-center">
          <Radio className="mx-auto mb-3 h-10 w-10 text-[#C8962E]" />
          <p className="text-sm font-semibold text-[#52615D] dark:text-[#A9C9C3]">{t.empty}</p>
          <button type="button" onClick={() => setCreating(true)} className="mt-4 rounded-xl bg-[#0D4A42] px-5 py-2.5 text-sm font-bold text-white">{t.create}</button>
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {rooms.map((r) => {
            const isFull = (r.liveCount || 0) >= r.capacity && r.roomType !== 'class';
            return (
              <button key={r.id} type="button" onClick={() => void ctx.joinRoom(r.id)} disabled={isFull}
                className="df-module-card overflow-hidden rounded-2xl text-start transition-shadow hover:shadow-lg disabled:opacity-55">
                <div className="relative h-24 w-full bg-gradient-to-br from-[#0D4A42] to-[#041B18]">
                  {r.hasCover ? (
                    <img src={`/api/live/rooms/${encodeURIComponent(r.id)}/cover`} alt="" className="h-full w-full object-cover" loading="lazy" />
                  ) : null}
                  {r.status === 'live' ? (
                    <span className="absolute right-2 top-2 rounded-full bg-red-600 px-2 py-0.5 text-[9px] font-extrabold text-white">{t.live}</span>
                  ) : (
                    <span className="absolute right-2 top-2 inline-flex items-center gap-1 rounded-full bg-[#C8962E] px-2 py-0.5 text-[9px] font-extrabold text-[#041B18]">
                      <CalendarClock className="h-2.5 w-2.5" /> {t.sched}
                    </span>
                  )}
                </div>
                <div className="p-3.5">
                  <h3 className="truncate text-sm font-bold text-[#093D38] dark:text-white">{r.title}</h3>
                  {r.topic ? <p className="mt-0.5 truncate text-[11px] text-[#52615D] dark:text-[#A9C9C3]">{r.topic}</p> : null}
                  <div className="mt-2.5 flex items-center justify-between gap-2">
                    <span className="inline-flex min-w-0 items-center gap-1 text-[11px] font-semibold text-[#52615D] dark:text-[#A9C9C3]">
                      <UserRound className="h-3.5 w-3.5 shrink-0 text-[#C8962E]" />
                      <span className="truncate">{r.hostName || r.hostUsername}</span>
                      <span className="rounded-full bg-[#C8962E]/15 px-1.5 py-0.5 text-[9px] font-extrabold text-[#8A6A14] dark:text-[#F3CF68]">{r.cefr}</span>
                    </span>
                    <span className="inline-flex shrink-0 items-center gap-1.5">
                      <span className="inline-flex items-center gap-1 text-[10px] font-bold text-[#52615D] dark:text-[#A9C9C3]">
                        <Users className="h-3 w-3" /> {(r.liveCount || 0)} {t.online}
                      </span>
                      {isFull ? <span className="text-[10px] font-bold text-red-600">{t.full}</span>
                        : <span className="rounded-lg bg-gradient-to-br from-[#F3CF68] to-[#C8962E] px-3 py-1.5 text-[11px] font-extrabold text-[#041B18]">{t.join}</span>}
                    </span>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};

// ============================================================================
// MODULE-LEVEL create panel — the bug-#4 fix: a stable component type keeps
// every field intact across parent re-renders.
// ============================================================================
const CreateRoomPanel: React.FC<{
  lang: UILanguage;
  onCreated: (room: LiveRoom) => void;
  onCancel: () => void;
}> = ({ lang, onCreated, onCancel }) => {
  const t = T[lang];
  const ctx = useLiveRoom();
  const [form, setForm] = useState({
    title: '',
    description: '',
    topic: '',
    customTopic: '',
    cefr: 'mixed',
    roomType: 'public' as 'public' | 'friends' | 'class',
    classId: 0,
    capacity: 12,
    allowRequests: true,
    scheduleMode: 'now' as 'now' | 'later',
    scheduledAt: '',
    coverData: '',
  });
  const [topics, setTopics] = useState<LiveTopic[]>([]);
  const [classes, setClasses] = useState<Array<{ id: number; title: string }>>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [createdRoom, setCreatedRoom] = useState<LiveRoom | null>(null);
  const [friends, setFriends] = useState<PartnerCandidate[]>([]);
  const [picked, setPicked] = useState<Record<string, boolean>>({});
  const [invited, setInvited] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    void fetchLiveTopics(form.cefr).then((r) => setTopics(r.topics)).catch(() => setTopics([]));
  }, [form.cefr]);

  useEffect(() => {
    if (form.roomType === 'class' && classes.length === 0) {
      void fetchMyClasses().then((r) => setClasses(r.teaching.map((c) => ({ id: c.id, title: c.title })))).catch(() => setClasses([]));
    }
  }, [form.roomType, classes.length]);

  const pickCover = async (file: File | undefined) => {
    if (!file) return;
    const data = await fileToCoverDataUrl(file);
    if (!data) {
      setError(t.coverTooBig);
      return;
    }
    setError('');
    setForm((f) => ({ ...f, coverData: data }));
  };

  const submit = async () => {
    if (!form.title.trim() || busy) return;
    setBusy(true);
    setError('');
    try {
      const res = await createLiveRoom({
        title: form.title.trim(),
        description: form.description,
        roomType: form.roomType,
        cefr: form.cefr,
        topic: form.customTopic.trim() || form.topic,
        capacity: form.capacity,
        allowRequests: form.allowRequests,
        classId: form.roomType === 'class' ? form.classId || undefined : undefined,
        scheduledAt: form.scheduleMode === 'later' && form.scheduledAt ? new Date(form.scheduledAt).toISOString() : undefined,
        coverData: form.coverData || undefined,
      });
      if (res.ok && res.room) {
        setCreatedRoom(res.room);
        onCreated(res.room);
        void fetchPartnerCandidates({}).then((r) => setFriends(r.partners.filter((p) => p.isFriend))).catch(() => setFriends([]));
      } else {
        setError(t.createErr);
      }
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : t.createErr);
    } finally {
      setBusy(false);
    }
  };

  const sendInvitesAndEnter = async () => {
    if (createdRoom) {
      const targets = Object.keys(picked).filter((k) => picked[k]);
      for (const uid of targets) {
        await sendPartnerInvitation(uid).catch(() => undefined);
      }
      setInvited(true);
      await ctx.joinRoom(createdRoom.id);
    }
  };

  // ---- post-create: optional friend invitations (§10 last field) ----
  if (createdRoom) {
    return (
      <div className="df-module-card rounded-2xl p-4">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-sm font-bold text-[#093D38] dark:text-white">✓ {createdRoom.title}</h3>
          <button type="button" onClick={() => void ctx.joinRoom(createdRoom.id)} className="rounded-xl bg-gradient-to-br from-[#F3CF68] to-[#C8962E] px-4 py-2 text-xs font-bold text-[#041B18]">
            {t.enterNow}
          </button>
        </div>
        <p className="mb-2 text-[11px] font-bold uppercase text-[#52615D] dark:text-[#A9C9C3]">{t.inviteFriends}</p>
        {friends.length === 0 ? (
          <p className="py-2 text-xs text-[#52615D] dark:text-[#A9C9C3]">—</p>
        ) : (
          <div className="mb-3 flex flex-wrap gap-1.5">
            {friends.map((f) => (
              <button key={f.userId} type="button" onClick={() => setPicked((p) => ({ ...p, [f.userId]: !p[f.userId] }))}
                className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-1 text-[11px] font-bold ${picked[f.userId] ? 'border-[#C8962E] bg-[#C8962E]/15 text-[#8A6A14] dark:text-[#F3CF68]' : 'border-[#0D4A42]/15 bg-white text-[#52615D] dark:bg-[#062924] dark:text-[#A9C9C3]'}`}>
                <img src={usernameAvatarUrl(f.username, f.avatarV)} alt="" className="h-5 w-5 rounded-full object-cover" />
                {f.displayName}
              </button>
            ))}
          </div>
        )}
        <div className="flex gap-2">
          <button type="button" onClick={() => void sendInvitesAndEnter()} className="flex-1 rounded-xl bg-[#0D4A42] py-2.5 text-xs font-bold text-white">
            {invited ? '✓' : t.sendInvites}
          </button>
          <button type="button" onClick={() => void ctx.joinRoom(createdRoom.id)} className="flex-1 rounded-xl border border-[#0D4A42]/15 py-2.5 text-xs font-bold text-[#52615D] dark:text-[#A9C9C3]">
            {t.skip}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="df-module-card rounded-2xl p-4">
      <div className="mb-3 flex items-center justify-between">
        <h3 className="text-sm font-bold text-[#093D38] dark:text-white">{t.createTitle}</h3>
        <button type="button" onClick={onCancel}><X className="h-4 w-4 text-[#52615D]" /></button>
      </div>

      {/* room type chips (mockup #7) */}
      <div className="mb-3 flex gap-1.5">
        {([['public', t.public, '🌐'], ['friends', t.friends, '👥'], ['class', t.class, '🎓']] as const).map(([v, label, ic]) => (
          <button key={v} type="button" onClick={() => setForm((f) => ({ ...f, roomType: v }))}
            className={`flex-1 rounded-full px-2 py-2 text-[11px] font-bold ${form.roomType === v ? 'bg-gradient-to-br from-[#F3CF68] to-[#C8962E] text-[#041B18]' : 'border border-[#0D4A42]/15 bg-white text-[#52615D] dark:bg-[#062924] dark:text-[#A9C9C3]'}`}>
            <span className="me-1">{ic}</span>{label}
          </button>
        ))}
      </div>
      <p className="mb-3 text-[11px] text-[#52615D] dark:text-[#A9C9C3]">
        {form.roomType === 'friends' ? t.friendsHint : form.roomType === 'class' ? t.classHint : t.publicHint}
      </p>

      {/* cover picker */}
      <div className="relative mb-3 h-28 overflow-hidden rounded-2xl bg-gradient-to-br from-[#0D4A42] to-[#041B18]">
        {form.coverData ? (
          <img src={form.coverData} alt="" className="h-full w-full object-cover" />
        ) : (
          <span className="grid h-full w-full place-items-center"><Radio className="h-8 w-8 text-[#F3CF68]/70" /></span>
        )}
        <button type="button" onClick={() => fileRef.current?.click()} className="absolute bottom-2 end-2 grid h-9 w-9 place-items-center rounded-full bg-black/55 text-white" aria-label={t.cover}>
          <Camera className="h-4 w-4" />
        </button>
        <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => void pickCover(e.target.files?.[0])} />
      </div>

      <input value={form.title} onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))} placeholder={t.roomTitle} maxLength={80}
        className="mb-2 w-full rounded-xl border border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 bg-white dark:bg-[#041B18] px-3 py-2.5 text-sm" />
      <textarea value={form.description} onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))} placeholder={t.desc} maxLength={300} rows={2}
        className="mb-2 w-full resize-none rounded-xl border border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 bg-white dark:bg-[#041B18] px-3 py-2.5 text-sm" />

      <p className="mb-1.5 text-[11px] font-bold uppercase text-[#52615D] dark:text-[#A9C9C3]">{t.topic}</p>
      <div className="mb-1.5 flex flex-wrap gap-1.5">
        {topics.slice(0, 8).map((tp) => (
          <button key={`${tp.cefr}-${tp.category}`} type="button" onClick={() => setForm((f) => ({ ...f, topic: topicTitleFor(tp, lang), customTopic: '' }))}
            className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${form.topic === topicTitleFor(tp, lang) ? 'bg-[#0D4A42] text-white' : 'border border-[#0D4A42]/15 bg-white text-[#52615D] dark:bg-[#062924] dark:text-[#A9C9C3]'}`}>
            {topicTitleFor(tp, lang)}
          </button>
        ))}
      </div>
      <input value={form.customTopic} onChange={(e) => setForm((f) => ({ ...f, customTopic: e.target.value, topic: '' }))} placeholder={t.customTopic} maxLength={160}
        className="mb-3 w-full rounded-xl border border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 bg-white dark:bg-[#041B18] px-3 py-2 text-sm" />

      <div className="mb-3 grid grid-cols-2 gap-2">
        <label className="text-[11px] font-bold uppercase text-[#52615D] dark:text-[#A9C9C3]">
          {t.level}
          <select value={form.cefr} onChange={(e) => setForm((f) => ({ ...f, cefr: e.target.value }))}
            className="mt-1 w-full rounded-xl border border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 bg-white dark:bg-[#041B18] px-2.5 py-2 text-sm font-semibold normal-case">
            {CEFR_FILTERS.map((c) => <option key={c} value={c}>{c === 'mixed' ? t.mixed : c}</option>)}
          </select>
        </label>
        <label className="text-[11px] font-bold uppercase text-[#52615D] dark:text-[#A9C9C3]">
          {t.participantsCap}
          <input type="number" min={2} max={50} value={form.capacity} onChange={(e) => setForm((f) => ({ ...f, capacity: Math.min(50, Math.max(2, Number(e.target.value) || 12)) }))}
            className="mt-1 w-full rounded-xl border border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 bg-white dark:bg-[#041B18] px-2.5 py-2 text-sm font-semibold normal-case" />
        </label>
      </div>

      {form.roomType === 'class' ? (
        <select value={form.classId || 0} onChange={(e) => setForm((f) => ({ ...f, classId: Number(e.target.value) }))}
          className="mb-3 w-full rounded-xl border border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 bg-white dark:bg-[#041B18] px-2.5 py-2 text-sm">
          <option value={0}>{t.classPick} —</option>
          {classes.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
        </select>
      ) : null}

      {/* schedule (mockup #7: Now / datetime) */}
      <div className="mb-3 flex items-center gap-2">
        {([['now', t.now], ['later', t.later]] as const).map(([v, label]) => (
          <button key={v} type="button" onClick={() => setForm((f) => ({ ...f, scheduleMode: v }))}
            className={`rounded-full px-4 py-1.5 text-[11px] font-bold ${form.scheduleMode === v ? 'bg-[#0D4A42] text-white' : 'border border-[#0D4A42]/15 bg-white text-[#52615D] dark:bg-[#062924] dark:text-[#A9C9C3]'}`}>
            {v === 'now' ? <CalendarClock className="me-1 inline h-3 w-3" /> : null}{label}
          </button>
        ))}
        {form.scheduleMode === 'later' ? (
          <input type="datetime-local" value={form.scheduledAt} onChange={(e) => setForm((f) => ({ ...f, scheduledAt: e.target.value }))}
            className="flex-1 rounded-xl border border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 bg-white dark:bg-[#041B18] px-2.5 py-2 text-xs normal-case" />
        ) : null}
      </div>

      <label className="mb-3 flex items-center gap-2 text-xs font-semibold text-[#52615D] dark:text-[#A9C9C3]">
        <input type="checkbox" checked={form.allowRequests} onChange={(e) => setForm((f) => ({ ...f, allowRequests: e.target.checked }))} className="h-4 w-4 accent-[#0D4A42]" />
        {t.allowReq}
      </label>

      {error ? <div className="mb-2 rounded-xl bg-red-50 dark:bg-red-900/25 px-3.5 py-2.5 text-xs font-semibold text-red-700 dark:text-red-300">{error}</div> : null}

      <button type="button" onClick={() => void submit()} disabled={busy || !form.title.trim()}
        className="w-full rounded-xl bg-gradient-to-br from-[#F3CF68] to-[#C8962E] py-3 text-sm font-extrabold text-[#041B18] disabled:opacity-50">
        {busy ? <Loader2 className="mx-auto h-4 w-4 animate-spin" /> : t.createBtn}
      </button>
    </div>
  );
};
