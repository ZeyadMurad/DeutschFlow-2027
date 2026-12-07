// DeutschFlow — Suggestions & private support threads (الاقتراحات).
// The user writes a suggestion → it lands privately in the owner's inbox;
// the owner's answer comes back into the SAME private thread. Nobody else
// can ever see it.
import { useEffect, useRef, useState } from 'react';
import { MessageSquarePlus, Send, ShieldCheck } from 'lucide-react';
import { supportApi, type SupportThread } from '../../services/supportApi';

const CATEGORIES = [
  { id: 'feature', label: 'ميزة جديدة' },
  { id: 'content', label: 'محتوى' },
  { id: 'design', label: 'تصميم' },
  { id: 'bug', label: 'مشكلة تقنية' },
];

function fmtAt(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleDateString('ar-EG', { day: 'numeric', month: 'short' }) +
    ' · ' + d.toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' });
}

export function SupportSuggestions() {
  const [category, setCategory] = useState('feature');
  const [subject, setSubject] = useState('');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sentOnce, setSentOnce] = useState(false);
  const [threads, setThreads] = useState<SupportThread[]>([]);
  const [replies, setReplies] = useState<Record<string, string>>({});
  const [openThread, setOpenThread] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  const load = () => {
    void supportApi
      .listMyThreads()
      .then((r) => setThreads(r.threads.filter((t) => t.kind === 'suggestion')))
      .catch(() => undefined);
  };

  useEffect(load, []);

  const submit = async () => {
    if (!text.trim() || busy) return;
    setBusy(true);
    setError('');
    try {
      await supportApi.createThread({
        kind: 'suggestion',
        category,
        subject: subject.trim() || undefined,
        text: text.trim(),
      });
      setText('');
      setSubject('');
      setSentOnce(true);
      load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تعذر الإرسال.');
    } finally {
      setBusy(false);
    }
  };

  const reply = async (threadId: string) => {
    const t = (replies[threadId] || '').trim();
    if (!t) return;
    try {
      await supportApi.sendThreadMessage(threadId, t);
      setReplies((p) => ({ ...p, [threadId]: '' }));
      load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تعذر إرسال الرد.');
    }
  };

  return (
    <div className="space-y-3">
      {/* New suggestion form */}
      <div className="rounded-2xl bg-white dark:bg-[#07302B] border border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 p-3.5 space-y-2.5">
        <div className="flex items-center gap-2">
          <MessageSquarePlus className="w-[18px] h-[18px] text-[#E8C35A]" />
          <h3 className="text-[13px] font-bold text-[#093D38] dark:text-white">أرسل اقتراحاً إلى مالك المنصة</h3>
        </div>
        <p className="text-[11.5px] text-[#52615D] dark:text-[#A9C9C3] leading-relaxed">
          يصل اقتراحك سرّياً ومباشرة إلى صندوق مالك المنصة (zeadmorud2030@gmail.com) — وستصلك الإجابة هنا في نفس المحادثة، ولا يرى أحداً غيركما هذا الحوار.
        </p>
        <div className="flex flex-wrap gap-1.5">
          {CATEGORIES.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => setCategory(c.id)}
              className={`px-2.5 py-1 rounded-full text-[11px] font-semibold cursor-pointer transition-colors ${
                category === c.id
                  ? 'bg-[#093D38] text-white dark:bg-[#E8C35A] dark:text-[#041B18]'
                  : 'bg-[#0D4A42]/8 text-[#33453F] dark:bg-[#3EF2DF]/10 dark:text-[#CFE5E0]'
              }`}
            >
              {c.label}
            </button>
          ))}
        </div>
        <input
          value={subject}
          onChange={(e) => setSubject(e.target.value)}
          placeholder="عنوان قصير (اختياري)"
          className="w-full rounded-xl bg-[#F4F1E8] dark:bg-[#052522] border border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 px-3 py-2 text-[12.5px] text-[#093D38] dark:text-white outline-none focus:border-[#C8962E]"
        />
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={4}
          placeholder="اكتب اقتراحك أو ملاحظتك بالتفصيل…"
          className="w-full rounded-xl bg-[#F4F1E8] dark:bg-[#052522] border border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 px-3 py-2 text-[12.5px] leading-relaxed text-[#093D38] dark:text-white outline-none focus:border-[#C8962E] resize-y"
        />
        {error && <p className="text-[11.5px] text-red-500">{error}</p>}
        {sentOnce && !error && (
          <p className="text-[11.5px] text-emerald-600 dark:text-emerald-400">
            وصل اقتراحك إلى إدارة المنصة بنجاح ✓ — ستظهر الإجابة أدناه عند ورودها.
          </p>
        )}
        <button
          type="button"
          onClick={() => void submit()}
          disabled={busy || !text.trim()}
          className="w-full py-2 rounded-xl bg-gradient-to-br from-[#F3CF68] to-[#C8962E] text-[#041B18] text-[12.5px] font-bold disabled:opacity-45 cursor-pointer disabled:cursor-not-allowed flex items-center justify-center gap-1.5"
        >
          <Send className="w-3.5 h-3.5" />
          {busy ? '…جارٍ الإرسال' : 'إرسال الاقتراح'}
        </button>
      </div>

      {/* My private threads */}
      {threads.length > 0 && (
        <div className="space-y-2.5" ref={listRef}>
          <h4 className="text-[12px] font-bold text-[#52615D] dark:text-[#A9C9C3] px-1">
            محادثاتي الخاصة مع الإدارة ({threads.length})
          </h4>
          {threads.map((t) => {
            const lastAdmin = [...t.messages].reverse().find((m) => m.from === 'admin');
            return (
              <div
                key={t.id}
                className="rounded-2xl bg-white dark:bg-[#07302B] border border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 overflow-hidden"
              >
                <button
                  type="button"
                  onClick={() => setOpenThread(openThread === t.id ? null : t.id)}
                  className="w-full px-3.5 py-2.5 flex items-center gap-2 text-start cursor-pointer hover:bg-[#0D4A42]/5 dark:hover:bg-[#3EF2DF]/5"
                >
                  <span className="text-[12.5px] font-bold text-[#093D38] dark:text-white flex-1 truncate">
                    {t.subject}
                  </span>
                  {lastAdmin && (
                    <span className="px-1.5 py-0.5 rounded-full bg-[#E8C35A]/20 text-[#B8821D] dark:text-[#E8C35A] text-[10px] font-bold shrink-0">
                      رد الإدارة
                    </span>
                  )}
                  <span className="text-[10px] text-[#52615D] dark:text-[#A9C9C3] shrink-0">
                    {fmtAt(t.updatedAt)}
                  </span>
                </button>
                {openThread === t.id && (
                  <div className="px-3.5 pb-3 space-y-2">
                    {t.messages.map((m) => (
                      <div
                        key={m.id}
                        className={`rounded-xl px-3 py-2 text-[12px] leading-relaxed ${
                          m.from === 'admin'
                            ? 'bg-[#E8C35A]/12 border border-[#C8962E]/35 text-[#33453F] dark:text-[#F2E8C9]'
                            : 'bg-[#F4F1E8] dark:bg-[#052522] text-[#33453F] dark:text-[#CFE5E0]'
                        }`}
                      >
                        <div className="flex items-center gap-1.5 mb-1">
                          {m.from === 'admin' && <ShieldCheck className="w-3 h-3 text-[#C8962E]" />}
                          <span className="text-[10px] font-bold text-[#52615D] dark:text-[#A9C9C3]">
                            {m.from === 'admin' ? 'إدارة المنصة' : 'أنا'}
                          </span>
                          <span className="text-[9.5px] text-[#52615D]/70 dark:text-[#A9C9C3]/70">
                            {fmtAt(m.at)}
                          </span>
                        </div>
                        {m.text}
                      </div>
                    ))}
                    <div className="flex gap-1.5">
                      <input
                        value={replies[t.id] || ''}
                        onChange={(e) => setReplies((p) => ({ ...p, [t.id]: e.target.value }))}
                        placeholder="ردّ على الإدارة…"
                        className="flex-1 rounded-xl bg-[#F4F1E8] dark:bg-[#052522] border border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 px-3 py-1.5 text-[12px] text-[#093D38] dark:text-white outline-none focus:border-[#C8962E]"
                      />
                      <button
                        type="button"
                        onClick={() => void reply(t.id)}
                        disabled={!(replies[t.id] || '').trim()}
                        className="px-3 rounded-xl bg-[#093D38] dark:bg-[#0B463F] text-[#E8C35A] disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                        aria-label="إرسال الرد"
                      >
                        <Send className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
