import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronLeft, ChevronRight, Globe, GraduationCap, ImagePlus, Loader2, UserRound } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { checkUsernameAvailable } from '../../services/accountApi';
import type { CEFRLevel, UILanguage } from '../../types/media';

const TEXT = {
  ar: {
    title: 'إكمال حسابك',
    subtitle: 'خطوتان سريعتان لحفظ رحلة تعلّمك للأبد — عبر كل أجهزتك',
    stepUsername: 'اسم المستخدم',
    stepCountry: 'الدولة',
    stepLevel: 'المستوى',
    usernameLabel: 'اسم المستخدم (بالإنجليزية)',
    usernameHint: '3–32 حرفاً إنجليزياً صغيراً أو أرقاماً أو _ أو . — يظهر في ملفك ويُستخدم للدخول.',
    displayNameLabel: 'الاسم المعروض (اختياري)',
    checking: 'جارٍ التحقق…',
    available: 'الاسم متاح ✓',
    taken: 'الاسم محجوز — اختر غيره',
    invalid: 'الاسم غير صالح',
    countryLabel: 'ابحث عن دولتك…',
    levelLabel: 'مستواك الحالي في الألمانية',
    levelHint: 'يحدد مسارك التعليمي (A0 مبتدئ تماماً → C2 متقدم).',
    avatarLabel: 'صورة ملفك الشخصي (اختياري)',
    avatarHint: 'JPG/PNG حتى ~450KB — تُحفظ على خادمك الآمن.',
    back: 'السابق',
    next: 'التالي',
    finish: 'إنشاء الحساب وحفظ كل شيء',
    saving: 'جارٍ الحفظ…',
    dbOffline: 'قاعدة البيانات الدائمة غير مُفعّلة على الخادم — يمكن إكمال الإعداد لاحقاً بعد ضبطها.',
  },
  de: {
    title: 'Konto vervollständigen',
    subtitle: 'Zwei schnelle Schritte, um deinen Lernpfad dauerhaft zu sichern',
    stepUsername: 'Benutzername',
    stepCountry: 'Land',
    stepLevel: 'Niveau',
    usernameLabel: 'Benutzername (lateinische Zeichen)',
    usernameHint: '3–32 Zeichen: Kleinbuchstaben, Zahlen, _ oder . — erscheint in deinem Profil.',
    displayNameLabel: 'Anzeigename (optional)',
    checking: 'Prüfe…',
    available: 'Name verfügbar ✓',
    taken: 'Name vergeben — bitte anderen wählen',
    invalid: 'Name ungültig',
    countryLabel: 'Land suchen…',
    levelLabel: 'Aktuelles Deutsch-Niveau',
    levelHint: 'Bestimmt deinen Lernpfad (A0 → C2).',
    avatarLabel: 'Profilbild (optional)',
    avatarHint: 'JPG/PNG bis ~450KB.',
    back: 'Zurück',
    next: 'Weiter',
    finish: 'Konto erstellen & alles speichern',
    saving: 'Speichert…',
    dbOffline: 'Persistente Datenbank nicht aktiv — Setup später möglich.',
  },
  en: {
    title: 'Complete your account',
    subtitle: 'Two quick steps to keep your learning journey forever — on every device',
    stepUsername: 'Username',
    stepCountry: 'Country',
    stepLevel: 'Level',
    usernameLabel: 'Username (latin characters)',
    usernameHint: '3–32 chars: lowercase letters, numbers, _ or . — shown on your profile.',
    displayNameLabel: 'Display name (optional)',
    checking: 'Checking…',
    available: 'Username available ✓',
    taken: 'Username taken — pick another',
    invalid: 'Username invalid',
    countryLabel: 'Search your country…',
    levelLabel: 'Your current German level',
    levelHint: 'Sets your learning path (A0 → C2).',
    avatarLabel: 'Profile picture (optional)',
    avatarHint: 'JPG/PNG up to ~450KB.',
    back: 'Back',
    next: 'Next',
    finish: 'Create account & save everything',
    saving: 'Saving…',
    dbOffline: 'Persistent database not enabled — you can finish setup later.',
  },
} as const;

/** Downscale an image file to a compact data URL (≤ 256px, JPEG q0.82). */
async function fileToCompactDataUrl(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 256 / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('canvas unavailable');
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();
  return canvas.toDataURL('image/jpeg', 0.82);
}

export const OnboardingModal: React.FC<{ lang: UILanguage }> = ({ lang }) => {
  const t = TEXT[lang];
  const { session, capabilities, completeOnboarding } = useAuth();
  const dir = lang === 'ar' ? 'rtl' : 'ltr';

  const [step, setStep] = useState<0 | 1 | 2>(0);
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [usernameState, setUsernameState] = useState<'idle' | 'checking' | 'available' | 'taken' | 'invalid'>('idle');
  const [countryQuery, setCountryQuery] = useState('');
  const [country, setCountry] = useState('');
  const [level, setLevel] = useState<CEFRLevel | ''>('');
  const [avatar, setAvatar] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Only for authenticated users whose onboarding is not complete yet
  const shouldShow = Boolean(session) && session?.profileComplete === false;
  const dbReady = capabilities?.database.configured === true;

  const usernameValidLocal = useMemo(
    () => /^[a-z0-9_.]{3,32}$/.test(username) && /^[a-z0-9_]/.test(username) && !username.endsWith('.'),
    [username]
  );

  useEffect(() => {
    if (!usernameValidLocal) {
      setUsernameState(username ? 'invalid' : 'idle');
      return;
    }
    if (debounceRef.current) clearTimeout(debounceRef.current);
    setUsernameState('checking');
    debounceRef.current = setTimeout(() => {
      void checkUsernameAvailable(username)
        .then((res) => setUsernameState(res.available ? 'available' : 'taken'))
        .catch(() => setUsernameState('idle'));
    }, 450);
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [username, usernameValidLocal]);

  const countries = capabilities?.countries || [];
  const filteredCountries = useMemo(() => {
    const q = countryQuery.trim().toLowerCase();
    if (!q) return countries.slice(0, 60);
    return countries
      .filter((c) => c.ar.includes(countryQuery.trim()) || c.en.toLowerCase().includes(q) || c.code.toLowerCase() === q)
      .slice(0, 60);
  }, [countries, countryQuery]);

  const canNext = step === 0
    ? usernameValidLocal && usernameState === 'available'
    : step === 1
      ? Boolean(country)
      : Boolean(level);

  const handlePickFile = useCallback(async (file: File | undefined) => {
    if (!file) return;
    try {
      const dataUrl = await fileToCompactDataUrl(file);
      setAvatar(dataUrl);
    } catch {
      setError(lang === 'ar' ? 'تعذر قراءة الصورة.' : lang === 'de' ? 'Bild konnte nicht gelesen werden.' : 'Could not read the image.');
    }
  }, [lang]);

  const handleFinish = useCallback(async () => {
    if (!session || !level || !country || !username) return;
    setSaving(true);
    setError(null);
    try {
      await completeOnboarding({
        username,
        country,
        germanLevel: level as CEFRLevel,
        displayName: displayName.trim() || undefined,
        avatarDataUrl: avatar || undefined,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'فشل إنشاء الحساب.');
    } finally {
      setSaving(false);
    }
  }, [session, username, country, level, displayName, avatar, completeOnboarding]);

  if (!shouldShow) return null;

  const BackIcon = dir === 'rtl' ? ChevronRight : ChevronLeft;
  const NextIcon = dir === 'rtl' ? ChevronLeft : ChevronRight;

  return (
    <div className="fixed inset-0 z-[95] flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-sm p-3 sm:p-6" dir={dir}>
      <div className="df-card w-full max-w-md rounded-3xl border border-[#0D4A42]/20 dark:border-[#3EF2DF]/30 bg-white dark:bg-[#05201D] shadow-2xl overflow-hidden max-h-[92vh] flex flex-col">
        <div className="px-5 pt-5 pb-3 bg-gradient-to-b from-[#0E4F47]/10 to-transparent">
          <div className="flex items-center gap-3">
            <span className="w-11 h-11 rounded-2xl bg-gradient-to-br from-[#0E4F47] to-[#052522] border border-[#3EF2DF]/30 flex items-center justify-center shrink-0">
              <UserRound className="w-5.5 h-5.5 text-[#E8C35A]" />
            </span>
            <div className="min-w-0">
              <h2 className="text-base font-extrabold text-[#093D38] dark:text-white">{t.title}</h2>
              <p className="text-[11px] text-[#52615D] dark:text-[#A4C8C1] leading-snug">{t.subtitle}</p>
            </div>
          </div>
          <div className="mt-3 flex gap-1.5" aria-hidden="true">
            {[0, 1, 2].map((i) => (
              <span
                key={i}
                className={`h-1.5 flex-1 rounded-full transition-colors ${i <= step ? 'bg-[#E8C35A]' : 'bg-[#0D4A42]/15 dark:bg-white/12'}`}
              />
            ))}
          </div>
          <div className="mt-2 flex justify-between text-[10px] font-bold text-[#52615D] dark:text-[#A4C8C1]">
            <span className={step === 0 ? 'text-[#0E4F47] dark:text-[#3EF2DF]' : ''}>{t.stepUsername}</span>
            <span className={step === 1 ? 'text-[#0E4F47] dark:text-[#3EF2DF]' : ''}>{t.stepCountry}</span>
            <span className={step === 2 ? 'text-[#0E4F47] dark:text-[#3EF2DF]' : ''}>{t.stepLevel}</span>
          </div>
        </div>

        <div className="px-5 py-4 space-y-4 overflow-y-auto">
          {!dbReady && (
            <div className="text-[11px] rounded-xl bg-[#FFF9E8] dark:bg-[#3A2E05]/60 border border-[#C8962E]/30 text-[#6E4F12] dark:text-[#FBE8A6] px-3 py-2 leading-relaxed">
              {t.dbOffline}
            </div>
          )}

          {step === 0 && (
            <div className="space-y-3">
              <label className="block">
                <span className="text-xs font-bold text-[#093D38] dark:text-white">{t.usernameLabel}</span>
                <input
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value.trim().toLowerCase())}
                  autoComplete="username"
                  spellCheck={false}
                  dir="ltr"
                  className="mt-1.5 w-full rounded-xl border-2 border-[#0D4A42]/15 dark:border-white/15 bg-white dark:bg-[#03201D] px-3.5 py-2.5 text-sm font-semibold text-[#093D38] dark:text-white focus:border-[#E8C35A] focus:outline-none"
                  placeholder="zayad_2027"
                />
              </label>
              {usernameState === 'checking' && (
                <p className="text-[11px] text-[#52615D] dark:text-[#A4C8C1] flex items-center gap-1.5">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" /> {t.checking}
                </p>
              )}
              {usernameState === 'available' && (
                <p className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300 flex items-center gap-1.5">
                  <Check className="w-3.5 h-3.5" /> {t.available}
                </p>
              )}
              {usernameState === 'taken' && <p className="text-[11px] font-bold text-[#B3261E] dark:text-[#FFB4AB]">{t.taken}</p>}
              {usernameState === 'invalid' && <p className="text-[11px] font-bold text-[#B3261E] dark:text-[#FFB4AB]">{t.invalid}</p>}
              <p className="text-[10px] text-[#52615D]/80 dark:text-[#A4C8C1]/75 leading-relaxed">{t.usernameHint}</p>
              <label className="block">
                <span className="text-xs font-bold text-[#093D38] dark:text-white">{t.displayNameLabel}</span>
                <input
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border-2 border-[#0D4A42]/15 dark:border-white/15 bg-white dark:bg-[#03201D] px-3.5 py-2.5 text-sm text-[#093D38] dark:text-white focus:border-[#E8C35A] focus:outline-none"
                />
              </label>
            </div>
          )}

          {step === 1 && (
            <div className="space-y-3">
              <div className="relative">
                <Globe className="absolute top-1/2 -translate-y-1/2 start-3 w-4 h-4 text-[#52615D]" />
                <input
                  type="text"
                  value={countryQuery}
                  onChange={(e) => setCountryQuery(e.target.value)}
                  className="w-full rounded-xl border-2 border-[#0D4A42]/15 dark:border-white/15 bg-white dark:bg-[#03201D] ps-9 pe-3 py-2.5 text-sm text-[#093D38] dark:text-white focus:border-[#E8C35A] focus:outline-none"
                  placeholder={t.countryLabel}
                />
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 max-h-56 overflow-y-auto">
                {filteredCountries.map((c) => (
                  <button
                    key={c.code}
                    type="button"
                    onClick={() => setCountry(c.code)}
                    className={`rounded-lg px-2 py-2 text-[11px] font-semibold border transition-colors text-start ${
                      country === c.code
                        ? 'bg-[#0E4F47] text-white border-[#E8C35A]'
                        : 'bg-white dark:bg-[#03201D] text-[#093D38] dark:text-[#A4C8C1] border-[#0D4A42]/12 dark:border-white/12 hover:border-[#E8C35A]/60'
                    }`}
                  >
                    <span className="block truncate">{lang === 'en' ? c.en : c.ar}</span>
                    <span className="block text-[9px] opacity-60">{c.code}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4">
              <div>
                <p className="text-xs font-bold text-[#093D38] dark:text-white flex items-center gap-1.5">
                  <GraduationCap className="w-4 h-4 text-[#E8C35A]" /> {t.levelLabel}
                </p>
                <p className="text-[10px] text-[#52615D] dark:text-[#A4C8C1] mt-1">{t.levelHint}</p>
                <div className="mt-2.5 grid grid-cols-4 gap-1.5">
                  {(['A0', 'A1', 'A2', 'B1', 'B2', 'C1', 'C2'] as CEFRLevel[]).map((lv) => (
                    <button
                      key={lv}
                      type="button"
                      onClick={() => setLevel(lv)}
                      className={`rounded-xl py-2.5 text-sm font-extrabold border-2 transition-colors ${
                        level === lv
                          ? 'bg-[#0E4F47] text-white border-[#E8C35A]'
                          : 'bg-white dark:bg-[#03201D] text-[#093D38] dark:text-[#A4C8C1] border-[#0D4A42]/12 dark:border-white/12 hover:border-[#E8C35A]/60'
                      }`}
                    >
                      {lv}
                    </button>
                  ))}
                </div>
              </div>
              <div className="rounded-xl border border-dashed border-[#0D4A42]/25 dark:border-white/20 p-3">
                <p className="text-xs font-bold text-[#093D38] dark:text-white flex items-center gap-1.5">
                  <ImagePlus className="w-4 h-4 text-[#E8C35A]" /> {t.avatarLabel}
                </p>
                <div className="mt-2 flex items-center gap-3">
                  {avatar ? (
                    <img src={avatar} alt="" className="w-14 h-14 rounded-full object-cover border-2 border-[#E8C35A]" />
                  ) : (
                    <span className="w-14 h-14 rounded-full bg-[#0E4F47]/10 dark:bg-white/10 flex items-center justify-center">
                      <UserRound className="w-7 h-7 text-[#0E4F47]/50 dark:text-white/40" />
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="text-[11px] font-bold text-[#0E4F47] dark:text-[#3EF2DF] underline underline-offset-2"
                  >
                    {avatar ? (lang === 'ar' ? 'تغيير الصورة' : lang === 'de' ? 'Ändern' : 'Change') : (lang === 'ar' ? 'اختيار صورة' : lang === 'de' ? 'Wählen' : 'Choose image')}
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    className="hidden"
                    onChange={(e) => void handlePickFile(e.target.files?.[0])}
                  />
                </div>
                <p className="text-[10px] text-[#52615D]/80 dark:text-[#A4C8C1]/75 mt-1.5">{t.avatarHint}</p>
              </div>
            </div>
          )}

          {error && (
            <div role="alert" className="text-xs text-[#B3261E] dark:text-[#FFB4AB] bg-[#B3261E]/8 rounded-lg px-3 py-2 leading-relaxed">
              {error}
            </div>
          )}
        </div>

        <div className="px-5 py-4 border-t border-[#0D4A42]/10 dark:border-white/10 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => (step === 0 ? null : setStep((s) => (s - 1) as 0 | 1))}
            disabled={step === 0}
            className="inline-flex items-center gap-1 text-xs font-bold text-[#52615D] dark:text-[#A4C8C1] disabled:opacity-40"
          >
            <BackIcon className="w-4 h-4" /> {t.back}
          </button>
          {step < 2 ? (
            <button
              type="button"
              onClick={() => canNext && setStep((s) => (s + 1) as 1 | 2)}
              disabled={!canNext}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#0E4F47] text-white px-4 py-2.5 text-xs font-extrabold disabled:opacity-40 hover:bg-[#0B3D37] transition-colors"
            >
              {t.next} <NextIcon className="w-4 h-4" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void handleFinish()}
              disabled={!canNext || saving}
              className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-l from-[#0E4F47] to-[#0B3D37] text-[#E8C35A] px-5 py-2.5 text-xs font-extrabold disabled:opacity-50 hover:shadow-lg transition-all"
            >
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
              {saving ? t.saving : t.finish}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
