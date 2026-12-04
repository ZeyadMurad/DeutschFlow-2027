// Floating Smart Dictionary shortcut — an elegant, colorful, always-visible
// dictionary icon above the bottom navigation. One click opens the Smart
// Dictionary hub (القاموس الذكي) from anywhere in the app.
import React from 'react';
import type { UILanguage } from '../../types/media';

const LABELS: Record<UILanguage, string> = {
  ar: 'القاموس الذكي',
  de: 'Smartes Wörterbuch',
  en: 'Smart Dictionary',
};

export const FloatingDictionaryButton: React.FC<{
  lang: UILanguage;
  onClick: () => void;
}> = ({ lang, onClick }) => {
  const label = LABELS[lang];

  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className="group fixed bottom-24 end-4 z-40 flex flex-col items-center gap-1 cursor-pointer select-none outline-none"
    >
      <span className="relative flex w-14 h-14 rounded-2xl bg-gradient-to-br from-[#F3CF68] via-[#C8962E] to-[#0E4F47] p-[2px] shadow-lg shadow-[#C8962E]/40 transition-transform duration-200 group-hover:scale-110 group-hover:-rotate-3 group-active:scale-95">
        <span className="df-fab-pulse absolute inset-0 rounded-2xl pointer-events-none" aria-hidden="true" />
        <span className="w-full h-full rounded-[14px] bg-gradient-to-br from-[#0E4F47] to-[#093D38] dark:from-[#093D38] dark:to-[#041B18] flex items-center justify-center">
          {/* Colorful dictionary book glyph */}
          <svg viewBox="0 0 24 24" className="w-7 h-7 drop-shadow" aria-hidden="true">
            <path d="M7 3.5h11.2a1.8 1.8 0 0 1 1.8 1.8v13.4a1.8 1.8 0 0 1-1.8 1.8H7A2.5 2.5 0 0 1 4.5 18V6A2.5 2.5 0 0 1 7 3.5z" fill="#F7F3EA" />
            <rect x="4.5" y="3.5" width="3.4" height="17" rx="1.2" fill="#D85A40" />
            <rect x="4.5" y="3.5" width="1.7" height="17" rx="0.85" fill="#C8962E" />
            <rect x="9.4" y="7.2" width="8.4" height="1.7" rx="0.85" fill="#0E4F47" />
            <rect x="9.4" y="10.6" width="8.4" height="1.7" rx="0.85" fill="#C8962E" />
            <rect x="9.4" y="14" width="6.2" height="1.7" rx="0.85" fill="#D85A40" />
          </svg>
        </span>
      </span>
      <span className="rounded-full bg-[#093D38]/92 dark:bg-[#041B18]/92 text-white dark:text-[#F3CF68] text-[10px] font-bold px-2 py-0.5 shadow-md border border-[#F3CF68]/40">
        {label}
      </span>
    </button>
  );
};
