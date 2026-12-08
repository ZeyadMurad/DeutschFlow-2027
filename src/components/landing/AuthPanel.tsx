import React, { useEffect, useState } from 'react';
import { AuthPopupModal } from './AuthPopupModal';
import type { UILanguage } from '../../types/media';

const DELETED_FLAG = 'df_account_deleted_v1';

interface AuthPanelProps {
  lang: UILanguage;
  onAuthenticated: () => void;
}

/**
 * Landing hero entry: the sign-in card ITSELF, embedded directly under the
 * headline (owner requirement — replaces the old gateway buttons grid).
 * Login, registration (via «سجّل الآن») and the fingerprint quick sign-in
 * all live inside the card. Right after a permanent account deletion the
 * confirmation banner is shown above the card instead of the form alone.
 */
export const AuthPanel: React.FC<AuthPanelProps> = ({ lang, onAuthenticated }) => {
  const dir = lang === 'ar' ? 'rtl' : 'ltr';
  const [deletedNotice, setDeletedNotice] = useState(false);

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

  return (
    <div dir={dir} className="w-full">
      {deletedNotice && (
        <div className="mb-3 flex items-center gap-2 rounded-xl bg-emerald-50 dark:bg-emerald-900/30 border border-emerald-300 dark:border-emerald-600/50 px-3.5 py-3">
          <span className="text-emerald-600 dark:text-emerald-400 text-lg leading-none">✓</span>
          <p className="text-xs font-bold text-emerald-800 dark:text-emerald-300">
            {lang === 'de'
              ? 'Dein Konto wurde endgültig gelöscht'
              : lang === 'en'
              ? 'Your account has been permanently deleted'
              : 'تم حذف حسابك نهائياً من المنصة'}
          </p>
        </div>
      )}
      <AuthPopupModal open inline lang={lang} initialView="login" onClose={() => undefined} onAuthenticated={onAuthenticated} />
    </div>
  );
};
