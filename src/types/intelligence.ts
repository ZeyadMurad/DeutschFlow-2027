// ---------------------------------------------------------------------------
// DeutschFlow Phase 2 — Learning Intelligence types (deterministic engine)
// These types describe *derived* intelligence: mastery tiers, grammar
// weaknesses, adaptive recommendations and the unified learning profile.
// Everything in this file is computed from real learning evidence — no
// fabricated achievements or invented data. Client-side only.
// ---------------------------------------------------------------------------

import type { CEFRLevel, UserMistake, VocabItem, VocabMasteryStatus } from './media.js';

/** The six evidence-based mastery tiers required by Phase 2 (7.3). */
export type VocabMasteryTier = 'new' | 'learning' | 'familiar' | 'practicing' | 'well_known' | 'mastered';

export interface VocabMasteryBucket {
  tier: VocabMasteryTier;
  count: number;
  /** Display metadata resolved by the UI layer. */
}

export interface VocabIntelligenceSummary {
  total: number;
  distribution: Record<VocabMasteryTier, number>;
  dueForReview: number;
  addedLast7Days: number;
  addedLast30Days: number;
  reviewedLast7Days: number;
  /** Average mastery score across reviewed items (0..100). */
  averageMasteryScore: number;
  nextDueWordId: string | null;
  recentWordIds: string[];
  /** Per-collection counts for topic-based organisation. */
  collections: Array<{ name: string; count: number }>;
}

export interface GrammarWeakness {
  /** Canonical mistake category from UserMistake. */
  category: string;
  /** Human label (ar) resolved by the UI. */
  totalCount: number;
  occurrences: number;
  promptCount: number;
  recurring: boolean;
  /** Ratio of mistakes seen in the last 14 days vs the 14 days before (trend). */
  trend: 'rising' | 'stable' | 'improving' | 'fresh';
  examplePromptDe: string;
  exampleExpected: string;
  exampleUserAnswer: string;
  lastSeenAt: string;
}

export interface GrammarIntelligenceSummary {
  totalMistakes: number;
  trackedPrompts: number;
  weaknesses: GrammarWeakness[];
  /** Categories the student is demonstrably strong in (0 mistakes among ≥5 tracked prompts). */
  strongCategories: string[];
  reviewAccuracyPct: number | null;
}

export interface AdaptiveRecommendation {
  id: string;
  priority: number; // 1 = highest
  icon: 'review' | 'articles' | 'grammar' | 'sentence' | 'listening' | 'reading' | 'mining' | 'lesson';
  titleAr: string;
  titleEn: string;
  /** Understandable, evidence-based reason shown under the title. */
  reasonAr: string;
  /** Executed by the dashboard via a navigation/action handler. */
  action:
    | { kind: 'open_practice'; mode: string }
    | { kind: 'open_sm2' }
    | { kind: 'open_dictionary' }
    | { kind: 'open_mining' }
    | { kind: 'open_learning' }
    | { kind: 'open_reading' }
    | { kind: 'open_radio' }
    | { kind: 'focus_weakness'; category: string };
}

export interface TodayPriority {
  id: string;
  labelAr: string;
  detailAr: string;
  recommendationId: string;
}

export interface SkillPerformance {
  skill: 'reading' | 'listening' | 'vocabulary' | 'grammar' | 'writing';
  minutesLast7Days: number;
  minutesPrev7Days: number;
  avgScorePct: number | null;
  eventsLast7Days: number;
}

export interface DemonstratedCefrEstimate {
  level: CEFRLevel | null;
  confidence: 'low' | 'medium' | 'high';
  basisAr: string;
}

export interface LearningIntelligenceProfile {
  assignedCefr: CEFRLevel;
  demonstrated: DemonstratedCefrEstimate;
  vocab: VocabIntelligenceSummary;
  grammar: GrammarIntelligenceSummary;
  skills: SkillPerformance[];
  recommendations: AdaptiveRecommendation[];
  todayPriorities: TodayPriority[];
  /** Deterministic overall readiness 0..100 built from real evidence only. */
  readinessScore: number;
}
