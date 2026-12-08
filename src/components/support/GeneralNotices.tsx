// DeutschFlow — general platform notices for users (إشعارات المنصة).
// The owner publishes announcements; every user sees them and may answer
// PRIVATELY — answers land only in the owner's inbox.
import { useEffect, useState } from 'react';
import { Megaphone, Send } from 'lucide-react';
import { supportApi, type GeneralNoticeView, type SupportThread } from '../../services/supportApi';

function fmtAt(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleDateString('ar-EG', { day: 'numeric', month: 'short' }) +
    ' · ' + d.toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' });
}

export function GeneralNotices() {
  const [notices, setNotices] = useState<GeneralNoticeView[]>([]);
  const [myThreads, setMyThreads] = useState<SupportThread[]>([]);
  const [replies, setReplies] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = () => {
    void supportApi
      .listNotices()
      .then((r) => setNotices(r.notices))
      .catch((e) => setError(e instanceof Error ? e.message : 'تعذر تحميل الإشعارات.'));
    void supportApi
      .listMyThreads()
      .then((r) => setMyThreads(r.threads.filter((t) => t.kind === 'notice-reply')))
      .catch(() => undefined);
  };

  useEffect(load, []);

  const adminMsgFor = (noticeId: string): SupportThread | null =>
    myThreads.find((t) => t.noticeId === noticeId) || null;

  const send = async (noticeId: string) => {
    const t = (replies[noticeId] || '').trim();
    if (!t || busy) return;
    setBusy(true);
    setError('');
    try {
      await supportApi.createThread({ kind: 'notice-reply', noticeId, text: t });
      setReplies((p) => ({ ...p, [noticeId]: '' }));
      load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تعذر إرسال الرد.');
    } finally {
      setBusy(false);
    }
  };

  if (notices.length === 0) {
    return (
      <div className="rounded-2xl bg-white dark:bg-[#07302B] border border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 p-4 text-center">
        <Megaphone className="w-6 h-6 text-[#E8C35A] mx-auto mb-2" />
        <p className="text-[12.5px] text-[#52615D] dark:text-[#A9C9C3]">
          لا توجد إشعارات عامة من الإدارة حالياً.
        </p>
        {error && <p className="text-[11px] text-red-500 mt-1">{error}</p>}
      </div>
    );
  }

  return (
    <div className="space-y-2.5">
      {error && <p className="text-[11.5px] text-red-500 px-1">{error}</p>}
      {notices.map((n) => {
        const thread = adminMsgFor(n.id);
        return (
          <div
            key={n.id}
            className="rounded-2xl bg-white dark:bg-[#07302B] border border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 p-3.5 space-y-2.5"
          >
            <div className="flex items-start gap-2">
              <span className="w-7 h-7 rounded-xl bg-[#093D38] dark:bg-[#0B463F] flex items-center justify-center shrink-0 mt-0.5">
                <Megaphone className="w-3.5 h-3.5 text-[#E8C35A]" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-[10px] font-bold text-[#B8821D] dark:text-[#E8C35A]">
                    إشعار من إدارة المنصة
                  </span>
                  <span className="text-[9.5px] text-[#52615D]/80 dark:text-[#A9C9C3]/80">
                    {fmtAt(n.createdAt)}
                  </span>
                </div>
                <p className="text-[12.5px] leading-relaxed text-[#093D38] dark:text-white mt-0.5 whitespace-pre-wrap">
                  {n.text}
                </p>
              </div>
            </div>

            {/* The user's own private answer + the owner's private response */}
            {thread && (
              <div className="space-y-1.5 ps-9">
                {thread.messages.map((m) => (
                  <div
                    key={m.id}
                    className={`rounded-xl px-3 py-2 text-[12px] leading-relaxed ${
                      m.from === 'admin'
                        ? 'bg-[#E8C35A]/12 border border-[#C8962E]/35 text-[#33453F] dark:text-[#F2E8C9]'
                        : 'bg-[#F4F1E8] dark:bg-[#052522] text-[#33453F] dark:text-[#CFE5E0]'
                    }`}
                  >
                    <span className="text-[10px] font-bold text-[#52615D] dark:text-[#A9C9C3] block mb-0.5">
                      {m.from === 'admin' ? 'إدارة المنصة (خاص)' : 'ردّي الخاص'}
                    </span>
                    {m.text}
                  </div>
                ))}
              </div>
            )}

            {/* Private answer composer */}
            <div className="flex gap-1.5 ps-9">
              <input
                value={replies[n.id] || ''}
                onChange={(e) => setReplies((p) => ({ ...p, [n.id]: e.target.value }))}
                placeholder="ردّ سري على الإدارة…"
                className="flex-1 rounded-xl bg-[#F4F1E8] dark:bg-[#052522] border border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 px-3 py-1.5 text-[12px] text-[#093D38] dark:text-white outline-none focus:border-[#C8962E]"
              />
              <button
                type="button"
                onClick={() => void send(n.id)}
                disabled={busy || !(replies[n.id] || '').trim()}
                className="px-3 rounded-xl bg-[#093D38] dark:bg-[#0B463F] text-[#E8C35A] disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                aria-label="إرسال رد سري"
              >
                <Send className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
