import React, { useEffect } from 'react';
import { Loader2 } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import type { UILanguage } from '../../types/media';

const TEXT = {
  ar: {
    or: 'أو',
    google: 'المتابعة بحساب Google',
    hint: 'يدخل نفس حسابك من أي جهاز — بيانات تعلّمك محفوظة على الخادم.',
    dbOff: 'تسجيل الدخول عبر Google يتطلب تفعيل قاعدة البيانات على الخادم.',
  },
  de: {
    or: 'oder',
    google: 'Mit Google-Konto fortfahren',
    hint: 'Dieses Konto funktioniert auf allen Geräten — Lerndaten bleiben am Server.',
    dbOff: 'Google-Anmeldung erfordert die aktivierte Datenbank.',
  },
  en: {
    or: 'or',
    google: 'Continue with Google',
    hint: 'One account across all your devices — learning data stored on the server.',
    dbOff: 'Google sign-in requires the database to be enabled.',
  },
} as const;

/** The Google OAuth row under the fingerprint card. Renders only when the
 *  server reports Google + database enabled (capabilities endpoint). */
export const GoogleAuthRow: React.FC<{ lang: UILanguage; onAuthenticated: () => void }> = ({ lang, onAuthenticated }) => {
  const t = TEXT[lang];
  const { capabilities, authError, clearAuthError, session, initializing, googleJustSignedIn, startGoogleSignIn } = useAuth();

  // Auto-enter the workspace ONLY right after a Google OAuth redirect landed
  // back on this page. A merely restored session (stored token) never unlocks
  // automatically — the fingerprint gate stays the intended entry.
  useEffect(() => {
    if (googleJustSignedIn && !initializing && session) {
      onAuthenticated();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [googleJustSignedIn, initializing, session]);

  if (!capabilities?.google.enabled || !capabilities?.database.configured) return null;

  return (
    <div className="space-y-2" dir={lang === 'ar' ? 'rtl' : 'ltr'}>
      <div className="flex items-center gap-3">
        <span className="h-px flex-1 bg-[#0D4A42]/15 dark:bg-white/15" />
        <span className="text-[10px] font-bold text-[#DFECE9]/70">{t.or}</span>
        <span className="h-px flex-1 bg-[#0D4A42]/15 dark:bg-white/15" />
      </div>
      <button
        type="button"
        onClick={() => startGoogleSignIn('signin')}
        className="w-full rounded-2xl border-2 border-[#0D4A42]/16 dark:border-[#3EF2DF]/30 bg-white/92 dark:bg-[#062924]/92 px-4 py-3 flex items-center justify-center gap-2.5 hover:border-[#E8C35A] active:scale-[0.99] transition-all"
      >
        <svg viewBox="0 0 24 24" className="w-5 h-5 shrink-0" aria-hidden="true">
          <path
            fill="#4285F4"
            d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.5h6.5a5.6 5.6 0 0 1-2.4 3.6v3h3.9c2.3-2.1 3.5-5.2 3.5-8.8Z"
          />
          <path
            fill="#34A853"
            d="M12 24c3.2 0 6-1.1 7.9-2.9l-3.9-3c-1 .7-2.4 1.2-4 1.2-3.1 0-5.8-2.1-6.7-5h-4v3.1A12 12 0 0 0 12 24Z"
          />
          <path fill="#FBBC05" d="M5.3 14.3a7.2 7.2 0 0 1 0-4.6V6.6h-4a12 12 0 0 0 0 10.8l4-3.1Z" />
          <path
            fill="#EA4335"
            d="M12 4.7c1.8 0 3.3.6 4.5 1.8l3.4-3.4A12 12 0 0 0 1.3 6.6l4 3.1c.9-2.9 3.6-5 6.7-5Z"
          />
        </svg>
        <span className="text-sm font-extrabold text-[#093D38] dark:text-white">{t.google}</span>
      </button>
      <p className="text-[10px] text-center text-[#DFECE9]/70 leading-relaxed">{t.hint}</p>
      {authError && (
        <div role="alert" className="flex items-start gap-2 text-xs text-[#FFB4AB] bg-[#B3261E]/15 rounded-lg px-3 py-2 leading-relaxed">
          <Loader2 className="w-0 h-0" />
          <span className="flex-1">{authError}</span>
          <button type="button" onClick={clearAuthError} className="font-bold underline underline-offset-2 shrink-0">
            ✕
          </button>
        </div>
      )}
    </div>
  );
};
