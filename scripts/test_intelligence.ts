// ---------------------------------------------------------------------------
// DeutschFlow Phase 2 — Unit tests for the deterministic Learning Intelligence
// engine + vocabulary merge semantics. Run: bun scripts/test_intelligence.ts
// ---------------------------------------------------------------------------

import {
  buildLearningIntelligence,
  buildGrammarIntelligence,
  buildVocabIntelligence,
  deriveMasteryTier,
  isDueForReview,
  mistakeCategoryLabelAr,
} from '../src/services/learningIntelligence';
import type { UserMistake, VocabItem } from '../src/types/media';

let pass = 0;
let fail = 0;
function check(name: string, cond: boolean, extra?: string) {
  if (cond) {
    pass += 1;
    console.log(`PASS — ${name}${extra ? ` | ${extra}` : ''}`);
  } else {
    fail += 1;
    console.error(`FAIL — ${name}${extra ? ` | ${extra}` : ''}`);
  }
}

function mkVocab(p: Partial<VocabItem> & { word: string }): VocabItem {
  const { word, ...rest } = p;
  return {
    id: `voc_${word}`,
    word,
    translation: 'معنى',
    sentence: `Ich mag ${word}.`,
    sourceTitle: 'test',
    createdAt: new Date().toISOString(),
    ...rest,
  } as VocabItem;
}

// --- Test A/Tier: mastery derivation is evidence-based ---
const fresh = mkVocab({ word: 'Haus' });
check('fresh word tier = new', deriveMasteryTier(fresh) === 'new');

const oneReview = mkVocab({ word: 'Tag', lastReviewedAt: new Date().toISOString(), masteryScore: 20, repetitions: 1 });
check('single correct answer ≠ mastered (learning)', deriveMasteryTier(oneReview) === 'learning');

const strong = mkVocab({ word: 'Entscheidung', lastReviewedAt: new Date().toISOString(), masteryScore: 88, repetitions: 4, status: 'mastered', lapses: 0 });
check('sustained SM-2 evidence → mastered', deriveMasteryTier(strong) === 'mastered');

const lapsed = mkVocab({ word: 'Film', lastReviewedAt: new Date().toISOString(), masteryScore: 82, repetitions: 5, status: 'mastered', lapses: 3 });
check('mastered with lapses → well_known not mastered', deriveMasteryTier(lapsed) === 'well_known');

// --- Due logic ---
const due = mkVocab({ word: 'Auto', nextReviewAt: new Date(Date.now() - 86400000).toISOString(), repetitions: 1, lastReviewedAt: new Date().toISOString() });
check('overdue item detected', isDueForReview(due));

const future = mkVocab({ word: 'Buch', nextReviewAt: new Date(Date.now() + 86400000 * 5).toISOString(), repetitions: 2, lastReviewedAt: new Date().toISOString() });
check('future item not due', !isDueForReview(future));

// --- Vocab intelligence summary ---
const list = [fresh, oneReview, strong, due, future];
const vi = buildVocabIntelligence(list);
check('distribution sums to total', Object.values(vi.distribution).reduce((a, b) => a + b, 0) === list.length);
check('due count correct', vi.dueForReview === 1, `due=${vi.dueForReview}`);

// --- Grammar intelligence: recurring vs isolated (5.4) ---
const now = new Date();
const mistakes: UserMistake[] = [
  { id: 'm1', category: 'dativ', promptDe: 'Ich helfe den Mann.', expected: 'dem', userAnswer: 'den', count: 3, lastSeenAt: new Date(now.getTime() - 2 * 86400000).toISOString() },
  { id: 'm2', category: 'dativ', promptDe: 'Wir danken den Lehrer.', expected: 'dem', userAnswer: 'den', count: 1, lastSeenAt: new Date(now.getTime() - 3 * 86400000).toISOString() },
  { id: 'm3', category: 'vocabulary', promptDe: 'die Kellnerin', expected: 'die Kellnerin', userAnswer: 'der Kellnerin', count: 1, lastSeenAt: new Date(now.getTime() - 40 * 86400000).toISOString() },
];
const gi = buildGrammarIntelligence(mistakes);
check('dativ detected as recurring', gi.weaknesses.find((w) => w.category === 'dativ')?.recurring === true);
check('isolated single mistake not marked recurring', gi.weaknesses.find((w) => w.category === 'vocabulary')?.recurring === false);
check('recurring sorted first', gi.weaknesses[0]?.category === 'dativ');
check('arabic label resolved', mistakeCategoryLabelAr('dativ').includes('Dativ'));

// --- Full profile build (G: recommendations reflect evidence) ---
const profile = buildLearningIntelligence({
  vocabulary: list,
  mistakes,
  activityEvents: [
    { id: 'e1', type: 'reading', dateKey: new Date().toISOString().slice(0, 10), weekKey: '2026-W01', durationSeconds: 600, skill: 'reading', createdAt: new Date().toISOString() },
  ],
  curriculumProgress: { lessonScores: {}, passedUnitIds: [], placementTaken: true, placementLevel: 'A2' },
  assignedCefr: 'A1',
});
check('demonstrated level respects placement evidence', profile.demonstrated.level === 'A2', `level=${profile.demonstrated.level}`);
check('due-review recommendation present', profile.recommendations.some((r) => r.id === 'rec_due_reviews'));
check('article/case drill recommendation for recurring dativ', profile.recommendations.some((r) => r.id === 'rec_case_drill'), profile.recommendations.map((r) => r.id).join(','));
check('every recommendation carries a reason', profile.recommendations.every((r) => r.reasonAr.length > 10));
check('today priorities capped at 4', profile.todayPriorities.length <= 4 && profile.todayPriorities.length >= 1);
check('readiness in range', profile.readinessScore >= 0 && profile.readinessScore <= 100, `score=${profile.readinessScore}`);

console.log(`\n=== UNIT RESULT: ${pass} passed, ${fail} failed ===`);
process.exit(fail === 0 ? 0 : 1);
