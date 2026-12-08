// DeutschFlow — Super Admin panel (لوحة مالك المنصة).
// Rendered ONLY inside the session whose username matches the environment's
// SUPER_ADMIN_USERNAMES (or carrying the owner's admin token). Three tabs:
//   • الرسائل والاقتراحات — every private thread, with the sender's account,
//     read + reply (the answer reaches that user alone), delete.
//   • المستخدمون — count, country/level breakdown with percentages, account
//     directory, permanent deletion of violating accounts.
//   • الإشعارات العامة — publish announcements, read users' private answers,
//     answer any of them, delete notices.
import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCheck,
  Flag,
  Inbox,
  Loader2,
  Megaphone,
  MessageSquare,
  Send,
  ShieldCheck,
  Trash2,
  Users,
} from 'lucide-react';
import {
  supportApi,
  type AdminStats,
  type AdminThread,
  type GeneralNoticeView,
} from '../../services/supportApi';
import type { UILanguage } from '../../types/media';

type Tab = 'messages' | 'users' | 'notices';

function fmtAt(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleDateString('ar-EG', { day: 'numeric', month: 'short' }) +
    ' · ' + d.toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' });
}

export function SuperAdminPanel({ lang, denied }: { lang: UILanguage; denied?: boolean }) {
  const [tab, setTab] = useState<Tab>('messages');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [threads, setThreads] = useState<AdminThread[]>([]);
  const [notices, setNotices] = useState<GeneralNoticeView[]>([]);
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [openThread, setOpenThread] = useState<string | null>(null);
  const [replyDraft, setReplyDraft] = useState<Record<string, string>>({});
  const [noticeDraft, setNoticeDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [flash, setFlash] = useState('');
  const [confirmDelete, setConfirmDelete] = useState<{ userId: string; username: string } | null>(null);

  const load = () => {
    setLoading(true);
    setError('');
    void supportApi
      .adminOverview()
      .then((r) => {
        setThreads(r.threads);
        setNotices(r.notices);
        setStats(r.stats);
      })
      .catch((e) => setError(e instanceof Error ? e.message : 'تعذر تحميل البيانات.'))
      .finally(() => setLoading(false));
  };

  useEffect(load, []);

  const act = async (fn: () => Promise<unknown>, okMsg?: string) => {
    setBusy(true);
    setError('');
    try {
      await fn();
      if (okMsg) setFlash(okMsg);
      load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'فشل الإجراء.');
    } finally {
      setBusy(false);
    }
  };

  if (denied) {
    return (
      <div className="rounded-3xl bg-white dark:bg-[#07302B] border border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 p-6 text-center">
        <AlertTriangle className="w-7 h-7 text-red-400 mx-auto mb-2" />
        <p className="text-[13.5px] font-bold text-[#093D38] dark:text-white">غير مصرح</p>
        <p className="text-[12px] text-[#52615D] dark:text-[#A9C9C3] mt-1">
          هذه اللوحة مخصصة لمالك المنصة حصرياً.
        </p>
      </div>
    );
  }

  const suggestionCount = threads.filter((t) => t.kind === 'suggestion').length;
  const openCount = threads.filter((t) => t.status === 'open').length;

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="rounded-3xl bg-gradient-to-br from-[#0A463E] to-[#041B18] border border-[#E8C35A]/35 p-4 sm:p-5">
        <div className="flex items-center gap-3">
          <span className="w-11 h-11 rounded-2xl bg-gradient-to-br from-[#F3CF68] to-[#C8962E] flex items-center justify-center shrink-0">
            <ShieldCheck className="w-6 h-6 text-[#041B18]" />
          </span>
          <div className="min-w-0">
            <h1 className="text-base sm:text-lg font-bold text-white">لوحة مالك المنصة</h1>
            <p className="text-[11.5px] text-[#CFE5E0]">
              صلاحيات كاملة: قراءة الاقتراحات والرد السري، إدارة المستخدمين، الإشعارات العامة — بصفة حصرية
            </p>
          </div>
        </div>
        <div className="grid grid-cols-3 gap-2 mt-3.5">
          {[
            { label: 'رسائل واقتراحات', value: threads.length, icon: MessageSquare },
            { label: 'بانتظار الرد', value: openCount, icon: Inbox },
            { label: 'مستخدمون', value: stats?.total ?? '—', icon: Users },
          ].map((s) => (
            <div key={s.label} className="rounded-2xl bg-black/25 border border-white/10 px-3 py-2.5">
              <s.icon className="w-4 h-4 text-[#E8C35A] mb-1" />
              <div className="text-lg font-bold text-white leading-none">{s.value}</div>
              <div className="text-[10.5px] text-[#A9C9C3] mt-1">{s.label}</div>
            </div>
          ))}
        </div>
      </div>

      {/* Tabs */}
      <div className="flex gap-1.5 overflow-x-auto">
        {(
          [
            { id: 'messages', label: `الرسائل (${suggestionCount})`, icon: MessageSquare },
            { id: 'users', label: 'المستخدمون', icon: Users },
            { id: 'notices', label: `الإشعارات العامة (${notices.length})`, icon: Megaphone },
          ] as Array<{ id: Tab; label: string; icon: typeof MessageSquare }>
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`px-3.5 py-2 rounded-2xl text-[12.5px] font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${
              tab === t.id
                ? 'bg-[#093D38] text-white dark:bg-[#E8C35A] dark:text-[#041B18]'
                : 'bg-white dark:bg-[#08302B] text-[#33453F] dark:text-[#CFE5E0] border border-[#0D4A42]/12 dark:border-[#3EF2DF]/25'
            }`}
          >
            <t.icon className="w-4 h-4" />
            {t.label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-10 text-[#52615D] dark:text-[#A9C9C3]">
          <Loader2 className="w-5 h-5 animate-spin" />
        </div>
      ) : (
        <>
          {error && (
            <p className="rounded-xl bg-red-500/10 border border-red-400/30 px-3 py-2 text-[12px] text-red-500">
              {error}
            </p>
          )}
          {flash && !error && (
            <p className="rounded-xl bg-emerald-500/10 border border-emerald-400/30 px-3 py-2 text-[12px] text-emerald-600 dark:text-emerald-400">
              {flash}
            </p>
          )}

          {/* ===== MESSAGES TAB ===== */}
          {tab === 'messages' && (
            <div className="space-y-2.5">
              {threads.length === 0 && (
                <p className="text-center text-[12.5px] text-[#52615D] dark:text-[#A9C9C3] py-8">
                  لا توجد رسائل أو اقتراحات بعد.
                </p>
              )}
              {threads.map((t) => (
                <div
                  key={t.id}
                  className="rounded-2xl bg-white dark:bg-[#07302B] border border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 overflow-hidden"
                >
                  <button
                    type="button"
                    onClick={() => setOpenThread(openThread === t.id ? null : t.id)}
                    className="w-full px-3.5 py-3 flex items-center gap-2.5 text-start cursor-pointer hover:bg-[#0D4A42]/5 dark:hover:bg-[#3EF2DF]/5"
                  >
                    <span
                      className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 text-[11px] font-bold ${
                        t.kind === 'suggestion'
                          ? 'bg-[#093D38] text-[#E8C35A] dark:bg-[#0B463F]'
                          : 'bg-[#E8C35A]/20 text-[#B8821D] dark:text-[#E8C35A]'
                      }`}
                    >
                      {t.kind === 'suggestion' ? 'اقتراح' : 'إشعار'}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-[12.5px] font-bold text-[#093D38] dark:text-white truncate">
                          {t.displayName}
                        </span>
                        <span className="text-[10.5px] text-[#52615D] dark:text-[#A9C9C3]">
                          @{t.username}
                        </span>
                        {t.status === 'answered' && (
                          <span className="px-1.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 text-[9.5px] font-bold">
                            تم الرد
                          </span>
                        )}
                        {t.status === 'open' && (
                          <span className="px-1.5 py-0.5 rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-400 text-[9.5px] font-bold">
                            جديد
                          </span>
                        )}
                      </span>
                      <span className="block text-[11.5px] text-[#52615D] dark:text-[#A9C9C3] truncate mt-0.5">
                        {t.subject} — {t.messages[t.messages.length - 1]?.text.slice(0, 70)}
                      </span>
                    </span>
                    <span className="text-[9.5px] text-[#52615D]/70 dark:text-[#A9C9C3]/70 shrink-0">
                      {fmtAt(t.updatedAt)}
                    </span>
                  </button>

                  {openThread === t.id && (
                    <div className="px-3.5 pb-3.5 space-y-2 border-t border-[#0D4A42]/10 dark:border-[#3EF2DF]/12 pt-3">
                      {t.messages.map((m) => (
                        <div
                          key={m.id}
                          className={`rounded-xl px-3 py-2 text-[12px] leading-relaxed max-w-[88%] ${
                            m.from === 'admin'
                              ? 'ms-auto bg-[#E8C35A]/12 border border-[#C8962E]/35 text-[#33453F] dark:text-[#F2E8C9]'
                              : 'me-auto bg-[#F4F1E8] dark:bg-[#052522] text-[#33453F] dark:text-[#CFE5E0]'
                          }`}
                        >
                          <span className="text-[10px] font-bold text-[#52615D] dark:text-[#A9C9C3] block mb-0.5">
                            {m.from === 'admin' ? 'ردّي (المالك)' : `${t.displayName} (@${t.username})`} · {fmtAt(m.at)}
                          </span>
                          {m.text}
                        </div>
                      ))}
                      <div className="flex gap-1.5 pt-1">
                        <input
                          value={replyDraft[t.id] || ''}
                          onChange={(e) => setReplyDraft((p) => ({ ...p, [t.id]: e.target.value }))}
                          placeholder="رد سري — يصل للمستخدم وحده…"
                          className="flex-1 rounded-xl bg-[#F4F1E8] dark:bg-[#052522] border border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 px-3 py-2 text-[12px] text-[#093D38] dark:text-white outline-none focus:border-[#C8962E]"
                        />
                        <button
                          type="button"
                          disabled={busy || !(replyDraft[t.id] || '').trim()}
                          onClick={() =>
                            void act(async () => {
                              await supportApi.adminReply(t.id, (replyDraft[t.id] || '').trim());
                              setReplyDraft((p) => ({ ...p, [t.id]: '' }));
                              setOpenThread(t.id);
                            }, 'وصل الرد للمستخدم بشكل خاص ✓')
                          }
                          className="px-3.5 rounded-xl bg-gradient-to-br from-[#F3CF68] to-[#C8962E] text-[#041B18] disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                          aria-label="إرسال الرد"
                        >
                          <Send className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => {
                            if (window.confirm('حذف هذه المحادثة نهائياً؟')) {
                              void act(() => supportApi.adminDeleteThread(t.id), 'حُذفت المحادثة.');
                            }
                          }}
                          className="px-3 rounded-xl bg-red-500/12 border border-red-400/30 text-red-500 disabled:opacity-40 cursor-pointer"
                          aria-label="حذف المحادثة"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          {/* ===== USERS TAB ===== */}
          {tab === 'users' && (
            <div className="space-y-3">
              {stats && (
                <>
                  <div className="grid grid-cols-2 gap-2.5">
                    <div className="rounded-2xl bg-white dark:bg-[#07302B] border border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 p-3.5">
                      <div className="text-[10.5px] text-[#52615D] dark:text-[#A9C9C3] mb-1">نسبة المستخدمين لكل دولة</div>
                      <div className="space-y-1.5">
                        {stats.byCountry.slice(0, 6).map((c) => (
                          <div key={c.key} className="flex items-center gap-2">
                            <span className="text-[11px] font-semibold text-[#093D38] dark:text-white w-16 truncate">
                              {c.key}
                            </span>
                            <span className="flex-1 h-2 rounded-full bg-[#0D4A42]/10 dark:bg-[#3EF2DF]/12 overflow-hidden">
                              <span
                                className="block h-full rounded-full bg-gradient-to-r from-[#F3CF68] to-[#C8962E]"
                                style={{ width: `${Math.max(4, Math.min(100, c.pct))}%` }}
                              />
                            </span>
                            <span className="text-[10.5px] text-[#52615D] dark:text-[#A9C9C3] w-11 text-end">
                              {c.pct}%
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                    <div className="rounded-2xl bg-white dark:bg-[#07302B] border border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 p-3.5">
                      <div className="text-[10.5px] text-[#52615D] dark:text-[#A9C9C3] mb-1">نسبة كل مستوى لغوي</div>
                      <div className="space-y-1.5">
                        {stats.byLevel.slice(0, 6).map((c) => (
                          <div key={c.key} className="flex items-center gap-2">
                            <span className="text-[11px] font-semibold text-[#093D38] dark:text-white w-16">
                              {c.key}
                            </span>
                            <span className="flex-1 h-2 rounded-full bg-[#0D4A42]/10 dark:bg-[#3EF2DF]/12 overflow-hidden">
                              <span
                                className="block h-full rounded-full bg-gradient-to-r from-[#3EF2DF]/70 to-[#0A8F7F]"
                                style={{ width: `${Math.max(4, Math.min(100, c.pct))}%` }}
                              />
                            </span>
                            <span className="text-[10.5px] text-[#52615D] dark:text-[#A9C9C3] w-11 text-end">
                              {c.pct}%
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div className="rounded-2xl bg-white dark:bg-[#07302B] border border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 overflow-hidden">
                    <div className="px-3.5 py-2.5 border-b border-[#0D4A42]/10 dark:border-[#3EF2DF]/12 flex items-center gap-2">
                      <Users className="w-4 h-4 text-[#E8C35A]" />
                      <span className="text-[12.5px] font-bold text-[#093D38] dark:text-white">
                        حسابات المستخدمين ({stats.total})
                      </span>
                    </div>
                    <div className="divide-y divide-[#0D4A42]/8 dark:divide-[#3EF2DF]/10 max-h-[420px] overflow-y-auto">
                      {stats.users.map((u) => (
                        <div key={u.userId} className="px-3.5 py-2.5 flex items-center gap-2.5">
                          <span className="min-w-0 flex-1">
                            <span className="flex items-center gap-1.5 flex-wrap">
                              <span className="text-[12.5px] font-bold text-[#093D38] dark:text-white">
                                {u.displayName}
                              </span>
                              <span className="text-[10.5px] text-[#52615D] dark:text-[#A9C9C3]">@{u.username}</span>
                              {u.username === 'zeadmorud2030' && (
                                <span className="px-1.5 py-0.5 rounded-full bg-[#E8C35A]/20 text-[#B8821D] dark:text-[#E8C35A] text-[9px] font-bold">
                                  المالك
                                </span>
                              )}
                            </span>
                            <span className="block text-[10.5px] text-[#52615D] dark:text-[#A9C9C3] mt-0.5">
                              {u.country || '—'} · {u.germanLevel || '—'} · {u.totalXp} XP · سلسلة {u.streak} · منذ{' '}
                              {new Date(u.createdAt).toLocaleDateString('ar-EG', { day: 'numeric', month: 'short' })}
                            </span>
                          </span>
                          {u.username !== 'zeadmorud2030' && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => setConfirmDelete({ userId: u.userId, username: u.username })}
                              className="px-2.5 py-1.5 rounded-xl bg-red-500/10 border border-red-400/30 text-red-500 text-[10.5px] font-bold disabled:opacity-40 cursor-pointer shrink-0 inline-flex items-center gap-1"
                            >
                              <Flag className="w-3 h-3" />
                              حذف نهائي
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                </>
              )}
            </div>
          )}

          {/* ===== NOTICES TAB ===== */}
          {tab === 'notices' && (
            <div className="space-y-3">
              <div className="rounded-2xl bg-white dark:bg-[#07302B] border border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 p-3.5 space-y-2.5">
                <div className="flex items-center gap-2">
                  <Megaphone className="w-4 h-4 text-[#E8C35A]" />
                  <h3 className="text-[13px] font-bold text-[#093D38] dark:text-white">
                    نشر إشعار عام لكل المستخدمين
                  </h3>
                </div>
                <textarea
                  value={noticeDraft}
                  onChange={(e) => setNoticeDraft(e.target.value)}
                  rows={3}
                  placeholder="اكتب نص الإشعار الذي سيراه كل مستخدم داخل القائمة الجانبية…"
                  className="w-full rounded-xl bg-[#F4F1E8] dark:bg-[#052522] border border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 px-3 py-2 text-[12.5px] leading-relaxed text-[#093D38] dark:text-white outline-none focus:border-[#C8962E] resize-y"
                />
                <button
                  type="button"
                  disabled={busy || !noticeDraft.trim()}
                  onClick={() =>
                    void act(async () => {
                      await supportApi.adminCreateNotice(noticeDraft.trim());
                      setNoticeDraft('');
                    }, 'نُشر الإشعار — ظهر لكل المستخدمين ✓')
                  }
                  className="w-full py-2 rounded-xl bg-gradient-to-br from-[#F3CF68] to-[#C8962E] text-[#041B18] text-[12.5px] font-bold disabled:opacity-45 cursor-pointer disabled:cursor-not-allowed inline-flex items-center justify-center gap-1.5"
                >
                  <CheckCheck className="w-4 h-4" />
                  نشر الإشعار الآن
                </button>
              </div>

              {notices.length === 0 && (
                <p className="text-center text-[12.5px] text-[#52615D] dark:text-[#A9C9C3] py-6">
                  لم تُنشر إشعارات بعد.
                </p>
              )}

              {notices.map((n) => (
                <div
                  key={n.id}
                  className="rounded-2xl bg-white dark:bg-[#07302B] border border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 p-3.5 space-y-2.5"
                >
                  <div className="flex items-start gap-2">
                    <span className="w-7 h-7 rounded-xl bg-[#093D38] dark:bg-[#0B463F] flex items-center justify-center shrink-0">
                      <Megaphone className="w-3.5 h-3.5 text-[#E8C35A]" />
                    </span>
                    <p className="text-[12.5px] leading-relaxed text-[#093D38] dark:text-white flex-1 whitespace-pre-wrap">
                      {n.text}
                    </p>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        if (window.confirm('حذف هذا الإشعار من كل المستخدمين؟')) {
                          void act(() => supportApi.adminDeleteNotice(n.id), 'حُذف الإشعار.');
                        }
                      }}
                      className="text-red-400 hover:text-red-500 cursor-pointer disabled:opacity-40 shrink-0"
                      aria-label="حذف الإشعار"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                  <span className="block text-[9.5px] text-[#52615D]/70 dark:text-[#A9C9C3]/70 ps-9">
                    نُشر {fmtAt(n.createdAt)} · ردود خاصة: {n.replies?.length || 0}
                  </span>

                  {/* Private replies from users + owner's answer per reply */}
                  {(n.replies || []).map((r) => (
                    <div key={r.id} className="ps-9 space-y-1.5 border-s border-[#C8962E]/30 ms-3">
                      <div className="rounded-xl bg-[#F4F1E8] dark:bg-[#052522] px-3 py-2 text-[12px] leading-relaxed text-[#33453F] dark:text-[#CFE5E0]">
                        <span className="text-[10px] font-bold text-[#52615D] dark:text-[#A9C9C3] block mb-0.5">
                          {r.displayName} (@{r.username}) · {fmtAt(r.messages[0]?.at || r.createdAt)}
                        </span>
                        {r.messages.filter((m) => m.from === 'user').map((m) => (
                          <span key={m.id} className="block">
                            {m.text}
                          </span>
                        ))}
                      </div>
                      {r.messages
                        .filter((m) => m.from === 'admin')
                        .map((m) => (
                          <div
                            key={m.id}
                            className="rounded-xl bg-[#E8C35A]/12 border border-[#C8962E]/35 px-3 py-2 text-[12px] leading-relaxed text-[#33453F] dark:text-[#F2E8C9]"
                          >
                            <span className="text-[10px] font-bold text-[#52615D] dark:text-[#A9C9C3] block mb-0.5">
                              ردّي · {fmtAt(m.at)}
                            </span>
                            {m.text}
                          </div>
                        ))}
                      <div className="flex gap-1.5">
                        <input
                          value={replyDraft[r.id] || ''}
                          onChange={(e) => setReplyDraft((p) => ({ ...p, [r.id]: e.target.value }))}
                          placeholder="رد سري على هذا المستخدم…"
                          className="flex-1 rounded-xl bg-[#F4F1E8] dark:bg-[#052522] border border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 px-3 py-1.5 text-[12px] text-[#093D38] dark:text-white outline-none focus:border-[#C8962E]"
                        />
                        <button
                          type="button"
                          disabled={busy || !(replyDraft[r.id] || '').trim()}
                          onClick={() =>
                            void act(async () => {
                              await supportApi.adminReply(r.id, (replyDraft[r.id] || '').trim());
                              setReplyDraft((p) => ({ ...p, [r.id]: '' }));
                            }, 'وصل الرد للمستخدم بشكل خاص ✓')
                          }
                          className="px-3 rounded-xl bg-[#093D38] dark:bg-[#0B463F] text-[#E8C35A] disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                          aria-label="إرسال رد سري"
                        >
                          <Send className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              ))}
            </div>
          )}
        </>
      )}

      {/* Permanent delete confirmation */}
      {confirmDelete && (
        <div
          className="fixed inset-0 z-[75] bg-black/55 backdrop-blur-sm flex items-center justify-center p-4"
          role="presentation"
        >
          <div
            className="w-full max-w-sm rounded-3xl bg-[#F7F3EA] dark:bg-[#041D1A] border border-red-400/35 p-4.5 space-y-3"
            role="dialog"
            aria-modal="true"
          >
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-5 h-5 text-red-500" />
              <h3 className="text-[14px] font-bold text-[#093D38] dark:text-white">حذف نهائي للحساب</h3>
            </div>
            <p className="text-[12.5px] leading-relaxed text-[#33453F] dark:text-[#B9D7D1]">
              سيُحذف حساب <b>@{confirmDelete.username}</b> نهائياً من المنصة: ملفه وبياناته التعلمية وجلساته —
              ولن يستطيع الدخول مجدداً، وسيظهر له إشعار أن الحساب حُذف من قبل الإدارة. لا يمكن التراجع.
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setConfirmDelete(null)}
                className="flex-1 py-2 rounded-xl bg-white dark:bg-[#08302B] border border-[#0D4A42]/15 dark:border-[#3EF2DF]/28 text-[12.5px] font-bold text-[#093D38] dark:text-white cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void act(async () => {
                    const r = await supportApi.adminDeleteUser(confirmDelete.userId);
                    setConfirmDelete(null);
                    setFlash(`حُذف الحساب @${r.username} نهائياً — منعت جلساته ومدخوله.`);
                  })
                }
                className="flex-1 py-2 rounded-xl bg-red-600 text-white text-[12.5px] font-bold disabled:opacity-50 cursor-pointer"
              >
                تأكيد الحذف النهائي
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
