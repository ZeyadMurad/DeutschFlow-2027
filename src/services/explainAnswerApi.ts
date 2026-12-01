// ---------------------------------------------------------------------------
// DeutschFlow Phase 2 — Explain My Answer client API (Pillar 2)
// Talks to /api/learning-engine/explain-answer and persists the manual
// language preference so the student stays in control (5.3).
// ---------------------------------------------------------------------------

import type { CEFRLevel } from '../types/media';

export type ExplanationLanguagePref = 'auto' | 'ar_first' | 'balanced' | 'de_first';

const PREF_KEY = 'df_explain_lang_pref_v1';

export function getExplanationLanguagePref(): ExplanationLanguagePref {
  try {
    const v = localStorage.getItem(PREF_KEY);
    if (v === 'ar_first' || v === 'balanced' || v === 'de_first' || v === 'auto') return v;
  } catch {
    /* private mode */
  }
  return 'auto';
}

export function setExplanationLanguagePref(pref: ExplanationLanguagePref): void {
  try {
    localStorage.setItem(PREF_KEY, pref);
  } catch {
    /* private mode */
  }
}

export interface ExplainAnswerResponse {
  languageUsed: 'ar_first' | 'balanced' | 'de_first';
  grammarTopic: string;
  verdict: 'incorrect' | 'correct';
  diagnosisAr: string;
  diagnosisDe: string;
  ruleSummaryAr: string;
  ruleSummaryDe: string;
  wrongTokens: Array<{ t: string; focus?: boolean; wrong?: boolean; correct?: boolean }>;
  correctTokens: Array<{ t: string; focus?: boolean; wrong?: boolean; correct?: boolean }>;
  examples: Array<{ de: string; ar?: string }>;
  followUp: { questionDe: string; options: string[]; correctIndex: number; explanationAr?: string } | null;
  provider: string;
  deterministic: boolean;
}

export interface ExplainRequestPayload {
  promptDe: string;
  contextDe?: string;
  correctAnswer: string;
  userAnswer: string;
  cefrLevel?: CEFRLevel;
  languagePref?: ExplanationLanguagePref;
  sectionHint?: string;
}

export async function explainMyAnswer(payload: ExplainRequestPayload): Promise<ExplainAnswerResponse> {
  const res = await fetch('/api/learning-engine/explain-answer', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ ...payload, languagePref: payload.languagePref || getExplanationLanguagePref() }),
  });
  const data = (await res.json().catch(() => null)) as { result?: ExplainAnswerResponse; error?: string } | null;
  if (!res.ok || !data?.result) throw new Error(data?.error || 'EXPLAIN_FAILED');
  return data.result;
}

/** Token rendering helper: joins tokens with spaces, preserving markup flags. */
export function joinTokens(tokens: Array<{ t: string; focus?: boolean; wrong?: boolean; correct?: boolean }>): string {
  return tokens.map((x) => x.t).join(' ');
}
