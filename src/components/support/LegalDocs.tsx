// DeutschFlow — legal documents viewer (الشروط، سياسة الخصوصية، إقرارات المستخدم).
// Rendered as a modal with tabs; content authored for this platform specifically.
import { useState } from 'react';
import { FileText, ShieldCheck, ClipboardCheck, X } from 'lucide-react';

type DocId = 'terms' | 'privacy' | 'declarations';

const DOCS: Record<DocId, { title: string; icon: typeof FileText; sections: Array<{ h: string; p: string }> }> = {
  terms: {
    title: 'الشروط والأحكام',
    icon: FileText,
    sections: [
      {
        h: '1. قبول الشروط',
        p: 'باستخدامك منصة DeutschFlow فإنك توافق على هذه الشروط. المنصة خدمة تعليمية لتعلم اللغة الألمانية تجمع محتوى تعليمي وإعلامي من مصادر رسمية مع أدوات تعلم تفاعلية (المعجم السياقي، بطاقات المراجعة، السيناريوهات، غرف الأخبار المترجمة).',
      },
      {
        h: '2. الحساب والاستخدام المشروع',
        p: 'أنت مسؤول عن سرية حسابك وعن المحتوى الذي ترسله عبر أدوات المنصة (الاقتراحات، الردود، الملف الشخصي). يُمنع استخدام المنصة لأي غرض مخالف للقانون أو مسيء أو يخترق تجربة المستخدمين الآخرين. يحق للإدارة — بصفة المالك فقط — تعليق أو حذف أي حساب يخالف هذه الشروط بعد مراجعته.',
      },
      {
        h: '3. المحتوى الإعلامي والملكية الفكرية',
        p: 'جميع مقاطع الأخبار والفيديو والإذاعات والصحف تُعرض من مصادرها الرسمية (tagesschau24/ARD، ZDF heute، Deutschlandradio، والمجلات الألمانية) عبر بثها الأصلي دون إعادة استضافة. حقوق المحتوى محفوظة لأصحابها، والترجمة الفورية المعروضة تُنتج آلياً لأغراض تعليمية فقط.',
      },
      {
        h: '4. حداثة الخدمة',
        p: 'المنصة تطور مستمر: قد تُضاف ميزات أو تُعدل أو تتوقف. لا نضمن استمرارية بث أي مصدر خارجي، وقد نستبدل المصادر المكافئة عند تعطلها. النقاط والمستويات والسلاسل التعلمية أداة تحفيز داخلية وليست قيمة نقدية.',
      },
      {
        h: '5. إنهاء الحساب',
        p: 'يمكنك حذف حسابك نهائياً في أي وقت من صفحة ملفك الشخصي. عند الحذف تُزال بياناتك التعلمية وملفك من قاعدة البيانات نهائياً ولا يمكن استرجاعها.',
      },
    ],
  },
  privacy: {
    title: 'سياسة الخصوصية',
    icon: ShieldCheck,
    sections: [
      {
        h: '1. ما نجمعه',
        p: 'بيانات حسابك الأساسية: اسم المستخدم، الاسم المعروض، الدولة، المستوى اللغوي، الصورة الشخصية إن رفعتها، وبيانات التعلم (النقاط، السلسلة، المفردات، النشاط اليومي). لا نجمع أي بيانات بطاقات دفع — المنصة مجانية.',
      },
      {
        h: '2. ما يُخزن على جهازك فقط',
        p: 'تفضيلات الواجهة (اللغة، المظهر)، قوائم المفضلة و«اقرأ لاحقاً»، وبيانات التعلم الأولية تُحفظ محلياً في متصفحك (localStorage) ولا تُرسل للخادم إلا عند مزامنة الحساب.',
      },
      {
        h: '3. التواصل الخاص مع الإدارة',
        p: 'اقتراحاتك وردودك على إشعارات المنصة محادثات خاصة تصل إلى مالك المنصة فقط، ولا تظهر لأي عضو آخر، ولا تُستخدم لأي غرض تسويقي.',
      },
      {
        h: '4. حذف البيانات',
        p: 'حذفك لحسابك يحذف ملفك وبياناتك التعلمية نهائياً. الحسابات المحذوفة إدارياً لمخالفة الشروط تُحجب من إعادة التسجيل بنفس اسم المستخدم.',
      },
      {
        h: '5. التواصل',
        p: 'لأي استفسار حول الخصوصية: مالك المنصة zeadmorud2030@gmail.com أو عبر القائمة الجانبية → الإعدادات → مركز الدعم → الاقتراحات.',
      },
    ],
  },
  declarations: {
    title: 'إقرارات المستخدم',
    icon: ClipboardCheck,
    sections: [
      {
        h: 'إقرار مصدر المحتوى',
        p: 'تُقر المنصة بأن محتوى الأخبار والفيديو والإذاعات والصحف ملك لمصادره الرسمية (ARD/tagesschau24، ZDF، Deutschlandradio والمجلات الألمانية) وأن التطبيق وسيط تعليمي يعرض البث الأصلي كما هو، مع ترجمة آلية فورية لأغراض التعلم فقط.',
      },
      {
        h: 'إقرار المستخدم',
        p: 'بإنشائك حساباً فإنك تقر بأن: (أ) البيانات التي أدخلتها صحيحة وتخصك؛ (ب) لن ترفع محتوى تجاوزياً أو مخالفاً للقانون؛ (ج) لن تحاول الوصول غير المصرح لأي جزء من المنصة أو حسابات الآخرين؛ (د) استخدامك للترجمات الآلية لأغراض التعلم الشخصي.',
      },
      {
        h: 'إقرار صحة بيانات الأطفال',
        p: 'قسم محتوى الأطفال موجب لأغراض التعلم العائلي؛ إذا كنت دون 16 عاماً فيجب أن يكون استخدامك بإشراف ولي الأمر، والمسؤولية عن بيانات الحساب على ولي الأمر.',
      },
      {
        h: 'إقرار حدود الترجمة الآلية',
        p: 'الترجمات والتفريغ الصوتي تنتج آلياً وقد تحدث أخطاء لغوية أو طابعية؛ فهي وسيلة مساعدة للتعلم وليست ترجمة معتمدة ولا بديلاً عن النص الأصلي للمصدر.',
      },
    ],
  },
};

export function LegalDocs({ initial, onClose }: { initial?: DocId; onClose: () => void }) {
  const [active, setActive] = useState<DocId>(initial || 'terms');
  const doc = DOCS[active];

  return (
    <div
      className="fixed inset-0 z-[70] bg-black/55 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-6"
      onClick={onClose}
      role="presentation"
    >
      <div
        className="w-full sm:max-w-2xl max-h-[88vh] sm:max-h-[80vh] flex flex-col rounded-t-3xl sm:rounded-3xl bg-[#F7F3EA] dark:bg-[#041D1A] border border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={doc.title}
      >
        <div className="flex items-center gap-2 px-4 py-3 border-b border-[#0D4A42]/12 dark:border-[#3EF2DF]/22">
          <doc.icon className="w-[18px] h-[18px] text-[#C8962E] dark:text-[#E8C35A]" />
          <h2 className="text-sm font-bold text-[#093D38] dark:text-white flex-1">{doc.title}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق"
            className="w-8 h-8 rounded-xl bg-white dark:bg-[#08302B] border border-[#0D4A42]/15 dark:border-[#3EF2DF]/28 text-[#093D38] dark:text-[#E8C35A] flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="flex gap-1.5 px-3 py-2.5 overflow-x-auto border-b border-[#0D4A42]/10 dark:border-[#3EF2DF]/14">
          {(Object.keys(DOCS) as DocId[]).map((id) => {
            const d = DOCS[id];
            const Icon = d.icon;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setActive(id)}
                className={`px-3 py-1.5 rounded-full text-[11.5px] font-bold whitespace-nowrap cursor-pointer inline-flex items-center gap-1.5 transition-colors ${
                  active === id
                    ? 'bg-[#093D38] text-white dark:bg-[#E8C35A] dark:text-[#041B18]'
                    : 'bg-white dark:bg-[#08302B] text-[#33453F] dark:text-[#CFE5E0] border border-[#0D4A42]/12 dark:border-[#3EF2DF]/25'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {d.title}
              </button>
            );
          })}
        </div>
        <div className="flex-1 overflow-y-auto px-4 py-3.5 space-y-3.5">
          {doc.sections.map((s) => (
            <section key={s.h}>
              <h3 className="text-[13px] font-bold text-[#093D38] dark:text-[#E8C35A] mb-1">{s.h}</h3>
              <p className="text-[12.5px] leading-relaxed text-[#33453F] dark:text-[#B9D7D1]">{s.p}</p>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}
