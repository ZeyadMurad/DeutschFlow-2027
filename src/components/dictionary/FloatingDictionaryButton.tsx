// Floating Smart Dictionary shortcut — the brand dictionary artwork (open
// book + "Wort" magnifier, gold ring on teal) as a glowing round button above
// the bottom navigation, with the "القاموس الذكي" label right under it. One
// click opens the Smart Dictionary hub from anywhere in the app.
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
      className="group fixed bottom-24 end-4 z-40 flex flex-col items-center gap-1.5 cursor-pointer select-none outline-none"
    >
      {/* Glowing gold halo behind the artwork */}
      <span className="df-fab-glow absolute top-0 w-16 h-16 rounded-full pointer-events-none" aria-hidden="true" />
      <span className="relative flex w-16 h-16 rounded-full p-[2.5px] bg-gradient-to-br from-[#F7DF8A] via-[#D4AF37] to-[#9A731D] shadow-[0_4px_18px_rgba(212,175,55,0.55)] transition-transform duration-200 group-hover:scale-110 group-active:scale-95">
        <span className="df-fab-pulse absolute inset-0 rounded-full pointer-events-none" aria-hidden="true" />
        <span className="w-full h-full rounded-full overflow-hidden bg-gradient-to-br from-[#0E4F47] to-[#052420] flex items-center justify-center ring-1 ring-[#0D4A42]/40">
          {/* The brand dictionary artwork — open book + magnifier, same design
              and colors as the app's icon set */}
          <img
            src="/brand/deutschflow-logo.png"
            alt=""
            aria-hidden="true"
            draggable={false}
            className="w-full h-full object-cover drop-shadow-md group-hover:scale-[1.06] transition-transform duration-300"
          />
        </span>
      </span>
      <span className="relative rounded-full bg-[#093D38]/92 dark:bg-[#041B18]/92 text-white dark:text-[#F3CF68] text-[10px] font-bold px-2.5 py-0.5 shadow-md border border-[#F3CF68]/45">
        {label}
      </span>
    </button>
  );
};
