// DeutschFlow Live Community — Live Rooms Discovery (IMG_e8503ff9) + Create Room (§10).
//
// Preserves module-level CreateRoomPanel so typing into any field never resets
// across parent re-renders. Supports full search (q), visibility filters
// (All/Public/Friends/Class), CEFR filter chips (All/A1/A2/B1/B2/C1+), real
// participant preview stacks, cover image presets/upload, duration_minutes,
// immediate/scheduled start, and optional post-create friend invitations.

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CalendarClock,
  Camera,
  Check,
  Clock,
  Loader2,
  Plus,
  Radio,
  RefreshCw,
  Search,
  Users,
  Volume2,
  X,
} from 'lucide-react';
import { useLiveRoom } from '../../services/liveRoomContext';
import { AudioDeviceTestPanel } from './AudioDeviceTestPanel';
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
    title: 'المجتمع الحي',
    subtitle: 'تدرب على الألمانية معاً في غرف صوتية مباشرة',
    bannerBadge: 'مباشر',
    bannerHeading: 'انضم إلى الحوار',
    bannerSub: 'ألمانية حقيقية. أشخاص حقيقيون.',
    availableRooms: 'الغرف المتاحة',
    viewAll: 'إعادة ضبط',
    create: 'أنشئ غرفة',
    refresh: 'تحديث',
    searchPh: 'ابحث بالعنوان أو الموضوع أو المضيف…',
    empty: 'لا توجد غرف مطابقة — افتح أول غرفة وادعُ أصدقاءك!',
    all: 'الكل',
    public: 'عامة',
    friends: 'أصدقاء',
    class: 'صفية',
    c1plus: 'C1+',
    createTitle: 'إنشاء غرفة تحدث',
    roomTitle: 'عنوان الغرفة *',
    desc: 'وصف قصير (اختياري)',
    topic: 'موضوع الحوار',
    customTopic: 'أو اكتب موضوعاً خاصاً',
    level: 'مستوى الألمانية',
    mixed: 'مختلط',
    cover: 'غلاف الغرفة',
    coverPresets: 'أو اختر غلافاً جاهزاً',
    participantsCap: 'الحد الأقصى للمشاركين',
    duration: 'المدة (دقائق)',
    allowReq: 'السماح للمستمعين بطلب التحدث',
    type: 'نوع الغرفة',
    classPick: 'اختر الفصل',
    schedule: 'توقيت الجلسة',
    now: 'مباشرة الآن',
    later: 'جلسة مجدولة',
    inviteFriends: 'ادعُ أصدقاءً (اختياري)',
    skip: 'تخطي والدخول',
    sendInvites: 'أرسل الدعوات وادخل',
    createBtn: 'إنشاء الغرفة',
    enterNow: 'ادخل الغرفة الآن',
    cancel: 'إلغاء',
    sched: 'مجدولة',
    live: 'مباشر',
    full: 'ممتلئة',
    join: 'دخول',
    online: 'متصل',
    speakers: 'متحدث',
    min: 'د',
    createErr: 'تعذر إنشاء الغرفة — تحقق من الحقول وحاول مجدداً.',
    friendsHint: 'مرئية لأصدقائك المقبولين فقط.',
    publicHint: 'مفتوحة لجميع متعلمي DeutschFlow.',
    classHint: 'مخصصة لطلاب الفصل المحدد فقط.',
    coverTooBig: 'الصورة كبيرة جداً — الحد الأقصى ~200 كيلوبايت.',
    uploadPhoto: 'رفع صورة',
    rejoin: 'إعادة الانضمام',
    ownerLiveBannerTitle: 'غرفتك ما زالت مفتوحة مباشر الآن — يمكنك إعادة الانضمام',
    ownerLiveRejoinBtn: 'إعادة الانضمام للغرفة',
    audioTestBtn: 'اختبار الصوت',
    audioTestTitle: 'اختبار الميكروفون والسماعة قبل الانضمام',
  },
  en: {
    title: 'Live Community',
    subtitle: 'Practice German together',
    bannerBadge: 'Live',
    bannerHeading: 'Join the Conversation',
    bannerSub: 'Real German. Real People.',
    availableRooms: 'Available Rooms',
    viewAll: 'Reset filters',
    create: 'Create Room',
    refresh: 'Refresh',
    searchPh: 'Search rooms, topics, or hosts…',
    empty: 'No matching rooms right now — create one and invite friends!',
    all: 'All',
    public: 'Public',
    friends: 'Friends',
    class: 'Teacher Rooms',
    c1plus: 'C1+',
    createTitle: 'Create a Room',
    roomTitle: 'Room title *',
    desc: 'Short description (optional)',
    topic: 'Conversation topic',
    customTopic: 'or type a custom topic',
    level: 'German level',
    mixed: 'Mixed',
    cover: 'Room cover visual',
    coverPresets: 'Or pick a cover theme',
    participantsCap: 'Max participants',
    duration: 'Duration (min)',
    allowReq: 'Allow speaking requests',
    type: 'Room visibility',
    classPick: 'Select class',
    schedule: 'Session timing',
    now: 'Start Now',
    later: 'Schedule',
    inviteFriends: 'Invite friends (optional)',
    skip: 'Skip & Enter',
    sendInvites: 'Send invites & enter',
    createBtn: 'Create Room',
    enterNow: 'Enter the room now',
    cancel: 'Cancel',
    sched: 'Scheduled',
    live: 'Live',
    full: 'Full',
    join: 'Join',
    online: 'online',
    speakers: 'speakers',
    min: 'min',
    createErr: 'Could not create the room — please try again.',
    friendsHint: 'Visible only to your accepted friends.',
    publicHint: 'Discoverable by every DeutschFlow user.',
    classHint: 'Restricted to students in the selected class.',
    coverTooBig: 'Image too large — max ~200 KB.',
    uploadPhoto: 'Upload photo',
    rejoin: 'Rejoin',
    ownerLiveBannerTitle: 'Your room is still live — you can rejoin anytime',
    ownerLiveRejoinBtn: 'Rejoin Room',
    audioTestBtn: 'Audio Test',
    audioTestTitle: 'Pre-Join Mic & Speaker Test',
  },
  de: {
    title: 'Live Community',
    subtitle: 'Gemeinsam Deutsch üben',
    bannerBadge: 'Live',
    bannerHeading: 'Mach beim Gespräch mit',
    bannerSub: 'Echtes Deutsch. Echte Menschen.',
    availableRooms: 'Verfügbare Räume',
    viewAll: 'Filter zurücksetzen',
    create: 'Raum erstellen',
    refresh: 'Aktualisieren',
    searchPh: 'Nach Räumen, Themen oder Gastgebern suchen…',
    empty: 'Keine passenden Räume — erstelle den ersten Raum!',
    all: 'Alle',
    public: 'Öffentlich',
    friends: 'Freunde',
    class: 'Klassenräume',
    c1plus: 'C1+',
    createTitle: 'Raum erstellen',
    roomTitle: 'Raumtitel *',
    desc: 'Kurze Beschreibung (optional)',
    topic: 'Gesprächsthema',
    customTopic: 'oder eigenes Thema eingeben',
    level: 'Deutschniveau',
    mixed: 'Gemischt',
    cover: 'Titelbild',
    coverPresets: 'Oder Thema-Cover wählen',
    participantsCap: 'Max. Teilnehmer',
    duration: 'Dauer (Min.)',
    allowReq: 'Sprechanfragen erlauben',
    type: 'Sichtbarkeit',
    classPick: 'Klasse wählen',
    schedule: 'Startzeit',
    now: 'Jetzt starten',
    later: 'Planen',
    inviteFriends: 'Freunde einladen (optional)',
    skip: 'Überspringen',
    sendInvites: 'Einladen & eintreten',
    createBtn: 'Raum erstellen',
    enterNow: 'Raum jetzt betreten',
    cancel: 'Abbrechen',
    sched: 'Geplant',
    live: 'Live',
    full: 'Voll',
    join: 'Beitreten',
    online: 'online',
    speakers: 'Sprecher',
    min: 'Min.',
    createErr: 'Raum konnte nicht erstellt werden — erneut versuchen.',
    friendsHint: 'Nur für bestätigte Freunde sichtbar.',
    publicHint: 'Für alle DeutschFlow-Nutzer sichtbar.',
    classHint: 'Nur für Schüler der gewählten Klasse.',
    coverTooBig: 'Bild zu groß — max. ~200 KB.',
    uploadPhoto: 'Foto hochladen',
    rejoin: 'Erneut beitreten',
    ownerLiveBannerTitle: 'Dein Raum ist noch live — du kannst jederzeit wieder beitreten',
    ownerLiveRejoinBtn: 'Raum wieder betreten',
    audioTestBtn: 'Audiotest',
    audioTestTitle: 'Mikrofon- & Lautsprechertest vor dem Beitritt',
  },
} as const;

type CefrPill = { value: string; labelKey: 'all' } | { value: string; label: string };

const CEFR_PILLS: CefrPill[] = [
  { value: '', labelKey: 'all' },
  { value: 'A1', label: 'A1' },
  { value: 'A2', label: 'A2' },
  { value: 'B1', label: 'B1' },
  { value: 'B2', label: 'B2' },
  { value: 'C1+', label: 'C1+' },
];

const ROOM_CREATE_LEVELS = ['mixed', 'A1', 'A2', 'B1', 'B2', 'C1', 'C2'];

const COVER_PRESETS = [
  { id: 'berlin', src: '/assets/illustrations/culture.webp', label: 'Berlin' },
  { id: 'studio', src: '/assets/illustrations/community.webp', label: 'Audio Stage' },
  { id: 'cafe', src: '/assets/illustrations/podcasts.webp', label: 'Podcast Café' },
  { id: 'reading', src: '/assets/illustrations/reading.webp', label: 'Kultur' },
];

function fallbackCoverForRoom(r: LiveRoom): string {
  if (r.roomType === 'class') return '/assets/illustrations/podcasts.webp';
  if (r.roomType === 'friends') return '/assets/illustrations/community.webp';
  return '/assets/illustrations/culture.webp';
}

/** Compress uploaded image file or preset asset to JPEG <= 200KB. */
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

async function presetUrlToDataUrl(url: string): Promise<string | null> {
  try {
    const res = await fetch(url);
    const blob = await res.blob();
    return await fileToCoverDataUrl(new File([blob], 'cover.webp', { type: blob.type || 'image/webp' }));
  } catch {
    return null;
  }
}

export const RoomsDiscovery: React.FC<{
  lang: UILanguage;
  onBack: () => void;
  initialCreateOpen?: boolean;
}> = ({ lang, onBack, initialCreateOpen = false }) => {
  const t = T[lang];
  const ctx = useLiveRoom();
  const [rooms, setRooms] = useState<LiveRoom[]>([]);
  const [loading, setLoading] = useState(true);
  const [cefr, setCefr] = useState('');
  const [type, setType] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQ, setSearchQ] = useState('');
  const [creating, setCreating] = useState(initialCreateOpen);
  const [created, setCreated] = useState<LiveRoom | null>(null);
  const [audioTestOpen, setAudioTestOpen] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchLiveRooms({ cefr, type, q: searchQ.trim() });
      setRooms(res.rooms);
    } catch {
      setRooms([]);
    } finally {
      setLoading(false);
    }
  }, [cefr, type, searchQ]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="overflow-hidden rounded-[28px] bg-[#F8F6EF] dark:bg-[#041B18] border border-[#064E42]/12 dark:border-[#3EF2DF]/15 shadow-xl">
      {/* ======== DARK EMERALD HEADER + FILTERS + LIVE BANNER (IMG_e8503ff9) ======== */}
      <div className="bg-gradient-to-b from-[#071C2B] via-[#032F2A] to-[#064E42] px-4 pt-4 pb-5 text-white">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={onBack}
              className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-white/10 text-white hover:bg-white/20"
              aria-label={t.cancel}
            >
              {lang === 'ar' ? <ArrowRight className="h-4 w-4" /> : <ArrowLeft className="h-4 w-4" />}
            </button>
            <div className="min-w-0">
              <h2 className="truncate text-lg font-extrabold tracking-tight">{t.title}</h2>
              <p className="truncate text-xs text-white/70">{t.subtitle}</p>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setAudioTestOpen(true)}
              className="grid h-9 w-9 place-items-center rounded-full bg-white/10 text-[#3EF2DF] hover:bg-white/20"
              aria-label={t.audioTestBtn}
              title={t.audioTestTitle}
            >
              <Volume2 className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setSearchOpen((v) => !v)}
              className={`grid h-9 w-9 place-items-center rounded-full transition ${
                searchOpen ? 'bg-[#E5B94F] text-[#041B18]' : 'bg-white/10 text-white hover:bg-white/20'
              }`}
              aria-label="search"
            >
              <Search className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => void load()}
              className="grid h-9 w-9 place-items-center rounded-full bg-white/10 text-white hover:bg-white/20"
              aria-label={t.refresh}
            >
              <RefreshCw className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                setCreating((v) => !v);
                setCreated(null);
              }}
              className="inline-flex h-9 items-center gap-1 rounded-full bg-gradient-to-r from-[#F3CF68] to-[#E5B94F] px-3.5 text-xs font-extrabold text-[#041B18] shadow"
            >
              <Plus className="h-4 w-4" /> {t.create}
            </button>
          </div>
        </div>

        {/* Toggleable search box */}
        {searchOpen ? (
          <div className="relative mt-3">
            <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-white/50" />
            <input
              value={searchQ}
              onChange={(e) => setSearchQ(e.target.value)}
              placeholder={t.searchPh}
              maxLength={60}
              className="w-full rounded-2xl border border-white/15 bg-[#071C2B]/80 ps-9 pe-9 py-2 text-sm text-white placeholder:text-white/45 focus:outline-none focus:ring-2 focus:ring-[#E5B94F]/60"
            />
            {searchQ ? (
              <button
                type="button"
                onClick={() => setSearchQ('')}
                className="absolute end-3 top-1/2 -translate-y-1/2 text-white/60 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            ) : null}
          </div>
        ) : null}

        {/* CEFR Level pills matching IMG_e8503ff9 */}
        <div className="mt-3.5 flex flex-wrap gap-1.5">
          {CEFR_PILLS.map((pill) => {
            const label = 'labelKey' in pill ? t[pill.labelKey] : pill.label;
            const active = cefr === pill.value;
            return (
              <button
                key={pill.value || 'all'}
                type="button"
                onClick={() => setCefr(pill.value)}
                className={`rounded-full px-3.5 py-1.5 text-xs font-extrabold transition ${
                  active
                    ? 'bg-gradient-to-r from-[#F3CF68] to-[#E5B94F] text-[#041B18] shadow-sm'
                    : 'border border-white/20 bg-white/8 text-white/85 hover:bg-white/15'
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>

        {/* Room visibility type chips */}
        <div className="mt-2 flex flex-wrap gap-1.5">
          {[
            { v: '', label: t.all },
            { v: 'public', label: t.public },
            { v: 'friends', label: t.friends },
            { v: 'class', label: t.class },
          ].map((f) => (
            <button
              key={f.v || 'all-type'}
              type="button"
              onClick={() => setType(f.v)}
              className={`rounded-full px-3 py-1 text-[11px] font-bold transition ${
                type === f.v
                  ? 'bg-[#3EF2DF]/20 text-[#3EF2DF] border border-[#3EF2DF]/50'
                  : 'bg-white/5 text-white/65 border border-white/10 hover:text-white'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        {/* Join the Conversation Banner (IMG_e8503ff9) */}
        {!creating ? (
          <div className="relative mt-4 overflow-hidden rounded-2xl border border-white/15 bg-gradient-to-r from-[#064E42] via-[#07363A] to-[#071C2B] p-4 shadow-lg">
            <img
              src="/assets/illustrations/community.webp"
              alt=""
              aria-hidden="true"
              className="pointer-events-none absolute end-0 top-0 h-full w-44 object-cover opacity-55 mix-blend-lighten"
            />
            <div
              className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#032F2A]/95 via-[#032F2A]/75 to-transparent"
              aria-hidden="true"
            />
            <span className="absolute end-3 top-3 rounded-full bg-red-600 px-2.5 py-0.5 text-[10px] font-extrabold text-white shadow">
              {t.bannerBadge}
            </span>
            <div className="relative z-10 max-w-[68%]">
              <p className="text-[11px] font-semibold text-white/75">{t.bannerHeading}</p>
              <p className="mt-0.5 text-base font-extrabold leading-snug text-white sm:text-lg">{t.bannerSub}</p>
            </div>
          </div>
        ) : null}
      </div>

      {/* ======== CONTENT BODY ======== */}
      <div className="space-y-4 p-4">
        {creating ? (
          <CreateRoomPanel
            lang={lang}
            onCreated={(room) => {
              setCreated(room);
              void load();
            }}
            onCancel={() => setCreating(false)}
          />
        ) : null}

        {created && !creating ? (
          <div className="rounded-2xl border border-[#E5B94F]/60 bg-[#FFF8E6] dark:bg-[#231D08] p-4 text-center shadow-sm">
            <p className="text-sm font-extrabold text-[#8A6A14] dark:text-[#F3CF68]">✓ {created.title}</p>
            <button
              type="button"
              onClick={() => void ctx.joinRoom(created.id)}
              className="mt-2.5 w-full rounded-full bg-[#064E42] py-2.5 text-sm font-bold text-white"
            >
              {t.enterNow}
            </button>
          </div>
        ) : null}

        {(() => {
          const ownerLiveRoom = rooms.find((r) => r.isOwner && r.status === 'live' && ctx.active?.room.id !== r.id);
          if (!ownerLiveRoom || creating) return null;
          return (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border-2 border-[#E5B94F]/75 bg-gradient-to-r from-[#071C2B] via-[#064E42] to-[#032F2A] px-4 py-3.5 text-white shadow-lg">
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

        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <h3 className="text-base font-extrabold text-[#071C2B] dark:text-white">{t.availableRooms}</h3>
            <span className="rounded-full bg-[#064E42]/10 dark:bg-[#3EF2DF]/15 px-2.5 py-0.5 text-xs font-extrabold text-[#064E42] dark:text-[#3EF2DF]">
              ({rooms.length})
            </span>
          </div>
          {(cefr || type || searchQ) ? (
            <button
              type="button"
              onClick={() => {
                setCefr('');
                setType('');
                setSearchQ('');
              }}
              className="text-xs font-bold text-[#064E42] dark:text-[#F3CF68] hover:underline"
            >
              {t.viewAll} →
            </button>
          ) : null}
        </div>

        {loading ? (
          <div className="grid place-items-center py-10">
            <Loader2 className="h-7 w-7 animate-spin text-[#E5B94F]" />
          </div>
        ) : rooms.length === 0 ? (
          <div className="rounded-2xl bg-white dark:bg-[#062924] border border-[#064E42]/12 p-8 text-center shadow-sm">
            <Radio className="mx-auto mb-3 h-10 w-10 text-[#E5B94F]" />
            <p className="text-sm font-semibold text-[#77817E] dark:text-[#A9C9C3]">{t.empty}</p>
            <button
              type="button"
              onClick={() => setCreating(true)}
              className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-[#064E42] px-5 py-2.5 text-sm font-bold text-white"
            >
              <Plus className="h-4 w-4" /> {t.create}
            </button>
          </div>
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {rooms.map((r) => {
              const isFull = (r.liveCount || 0) >= r.capacity && r.roomType !== 'class';
              const previews = r.participantPreviews || [];
              const liveNum = r.liveCount || 0;
              const isOwnedLive = Boolean(r.isOwner && r.status === 'live');
              return (
                <div
                  key={r.id}
                  className={`flex items-center gap-3 rounded-2xl bg-white dark:bg-[#062924] p-3 shadow-sm transition hover:shadow-md ${
                    isOwnedLive
                      ? 'border-2 border-[#E5B94F]/75 hover:border-[#F3CF68]'
                      : 'border border-[#064E42]/12 dark:border-[#3EF2DF]/15 hover:border-[#E5B94F]/60'
                  }`}
                >
                  <div className="relative h-20 w-24 shrink-0 overflow-hidden rounded-xl bg-[#032F2A]">
                    <img
                      src={r.hasCover ? `/api/live/rooms/${encodeURIComponent(r.id)}/cover` : fallbackCoverForRoom(r)}
                      alt={r.title}
                      className="h-full w-full object-cover"
                      loading="lazy"
                    />
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <h4 className="truncate text-sm font-extrabold text-[#071C2B] dark:text-white">{r.title}</h4>
                      {r.status === 'live' ? (
                        <span className="shrink-0 rounded-full bg-red-600 px-2 py-0.5 text-[9px] font-extrabold text-white">
                          {t.live}
                        </span>
                      ) : (
                        <span className="shrink-0 inline-flex items-center gap-0.5 rounded-full bg-[#E5B94F] px-2 py-0.5 text-[9px] font-extrabold text-[#041B18]">
                          <CalendarClock className="h-2.5 w-2.5" /> {t.sched}
                        </span>
                      )}
                    </div>

                    <p className="mt-0.5 truncate text-[11px] font-medium text-[#77817E] dark:text-[#A9C9C3]">
                      {r.topic || r.hostName || r.hostUsername} · {r.cefr}
                      {r.durationMinutes ? ` · ${r.durationMinutes}${t.min}` : ''}
                    </p>

                    <div className="mt-2 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        {previews.length > 0 ? (
                          <span className="flex -space-x-1.5 rtl:space-x-reverse">
                            {previews.slice(0, 3).map((pv) => (
                              <img
                                key={pv.userId}
                                src={usernameAvatarUrl(pv.username, pv.avatarV)}
                                alt={pv.displayName}
                                className="h-6 w-6 rounded-full border-2 border-white dark:border-[#062924] object-cover bg-[#064E42]"
                              />
                            ))}
                          </span>
                        ) : null}
                        <span className="truncate text-xs font-bold text-[#064E42] dark:text-[#3EF2DF]">
                          {liveNum} {t.online}
                        </span>
                      </div>

                      {isFull && !isOwnedLive ? (
                        <span className="rounded-full bg-red-100 dark:bg-red-900/30 px-3 py-1.5 text-[11px] font-extrabold text-red-700 dark:text-red-300">
                          {t.full}
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void ctx.joinRoom(r.id)}
                          disabled={r.status !== 'live'}
                          className={`shrink-0 rounded-full px-4 py-1.5 text-xs font-extrabold shadow-sm transition disabled:opacity-45 ${
                            isOwnedLive
                              ? 'bg-gradient-to-r from-[#F3CF68] to-[#E5B94F] text-[#041B18] hover:brightness-105'
                              : 'bg-[#064E42] text-white hover:bg-[#032F2A]'
                          }`}
                        >
                          {isOwnedLive ? t.rejoin : t.join}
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

      {/* Pre-Join Mic & Speaker Self-Test Modal */}
      {audioTestOpen ? (
        <div
          className="fixed inset-0 z-[95] flex items-end justify-center bg-black/65 sm:items-center"
          onClick={() => setAudioTestOpen(false)}
        >
          <div
            className="w-full max-w-md max-h-[88vh] overflow-y-auto rounded-t-[28px] sm:rounded-[28px] bg-[#071C2B] text-white p-5 pb-7 shadow-2xl border border-[#3EF2DF]/25 space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="grid h-9 w-9 place-items-center rounded-xl bg-[#064E42] text-[#3EF2DF]">
                  <Volume2 className="h-5 w-5" />
                </span>
                <h3 className="text-sm font-extrabold text-white">{t.audioTestTitle}</h3>
              </div>
              <button type="button" onClick={() => setAudioTestOpen(false)} className="text-white/70">
                <X className="h-5 w-5" />
              </button>
            </div>
            <AudioDeviceTestPanel
              lang={lang}
              devices={ctx.audioDevices}
              selectedInputId={ctx.selectedInputId}
              selectedOutputId={ctx.selectedOutputId}
              routeKind={ctx.audioRouteKind}
              onRefreshDevices={ctx.refreshAudioDevices}
              onSelectInput={ctx.setInputDevice}
              onSelectOutput={ctx.setOutputDevice}
            />
          </div>
        </div>
      ) : null}
    </div>
  );
};

// ============================================================================
// MODULE-LEVEL CREATE ROOM FORM (§10 — stable component identity across renders)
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
    durationMinutes: 60,
    allowRequests: true,
    scheduleMode: 'now' as 'now' | 'later',
    scheduledAt: '',
    coverData: '',
    coverPreviewUrl: '',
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
      void fetchMyClasses()
        .then((r) => setClasses(r.teaching.map((c) => ({ id: c.id, title: c.title }))))
        .catch(() => setClasses([]));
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
    setForm((f) => ({ ...f, coverData: data, coverPreviewUrl: data }));
  };

  const selectPreset = async (src: string) => {
    setForm((f) => ({ ...f, coverPreviewUrl: src }));
    const data = await presetUrlToDataUrl(src);
    if (data) setForm((f) => ({ ...f, coverData: data }));
  };

  const submit = async () => {
    if (!form.title.trim() || busy) return;
    if (form.roomType === 'class' && !form.classId) {
      setError(t.classPick);
      return;
    }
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
        durationMinutes: form.durationMinutes,
        allowRequests: form.allowRequests,
        classId: form.roomType === 'class' ? form.classId : undefined,
        scheduledAt: form.scheduleMode === 'later' && form.scheduledAt ? new Date(form.scheduledAt).toISOString() : undefined,
        coverData: form.coverData || undefined,
      });
      if (res.ok && res.room) {
        setCreatedRoom(res.room);
        onCreated(res.room);
        void fetchPartnerCandidates({ onlyFriends: true })
          .then((r) => setFriends(r.partners.filter((p) => p.isFriend)))
          .catch(() => setFriends([]));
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
    if (!createdRoom) return;
    const targets = Object.keys(picked).filter((k) => picked[k]);
    for (const uid of targets) {
      await sendPartnerInvitation(uid).catch(() => undefined);
    }
    setInvited(true);
    await ctx.joinRoom(createdRoom.id);
  };

  // Post-create friend invitations step (§10)
  if (createdRoom) {
    return (
      <div className="rounded-3xl bg-white dark:bg-[#062924] border border-[#E5B94F]/40 p-5 shadow-lg space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-base font-extrabold text-[#071C2B] dark:text-white">✓ {createdRoom.title}</h3>
          <button
            type="button"
            onClick={() => void ctx.joinRoom(createdRoom.id)}
            className="rounded-full bg-gradient-to-r from-[#F3CF68] to-[#E5B94F] px-4 py-2 text-xs font-extrabold text-[#041B18]"
          >
            {t.enterNow}
          </button>
        </div>

        <p className="text-xs font-bold uppercase tracking-wider text-[#77817E] dark:text-[#A9C9C3]">{t.inviteFriends}</p>
        {friends.length === 0 ? (
          <p className="py-2 text-xs text-[#77817E] dark:text-[#A9C9C3]">—</p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {friends.map((f) => (
              <button
                key={f.userId}
                type="button"
                onClick={() => setPicked((p) => ({ ...p, [f.userId]: !p[f.userId] }))}
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-bold transition ${
                  picked[f.userId]
                    ? 'border-[#E5B94F] bg-[#FFF8E6] text-[#8A6A14] dark:bg-[#231D08] dark:text-[#F3CF68]'
                    : 'border-[#064E42]/15 bg-[#F8F6EF] text-[#071C2B] dark:bg-[#041B18] dark:text-white'
                }`}
              >
                <img src={usernameAvatarUrl(f.username, f.avatarV)} alt="" className="h-5 w-5 rounded-full object-cover" />
                {f.displayName}
                {picked[f.userId] ? <Check className="h-3.5 w-3.5 text-[#064E42] dark:text-[#F3CF68]" /> : null}
              </button>
            ))}
          </div>
        )}

        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => void sendInvitesAndEnter()}
            className="flex-1 rounded-full bg-[#064E42] py-2.5 text-xs font-extrabold text-white"
          >
            {invited ? '✓' : t.sendInvites}
          </button>
          <button
            type="button"
            onClick={() => void ctx.joinRoom(createdRoom.id)}
            className="flex-1 rounded-full border border-[#064E42]/20 py-2.5 text-xs font-bold text-[#071C2B] dark:text-white"
          >
            {t.skip}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="rounded-3xl bg-white dark:bg-[#062924] border border-[#064E42]/15 dark:border-[#3EF2DF]/20 p-5 shadow-lg space-y-4">
      <div className="flex items-center justify-between">
        <h3 className="text-base font-extrabold text-[#071C2B] dark:text-white">{t.createTitle}</h3>
        <button
          type="button"
          onClick={onCancel}
          className="grid h-8 w-8 place-items-center rounded-full bg-[#F8F6EF] dark:bg-[#041B18] text-[#77817E]"
          aria-label={t.cancel}
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Group 1: Visibility Selector */}
      <div>
        <p className="mb-1.5 text-[11px] font-extrabold uppercase tracking-wider text-[#77817E] dark:text-[#A9C9C3]">
          {t.type}
        </p>
        <div className="flex gap-1.5">
          {([
            ['public', t.public],
            ['friends', t.friends],
            ['class', t.class],
          ] as const).map(([v, label]) => (
            <button
              key={v}
              type="button"
              onClick={() => setForm((f) => ({ ...f, roomType: v }))}
              className={`flex-1 rounded-full px-3 py-2 text-xs font-extrabold transition ${
                form.roomType === v
                  ? 'bg-gradient-to-r from-[#F3CF68] to-[#E5B94F] text-[#041B18] shadow-sm'
                  : 'border border-[#064E42]/15 bg-[#F8F6EF] text-[#52615D] dark:bg-[#041B18] dark:text-[#A9C9C3]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <p className="mt-1.5 text-[11px] text-[#77817E] dark:text-[#A9C9C3]">
          {form.roomType === 'friends' ? t.friendsHint : form.roomType === 'class' ? t.classHint : t.publicHint}
        </p>
      </div>

      {/* Group 2: Cover Visual (Preview + Presets + Upload) */}
      <div>
        <p className="mb-1.5 text-[11px] font-extrabold uppercase tracking-wider text-[#77817E] dark:text-[#A9C9C3]">
          {t.cover}
        </p>
        <div className="relative h-32 overflow-hidden rounded-2xl bg-gradient-to-br from-[#071C2B] to-[#064E42]">
          {form.coverPreviewUrl ? (
            <img src={form.coverPreviewUrl} alt="" className="h-full w-full object-cover" />
          ) : (
            <span className="grid h-full w-full place-items-center">
              <Radio className="h-9 w-9 text-[#F3CF68]/75" />
            </span>
          )}
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="absolute bottom-2.5 end-2.5 inline-flex items-center gap-1.5 rounded-full bg-black/65 px-3 py-1.5 text-[11px] font-bold text-white backdrop-blur-sm hover:bg-black/80"
          >
            <Camera className="h-3.5 w-3.5" /> {t.uploadPhoto}
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="hidden"
            onChange={(e) => void pickCover(e.target.files?.[0])}
          />
        </div>
        <div className="mt-2 flex items-center gap-1.5 overflow-x-auto pb-1">
          {COVER_PRESETS.map((pr) => (
            <button
              key={pr.id}
              type="button"
              onClick={() => void selectPreset(pr.src)}
              className={`shrink-0 overflow-hidden rounded-xl border-2 transition ${
                form.coverPreviewUrl === pr.src ? 'border-[#E5B94F]' : 'border-transparent opacity-75 hover:opacity-100'
              }`}
            >
              <img src={pr.src} alt={pr.label} className="h-10 w-14 object-cover" />
            </button>
          ))}
        </div>
      </div>

      {/* Group 3: Room Title, Topic & Description */}
      <div className="space-y-2.5">
        <input
          value={form.title}
          onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
          placeholder={t.roomTitle}
          maxLength={80}
          className="w-full rounded-2xl border border-[#064E42]/15 dark:border-[#3EF2DF]/25 bg-[#F8F6EF] dark:bg-[#041B18] px-3.5 py-2.5 text-sm font-semibold text-[#071C2B] dark:text-white"
        />
        <textarea
          value={form.description}
          onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
          placeholder={t.desc}
          maxLength={300}
          rows={2}
          className="w-full resize-none rounded-2xl border border-[#064E42]/15 dark:border-[#3EF2DF]/25 bg-[#F8F6EF] dark:bg-[#041B18] px-3.5 py-2.5 text-sm text-[#071C2B] dark:text-white"
        />
        <div>
          <p className="mb-1.5 text-[11px] font-extrabold uppercase tracking-wider text-[#77817E] dark:text-[#A9C9C3]">
            {t.topic}
          </p>
          <div className="mb-2 flex flex-wrap gap-1.5">
            {topics.slice(0, 8).map((tp) => {
              const title = topicTitleFor(tp, lang);
              return (
                <button
                  key={`${tp.cefr}-${tp.category}`}
                  type="button"
                  onClick={() => setForm((f) => ({ ...f, topic: title, customTopic: '' }))}
                  className={`rounded-full px-3 py-1 text-[11px] font-bold transition ${
                    form.topic === title
                      ? 'bg-[#064E42] text-white'
                      : 'border border-[#064E42]/15 bg-[#F8F6EF] text-[#52615D] dark:bg-[#041B18] dark:text-[#A9C9C3]'
                  }`}
                >
                  {title}
                </button>
              );
            })}
          </div>
          <input
            value={form.customTopic}
            onChange={(e) => setForm((f) => ({ ...f, customTopic: e.target.value, topic: '' }))}
            placeholder={t.customTopic}
            maxLength={160}
            className="w-full rounded-2xl border border-[#064E42]/15 dark:border-[#3EF2DF]/25 bg-[#F8F6EF] dark:bg-[#041B18] px-3.5 py-2 text-sm text-[#071C2B] dark:text-white"
          />
        </div>
      </div>

      {/* Group 4: Level, Capacity, Duration, Class, Schedule */}
      <div className="grid grid-cols-3 gap-2">
        <label className="text-[10px] font-extrabold uppercase text-[#77817E] dark:text-[#A9C9C3]">
          {t.level}
          <select
            value={form.cefr}
            onChange={(e) => setForm((f) => ({ ...f, cefr: e.target.value }))}
            className="mt-1 w-full rounded-xl border border-[#064E42]/15 dark:border-[#3EF2DF]/25 bg-[#F8F6EF] dark:bg-[#041B18] px-2.5 py-2 text-xs font-bold text-[#071C2B] dark:text-white normal-case"
          >
            {ROOM_CREATE_LEVELS.map((c) => (
              <option key={c} value={c}>
                {c === 'mixed' ? t.mixed : c}
              </option>
            ))}
          </select>
        </label>
        <label className="text-[10px] font-extrabold uppercase text-[#77817E] dark:text-[#A9C9C3]">
          <Users className="me-1 inline h-3 w-3" /> {t.participantsCap}
          <input
            type="number"
            min={2}
            max={50}
            value={form.capacity}
            onChange={(e) => setForm((f) => ({ ...f, capacity: Math.min(50, Math.max(2, Number(e.target.value) || 12)) }))}
            className="mt-1 w-full rounded-xl border border-[#064E42]/15 dark:border-[#3EF2DF]/25 bg-[#F8F6EF] dark:bg-[#041B18] px-2.5 py-2 text-xs font-bold text-[#071C2B] dark:text-white normal-case"
          />
        </label>
        <label className="text-[10px] font-extrabold uppercase text-[#77817E] dark:text-[#A9C9C3]">
          <Clock className="me-1 inline h-3 w-3" /> {t.duration}
          <select
            value={form.durationMinutes}
            onChange={(e) => setForm((f) => ({ ...f, durationMinutes: Number(e.target.value) || 60 }))}
            className="mt-1 w-full rounded-xl border border-[#064E42]/15 dark:border-[#3EF2DF]/25 bg-[#F8F6EF] dark:bg-[#041B18] px-2.5 py-2 text-xs font-bold text-[#071C2B] dark:text-white normal-case"
          >
            {[15, 30, 45, 60, 90, 120].map((m) => (
              <option key={m} value={m}>
                {m} {t.min}
              </option>
            ))}
          </select>
        </label>
      </div>

      {form.roomType === 'class' ? (
        <select
          value={form.classId || 0}
          onChange={(e) => setForm((f) => ({ ...f, classId: Number(e.target.value) }))}
          className="w-full rounded-2xl border border-[#064E42]/15 dark:border-[#3EF2DF]/25 bg-[#F8F6EF] dark:bg-[#041B18] px-3 py-2.5 text-sm font-semibold text-[#071C2B] dark:text-white"
        >
          <option value={0}>{t.classPick} —</option>
          {classes.map((c) => (
            <option key={c.id} value={c.id}>
              {c.title}
            </option>
          ))}
        </select>
      ) : null}

      <div>
        <p className="mb-1.5 text-[11px] font-extrabold uppercase tracking-wider text-[#77817E] dark:text-[#A9C9C3]">
          {t.schedule}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          {([
            ['now', t.now],
            ['later', t.later],
          ] as const).map(([v, label]) => (
            <button
              key={v}
              type="button"
              onClick={() => setForm((f) => ({ ...f, scheduleMode: v }))}
              className={`rounded-full px-4 py-1.5 text-xs font-bold transition ${
                form.scheduleMode === v
                  ? 'bg-[#064E42] text-white'
                  : 'border border-[#064E42]/15 bg-[#F8F6EF] text-[#52615D] dark:bg-[#041B18] dark:text-[#A9C9C3]'
              }`}
            >
              <CalendarClock className="me-1 inline h-3.5 w-3.5" />
              {label}
            </button>
          ))}
          {form.scheduleMode === 'later' ? (
            <input
              type="datetime-local"
              value={form.scheduledAt}
              onChange={(e) => setForm((f) => ({ ...f, scheduledAt: e.target.value }))}
              className="flex-1 min-w-[180px] rounded-xl border border-[#064E42]/15 dark:border-[#3EF2DF]/25 bg-[#F8F6EF] dark:bg-[#041B18] px-3 py-1.5 text-xs text-[#071C2B] dark:text-white"
            />
          ) : null}
        </div>
      </div>

      <label className="flex items-center gap-2 text-xs font-semibold text-[#52615D] dark:text-[#A9C9C3]">
        <input
          type="checkbox"
          checked={form.allowRequests}
          onChange={(e) => setForm((f) => ({ ...f, allowRequests: e.target.checked }))}
          className="h-4 w-4 accent-[#064E42]"
        />
        {t.allowReq}
      </label>

      {error ? (
        <div className="rounded-xl bg-red-50 dark:bg-red-900/25 px-3.5 py-2.5 text-xs font-semibold text-red-700 dark:text-red-300">
          {error}
        </div>
      ) : null}

      <button
        type="button"
        onClick={() => void submit()}
        disabled={busy || !form.title.trim()}
        className="w-full rounded-full bg-gradient-to-r from-[#F3CF68] via-[#E5B94F] to-[#D4A238] py-3.5 text-sm font-extrabold text-[#041B18] shadow-lg transition hover:brightness-105 disabled:opacity-50"
      >
        {busy ? <Loader2 className="mx-auto h-5 w-5 animate-spin" /> : t.createBtn}
      </button>
    </div>
  );
};
