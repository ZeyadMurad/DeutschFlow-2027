import React, { useCallback, useEffect, useRef, useState } from 'react';
import { BadgeCheck, Fingerprint, Loader2, ShieldCheck, UserRound } from 'lucide-react';
import { BiometricCeremonyError, isPlatformAuthenticatorAvailable, useAuth } from '../../context/AuthContext';
import { BiometricApiError } from '../../services/api';
import type { UILanguage } from '../../types/media';
import {
  FingerprintScanOverlay,
  failureText,
  type ScanFailure,
  type ScanPhase,
} from './FingerprintScanOverlay';
import { GoogleAuthRow } from './GoogleAuthRow';
import { AuthPopupModal, type PopupView } from './AuthPopupModal';

const TEXT = {
  ar: {
    brand: 'بوابة DeutschFlow',
    subtitle: 'أنشئ حسابك مرة واحدة — وتابع تعلّمك من أي جهاز، محفوظاً للأبد',
    quickFp: 'الدخول السريع بالبصمة',
    quickFpSub: 'نقرة واحدة — يتعرف خادمك على بصمتك وينقلك لواجهتك مباشرة',
    openLogin: 'تسجيل الدخول',
    openLoginSub: 'اسم المستخدم + كلمة المرور',
    openRegister: 'إنشاء حساب',
    openRegisterSub: 'الاسم + الدولة + المستوى + البصمة',
    deletedBanner: 'تم حذف حسابك نهائياً من المنصة',
    working: 'جارٍ التحقق…',
    noSensor: 'لا يوجد قارئ بصمة متاح على هذا الجهاز.',
    googleDisabled: 'المواصلة بحساب Google (تتطلب تفعيل مفاتيح Google على الخادم)',
    unsupported:
      'متصفحك أو جهازك لا يدعم الدخول بالبصمة — يمكنك إنشاء حساب والدخول باسم المستخدم وكلمة المرور من الأزرار أدناه. للدخول بالبصمة افتح التطبيق في Chrome على أندرويد أو Safari على iPhone مباشرة وعلى عنوان يبدأ بـ https.',
    privacy:
      'خصوصيتك: لا تُخزَّن صورة البصمة إطلاقاً — جهازك نفسه يتحقق منها، والخادم يحفظ مفتاحاً تشفيرياً عاماً فقط وكلمة مرور مشفَّرة.',
  },
  de: {
    brand: 'DeutschFlow-Tor',
    subtitle: 'Einmal Konto erstellen — dein Lernen bleibt für immer, auf jedem Gerät',
    quickFp: 'Schneller Login per Fingerabdruck',
    quickFpSub: 'Ein Tipp — dein Server erkennt deinen Fingerabdruck und öffnet sofort',
    openLogin: 'Anmelden',
    openLoginSub: 'Benutzername + Passwort',
    openRegister: 'Konto erstellen',
    openRegisterSub: 'Name + Land + Niveau + Fingerabdruck',
    deletedBanner: 'Dein Konto wurde endgültig gelöscht',
    working: 'Wird geprüft…',
    noSensor: 'Kein Fingerabdruckleser auf diesem Gerät verfügbar.',
    googleDisabled: 'Mit Google fortfahren (erfordert Google-Schlüssel auf dem Server)',
    unsupported:
      'Dein Browser/Gerät unterstützt keinen Fingerabdruck-Login — Konto und Anmeldung funktionieren mit Benutzername und Passwort über die Buttons unten.',
    privacy:
      'Privatsphäre: Das Fingerabdruck-Bild wird nie gespeichert — der Server hält nur einen öffentlichen Schlüssel und ein gehashtes Passwort.',
  },
  en: {
    brand: 'DeutschFlow Gateway',
    subtitle: 'Create your account once — your learning is kept forever, on every device',
    quickFp: 'Fast fingerprint sign-in',
    quickFpSub: 'One tap — your server recognises your fingerprint and opens your workspace',
    openLogin: 'Sign in',
    openLoginSub: 'Username + password',
    openRegister: 'Create account',
    openRegisterSub: 'Name + country + level + fingerprint',
    deletedBanner: 'Your account has been permanently deleted',
    working: 'Verifying…',
    noSensor: 'No fingerprint reader available on this device.',
    googleDisabled: 'Continue with Google (requires Google keys on the server)',
    unsupported:
      'Your browser/device does not support fingerprint sign-in — account creation and sign-in work with username + password via the buttons below.',
    privacy:
      'Privacy: the fingerprint image is never stored — your device verifies it locally; the server keeps only a public key and a hashed password.',
  },
} as const;

const DELETED_FLAG = 'df_account_deleted_v1';
const SUCCESS_HOLD_MS = 1200;

interface AuthPanelProps {
  lang: UILanguage;
  onAuthenticated: () => void;
}

export const AuthPanel: React.FC<AuthPanelProps> = ({ lang, onAuthenticated }) => {
  const t = TEXT[lang];
  const dir = lang === 'ar' ? 'rtl' : 'ltr';
  const { biometricSupported, capabilities, loginWithFingerprint } = useAuth();
  const googleEnabled = capabilities?.google.enabled === true && capabilities?.database.configured === true;

  const [popupOpen, setPopupOpen] = useState(false);
  const [popupView, setPopupView] = useState<PopupView>('login');
  const [platformReady, setPlatformReady] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [inlineError, setInlineError] = useState<string | null>(null);
  const [closedFailure, setClosedFailure] = useState<ScanFailure | null>(null);
  const [scan, setScan] = useState<{ phase: ScanPhase; burstKey: number } | null>(null);
  const [deletedNotice, setDeletedNotice] = useState(false);
  const attemptRef = useRef(0);

  useEffect(() => {
    try {
      if (sessionStorage.getItem(DELETED_FLAG) === '1') {
        sessionStorage.removeItem(DELETED_FLAG);
        setDeletedNotice(true);
      }
    } catch {
      // Ignore
    }
  }, []);

  useEffect(() => {
    if (!biometricSupported) return;
    void isPlatformAuthenticatorAvailable().then(setPlatformReady);
  }, [biometricSupported]);

  // Username-less quick fingerprint sign-in: the server lists every known
  // credential, the device presents the matching passkey, done.
  const handleQuickFingerprint = useCallback(() => {
    if (platformReady === false) {
      setInlineError(t.noSensor);
      return;
    }
    const attempt = ++attemptRef.current;
    const isCurrent = () => attemptRef.current === attempt;
    setBusy(true);
    setInlineError(null);
    setClosedFailure(null);
    setScan({ phase: 'scanning', burstKey: 0 });
    void (async () => {
      try {
        await loginWithFingerprint(); // no username → device passkey decides
        if (!isCurrent()) return;
        setScan({ phase: 'success', burstKey: Date.now() });
        await new Promise((resolve) => setTimeout(resolve, SUCCESS_HOLD_MS));
        if (!isCurrent()) return;
        onAuthenticated();
      } catch (err) {
        if (!isCurrent()) return;
        setScan({ phase: 'error', burstKey: 0 });
        setClosedFailure(
          err instanceof BiometricCeremonyError
            ? { kind: err.reason }
            : err instanceof BiometricApiError
            ? { kind: 'server', message: lang === 'ar' ? err.message : undefined }
            : { kind: 'server' }
        );
      } finally {
        if (isCurrent()) setBusy(false);
      }
    })();
  }, [platformReady, loginWithFingerprint, onAuthenticated, lang, t.noSensor]);

  const handleCloseOverlay = useCallback(() => {
    attemptRef.current += 1;
    setBusy(false);
    setScan(null);
  }, []);

  const openPopup = useCallback((view: PopupView) => {
    setPopupView(view);
    setPopupOpen(true);
  }, []);

  const overlayClosedFailure = scan === null && closedFailure ? failureText(closedFailure, lang) : null;

  return (
    <>
      <FingerprintScanOverlay
        open={scan !== null}
        phase={scan?.phase ?? 'scanning'}
        lang={lang}
        burstKey={scan?.burstKey ?? 0}
        failure={closedFailure}
        failureCount={closedFailure ? 1 : 0}
        onRetry={handleQuickFingerprint}
        onReenroll={() => openPopup('register')}
        onClose={handleCloseOverlay}
      />

      <AuthPopupModal
        open={popupOpen}
        lang={lang}
        initialView={popupView}
        onClose={() => setPopupOpen(false)}
        onAuthenticated={onAuthenticated}
        onQuickFingerprint={() => {
          setPopupOpen(false);
          handleQuickFingerprint();
        }}
      />

      <div
        dir={dir}
        className="df-card w-full max-w-md mx-auto rounded-3xl border border-[#0D4A42]/18 dark:border-[#3EF2DF]/28 bg-white/95 dark:bg-[#062924]/95 shadow-xl backdrop-blur-sm overflow-hidden"
      >
        {/* Header */}
        <div className="px-5 pt-5 pb-4 bg-gradient-to-b from-[#0E4F47]/12 to-transparent">
          <div className="flex items-center gap-3">
            <span className="w-11 h-11 rounded-2xl bg-gradient-to-br from-[#0E4F47] to-[#052522] border border-[#3EF2DF]/30 flex items-center justify-center shrink-0">
              <Fingerprint className="w-5.5 h-5.5 text-[#E8C35A]" />
            </span>
            <div className="min-w-0">
              <h2 className="text-base font-extrabold text-[#093D38] dark:text-white">{t.brand}</h2>
              <p className="text-[11px] text-[#52615D] dark:text-[#A4C8C1] leading-snug">{t.subtitle}</p>
            </div>
          </div>

          {deletedNotice && (
            <div className="mt-4 flex items-center gap-2 rounded-xl bg-emerald-50 dark:bg-emerald-900/30 border border-emerald-300 dark:border-emerald-600/50 px-3.5 py-3">
              <BadgeCheck className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <p className="text-xs font-bold text-emerald-800 dark:text-emerald-300">{t.deletedBanner}</p>
            </div>
          )}

          {!biometricSupported && (
            <div className="mt-4 flex items-start gap-2 rounded-xl border border-[#C8962E]/25 bg-[#FFF9E8]/70 dark:bg-[#03201D]/70 px-3.5 py-3">
              <ShieldCheck className="w-4 h-4 mt-0.5 shrink-0 text-[#C8962E]" />
              <p className="text-[11px] leading-relaxed text-[#6E4F12] dark:text-[#FBE8A6]">{t.unsupported}</p>
            </div>
          )}

          {/* Quick fingerprint — the one-tap entry */}
          {biometricSupported && (
            <button
              type="button"
              onClick={handleQuickFingerprint}
              disabled={busy}
              className="group mt-4 w-full rounded-2xl p-4 flex flex-col items-center gap-2.5 cursor-pointer transition-all border-2 border-[#0D4A42]/16 dark:border-[#3EF2DF]/30 bg-gradient-to-b from-[#0E4F47]/10 to-[#052522]/12 hover:border-[#E8C35A] hover:shadow-[0_10px_30px_rgba(212,175,55,0.25)] active:scale-[0.98] disabled:opacity-60"
            >
              <span className="relative w-20 h-20 rounded-full flex items-center justify-center bg-gradient-to-br from-[#0E4F47] to-[#041B18] border-2 border-[#3EF2DF]/40 group-hover:border-[#E8C35A] transition-colors">
                <Fingerprint
                  className={`w-11 h-11 ${busy ? 'text-[#E8C35A] animate-pulse' : 'text-[#7FF9EB] group-hover:text-[#E8C35A] transition-colors'}`}
                  strokeWidth={1.4}
                />
              </span>
              <span className="text-sm font-bold text-[#093D38] dark:text-white">{busy ? t.working : t.quickFp}</span>
              <span className="text-[10px] text-[#52615D] dark:text-[#A4C8C1] leading-snug">{t.quickFpSub}</span>
            </button>
          )}

          {platformReady === false && biometricSupported && (
            <p className="mt-2 text-[11px] text-[#C8962E] dark:text-[#E8C35A] leading-relaxed">{t.noSensor}</p>
          )}
        </div>

        {/* Body: popup triggers */}
        <div className="px-5 pb-4 space-y-3">
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => openPopup('login')}
              className="rounded-2xl border-2 border-[#0D4A42]/16 dark:border-[#3EF2DF]/30 bg-white dark:bg-[#03201D] px-3 py-3 hover:border-[#E8C35A] transition-colors cursor-pointer text-start"
            >
              <span className="flex items-center gap-1.5 text-xs font-extrabold text-[#093D38] dark:text-white">
                <UserRound className="w-3.5 h-3.5 text-[#E8C35A]" /> {t.openLogin}
              </span>
              <span className="block mt-1 text-[10px] text-[#52615D] dark:text-[#A4C8C1]">{t.openLoginSub}</span>
            </button>
            <button
              type="button"
              onClick={() => openPopup('register')}
              className="rounded-2xl border-2 border-[#E8C35A]/55 bg-[#FFF9E8]/80 dark:bg-[#3A2E05]/40 px-3 py-3 hover:border-[#C8962E] transition-colors cursor-pointer text-start"
            >
              <span className="flex items-center gap-1.5 text-xs font-extrabold text-[#093D38] dark:text-[#E8C35A]">
                <Fingerprint className="w-3.5 h-3.5 text-[#C8962E] dark:text-[#E8C35A]" /> {t.openRegister}
              </span>
              <span className="block mt-1 text-[10px] text-[#6E4F12] dark:text-[#FBE8A6]/85">{t.openRegisterSub}</span>
            </button>
          </div>

          {inlineError && (
            <div role="alert" className="text-xs text-[#B3261E] dark:text-[#FFB4AB] bg-[#B3261E]/8 rounded-lg px-3 py-2 leading-relaxed">
              {inlineError}
            </div>
          )}
          {overlayClosedFailure && (
            <div role="alert" className="text-xs text-[#B3261E] dark:text-[#FFB4AB] bg-[#B3261E]/8 rounded-lg px-3 py-2 leading-relaxed">
              <span className="font-semibold">{overlayClosedFailure.title}.</span> {overlayClosedFailure.sub}
            </div>
          )}
        </div>

        {/* Google row + privacy */}
        <div className="px-5 pb-5 space-y-3">
          {googleEnabled ? (
            <GoogleAuthRow lang={lang} onAuthenticated={onAuthenticated} />
          ) : (
            <button
              type="button"
              disabled
              title={t.googleDisabled}
              className="w-full inline-flex items-center justify-center gap-2.5 rounded-xl border-2 border-[#0D4A42]/15 dark:border-white/15 bg-white dark:bg-[#03201D] px-4 py-2.5 text-xs font-bold text-[#52615D] dark:text-[#A4C8C1] opacity-70 cursor-not-allowed"
            >
              <svg viewBox="0 0 24 24" className="w-4 h-4" aria-hidden="true">
                <path fill="#4285F4" d="M23.5 12.3c0-.9-.1-1.5-.3-2.2H12v4.1h6.5c-.1 1.1-.8 2.7-2.4 3.8l3.7 2.9c2.3-2.1 3.7-5.1 3.7-8.6z" />
                <path fill="#34A853" d="M12 24c3.2 0 5.9-1.1 7.9-2.9l-3.7-2.9c-1 .7-2.4 1.2-4.2 1.2-3.1 0-5.8-2.1-6.8-5l-3.9 3C3.3 21.3 7.3 24 12 24z" />
                <path fill="#FBBC05" d="M5.2 14.4c-.2-.7-.4-1.5-.4-2.4s.1-1.7.4-2.4l-3.9-3C.5 8.2 0 10 0 12s.5 3.8 1.3 5.4l3.9-3z" />
                <path fill="#EA4335" d="M12 4.7c1.8 0 3 .8 3.7 1.4l3.3-3.2C17.9 1.1 15.2 0 12 0 7.3 0 3.3 2.7 1.3 6.6l3.9 3c1-2.9 3.7-4.9 6.8-4.9z" />
              </svg>
              {t.googleDisabled}
            </button>
          )}
          <p className="text-[10px] leading-relaxed text-[#52615D]/80 dark:text-[#A4C8C1]/75">
            {t.privacy}
          </p>
        </div>
      </div>

      {busy && (
        <span className="sr-only" aria-live="polite">
          <Loader2 /> {t.working}
        </span>
      )}
    </>
  );
};
