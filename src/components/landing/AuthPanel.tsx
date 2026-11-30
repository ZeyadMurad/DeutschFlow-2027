import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BadgeCheck, Check, Fingerprint, Globe, GraduationCap, Loader2, ShieldCheck, UserRound } from 'lucide-react';
import {
  BiometricCeremonyError,
  isPlatformAuthenticatorAvailable,
  useAuth,
} from '../../context/AuthContext';
import { BiometricApiError } from '../../services/api';
import { checkUsernameAvailable } from '../../services/accountApi';
import type { CEFRLevel, UILanguage } from '../../types/media';
import {
  FingerprintScanOverlay,
  failureText,
  type ScanFailure,
  type ScanPhase,
} from './FingerprintScanOverlay';
import { GoogleAuthRow } from './GoogleAuthRow';

const TEXT = {
  ar: {
    brand: 'بوابة DeutschFlow',
    subtitle: 'أنشئ حسابك مرة واحدة — وتابع تعلّمك من أي جهاز، محفوظاً للأبد',
    tabLogin: 'تسجيل دخول',
    tabRegister: 'إنشاء حساب',
    // login tab
    loginTitle: 'مرحباً بعودتك',
    loginDesc: 'أدخل اسم المستخدم نفسه الذي سجّلت به، ثم أكمل البصمة.',
    usernameLabel: 'اسم المستخدم',
    usernamePlaceholder: 'zayad_2027',
    fingerprintNeeded: 'أدخل اسم المستخدم أولاً ثم اضغط زر البصمة.',
    loginBtn: 'اضغط للدخول بالبصمة',
    // register tab
    registerTitle: 'أنشئ حسابك في دقيقة',
    registerDesc: 'اسم مستخدم فريد + دولتك + مستواك، ثم بصمة جهازك — وحسابك يُحفظ دائماً.',
    usernameHint: '3–32 حرفاً إنجليزياً صغيراً أو أرقاماً أو _ أو .',
    checking: 'جارٍ التحقق…',
    available: 'الاسم متاح ✓',
    taken: 'الاسم محجوز — اختر غيره',
    invalid: 'الاسم غير صالح',
    countryLabel: 'اختر دولتك',
    countryPlaceholder: '— اختر من القائمة —',
    levelLabel: 'مستواك في الألمانية',
    levelPlaceholder: '— اختر المستوى —',
    levelHint: 'A0 مبتدئ تماماً → C2 متقدم',
    fingerprintStep: 'الخطوة الأخيرة: بصمة يدك',
    fingerprintDesc:
      'اضغط الزر وأكمل طلب البصمة من جهازك بالإصبع الذي تفتح به هاتفك. عند ظهور إشارة ✓ يكون حسابك قد أُنشئ وحُفظ بأمان.',
    registerBtn: 'تسجيل البصمة وإكمال التسجيل',
    // shared
    working: 'جارٍ التحقق…',
    fingerprintMismatch: 'لم يتم التعرف على البصمة. تأكد من استخدام نفس بصمة اليد التي سجّلت بها حسابك.',
    deletedBanner: 'تم حذف حسابك نهائياً من المنصة',
    googleDisabled: 'المواصلة بحساب Google (تتطلب تفعيل مفاتيح Google على الخادم)',
    privacy:
      'خصوصيتك: لا تُخزَّن صورة البصمة إطلاقاً — جهازك نفسه يتحقق منها، والخادم يحفظ مفتاحاً تشفيرياً عاماً فقط.',
    unsupported:
      'متصفحك أو جهازك لا يدعم الدخول بالبصمة. افتح التطبيق في Chrome على أندرويد أو Safari على iPhone مباشرة (وليس من داخل تطبيق آخر) وعلى عنوان يبدأ بـ https.',
    noPlatform: 'لا يوجد قارئ بصمة متاح على هذا الجهاز.',
    loginNoAccount: 'ليس لديك حساب بعد؟ أنشئ حساباً من تبويب «إنشاء حساب» أعلاه.',
  },
  de: {
    brand: 'DeutschFlow-Tor',
    subtitle: 'Einmal Konto erstellen — dein Lernen bleibt für immer, auf jedem Gerät',
    tabLogin: 'Anmelden',
    tabRegister: 'Konto erstellen',
    loginTitle: 'Willkommen zurück',
    loginDesc: 'Gib denselben Benutzernamen ein und bestätige mit deinem Fingerabdruck.',
    usernameLabel: 'Benutzername',
    usernamePlaceholder: 'zayad_2027',
    fingerprintNeeded: 'Benutzernamen eingeben, dann den Fingerabdruck-Button tippen.',
    loginBtn: 'Zum Anmelden tippen',
    registerTitle: 'Konto in einer Minute',
    registerDesc: 'Eindeutiger Name + Land + Niveau, dann dein Fingerabdruck — für immer gespeichert.',
    usernameHint: '3–32 Zeichen: Kleinbuchstaben, Zahlen, _ oder .',
    checking: 'Prüfe…',
    available: 'Name verfügbar ✓',
    taken: 'Name vergeben — bitte anderen wählen',
    invalid: 'Name ungültig',
    countryLabel: 'Land wählen',
    countryPlaceholder: '— aus der Liste wählen —',
    levelLabel: 'Dein Deutsch-Niveau',
    levelPlaceholder: '— Niveau wählen —',
    levelHint: 'A0 Anfänger → C2 Fortgeschritten',
    fingerprintStep: 'Letzter Schritt: dein Fingerabdruck',
    fingerprintDesc:
      'Tippe auf die Schaltfläche und bestätige die Abfrage deines Geräts. Erscheint das ✓, ist dein Konto erstellt und sicher gespeichert.',
    registerBtn: 'Fingerabdruck registrieren & abschließen',
    working: 'Wird geprüft…',
    fingerprintMismatch: 'Fingerabdruck nicht erkannt. Nutze denselben Finger wie bei der Registrierung.',
    deletedBanner: 'Dein Konto wurde endgültig gelöscht',
    googleDisabled: 'Mit Google fortfahren (erfordert Google-Schlüssel auf dem Server)',
    privacy:
      'Privatsphäre: Das Fingerabdruck-Bild wird nie gespeichert — der Server hält nur einen öffentlichen Schlüssel.',
    unsupported:
      'Dein Browser/Gerät unterstützt keine Fingerabdruck-Anmeldung. Nutze Chrome (Android) oder Safari (iPhone) direkt auf einer https-Adresse.',
    noPlatform: 'Kein Fingerabdruckleser auf diesem Gerät verfügbar.',
    loginNoAccount: 'Noch kein Konto? Erstelle eins im Tab „Konto erstellen“.',
  },
  en: {
    brand: 'DeutschFlow Gateway',
    subtitle: 'Create your account once — your learning is kept forever, on every device',
    tabLogin: 'Sign in',
    tabRegister: 'Create account',
    loginTitle: 'Welcome back',
    loginDesc: 'Enter the same username you registered with, then complete the fingerprint.',
    usernameLabel: 'Username',
    usernamePlaceholder: 'zayad_2027',
    fingerprintNeeded: 'Enter your username first, then tap the fingerprint button.',
    loginBtn: 'Tap to sign in with fingerprint',
    registerTitle: 'Create your account in a minute',
    registerDesc: 'A unique username + your country + your level, then your device fingerprint — saved forever.',
    usernameHint: '3–32 chars: lowercase letters, numbers, _ or .',
    checking: 'Checking…',
    available: 'Username available ✓',
    taken: 'Username taken — pick another',
    invalid: 'Username invalid',
    countryLabel: 'Choose your country',
    countryPlaceholder: '— choose from the list —',
    levelLabel: 'Your German level',
    levelPlaceholder: '— choose a level —',
    levelHint: 'A0 beginner → C2 advanced',
    fingerprintStep: 'Last step: your fingerprint',
    fingerprintDesc:
      'Tap the button and approve your device prompt with the finger you unlock your phone with. When the ✓ appears, your account is created and safely stored.',
    registerBtn: 'Register fingerprint & finish',
    working: 'Verifying…',
    fingerprintMismatch: 'Fingerprint not recognised. Use the same finger you enrolled your account with.',
    deletedBanner: 'Your account has been permanently deleted',
    googleDisabled: 'Continue with Google (requires Google keys on the server)',
    privacy:
      'Privacy: the fingerprint image is never stored — your device verifies it locally, the server keeps only a public key.',
    unsupported:
      'Your browser/device does not support fingerprint sign-in. Use Chrome (Android) or Safari (iPhone) directly on an https address.',
    noPlatform: 'No fingerprint reader available on this device.',
    loginNoAccount: "No account yet? Create one in the 'Create account' tab above.",
  },
} as const;

const LEVELS = ['A0', 'A1', 'A2', 'B1', 'B2', 'C1', 'C2'] as CEFRLevel[];
const USERNAME_RE = /^[a-z0-9_.]{3,32}$/;
const ARABIC_LETTERS = /[\u0600-\u06FF]/;
const DELETED_FLAG = 'df_account_deleted_v1';
const SUCCESS_HOLD_MS = 1200;

interface AuthPanelProps {
  lang: UILanguage;
  onAuthenticated: () => void;
}

export const AuthPanel: React.FC<AuthPanelProps> = ({ lang, onAuthenticated }) => {
  const t = TEXT[lang];
  const dir = lang === 'ar' ? 'rtl' : 'ltr';
  const {
    session,
    biometricSupported,
    hasLocalHint,
    capabilities,
    registerFingerprint,
    loginWithFingerprint,
  } = useAuth();

  // First-time visitors cannot sign in (no account yet) — they see "create".
  // Returning devices default to the sign-in tab.
  const [tab, setTab] = useState<'login' | 'register'>(hasLocalHint ? 'login' : 'register');
  const [platformReady, setPlatformReady] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [inlineError, setInlineError] = useState<string | null>(null);
  const [closedFailure, setClosedFailure] = useState<ScanFailure | null>(null);
  const [scan, setScan] = useState<{ phase: ScanPhase; burstKey: number } | null>(null);
  const [deletedNotice, setDeletedNotice] = useState(false);

  // login tab state
  const [loginUsername, setLoginUsername] = useState('');

  // register tab state
  const [regUsername, setRegUsername] = useState('');
  const [usernameState, setUsernameState] = useState<'idle' | 'checking' | 'available' | 'taken' | 'invalid'>('idle');
  const [country, setCountry] = useState('');
  const [level, setLevel] = useState<CEFRLevel | ''>('');

  const attemptRef = useRef(0);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    try {
      if (sessionStorage.getItem(DELETED_FLAG) === '1') {
        sessionStorage.removeItem(DELETED_FLAG);
        setDeletedNotice(true);
        setTab('register'); // the account is gone — registration is the way back
      }
    } catch {
      // Ignore
    }
  }, []);

  useEffect(() => {
    if (!biometricSupported) return;
    void isPlatformAuthenticatorAvailable().then(setPlatformReady);
  }, [biometricSupported]);

  // Live username availability (register tab) — debounced like the wizard
  const regUsernameValid = useMemo(
    () => USERNAME_RE.test(regUsername) && /^[a-z0-9_]/.test(regUsername) && !regUsername.endsWith('.'),
    [regUsername]
  );
  useEffect(() => {
    if (!regUsernameValid) {
      setUsernameState(regUsername ? 'invalid' : 'idle');
      return;
    }
    if (debounceRef.current) clearTimeout(debounceRef.current);
    setUsernameState('checking');
    debounceRef.current = setTimeout(() => {
      void checkUsernameAvailable(regUsername)
        .then((res) => setUsernameState(res.available ? 'available' : 'taken'))
        .catch(() => setUsernameState('idle'));
    }, 450);
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [regUsername, regUsernameValid]);

  const registerReady = regUsernameValid && usernameState === 'available' && Boolean(country) && Boolean(level);
  const loginUsernameValid = USERNAME_RE.test(loginUsername);

  const describeFailure = useCallback(
    (err: unknown): ScanFailure => {
      if (err instanceof BiometricCeremonyError) {
        return { kind: err.reason };
      }
      if (err instanceof BiometricApiError) {
        if (err.code === 'CHALLENGE_EXPIRED') return { kind: 'expired' };
        if (err.code === 'RATE_LIMITED') return { kind: 'rateLimited' };
        // The server checked the fingerprint and did not accept it — the
        // dedicated message from the owner's spec, not a generic one.
        if (err.status === 401 || err.code === 'UNKNOWN_CREDENTIAL') {
          return { kind: 'rejected', message: lang === 'ar' ? t.fingerprintMismatch : undefined };
        }
        return { kind: 'server', message: lang === 'ar' ? err.message : undefined };
      }
      const message = err instanceof Error ? err.message : '';
      return { kind: 'server', message: lang === 'ar' && ARABIC_LETTERS.test(message) ? message : undefined };
    },
    [lang, t.fingerprintMismatch]
  );

  const finishWithOverlay = useCallback(
    async (action: () => Promise<void>) => {
      if (platformReady === false) {
        setInlineError(t.noPlatform);
        return;
      }
      const attempt = ++attemptRef.current;
      const isCurrent = () => attemptRef.current === attempt;
      setBusy(true);
      setInlineError(null);
      setClosedFailure(null);
      setScan({ phase: 'scanning', burstKey: 0 });
      try {
        await action();
        if (!isCurrent()) return;
        setScan({ phase: 'success', burstKey: Date.now() });
        await new Promise((resolve) => setTimeout(resolve, SUCCESS_HOLD_MS));
        if (!isCurrent()) return;
        onAuthenticated();
      } catch (err) {
        if (!isCurrent()) return;
        // Account-level answers (unknown username, no passkey, taken name)
        // belong inline under the form — they never needed the device at all.
        if (
          err instanceof BiometricApiError &&
          (err.code === 'USERNAME_NOT_FOUND' || err.code === 'NO_PASSKEY_FOR_USER' || err.code === 'USERNAME_TAKEN')
        ) {
          setScan(null);
          setInlineError(err.message);
          return;
        }
        setClosedFailure(describeFailure(err));
        setScan({ phase: 'error', burstKey: 0 });
      } finally {
        if (isCurrent()) setBusy(false);
      }
    },
    [platformReady, describeFailure, onAuthenticated, t.noPlatform]
  );

  const handleLogin = useCallback(() => {
    if (!loginUsernameValid) {
      setInlineError(t.fingerprintNeeded);
      return;
    }
    void finishWithOverlay(() => loginWithFingerprint({ username: loginUsername }));
  }, [loginUsernameValid, loginUsername, finishWithOverlay, loginWithFingerprint, t.fingerprintNeeded]);

  const handleRegister = useCallback(() => {
    if (!registerReady || !level) {
      return;
    }
    void finishWithOverlay(() =>
      registerFingerprint(regUsername, lang === 'ar' ? 'تسجيل من بوابة الحساب' : 'Account gateway', {
        username: regUsername,
        country,
        german_level: level,
      })
    );
  }, [registerReady, level, finishWithOverlay, registerFingerprint, regUsername, country, lang]);

  const handleCloseOverlay = useCallback(() => {
    attemptRef.current += 1;
    setBusy(false);
    setScan(null);
  }, []);

  const countries = capabilities?.countries || [];
  const googleEnabled = capabilities?.google.enabled === true;

  if (!biometricSupported) {
    return (
      <div
        className="df-card rounded-2xl p-4 border border-[#C8962E]/25 bg-[#FFF9E8]/70 dark:bg-[#03201D]/70 text-xs leading-relaxed text-[#6E4F12] dark:text-[#FBE8A6]"
        dir={dir}
      >
        <div className="flex items-start gap-2.5">
          <ShieldCheck className="w-4 h-4 mt-0.5 shrink-0" />
          <p>{t.unsupported}</p>
        </div>
      </div>
    );
  }

  const overlayClosedFailure = scan === null && closedFailure ? failureText(closedFailure, lang) : null;

  const fieldClass =
    'mt-1.5 w-full rounded-xl border-2 border-[#0D4A42]/15 dark:border-white/15 bg-white dark:bg-[#03201D] px-3.5 py-2.5 text-sm font-semibold text-[#093D38] dark:text-white focus:border-[#E8C35A] focus:outline-none';

  return (
    <>
      <FingerprintScanOverlay
        open={scan !== null}
        phase={scan?.phase ?? 'scanning'}
        lang={lang}
        burstKey={scan?.burstKey ?? 0}
        failure={closedFailure}
        failureCount={closedFailure ? 1 : 0}
        onRetry={() => void finishWithOverlay(() => (tab === 'login' ? loginWithFingerprint({ username: loginUsername }) : registerFingerprint(regUsername, '', { username: regUsername, country, german_level: level || undefined })))}
        onReenroll={handleRegister}
        onClose={handleCloseOverlay}
      />

      <div
        dir={dir}
        className="df-card w-full max-w-md mx-auto rounded-3xl border border-[#0D4A42]/18 dark:border-[#3EF2DF]/28 bg-white/95 dark:bg-[#062924]/95 shadow-xl backdrop-blur-sm overflow-hidden"
      >
        {/* Header */}
        <div className="px-5 pt-5 pb-3 bg-gradient-to-b from-[#0E4F47]/12 to-transparent">
          <div className="flex items-center gap-3">
            <span className="w-11 h-11 rounded-2xl bg-gradient-to-br from-[#0E4F47] to-[#052522] border border-[#3EF2DF]/30 flex items-center justify-center shrink-0">
              <Fingerprint className="w-5.5 h-5.5 text-[#E8C35A]" />
            </span>
            <div className="min-w-0">
              <h2 className="text-base font-extrabold text-[#093D38] dark:text-white">{t.brand}</h2>
              <p className="text-[11px] text-[#52615D] dark:text-[#A4C8C1] leading-snug">{t.subtitle}</p>
            </div>
          </div>

          {/* Tabs */}
          <div className="mt-4 grid grid-cols-2 gap-1 rounded-2xl bg-[#0E4F47]/8 dark:bg-white/8 border border-[#0D4A42]/12 dark:border-white/10 p-1" role="tablist">
            {(['login', 'register'] as const).map((id) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={tab === id}
                onClick={() => {
                  setTab(id);
                  setInlineError(null);
                }}
                className={`rounded-xl px-3 py-2.5 text-xs font-extrabold cursor-pointer transition-all ${
                  tab === id
                    ? 'bg-[#0E4F47] text-white dark:bg-[#E8C35A] dark:text-[#041B18] shadow-sm'
                    : 'text-[#52615D] dark:text-[#A4C8C1] hover:text-[#093D38] dark:hover:text-white'
                }`}
              >
                {id === 'login' ? t.tabLogin : t.tabRegister}
              </button>
            ))}
          </div>
        </div>

        {/* Body */}
        <div className="px-5 py-4 space-y-4">
          {deletedNotice && (
            <div className="flex items-center gap-2 rounded-xl bg-emerald-50 dark:bg-emerald-900/30 border border-emerald-300 dark:border-emerald-600/50 px-3.5 py-3">
              <BadgeCheck className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <p className="text-xs font-bold text-emerald-800 dark:text-emerald-300">{t.deletedBanner}</p>
            </div>
          )}

          {tab === 'login' ? (
            <div className="space-y-3">
              <div>
                <p className="text-xs font-bold text-[#093D38] dark:text-white">{t.loginTitle}</p>
                <p className="text-[11px] text-[#52615D] dark:text-[#A4C8C1] mt-0.5 leading-relaxed">{t.loginDesc}</p>
              </div>
              <label className="block">
                <span className="text-xs font-bold text-[#093D38] dark:text-white">{t.usernameLabel}</span>
                <input
                  type="text"
                  value={loginUsername}
                  onChange={(e) => {
                    setLoginUsername(e.target.value.trim().toLowerCase());
                    setInlineError(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleLogin();
                  }}
                  autoComplete="username"
                  spellCheck={false}
                  dir="ltr"
                  className={fieldClass}
                  placeholder={t.usernamePlaceholder}
                />
              </label>

              <button
                type="button"
                onClick={handleLogin}
                disabled={busy}
                className="group w-full rounded-2xl p-4 flex flex-col items-center gap-2.5 cursor-pointer transition-all border-2 border-[#0D4A42]/16 dark:border-[#3EF2DF]/30 bg-gradient-to-b from-[#0E4F47]/10 to-[#052522]/12 hover:border-[#E8C35A] hover:shadow-[0_10px_30px_rgba(212,175,55,0.25)] active:scale-[0.98] disabled:opacity-60"
              >
                <span className="relative w-20 h-20 rounded-full flex items-center justify-center bg-gradient-to-br from-[#0E4F47] to-[#041B18] border-2 border-[#3EF2DF]/40 group-hover:border-[#E8C35A] transition-colors">
                  <Fingerprint
                    className={`w-11 h-11 ${busy ? 'text-[#E8C35A] animate-pulse' : 'text-[#7FF9EB] group-hover:text-[#E8C35A] transition-colors'}`}
                    strokeWidth={1.4}
                  />
                </span>
                <span className="text-sm font-bold text-[#093D38] dark:text-white">{busy ? t.working : t.loginBtn}</span>
              </button>

              {inlineError && (
                <div role="alert" className="text-xs text-[#B3261E] dark:text-[#FFB4AB] bg-[#B3261E]/8 rounded-lg px-3 py-2 leading-relaxed">
                  {inlineError}
                </div>
              )}

              {!inlineError && <p className="text-[11px] text-[#52615D] dark:text-[#A4C8C1] leading-relaxed">{t.loginNoAccount}</p>}
            </div>
          ) : (
            <div className="space-y-4">
              <div>
                <p className="text-xs font-bold text-[#093D38] dark:text-white">{t.registerTitle}</p>
                <p className="text-[11px] text-[#52615D] dark:text-[#A4C8C1] mt-0.5 leading-relaxed">{t.registerDesc}</p>
              </div>

              {/* ① username */}
              <label className="block">
                <span className="text-xs font-bold text-[#093D38] dark:text-white flex items-center gap-1.5">
                  <UserRound className="w-3.5 h-3.5 text-[#E8C35A]" /> {t.usernameLabel}
                </span>
                <input
                  type="text"
                  value={regUsername}
                  onChange={(e) => setRegUsername(e.target.value.trim().toLowerCase())}
                  autoComplete="username"
                  spellCheck={false}
                  dir="ltr"
                  className={fieldClass}
                  placeholder={t.usernamePlaceholder}
                />
              </label>
              {usernameState === 'checking' && (
                <p className="-mt-2 text-[11px] text-[#52615D] dark:text-[#A4C8C1] flex items-center gap-1.5">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" /> {t.checking}
                </p>
              )}
              {usernameState === 'available' && (
                <p className="-mt-2 text-[11px] font-bold text-emerald-700 dark:text-emerald-300 flex items-center gap-1.5">
                  <Check className="w-3.5 h-3.5" /> {t.available}
                </p>
              )}
              {usernameState === 'taken' && <p className="-mt-2 text-[11px] font-bold text-[#B3261E] dark:text-[#FFB4AB]">{t.taken}</p>}
              {usernameState === 'invalid' && <p className="-mt-2 text-[11px] font-bold text-[#B3261E] dark:text-[#FFB4AB]">{t.invalid}</p>}
              <p className="-mt-2.5 text-[10px] text-[#52615D]/80 dark:text-[#A4C8C1]/75">{t.usernameHint}</p>

              {/* ② country — dropdown list as requested */}
              <label className="block">
                <span className="text-xs font-bold text-[#093D38] dark:text-white flex items-center gap-1.5">
                  <Globe className="w-3.5 h-3.5 text-[#E8C35A]" /> {t.countryLabel}
                </span>
                <select
                  value={country}
                  onChange={(e) => setCountry(e.target.value)}
                  className={`${fieldClass} cursor-pointer ${country ? '' : 'text-[#52615D] dark:text-[#A4C8C1]'}`}
                >
                  <option value="" disabled>
                    {t.countryPlaceholder}
                  </option>
                  {countries.map((c) => (
                    <option key={c.code} value={c.code}>
                      {lang === 'en' ? c.en : lang === 'de' ? `${c.en} (${c.code})` : c.ar}
                    </option>
                  ))}
                </select>
              </label>

              {/* ③ german level — dropdown list */}
              <label className="block">
                <span className="text-xs font-bold text-[#093D38] dark:text-white flex items-center gap-1.5">
                  <GraduationCap className="w-3.5 h-3.5 text-[#E8C35A]" /> {t.levelLabel}
                </span>
                <select
                  value={level}
                  onChange={(e) => setLevel(e.target.value as CEFRLevel | '')}
                  className={`${fieldClass} cursor-pointer ${level ? '' : 'text-[#52615D] dark:text-[#A4C8C1]'}`}
                >
                  <option value="" disabled>
                    {t.levelPlaceholder}
                  </option>
                  {LEVELS.map((lv) => (
                    <option key={lv} value={lv}>
                      {lv}
                    </option>
                  ))}
                </select>
                <span className="block mt-1 text-[10px] text-[#52615D]/80 dark:text-[#A4C8C1]/75">{t.levelHint}</span>
              </label>

              {/* ④ fingerprint — the final step with the green check */}
              <div className="rounded-2xl border-2 border-dashed border-[#0D4A42]/22 dark:border-[#3EF2DF]/28 p-3.5">
                <p className="text-xs font-bold text-[#093D38] dark:text-white flex items-center gap-1.5">
                  <Fingerprint className="w-4 h-4 text-[#E8C35A]" /> {t.fingerprintStep}
                </p>
                <p className="text-[11px] text-[#52615D] dark:text-[#A4C8C1] leading-relaxed mt-1">{t.fingerprintDesc}</p>
                <button
                  type="button"
                  onClick={handleRegister}
                  disabled={!registerReady || busy}
                  className="mt-3 w-full inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-l from-[#0E4F47] to-[#0B3D37] text-[#E8C35A] px-4 py-3 text-xs font-extrabold disabled:opacity-45 hover:shadow-lg transition-all cursor-pointer active:scale-[0.99]"
                >
                  {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Fingerprint className="w-4 h-4" />}
                  {busy ? t.working : t.registerBtn}
                </button>
                {platformReady === false && (
                  <p className="mt-2 text-[11px] text-[#C8962E] dark:text-[#E8C35A] leading-relaxed">{t.noPlatform}</p>
                )}
              </div>

              {inlineError && (
                <div role="alert" className="text-xs text-[#B3261E] dark:text-[#FFB4AB] bg-[#B3261E]/8 rounded-lg px-3 py-2 leading-relaxed">
                  {inlineError}
                </div>
              )}
            </div>
          )}

          {overlayClosedFailure && (
            <div role="alert" className="text-xs text-[#B3261E] dark:text-[#FFB4AB] bg-[#B3261E]/8 rounded-lg px-3 py-2 leading-relaxed">
              <span className="font-semibold">{overlayClosedFailure.title}.</span> {overlayClosedFailure.sub}
            </div>
          )}

          <p className="text-[10px] leading-relaxed text-[#52615D]/80 dark:text-[#A4C8C1]/75 border-t border-[#0D4A42]/10 dark:border-white/8 pt-2.5">
            {t.privacy}
          </p>
        </div>

        {/* Google row — always visible; inert (with a hint) until the server
            keys are configured. */}
        <div className="px-5 pb-5">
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
        </div>
      </div>
    </>
  );
};
