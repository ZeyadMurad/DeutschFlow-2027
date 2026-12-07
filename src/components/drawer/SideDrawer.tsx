// DeutschFlow — Side Drawer (القائمة الجانبية ☰).
// Opens from the FIRST control at the very top of the interface (before the
// app logo) and gathers: the profile, my educational library, favorites &
// lists, the full settings tree (privacy settings, support center with help
// center + suggestions), platform language, legal documents (terms, privacy
// policy, user declarations) and — for the designated owner only — the
// Super Admin panel. Structure inspired by world-class app menus.
import { useEffect, useState } from 'react';
import {
  Bell,
  ChevronDown,
  ChevronRight,
  ClipboardCheck,
  Database,
  Download,
  FileText,
  GraduationCap,
  LayoutGrid,
  LifeBuoy,
  LogOut,
  Megaphone,
  Moon,
  Settings as SettingsIcon,
  Shield,
  ShieldCheck,
  Star,
  Sun,
  UserRound,
  X,
} from 'lucide-react';
import { usePreferences } from '../../context/PreferencesContext';
import { useUserData } from '../../context/UserDataContext';
import { useAuth } from '../../context/AuthContext';
import type { UILanguage } from '../../types/media';
import { HelpCenter } from '../support/HelpCenter';
import { SupportSuggestions } from '../support/SupportSuggestions';
import { GeneralNotices } from '../support/GeneralNotices';

type DrawerPanel = null | 'help' | 'suggestions' | 'notices';

interface SideDrawerProps {
  open: boolean;
  onClose: () => void;
  onNavigate: (sec: 'home' | 'library' | 'favorites' | 'notifications' | 'settings' | 'superadmin', opts?: { libTab?: 'vocab' | 'flashcards' | 'history' | 'backup' }) => void;
  onOpenAccount: () => void;
  isSuperAdmin: boolean;
  hasUnreadNotices: boolean;
  onOpenNoticesPanel: () => void;
}

export function SideDrawer({
  open,
  onClose,
  onNavigate,
  onOpenAccount,
  isSuperAdmin,
  hasUnreadNotices,
  onOpenNoticesPanel,
}: SideDrawerProps) {
  const { lang, setLang, theme, toggleTheme } = usePreferences();
  const { exportBackup, resetAllData } = useUserData();
  const { session, signOut } = useAuth();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const [supportOpen, setSupportOpen] = useState(false);
  const [panel, setPanel] = useState<DrawerPanel>(null);

  // Reset the expansion state whenever the drawer closes.
  useEffect(() => {
    if (!open) {
      setSettingsOpen(false);
      setPrivacyOpen(false);
      setSupportOpen(false);
      setPanel(null);
    }
  }, [open]);

  const go = (sec: Parameters<typeof onNavigate>[0], opts?: Parameters<typeof onNavigate>[1]) => {
    onClose();
    onNavigate(sec, opts);
  };

  const row =
    'w-full flex items-center gap-3 px-3 py-2.5 rounded-2xl text-start transition-colors cursor-pointer hover:bg-white/8';

  const rowLabel = 'flex-1 text-[13.5px] font-semibold text-white/92';
  const iconChip = 'w-9 h-9 rounded-xl bg-white/10 flex items-center justify-center shrink-0';

  const langPill = (
    <div
      className="flex items-center bg-white/8 border border-white/14 rounded-full p-1 text-xs"
      role="group"
      aria-label="Interface language"
    >
      {(['ar', 'de', 'en'] as UILanguage[]).map((code) => (
        <button
          key={code}
          type="button"
          onClick={() => setLang(code)}
          className={`px-3 py-1.5 rounded-full font-bold cursor-pointer transition-colors ${
            lang === code
              ? 'bg-gradient-to-br from-[#F3CF68] to-[#C8962E] text-[#041B18]'
              : 'text-white/70 hover:text-white'
          }`}
        >
          {code === 'ar' ? 'عربي' : code.toUpperCase()}
        </button>
      ))}
    </div>
  );

  const subRow =
    'w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-start transition-colors cursor-pointer hover:bg-white/8';

  return (
    <>
      {/* Dimmed backdrop */}
      <div
        className={`fixed inset-0 z-[60] bg-black/55 backdrop-blur-[2px] transition-opacity duration-200 ${
          open ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
        onClick={onClose}
        aria-hidden={!open}
      />
      {/* The drawer itself — slides from the interface start side */}
      <aside
        className={`fixed top-0 bottom-0 z-[65] w-[min(88vw,340px)] bg-gradient-to-b from-[#041B18] via-[#06231F] to-[#041B18] border-e border-[#3EF2DF]/25 shadow-2xl flex flex-col transition-transform duration-250 ${
          open
            ? 'translate-x-0'
            : lang === 'ar'
            ? 'translate-x-full'
            : '-translate-x-full'
        }`}
        style={{ insetInlineStart: 0 }}
        aria-hidden={!open}
        aria-label="القائمة الجانبية"
      >
        {/* Brand header + close */}
        <div className="flex items-center gap-2.5 px-4 pt-4 pb-3 border-b border-white/10">
          <img
            src="/brand/deutschflow-logo.png"
            alt="DeutschFlow"
            className="w-10 h-10 rounded-xl border border-[#D4AF37]/60 object-cover"
          />
          <div className="flex-1 min-w-0">
            <div className="text-base font-bold text-white leading-tight">
              Deutsch<span className="text-[#E8C35A]">Flow</span>
            </div>
            <div className="text-[10.5px] text-white/55">عالمك الألماني الشخصي</div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق القائمة"
            className="w-9 h-9 rounded-xl bg-white/10 text-white/80 hover:bg-white/16 flex items-center justify-center cursor-pointer shrink-0"
          >
            <X className="w-[18px] h-[18px]" />
          </button>
        </div>

        {/* Scrollable menu body */}
        <div className="flex-1 overflow-y-auto px-3 py-3 space-y-1">
          {session && (
            <button type="button" className={row} onClick={() => { onClose(); onOpenAccount(); }}>
              <span className={iconChip}>
                <UserRound className="w-[18px] h-[18px] text-[#E8C35A]" />
              </span>
              <span className={rowLabel}>ملفي الشخصي</span>
              <ChevronRight className="w-4 h-4 text-white/35 rtl:rotate-180" />
            </button>
          )}

          <button type="button" className={row} onClick={() => go('library')}>
            <span className={iconChip}>
              <GraduationCap className="w-[18px] h-[18px] text-[#E8C35A]" />
            </span>
            <span className={rowLabel}>مكتبتي التعليمية</span>
            <ChevronRight className="w-4 h-4 text-white/35 rtl:rotate-180" />
          </button>

          <button type="button" className={row} onClick={() => go('favorites')}>
            <span className={iconChip}>
              <Star className="w-[18px] h-[18px] text-[#E8C35A]" />
            </span>
            <span className={rowLabel}>المفضلة وقوائمي</span>
            <ChevronRight className="w-4 h-4 text-white/35 rtl:rotate-180" />
          </button>

          <button type="button" className={row} onClick={() => go('notifications')}>
            <span className={iconChip}>
              <Bell className="w-[18px] h-[18px] text-[#E8C35A]" />
            </span>
            <span className={rowLabel}>الإشعارات الذكية</span>
            <ChevronRight className="w-4 h-4 text-white/35 rtl:rotate-180" />
          </button>

          {/* Platform notices — unread dot mirrors the ☰ badge */}
          <button
            type="button"
            className={`${row} relative`}
            onClick={() => { setPanel(panel === 'notices' ? null : 'notices'); onOpenNoticesPanel(); }}
          >
            <span className={`${iconChip} relative`}>
              <Megaphone className="w-[18px] h-[18px] text-[#E8C35A]" />
              {hasUnreadNotices && (
                <span className="absolute -top-0.5 -end-0.5 w-2.5 h-2.5 rounded-full bg-red-500 border-2 border-[#06231F]" />
              )}
            </span>
            <span className={rowLabel}>إشعارات المنصة</span>
            {hasUnreadNotices && <span className="text-[10px] font-bold text-red-400 shrink-0">جديد</span>}
          </button>

          {/* Settings — the full tree, expandable */}
          <button
            type="button"
            className={row}
            onClick={() => setSettingsOpen((v) => !v)}
            aria-expanded={settingsOpen}
          >
            <span className={iconChip}>
              <SettingsIcon className="w-[18px] h-[18px] text-[#E8C35A]" />
            </span>
            <span className={rowLabel}>الإعدادات</span>
            {settingsOpen ? (
              <ChevronDown className="w-4 h-4 text-white/35" />
            ) : (
              <ChevronRight className="w-4 h-4 text-white/35 rtl:rotate-180" />
            )}
          </button>

          {settingsOpen && (
            <div className="ps-4 pe-1 py-1 space-y-0.5 border-s border-white/12 ms-4">
              {session && (
                <button type="button" className={subRow} onClick={() => { onClose(); onOpenAccount(); }}>
                  <UserRound className="w-4 h-4 text-[#E8C35A]/85" />
                  <span className="flex-1 text-[12.5px] text-white/85 font-medium">الحساب والمستوى</span>
                </button>
              )}
              <button type="button" className={subRow} onClick={() => toggleTheme()}>
                {theme === 'dark' ? (
                  <Sun className="w-4 h-4 text-[#E8C35A]/85" />
                ) : (
                  <Moon className="w-4 h-4 text-[#E8C35A]/85" />
                )}
                <span className="flex-1 text-[12.5px] text-white/85 font-medium">
                  {theme === 'dark' ? 'الوضع الفاتح' : 'الوضع الداكن'}
                </span>
              </button>
              <button type="button" className={subRow} onClick={() => go('notifications')}>
                <Bell className="w-4 h-4 text-[#E8C35A]/85" />
                <span className="flex-1 text-[12.5px] text-white/85 font-medium">إشعارات التعلم الذكية</span>
              </button>

              {/* Privacy settings — expandable */}
              <button
                type="button"
                className={subRow}
                onClick={() => setPrivacyOpen((v) => !v)}
                aria-expanded={privacyOpen}
              >
                <ShieldCheck className="w-4 h-4 text-[#E8C35A]/85" />
                <span className="flex-1 text-[12.5px] text-white/85 font-medium">إعدادات الخصوصية</span>
                {privacyOpen ? (
                  <ChevronDown className="w-3.5 h-3.5 text-white/35" />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5 text-white/35 rtl:rotate-180" />
                )}
              </button>
              {privacyOpen && (
                <div className="ps-3 space-y-1 py-1">
                  <p className="text-[11px] leading-relaxed text-white/55 px-3">
                    بياناتك التعلمية تُخزن على جهازك، وبيانات الحساب في قاعدة بيانات المنصة مؤمّنة. تحكم كامل في ما يبقى:
                  </p>
                  <button
                    type="button"
                    className={subRow}
                    onClick={() => {
                      const json = exportBackup();
                      const blob = new Blob([JSON.stringify(json, null, 2)], { type: 'application/json' });
                      const url = URL.createObjectURL(blob);
                      const a = document.createElement('a');
                      a.href = url;
                      a.download = `deutschflow-backup-${new Date().toISOString().slice(0, 10)}.json`;
                      a.click();
                      URL.revokeObjectURL(url);
                    }}
                  >
                    <Download className="w-4 h-4 text-[#E8C35A]/85" />
                    <span className="flex-1 text-[12px] text-white/85 font-medium">تصدير نسخة احتياطية</span>
                  </button>
                  <button
                    type="button"
                    className={subRow}
                    onClick={() => {
                      if (window.confirm('سيتم مسح جميع بيانات التعلم المحلية على هذا الجهاز. هل أنت متأكد؟')) {
                        resetAllData();
                        onClose();
                      }
                    }}
                  >
                    <Database className="w-4 h-4 text-red-400/90" />
                    <span className="flex-1 text-[12px] text-red-300 font-medium">مسح البيانات المحلية</span>
                  </button>
                </div>
              )}

              {/* Support center — expandable: help center + suggestions */}
              <button
                type="button"
                className={subRow}
                onClick={() => setSupportOpen((v) => !v)}
                aria-expanded={supportOpen}
              >
                <LifeBuoy className="w-4 h-4 text-[#E8C35A]/85" />
                <span className="flex-1 text-[12.5px] text-white/85 font-medium">مركز الدعم</span>
                {supportOpen ? (
                  <ChevronDown className="w-3.5 h-3.5 text-white/35" />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5 text-white/35 rtl:rotate-180" />
                )}
              </button>
              {supportOpen && (
                <div className="ps-3 space-y-0.5 py-1">
                  <button
                    type="button"
                    className={`${subRow} ${panel === 'help' ? 'bg-white/10' : ''}`}
                    onClick={() => setPanel(panel === 'help' ? null : 'help')}
                  >
                    <LifeBuoy className="w-4 h-4 text-[#E8C35A]/70" />
                    <span className="flex-1 text-[12px] text-white/80 font-medium">مركز المساعدة</span>
                  </button>
                  <button
                    type="button"
                    className={`${subRow} ${panel === 'suggestions' ? 'bg-white/10' : ''}`}
                    onClick={() => setPanel(panel === 'suggestions' ? null : 'suggestions')}
                  >
                    <LayoutGrid className="w-4 h-4 text-[#E8C35A]/70" />
                    <span className="flex-1 text-[12px] text-white/80 font-medium">الاقتراحات</span>
                  </button>
                </div>
              )}

              <button type="button" className={subRow} onClick={() => go('settings')}>
                <SettingsIcon className="w-4 h-4 text-[#E8C35A]/85" />
                <span className="flex-1 text-[12.5px] text-white/85 font-medium">الإعدادات الكاملة</span>
              </button>
            </div>
          )}

          {/* Inline panel area (help / suggestions / notices) */}
          {panel && (
            <div className="pt-2 pb-1">
              {panel === 'help' && <HelpCenter lang={lang} />}
              {panel === 'suggestions' && <SupportSuggestions />}
              {panel === 'notices' && <GeneralNotices />}
            </div>
          )}

          {/* Language section (world-app style segmented pill) */}
          <div className="pt-3 px-1">
            <div className="text-[10px] font-bold tracking-widest text-white/45 px-2 mb-1.5">LANGUAGE · اللغة</div>
            {langPill}
          </div>

          {/* Legal documents */}
          <div className="pt-3 space-y-0.5">
            <button
              type="button"
              className={row}
              onClick={() => { onClose(); window.dispatchEvent(new CustomEvent('df-open-legal', { detail: 'terms' })); }}
            >
              <span className={iconChip}>
                <FileText className="w-[18px] h-[18px] text-[#E8C35A]" />
              </span>
              <span className={rowLabel}>الشروط والأحكام</span>
            </button>
            <button
              type="button"
              className={row}
              onClick={() => { onClose(); window.dispatchEvent(new CustomEvent('df-open-legal', { detail: 'privacy' })); }}
            >
              <span className={iconChip}>
                <ShieldCheck className="w-[18px] h-[18px] text-[#E8C35A]" />
              </span>
              <span className={rowLabel}>سياسة الخصوصية</span>
            </button>
            <button
              type="button"
              className={row}
              onClick={() => { onClose(); window.dispatchEvent(new CustomEvent('df-open-legal', { detail: 'declarations' })); }}
            >
              <span className={iconChip}>
                <ClipboardCheck className="w-[18px] h-[18px] text-[#E8C35A]" />
              </span>
              <span className={rowLabel}>إقرارات المستخدم</span>
            </button>
          </div>

          {/* Super Admin — the owner only, surfaced by the server identity */}
          {isSuperAdmin && (
            <button
              type="button"
              className={`${row} mt-2 bg-gradient-to-l from-[#C8962E]/25 to-transparent border border-[#E8C35A]/35`}
              onClick={() => go('superadmin')}
            >
              <span className={`${iconChip} bg-gradient-to-br from-[#F3CF68] to-[#C8962E]`}>
                <Shield className="w-[18px] h-[18px] text-[#041B18]" />
              </span>
              <span className={`${rowLabel} text-[#E8C35A]`}>Super Admin — مالك المنصة</span>
              <ChevronRight className="w-4 h-4 text-[#E8C35A]/60 rtl:rotate-180" />
            </button>
          )}
        </div>

        {/* Footer: session info + logout */}
        <div className="px-3 py-3 border-t border-white/10 space-y-1">
          {session && (
            <button
              type="button"
              className={`${row} text-red-300 hover:bg-red-500/12`}
              onClick={() => {
                void signOut();
                onClose();
              }}
            >
              <span className={`${iconChip} bg-red-500/15`}>
                <LogOut className="w-[18px] h-[18px] text-red-300" />
              </span>
              <span className="flex-1 text-[13.5px] font-semibold text-red-300">تسجيل الخروج</span>
            </button>
          )}
          <p className="text-[10px] text-white/35 px-3 pt-1">
            DeutschFlow 2027 · تعلم الألمانية من المصادر الرسمية
          </p>
        </div>
      </aside>
    </>
  );
}
