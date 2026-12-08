import React, { useCallback, useEffect, useState } from 'react';
import { BiometricCeremonyError, useAuth } from '../../context/AuthContext';
import { BiometricApiError } from '../../services/api';
import type { UILanguage } from '../../types/media';
import { GoogleAuthRow } from './GoogleAuthRow';
import { AuthPopupModal, type PopupView } from './AuthPopupModal';

const TEXT = {
  ar: {
    brand: 'بوابة DeutschFlow',
    subtitle: 'أنشئ حسابك مرة واحدة — وتابع تعلّمك من أي جهاز، محفوظاً للأبد',
    openLogin: 'تسجيل الدخول',
    openLoginSub: 'اسم المستخدم أو البريد + كلمة المرور',
    openRegister: 'إنشاء حساب',
    openRegisterSub: 'الاسم + البريد + الدولة + المستوى + كلمة المرور',
    quickFp: 'الدخول السريع بالبصمة',
    fpNotEnabled: 'لم يتم تفعيل خيار الدخول بالبصمة على هذا الجهاز — سجّل حسابك أولاً ثم فعّل الخيار من القائمة الجانبية ☰.',
    fpNoAccount: 'هذا الحساب غير مسجل على المنصة — أنشئ حساباً حقيقياً أولاً ثم فعّل البصمة من القائمة الجانبية ☰.',
    fpUnknown: 'لم يتعرّف الخادم على هذه البصمة — فعّل الدخول بالبصمة لحسابك من القائمة الجانبية ☰.',
    fpGeneric: 'تعذر التعرف على البصمة. أعد المحاولة.',
    deletedBanner: 'تم حذف حسابك نهائياً من المنصة',
    working: 'جارٍ التحقق…',
    noSensor: 'لا يوجد قارئ بصمة متاح على هذا الجهاز.',
    googleDisabled: 'المواصلة بحساب Google (تتطلب تفعيل مفاتيح Google على الخادم)',
    privacy: 'خصوصيتك: البصمة لا تُخزَّن إطلاقاً — جهازك يتحقق منها، وكلمة مرورك مشفَّرة لدينا.',
  },
  de: {
    brand: 'DeutschFlow-Tor',
    subtitle: 'Einmal Konto erstellen — dein Lernen bleibt für immer, auf jedem Gerät',
    openLogin: 'Anmelden',
    openLoginSub: 'Benutzername oder E-Mail + Passwort',
    openRegister: 'Konto erstellen',
    openRegisterSub: 'Name + E-Mail + Land + Niveau + Passwort',
    quickFp: 'Schneller Login per Fingerabdruck',
    fpNotEnabled: 'Fingerabdruck-Login ist auf diesem Gerät nicht aktiviert — registriere zuerst dein Konto und aktiviere die Option im Seitenmenü ☰.',
    fpNoAccount: 'Dieses Konto ist auf der Plattform nicht registriert — erstelle zuerst ein echtes Konto.',
    fpUnknown: 'Der Server kennt diesen Fingerabdruck nicht — aktiviere den Login im Seitenmenü ☰.',
    fpGeneric: 'Fingerabdruck konnte nicht erkannt werden. Bitte erneut versuchen.',
    deletedBanner: 'Dein Konto wurde endgültig gelöscht',
    working: 'Wird geprüft…',
    noSensor: 'Kein Fingerabdruckleser auf diesem Gerät verfügbar.',
    googleDisabled: 'Mit Google fortfahren (erfordert Google-Schlüssel auf dem Server)',
    privacy: 'Privatsphäre: Der Fingerabdruck wird nie gespeichert — dein Gerät prüft ihn, dein Passwort bleibt gehasht.',
  },
  en: {
    brand: 'DeutschFlow Gateway',
    subtitle: 'Create your account once — your learning is kept forever, on every device',
    openLogin: 'Sign in',
    openLoginSub: 'Username or email + password',
    openRegister: 'Create account',
    openRegisterSub: 'Name + email + country + level + password',
    quickFp: 'Fast fingerprint sign-in',
    fpNotEnabled: 'Fingerprint sign-in is not enabled on this device — register your account first, then enable it from the side menu ☰.',
    fpNoAccount: 'This account is not registered on the platform — create a real account first.',
    fpUnknown: 'The server does not recognise this fingerprint — enable it for your account from the side menu ☰.',
    fpGeneric: 'Could not recognise the fingerprint. Please try again.',
    deletedBanner: 'Your account has been permanently deleted',
    working: 'Verifying…',
    noSensor: 'No fingerprint reader available on this device.',
    googleDisabled: 'Continue with Google (requires Google keys on the server)',
    privacy: 'Privacy: the fingerprint is never stored — your device verifies it, and your password stays hashed.',
  },
} as const;

const DELETED_FLAG = 'df_account_deleted_v1';

interface AuthPanelProps {
  lang: UILanguage;
  onAuthenticated: () => void;
}

export const AuthPanel: React.FC<AuthPanelProps> = ({ lang, onAuthenticated }) => {
  const t = TEXT[lang];
  const dir = lang === 'ar' ? 'rtl' : 'ltr';
  const { biometricSupported, capabilities, loginWithFingerprint, biometricEnabledFlag } = useAuth();
  const googleEnabled = capabilities?.google.enabled === true && capabilities?.database.configured === true;

  const [popupOpen, setPopupOpen] = useState(false);
  const [popupView, setPopupView] = useState<PopupView>('login');
  const [deletedNotice, setDeletedNotice] = useState(false);
  const [fpNotice, setFpNotice] = useState<string | null>(null);
  const [fpBusy, setFpBusy] = useState(false);

  // Owner requirement: the sign-in card IS the landing experience — it opens
  // the moment the visitor arrives (the gateway card behind stays for
  // reopening after the visitor closes it). One exception: right after an
  // account deletion the confirmation banner must be seen first, so the
  // popup stays closed on that return visit.
  useEffect(() => {
    let justDeleted = false;
    try {
      if (sessionStorage.getItem(DELETED_FLAG) === '1') {
        sessionStorage.removeItem(DELETED_FLAG);
        justDeleted = true;
        setDeletedNotice(true);
      }
    } catch {
      // Ignore
    }
    if (!justDeleted) setPopupOpen(true);
  }, []);

  // Quick fingerprint — gated on the side-menu opt-in (owner flow): a device
  // that never opted in can never enter through biometrics alone.
  const handleQuickFingerprint = useCallback(async () => {
    setFpNotice(null);
    if (!biometricSupported) {
      setFpNotice(t.noSensor);
      return;
    }
    if (!biometricEnabledFlag) {
      setFpNotice(t.fpNotEnabled);
      return;
    }
    setFpBusy(true);
    try {
      await loginWithFingerprint();
      onAuthenticated();
    } catch (err) {
      if (err instanceof BiometricApiError) {
        if (err.code === 'USERNAME_NOT_FOUND' || err.code === 'NOT_ENROLLED' || err.code === 'UNKNOWN_CREDENTIAL') {
          setFpNotice(t.fpNoAccount);
        } else {
          setFpNotice(err.message || t.fpUnknown);
        }
      } else if (err instanceof BiometricCeremonyError) {
        setFpNotice(err.reason === 'unavailable' ? t.fpGeneric : t.fpUnknown);
      } else {
        setFpNotice(t.fpGeneric);
      }
    } finally {
      setFpBusy(false);
    }
  }, [biometricSupported, biometricEnabledFlag, loginWithFingerprint, onAuthenticated, t]);

  const openPopup = useCallback((view: PopupView) => {
    setPopupView(view);
    setPopupOpen(true);
  }, []);

  return (
    <>
      <AuthPopupModal
        open={popupOpen}
        lang={lang}
        initialView={popupView}
        onClose={() => setPopupOpen(false)}
        onAuthenticated={onAuthenticated}
      />

      <div
        dir={dir}
        className="df-card w-full max-w-md mx-auto rounded-3xl border border-[#0D4A42]/18 dark:border-[#3EF2DF]/28 bg-white/95 dark:bg-[#062924]/95 shadow-xl backdrop-blur-sm overflow-hidden"
      >
        {/* Header */}
        <div className="px-5 pt-5 pb-4 bg-gradient-to-b from-[#0E4F47]/12 to-transparent">
          {deletedNotice && (
            <div className="mb-3 flex items-center gap-2 rounded-xl bg-emerald-50 dark:bg-emerald-900/30 border border-emerald-300 dark:border-emerald-600/50 px-3.5 py-3">
              <span className="text-emerald-600 dark:text-emerald-400 text-lg leading-none">✓</span>
              <p className="text-xs font-bold text-emerald-800 dark:text-emerald-300">{t.deletedBanner}</p>
            </div>
          )}
          <h2 className="text-base font-extrabold text-[#093D38] dark:text-white">{t.brand}</h2>
          <p className="text-[11px] text-[#52615D] dark:text-[#A4C8C1] leading-snug mt-0.5">{t.subtitle}</p>
        </div>

        {/* Body: the two primary entries — sign in / create account */}
        <div className="px-5 pb-4 space-y-3">
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => openPopup('login')}
              className="rounded-2xl border-2 border-[#0D4A42]/16 dark:border-[#3EF2DF]/30 bg-white dark:bg-[#03201D] px-3 py-3.5 hover:border-[#E8C35A] transition-colors cursor-pointer text-start"
            >
              <span className="flex items-center gap-1.5 text-xs font-extrabold text-[#093D38] dark:text-white">
                <span className="text-[#E8C35A]">›</span> {t.openLogin}
              </span>
              <span className="block mt-1 text-[10px] text-[#52615D] dark:text-[#A4C8C1]">{t.openLoginSub}</span>
            </button>
            <button
              type="button"
              onClick={() => openPopup('register')}
              className="rounded-2xl border-2 border-[#E8C35A]/55 bg-[#FFF9E8]/80 dark:bg-[#3A2E05]/40 px-3 py-3.5 hover:border-[#C8962E] transition-colors cursor-pointer text-start"
            >
              <span className="flex items-center gap-1.5 text-xs font-extrabold text-[#B8821D] dark:text-[#E8C35A]">
                <span>＋</span> {t.openRegister}
              </span>
              <span className="block mt-1 text-[10px] text-[#6E4F12] dark:text-[#FBE8A6]/85">{t.openRegisterSub}</span>
            </button>
          </div>

          {/* Quick fingerprint — secondary, opt-in gated */}
          <button
            type="button"
            onClick={() => void handleQuickFingerprint()}
            disabled={fpBusy}
            className="w-full inline-flex items-center justify-center gap-2 rounded-xl border-2 border-[#3EF2DF]/35 dark:border-[#3EF2DF]/30 bg-[#0E4F47]/8 dark:bg-white/5 px-4 py-2.5 text-xs font-bold text-[#0E4F47] dark:text-[#7FF9EB] hover:border-[#E8C35A] transition-colors cursor-pointer disabled:opacity-55"
          >
            <svg viewBox="0 0 24 24" className={`w-4 h-4 ${fpBusy ? 'animate-pulse' : ''}`} fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
              <path d="M12 11a3 3 0 0 1 3 3c0 2.2-.5 4.3-1.4 6" strokeLinecap="round" />
              <path d="M8.5 13.5A6 6 0 0 1 12 8a6 6 0 0 1 6 6c0 1.2-.1 2.4-.4 3.5" strokeLinecap="round" />
              <path d="M6 10a7.5 7.5 0 0 1 12-2.5" strokeLinecap="round" />
              <path d="M4.5 15c.3 1.6.9 3 1.8 4.2" strokeLinecap="round" />
              <path d="M12 21c.5-1.6.8-3.3.8-5" strokeLinecap="round" />
            </svg>
            {fpBusy ? t.working : t.quickFp}
          </button>

          {fpNotice && (
            <div role="alert" className="rounded-lg px-3 py-2.5 bg-[#FFF9E8]/90 dark:bg-[#3A2E05]/45 border border-[#C8962E]/35">
              <p className="text-xs font-semibold text-[#6E4F12] dark:text-[#FBE8A6] leading-relaxed">{fpNotice}</p>
              <button
                type="button"
                onClick={() => openPopup('register')}
                className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-[#093D38] dark:bg-[#E8C35A] px-3 py-1.5 text-[11px] font-bold text-white dark:text-[#041B18] cursor-pointer"
              >
                {lang === 'de' ? 'Konto erstellen' : lang === 'en' ? 'Create an account' : 'إنشاء حساب الآن'}
              </button>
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
    </>
  );
};
