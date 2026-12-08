import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, Fingerprint, Globe, GraduationCap, Loader2, Lock, Mail, ShieldCheck, UserRound, X } from 'lucide-react';
import { BiometricCeremonyError, useAuth } from '../../context/AuthContext';
import { BiometricApiError } from '../../services/api';
import { checkUsernameAvailable } from '../../services/accountApi';
import type { CEFRLevel, UILanguage } from '../../types/media';

const TEXT = {
  ar: {
    loginTitle: 'تسجيل الدخول',
    loginSub: 'اسم المستخدم أو البريد الإلكتروني مع كلمة المرور',
    regTitle: 'إنشاء حساب جديد',
    regSub: 'دقيقة واحدة — حساب حقيقي محفوظ للأبد على كل أجهزتك',
    identifier: 'اسم المستخدم أو البريد الإلكتروني',
    identifierPlaceholder: 'username أو email@example.com',
    username: 'اسم المستخدم',
    usernameHint: '3–32 حرفاً إنجليزياً صغيراً أو أرقاماً أو _ أو .',
    email: 'البريد الإلكتروني',
    emailHint: 'يُستخدم للدخول أيضاً — لا يظهر أبداً لأي مستخدم آخر',
    password: 'كلمة المرور',
    passwordHint: '8 أحرف/أرقام على الأقل — تُشفَّر ولا تُخزَّن كنص أبداً',
    country: 'اختر دولتك',
    countryPlaceholder: '— اختر من القائمة —',
    level: 'مستواك في الألمانية',
    levelPlaceholder: '— اختر المستوى —',
    levelHint: 'A0 مبتدئ تماماً → C2 متقدم',
    loginBtn: 'تسجيل الدخول',
    createBtnPlain: 'إنشاء الحساب والانتقال لعالم الألمانية',
    quickFp: 'أو الدخول السريع بالبصمة',
    fpNotEnabled: 'لم يتم تفعيل خيار الدخول بالبصمة على هذا الجهاز. سجّل حسابك أولاً ثم فعّل الخيار من القائمة الجانبية ☰ (تفعيل الدخول بالبصمة).',
    fpNoAccount: 'هذا الحساب غير مسجل على المنصة — أنشئ حساباً حقيقياً أولاً ثم فعّل البصمة من القائمة الجانبية ☰.',
    fpUnknown: 'لم يتعرّف الخادم على هذه البصمة. تأكد أنك فعّلت الدخول بالبصمة لهذا الحساب من القائمة الجانبية ☰.',
    fpGeneric: 'تعذر التعرف على البصمة. أعد المحاولة.',
    createAccountCta: 'إنشاء حساب الآن',
    working: 'جارٍ التحقق…',
    checking: 'جارٍ التحقق…',
    available: 'الاسم متاح ✓',
    taken: 'الاسم محجوز — اختر غيره',
    invalid: 'الاسم غير صالح',
    notMember: 'ليس عضواً بعد؟',
    registerNow: 'سجّل الآن',
    alreadyMember: 'عضو بالفعل؟',
    signInNow: 'تسجيل الدخول',
    errIdentifier: 'أدخل اسم المستخدم أو البريد الإلكتروني وكلمة المرور.',
    errUsername: 'اسم المستخدم أو البريد الإلكتروني غير صحيح — أو أن الحساب غير مسجل على المنصة.',
    errPassword: 'كلمة المرور خطأ. يرجى التأكد من كلمة المرور.',
    errNoPassword: 'حسابك لا يملك كلمة مرور — استخدم الدخول السريع بالبصمة.',
    errPasswordShort: 'كلمة المرور قصيرة — 8 أحرف/أرقام على الأقل.',
    errEmail: 'أدخل بريداً إلكترونياً صحيحاً.',
  },
  de: {
    loginTitle: 'Anmelden',
    loginSub: 'Benutzername oder E-Mail zusammen mit dem Passwort',
    regTitle: 'Konto erstellen',
    regSub: 'Eine Minute — echtes Konto, für immer auf jedem Gerät gespeichert',
    identifier: 'Benutzername oder E-Mail',
    identifierPlaceholder: 'benutzername oder email@example.com',
    username: 'Benutzername',
    usernameHint: '3–32 Zeichen: Kleinbuchstaben, Zahlen, _ oder .',
    email: 'E-Mail-Adresse',
    emailHint: 'Gilt auch als Anmeldung — wird niemals anderen Nutzern gezeigt',
    password: 'Passwort',
    passwordHint: 'Mindestens 8 Zeichen — wird nie im Klartext gespeichert',
    country: 'Land wählen',
    countryPlaceholder: '— aus der Liste wählen —',
    level: 'Dein Deutsch-Niveau',
    levelPlaceholder: '— Niveau wählen —',
    levelHint: 'A0 Anfänger → C2 Fortgeschritten',
    loginBtn: 'Anmelden',
    createBtnPlain: 'Konto erstellen & die deutsche Welt betreten',
    quickFp: 'oder schneller Login per Fingerabdruck',
    fpNotEnabled: 'Fingerabdruck-Login ist auf diesem Gerät noch nicht aktiviert. Registriere zuerst dein Konto und aktiviere die Option im Seitenmenü ☰.',
    fpNoAccount: 'Dieses Konto ist auf der Plattform nicht registriert — erstelle zuerst ein echtes Konto.',
    fpUnknown: 'Der Server kennt diesen Fingerabdruck nicht. Aktiviere den Fingerabdruck-Login im Seitenmenü ☰.',
    fpGeneric: 'Fingerabdruck konnte nicht erkannt werden. Bitte erneut versuchen.',
    createAccountCta: 'Jetzt Konto erstellen',
    working: 'Wird geprüft…',
    checking: 'Prüfe…',
    available: 'Name verfügbar ✓',
    taken: 'Name vergeben',
    invalid: 'Name ungültig',
    notMember: 'Noch kein Mitglied?',
    registerNow: 'Jetzt registrieren',
    alreadyMember: 'Bereits Mitglied?',
    signInNow: 'Anmelden',
    errIdentifier: 'Benutzername/E-Mail und Passwort eingeben.',
    errUsername: 'Benutzername oder E-Mail falsch — oder das Konto existiert nicht.',
    errPassword: 'Passwort falsch. Bitte überprüfe es.',
    errNoPassword: 'Konto ohne Passwort — nutze den Fingerabdruck-Login.',
    errPasswordShort: 'Passwort zu kurz — mindestens 8 Zeichen.',
    errEmail: 'Gültige E-Mail-Adresse eingeben.',
  },
  en: {
    loginTitle: 'Sign in',
    loginSub: 'Username or email together with your password',
    regTitle: 'Create a new account',
    regSub: 'One minute — a real account saved forever across devices',
    identifier: 'Username or email',
    identifierPlaceholder: 'username or email@example.com',
    username: 'Username',
    usernameHint: '3–32 chars: lowercase letters, numbers, _ or .',
    email: 'Email address',
    emailHint: 'Also used for sign-in — never shown to other users',
    password: 'Password',
    passwordHint: 'At least 8 characters — hashed, never stored as text',
    country: 'Choose your country',
    countryPlaceholder: '— choose from the list —',
    level: 'Your German level',
    levelPlaceholder: '— choose a level —',
    levelHint: 'A0 beginner → C2 advanced',
    loginBtn: 'Sign in',
    createBtnPlain: 'Create account & enter the German world',
    quickFp: 'or fast fingerprint sign-in',
    fpNotEnabled: 'Fingerprint sign-in is not enabled on this device yet. Register your account first, then enable it from the side menu ☰ (Enable fingerprint sign-in).',
    fpNoAccount: 'This account is not registered on the platform — create a real account first.',
    fpUnknown: 'The server does not recognise this fingerprint. Enable fingerprint sign-in for your account from the side menu ☰.',
    fpGeneric: 'Could not recognise the fingerprint. Please try again.',
    createAccountCta: 'Create an account now',
    working: 'Verifying…',
    checking: 'Checking…',
    available: 'Username available ✓',
    taken: 'Username taken — pick another',
    invalid: 'Username invalid',
    notMember: 'Not a member yet?',
    registerNow: 'Register now',
    alreadyMember: 'Already a member?',
    signInNow: 'Sign in',
    errIdentifier: 'Enter your username/email and password.',
    errUsername: 'Username or email incorrect — or the account is not registered.',
    errPassword: 'Password incorrect. Please check your password.',
    errNoPassword: 'Account has no password — use fast fingerprint sign-in.',
    errPasswordShort: 'Password too short — at least 8 characters.',
    errEmail: 'Enter a valid email address.',
  },
} as const;

const LEVELS = ['A0', 'A1', 'A2', 'B1', 'B2', 'C1', 'C2'] as CEFRLevel[];
const USERNAME_RE = /^[a-z0-9_.]{3,32}$/;
const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;

export type PopupView = 'login' | 'register';

interface AuthPopupModalProps {
  open: boolean;
  lang: UILanguage;
  initialView: PopupView;
  onClose: () => void;
  onAuthenticated: () => void;
  /** Embed the card directly in the page flow (landing hero) instead of a
   *  fixed overlay: no backdrop, no ESC handling, no close button. */
  inline?: boolean;
}

export const AuthPopupModal: React.FC<AuthPopupModalProps> = ({
  open,
  lang,
  initialView,
  onClose,
  onAuthenticated,
  inline = false,
}) => {
  const t = TEXT[lang];
  const dir = lang === 'ar' ? 'rtl' : 'ltr';
  const { capabilities, biometricSupported, biometricEnabledFlag, loginWithFingerprint, loginWithPassword, registerPasswordAccount } = useAuth();

  const [view, setView] = useState<PopupView>(initialView);
  useEffect(() => {
    if (open) setView(initialView);
  }, [open, initialView]);

  // login view state
  const [liIdentifier, setLiIdentifier] = useState('');
  const [liPassword, setLiPassword] = useState('');
  const [loginError, setLoginError] = useState<string | null>(null);
  const [loginCtaRegister, setLoginCtaRegister] = useState(false);
  const [loginBusy, setLoginBusy] = useState(false);

  // register view state (username + email + country + level + password — NO fingerprint)
  const [regUsername, setRegUsername] = useState('');
  const [nameState, setNameState] = useState<'idle' | 'checking' | 'available' | 'taken' | 'invalid'>('idle');
  const [regEmail, setRegEmail] = useState('');
  const [regCountry, setRegCountry] = useState('');
  const [regLevel, setRegLevel] = useState<CEFRLevel | ''>('');
  const [regPassword, setRegPassword] = useState('');
  const [regError, setRegError] = useState<string | null>(null);
  const [regBusy, setRegBusy] = useState(false);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // ESC closes the popup (overlay mode only — the inline card has no "close")
  useEffect(() => {
    if (!open || inline) return;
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

  const regEmailValid = useMemo(() => EMAIL_RE.test(regEmail.trim()), [regEmail]);
  const passwordOk = regPassword.length >= 8;
  const registerReady =
    regUsernameValid && nameState === 'available' && regEmailValid && Boolean(regCountry) && Boolean(regLevel) && passwordOk;

  const countries = capabilities?.countries || [];

  const handleLogin = useCallback(async () => {
    if (!liIdentifier.trim() || !liPassword) {
      setLoginError(t.errIdentifier);
      setLoginCtaRegister(false);
      return;
    }
    setLoginBusy(true);
    setLoginError(null);
    setLoginCtaRegister(false);
    try {
      await loginWithPassword(liIdentifier.trim().toLowerCase(), liPassword);
      onAuthenticated();
    } catch (err) {
      if (err instanceof BiometricApiError) {
        if (err.code === 'USERNAME_NOT_FOUND') {
          // Owner flow: an unknown identifier means the account simply is not
          // registered — point the visitor straight at registration.
          setLoginError(t.errUsername);
          setLoginCtaRegister(true);
        } else if (err.code === 'WRONG_PASSWORD') setLoginError(t.errPassword);
        else if (err.code === 'NO_PASSWORD_SET') setLoginError(t.errNoPassword);
        else if (err.code === 'MISSING_FIELDS') setLoginError(t.errIdentifier);
        else setLoginError(err.message);
      } else {
        setLoginError(err instanceof Error ? err.message : t.errPassword);
      }
    } finally {
      setLoginBusy(false);
    }
  }, [liIdentifier, liPassword, loginWithPassword, onAuthenticated, t]);

  const handleRegister = useCallback(async () => {
    if (!registerReady || !regLevel) return;
    if (!regEmailValid) {
      setRegError(t.errEmail);
      return;
    }
    setRegBusy(true);
    setRegError(null);
    try {
      await registerPasswordAccount({
        username: regUsername,
        email: regEmail.trim().toLowerCase(),
        country: regCountry,
        german_level: regLevel,
        password: regPassword,
      });
      onAuthenticated();
    } catch (err) {
      setRegError(err instanceof BiometricApiError ? err.message : err instanceof Error ? err.message : t.errEmail);
      setRegBusy(false);
    }
  }, [registerReady, regLevel, regUsername, regEmail, regEmailValid, regCountry, regPassword, registerPasswordAccount, onAuthenticated, t]);

  // Quick fingerprint — gated by the side-menu opt-in flag (owner flow):
  // no opt-in on this device → momentary floating toast (appears on tap,
  // auto-dismisses after ~4.5s, never sticks to the card); opt-in present →
  // the real biometric ceremony.
  const [fpToast, setFpToast] = useState<{ text: string; cta: boolean } | null>(null);
  const fpToastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const showFpToast = useCallback((text: string, cta = false) => {
    if (fpToastTimer.current) clearTimeout(fpToastTimer.current);
    setFpToast({ text, cta });
    fpToastTimer.current = setTimeout(() => setFpToast(null), 4500);
  }, []);
  useEffect(
    () => () => {
      if (fpToastTimer.current) clearTimeout(fpToastTimer.current);
    },
    []
  );
  const [fpCtaRegister, setFpCtaRegister] = useState(false);
  const [fpBusy, setFpBusy] = useState(false);
  const attemptRef = useRef(0);

  const handleQuickFingerprint = useCallback(async () => {
    setFpCtaRegister(false);
    if (!biometricSupported) {
      showFpToast(t.fpGeneric);
      return;
    }
    if (!biometricEnabledFlag) {
      // First-time visitor OR opt-in never done: biometrics can never be the
      // way in — registration comes first, then the side-menu toggle.
      showFpToast(t.fpNotEnabled);
      return;
    }
    const attempt = ++attemptRef.current;
    setFpBusy(true);
    try {
      await loginWithFingerprint();
      if (attemptRef.current !== attempt) return;
      onAuthenticated();
    } catch (err) {
      if (attemptRef.current !== attempt) return;
      if (err instanceof BiometricApiError) {
        if (err.code === 'USERNAME_NOT_FOUND' || err.code === 'NOT_ENROLLED' || err.code === 'UNKNOWN_CREDENTIAL') {
          showFpToast(t.fpNoAccount, true);
          setFpCtaRegister(true);
        } else {
          showFpToast(err.message || t.fpUnknown);
        }
      } else if (err instanceof BiometricCeremonyError) {
        showFpToast(err.reason === 'unavailable' ? t.fpGeneric : t.fpUnknown);
      } else {
        showFpToast(t.fpGeneric);
      }
    } finally {
      if (attemptRef.current === attempt) setFpBusy(false);
    }
  }, [biometricSupported, biometricEnabledFlag, loginWithFingerprint, onAuthenticated, t, showFpToast]);

  const handleClose = useCallback(() => {
    attemptRef.current += 1;
    setLoginBusy(false);
    setRegBusy(false);
    setFpBusy(false);
    if (fpToastTimer.current) clearTimeout(fpToastTimer.current);
    setFpToast(null);
    onClose();
  }, [onClose]);

  if (!open) return null;

  const field =
    'mt-1.5 w-full rounded-xl border-2 border-[#0D4A42]/15 dark:border-white/15 bg-white dark:bg-[#03201D] px-3.5 py-2.5 text-sm font-semibold text-[#093D38] dark:text-white focus:border-[#E8C35A] focus:outline-none';

  // Overlay mode: fixed fullscreen backdrop centring the card. Inline mode:
  // the card sits directly in the page flow — a relative wrapper so the
  // floating fingerprint toast still anchors to the card.
  const wrapperClasses = inline
    ? 'relative w-full max-w-md mx-auto'
    : 'fixed inset-0 z-[96] flex items-center justify-center bg-black/55 backdrop-blur-sm p-3 sm:p-6';

  return (
    <div
      className={wrapperClasses}
      dir={dir}
      onClick={
        inline
          ? undefined
          : (e) => {
              if (e.target === e.currentTarget) handleClose();
            }
      }
      role={inline ? undefined : 'dialog'}
      aria-modal={inline ? undefined : true}
    >
      <div
        className={
          'df-card w-full max-w-md rounded-3xl border border-[#0D4A42]/20 dark:border-[#3EF2DF]/30 bg-white dark:bg-[#05201D] shadow-2xl' +
          (inline ? '' : ' max-h-[92vh] overflow-y-auto')
        }
      >
        <div className="flex items-center justify-between px-5 pt-4 pb-1">
          <div className="min-w-0">
            <h3 className="text-base font-extrabold text-[#093D38] dark:text-white">
              {view === 'login' ? t.loginTitle : t.regTitle}
            </h3>
            <p className="text-[11px] text-[#52615D] dark:text-[#A4C8C1] leading-snug mt-0.5">
              {view === 'login' ? t.loginSub : t.regSub}
            </p>
          </div>
          {!inline && (
            <button
              type="button"
              onClick={handleClose}
              aria-label="close"
              className="w-8 h-8 rounded-lg border border-[#0D4A42]/15 dark:border-white/15 text-[#52615D] dark:text-[#A4C8C1] hover:text-[#B3261E] flex items-center justify-center cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="px-5 py-4 space-y-3.5">
          {view === 'login' ? (
            <>
              <label className="block">
                <span className="text-xs font-bold text-[#093D38] dark:text-white flex items-center gap-1.5">
                  <UserRound className="w-3.5 h-3.5 text-[#E8C35A]" /> {t.identifier}
                </span>
                <input
                  type="text"
                  value={liIdentifier}
                  onChange={(e) => {
                    setLiIdentifier(e.target.value.trim().toLowerCase());
                    setLoginError(null);
                    setLoginCtaRegister(false);
                  }}
                  autoComplete="username"
                  inputMode="email"
                  spellCheck={false}
                  dir="ltr"
                  placeholder={t.identifierPlaceholder}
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

              {loginCtaRegister && (
                <button
                  type="button"
                  onClick={() => {
                    setView('register');
                    setLoginError(null);
                    setLoginCtaRegister(false);
                  }}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-xl border-2 border-[#E8C35A]/55 bg-[#FFF9E8]/80 dark:bg-[#3A2E05]/40 px-4 py-2.5 text-xs font-extrabold text-[#B8821D] dark:text-[#E8C35A] hover:border-[#C8962E] transition-colors cursor-pointer"
                >
                  <UserRound className="w-4 h-4" /> {t.createAccountCta}
                </button>
              )}

              {biometricSupported && (
                <>
                  <button
                    type="button"
                    onClick={() => void handleQuickFingerprint()}
                    disabled={fpBusy}
                    className="w-full inline-flex items-center justify-center gap-2 rounded-xl border-2 border-[#3EF2DF]/35 dark:border-[#3EF2DF]/30 bg-[#0E4F47]/8 dark:bg-white/5 px-4 py-2.5 text-xs font-bold text-[#0E4F47] dark:text-[#7FF9EB] hover:border-[#E8C35A] transition-colors cursor-pointer disabled:opacity-55"
                  >
                    <Fingerprint className={`w-4 h-4 ${fpBusy ? 'animate-pulse' : ''}`} /> {fpBusy ? t.working : t.quickFp}
                  </button>
                </>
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
                  required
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
                  <Mail className="w-3.5 h-3.5 text-[#E8C35A]" /> {t.email}
                </span>
                <input
                  type="email"
                  value={regEmail}
                  onChange={(e) => setRegEmail(e.target.value.trim().toLowerCase())}
                  autoComplete="email"
                  required
                  dir="ltr"
                  inputMode="email"
                  placeholder="email@example.com"
                  className={field}
                />
                <span className="flex items-center gap-1 mt-1 text-[10px] text-[#52615D]/80 dark:text-[#A4C8C1]/75">
                  <ShieldCheck className="w-3 h-3 shrink-0" /> {t.emailHint}
                </span>
              </label>

              <label className="block">
                <span className="text-xs font-bold text-[#093D38] dark:text-white flex items-center gap-1.5">
                  <Globe className="w-3.5 h-3.5 text-[#E8C35A]" /> {t.country}
                </span>
                <select
                  value={regCountry}
                  onChange={(e) => setRegCountry(e.target.value)}
                  required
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
                  required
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
                  required
                  minLength={8}
                  dir="ltr"
                  className={field}
                />
                <span className="block mt-1 text-[10px] text-[#52615D]/80 dark:text-[#A4C8C1]/75">{t.passwordHint}</span>
              </label>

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
                {regBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                {regBusy ? t.working : t.createBtnPlain}
              </button>

              <p className="text-[10px] text-[#52615D]/75 dark:text-[#A4C8C1]/70 text-center leading-relaxed">
                {lang === 'ar'
                  ? 'بعد إنشاء الحساب يمكنك تفعيل الدخول بالبصمة من القائمة الجانبية ☰.'
                  : lang === 'de'
                  ? 'Nach der Registrierung aktivierst du den Fingerabdruck-Login im Seitenmenü ☰.'
                  : 'After creating your account, enable fingerprint sign-in from the side menu ☰.'}
              </p>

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
        </div>
      </div>

      {/* Momentary floating fingerprint hint — shows ONLY right after the
          visitor taps the fingerprint button without an enabled opt-in, then
          auto-dismisses (4.5s) or on tap. Never persists in the card. */}
      {fpToast && (
        <div
          className="df-float-toast absolute bottom-5 left-1/2 -translate-x-1/2 w-[min(92%,26rem)] z-[10] rounded-2xl bg-[#FFF9E8] dark:bg-[#2E2504] border border-[#C8962E]/50 shadow-2xl px-4 py-3"
          role="status"
          onClick={() => setFpToast(null)}
        >
          <div className="flex items-start gap-2.5" dir={dir}>
            <Fingerprint className="w-4 h-4 text-[#B8821D] dark:text-[#E8C35A] shrink-0 mt-0.5" />
            <p className="text-[11.5px] font-semibold text-[#6E4F12] dark:text-[#FBE8A6] leading-relaxed flex-1">
              {fpToast.text}
            </p>
          </div>
          {fpToast.cta && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setView('register');
                setFpToast(null);
                setFpCtaRegister(false);
              }}
              className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-[#093D38] dark:bg-[#E8C35A] px-3 py-1.5 text-[11px] font-bold text-white dark:text-[#041B18] cursor-pointer"
            >
              <UserRound className="w-3.5 h-3.5" /> {t.createAccountCta}
            </button>
          )}
        </div>
      )}
    </div>
  );
};
