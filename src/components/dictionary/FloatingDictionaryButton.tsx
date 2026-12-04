// Floating Smart Dictionary shortcut — the learner-uploaded dictionary
// artwork (open book + "Wort" magnifier with its own gold frame on teal)
// IS the button: transparent background, breathing gold glow behind it and
// the "القاموس الذكي" label right under it. One click opens the Smart
// Dictionary hub from anywhere in the app.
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
      {/* Soft breathing gold halo behind the artwork */}
      <span className="df-fab-glow absolute top-0 w-[76px] h-[76px] rounded-full pointer-events-none" aria-hidden="true" />
      {/* The dictionary artwork itself is the button shape */}
      <span className="relative flex w-[68px] h-[68px] items-center justify-center transition-transform duration-200 group-hover:scale-110 group-active:scale-95">
        <span className="df-fab-pulse absolute inset-0 rounded-[26px] pointer-events-none" aria-hidden="true" />
        <img
          src="/brand/smart-dictionary.png"
          alt=""
          aria-hidden="true"
          draggable={false}
          className="w-full h-full object-contain drop-shadow-[0_6px_16px_rgba(212,175,55,0.55)] group-hover:drop-shadow-[0_6px_22px_rgba(247,223,138,0.75)] transition-[filter] duration-300"
        />
      </span>
      <span className="relative rounded-full bg-[#093D38]/92 dark:bg-[#041B18]/92 text-white dark:text-[#F3CF68] text-[10px] font-bold px-2.5 py-0.5 shadow-md border border-[#F3CF68]/45">
        {label}
      </span>
    </button>
  );
};
