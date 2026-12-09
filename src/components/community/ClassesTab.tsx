// DeutschFlow Live Community — Teacher Room / My Classes (IMG_a457c1bb + §11 & §12)
// and Speaking Activity History (§14).
//
// - Card styling faithfully matches IMG_a457c1bb: dark emerald header, square teacher
//   portrait with verified checkmark, active topic pill, overlapping Students (N) avatar
//   stack + "View All ->" roster modal, full-width emerald "Join Classroom" CTA, and clean
//   Session Info block (time / duration / CEFR level).
// - Full 6-metric teacher rubric (Confidence, Vocabulary, Grammar, Pronunciation, Fluency,
//   Participation) + General Comments + Improvement Suggestions (teacher-entered, never AI).

import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BadgeCheck,
  Calendar,
  Clock,
  GraduationCap,
  Loader2,
  MessageSquare,
  Play,
  Plus,
  RefreshCw,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  addClassStudent,
  createClassSession,
  createTeacherClass,
  fetchClassRooms,
  fetchClassRoster,
  fetchMyClasses,
  fetchMyFeedback,
  fetchSpeakingHistory,
  removeClassStudent,
  saveRoomFeedback,
  type ClassRoomRecord,
  type ClassRosterStudent,
  type SpeakingHistoryResponse,
  type TeacherClass,
  type TeacherFeedbackEntry,
} from '../../services/liveCommunityApi';
import { usernameAvatarUrl } from '../../services/accountApi';
import { useLiveRoom } from '../../services/liveRoomContext';
import type { UILanguage } from '../../types/media';

const T = {
  ar: {
    back: 'عودة',
    title: 'فصولي التعليمية',
    subtitle: 'فصول المحادثة المباشرة والتقييم',
    teacherRole: 'معلم الألمانية',
    liveSession: 'انضم للفصل الحي',
    startSessionBtn: 'افتح جلسة تحدث الآن',
    createClass: 'أنشئ فصلاً',
    className: 'اسم الفصل *',
    desc: 'وصف الفصل (اختياري)',
    create: 'إنشاء الفصل',
    students: 'الطلاب',
    viewAll: 'عرض الكل',
    rosterTitle: 'قائمة طلاب الفصل',
    addStudent: 'أضف طالباً باسم المستخدم',
    add: 'إضافة',
    remove: 'إزالة',
    newSession: 'جلسة جديدة',
    schedule: 'جدولة جلسة',
    sessionTitle: 'عنوان الجلسة',
    topic: 'موضوع الجلسة / الأسئلة',
    level: 'المستوى',
    duration: 'المدة (د)',
    start: 'ابدأ الآن',
    notify: 'سيصل الطلاب إشعار فوري عند بدء الجلسة',
    cancel: 'إلغاء',
    sessionInfo: 'معلومات الجلسة',
    liveNow: 'جارية الآن',
    noSessionYet: 'لا توجد جلسة نشطة الآن',
    min: 'دقيقة',
    feedbackBtn: 'التغذية الراجعة بعد الجلسة',
    noStudents: 'لم ينضم طلاب لهذه الجلسة بعد.',
    empty: 'لا توجد فصول حالياً — أنشئ فصلك الأول أو اطلب من معلمك إضافتك.',
    feedback: 'تغذية راجعة من معلمك',
    suggestionsLbl: 'مقترحات التحسين',
    suggestionsPh: 'مقترحات عملية للتدريب في الجلسة القادمة',
    joined: 'حضر الجلسة',
    absent: 'غائب',
    note: 'تعليق عام عن مشاركة الطالب',
    save: 'حفظ التغذية الراجعة',
    saved: 'حُفظت ✓',
    rubric: 'معايير التقييم (1–5)',
    confidence: 'الثقة',
    vocabUse: 'المفردات',
    grammar: 'القواعد',
    pronunciation: 'النطق',
    fluency: 'الطلاقة',
    participation: 'المشاركة',
    history: 'سجل نشاط التحدث',
    total: 'جلسة',
    totalMin: 'دقيقة تحدث',
    roomsCount: 'غرفة',
    noHistory: 'لا جلسات بعد — انضم لفصل أو غرفة حية.',
    err: 'حدث خطأ — يرجى المحاولة مجدداً.',
  },
  en: {
    back: 'Back',
    title: 'Teacher Room',
    subtitle: 'Live classrooms & structured teacher feedback',
    teacherRole: 'German Teacher',
    liveSession: 'Join Classroom',
    startSessionBtn: 'Open Class Session',
    createClass: 'Create Class',
    className: 'Class title *',
    desc: 'Description (optional)',
    create: 'Create Class',
    students: 'Students',
    viewAll: 'View All',
    rosterTitle: 'Class Roster',
    addStudent: 'Add student by username',
    add: 'Add',
    remove: 'Remove',
    newSession: 'New Session',
    schedule: 'Schedule',
    sessionTitle: 'Session title',
    topic: 'Topic / prompts',
    level: 'Level',
    duration: 'Duration (min)',
    start: 'Start Session',
    notify: 'Enrolled students receive an instant notification',
    cancel: 'Cancel',
    sessionInfo: 'Session Info',
    liveNow: 'Live now',
    noSessionYet: 'No active session scheduled',
    min: 'min',
    feedbackBtn: 'Post-Session Feedback',
    noStudents: 'No students joined this room yet.',
    empty: 'No classes yet — create your first class or join one via your teacher.',
    feedback: 'Feedback from Your Teacher',
    suggestionsLbl: 'Improvement suggestions',
    suggestionsPh: 'Concrete suggestions for next practice session',
    joined: 'Attended',
    absent: 'Absent',
    note: 'General comments on participation',
    save: 'Save Feedback',
    saved: 'Saved ✓',
    rubric: 'Rubric (1–5)',
    confidence: 'Confidence',
    vocabUse: 'Vocabulary',
    grammar: 'Grammar',
    pronunciation: 'Pronunciation',
    fluency: 'Fluency',
    participation: 'Participation',
    history: 'Speaking Activity History',
    total: 'sessions',
    totalMin: 'speaking min',
    roomsCount: 'rooms',
    noHistory: 'No sessions yet — join a classroom or speaking room.',
    err: 'Something went wrong — please retry.',
  },
  de: {
    back: 'Zurück',
    title: 'Lehrerzimmer',
    subtitle: 'Live-Klassenzimmer & strukturiertes Feedback',
    teacherRole: 'Deutsch-Lehrkraft',
    liveSession: 'Klassenzimmer beitreten',
    startSessionBtn: 'Sitzung starten',
    createClass: 'Klasse erstellen',
    className: 'Klassenname *',
    desc: 'Beschreibung (optional)',
    create: 'Klasse erstellen',
    students: 'Schüler',
    viewAll: 'Alle ansehen',
    rosterTitle: 'Klassenliste',
    addStudent: 'Schüler per Benutzername hinzufügen',
    add: 'Hinzufügen',
    remove: 'Entfernen',
    newSession: 'Neue Sitzung',
    schedule: 'Planen',
    sessionTitle: 'Sitzungstitel',
    topic: 'Thema / Fragen',
    level: 'Niveau',
    duration: 'Dauer (Min.)',
    start: 'Sitzung starten',
    notify: 'Schüler erhalten sofort eine Benachrichtigung',
    cancel: 'Abbrechen',
    sessionInfo: 'Sitzungsinfo',
    liveNow: 'Jetzt live',
    noSessionYet: 'Keine aktive Sitzung geplant',
    min: 'Min.',
    feedbackBtn: 'Feedback nach der Sitzung',
    noStudents: 'Noch keine Schüler in diesem Raum.',
    empty: 'Noch keine Klassen — erstelle deine erste Klasse.',
    feedback: 'Rückmeldung deiner Lehrkraft',
    suggestionsLbl: 'Verbesserungsvorschläge',
    suggestionsPh: 'Konkrete Tipps für die nächste Sitzung',
    joined: 'Anwesend',
    absent: 'Abwesend',
    note: 'Allgemeine Kommentare zur Teilnahme',
    save: 'Feedback speichern',
    saved: 'Gespeichert ✓',
    rubric: 'Bewertung (1–5)',
    confidence: 'Sicherheit',
    vocabUse: 'Wortschatz',
    grammar: 'Grammatik',
    pronunciation: 'Aussprache',
    fluency: 'Flüssigkeit',
    participation: 'Beteiligung',
    history: 'Sprech-Aktivitätsverlauf',
    total: 'Sitzungen',
    totalMin: 'Sprechmin.',
    roomsCount: 'Räume',
    noHistory: 'Noch keine Sitzungen — tritt einem Raum bei.',
    err: 'Etwas ist schiefgelaufen — erneut versuchen.',
  },
} as const;

type FbDraft = {
  attended: boolean;
  note: string;
  suggestions: string;
  confidence: number;
  vocabulary: number;
  grammar: number;
  pronunciation: number;
  fluency: number;
  participation: number;
};

const EMPTY_DRAFT: FbDraft = {
  attended: true,
  note: '',
  suggestions: '',
  confidence: 0,
  vocabulary: 0,
  grammar: 0,
  pronunciation: 0,
  fluency: 0,
  participation: 0,
};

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
  const [history, setHistory] = useState<SpeakingHistoryResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [newClass, setNewClass] = useState({ title: '', description: '' });
  const [studentDraft, setStudentDraft] = useState<Record<number, string>>({});
  const [sessionForm, setSessionForm] = useState<
    Record<number, { open: boolean; title: string; topic: string; cefr: string; durationMinutes: number; scheduledAt: string }>
  >({});
  const [fbOpen, setFbOpen] = useState<Record<number, boolean>>({});
  const [classRooms, setClassRooms] = useState<Record<number, ClassRoomRecord[]>>({});
  const [fbDraft, setFbDraft] = useState<Record<string, FbDraft>>({});
  const [rosterModal, setRosterModal] = useState<{
    classId: number;
    title: string;
    isTeacher: boolean;
    students: ClassRosterStudent[];
  } | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [cls, fb, hist] = await Promise.all([
        fetchMyClasses(),
        fetchMyFeedback().catch(() => ({ feedback: [] as TeacherFeedbackEntry[] })),
        fetchSpeakingHistory().catch(() => null),
      ]);
      setTeaching(cls.teaching);
      setAttending(cls.attending);
      setFeedback(fb.feedback);
      setHistory(hist);
    } catch {
      setError(t.err);
    } finally {
      setLoading(false);
    }
  }, [t.err]);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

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

  const openRoster = async (c: TeacherClass) => {
    try {
      const res = await fetchClassRoster(c.id);
      setRosterModal({ classId: c.id, title: c.title, isTeacher: res.isTeacher, students: res.students });
    } catch {
      setError(t.err);
    }
  };

  const handleRemoveRosterStudent = async (classId: number, studentId: string) => {
    try {
      await removeClassStudent(classId, studentId);
      setRosterModal((prev) =>
        prev ? { ...prev, students: prev.students.filter((s) => s.userId !== studentId) } : prev
      );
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

  const saveFeedback = async (roomId: string, studentId: string, draft: FbDraft) => {
    const rubric: Record<string, number> = {};
    for (const k of ['confidence', 'vocabulary', 'grammar', 'pronunciation', 'fluency', 'participation'] as const) {
      if (draft[k] >= 1) rubric[k] = draft[k];
    }
    try {
      await saveRoomFeedback(roomId, {
        studentId,
        attended: draft.attended,
        note: draft.note,
        suggestions: draft.suggestions,
        rubric,
      });
      setClassRooms((prev) => {
        const next: Record<number, ClassRoomRecord[]> = {};
        for (const [cid, rooms] of Object.entries(prev)) {
          next[Number(cid)] = rooms.map((r) =>
            r.id === roomId
              ? {
                  ...r,
                  participants: r.participants.map((pt) =>
                    pt.userId === studentId ? { ...pt, feedbackSaved: true } : pt
                  ),
                }
              : r
          );
        }
        return next;
      });
    } catch {
      setError(t.err);
    }
  };

  const startSession = async (classId: number) => {
    const form = sessionForm[classId] || {
      open: false,
      title: '',
      topic: '',
      cefr: 'B1',
      durationMinutes: 60,
      scheduledAt: '',
    };
    try {
      const res = await createClassSession(classId, {
        title: form.title || undefined,
        topic: form.topic || undefined,
        cefr: form.cefr || 'B1',
        durationMinutes: form.durationMinutes || 60,
        scheduledAt: form.scheduledAt ? new Date(form.scheduledAt).toISOString() : undefined,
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

  const formatSessionTime = (c: TeacherClass): string => {
    const ar = c.active_room;
    if (!ar) return t.noSessionYet;
    if (ar.status === 'live') return t.liveNow;
    if (ar.scheduledAt) {
      return new Date(ar.scheduledAt).toLocaleString(lang === 'ar' ? 'ar' : lang === 'de' ? 'de-DE' : 'en-GB', {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
    }
    return t.liveNow;
  };

  const renderClassCard = (c: TeacherClass, isTeacher: boolean) => {
    const sf = sessionForm[c.id] || {
      open: false,
      title: '',
      topic: '',
      cefr: 'B1',
      durationMinutes: 60,
      scheduledAt: '',
    };
    const previews = c.student_previews || [];
    const totalStudents = Number(c.student_count) || 0;
    const ar = c.active_room;

    return (
      <div
        key={`${isTeacher ? 't' : 's'}-${c.id}`}
        className="rounded-3xl bg-white dark:bg-[#062924] border border-[#064E42]/12 dark:border-[#3EF2DF]/15 p-4 shadow-md space-y-4"
      >
        {/* Teacher Identity Card (matching IMG_a457c1bb) */}
        <div className="flex items-start gap-3.5 rounded-2xl bg-[#F8F6EF] dark:bg-[#041B18] p-3">
          <div className="h-20 w-20 shrink-0 overflow-hidden rounded-2xl bg-[#064E42] ring-2 ring-[#E5B94F]/50">
            {c.teacher_username ? (
              <img
                src={usernameAvatarUrl(c.teacher_username, c.teacher_avatar_v)}
                alt={c.teacher_name || c.teacher_username}
                className="h-full w-full object-cover"
              />
            ) : (
              <span className="grid h-full w-full place-items-center text-xl font-extrabold text-[#F3CF68]">
                <GraduationCap className="h-8 w-8" />
              </span>
            )}
          </div>

          <div className="min-w-0 flex-1">
            <h3 className="flex items-center gap-1.5 truncate text-base font-extrabold text-[#071C2B] dark:text-white">
              <span className="truncate">{c.teacher_name || c.teacher_username || c.title}</span>
              <BadgeCheck className="h-4 w-4 shrink-0 text-sky-500" />
            </h3>
            <p className="text-xs font-semibold text-[#77817E] dark:text-[#A9C9C3]">
              {c.title} · {t.teacherRole}
            </p>
            <div className="mt-2 rounded-xl bg-white dark:bg-[#062924] px-3 py-1.5 text-xs font-bold text-[#071C2B] dark:text-white border border-[#064E42]/10">
              {ar?.topic || c.description || c.title}
              {ar?.cefr ? ` (${ar.cefr})` : ''}
            </div>
          </div>
        </div>

        {/* Students (N) row + View All (IMG_a457c1bb) */}
        <div>
          <div className="mb-2 flex items-center justify-between">
            <p className="text-xs font-extrabold text-[#071C2B] dark:text-white">
              {t.students} ({totalStudents})
            </p>
            <button
              type="button"
              onClick={() => void openRoster(c)}
              className="text-xs font-bold text-[#064E42] dark:text-[#F3CF68] hover:underline"
            >
              {t.viewAll} →
            </button>
          </div>
          <div className="flex items-center gap-2">
            {previews.slice(0, 5).map((st) => (
              <button
                key={st.userId}
                type="button"
                onClick={() => void openRoster(c)}
                title={st.displayName}
                className="h-10 w-10 overflow-hidden rounded-full border-2 border-white dark:border-[#041B18] bg-[#064E42] shadow-sm"
              >
                <img
                  src={usernameAvatarUrl(st.username, st.avatarV)}
                  alt={st.displayName}
                  className="h-full w-full object-cover"
                />
              </button>
            ))}
            {totalStudents > 5 ? (
              <button
                type="button"
                onClick={() => void openRoster(c)}
                className="grid h-10 w-10 place-items-center rounded-full bg-[#F8F6EF] dark:bg-[#041B18] text-xs font-extrabold text-[#071C2B] dark:text-white border border-[#064E42]/15"
              >
                +{totalStudents - 5}
              </button>
            ) : null}
            {totalStudents === 0 ? (
              <span className="text-xs text-[#77817E] dark:text-[#A9C9C3]">—</span>
            ) : null}
          </div>
        </div>

        {/* Primary Join Classroom CTA (IMG_a457c1bb) */}
        {ar?.status === 'live' ? (
          <button
            type="button"
            onClick={() => void ctx.joinRoom(ar.id)}
            className="flex w-full items-center justify-center gap-2 rounded-full bg-[#064E42] py-3 text-sm font-extrabold text-white shadow-md transition hover:bg-[#032F2A]"
          >
            <Play className="h-4 w-4 fill-current" /> {t.liveSession}
          </button>
        ) : isTeacher ? (
          <button
            type="button"
            onClick={() => setSessionForm((prev) => ({ ...prev, [c.id]: { ...sf, open: !sf.open } }))}
            className="flex w-full items-center justify-center gap-2 rounded-full bg-[#064E42] py-3 text-sm font-extrabold text-white shadow-md transition hover:bg-[#032F2A]"
          >
            <Play className="h-4 w-4 fill-current" /> {t.startSessionBtn}
          </button>
        ) : null}

        {/* Session Info block (IMG_a457c1bb) */}
        <div className="rounded-2xl bg-[#F8F6EF] dark:bg-[#041B18] p-3.5 space-y-2">
          <p className="flex items-center gap-1.5 text-xs font-extrabold text-[#071C2B] dark:text-white">
            <Users className="h-3.5 w-3.5 text-[#064E42] dark:text-[#3EF2DF]" /> {t.sessionInfo}
          </p>
          <div className="space-y-1.5 text-xs font-semibold text-[#52615D] dark:text-[#A9C9C3]">
            <p className="flex items-center gap-2">
              <Calendar className="h-3.5 w-3.5 text-[#77817E]" /> {formatSessionTime(c)}
            </p>
            <p className="flex items-center gap-2">
              <Clock className="h-3.5 w-3.5 text-[#77817E]" /> {ar?.durationMinutes || 60} {t.min}
            </p>
            <p className="flex items-center gap-2">
              <MessageSquare className="h-3.5 w-3.5 text-[#77817E]" />
              <span className="rounded-full bg-white dark:bg-[#062924] border border-[#064E42]/15 px-2.5 py-0.5 text-[11px] font-extrabold text-[#071C2B] dark:text-white">
                {ar?.cefr || 'B1'}
              </span>
            </p>
          </div>
        </div>

        {/* Teacher-only Class Management Controls */}
        {isTeacher ? (
          <div className="space-y-3 border-t border-[#064E42]/10 pt-3">
            <div className="flex gap-2">
              <input
                value={studentDraft[c.id] || ''}
                onChange={(e) => setStudentDraft((prev) => ({ ...prev, [c.id]: e.target.value }))}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void addStudent(c.id);
                }}
                placeholder={t.addStudent}
                maxLength={40}
                className="flex-1 rounded-xl border border-[#064E42]/15 bg-[#F8F6EF] dark:bg-[#041B18] px-3 py-2 text-xs text-[#071C2B] dark:text-white"
              />
              <button
                type="button"
                onClick={() => void addStudent(c.id)}
                className="rounded-xl bg-[#064E42] px-3.5 text-white flex items-center"
                aria-label={t.add}
              >
                <UserPlus className="h-4 w-4" />
              </button>
            </div>

            {sf.open ? (
              <div className="rounded-2xl bg-[#F8F6EF] dark:bg-[#041B18] p-3 space-y-2">
                <input
                  value={sf.title}
                  onChange={(e) => setSessionForm((prev) => ({ ...prev, [c.id]: { ...sf, title: e.target.value } }))}
                  placeholder={t.sessionTitle}
                  maxLength={80}
                  className="w-full rounded-xl border border-[#064E42]/15 bg-white dark:bg-[#062924] px-3 py-2 text-xs text-[#071C2B] dark:text-white"
                />
                <input
                  value={sf.topic}
                  onChange={(e) => setSessionForm((prev) => ({ ...prev, [c.id]: { ...sf, topic: e.target.value } }))}
                  placeholder={t.topic}
                  maxLength={160}
                  className="w-full rounded-xl border border-[#064E42]/15 bg-white dark:bg-[#062924] px-3 py-2 text-xs text-[#071C2B] dark:text-white"
                />
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={sf.cefr}
                    onChange={(e) => setSessionForm((prev) => ({ ...prev, [c.id]: { ...sf, cefr: e.target.value } }))}
                    className="rounded-xl border border-[#064E42]/15 bg-white dark:bg-[#062924] px-2.5 py-2 text-xs font-bold text-[#071C2B] dark:text-white"
                  >
                    {['A1', 'A2', 'B1', 'B2', 'C1', 'C2'].map((lvl) => (
                      <option key={lvl} value={lvl}>{t.level}: {lvl}</option>
                    ))}
                  </select>
                  <select
                    value={sf.durationMinutes}
                    onChange={(e) =>
                      setSessionForm((prev) => ({ ...prev, [c.id]: { ...sf, durationMinutes: Number(e.target.value) } }))
                    }
                    className="rounded-xl border border-[#064E42]/15 bg-white dark:bg-[#062924] px-2.5 py-2 text-xs font-bold text-[#071C2B] dark:text-white"
                  >
                    {[30, 45, 60, 90, 120].map((m) => (
                      <option key={m} value={m}>{m} {t.min}</option>
                    ))}
                  </select>
                </div>
                <input
                  type="datetime-local"
                  value={sf.scheduledAt}
                  onChange={(e) =>
                    setSessionForm((prev) => ({ ...prev, [c.id]: { ...sf, scheduledAt: e.target.value } }))
                  }
                  className="w-full rounded-xl border border-[#064E42]/15 bg-white dark:bg-[#062924] px-3 py-2 text-xs text-[#071C2B] dark:text-white"
                />
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => void startSession(c.id)}
                    className="flex-1 rounded-full bg-gradient-to-r from-[#F3CF68] to-[#E5B94F] py-2 text-xs font-extrabold text-[#041B18]"
                  >
                    {sf.scheduledAt ? t.schedule : t.start}
                  </button>
                  <button
                    type="button"
                    onClick={() => setSessionForm((prev) => ({ ...prev, [c.id]: { ...sf, open: false } }))}
                    className="rounded-full border border-[#064E42]/20 px-4 py-2 text-xs font-bold text-[#77817E]"
                  >
                    {t.cancel}
                  </button>
                </div>
                <p className="text-[11px] text-[#77817E]">{t.notify}</p>
              </div>
            ) : null}

            <div className="flex gap-2">
              {ar?.status === 'live' ? (
                <button
                  type="button"
                  onClick={() => setSessionForm((prev) => ({ ...prev, [c.id]: { ...sf, open: !sf.open } }))}
                  className="flex-1 rounded-full border border-[#064E42]/20 py-2 text-xs font-bold text-[#064E42] dark:text-[#3EF2DF]"
                >
                  {t.newSession}
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => void toggleFeedback(c.id)}
                className="flex-1 rounded-full border border-[#064E42]/20 py-2 text-xs font-bold text-[#071C2B] dark:text-white"
              >
                {t.feedbackBtn}
              </button>
            </div>

            {fbOpen[c.id] ? (
              <div className="space-y-3 border-t border-[#064E42]/10 pt-3">
                {(classRooms[c.id] || []).map((room) => (
                  <div key={room.id} className="rounded-2xl bg-[#F8F6EF] dark:bg-[#041B18] p-3 space-y-2">
                    <p className="text-xs font-extrabold text-[#071C2B] dark:text-white">
                      {room.title} <span className="text-[10px] font-semibold text-[#77817E]">({room.status})</span>
                    </p>
                    {room.participants.filter((pt) => pt.role !== 'host').length === 0 ? (
                      <p className="text-[11px] text-[#77817E]">{t.noStudents}</p>
                    ) : (
                      room.participants
                        .filter((pt) => pt.role !== 'host')
                        .map((st) => {
                          const key = `${room.id}:${st.userId}`;
                          const draft = fbDraft[key] || EMPTY_DRAFT;
                          return (
                            <div key={st.userId} className="rounded-xl bg-white dark:bg-[#062924] border border-[#064E42]/10 p-3 space-y-2">
                              <div className="flex items-center justify-between">
                                <span className="text-xs font-extrabold text-[#071C2B] dark:text-white">
                                  {st.name}{' '}
                                  {st.minutes !== null ? (
                                    <span className="text-[10px] font-normal text-[#77817E]">
                                      ({st.minutes} {t.min})
                                    </span>
                                  ) : null}
                                </span>
                                {st.feedbackSaved ? <span className="text-[10px] font-bold text-emerald-600">{t.saved}</span> : null}
                              </div>

                              <label className="flex items-center gap-1.5 text-[11px] font-semibold text-[#52615D] dark:text-[#A9C9C3]">
                                <input
                                  type="checkbox"
                                  checked={draft.attended}
                                  onChange={(e) =>
                                    setFbDraft((prev) => ({ ...prev, [key]: { ...draft, attended: e.target.checked } }))
                                  }
                                  className="h-3.5 w-3.5 accent-[#064E42]"
                                />
                                {t.joined}
                              </label>

                              {/* 6-metric manual rubric (§12) */}
                              <div className="grid grid-cols-3 gap-1.5">
                                {([
                                  ['confidence', t.confidence],
                                  ['vocabulary', t.vocabUse],
                                  ['grammar', t.grammar],
                                  ['pronunciation', t.pronunciation],
                                  ['fluency', t.fluency],
                                  ['participation', t.participation],
                                ] as const).map(([field, label]) => (
                                  <label key={field} className="text-[9px] font-bold uppercase text-[#77817E]">
                                    {label}
                                    <select
                                      value={draft[field]}
                                      onChange={(e) =>
                                        setFbDraft((prev) => ({
                                          ...prev,
                                          [key]: { ...draft, [field]: Number(e.target.value) },
                                        }))
                                      }
                                      className="mt-0.5 w-full rounded-lg border border-[#064E42]/15 bg-[#F8F6EF] dark:bg-[#041B18] px-1.5 py-1 text-xs font-bold text-[#071C2B] dark:text-white"
                                    >
                                      <option value={0}>—</option>
                                      {[1, 2, 3, 4, 5].map((n) => (
                                        <option key={n} value={n}>{n}/5</option>
                                      ))}
                                    </select>
                                  </label>
                                ))}
                              </div>

                              <textarea
                                value={draft.note}
                                onChange={(e) =>
                                  setFbDraft((prev) => ({ ...prev, [key]: { ...draft, note: e.target.value } }))
                                }
                                placeholder={t.note}
                                maxLength={600}
                                rows={2}
                                className="w-full rounded-xl border border-[#064E42]/15 bg-[#F8F6EF] dark:bg-[#041B18] px-2.5 py-1.5 text-xs text-[#071C2B] dark:text-white"
                              />
                              <textarea
                                value={draft.suggestions}
                                onChange={(e) =>
                                  setFbDraft((prev) => ({ ...prev, [key]: { ...draft, suggestions: e.target.value } }))
                                }
                                placeholder={t.suggestionsPh}
                                maxLength={600}
                                rows={2}
                                className="w-full rounded-xl border border-[#064E42]/15 bg-[#F8F6EF] dark:bg-[#041B18] px-2.5 py-1.5 text-xs text-[#071C2B] dark:text-white"
                              />
                              <button
                                type="button"
                                onClick={() => void saveFeedback(room.id, st.userId, draft)}
                                className="w-full rounded-full bg-[#064E42] py-2 text-xs font-extrabold text-white"
                              >
                                {t.save}
                              </button>
                            </div>
                          );
                        })
                    )}
                  </div>
                ))}
                {(classRooms[c.id] || []).length === 0 ? (
                  <p className="text-[11px] text-[#77817E]">{t.noHistory}</p>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    );
  };

  return (
    <div className="overflow-hidden rounded-[28px] bg-[#071C2B] shadow-2xl border border-[#3EF2DF]/15">
      {/* Dark Emerald Header matching IMG_a457c1bb */}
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
            <h2 className="text-lg font-extrabold tracking-tight">{t.title}</h2>
            <p className="text-[11px] text-white/70">{t.subtitle}</p>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => void load()}
              className="grid h-9 w-9 place-items-center rounded-full bg-white/10 text-white hover:bg-white/20"
              aria-label="refresh"
            >
              <RefreshCw className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setCreating((v) => !v)}
              className="inline-flex h-9 items-center gap-1 rounded-full bg-gradient-to-r from-[#F3CF68] to-[#E5B94F] px-3 text-xs font-extrabold text-[#041B18]"
            >
              <Plus className="h-3.5 w-3.5" /> {t.createClass}
            </button>
          </div>
        </div>
      </div>

      {/* Main Content Sheet */}
      <div className="-mt-3 rounded-t-[28px] bg-[#F8F6EF] dark:bg-[#041B18] px-4 pt-4 pb-6 space-y-4">
        {error ? (
          <div className="rounded-xl bg-red-50 dark:bg-red-900/25 px-3.5 py-2.5 text-xs font-semibold text-red-700 dark:text-red-300">
            {error}
          </div>
        ) : null}

        {creating ? (
          <div className="rounded-3xl bg-white dark:bg-[#062924] border border-[#E5B94F]/40 p-4 shadow-md space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-extrabold text-[#071C2B] dark:text-white">{t.createClass}</h3>
              <button type="button" onClick={() => setCreating(false)} className="text-[#77817E]">
                <X className="h-4 w-4" />
              </button>
            </div>
            <input
              value={newClass.title}
              onChange={(e) => setNewClass((c) => ({ ...c, title: e.target.value }))}
              placeholder={t.className}
              maxLength={80}
              className="w-full rounded-xl border border-[#064E42]/15 bg-[#F8F6EF] dark:bg-[#041B18] px-3 py-2.5 text-sm text-[#071C2B] dark:text-white"
            />
            <input
              value={newClass.description}
              onChange={(e) => setNewClass((c) => ({ ...c, description: e.target.value }))}
              placeholder={t.desc}
              maxLength={300}
              className="w-full rounded-xl border border-[#064E42]/15 bg-[#F8F6EF] dark:bg-[#041B18] px-3 py-2.5 text-sm text-[#071C2B] dark:text-white"
            />
            <button
              type="button"
              onClick={() => void addClass()}
              disabled={!newClass.title.trim()}
              className="w-full rounded-full bg-[#064E42] py-2.5 text-sm font-extrabold text-white disabled:opacity-50"
            >
              {t.create}
            </button>
          </div>
        ) : null}

        {loading ? (
          <div className="grid place-items-center py-10">
            <Loader2 className="h-7 w-7 animate-spin text-[#E5B94F]" />
          </div>
        ) : (
          <>
            {teaching.length > 0 ? <div className="space-y-4">{teaching.map((c) => renderClassCard(c, true))}</div> : null}
            {attending.length > 0 ? <div className="space-y-4">{attending.map((c) => renderClassCard(c, false))}</div> : null}

            {teaching.length === 0 && attending.length === 0 ? (
              <div className="rounded-3xl bg-white dark:bg-[#062924] border border-[#064E42]/12 p-8 text-center">
                <GraduationCap className="mx-auto mb-3 h-10 w-10 text-[#E5B94F]" />
                <p className="text-sm font-semibold text-[#77817E] dark:text-[#A9C9C3]">{t.empty}</p>
              </div>
            ) : null}

            {/* Student Feedback History (§12) */}
            {feedback.length > 0 ? (
              <div className="rounded-3xl bg-white dark:bg-[#062924] border border-[#064E42]/12 p-4 shadow-sm space-y-2.5">
                <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#071C2B] dark:text-white">
                  {t.feedback}
                </h3>
                {feedback.map((f) => {
                  const entries = Object.entries(f.rubric || {}).filter(([, val]) => Number(val) > 0);
                  return (
                    <div
                      key={f.id}
                      className="rounded-2xl bg-[#F8F6EF] dark:bg-[#041B18] border border-[#064E42]/10 p-3 space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-sm font-extrabold text-[#071C2B] dark:text-white">{f.roomTitle}</p>
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[10px] font-extrabold ${
                            f.attended ? 'bg-emerald-500/15 text-emerald-700' : 'bg-red-500/15 text-red-700'
                          }`}
                        >
                          {f.attended ? t.joined : t.absent}
                        </span>
                      </div>
                      <p className="text-[11px] font-semibold text-[#77817E] dark:text-[#A9C9C3]">
                        {f.teacher}
                        {f.durationMinutes ? ` · ${f.durationMinutes} ${t.min}` : ''}
                      </p>
                      {entries.length > 0 ? (
                        <div className="flex flex-wrap gap-1.5 pt-1">
                          {entries.map(([k, val]) => (
                            <span
                              key={k}
                              className="rounded-full bg-white dark:bg-[#062924] border border-[#064E42]/10 px-2 py-0.5 text-[10px] font-bold text-[#064E42] dark:text-[#3EF2DF]"
                            >
                              {k}: {val}/5
                            </span>
                          ))}
                        </div>
                      ) : null}
                      {f.note ? (
                        <p className="text-xs text-[#071C2B] dark:text-[#E8F3F0]">{f.note}</p>
                      ) : null}
                      {f.suggestions ? (
                        <p className="text-xs italic text-[#064E42] dark:text-[#F3CF68]">
                          {t.suggestionsLbl}: {f.suggestions}
                        </p>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            ) : null}

            {/* Real Speaking Activity & Progress Summary (§14) */}
            <div className="rounded-3xl bg-white dark:bg-[#062924] border border-[#064E42]/12 p-4 shadow-sm">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h3 className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-[#071C2B] dark:text-white">
                  <Users className="h-4 w-4 text-[#E5B94F]" /> {t.history}
                </h3>
                {history ? (
                  <span className="text-[11px] font-bold text-[#064E42] dark:text-[#3EF2DF]">
                    {history.totalSessions} {t.total} · {history.totalMinutes} {t.totalMin} · {history.roomsAttended} {t.roomsCount}
                  </span>
                ) : null}
              </div>

              {!history || history.sessions.length === 0 ? (
                <p className="text-xs text-[#77817E] dark:text-[#A9C9C3]">{t.noHistory}</p>
              ) : (
                <div className="max-h-56 space-y-1.5 overflow-y-auto">
                  {history.sessions.map((h) => (
                    <div
                      key={`${h.roomId}-${h.joinedAt}`}
                      className="flex items-center justify-between gap-2 rounded-xl bg-[#F8F6EF] dark:bg-[#041B18] px-3 py-2 text-xs"
                    >
                      <span className="min-w-0 truncate font-bold text-[#071C2B] dark:text-white">{h.title}</span>
                      <span className="shrink-0 text-[#77817E] dark:text-[#A9C9C3]">
                        {h.durationMinutes !== null ? `${h.durationMinutes} ${t.min}` : '—'} · {h.role}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </>
        )}
      </div>

      {/* Class Roster Modal */}
      {rosterModal ? (
        <div className="fixed inset-0 z-[90] flex items-end justify-center bg-black/55 sm:items-center" onClick={() => setRosterModal(null)}>
          <div
            className="w-full max-w-md rounded-t-[28px] sm:rounded-[28px] bg-white dark:bg-[#062924] p-5 pb-7 shadow-2xl space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-extrabold text-[#071C2B] dark:text-white">
                {t.rosterTitle} — {rosterModal.title}
              </h3>
              <button type="button" onClick={() => setRosterModal(null)} className="text-[#77817E]">
                <X className="h-5 w-5" />
              </button>
            </div>
            {rosterModal.students.length === 0 ? (
              <p className="py-4 text-center text-xs text-[#77817E]">{t.noStudents}</p>
            ) : (
              <div className="max-h-72 space-y-2 overflow-y-auto">
                {rosterModal.students.map((st) => (
                  <div
                    key={st.userId}
                    className="flex items-center gap-2.5 rounded-2xl bg-[#F8F6EF] dark:bg-[#041B18] px-3 py-2"
                  >
                    <img
                      src={usernameAvatarUrl(st.username, st.avatarV)}
                      alt={st.displayName}
                      className="h-9 w-9 rounded-full object-cover bg-[#064E42]"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-extrabold text-[#071C2B] dark:text-white">{st.displayName}</p>
                      <p className="text-[10px] text-[#77817E]">
                        @{st.username} {st.germanLevel ? `· ${st.germanLevel}` : ''}
                      </p>
                    </div>
                    {rosterModal.isTeacher ? (
                      <button
                        type="button"
                        onClick={() => void handleRemoveRosterStudent(rosterModal.classId, st.userId)}
                        className="rounded-lg p-1.5 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40"
                        aria-label={t.remove}
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    ) : null}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
};
