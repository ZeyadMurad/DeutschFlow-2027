// Smart Dictionary Hub — القاموس الذكي + ترجمة الجمل (ex-"تعدين الجمل").
// The sentence-translation lab used to be a standalone home card; it now lives
// here as the second tab of the Smart Dictionary. The standalone 'mining'
// route stays registered as a fallback for deep links and internal CTAs.
import React, { useState } from 'react';
import { BookOpen, Languages } from 'lucide-react';
import { SmartDictionaryWorkspace } from './SmartDictionaryWorkspace';
import { SentenceMiningWorkspace } from '../mining/SentenceMiningWorkspace';
import type { UILanguage } from '../../types/media';

type HubTab = 'dictionary' | 'translation';

const LABELS: Record<UILanguage, Record<HubTab, string>> = {
  ar: { dictionary: 'القاموس الذكي', translation: 'ترجمة الجمل' },
  de: { dictionary: 'Smartes Wörterbuch', translation: 'Satzübersetzung' },
  en: { dictionary: 'Smart Dictionary', translation: 'Sentence Translation' },
};

export const DictionaryHub: React.FC<{ lang: UILanguage; onBack: () => void }> = ({
  lang,
  onBack,
}) => {
  const [tab, setTab] = useState<HubTab>('dictionary');
  const labels = LABELS[lang];

  return (
    <div className="space-y-4">
      {/* Hub tabs — القاموس الذكي | ترجمة الجمل */}
      <div className="df-card rounded-2xl p-2.5 flex flex-wrap gap-1.5">
        <button
          type="button"
          onClick={() => setTab('dictionary')}
          className={`px-3.5 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
            tab === 'dictionary'
              ? 'bg-[#093D38] text-white dark:bg-[#E8C35A] dark:text-[#041B18]'
              : 'bg-[#F7F3EA] dark:bg-[#041B18] text-[#172320] dark:text-[#DCECE8] hover:bg-[#EFE8D8] dark:hover:bg-[#0B3C35]'
          }`}
        >
          <BookOpen className="w-3.5 h-3.5" />
          <span>{labels.dictionary}</span>
        </button>
        <button
          type="button"
          onClick={() => setTab('translation')}
          className={`px-3.5 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
            tab === 'translation'
              ? 'bg-[#093D38] text-white dark:bg-[#E8C35A] dark:text-[#041B18]'
              : 'bg-[#F7F3EA] dark:bg-[#041B18] text-[#172320] dark:text-[#DCECE8] hover:bg-[#EFE8D8] dark:hover:bg-[#0B3C35]'
          }`}
        >
          <Languages className="w-3.5 h-3.5" />
          <span>{labels.translation}</span>
        </button>
      </div>

      {tab === 'dictionary' ? (
        <SmartDictionaryWorkspace
          lang={lang}
          onBack={onBack}
          onGoMining={() => setTab('translation')}
        />
      ) : (
        <SentenceMiningWorkspace lang={lang} />
      )}
    </div>
  );
};
