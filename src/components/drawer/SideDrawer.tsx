// DeutschFlow — Side Drawer (القائمة الجانبية ☰).
// Owner redesign (light world-app style, e.g. Duolingo): always LIGHT panel,
// compact brand header, menu order: profile → library → My Flow Journey →
// favorites → learning history → subscriptions → fingerprint opt-in → smart
// notifications → platform notices → (language) → settings LAST, then sign
// out, then the legal documents as clickable rows below. The settings tree
// holds ONLY: appearance (dark/light), privacy preferences, support center
// (help + suggestions now open as FULL screens). Duplicates (account/level,
// smart-notifications, full settings, export, wipe, suggestion form, owner
// console) are removed everywhere per the owner's cleanup request.
import { useEffect, useState } from 'react';
import {
  Bell,
  ChevronDown,
  ChevronRight,
  ClipboardCheck,
  FileText,
  Fingerprint,
  GraduationCap,
  Heart,
  History,
  LifeBuoy,
  LogOut,
  Megaphone,
  Moon,
  Route,
  Settings as SettingsIcon,
  Shield,
  ShieldCheck,
  Sparkles,
  Star,
  Sun,
  UserRound,
  X,
} from 'lucide-react';
import { usePreferences } from '../../context/PreferencesContext';
import { useUserData } from '../../context/UserDataContext';
import { useAuth } from '../../context/AuthContext';
import { BiometricCeremonyError } from '../../context/AuthContext';
import { BiometricApiError } from '../../services/api';
import type { UILanguage } from '../../types/media';
import { PrivacyPrefsPanel } from '../account/PrivacyPrefsPanel';
import { GeneralNotices } from '../support/GeneralNotices';

type DrawerPanel = null | 'notices' | 'subscriptions';

interface SideDrawerProps {
  open: boolean;
  onClose: () => void;
  onNavigate: (
    sec:
      | 'home'
      | 'library'
      | 'favorites'
      | 'notifications'
      | 'notification-settings'
      | 'settings'
      | 'superadmin'
      | 'flow-journey'
      | 'help'
      | 'suggestions',
    opts?: {
      libTab?: 'vocab' | 'flashcards' | 'backup';
      journeyTab?: 'overview' | 'cefr' | 'reports';
      libraryMode?: 'hub' | 'full';
    }
  ) => void;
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
  const { data } = useUserData();
  const { session, signOut, biometricSupported, biometricEnabledFlag, enableBiometricForCurrentUser } = useAuth();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const [supportOpen, setSupportOpen] = useState(false);
  const [journeyOpen, setJourneyOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [subscriptionsOpen, setSubscriptionsOpen] = useState(false);
  const [panel, setPanel] = useState<DrawerPanel>(null);
  // Fingerprint opt-in ceremony state (side-menu toggle)
  const [fpState, setFpState] = useState<'idle' | 'busy' | 'done' | 'error'>('idle');
  const [fpMessage, setFpMessage] = useState<string | null>(null);

  // Reset the expansion state whenever the drawer closes.
  useEffect(() => {
    if (!open) {
      setSettingsOpen(false);
      setPrivacyOpen(false);
      setSupportOpen(false);
      setJourneyOpen(false);
      setHistoryOpen(false);
      setSubscriptionsOpen(false);
      setPanel(null);
      setFpState('idle');
      setFpMessage(null);
    }
  }, [open]);

  const go = (
    sec: Parameters<typeof onNavigate>[0],
    opts?: Parameters<typeof onNavigate>[1]
  ) => {
    onClose();
    onNavigate(sec, opts);
  };

  // Always-light drawer palette (owner request — never the dark shell)
  const row =
    'w-full flex items-center gap-3 px-3 py-2.5 rounded-2xl text-start transition-colors cursor-pointer hover:bg-[#F1EDE0] active:bg-[#EAE4D3]';
  const rowLabel = 'flex-1 text-[13.5px] font-semibold text-[#22332E]';
  const iconChip =
    'w-9 h-9 rounded-xl bg-[#F4F0E4] border border-[#0D4A42]/10 flex items-center justify-center shrink-0 text-[#0E4F47]';
  const subRow =
    'w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-start transition-colors cursor-pointer hover:bg-[#F1EDE0]';
  const subLabel = 'flex-1 text-[12.5px] text-[#33453F] font-medium';
  const chevron = 'w-4 h-4 text-[#22332E]/35 rtl:rotate-180';

  const langPill = (
    <div
      className="flex items-center bg-[#F4F0E4] border border-[#0D4A42]/12 rounded-full p-1 text-xs"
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
              : 'text-[#52615D] hover:text-[#093D38]'
          }`}
        >
          {code === 'ar' ? 'عربي' : code.toUpperCase()}
        </button>
      ))}
    </div>
  );

  /** Fingerprint opt-in — the ceremony attaches the passkey to the CURRENT
   *  signed-in account (server-enforced), then flips the device flag so the
   *  login-screen fingerprint button starts accepting this device. */
  const handleEnableBiometric = async () => {
    setFpMessage(null);
    if (!session) return;
    if (!biometricSupported) {
      setFpState('error');
      setFpMessage(
        lang === 'ar'
          ? 'هذا الجهاز/المتصفح لا يدعم الدخول بالبصمة.'
          : lang === 'de'
          ? 'Dieses Gerät unterstützt keinen Fingerabdruck-Login.'
          : 'This device does not support fingerprint sign-in.'
      );
      return;
    }
    setFpState('busy');
    try {
      await enableBiometricForCurrentUser('القائمة الجانبية');
      setFpState('done');
      setFpMessage(
        lang === 'ar'
          ? 'تم تفعيل الدخول بالبصمة لهذا الجهاز ✓ — استخدمها الآن من شاشة تسجيل الدخول.'
          : lang === 'de'
          ? 'Fingerabdruck-Login aktiviert ✓ — nutze ihn jetzt auf der Anmeldeseite.'
          : 'Fingerprint sign-in enabled ✓ — use it now on the sign-in screen.'
      );
    } catch (err) {
      setFpState('error');
      setFpMessage(
        err instanceof BiometricApiError
          ? err.message
          : err instanceof BiometricCeremonyError
          ? lang === 'ar'
            ? 'لم تكتمل بصمة الجهاز — أعد المحاولة ووافق على طلب البصمة.'
            : 'The device prompt did not complete — try again.'
          : lang === 'ar'
          ? 'تعذر تفعيل البصمة. أعد المحاولة.'
          : 'Could not enable fingerprint sign-in. Try again.'
      );
    }
  };

  return (
    <>
      {/* Dimmed backdrop */}
      <div
        className={`fixed inset-0 z-[60] bg-black/45 backdrop-blur-[2px] transition-opacity duration-200 ${
          open ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
        onClick={onClose}
        aria-hidden={!open}
      />
      {/* The drawer itself — always light, slides from the interface start side */}
      <aside
        className={`fixed top-0 bottom-0 z-[65] w-[min(88vw,340px)] bg-[#FBF8F0] border-e border-[#0D4A42]/15 shadow-2xl flex flex-col transition-transform duration-250 ${
          open ? 'translate-x-0' : lang === 'ar' ? 'translate-x-full' : '-translate-x-full'
        }`}
        style={{ insetInlineStart: 0 }}
        aria-hidden={!open}
        aria-label="القائمة الجانبية"
      >
        {/* Compact brand header — sits directly on the menu, no dead space */}
        <div className="flex items-center gap-2.5 px-4 pt-3.5 pb-2.5 border-b border-[#0D4A42]/12">
          <img
            src="/brand/deutschflow-logo.png"
            alt="DeutschFlow"
            className="w-9 h-9 rounded-xl border border-[#D4AF37]/60 object-cover"
          />
          <div className="flex-1 min-w-0">
            <div className="text-[15px] font-bold text-[#093D38] leading-tight">
              Deutsch<span className="text-[#C8962E]">Flow</span>
            </div>
            <div className="text-[10px] text-[#52615D]/80 leading-tight">عالمك الألماني الشخصي</div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق القائمة"
            className="w-9 h-9 rounded-xl bg-[#F1EDE0] border border-[#0D4A42]/10 text-[#33453F] hover:bg-[#E7E1CF] flex items-center justify-center cursor-pointer shrink-0"
          >
            <X className="w-[18px] h-[18px]" />
          </button>
        </div>

        {/* Scrollable menu body */}
        <div className="flex-1 overflow-y-auto px-3 py-2.5 space-y-0.5">
          {session && (
            <button type="button" className={row} onClick={() => { onClose(); onOpenAccount(); }}>
              <span className={iconChip}>
                <UserRound className="w-[18px] h-[18px] text-[#C8962E]" />
              </span>
              <span className={rowLabel}>ملفي الشخصي</span>
              <ChevronRight className={chevron} />
            </button>
          )}

          <button type="button" className={row} onClick={() => go('library', { libTab: 'vocab', libraryMode: 'full' })}>
            <span className={iconChip}>
              <GraduationCap className="w-[18px] h-[18px] text-[#C8962E]" />
            </span>
            <span className={rowLabel}>مكتبتي التعليمية</span>
            <ChevronRight className={chevron} />
          </button>

          {/* My Flow Journey — expandable quick access (owner request) */}
          <button
            type="button"
            className={row}
            onClick={() => setJourneyOpen((v) => !v)}
            aria-expanded={journeyOpen}
          >
            <span className={iconChip}>
              <Route className="w-[18px] h-[18px] text-[#C8962E]" />
            </span>
            <span className={rowLabel}>My Flow Journey</span>
            {journeyOpen ? <ChevronDown className="w-4 h-4 text-[#22332E]/35" /> : <ChevronRight className={chevron} />}
          </button>
          {journeyOpen && (
            <div className="ps-4 pe-1 py-1 space-y-0.5 border-s border-[#0D4A42]/15 ms-4">
              <button type="button" className={subRow} onClick={() => go('flow-journey', { journeyTab: 'overview' })}>
                <Sparkles className="w-4 h-4 text-[#C8962E]/85" />
                <span className={subLabel}>رحلتي اليومية والمهام</span>
              </button>
              <button type="button" className={subRow} onClick={() => go('flow-journey', { journeyTab: 'cefr' })}>
                <GraduationCap className="w-4 h-4 text-[#C8962E]/85" />
                <span className={subLabel}>مسار المستويات CEFR</span>
              </button>
              <button type="button" className={subRow} onClick={() => go('flow-journey', { journeyTab: 'reports' })}>
                <FileText className="w-4 h-4 text-[#C8962E]/85" />
                <span className={subLabel}>التقرير الأسبوعي والإنجازات</span>
              </button>
            </div>
          )}

          <button type="button" className={row} onClick={() => go('favorites')}>
            <span className={iconChip}>
              <Star className="w-[18px] h-[18px] text-[#C8962E]" />
            </span>
            <span className={rowLabel}>المفضلة وقوائمي</span>
            <ChevronRight className={chevron} />
          </button>

          {/* Learning history — moved here from the library (owner request);
              expands to show the actual recent activity inline */}
          <button
            type="button"
            className={row}
            onClick={() => setHistoryOpen((v) => !v)}
            aria-expanded={historyOpen}
          >
            <span className={iconChip}>
              <History className="w-[18px] h-[18px] text-[#C8962E]" />
            </span>
            <span className={rowLabel}>سجل التعلم والنشاط</span>
            {historyOpen ? <ChevronDown className="w-4 h-4 text-[#22332E]/35" /> : <ChevronRight className={chevron} />}
          </button>
          {historyOpen && (
            <div className="ps-4 pe-1 py-1 space-y-1 border-s border-[#0D4A42]/15 ms-4">
              {data.history.length === 0 ? (
                <p className="text-[11.5px] text-[#52615D] px-3 py-1.5">
                  السجل فارغ — يُسجل نشاطك هنا تلقائياً عند الاستماع أو القراءة أو المشاهدة.
                </p>
              ) : (
                <>
                  {data.history.slice(0, 6).map((h) => (
                    <div key={h.id} className="rounded-xl bg-white border border-[#0D4A42]/10 px-3 py-2">
                      <p className="text-[10.5px] text-[#52615D]">
                        {h.type} · <span className="font-mono-num">{new Date(h.timestamp).toLocaleString('de-DE')}</span>
                      </p>
                      <p className="text-[12px] font-medium text-[#172320] truncate font-german" dir="ltr">
                        {h.title}
                      </p>
                    </div>
                  ))}
                  <p className="text-[10.5px] text-[#52615D]/75 px-3 pt-1">
                    يُعرض آخر 6 عناصر من {data.history.length} في السجل.
                  </p>
                </>
              )}
            </div>
          )}

          {/* Subscriptions — owner request: free-platform notice */}
          <button
            type="button"
            className={row}
            onClick={() => {
              setSubscriptionsOpen((v) => !v);
              setPanel(subscriptionsOpen ? null : 'subscriptions');
            }}
            aria-expanded={subscriptionsOpen}
          >
            <span className={iconChip}>
              <Heart className="w-[18px] h-[18px] text-[#C8962E]" />
            </span>
            <span className={rowLabel}>الاشتراكات</span>
            {subscriptionsOpen ? <ChevronDown className="w-4 h-4 text-[#22332E]/35" /> : <ChevronRight className={chevron} />}
          </button>
          {subscriptionsOpen && panel === 'subscriptions' && (
            <div className="mx-1 mb-1.5 rounded-2xl bg-white border border-[#0D4A42]/12 px-4 py-3.5">
              <p className="text-[13px] font-bold text-[#093D38] inline-flex items-center gap-2">
                <Heart className="w-4 h-4 text-[#C8962E]" /> المنصة حالياً مجانية بالكامل
              </p>
              <p className="text-[11.5px] text-[#52615D] leading-relaxed mt-1">
                جميع الأقسام والمصادر التعليمية متاحة لكل الأعضاء بدون أي اشتراك أو رسوم — لا توجد باقات مدفوعة حالياً.
              </p>
            </div>
          )}

          {/* Fingerprint opt-in — real accounts only (owner request) */}
          {session && (
            <>
              <button
                type="button"
                className={row}
                onClick={() => void handleEnableBiometric()}
                disabled={fpState === 'busy'}
              >
                <span className={iconChip}>
                  <Fingerprint
                    className={`w-[18px] h-[18px] ${fpState === 'busy' ? 'animate-pulse text-[#C8962E]' : 'text-[#C8962E]'}`}
                  />
                </span>
                <span className={rowLabel}>
                  {biometricEnabledFlag
                    ? lang === 'ar'
                      ? 'تفعيل الدخول بالبصمة ✓'
                      : 'Fingerprint sign-in ✓'
                    : lang === 'ar'
                    ? 'تفعيل الدخول بالبصمة'
                    : 'Enable fingerprint sign-in'}
                </span>
                {fpState === 'busy' ? (
                  <span className="text-[11px] font-bold text-[#C8962E]">…</span>
                ) : (
                  <ChevronRight className={chevron} />
                )}
              </button>
              {fpMessage && (
                <p
                  className={`mx-2 mb-1.5 rounded-xl px-3 py-2 text-[11.5px] leading-relaxed font-semibold ${
                    fpState === 'done'
                      ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                      : 'bg-[#FFF9E8] text-[#6E4F12] border border-[#C8962E]/30'
                  }`}
                >
                  {fpMessage}
                </p>
              )}
            </>
          )}

          {/* The 🔔 in the bottom nav opens the unified inbox; this row keeps
              opening the reminder SETTINGS panel. */}
          <button type="button" className={row} onClick={() => go('notification-settings')}>
            <span className={iconChip}>
              <Bell className="w-[18px] h-[18px] text-[#C8962E]" />
            </span>
            <span className={rowLabel}>الإشعارات الذكية</span>
            <ChevronRight className={chevron} />
          </button>

          {/* Platform notices — unread dot mirrors the ☰ badge */}
          <button
            type="button"
            className={`${row} relative`}
            onClick={() => {
              setPanel(panel === 'notices' ? null : 'notices');
              onOpenNoticesPanel();
            }}
          >
            <span className={`${iconChip} relative`}>
              <Megaphone className="w-[18px] h-[18px] text-[#C8962E]" />
              {hasUnreadNotices && (
                <span className="absolute -top-0.5 -end-0.5 w-2.5 h-2.5 rounded-full bg-red-500 border-2 border-[#FBF8F0]" />
              )}
            </span>
            <span className={rowLabel}>إشعارات المنصة</span>
            {hasUnreadNotices && <span className="text-[10px] font-bold text-red-500 shrink-0">جديد</span>}
          </button>
          {panel === 'notices' && (
            <div className="pt-1.5 pb-1">
              {/* GeneralNotices renders inline — the notices screen itself */}
              <InlineNoticesSlot />
            </div>
          )}

          {/* Interface language (compact, above settings) */}
          <div className="pt-2.5 px-1">
            <div className="text-[10px] font-bold tracking-widest text-[#52615D]/70 px-2 mb-1.5">LANGUAGE · اللغة</div>
            {langPill}
          </div>

          {/* Super Admin — the owner only, surfaced by the server identity */}
          {isSuperAdmin && (
            <button
              type="button"
              className={`${row} mt-2 bg-gradient-to-l from-[#C8962E]/20 to-transparent border border-[#C8962E]/40`}
              onClick={() => go('superadmin')}
            >
              <span className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#F3CF68] to-[#C8962E] flex items-center justify-center shrink-0">
                <Shield className="w-[18px] h-[18px] text-[#041B18]" />
              </span>
              <span className={`${rowLabel} text-[#8A6414]`}>Super Admin — مالك المنصة</span>
              <ChevronRight className="w-4 h-4 text-[#C8962E]/70 rtl:rotate-180" />
            </button>
          )}

          {/* Settings — LAST menu item (owner request). Expandable subtree
              holds exactly: appearance, privacy, support center. */}
          <button
            type="button"
            className={row}
            onClick={() => setSettingsOpen((v) => !v)}
            aria-expanded={settingsOpen}
          >
            <span className={iconChip}>
              <SettingsIcon className="w-[18px] h-[18px] text-[#C8962E]" />
            </span>
            <span className={rowLabel}>الإعدادات</span>
            {settingsOpen ? <ChevronDown className="w-4 h-4 text-[#22332E]/35" /> : <ChevronRight className={chevron} />}
          </button>
          {settingsOpen && (
            <div className="ps-4 pe-1 py-1 space-y-0.5 border-s border-[#0D4A42]/15 ms-4">
              <button type="button" className={subRow} onClick={() => toggleTheme()}>
                {theme === 'dark' ? (
                  <Sun className="w-4 h-4 text-[#C8962E]/85" />
                ) : (
                  <Moon className="w-4 h-4 text-[#C8962E]/85" />
                )}
                <span className={subLabel}>{theme === 'dark' ? 'التبديل للوضع الفاتح' : 'التبديل للوضع الداكن'}</span>
              </button>

              {/* Privacy preferences — the approved five toggles (inline) */}
              <button
                type="button"
                className={subRow}
                onClick={() => setPrivacyOpen((v) => !v)}
                aria-expanded={privacyOpen}
              >
                <ShieldCheck className="w-4 h-4 text-[#C8962E]/85" />
                <span className={subLabel}>إعدادات الخصوصية</span>
                {privacyOpen ? <ChevronDown className="w-3.5 h-3.5 text-[#22332E]/35" /> : <ChevronRight className="w-3.5 h-3.5 text-[#22332E]/35 rtl:rotate-180" />}
              </button>
              {privacyOpen && (
                <div className="ps-3 py-1">
                  <PrivacyPrefsPanel />
                </div>
              )}

              {/* Support center — opens FULL screens now (owner request) */}
              <button
                type="button"
                className={subRow}
                onClick={() => setSupportOpen((v) => !v)}
                aria-expanded={supportOpen}
              >
                <LifeBuoy className="w-4 h-4 text-[#C8962E]/85" />
                <span className={subLabel}>مركز الدعم</span>
                {supportOpen ? <ChevronDown className="w-3.5 h-3.5 text-[#22332E]/35" /> : <ChevronRight className="w-3.5 h-3.5 text-[#22332E]/35 rtl:rotate-180" />}
              </button>
              {supportOpen && (
                <div className="ps-3 space-y-0.5 py-1">
                  <button type="button" className={subRow} onClick={() => go('help')}>
                    <LifeBuoy className="w-4 h-4 text-[#C8962E]/70" />
                    <span className="flex-1 text-[12px] text-[#33453F] font-medium">مركز المساعدة</span>
                  </button>
                  <button type="button" className={subRow} onClick={() => go('suggestions')}>
                    <FileText className="w-4 h-4 text-[#C8962E]/70" />
                    <span className="flex-1 text-[12px] text-[#33453F] font-medium">الاقتراحات</span>
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer: sign out THEN the legal rows (owner request — Duolingo style) */}
        <div className="px-3 py-3 border-t border-[#0D4A42]/12 space-y-0.5">
          {session && (
            <button
              type="button"
              className={`${row} text-red-600 hover:bg-red-50`}
              onClick={() => {
                void signOut();
                onClose();
              }}
            >
              <span className="w-9 h-9 rounded-xl bg-red-50 border border-red-200 flex items-center justify-center shrink-0">
                <LogOut className="w-[18px] h-[18px] text-red-500" />
              </span>
              <span className="flex-1 text-[13.5px] font-semibold text-red-600">تسجيل الخروج</span>
            </button>
          )}
          <button
            type="button"
            className={subRow}
            onClick={() => { onClose(); window.dispatchEvent(new CustomEvent('df-open-legal', { detail: 'terms' })); }}
          >
            <FileText className="w-4 h-4 text-[#C8962E]/80" />
            <span className={subLabel}>الشروط والأحكام</span>
          </button>
          <button
            type="button"
            className={subRow}
            onClick={() => { onClose(); window.dispatchEvent(new CustomEvent('df-open-legal', { detail: 'privacy' })); }}
          >
            <ShieldCheck className="w-4 h-4 text-[#C8962E]/80" />
            <span className={subLabel}>سياسة الخصوصية</span>
          </button>
          <button
            type="button"
            className={subRow}
            onClick={() => { onClose(); window.dispatchEvent(new CustomEvent('df-open-legal', { detail: 'declarations' })); }}
          >
            <ClipboardCheck className="w-4 h-4 text-[#C8962E]/80" />
            <span className={subLabel}>إقرارات المستخدم</span>
          </button>
          <p className="text-[10px] text-[#52615D]/70 px-3 pt-2">
            DeutschFlow 2027 · تعلم الألمانية من المصادر الرسمية
          </p>
        </div>
      </aside>
    </>
  );
}

// Inline slots render the shared privacy toggles / platform notices inside
// the expanding rows.
function InlineNoticesSlot() {
  return <GeneralNotices />;
}
