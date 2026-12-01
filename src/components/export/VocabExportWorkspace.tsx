// DeutschFlow Phase 3 — Vocabulary Export workspace (Brief §8).
// Selectable collections, live preview, CSV / Anki-TSV / Anki-pipe formats
// and three card templates. All deterministic — the same unified vocabulary
// source used everywhere in DeutschFlow (§9.5).

import React, { useMemo, useState } from 'react';
import { Download, Eye, FileSpreadsheet, Filter, Layers, Package } from 'lucide-react';
import { downloadExport, generateExport, listCollections, type CardTemplate, type ExportFormat, type ExportFilters } from '../../services/vocabExport';
import { useUserData } from '../../context/UserDataContext';
import type { UILanguage } from '../../types/media';

const T = {
  ar: {
    title: 'تصدير المفردات — Anki / CSV',
    subtitle: 'مفرداتك ملكك: صدّرها واستمر في المراجعة خارج DeutschFlow',
    select: 'اختيار',
    allVocab: 'كل المفردات المحفوظة',
    selectedOnly: 'المحدد فقط',
    byCollection: 'حسب التصنيف',
    byLevel: 'حسب المستوى',
    withSentences: 'مع جمل سياقية فقط',
    includeNotes: 'تضمين ملاحظاتي الشخصية',
    format: 'صيغة الملف',
    csv: 'CSV (Excel)',
    ankiTsv: 'Anki (TSV)',
    ankiPipe: 'Anki (نص أساسي)',
    template: 'قالب البطاقة',
    tplDeToMeaning: 'ألماني → المعنى',
    tplMeaningToDe: 'المعنى → ألماني',
    tplSentence: 'بطاقة جملة',
    preview: 'معاينة قبل التنزيل',
    download: 'تنزيل',
    downloaded: 'تم التنزيل ✓',
    empty: 'لا توجد مفردات مطابقة — احفظ كلمات من القاموس الذكي أو الكاريوكي الإذاعي أولاً.',
    rows: 'صف',
    deduped: 'بعد إزالة التكرار',
    collections: 'التصنيفات',
    levels: 'المستويات',
    ankiNote: 'ملف Anki يُستورد عبر File → Import في برنامج Anki مع الفاصل الافتراضي.',
  },
  en: {
    title: 'Vocabulary Export — Anki / CSV',
    subtitle: 'Your vocabulary, your data: keep reviewing outside DeutschFlow',
    select: 'Selection',
    allVocab: 'All saved vocabulary',
    selectedOnly: 'Selected only',
    byCollection: 'By collection',
    byLevel: 'By CEFR level',
    withSentences: 'Only entries with context sentences',
    includeNotes: 'Include my personal notes',
    format: 'File format',
    csv: 'CSV (Excel)',
    ankiTsv: 'Anki (TSV)',
    ankiPipe: 'Anki (plain text)',
    template: 'Card template',
    tplDeToMeaning: 'German → Meaning',
    tplMeaningToDe: 'Meaning → German',
    tplSentence: 'Sentence-based card',
    preview: 'Preview before download',
    download: 'Download',
    downloaded: 'Downloaded ✓',
    empty: 'No matching vocabulary — save words from the Smart Dictionary or Radio Karaoke first.',
    rows: 'rows',
    deduped: 'after deduplication',
    collections: 'Collections',
    levels: 'Levels',
    ankiNote: 'Import the Anki file via File → Import with the default tab separator.',
  },
  de: {
    title: 'Wortschatz-Export — Anki / CSV',
    subtitle: 'Dein Wortschatz, deine Daten: weiterlernen außerhalb von DeutschFlow',
    select: 'Auswahl',
    allVocab: 'Gesamter Wortschatz',
    selectedOnly: 'Nur Auswahl',
    byCollection: 'Nach Sammlung',
    byLevel: 'Nach Niveau',
    withSentences: 'Nur Einträge mit Beispielsätzen',
    includeNotes: 'Persönliche Notizen einschließen',
    format: 'Dateiformat',
    csv: 'CSV (Excel)',
    ankiTsv: 'Anki (TSV)',
    ankiPipe: 'Anki (Text)',
    template: 'Kartenvorlage',
    tplDeToMeaning: 'Deutsch → Bedeutung',
    tplMeaningToDe: 'Bedeutung → Deutsch',
    tplSentence: 'Satzkarte',
    preview: 'Vorschau vor dem Download',
    download: 'Herunterladen',
    downloaded: 'Heruntergeladen ✓',
    empty: 'Kein passender Wortschatz — speichere zuerst Wörter im Smart Dictionary oder Radio Karaoke.',
    rows: 'Zeilen',
    deduped: 'nach Deduplizierung',
    collections: 'Sammlungen',
    levels: 'Niveaus',
    ankiNote: 'Anki-Datei über File → Import mit Tab-Trenner importieren.',
  },
} as const;

const CEFR_FILTERS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];

export const VocabExportWorkspace: React.FC<{ lang: UILanguage }> = ({ lang }) => {
  const t = T[lang];
  const { data } = useUserData();
  const [mode, setMode] = useState<'all' | 'collection' | 'level'>('all');
  const [collection, setCollection] = useState<string>('');
  const [level, setLevel] = useState<string>('');
  const [onlySentences, setOnlySentences] = useState(false);
  const [includeNotes, setIncludeNotes] = useState(false);
  const [format, setFormat] = useState<ExportFormat>('csv');
  const [template, setTemplate] = useState<CardTemplate>('de_to_meaning');
  const [downloaded, setDownloaded] = useState(false);

  const filters: ExportFilters = useMemo(
    () => ({
      collection: mode === 'collection' && collection ? collection : undefined,
      cefrLevel: mode === 'level' && level ? level : undefined,
      onlyWithSentences: onlySentences || undefined,
      includeNotes: includeNotes || undefined,
    }),
    [mode, collection, level, onlySentences, includeNotes]
  );

  const collections = useMemo(() => listCollections(data.vocabulary), [data.vocabulary]);
  const preview = useMemo(() => generateExport(data.vocabulary, format, template, filters), [data.vocabulary, format, template, filters]);

  const previewRows = useMemo(() => {
    const lines = preview.content.split(/\r?\n/).slice(format === 'csv' ? 1 : 0);
    return lines.slice(0, 6).map((l) => (format === 'csv' ? l.split(',') : format === 'anki_tsv' ? l.split('\t') : l.split('|')));
  }, [preview, format]);

  const handleDownload = () => {
    downloadExport(data.vocabulary, format, template, filters);
    setDownloaded(true);
    window.setTimeout(() => setDownloaded(false), 2500);
  };

  const formats: Array<{ id: ExportFormat; label: string; icon: React.ReactNode }> = [
    { id: 'csv', label: t.csv, icon: <FileSpreadsheet className="w-3.5 h-3.5" /> },
    { id: 'anki_tsv', label: t.ankiTsv, icon: <Package className="w-3.5 h-3.5" /> },
    { id: 'anki_pipe', label: t.ankiPipe, icon: <Layers className="w-3.5 h-3.5" /> },
  ];

  return (
    <div className="df-card rounded-2xl p-4 sm:p-5 max-w-3xl mx-auto">
      <div className="mb-4">
        <h3 className="text-sm font-bold text-[#093D38] dark:text-white">{t.title}</h3>
        <p className="text-[11px] text-[#52615D] dark:text-[#9EC5BE] mt-0.5">{t.subtitle}</p>
      </div>

      {/* Selection mode */}
      <div className="mb-4">
        <p className="text-xs font-bold text-[#093D38] dark:text-white mb-2 uppercase tracking-wider inline-flex items-center gap-1.5">
          <Filter className="w-3.5 h-3.5 text-[#C8962E]" /> {t.select}
        </p>
        <div className="flex flex-wrap gap-1.5 mb-2.5">
          {(
            [
              { id: 'all', label: t.allVocab },
              { id: 'collection', label: t.byCollection },
              { id: 'level', label: t.byLevel },
            ] as const
          ).map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => setMode(m.id)}
              className={`px-3 py-1.5 rounded-full text-xs font-bold cursor-pointer border transition-colors ${
                mode === m.id
                  ? 'bg-[#093D38] text-white dark:bg-[#E8C35A] dark:text-[#041B18] border-transparent'
                  : 'bg-white dark:bg-[#062924] border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 text-[#52615D] dark:text-[#CFE5E0]'
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>
        {mode === 'collection' && (
          <div className="flex flex-wrap gap-1.5 mb-2">
            {collections.length === 0 && <p className="text-xs text-[#52615D]">—</p>}
            {collections.map((c) => (
              <button
                key={c.name}
                type="button"
                onClick={() => setCollection(collection === c.name ? '' : c.name)}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer border ${
                  collection === c.name
                    ? 'border-[#C8962E] text-[#C8962E] dark:text-[#E8C35A] bg-[#C8962E]/10'
                    : 'border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 text-[#52615D] dark:text-[#CFE5E0]'
                }`}
              >
                {c.name} <span className="font-mono-num">({c.count})</span>
              </button>
            ))}
          </div>
        )}
        {mode === 'level' && (
          <div className="flex flex-wrap gap-1.5 mb-2">
            {CEFR_FILTERS.map((lv) => (
              <button
                key={lv}
                type="button"
                onClick={() => setLevel(level === lv ? '' : lv)}
                className={`px-2.5 py-1 rounded-lg text-xs font-bold cursor-pointer border font-mono-num ${
                  level === lv
                    ? 'border-[#C8962E] text-[#C8962E] dark:text-[#E8C35A] bg-[#C8962E]/10'
                    : 'border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 text-[#52615D] dark:text-[#CFE5E0]'
                }`}
              >
                {lv}
              </button>
            ))}
          </div>
        )}
        <div className="flex flex-wrap gap-4 mt-1">
          <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#172320] dark:text-[#E8F3F0] cursor-pointer">
            <input type="checkbox" checked={onlySentences} onChange={(e) => setOnlySentences(e.target.checked)} className="w-4 h-4 accent-[#0D4A42]" />
            {t.withSentences}
          </label>
          <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#172320] dark:text-[#E8F3F0] cursor-pointer">
            <input type="checkbox" checked={includeNotes} onChange={(e) => setIncludeNotes(e.target.checked)} className="w-4 h-4 accent-[#0D4A42]" />
            {t.includeNotes}
          </label>
        </div>
      </div>

      {/* Format + template */}
      <div className="grid sm:grid-cols-2 gap-4 mb-4">
        <div>
          <p className="text-xs font-bold text-[#093D38] dark:text-white mb-2 uppercase tracking-wider">{t.format}</p>
          <div className="flex flex-wrap gap-1.5">
            {formats.map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setFormat(f.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer border inline-flex items-center gap-1.5 transition-colors ${
                  format === f.id
                    ? 'bg-[#093D38] text-white dark:bg-[#E8C35A] dark:text-[#041B18] border-transparent'
                    : 'bg-white dark:bg-[#062924] border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 text-[#52615D] dark:text-[#CFE5E0]'
                }`}
              >
                {f.icon}
                {f.label}
              </button>
            ))}
          </div>
        </div>
        <div>
          <p className="text-xs font-bold text-[#093D38] dark:text-white mb-2 uppercase tracking-wider">{t.template}</p>
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                { id: 'de_to_meaning', label: t.tplDeToMeaning },
                { id: 'meaning_to_de', label: t.tplMeaningToDe },
                { id: 'sentence_based', label: t.tplSentence },
              ] as const
            ).map((tp) => (
              <button
                key={tp.id}
                type="button"
                onClick={() => setTemplate(tp.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer border transition-colors ${
                  template === tp.id
                    ? 'bg-[#0D4A42] text-white dark:bg-[#3EF2DF]/20 dark:text-[#7FF9EB] border-transparent'
                    : 'bg-white dark:bg-[#062924] border-[#0D4A42]/15 dark:border-[#3EF2DF]/25 text-[#52615D] dark:text-[#CFE5E0]'
                }`}
              >
                {tp.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Preview */}
      <div className="rounded-2xl border border-[#0D4A42]/12 dark:border-[#3EF2DF]/20 overflow-hidden mb-4">
        <div className="flex items-center justify-between px-3.5 py-2 bg-[#0D4A42]/6 dark:bg-[#3EF2DF]/10 border-b border-[#0D4A42]/12 dark:border-[#3EF2DF]/20">
          <p className="text-xs font-bold text-[#093D38] dark:text-white inline-flex items-center gap-1.5">
            <Eye className="w-3.5 h-3.5 text-[#C8962E]" /> {t.preview}
          </p>
          <p className="text-[11px] font-mono-num text-[#52615D] dark:text-[#9EC5BE]">
            {preview.count} {t.rows} · {preview.skipped} {t.deduped}
          </p>
        </div>
        {preview.count === 0 ? (
          <p className="text-xs text-[#52615D] dark:text-[#9EC5BE] px-3.5 py-6 text-center">{t.empty}</p>
        ) : (
          <div className="overflow-x-auto df-scrollbar max-h-44">
            <table className="w-full text-[11px]" dir="ltr">
              <tbody>
                {previewRows.map((row, i) => (
                  <tr key={i} className={i % 2 === 0 ? 'bg-white/60 dark:bg-[#062924]/60' : ''}>
                    {row.slice(0, 6).map((cell, j) => (
                      <td key={j} className="px-2.5 py-1.5 border-b border-[#0D4A42]/8 dark:border-[#3EF2DF]/10 whitespace-nowrap max-w-[180px] truncate font-german">
                        {cell}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Download */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={handleDownload}
          disabled={preview.count === 0}
          className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#F3CF68] to-[#C8962E] text-[#041B18] text-sm font-extrabold inline-flex items-center gap-2 cursor-pointer shadow-md hover:brightness-105 disabled:opacity-50"
        >
          <Download className="w-4 h-4" />
          {downloaded ? t.downloaded : `${t.download} (${preview.count})`}
        </button>
        {format !== 'csv' && (
          <p className="text-[11px] text-[#52615D] dark:text-[#9EC5BE] inline-flex items-center gap-1.5">
            <Package className="w-3 h-3" /> {t.ankiNote}
          </p>
        )}
      </div>
    </div>
  );
};
