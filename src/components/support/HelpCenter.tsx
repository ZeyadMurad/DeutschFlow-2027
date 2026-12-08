// DeutschFlow — Help Center (مركز المساعدة). International-style FAQ
// accordion: numbered topics, chevron affordance, keyboard-accessible.
import { useState } from 'react';
import { ChevronDown, ChevronUp, LifeBuoy } from 'lucide-react';
import type { UILanguage } from '../../types/media';

interface QA {
  q: string;
  a: string;
}

const FAQ_AR: QA[] = [
  {
    q: 'كيف أنشئ حساباً وأدخل إلى التطبيق؟',
    a: 'من بوابة الدخول اختر «إنشاء حساب»: اسم مستخدم + بريدك الإلكتروني + الدولة + المستوى + كلمة مرور. بعدها ادخل في أي وقت باسم المستخدم أو البريد الإلكتروني مع كلمة المرور. ولتفعيل الدخول السريع بالبصمة: سجّل الدخول ثم فعّل «تفعيل الدخول بالبصمة» من القائمة الجانبية ☰.',
  },
  {
    q: 'ما مصدر مقاطع الفيديو والأخبار والإذاعات؟',
    a: 'كل المحتوى الإعلامي يُجلب مباشرة من المصادر الرسمية الألمانية: tagesschau24 وARD وZDF heute والمجلات الألمانية والإذاعات العامة. التطبيق لا يستضيف أي ملف — بل يعرض بث المصدر الأصلي مع ترجمة فورية متزامنة مع الكلام المنطوق عبر التفريغ الصوتي.',
  },
  {
    q: 'كيف تعمل الترجمة المتزامنة داخل الفيديو؟',
    a: 'عند تشغيل زر CC يُفرَّغ الصوت تلقائياً وتُستخرج الجمل المنطوقة بطوابع زمنية، ثم تُعرض الجملة المنطوقة في لحظتها مع ترجمتها العربية فوراً. اختر «مزدوج AR+DE» لمشاهدة النصين معاً.',
  },
  {
    q: 'كيف أجمع النقاط XP وأرفع سلسلة التعلم؟',
    a: 'كل نشاط تعليمي — مراجعة بطاقة، مشاهدة خبر بترجمة، استماع لإذاعة، إنهاء سيناريو — يمنحك نقاطاً تظهر في لوحة الإحصائيات. سلسلة التراجع (Streak) تزيد يومياً مع النشاط، وتنتهي بالخمول أكثر من 7 أيام وفق سياسة الخادم المعلنة.',
  },
  {
    q: 'أين أجد مكتبتي التعليمية والمفضلة وقوائمي؟',
    a: 'من القائمة الجانبية (☰): «مكتبتي التعليمية» تحتوي بنك المفردات وبطاقات المراجعة والنسخ الاحتياطي، «سجل التعلم والنشاط» يفتح مباشرة من القائمة، «My Flow Journey» لرحلتك والتقرير الأسبوعي، و«المفضلة وقوائمي» تحتوي الإذاعات والمقالات والفيديوهات وقوائم اقرأ لاحقاً وشاهد لاحقاً.',
  },
  {
    q: 'لا يعمل الفيديو أو الإذاعة — ماذا أفعل؟',
    a: 'بعض البثوات تعتمد على المصدر الألماني وقد تتوقف مؤقتاً. أعد المحاولة بعد لحظات، أو جرّب مصدراً آخر من نفس القسم. المصادر التي لا تعمل على إطلاقها تُعرض قراءتها نصياً بصدق بدل مشغّل معطوب.',
  },
  {
    q: 'كيف أحذف حسابي نهائياً؟',
    a: 'من «ملفي الشخصي» → حذف الحساب نهائياً (تأكيد بكتابة اسم المستخدم). يُحذف الملف والبيانات التعلمية والصورة نهائياً من الخادم. ملاحظة: الحسابات المخالفة قد تُحذف إدارياً من قبل مالك المنصة.',
  },
  {
    q: 'كيف أتواصل مع إدارة المنصة؟',
    a: 'من القائمة الجانبية (☰) → الإعدادات → مركز الدعم → «الاقتراحات»: اكتب اقتراحك أو ملاحظتك وستصلك الإجابة في نفس المحادثة.',
  },
];

export function HelpCenter({ lang }: { lang: UILanguage }) {
  const [open, setOpen] = useState<number | null>(0);
  const faq: QA[] = FAQ_AR; // the app's primary interface is Arabic; FAQ authored once in Arabic

  return (
    <div className="rounded-2xl bg-white dark:bg-[#07302B] border border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 overflow-hidden">
      <div className="flex items-center gap-2.5 px-4 py-3 bg-[#093D38] dark:bg-[#052522]">
        <LifeBuoy className="w-[18px] h-[18px] text-[#E8C35A]" />
        <div>
          <h3 className="text-sm font-bold text-white">مركز المساعدة</h3>
          <p className="text-[11px] text-[#CFE5E0]">
            {lang === 'de' ? 'Hilfe-Center' : lang === 'en' ? 'Help Center' : 'إجابات فورية عن الأسئلة الأكثر شيوعاً'}
          </p>
        </div>
      </div>
      <div className="divide-y divide-[#0D4A42]/10 dark:divide-[#3EF2DF]/12">
        {faq.map((item, i) => {
          const isOpen = open === i;
          return (
            <div key={i}>
              <button
                type="button"
                onClick={() => setOpen(isOpen ? null : i)}
                className="w-full flex items-center gap-2.5 px-4 py-3 text-start hover:bg-[#0D4A42]/6 dark:hover:bg-[#3EF2DF]/6 cursor-pointer transition-colors"
                aria-expanded={isOpen}
              >
                <span className="w-6 h-6 rounded-lg bg-[#E8C35A]/15 text-[#B8821D] dark:text-[#E8C35A] text-[11px] font-bold flex items-center justify-center shrink-0">
                  {i + 1}
                </span>
                <span className="flex-1 text-[13px] font-semibold text-[#093D38] dark:text-white leading-snug">
                  {item.q}
                </span>
                {isOpen ? (
                  <ChevronUp className="w-4 h-4 text-[#52615D] dark:text-[#CFE5E0] shrink-0" />
                ) : (
                  <ChevronDown className="w-4 h-4 text-[#52615D] dark:text-[#CFE5E0] shrink-0" />
                )}
              </button>
              {isOpen && (
                <p className="px-4 pb-3.5 ps-12 text-[12.5px] leading-relaxed text-[#33453F] dark:text-[#B9D7D1]">
                  {item.a}
                </p>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
