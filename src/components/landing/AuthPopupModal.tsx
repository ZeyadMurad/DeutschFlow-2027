import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BadgeCheck, Check, Fingerprint, Globe, GraduationCap, Loader2, Lock, UserRound, X } from 'lucide-react';
import { BiometricCeremonyError, useAuth } from '../../context/AuthContext';
import { BiometricApiError } from '../../services/api';
import { checkUsernameAvailable } from '../../services/accountApi';
import type { CEFRLevel, UILanguage } from '../../types/media';
import { FingerprintScanOverlay, failureText, type ScanFailure } from './FingerprintScanOverlay';

const TEXT = {
  ar: {
    loginTitle: 'تسجيل الدخول',
    loginSub: 'أدخل اسم المستخدم وكلمة المرور المسجَّلين عند إنشاء الحساب',
    regTitle: 'إنشاء حساب جديد',
    regSub: 'دقيقة واحدة — وحسابك محفوظ للأبد على كل أجهزتك',
    username: 'اسم المستخدم',
    usernameHint: '3–32 حرفاً إنجليزياً صغيراً أو أرقاماً أو _ أو .',
    password: 'كلمة المرور',
    passwordHint: '8 أحرف/أرقام على الأقل — تُشفَّر ولا تُخزَّن كنص أبداً',
    country: 'اختر دولتك',
    countryPlaceholder: '— اختر من القائمة —',
    level: 'مستواك في الألمانية',
    levelPlaceholder: '— اختر المستوى —',
    levelHint: 'A0 مبتدئ تماماً → C2 متقدم',
    loginBtn: 'تسجيل الدخول',
    createBtnBiometric: 'تسجيل البصمة وإنشاء الحساب',
    createBtnPlain: 'إنشاء الحساب والانتقال لعالم الألمانية',
    fingerprintStep: 'الخطوة الأخيرة: بصمة يدك',
    fingerprintHint: 'اضغط الزر وأكمل طلب البصمة من جهازك — عند ظهور ✓ يكون حسابك قد أُنشئ.',
    fingerprintDone: 'تم التعرف على البصمة وإنشاء حسابك',
    quickFp: 'أو الدخول السريع بالبصمة',
    working: 'جارٍ التحقق…',
    checking: 'جارٍ التحقق…',
    available: 'الاسم متاح ✓',
    taken: 'الاسم محجوز — اختر غيره',
    invalid: 'الاسم غير صالح',
    notMember: 'ليس عضواً بعد؟',
    registerNow: 'سجّل الآن',
    alreadyMember: 'عضو بالفعل؟',
    signInNow: 'تسجيل الدخول',
    errUsername: 'اسم المستخدم خطأ. يرجى التأكد من اسم المستخدم.',
    errPassword: 'كلمة المرور خطأ. يرجى التأكد من كلمة المرور.',
    errNoPassword: 'حسابك لا يملك كلمة مرور — استخدم الدخول السريع بالبصمة.',
    errMissing: 'أدخل اسم المستخدم وكلمة المرور.',
    errPasswordShort: 'كلمة المرور قصيرة — 8 أحرف/أرقام على الأقل.',
    errNeedFpFields: 'أكمل جميع الحقول قبل تسجيل البصمة.',
  },
  de: {
    loginTitle: 'Anmelden',
    loginSub: 'Benutzername und Passwort wie bei der Registrierung',
    regTitle: 'Konto erstellen',
    regSub: 'Eine Minute — dein Konto bleibt für immer gespeichert',
    username: 'Benutzername',
    usernameHint: '3–32 Zeichen: Kleinbuchstaben, Zahlen, _ oder .',
    password: 'Passwort',
    passwordHint: 'Mindestens 8 Zeichen — wird nie im Klartext gespeichert',
    country: 'Land wählen',
    countryPlaceholder: '— aus der Liste wählen —',
    level: 'Dein Deutsch-Niveau',
    levelPlaceholder: '— Niveau wählen —',
    levelHint: 'A0 Anfänger → C2 Fortgeschritten',
    loginBtn: 'Anmelden',
    createBtnBiometric: 'Fingerabdruck registrieren & Konto erstellen',
    createBtnPlain: 'Konto erstellen',
    fingerprintStep: 'Letzter Schritt: dein Fingerabdruck',
    fingerprintHint: 'Bestätige die Abfrage deines Geräts — beim ✓ ist dein Konto erstellt.',
    fingerprintDone: 'Fingerabdruck erkannt, Konto erstellt',
    quickFp: 'oder schneller Login per Fingerabdruck',
    working: 'Wird geprüft…',
    checking: 'Prüfe…',
    available: 'Name verfügbar ✓',
    taken: 'Name vergeben',
    invalid: 'Name ungültig',
    notMember: 'Noch kein Mitglied?',
    registerNow: 'Jetzt registrieren',
    alreadyMember: 'Bereits Mitglied?',
    signInNow: 'Anmelden',
    errUsername: 'Benutzername falsch. Bitte überprüfe ihn.',
    errPassword: 'Passwort falsch. Bitte überprüfe es.',
    errNoPassword: 'Konto ohne Passwort — nutze den Fingerabdruck-Login.',
    errMissing: 'Benutzername und Passwort eingeben.',
    errPasswordShort: 'Passwort zu kurz — mindestens 8 Zeichen.',
    errNeedFpFields: 'Bitte alle Felder ausfüllen.',
  },
  en: {
    loginTitle: 'Sign in',
    loginSub: 'Enter the username and password you registered with',
    regTitle: 'Create a new account',
    regSub: 'One minute — your account is saved forever across devices',
    username: 'Username',
    usernameHint: '3–32 chars: lowercase letters, numbers, _ or .',
    password: 'Password',
    passwordHint: 'At least 8 characters — hashed, never stored as text',
    country: 'Choose your country',
    countryPlaceholder: '— choose from the list —',
    level: 'Your German level',
    levelPlaceholder: '— choose a level —',
    levelHint: 'A0 beginner → C2 advanced',
    loginBtn: 'Sign in',
    createBtnBiometric: 'Register fingerprint & create account',
    createBtnPlain: 'Create account & enter the German world',
    fingerprintStep: 'Last step: your fingerprint',
    fingerprintHint: 'Tap and approve your device prompt — when ✓ appears, your account is created.',
    fingerprintDone: 'Fingerprint recognised, account created',
    quickFp: 'or fast fingerprint sign-in',
    working: 'Verifying…',
    checking: 'Checking…',
    available: 'Username available ✓',
    taken: 'Username taken — pick another',
    invalid: 'Username invalid',
    notMember: 'Not a member yet?',
    registerNow: 'Register now',
    alreadyMember: 'Already a member?',
    signInNow: 'Sign in',
    errUsername: 'Username incorrect. Please check your username.',
    errPassword: 'Password incorrect. Please check your password.',
    errNoPassword: 'Account has no password — use fast fingerprint sign-in.',
    errMissing: 'Enter your username and password.',
    errPasswordShort: 'Password too short — at least 8 characters.',
    errNeedFpFields: 'Please complete all fields first.',
  },
} as const;

const LEVELS = ['A0', 'A1', 'A2', 'B1', 'B2', 'C1', 'C2'] as CEFRLevel[];
const USERNAME_RE = /^[a-z0-9_.]{3,32}$/;

export type PopupView = 'login' | 'register';

interface AuthPopupModalProps {
  open: boolean;
  lang: UILanguage;
  initialView: PopupView;
  onClose: () => void;
  onAuthenticated: () => void;
  onQuickFingerprint: () => void;
}

export const AuthPopupModal: React.FC<AuthPopupModalProps> = ({
  open,
  lang,
  initialView,
  onClose,
  onAuthenticated,
  onQuickFingerprint,
}) => {
  const t = TEXT[lang];
  const dir = lang === 'ar' ? 'rtl' : 'ltr';
  const { capabilities, biometricSupported, registerFingerprint, loginWithPassword, registerPasswordAccount } = useAuth();

  const [view, setView] = useState<PopupView>(initialView);
  useEffect(() => {
    if (open) setView(initialView);
  }, [open, initialView]);

  // login view state
  const [liUsername, setLiUsername] = useState('');
  const [liPassword, setLiPassword] = useState('');
  const [loginError, setLoginError] = useState<string | null>(null);
  const [loginBusy, setLoginBusy] = useState(false);

  // register view state
  const [regUsername, setRegUsername] = useState('');
  const [nameState, setNameState] = useState<'idle' | 'checking' | 'available' | 'taken' | 'invalid'>('idle');
  const [regCountry, setRegCountry] = useState('');
  const [regLevel, setRegLevel] = useState<CEFRLevel | ''>('');
  const [regPassword, setRegPassword] = useState('');
  const [regError, setRegError] = useState<string | null>(null);
  const [regBusy, setRegBusy] = useState(false);
  const [fpVerified, setFpVerified] = useState(false);

  // ceremony overlay (register fingerprint)
  const [scan, setScan] = useState<{ phase: 'scanning' | 'success' | 'error'; burstKey: number } | null>(null);
  const [closedFailure, setClosedFailure] = useState<ScanFailure | null>(null);
  const attemptRef = useRef(0);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // ESC closes the popup
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  // username availability (debounced)
  const regUsernameValid = useMemo(() => USERNAME_RE.test(regUsername), [regUsername]);
  useEffect(() => {
    if (view !== 'register') return;
    if (!regUsernameValid) {
      setNameState(regUsername ? 'invalid' : 'idle');
      return;
    }
    if (debounceRef.current) clearTimeout(debounceRef.current);
    setNameState('checking');
    debounceRef.current = setTimeout(() => {
      void checkUsernameAvailable(regUsername)
        .then((res) => setNameState(res.available ? 'available' : 'taken'))
        .catch(() => setNameState('idle'));
    }, 450);
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [regUsername, regUsernameValid, view]);

  const passwordOk = regPassword.length >= 8;
  const registerReady = regUsernameValid && nameState === 'available' && Boolean(regCountry) && Boolean(regLevel) && passwordOk;

  const countries = capabilities?.countries || [];

  const describeRegisterFailure = useCallback(
    (err: unknown): ScanFailure => {
      if (err instanceof BiometricCeremonyError) return { kind: err.reason };
      if (err instanceof BiometricApiError) {
        if (err.code === 'CHALLENGE_EXPIRED') return { kind: 'expired' };
        if (err.code === 'RATE_LIMITED') return { kind: 'rateLimited' };
        return { kind: 'server', message: lang === 'ar' ? err.message : undefined };
      }
      return { kind: 'server' };
    },
    [lang]
  );

  const handleLogin = useCallback(async () => {
    if (!liUsername.trim() || !liPassword) {
      setLoginError(t.errMissing);
      return;
    }
    setLoginBusy(true);
    setLoginError(null);
    try {
      await loginWithPassword(liUsername.trim().toLowerCase(), liPassword);
      onAuthenticated();
    } catch (err) {
      if (err instanceof BiometricApiError) {
        if (err.code === 'USERNAME_NOT_FOUND') setLoginError(t.errUsername);
        else if (err.code === 'WRONG_PASSWORD') setLoginError(t.errPassword);
        else if (err.code === 'NO_PASSWORD_SET') setLoginError(t.errNoPassword);
        else if (err.code === 'MISSING_FIELDS') setLoginError(t.errMissing);
        else setLoginError(err.message);
      } else {
        setLoginError(err instanceof Error ? err.message : t.errPassword);
      }
    } finally {
      setLoginBusy(false);
    }
  }, [liUsername, liPassword, loginWithPassword, onAuthenticated, t]);

  const handleRegister = useCallback(async () => {
    if (!registerReady || !regLevel) return;
    setRegBusy(true);
    setRegError(null);
    try {
      const profile = { username: regUsername, country: regCountry, german_level: regLevel };
      if (biometricSupported) {
        // Passkey ceremony + account creation + password, one action.
        const attempt = ++attemptRef.current;
        setScan({ phase: 'scanning', burstKey: 0 });
        try {
          await registerFingerprint(regUsername, lang === 'ar' ? 'تسجيل من النافذة المنبثقة' : 'Popup registration', profile, regPassword);
          if (attemptRef.current !== attempt) return;
          setFpVerified(true);
          setScan({ phase: 'success', burstKey: Date.now() });
          await new Promise((r) => setTimeout(r, 1300));
          if (attemptRef.current !== attempt) return;
          setScan(null);
          onAuthenticated();
        } catch (err) {
          if (attemptRef.current !== attempt) return;
          setScan({ phase: 'error', burstKey: 0 });
          setClosedFailure(describeRegisterFailure(err));
          setRegBusy(false);
        }
      } else {
        // No fingerprint reader: password-only account still works everywhere.
        await registerPasswordAccount({ ...profile, password: regPassword });
        onAuthenticated();
      }
    } catch (err) {
      setRegError(err instanceof BiometricApiError ? err.message : err instanceof Error ? err.message : t.errNeedFpFields);
      setRegBusy(false);
    }
    // regBusy stays true while the success overlay runs — it flips false in
    // the error path and reset on close/authenticated.
  }, [registerReady, regLevel, regUsername, regCountry, regPassword, biometricSupported, registerFingerprint, registerPasswordAccount, onAuthenticated, lang, t, describeRegisterFailure]);

  const handleClose = useCallback(() => {
    attemptRef.current += 1;
    setScan(null);
    setLoginBusy(false);
    setRegBusy(false);
    onClose();
  }, [onClose]);

  if (!open) return null;

  const overlayFailure = scan === null && closedFailure ? failureText(closedFailure, lang) : null;
  const field =
    'mt-1.5 w-full rounded-xl border-2 border-[#0D4A42]/15 dark:border-white/15 bg-white dark:bg-[#03201D] px-3.5 py-2.5 text-sm font-semibold text-[#093D38] dark:text-white focus:border-[#E8C35A] focus:outline-none';

  return (
    <div
      className="fixed inset-0 z-[96] flex items-center justify-center bg-black/55 backdrop-blur-sm p-3 sm:p-6"
      dir={dir}
      onClick={(e) => {
        if (e.target === e.currentTarget) handleClose();
      }}
      role="dialog"
      aria-modal="true"
    >
      <FingerprintScanOverlay
        open={scan !== null}
        phase={scan?.phase ?? 'scanning'}
        lang={lang}
        burstKey={scan?.burstKey ?? 0}
        failure={closedFailure}
        failureCount={closedFailure ? 1 : 0}
        onRetry={() => void handleRegister()}
        onReenroll={() => void handleRegister()}
        onClose={() => {
          attemptRef.current += 1;
          setScan(null);
          setRegBusy(false);
        }}
      />

      <div className="df-card w-full max-w-md rounded-3xl border border-[#0D4A42]/20 dark:border-[#3EF2DF]/30 bg-white dark:bg-[#05201D] shadow-2xl max-h-[92vh] overflow-y-auto">
        <div className="flex items-center justify-between px-5 pt-4 pb-1">
          <div className="min-w-0">
            <h3 className="text-base font-extrabold text-[#093D38] dark:text-white">
              {view === 'login' ? t.loginTitle : t.regTitle}
            </h3>
            <p className="text-[11px] text-[#52615D] dark:text-[#A4C8C1] leading-snug mt-0.5">
              {view === 'login' ? t.loginSub : t.regSub}
            </p>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="close"
            className="w-8 h-8 rounded-lg border border-[#0D4A42]/15 dark:border-white/15 text-[#52615D] dark:text-[#A4C8C1] hover:text-[#B3261E] flex items-center justify-center cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-5 py-4 space-y-3.5">
          {view === 'login' ? (
            <>
              <label className="block">
                <span className="text-xs font-bold text-[#093D38] dark:text-white flex items-center gap-1.5">
                  <UserRound className="w-3.5 h-3.5 text-[#E8C35A]" /> {t.username}
                </span>
                <input
                  type="text"
                  value={liUsername}
                  onChange={(e) => {
                    setLiUsername(e.target.value.trim().toLowerCase());
                    setLoginError(null);
                  }}
                  autoComplete="username"
                  spellCheck={false}
                  dir="ltr"
                  className={field}
                />
              </label>
              <label className="block">
                <span className="text-xs font-bold text-[#093D38] dark:text-white flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5 text-[#E8C35A]" /> {t.password}
                </span>
                <input
                  type="password"
                  value={liPassword}
                  onChange={(e) => {
                    setLiPassword(e.target.value);
                    setLoginError(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void handleLogin();
                  }}
                  autoComplete="current-password"
                  dir="ltr"
                  className={field}
                />
              </label>

              {loginError && (
                <div role="alert" className="text-xs text-[#B3261E] dark:text-[#FFB4AB] bg-[#B3261E]/8 rounded-lg px-3 py-2 leading-relaxed">
                  {loginError}
                </div>
              )}

              <button
                type="button"
                onClick={() => void handleLogin()}
                disabled={loginBusy}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-l from-[#0E4F47] to-[#0B3D37] text-[#E8C35A] px-4 py-3 text-sm font-extrabold hover:shadow-lg transition-all cursor-pointer active:scale-[0.99] disabled:opacity-55"
              >
                {loginBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                {loginBusy ? t.working : t.loginBtn}
              </button>

              {biometricSupported && (
                <button
                  type="button"
                  onClick={onQuickFingerprint}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-xl border-2 border-[#3EF2DF]/35 dark:border-[#3EF2DF]/30 bg-[#0E4F47]/8 dark:bg-white/5 px-4 py-2.5 text-xs font-bold text-[#0E4F47] dark:text-[#7FF9EB] hover:border-[#E8C35A] transition-colors cursor-pointer"
                >
                  <Fingerprint className="w-4 h-4" /> {t.quickFp}
                </button>
              )}

              <p className="text-xs text-[#52615D] dark:text-[#A4C8C1] text-center pt-1">
                {t.notMember}{' '}
                <button
                  type="button"
                  onClick={() => {
                    setView('register');
                    setLoginError(null);
                  }}
                  className="text-[#0E4F47] dark:text-[#E8C35A] font-extrabold underline decoration-[#E8C35A]/60 underline-offset-4 cursor-pointer"
                >
                  {t.registerNow}
                </button>
              </p>
            </>
          ) : (
            <>
              <label className="block">
                <span className="text-xs font-bold text-[#093D38] dark:text-white flex items-center gap-1.5">
                  <UserRound className="w-3.5 h-3.5 text-[#E8C35A]" /> {t.username}
                </span>
                <input
                  type="text"
                  value={regUsername}
                  onChange={(e) => setRegUsername(e.target.value.trim().toLowerCase())}
                  autoComplete="username"
                  spellCheck={false}
                  dir="ltr"
                  className={field}
                />
              </label>
              {nameState === 'checking' && (
                <p className="-mt-2 text-[11px] text-[#52615D] dark:text-[#A4C8C1] flex items-center gap-1.5">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" /> {t.checking}
                </p>
              )}
              {nameState === 'available' && (
                <p className="-mt-2 text-[11px] font-bold text-emerald-700 dark:text-emerald-300 flex items-center gap-1.5">
                  <Check className="w-3.5 h-3.5" /> {t.available}
                </p>
              )}
              {nameState === 'taken' && <p className="-mt-2 text-[11px] font-bold text-[#B3261E] dark:text-[#FFB4AB]">{t.taken}</p>}
              {nameState === 'invalid' && <p className="-mt-2 text-[11px] font-bold text-[#B3261E] dark:text-[#FFB4AB]">{t.invalid}</p>}
              <p className="-mt-2.5 text-[10px] text-[#52615D]/80 dark:text-[#A4C8C1]/75">{t.usernameHint}</p>

              <label className="block">
                <span className="text-xs font-bold text-[#093D38] dark:text-white flex items-center gap-1.5">
                  <Globe className="w-3.5 h-3.5 text-[#E8C35A]" /> {t.country}
                </span>
                <select
                  value={regCountry}
                  onChange={(e) => setRegCountry(e.target.value)}
                  className={`${field} cursor-pointer ${regCountry ? '' : 'text-[#52615D] dark:text-[#A4C8C1]'}`}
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

              <label className="block">
                <span className="text-xs font-bold text-[#093D38] dark:text-white flex items-center gap-1.5">
                  <GraduationCap className="w-3.5 h-3.5 text-[#E8C35A]" /> {t.level}
                </span>
                <select
                  value={regLevel}
                  onChange={(e) => setRegLevel(e.target.value as CEFRLevel | '')}
                  className={`${field} cursor-pointer ${regLevel ? '' : 'text-[#52615D] dark:text-[#A4C8C1]'}`}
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

              <label className="block">
                <span className="text-xs font-bold text-[#093D38] dark:text-white flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5 text-[#E8C35A]" /> {t.password}
                </span>
                <input
                  type="password"
                  value={regPassword}
                  onChange={(e) => setRegPassword(e.target.value)}
                  autoComplete="new-password"
                  dir="ltr"
                  className={field}
                />
                <span className="block mt-1 text-[10px] text-[#52615D]/80 dark:text-[#A4C8C1]/75">{t.passwordHint}</span>
              </label>

              {biometricSupported && (
                <div className="rounded-2xl border-2 border-dashed border-[#0D4A42]/22 dark:border-[#3EF2DF]/28 p-3.5">
                  <p className="text-xs font-bold text-[#093D38] dark:text-white flex items-center gap-1.5">
                    <Fingerprint className="w-4 h-4 text-[#E8C35A]" /> {t.fingerprintStep}
                    {fpVerified && (
                      <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-300">
                        <BadgeCheck className="w-4 h-4" /> {t.fingerprintDone}
                      </span>
                    )}
                  </p>
                  <p className="text-[11px] text-[#52615D] dark:text-[#A4C8C1] leading-relaxed mt-1">{t.fingerprintHint}</p>
                </div>
              )}

              {regError && (
                <div role="alert" className="text-xs text-[#B3261E] dark:text-[#FFB4AB] bg-[#B3261E]/8 rounded-lg px-3 py-2 leading-relaxed">
                  {regError}
                </div>
              )}

              <button
                type="button"
                onClick={() => void handleRegister()}
                disabled={!registerReady || regBusy}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-l from-[#0E4F47] to-[#0B3D37] text-[#E8C35A] px-4 py-3 text-sm font-extrabold disabled:opacity-45 hover:shadow-lg transition-all cursor-pointer active:scale-[0.99]"
              >
                {regBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Fingerprint className="w-4 h-4" />}
                {regBusy ? t.working : biometricSupported ? t.createBtnBiometric : t.createBtnPlain}
              </button>

              <p className="text-xs text-[#52615D] dark:text-[#A4C8C1] text-center pt-1">
                {t.alreadyMember}{' '}
                <button
                  type="button"
                  onClick={() => {
                    setView('login');
                    setRegError(null);
                  }}
                  className="text-[#0E4F47] dark:text-[#E8C35A] font-extrabold underline decoration-[#E8C35A]/60 underline-offset-4 cursor-pointer"
                >
                  {t.signInNow}
                </button>
              </p>
            </>
          )}

          {overlayFailure && (
            <div role="alert" className="text-xs text-[#B3261E] dark:text-[#FFB4AB] bg-[#B3261E]/8 rounded-lg px-3 py-2 leading-relaxed">
              <span className="font-semibold">{overlayFailure.title}.</span> {overlayFailure.sub}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
