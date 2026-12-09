// DeutschFlow Live Community — My Classes (brief §6). Teacher workflow:
// create a class, add students by username, open/schedule a speaking room
// for the class (students get in-app + push notification), manage the room
// like any host, and leave short manual feedback per student after the
// session (attendance, note, optional rubric — teacher-entered, never
// AI-generated). Students see sessions and their own feedback only.
// This is NOT an LMS — a lightweight speaking-practice extension (§6).

import React, { useCallback, useEffect, useState } from 'react';
import { ArrowRight, BadgeCheck, Mic } from 'lucide-react';
import { GraduationCap, Loader2, Plus, RefreshCw, UserPlus, Users, X } from 'lucide-react';
import {
  addClassStudent,
  createClassSession,
  createTeacherClass,
  fetchClassRooms,
  fetchMyClasses,
  fetchMyFeedback,
  fetchSpeakingHistory,
  removeClassStudent,
  saveRoomFeedback,
  type ClassRoomRecord,
  type TeacherClass,
  type TeacherFeedbackEntry,
  type SpeakingHistoryEntry,
} from '../../services/liveCommunityApi';
import { useLiveRoom } from '../../services/liveRoomContext';
import type { UILanguage } from '../../types/media';

const T = {
  ar: {
    back: 'عودة',
    liveSession: 'انضم للفصل الحي',
    title: 'فصولي التعليمية', subtitle: 'كمعلم: أنشئ فصلاً، أضف طلابك، وافتح غرف تحدث صفية',
    createClass: 'أنشئ فصلاً',
    feedbackBtn: 'التغذية الراجعة بعد الجلسة', noStudents: 'لم ينضم طلاب لهذه الغرفة.',
    className: 'اسم الفصل *', desc: 'وصف (اختياري)', create: 'إنشاء',
    students: 'الطلاب', addStudent: 'أضف طالباً بالاسم', add: 'إضافة', remove: 'إزالة',
    newSession: 'جلسة تحدث الآن', schedule: 'جدولة', sessionTitle: 'عنوان الجلسة', topic: 'الموضوع/الأسئلة',
    start: 'ابدأ الجلسة', notify: 'سيصلك الطلاب إشعار فوري', cancel: 'إلغاء',
    empty: 'لا فصول بعد — أنشئ فصلك الأول.',
    studentTitle: 'فصولي', studentEmpty: 'لم يضفك أي معلم إلى فصل بعد.',
    feedback: 'تغذية راجعة من معلمك', noFeedback: 'لا تغذية راجعة بعد.',
    history: 'سجل نشاط التحدث', total: 'جلسة', minutes: 'دقيقة', noHistory: 'لا جلسات بعد — انضم لغرفة أو دعوة.',
    joined: 'حضر', absent: 'غائب', note: 'ملاحظة قصيرة عن مشاركة الطالب', save: 'حفظ التغذية الراجعة',
    saved: 'حُفظت ✓', rubric: 'التقييم (اختياري 1–5)', confidence: 'الثقة', vocabUse: 'المفردات', grammar: 'القواعد', interaction: 'التفاعل',
    err: 'حدث خطأ — أعد المحاولة.',
  },
  en: {
    back: 'Back',
    liveSession: 'Join Classroom',
    title: 'My Classes', subtitle: 'As a teacher: create a class, add students, open class speaking rooms',
    createClass: 'Create a class',
    feedbackBtn: 'Post-session feedback', noStudents: 'No students joined this room.',
    className: 'Class name *', desc: 'Description (optional)', create: 'Create',
    students: 'Students', addStudent: 'Add a student by username', add: 'Add', remove: 'Remove',
    newSession: 'Start a speaking session now', schedule: 'Schedule', sessionTitle: 'Session title', topic: 'Topic / questions',
    start: 'Start session', notify: 'Students get an instant notification', cancel: 'Cancel',
    empty: 'No classes yet — create your first one.',
    studentTitle: 'My classes', studentEmpty: 'No teacher added you to a class yet.',
    feedback: 'Feedback from your teacher', noFeedback: 'No feedback yet.',
    history: 'Speaking activity history', total: 'sessions', minutes: 'min', noHistory: 'No sessions yet — join a room or an invitation.',
    joined: 'Attended', absent: 'Absent', note: 'Short note about the student', save: 'Save feedback',
    saved: 'Saved ✓', rubric: 'Rubric (optional 1–5)', confidence: 'Confidence', vocabUse: 'Vocabulary', grammar: 'Grammar', interaction: 'Interaction',
    err: 'Something went wrong — retry.',
  },
  de: {
    back: 'Zurück',
    liveSession: 'Klassenzimmer beitreten',
    title: 'Meine Klassen', subtitle: 'Als Lehrkraft: Klasse erstellen, Schüler hinzufügen, Klassen-Sprechräume öffnen',
    createClass: 'Klasse erstellen',
    feedbackBtn: 'Rückmeldung nach der Sitzung', noStudents: 'Keine Schüler sind diesem Raum beigetreten.',
    className: 'Klassenname *', desc: 'Beschreibung (optional)', create: 'Erstellen',
    students: 'Schüler', addStudent: 'Schüler per Name hinzufügen', add: 'Hinzufügen', remove: 'Entfernen',
    newSession: 'Jetzt eine Sprechstunde starten', schedule: 'Terminieren', sessionTitle: 'Titel der Sitzung', topic: 'Thema / Fragen',
    start: 'Sitzung starten', notify: 'Schüler erhalten sofort eine Mitteilung', cancel: 'Abbrechen',
    empty: 'Noch keine Klassen — erstelle deine erste.',
    studentTitle: 'Meine Klassen', studentEmpty: 'Noch keine Klasse beigetreten.',
    feedback: 'Rückmeldung deiner Lehrkraft', noFeedback: 'Noch keine Rückmeldung.',
    history: 'Sprech-Aktivitätsverlauf', total: 'Sitzungen', minutes: 'Min', noHistory: 'Noch keine Sitzungen — tritt einem Raum bei.',
    joined: 'Anwesend', absent: 'Abwesend', note: 'Kurze Notiz zum Schüler', save: 'Rückmeldung speichern',
    saved: 'Gespeichert ✓', rubric: 'Rubrik (optional 1–5)', confidence: 'Sicherheit', vocabUse: 'Wortschatz', grammar: 'Grammatik', interaction: 'Interaktion',
    err: 'Etwas ist schiefgelaufen — erneut versuchen.',
  },
} as const;

export const ClassesTab: React.FC<{
  lang: UILanguage;
  onBack: () => void;
  refreshKey?: number;
}> = ({ lang, onBack, refreshKey = 0 }) => {
  const t = T[lang];
  const ctx = useLiveRoom();
  const [teaching, setTeaching] = useState<TeacherClass[]>([]);
  const [attending, setAttending] = useState<TeacherClass[]>([]);
  const [feedback, setFeedback] = useState<TeacherFeedbackEntry[]>([]);
  const [history, setHistory] = useState<SpeakingHistoryEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [newClass, setNewClass] = useState({ title: '', description: '' });
  const [studentDraft, setStudentDraft] = useState<Record<number, string>>({});
  const [sessionForm, setSessionForm] = useState<Record<number, { open: boolean; title: string; topic: string; scheduledAt: string }>>({});
  const [fbOpen, setFbOpen] = useState<Record<number, boolean>>({});
  const [classRooms, setClassRooms] = useState<Record<number, ClassRoomRecord[]>>({});
  const [fbDraft, setFbDraft] = useState<Record<string, { attended: boolean; note: string; confidence: number; vocabulary: number; grammar: number; interaction: number }>>({});
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [cls, fb, hist] = await Promise.all([fetchMyClasses(), fetchMyFeedback().catch(() => ({ feedback: [] as TeacherFeedbackEntry[] })), fetchSpeakingHistory().catch(() => ({ sessions: [], totalSessions: 0, feedbackCount: 0 }))]);
      setTeaching(cls.teaching);
      setAttending(cls.attending);
      setFeedback(fb.feedback);
      setHistory(hist.sessions);
    } catch {
      setError(t.err);
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lang, refreshKey]);

  useEffect(() => {
    void load();
  }, [load]);

  const addClass = async () => {
    if (!newClass.title.trim()) return;
    try {
      await createTeacherClass(newClass);
      setNewClass({ title: '', description: '' });
      setCreating(false);
      void load();
    } catch {
      setError(t.err);
    }
  };

  const addStudent = async (classId: number) => {
    const username = (studentDraft[classId] || '').trim();
    if (!username) return;
    try {
      await addClassStudent(classId, username);
      setStudentDraft((prev) => ({ ...prev, [classId]: '' }));
      void load();
    } catch {
      setError(t.err);
    }
  };

  const toggleFeedback = async (classId: number) => {
    setFbOpen((prev) => ({ ...prev, [classId]: !prev[classId] }));
    if (!classRooms[classId]) {
      try {
        const res = await fetchClassRooms(classId);
        setClassRooms((prev) => ({ ...prev, [classId]: res.rooms }));
      } catch {
        setError(t.err);
      }
    }
  };

  const saveFeedback = async (roomId: string, studentId: string, draft: { attended: boolean; note: string; confidence: number; vocabulary: number; grammar: number; interaction: number }) => {
    const rubric: Record<string, number> = {};
    for (const k of ['confidence', 'vocabulary', 'grammar', 'interaction'] as const) {
      if (draft[k] >= 1) rubric[k] = draft[k];
    }
    try {
      await saveRoomFeedback(roomId, { studentId, attended: draft.attended, note: draft.note, rubric });
      setClassRooms((prev) => {
        const next: Record<number, ClassRoomRecord[]> = {};
        for (const [cid, rooms] of Object.entries(prev)) {
          next[Number(cid)] = rooms.map((r) => (r.id === roomId
            ? { ...r, participants: r.participants.map((pt) => (pt.userId === studentId ? { ...pt, feedbackSaved: true } : pt)) }
            : r));
        }
        return next;
      });
    } catch {
      setError(t.err);
    }
  };

  const startSession = async (classId: number) => {
    const form = sessionForm[classId] || { open: false, title: '', topic: '', scheduledAt: '' };
    try {
      const res = await createClassSession(classId, {
        title: form.title || undefined,
        topic: form.topic || undefined,
        scheduledAt: form.scheduledAt || undefined,
      });
      if (res.room && res.room.status === 'live') {
        void ctx.joinRoom(res.room.id);
      } else {
        setSessionForm((prev) => ({ ...prev, [classId]: { ...form, open: false } }));
        void load();
      }
    } catch {
      setError(t.err);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <button type="button" onClick={onBack} className="w-9 h-9 rounded-xl bg-white dark:bg-[#062924] border border-[#0D4A42]/15 flex items-center justify-center" aria-label={t.back || 'back'}>
            <ArrowRight className="w-4 h-4 rtl:-scale-x-100 text-[#0D4A42] dark:text-[#3EF2DF]" />
          </button>
          <div>
            <h2 className="text-lg font-bold text-[#093D38] dark:text-white">{t.title}</h2>
            <p className="text-xs text-[#52615D] dark:text-[#A9C9C3]">{t.subtitle}</p>
          </div>
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={() => void load()} className="w-9 h-9 rounded-xl bg-white dark:bg-[#062924] border border-[#0D4A42]/15 flex items-center justify-center" aria-label="refresh">
            <RefreshCw className="w-4 h-4 text-[#0D4A42] dark:text-[#3EF2DF]" />
          </button>
          <button type="button" onClick={() => setCreating((v) => !v)} className="h-9 rounded-xl bg-gradient-to-br from-[#F3CF68] to-[#C8962E] text-[#041B18] px-4 flex items-center gap-1.5 text-xs font-bold">
            <Plus className="w-4 h-4" /> {t.createClass}
          </button>
        </div>
      </div>

      {error ? <div className="rounded-xl bg-red-50 dark:bg-red-900/25 px-3.5 py-2.5 text-xs font-semibold text-red-700 dark:text-red-300">{error}</div> : null}

      {creating ? (
        <div className="df-module-card rounded-2xl p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-[#093D38] dark:text-white">{t.createClass}</h3>
            <button type="button" onClick={() => setCreating(false)}><X className="w-4 h-4 text-[#52615D]" /></button>
          </div>
          <input value={newClass.title} onChange={(e) => setNewClass((c) => ({ ...c, title: e.target.value }))} placeholder={t.className} maxLength={80}
            className="w-full rounded-xl border border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 bg-white dark:bg-[#041B18] px-3 py-2.5 text-sm" />
          <input value={newClass.description} onChange={(e) => setNewClass((c) => ({ ...c, description: e.target.value }))} placeholder={t.desc} maxLength={300}
            className="w-full rounded-xl border border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 bg-white dark:bg-[#041B18] px-3 py-2.5 text-sm" />
          <button type="button" onClick={() => void addClass()} disabled={!newClass.title.trim()}
            className="w-full rounded-xl bg-[#0D4A42] text-white py-2.5 text-sm font-bold disabled:opacity-50">{t.create}</button>
        </div>
      ) : null}

      {loading ? (
        <div className="flex justify-center py-10"><Loader2 className="w-7 h-7 text-[#C8962E] animate-spin" /></div>
      ) : (
        <>
          {teaching.length > 0 ? (
            <div className="space-y-3">
              {teaching.map((c) => {
                const sf = sessionForm[c.id] || { open: false, title: '', topic: '', scheduledAt: '' };
                return (
                  <div key={c.id} className="df-module-card rounded-2xl p-4">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <GraduationCap className="w-5 h-5 text-[#C8962E] shrink-0" />
                        <div className="min-w-0">
                          <h3 className="text-sm font-bold text-[#093D38] dark:text-white truncate">
                            {c.title}
                            <BadgeCheck className="inline w-4 h-4 ms-1 text-[#C8962E]" />
                          </h3>
                          <p className="text-[11px] text-[#52615D] dark:text-[#A9C9C3]">{t.students}: {Number(c.student_count) || 0}</p>
                        </div>
                      </div>
                      <button type="button" onClick={() => setSessionForm((prev) => ({ ...prev, [c.id]: { ...sf, open: !sf.open } }))}
                        className="shrink-0 rounded-xl bg-[#0D4A42] text-white px-3 py-2 text-[11px] font-bold">
                        {t.newSession}
                      </button>
                    </div>
                    {(classRooms[c.id] || []).some((r) => r.status === 'live') ? (
                      <button type="button" onClick={() => { const live = (classRooms[c.id] || []).find((r) => r.status === 'live'); if (live) void ctx.joinRoom(live.id); }}
                        className="mt-3 w-full rounded-xl bg-gradient-to-br from-[#F3CF68] to-[#C8962E] text-[#041B18] py-2.5 text-sm font-extrabold flex items-center justify-center gap-2">
                        <Mic className="w-4 h-4" /> {t.liveSession || 'Join Classroom'}
                      </button>
                    ) : null}
                    {sf.open ? (
                      <div className="mt-3 space-y-2 border-t border-[#0D4A42]/10 dark:border-[#3EF2DF]/15 pt-3">
                        <input value={sf.title} onChange={(e) => setSessionForm((prev) => ({ ...prev, [c.id]: { ...sf, title: e.target.value } }))} placeholder={t.sessionTitle} maxLength={80}
                          className="w-full rounded-xl border border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 bg-white dark:bg-[#041B18] px-3 py-2 text-sm" />
                        <input value={sf.topic} onChange={(e) => setSessionForm((prev) => ({ ...prev, [c.id]: { ...sf, topic: e.target.value } }))} placeholder={t.topic} maxLength={160}
                          className="w-full rounded-xl border border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 bg-white dark:bg-[#041B18] px-3 py-2 text-sm" />
                        <input type="datetime-local" value={sf.scheduledAt} onChange={(e) => setSessionForm((prev) => ({ ...prev, [c.id]: { ...sf, scheduledAt: e.target.value } }))}
                          className="w-full rounded-xl border border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 bg-white dark:bg-[#041B18] px-3 py-2 text-sm" />
                        <div className="flex gap-2">
                          <button type="button" onClick={() => void startSession(c.id)} className="flex-1 rounded-xl bg-gradient-to-br from-[#F3CF68] to-[#C8962E] text-[#041B18] py-2.5 text-sm font-bold">
                            {sf.scheduledAt ? t.schedule : t.start}
                          </button>
                          <button type="button" onClick={() => setSessionForm((prev) => ({ ...prev, [c.id]: { ...sf, open: false } }))}
                            className="rounded-xl bg-white dark:bg-[#062924] border border-[#0D4A42]/15 text-[#52615D] px-4 text-sm font-bold">{t.cancel}</button>
                        </div>
                        <p className="text-[11px] text-[#52615D] dark:text-[#A9C9C3]">{t.notify}</p>
                      </div>
                    ) : null}
                    <div className="mt-3 flex gap-2">
                      <input value={studentDraft[c.id] || ''} onChange={(e) => setStudentDraft((prev) => ({ ...prev, [c.id]: e.target.value }))}
                        onKeyDown={(e) => { if (e.key === 'Enter') void addStudent(c.id); }}
                        placeholder={t.addStudent} maxLength={40}
                        className="flex-1 rounded-xl border border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 bg-white dark:bg-[#041B18] px-3 py-2 text-sm" />
                      <button type="button" onClick={() => void addStudent(c.id)} className="rounded-xl bg-[#0D4A42] text-white px-3 flex items-center" aria-label={t.add}>
                        <UserPlus className="w-4 h-4" />
                      </button>
                    </div>
                    <button type="button" onClick={() => toggleFeedback(c.id)}
                      className="mt-3 w-full rounded-xl bg-white dark:bg-[#062924] border border-[#0D4A42]/15 text-[#52615D] dark:text-[#A9C9C3] py-2 text-[11px] font-bold">
                      {t.feedbackBtn}
                    </button>
                    {fbOpen[c.id] ? (
                      <div className="mt-3 space-y-3 border-t border-[#0D4A42]/10 dark:border-[#3EF2DF]/15 pt-3">
                        {(classRooms[c.id] || []).map((room) => (
                          <div key={room.id} className="rounded-xl bg-white dark:bg-[#062924] border border-[#0D4A42]/12 p-3">
                            <p className="text-xs font-bold text-[#093D38] dark:text-white">
                              {room.title} <span className="text-[10px] font-semibold text-[#52615D]">({room.status})</span>
                            </p>
                            {room.participants.filter((pt) => pt.role !== 'host').length === 0 ? (
                              <p className="text-[11px] text-[#52615D] dark:text-[#A9C9C3] mt-1">{t.noStudents}</p>
                            ) : (
                              <div className="mt-2 space-y-2">
                                {room.participants.filter((pt) => pt.role !== 'host').map((st) => {
                                  const draft = fbDraft[`${room.id}:${st.userId}`] || { attended: true, note: '', confidence: 0, vocabulary: 0, grammar: 0, interaction: 0 };
                                  return (
                                    <div key={st.userId} className="rounded-lg border border-[#0D4A42]/10 dark:border-[#3EF2DF]/15 p-2.5">
                                      <div className="flex items-center justify-between gap-2">
                                        <span className="text-xs font-bold text-[#172320] dark:text-[#E8F3F0]">
                                          {st.name} {st.minutes !== null ? <span className="text-[10px] text-[#52615D]">({st.minutes} {t.minutes})</span> : null}
                                        </span>
                                        {st.feedbackSaved ? <span className="text-[10px] font-bold text-emerald-600">{t.saved}</span> : null}
                                      </div>
                                      <label className="flex items-center gap-1.5 text-[11px] font-semibold text-[#52615D] dark:text-[#A9C9C3] mt-1.5">
                                        <input type="checkbox" checked={draft.attended} onChange={(e) => setFbDraft((prev) => ({ ...prev, [`${room.id}:${st.userId}`]: { ...draft, attended: e.target.checked } }))} className="w-3.5 h-3.5 accent-[#0D4A42]" />
                                        {t.joined}
                                      </label>
                                      <textarea value={draft.note} onChange={(e) => setFbDraft((prev) => ({ ...prev, [`${room.id}:${st.userId}`]: { ...draft, note: e.target.value } }))}
                                        placeholder={t.note} maxLength={600} rows={2}
                                        className="mt-1.5 w-full rounded-lg border border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 bg-white dark:bg-[#041B18] px-2.5 py-1.5 text-xs" />
                                      <div className="grid grid-cols-4 gap-1.5 mt-1.5">
                                        {(['confidence', 'vocabulary', 'grammar', 'interaction'] as const).map((k) => (
                                          <label key={k} className="text-[9px] font-bold uppercase text-[#52615D] dark:text-[#A9C9C3]">
                                            {k === 'vocabulary' ? t.vocabUse : t[k]}
                                            <select value={draft[k]} onChange={(e) => setFbDraft((prev) => ({ ...prev, [`${room.id}:${st.userId}`]: { ...draft, [k]: Number(e.target.value) } }))}
                                              className="mt-0.5 w-full rounded-md border border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 bg-white dark:bg-[#041B18] px-1 py-1 text-xs font-semibold">
                                              <option value={0}>—</option>
                                              {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}
                                            </select>
                                          </label>
                                        ))}
                                      </div>
                                      <button type="button" onClick={() => void saveFeedback(room.id, st.userId, draft)}
                                        className="mt-2 w-full rounded-lg bg-[#0D4A42] text-white py-1.5 text-[11px] font-bold">{t.save}</button>
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        ))}
                        {(classRooms[c.id] || []).length === 0 ? <p className="text-[11px] text-[#52615D] dark:text-[#A9C9C3]">{t.noHistory}</p> : null}
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          ) : null}

          {attending.length > 0 ? (
            <div className="df-module-card rounded-2xl p-4">
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#093D38] dark:text-white mb-2">{t.studentTitle}</h3>
              {attending.map((c) => (
                <div key={c.id} className="py-1.5">
                  <p className="text-sm font-bold text-[#093D38] dark:text-white">{c.title}</p>
                  <p className="text-[11px] text-[#52615D] dark:text-[#A9C9C3]">{c.teacher_name || c.teacher_username}</p>
                </div>
              ))}
            </div>
          ) : null}
          {teaching.length === 0 && attending.length === 0 ? (
            <div className="df-module-card rounded-2xl p-8 text-center">
              <GraduationCap className="w-10 h-10 text-[#C8962E] mx-auto mb-3" />
              <p className="text-sm font-semibold text-[#52615D] dark:text-[#A9C9C3]">{t.empty}</p>
            </div>
          ) : null}

          {feedback.length > 0 ? (
            <div className="df-module-card rounded-2xl p-4">
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#093D38] dark:text-white mb-2">{t.feedback}</h3>
              {feedback.map((f) => (
                <div key={f.id} className="rounded-xl bg-white dark:bg-[#062924] border border-[#0D4A42]/12 p-3 mb-2">
                  <p className="text-sm font-bold text-[#093D38] dark:text-white">{f.roomTitle}</p>
                  <p className="text-[11px] text-[#52615D] dark:text-[#A9C9C3]">{f.teacher} · {f.attended ? t.joined : t.absent} {f.durationMinutes ? `· ${f.durationMinutes} ${t.minutes}` : ''}</p>
                  {f.note ? <p className="text-xs text-[#172320] dark:text-[#E8F3F0] mt-1">{f.note}</p> : null}
                </div>
              ))}
            </div>
          ) : null}

          <div className="df-module-card rounded-2xl p-4">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#093D38] dark:text-white mb-2 flex items-center gap-2">
              <Users className="w-4 h-4 text-[#C8962E]" /> {t.history} · {history.length} {t.total}
            </h3>
            {history.length === 0 ? (
              <p className="text-xs text-[#52615D] dark:text-[#A9C9C3]">{t.noHistory}</p>
            ) : (
              <div className="space-y-1.5 max-h-56 overflow-y-auto">
                {history.map((h) => (
                  <div key={`${h.roomId}-${h.joinedAt}`} className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-[#172320] dark:text-[#E8F3F0] truncate">{h.title}</span>
                    <span className="text-[#52615D] dark:text-[#A9C9C3] shrink-0">
                      {h.durationMinutes !== null ? `${h.durationMinutes} ${t.minutes}` : '—'} · {h.role}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
};
