// DeutschFlow — Settings screen (الإعدادات).
// Owner redesign: the settings screen holds EXACTLY the approved set —
// profile & account, interface language, appearance (dark/light), the five
// privacy preferences (screenshot-approved) and the support center (help +
// suggestions, opening as full screens). Everything duplicated elsewhere
// (data export, local wipe, the suggestion form, the owner console) was
// removed per the owner's cleanup request — suggestions live in the support
// icon, backups in the educational library, and the owner console is
// reachable ONLY through the Super Admin side-menu entry (server identity).
import React, { useState } from 'react';
import {
  ArrowRight,
  FileText,
  Globe,
  LifeBuoy,
  MessageSquarePlus,
  Moon,
  ShieldCheck,
  Sun,
} from 'lucide-react';
import { usePreferences } from '../../context/PreferencesContext';
import { useAuth } from '../../context/AuthContext';
import { AccountModal } from '../account/AccountModal';
import { PrivacyPrefsPanel } from '../account/PrivacyPrefsPanel';
import type { UILanguage, UITheme } from '../../types/media';
import { SectionShell } from './SectionShell';

interface SettingsSectionProps {
  onBack: () => void;
  onNavigate: (sec: 'help' | 'suggestions') => void;
}

export const SettingsSection: React.FC<SettingsSectionProps> = ({ onBack, onNavigate }) => {
  const { lang, setLang, theme, setTheme } = usePreferences();
  const auth = useAuth();
  const [accountOpen, setAccountOpen] = useState(false);
  const isRtl = lang === 'ar';

  return (
    <SectionShell sectionId="settings" lang={lang} onBack={onBack}>
      <div className="space-y-5">
        {/* Unified account & profile (persistent database) */}
        <button
          type="button"
          onClick={() => setAccountOpen(true)}
          className="df-card w-full rounded-2xl p-4 sm:p-5 flex items-center gap-3.5 text-start border border-[#0D4A42]/18 dark:border-[#3EF2DF]/28 bg-white/92 dark:bg-[#062924]/92 hover:border-[#E8C35A] transition-colors"
        >
          <span className="w-11 h-11 rounded-xl bg-gradient-to-br from-[#0E4F47] to-[#052522] border border-[#3EF2DF]/30 flex items-center justify-center shrink-0">
            <ShieldCheck className="w-5 h-5 text-[#E8C35A]" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-bold text-[#093D38] dark:text-white truncate">
              {auth.session?.displayName || (lang === 'ar' ? 'ملفي وحسابي' : lang === 'de' ? 'Profil & Konto' : 'Profile & account')}
            </span>
            <span className="block text-[11px] text-[#52615D] dark:text-[#A4C8C1] truncate" dir="ltr">
              @{auth.session?.username || '—'} ·{' '}
              {lang === 'ar'
                ? 'بيانات تعلّمك محفوظة على الخادم'
                : lang === 'de'
                ? 'Lerndaten am Server gespeichert'
                : 'Learning data stored on the server'}
            </span>
          </span>
          <ArrowRight className={`w-4 h-4 text-[#52615D] ${isRtl ? '' : 'rotate-180'}`} />
        </button>

        {/* Appearance: Dark / Light (one of the three approved settings) */}
        <div className="df-card rounded-2xl p-5 sm:p-6 space-y-4">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-xl bg-[#C8962E]/15 text-[#C8962E] dark:text-[#E8C35A] flex items-center justify-center">
              {theme === 'dark' ? <Moon className="w-5 h-5" /> : <Sun className="w-5 h-5" />}
            </div>
            <div>
              <h2 className="text-base font-semibold text-[#093D38] dark:text-white">
                {lang === 'de' ? 'Darstellungsmodus' : lang === 'en' ? 'Appearance' : 'الوضع الداكن / الفاتح'}
              </h2>
              <p className="text-xs text-[#52615D] dark:text-[#9EC5BE]">
                {lang === 'de'
                  ? 'Zwischen Dunkelmodus und Hellmodus wechseln'
                  : lang === 'en'
                  ? 'Choose between Dark Mode and Light Mode'
                  : 'اختر بين الوضع الداكن الزمردي المعتمد أو الوضع الفاتح المريح للقراءة'}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            {(
              [
                {
                  id: 'dark' as UITheme,
                  label: lang === 'de' ? 'Dunkelmodus' : lang === 'en' ? 'Dark Mode' : 'الوضع الداكن',
                  desc: lang === 'de' ? 'Smaragd-Nachtansicht' : lang === 'en' ? 'Emerald Night' : 'الزمردي الداكن الرسمي',
                  icon: Moon,
                },
                {
                  id: 'light' as UITheme,
                  label: lang === 'de' ? 'Hellmodus' : lang === 'en' ? 'Light Mode' : 'الوضع الفاتح',
                  desc: lang === 'de' ? 'Elfenbein-Tageslicht' : lang === 'en' ? 'Warm Ivory' : 'العاجي المشرق',
                  icon: Sun,
                },
              ] as const
            ).map((opt) => {
              const Icon = opt.icon;
              const active = theme === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setTheme(opt.id)}
                  className={`rounded-2xl p-3.5 border text-start flex items-center gap-3 transition-all cursor-pointer ${
                    active
                      ? 'bg-[#093D38] text-white border-[#E8C35A] dark:bg-gradient-to-br dark:from-[#126258] dark:to-[#07322D] dark:border-[#E8C35A] shadow-md'
                      : 'bg-[#F7F3EA] text-[#172320] border-[#0D4A42]/14 hover:border-[#0D4A42]/35 dark:bg-[#041B18]/80 dark:text-[#DCECE8] dark:border-[#3EF2DF]/22 dark:hover:border-[#3EF2DF]/50'
                  }`}
                >
                  <div
                    className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                      active ? 'bg-[#E8C35A] text-[#041B18]' : 'bg-white dark:bg-[#093D38] text-[#093D38] dark:text-[#E8C35A]'
                    }`}
                  >
                    <Icon className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-bold truncate">{opt.label}</p>
                    <p className={`text-[11px] truncate ${active ? 'text-[#DFECE9]' : 'text-[#52615D] dark:text-[#9EC5BE]'}`}>
                      {opt.desc}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Interface language */}
        <div className="df-card rounded-2xl p-5 sm:p-6 space-y-4">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-xl bg-[#0D4A42]/10 dark:bg-[#3EF2DF]/15 text-[#093D38] dark:text-[#7FF9EB] flex items-center justify-center">
              <Globe className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-[#093D38] dark:text-white">
                {lang === 'de' ? 'Sprache der Oberfläche' : lang === 'en' ? 'Application Language' : 'لغة واجهة التطبيق'}
              </h2>
              <p className="text-xs text-[#52615D] dark:text-[#9EC5BE]">
                {lang === 'de'
                  ? 'Sofortiger Wechsel zwischen Arabisch, Englisch und Deutsch'
                  : lang === 'en'
                  ? 'Switch between Arabic (RTL), English, and German anytime'
                  : 'بدّل فوراً بين العربية والإنجليزية والألمانية مع حفظ التفضيل تلقائياً'}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2.5">
            {(
              [
                { code: 'ar' as UILanguage, label: 'العربية', sub: 'RTL' },
                { code: 'en' as UILanguage, label: 'English', sub: 'LTR' },
                { code: 'de' as UILanguage, label: 'Deutsch', sub: 'LTR' },
              ] as const
            ).map((item) => {
              const selected = lang === item.code;
              return (
                <button
                  key={item.code}
                  type="button"
                  onClick={() => setLang(item.code)}
                  className={`rounded-xl px-3 py-3 text-center border transition-all cursor-pointer ${
                    selected
                      ? 'bg-[#093D38] text-white border-[#C8962E] dark:bg-[#E8C35A] dark:text-[#041B18] dark:border-[#FFF0B8] shadow-sm'
                      : 'bg-[#F7F3EA] text-[#172320] border-[#0D4A42]/14 hover:border-[#0D4A42]/35 dark:bg-[#041B18]/80 dark:text-[#E5F2EE] dark:border-[#3EF2DF]/22 dark:hover:border-[#3EF2DF]/48'
                  }`}
                >
                  <p className="text-sm font-bold">{item.label}</p>
                  <p
                    className={`text-[10px] mt-0.5 font-mono-num ${
                      selected ? 'opacity-85' : 'text-[#52615D] dark:text-[#9EC5BE]'
                    }`}
                  >
                    {item.sub}
                  </p>
                </button>
              );
            })}
          </div>
        </div>

        {/* Privacy preferences — the five approved toggles */}
        <PrivacyPrefsPanel />

        {/* Support center — full screens, clean of marketing copy */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <button
            type="button"
            onClick={() => onNavigate('help')}
            className="df-card rounded-2xl p-5 text-start flex items-center gap-3.5 hover:border-[#E8C35A] transition-colors cursor-pointer"
          >
            <span className="w-11 h-11 rounded-xl bg-[#0D4A42]/10 dark:bg-[#3EF2DF]/15 text-[#093D38] dark:text-[#7FF9EB] flex items-center justify-center shrink-0">
              <LifeBuoy className="w-5 h-5" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-bold text-[#093D38] dark:text-white">
                {lang === 'de' ? 'Hilfezentrum' : lang === 'en' ? 'Help Center' : 'مركز المساعدة'}
              </span>
              <span className="block text-[11px] text-[#52615D] dark:text-[#9EC5BE] mt-0.5">
                {lang === 'ar' ? 'أسئلة وأجوبة حول استخدام المنصة' : lang === 'de' ? 'Fragen & Antworten' : 'Platform Q&A'}
              </span>
            </span>
            <ArrowRight className={`w-4 h-4 text-[#52615D] ${isRtl ? '' : 'rotate-180'}`} />
          </button>

          <button
            type="button"
            onClick={() => onNavigate('suggestions')}
            className="df-card rounded-2xl p-5 text-start flex items-center gap-3.5 hover:border-[#E8C35A] transition-colors cursor-pointer"
          >
            <span className="w-11 h-11 rounded-xl bg-[#C8962E]/15 text-[#C8962E] dark:text-[#E8C35A] flex items-center justify-center shrink-0">
              <MessageSquarePlus className="w-5 h-5" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-bold text-[#093D38] dark:text-white">
                {lang === 'de' ? 'Vorschläge' : lang === 'en' ? 'Suggestions' : 'الاقتراحات'}
              </span>
              <span className="block text-[11px] text-[#52615D] dark:text-[#9EC5BE] mt-0.5">
                {lang === 'ar' ? 'أرسل اقتراحك وتابع رد الإدارة' : lang === 'de' ? 'Vorschlag senden & Antwort verfolgen' : 'Send yours & follow the reply'}
              </span>
            </span>
            <ArrowRight className={`w-4 h-4 text-[#52615D] ${isRtl ? '' : 'rotate-180'}`} />
          </button>
        </div>

        <p className="text-[11px] text-[#52615D]/75 dark:text-[#9EC5BE]/70 inline-flex items-center gap-1.5 px-1">
          <FileText className="w-3.5 h-3.5" />
          {lang === 'ar'
            ? 'النسخ الاحتياطي للبيانات في مكتبتي التعليمية، والاقتراحات في مركز الدعم.'
            : lang === 'de'
            ? 'Backups findest du in der Lernbibliothek, Vorschläge im Support.'
            : 'Backups live in the educational library; suggestions in the support center.'}
        </p>
      </div>

      <AccountModal open={accountOpen} lang={lang} onClose={() => setAccountOpen(false)} />
    </SectionShell>
  );
};
