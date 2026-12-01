// DeutschFlow Phase 3 — Vocabulary export engine (Brief §8).
// Deterministic data transformation — deliberately NOT AI (§10.1): CSV/TSV
// formatting, deduplication and column handling are exact operations.
//
// Formats:
// - CSV (UTF-8 with BOM so Excel opens umlauts correctly; RFC 4180 quoting).
// - Anki TSV (tab-separated, #separator:Tab header — imports via Anki's
//   "Import File" with default settings; fields configurable by template).
// - Anki plain text (compatibility "Basic" import: #separator:Pipe).
//
// The source of truth is ALWAYS the unified learner vocabulary
// (LearnerProfileState.vocabulary) — the same collection used by the Smart
// Dictionary, the SM-2 review engine and Sentence Mining (§9.5).

import type { VocabItem } from '../types/media';

export type ExportFormat = 'csv' | 'anki_tsv' | 'anki_pipe';
export type CardTemplate = 'de_to_meaning' | 'meaning_to_de' | 'sentence_based';

export interface ExportFilters {
  /** Restrict to these vocab ids (selection mode). */
  selectedIds?: string[];
  /** Restrict to one collection (category). */
  collection?: string;
  /** Restrict to a CEFR level. */
  cefrLevel?: string;
  /** Include only entries that carry a context sentence. */
  onlyWithSentences?: boolean;
  /** Include the learner's personal notes column (opt-in, §8.4). */
  includeNotes?: boolean;
}

const CSV_HEADERS_BASE = [
  'German Word',
  'Article',
  'Plural',
  'Word Type',
  'Meaning (Arabic)',
  'Meaning (English)',
  'Example Sentence',
  'Example Translation (Arabic)',
  'CEFR Level',
  'Tags',
];

function csvEscape(value: string): string {
  const v = value ?? '';
  if (/[",\n\r]/.test(v)) {
    return `"${v.replace(/"/g, '""')}"`;
  }
  return v;
}

function tsvEscape(value: string): string {
  return (value ?? '').replace(/\t/g, ' ').replace(/\r?\n/g, ' ');
}

function pipeEscape(value: string): string {
  return (value ?? '').replace(/\|/g, '/').replace(/\r?\n/g, ' ');
}

function itemTags(v: VocabItem): string {
  const tags = ['deutschflow', v.wordCategory || '', ...(v.collections || [])].filter(Boolean);
  return tags.join(' ');
}

/** Word type with article folding: "die Hausfrau" → article=die, word=Hausfrau. */
function splitArticle(word: string): { article: string; word: string } {
  const m = word.match(/^(der|die|das)\s+(.+)$/i);
  if (m) return { article: m[1].toLowerCase(), word: m[2] };
  return { article: '', word };
}

function pickMeaningAr(v: VocabItem): string {
  return (v.translation || '').trim();
}

function pickMeaningEn(v: VocabItem): string {
  return (v.translationEn || '').trim();
}

/**
 * Deduplicate by normalized word (DeutschFlow stores one entry per word, but
 * legacy imports/merges could still produce near-duplicates; §8.4).
 */
export function dedupeVocabulary(items: VocabItem[]): VocabItem[] {
  const seen = new Set<string>();
  const out: VocabItem[] = [];
  for (const v of items) {
    const key = `${(v.word || '').trim().toLowerCase()}|${(v.lemma || '').trim().toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(v);
  }
  return out;
}

export function applyExportFilters(items: VocabItem[], filters: ExportFilters): VocabItem[] {
  let out = items.slice();
  if (filters.selectedIds) {
    const allow = new Set(filters.selectedIds);
    out = out.filter((v) => allow.has(v.id));
  }
  if (filters.collection) {
    const col = filters.collection.toLowerCase();
    out = out.filter((v) => (v.collections || []).some((c) => c.toLowerCase() === col));
  }
  if (filters.cefrLevel) {
    out = out.filter((v) => (v.cefrLevel || '').toUpperCase() === filters.cefrLevel!.toUpperCase());
  }
  if (filters.onlyWithSentences) {
    out = out.filter((v) => (v.sentence || '').trim() || (v.contextSentences || []).length > 0);
  }
  return dedupeVocabulary(out);
}

interface RowPayload {
  front: string;
  back: string;
  fullRow: string[];
}

function buildRow(v: VocabItem, template: CardTemplate, includeNotes: boolean): RowPayload {
  const { article, word } = splitArticle(v.word || '');
  const meaningAr = pickMeaningAr(v);
  const meaningEn = pickMeaningEn(v);
  const example = (v.sentence || (v.contextSentences || [])[0]?.text || '').trim();
  const exampleAr = (v.sentenceTranslationAr || '').trim();
  const grammar = [article ? `Artikel: ${article}` : '', v.plural ? `Plural: ${v.plural}` : '', v.partOfSpeech || '']
    .filter(Boolean)
    .join(' · ');
  const tags = itemTags(v);

  const fullRow = [
    v.word || '',
    article,
    v.plural || '',
    v.partOfSpeech || '',
    meaningAr,
    meaningEn,
    example,
    exampleAr,
    v.cefrLevel || '',
    tags,
  ];
  if (includeNotes) fullRow.push((v.note || '').trim());

  let front = '';
  let back = '';
  if (template === 'de_to_meaning') {
    front = v.word || '';
    back = [meaningAr || meaningEn, grammar, example ? `Beispiel: ${example}` : ''].filter(Boolean).join('\n');
  } else if (template === 'meaning_to_de') {
    front = meaningAr || meaningEn || '';
    back = [v.word || '', grammar, example ? `Beispiel: ${example}` : ''].filter(Boolean).join('\n');
  } else {
    // sentence_based: cloze-style front with the target word kept visible,
    // the meaning + grammar on the back (import as Basic).
    front = example || v.word || '';
    back = [
      meaningAr || meaningEn || '',
      v.word ? `Wort: ${v.word}` : '',
      exampleAr ? `المعنى: ${exampleAr}` : '',
    ]
      .filter(Boolean)
      .join('\n');
  }
  return { front, back, fullRow };
}

function buildHeaders(includeNotes: boolean): string[] {
  const base = [...CSV_HEADERS_BASE];
  if (includeNotes) base.push('Personal Notes');
  return base;
}

function escapeHtmlLike(s: string): string {
  // Anki supports limited HTML; we keep plain text to stay portable.
  return s.replace(/</g, '＜').replace(/>/g, '＞');
}

/** Generate the export file content (UTF-8 string; caller adds BOM). */
export function generateExport(
  items: VocabItem[],
  format: ExportFormat,
  template: CardTemplate,
  filters: ExportFilters
): { content: string; filename: string; count: number; skipped: number } {
  const filtered = applyExportFilters(items, filters);
  const includeNotes = Boolean(filters.includeNotes);
  const lines: string[] = [];

  if (format === 'csv') {
    const headers = buildHeaders(includeNotes);
    lines.push(headers.map(csvEscape).join(','));
    for (const v of filtered) {
      const row = buildRow(v, template, includeNotes);
      lines.push(row.fullRow.map(csvEscape).join(','));
    }
    return {
      content: lines.join('\r\n'),
      filename: `deutschflow-vocabulary-${template}-${filtered.length}.csv`,
      count: filtered.length,
      skipped: items.length - filtered.length,
    };
  }

  // Anki text imports: header lines Anki recognizes
  if (format === 'anki_tsv') {
    lines.push('#separator:tab');
    lines.push('#html:false');
    lines.push(`#columns:${template === 'de_to_meaning' ? 'Front\tBack' : 'Front\tBack'}`);
    lines.push('#tags column:3');
    for (const v of filtered) {
      const row = buildRow(v, template, includeNotes);
      lines.push(`${tsvEscape(escapeHtmlLike(row.front))}\t${tsvEscape(escapeHtmlLike(row.back))}\t${tsvEscape(itemTags(v))}`);
    }
    return {
      content: lines.join('\n'),
      filename: `deutschflow-anki-${template}-${filtered.length}.txt`,
      count: filtered.length,
      skipped: items.length - filtered.length,
    };
  }

  // anki_pipe (pipe separated — the legacy Anki import format)
  for (const v of filtered) {
    const row = buildRow(v, template, includeNotes);
    lines.push(`${pipeEscape(row.front)}|${pipeEscape(row.back)}`);
  }
  return {
    content: lines.join('\n'),
    filename: `deutschflow-anki-basic-${filtered.length}.txt`,
    count: filtered.length,
    skipped: items.length - filtered.length,
  };
}

/** Trigger a browser download with the correct encoding. */
export function downloadExport(
  items: VocabItem[],
  format: ExportFormat,
  template: CardTemplate,
  filters: ExportFilters
): { count: number; filename: string } {
  const result = generateExport(items, format, template, filters);
  const bom = format === 'csv' ? '\uFEFF' : '';
  const mime = format === 'csv' ? 'text/csv;charset=utf-8' : 'text/plain;charset=utf-8';
  const blob = new Blob([bom + result.content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = result.filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  return { count: result.count, filename: result.filename };
}

export function listCollections(items: VocabItem[]): Array<{ name: string; count: number }> {
  const map = new Map<string, number>();
  for (const v of items) {
    for (const c of v.collections || []) {
      map.set(c, (map.get(c) || 0) + 1);
    }
  }
  return Array.from(map.entries())
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count);
}
