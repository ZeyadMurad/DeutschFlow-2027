// DeutschFlow Live Community — Live Rooms discovery + guided room creation
// (brief §3 landing destinations, §4 creation flow, §8 screen structure).
// Filter chips for CEFR + room type; cards show title, topic, host, level,
// participants and live/scheduled status. Real data only: an honest empty
// state with a create-room action — no fabricated rooms or counts.

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { CalendarClock, Loader2, Plus, RefreshCw, Radio, UserRound, X } from 'lucide-react';
import {
  createLiveRoom,
  fetchLiveRooms,
  fetchLiveTopics,
  topicTitleFor,
  type LiveRoom,
  type LiveTopic,
} from '../../services/liveCommunityApi';
import type { UILanguage } from '../../types/media';

const T = {
  ar: {
    title: 'الغرف الحية', subtitle: 'انضم إلى غرفة تحدث جارية أو افتح غرفتك',
    create: 'أنشئ غرفة', refresh: 'تحديث', empty: 'لا توجد غرف الآن — افتح أول غرفة وادعُ أصدقاءك!',
    all: 'الكل', public: 'عامة', friends: 'أصدقاء', class: 'صفية',
    roomTitle: 'عنوان الغرفة *', desc: 'وصف قصير (اختياري)', topic: 'الموضوع',
    customTopic: 'أو اكتب موضوعاً خاصاً', level: 'المستوى', mixed: 'مختلط',
    capacity: 'السعة', allowReq: 'السماح بطلبات الكلام', type: 'نوع الغرفة',
    classPick: 'الفصل', schedule: 'جدولة لوقت لاحق (اختياري)', createBtn: 'إنشاء الغرفة',
    cancel: 'إلغاء', host: 'المضيف', sched: 'مجدولة', live: 'مباشرة الآن', full: 'ممتلئة',
    join: 'دخول', participants: 'مشاركين', createErr: 'تعذر إنشاء الغرفة — حاول مرة أخرى.',
    friendsHint: 'غرفة الأصدقاء مرئية لأصدقائك المقبولين فقط.', publicHint: 'غرفة عامة لكل مستخدمي DeutschFlow.',
    classHint: 'غرفة صفية لطلاب فصل محدد فقط.', scheduledFuture: 'تبدأ في',
  },
  en: {
    title: 'Live Rooms', subtitle: 'Join a running speaking room or open your own',
    create: 'Create a room', refresh: 'Refresh', empty: 'No rooms right now — open the first one and invite friends!',
    all: 'All', public: 'Public', friends: 'Friends', class: 'Class',
    roomTitle: 'Room title *', desc: 'Short description (optional)', topic: 'Topic',
    customTopic: 'or type a custom topic', level: 'Level', mixed: 'mixed',
    capacity: 'Capacity', allowReq: 'Allow speaking requests', type: 'Room type',
    classPick: 'Class', schedule: 'Schedule for later (optional)', createBtn: 'Create room',
    cancel: 'Cancel', host: 'Host', sched: 'Scheduled', live: 'Live now', full: 'Full',
    join: 'Enter', participants: 'participants', createErr: 'Could not create the room — try again.',
    friendsHint: 'A friends room is visible only to your accepted friends.', publicHint: 'A public room for every DeutschFlow user.',
    classHint: 'A class room for students of one class only.', scheduledFuture: 'Starts at',
  },
  de: {
    title: 'Live-Räume', subtitle: 'Tritt einem laufenden Sprechraum bei oder öffne deinen eigenen',
    create: 'Raum erstellen', refresh: 'Aktualisieren', empty: 'Gerade keine Räume — öffne den ersten und lade Freunde ein!',
    all: 'Alle', public: 'Öffentlich', friends: 'Freunde', class: 'Klasse',
    roomTitle: 'Raumtitel *', desc: 'Kurze Beschreibung (optional)', topic: 'Thema',
    customTopic: 'oder eigenes Thema eintippen', level: 'Niveau', mixed: 'gemischt',
    capacity: 'Kapazität', allowReq: 'Sprechanfragen erlauben', type: 'Raumtyp',
    classPick: 'Klasse', schedule: 'Später terminieren (optional)', createBtn: 'Raum erstellen',
    cancel: 'Abbrechen', host: 'Gastgeber', sched: 'Terminiert', live: 'Jetzt live', full: 'Voll',
    join: 'Eintreten', participants: 'Teilnehmer', createErr: 'Raum konnte nicht erstellt werden — erneut versuchen.',
    friendsHint: 'Ein Freunderaum ist nur für deine bestätigten Freunde sichtbar.', publicHint: 'Ein öffentlicher Raum für alle DeutschFlow-Nutzer.',
    classHint: 'Ein Klassenraum nur für Schüler einer Klasse.', scheduledFuture: 'Beginnt am',
  },
} as const;

const CEFR_FILTERS = ['mixed', 'A1', 'A2', 'B1', 'B2', 'C1', 'C2'];

export const RoomsDiscovery: React.FC<{
  lang: UILanguage;
  onEnterRoom: (room: LiveRoom) => void;
}> = ({ lang, onEnterRoom }) => {
  const t = T[lang];
  const [rooms, setRooms] = useState<LiveRoom[]>([]);
  const [loading, setLoading] = useState(true);
  const [cefr, setCefr] = useState('');
  const [type, setType] = useState('');
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState('');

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
        <div>
          <h2 className="text-lg font-bold text-[#093D38] dark:text-white">{t.title}</h2>
          <p className="text-xs text-[#52615D] dark:text-[#A9C9C3]">{t.subtitle}</p>
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={() => void load()} className="w-9 h-9 rounded-xl bg-white dark:bg-[#062924] border border-[#0D4A42]/15 flex items-center justify-center" aria-label={t.refresh}>
            <RefreshCw className="w-4 h-4 text-[#0D4A42] dark:text-[#3EF2DF]" />
          </button>
          <button type="button" onClick={() => setCreating((v) => !v)} className="h-9 rounded-xl bg-gradient-to-br from-[#F3CF68] to-[#C8962E] text-[#041B18] px-4 flex items-center gap-1.5 text-xs font-bold">
            <Plus className="w-4 h-4" /> {t.create}
          </button>
        </div>
      </div>

      {/* Filter chips */}
      <div className="flex flex-wrap gap-1.5">
        {[{ v: '', label: t.all }, { v: 'public', label: t.public }, { v: 'friends', label: t.friends }, { v: 'class', label: t.class }].map((f) => (
          <button key={f.v || 'all'} type="button" onClick={() => setType(f.v)}
            className={`rounded-full px-3 py-1.5 text-[11px] font-bold ${type === f.v ? 'bg-[#0D4A42] text-white' : 'bg-white dark:bg-[#062924] border border-[#0D4A42]/15 text-[#52615D] dark:text-[#A9C9C3]'}`}>
            {f.label}
          </button>
        ))}
        <span className="w-px bg-[#0D4A42]/15 mx-1" />
        {CEFR_FILTERS.map((c) => (
          <button key={c} type="button" onClick={() => setCefr((v) => (v === c ? '' : c))}
            className={`rounded-full px-3 py-1.5 text-[11px] font-bold ${cefr === c ? 'bg-[#C8962E] text-white' : 'bg-white dark:bg-[#062924] border border-[#0D4A42]/15 text-[#52615D] dark:text-[#A9C9C3]'}`}>
            {c === 'mixed' ? t.mixed : c}
          </button>
        ))}
      </div>

      {creating ? <CreateRoomPanel lang={lang} onDone={(created) => { setCreating(false); if (created) void load(); }} onError={(m) => setError(m)} /> : null}
      {error ? <div className="rounded-xl bg-red-50 dark:bg-red-900/25 px-3.5 py-2.5 text-xs font-semibold text-red-700 dark:text-red-300">{error}</div> : null}

      {loading ? (
        <div className="flex justify-center py-10"><Loader2 className="w-7 h-7 text-[#C8962E] animate-spin" /></div>
      ) : rooms.length === 0 ? (
        <div className="df-module-card rounded-2xl p-8 text-center">
          <Radio className="w-10 h-10 text-[#C8962E] mx-auto mb-3" />
          <p className="text-sm font-semibold text-[#52615D] dark:text-[#A9C9C3]">{t.empty}</p>
          <button type="button" onClick={() => setCreating(true)} className="mt-4 rounded-xl bg-[#0D4A42] text-white px-5 py-2.5 text-sm font-bold">{t.create}</button>
        </div>
      ) : (
        <div className="grid sm:grid-cols-2 gap-3">
          {rooms.map((r) => {
            const isFull = (r.liveCount || 0) >= r.capacity && r.roomType !== 'class';
            return (
              <button key={r.id} type="button" onClick={() => onEnterRoom(r)} disabled={isFull}
                className="df-module-card rounded-2xl p-4 text-start disabled:opacity-55">
                <div className="flex items-center justify-between gap-2 mb-2">
                  <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] font-bold ${r.status === 'live' ? 'bg-[#0D4A42] text-white' : 'bg-[#C8962E]/15 text-[#8A6A14] dark:text-[#F3CF68]'}`}>
                    {r.status === 'live' ? <><Radio className="w-3 h-3" /> {t.live}</> : <><CalendarClock className="w-3 h-3" /> {t.sched}</>}
                  </span>
                  <span className="text-[11px] font-bold text-[#52615D] dark:text-[#A9C9C3]">
                    {(r.liveCount || 0)}/{r.capacity} {t.participants}
                  </span>
                </div>
                <h3 className="text-sm font-bold text-[#093D38] dark:text-white truncate">{r.title}</h3>
                {r.topic ? <p className="text-[11px] text-[#52615D] dark:text-[#A9C9C3] truncate mt-0.5">{r.topic}</p> : null}
                <div className="flex items-center justify-between mt-2.5">
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#52615D] dark:text-[#A9C9C3]">
                    <UserRound className="w-3.5 h-3.5 text-[#C8962E]" /> {r.hostName || r.hostUsername} · {r.cefr} · {t[r.roomType as 'public' | 'friends' | 'class']}
                  </span>
                  {isFull ? <span className="text-[10px] font-bold text-red-600">{t.full}</span> : <span className="text-[11px] font-bold text-[#C8962E]">→</span>}
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );

  function CreateRoomPanel(props: { lang: UILanguage; onDone: (created: boolean) => void; onError: (m: string) => void }) {
    const tt = T[props.lang];
    const [form, setForm] = useState({ title: '', description: '', topic: '', customTopic: '', cefr: 'mixed', roomType: 'public' as 'public' | 'friends' | 'class', capacity: 12, allowRequests: true, scheduledAt: '', classId: 0 });
    const [topics, setTopics] = useState<LiveTopic[]>([]);
    const [classes, setClasses] = useState<Array<{ id: number; title: string }>>([]);
    const [busy, setBusy] = useState(false);

    useEffect(() => {
      void fetchLiveTopics(form.cefr).then((r) => setTopics(r.topics)).catch(() => setTopics([]));
      void import('../../services/liveCommunityApi').then((m) => m.fetchMyClasses()).then((r) => setClasses(r.teaching.map((c) => ({ id: c.id, title: c.title })))).catch(() => setClasses([]));
    }, [form.cefr]);

    const submit = async () => {
      if (!form.title.trim()) return;
      setBusy(true);
      try {
        const res = await createLiveRoom({
          title: form.title,
          description: form.description,
          roomType: form.roomType,
          cefr: form.cefr,
          topic: form.customTopic || form.topic,
          capacity: form.capacity,
          allowRequests: form.allowRequests,
          classId: form.roomType === 'class' ? form.classId : undefined,
          scheduledAt: form.scheduledAt || undefined,
        });
        props.onDone(Boolean(res.ok));
      } catch (err) {
        props.onError(err instanceof Error && err.message ? err.message : tt.createErr);
      } finally {
        setBusy(false);
      }
    };

    return (
      <div className="df-module-card rounded-2xl p-4 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-[#093D38] dark:text-white">{tt.create}</h3>
          <button type="button" onClick={() => props.onDone(false)}><X className="w-4 h-4 text-[#52615D]" /></button>
        </div>
        <input value={form.title} onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))} placeholder={tt.roomTitle} maxLength={80}
          className="w-full rounded-xl border border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 bg-white dark:bg-[#041B18] px-3 py-2.5 text-sm" />
        <input value={form.description} onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))} placeholder={tt.desc} maxLength={300}
          className="w-full rounded-xl border border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 bg-white dark:bg-[#041B18] px-3 py-2.5 text-sm" />
        <div>
          <p className="text-[11px] font-bold uppercase text-[#52615D] dark:text-[#A9C9C3] mb-1.5">{tt.topic}</p>
          <div className="flex flex-wrap gap-1.5 mb-1.5">
            {topics.slice(0, 8).map((tp) => (
              <button key={`${tp.cefr}-${tp.category}`} type="button" onClick={() => setForm((f) => ({ ...f, topic: topicTitleFor(tp, props.lang), customTopic: '' }))}
                className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${form.topic === topicTitleFor(tp, props.lang) ? 'bg-[#0D4A42] text-white' : 'bg-white dark:bg-[#062924] border border-[#0D4A42]/15 text-[#52615D] dark:text-[#A9C9C3]'}`}>
                {topicTitleFor(tp, props.lang)}
              </button>
            ))}
          </div>
          <input value={form.customTopic} onChange={(e) => setForm((f) => ({ ...f, customTopic: e.target.value, topic: '' }))} placeholder={tt.customTopic} maxLength={160}
            className="w-full rounded-xl border border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 bg-white dark:bg-[#041B18] px-3 py-2 text-sm" />
        </div>
        <div className="grid grid-cols-2 gap-2">
          <label className="text-[11px] font-bold uppercase text-[#52615D] dark:text-[#A9C9C3]">
            {tt.level}
            <select value={form.cefr} onChange={(e) => setForm((f) => ({ ...f, cefr: e.target.value }))}
              className="mt-1 w-full rounded-xl border border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 bg-white dark:bg-[#041B18] px-2.5 py-2 text-sm font-semibold normal-case">
              {CEFR_FILTERS.map((c) => <option key={c} value={c}>{c === 'mixed' ? tt.mixed : c}</option>)}
            </select>
          </label>
          <label className="text-[11px] font-bold uppercase text-[#52615D] dark:text-[#A9C9C3]">
            {tt.type}
            <select value={form.roomType} onChange={(e) => setForm((f) => ({ ...f, roomType: e.target.value as 'public' | 'friends' | 'class' }))}
              className="mt-1 w-full rounded-xl border border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 bg-white dark:bg-[#041B18] px-2.5 py-2 text-sm font-semibold normal-case">
              <option value="public">{tt.public}</option>
              <option value="friends">{tt.friends}</option>
              <option value="class">{tt.class}</option>
            </select>
          </label>
        </div>
        <p className="text-[11px] text-[#52615D] dark:text-[#A9C9C3]">
          {form.roomType === 'friends' ? tt.friendsHint : form.roomType === 'class' ? tt.classHint : tt.publicHint}
        </p>
        {form.roomType === 'class' ? (
          <select value={form.classId} onChange={(e) => setForm((f) => ({ ...f, classId: Number(e.target.value) }))}
            className="w-full rounded-xl border border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 bg-white dark:bg-[#041B18] px-2.5 py-2 text-sm">
            <option value={0}>{tt.classPick} —</option>
            {classes.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
          </select>
        ) : null}
        <div className="flex items-center gap-4">
          <label className="flex items-center gap-2 text-xs font-semibold text-[#52615D] dark:text-[#A9C9C3]">
            {tt.capacity}
            <input type="number" min={2} max={50} value={form.capacity} onChange={(e) => setForm((f) => ({ ...f, capacity: Math.min(50, Math.max(2, Number(e.target.value) || 12)) }))}
              className="w-16 rounded-lg border border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 bg-white dark:bg-[#041B18] px-2 py-1.5 text-sm" />
          </label>
          <label className="flex items-center gap-2 text-xs font-semibold text-[#52615D] dark:text-[#A9C9C3]">
            <input type="checkbox" checked={form.allowRequests} onChange={(e) => setForm((f) => ({ ...f, allowRequests: e.target.checked }))} className="w-4 h-4 accent-[#0D4A42]" />
            {tt.allowReq}
          </label>
        </div>
        <label className="block text-[11px] font-bold uppercase text-[#52615D] dark:text-[#A9C9C3]">
          {tt.schedule}
          <input type="datetime-local" value={form.scheduledAt} onChange={(e) => setForm((f) => ({ ...f, scheduledAt: e.target.value }))}
            className="mt-1 w-full rounded-xl border border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 bg-white dark:bg-[#041B18] px-2.5 py-2 text-sm normal-case" />
        </label>
        <button type="button" onClick={() => void submit()} disabled={busy || !form.title.trim()}
          className="w-full rounded-xl bg-gradient-to-br from-[#F3CF68] to-[#C8962E] text-[#041B18] py-3 text-sm font-bold disabled:opacity-50">
          {busy ? <Loader2 className="w-4 h-4 animate-spin mx-auto" /> : tt.createBtn}
        </button>
      </div>
    );
  }
};
