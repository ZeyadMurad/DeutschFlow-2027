// DeutschFlow Phase 3 — Real-Life Germany Roleplay Engine.
// AI-powered conversation engine (Brief §5): scenario sessions, character
// persona handling, CEFR-adaptive difficulty, contextual assistance and the
// structured end-of-session learning report. Every session is bound to the
// learner's canonical profile so XP, mistakes and completed scenarios flow
// into the existing Phase 2 systems (Explain My Answer, Adaptive Learning,
// SM-2 vocabulary) — never a disconnected chatbot.
//
// Identity: the same X-DeutschFlow-Profile header the learning routes use.
// An optional user session (Authorization bearer) additionally enables the
// persistent roleplay_sessions table and social points events.

import express from 'express';
import { generateStructuredJson } from './aiProviders.js';
import { ROLEPLAY_SCENARIOS, SCENARIO_CATEGORIES, getScenarioById } from './scenariosLibrary.js';
import { getOrCreateProfile, recordLearnerActivity, recordMistakesBatch, buildWeeklyReport } from './learningStore.js';
import { getValidatedProfileId } from './profileRequest.js';
import { isDatabaseConfigured, tryQuery } from './db/pool.js';
import { verifyUserSession, extractSessionToken } from './webauthn.js';
import type { CEFRLevel, LearnerProfileState, UserMistake } from '../src/types/media.js';

// ---------------------------------------------------------------------------
// Profile-state session records (survive via the standard learning sync)
// ---------------------------------------------------------------------------

export interface RoleplayTurn {
  role: 'character' | 'learner';
  textDe: string;
  translationAr?: string;
  at: string;
  /** Learner turns only: inline turn evaluation from the AI. */
  evaluation?: RoleplayTurnEvaluation;
}

export interface RoleplayTurnEvaluation {
  understood: boolean;
  severity: 'none' | 'minor' | 'grammar';
  issueDe?: string;
  correctionDe?: string;
  noteAr?: string;
}

export interface RoleplayFeedbackReport {
  communicationSuccessPct: number;
  vocabularyPerformance: string;
  grammarIssues: string[];
  sentenceConstruction: string;
  commonErrors: Array<{ wrongDe: string; correctDe: string; noteAr?: string }>;
  usefulExpressions: string[];
  correctedSentences: Array<{ originalDe: string; correctedDe: string; explanationAr?: string }>;
  suggestedImprovements: string[];
  recommendedNextScenarioId: string;
  summaryAr: string;
  summaryEn: string;
}

export interface RoleplaySessionRecord {
  sessionId: string;
  scenarioId: string;
  cefrLevel: CEFRLevel;
  startedAt: string;
  finishedAt?: string;
  turns: RoleplayTurn[];
  objectiveAchieved?: boolean;
  feedback?: RoleplayFeedbackReport;
}

const MAX_SESSIONS_PER_PROFILE = 40;
const MAX_TURNS_PER_SESSION = 30;
const PROMPT_CONTEXT_TURNS = 8;

const CEFR_DIRECTIVES: Record<CEFRLevel, string> = {
  A1: 'Sprich SEHR kurz (maximal 1 einfacher Satz), nutze nur häufige Alltagswörter, klare Satzstruktur, langsame, einfache Fragen (Ja/Nein- oder W-Fragen mit bekanntem W-Fragewort). Biete viel Hilfe und Übersetzung an. Erwarte SEHR kurze Antworten.',
  A2: 'Sprich kurz (1–2 einfache Sätze) mit Alltagswörtern. Stelle einfache konkrete Fragen, erkläre wichtiges Vokabular kurz. Erwarte Antworten von 1–2 kurzen Sätzen.',
  B1: 'Sprich natürlich (2–3 Sätze), nutze Alltagssprache mit gelegentlichen typischen Wendungen, stelle Follow-up-Fragen und erkläre Sachverhalte einfach. Erwarte mehrsätzige Antworten.',
  B2: 'Sprich flüssig und natürlich (2–4 Sätze), nutze idiomatische Wendungen moderat, stelle nachdenkliche Follow-up-Fragen und erkläre Sachverhalte präzise. Erwarte sichere, mehrsätzige Antworten.',
  C1: 'Sprich professionell und differenziert, nutze natürliche Redewendungen und Passiv-/Konjunktiv-Strukturen passend zur Situation, wechsle zwischen formellem und informellem Register je nach Rolle. Erwarte differenzierte, argumentative Antworten.',
  C2: 'Sprich auf muttersprachlichem Niveau mit nuanciertem Register, Ironie- und Stilgefühl, wo passend. Erwarte rhetorisch sichere, differenzierte Antworten.',
};

function profileIdFrom(req: express.Request): string | null {
  return getValidatedProfileId(req);
}

function userIdFrom(req: express.Request): string | null {
  try {
    const token = extractSessionToken(req);
    const payload = verifyUserSession(token);
    return payload?.sub || null;
  } catch {
    return null;
  }
}

function nowIso(): string {
  return new Date().toISOString();
}

function findSession(profile: LearnerProfileState, sessionId: string): RoleplaySessionRecord | undefined {
  return (profile.roleplaySessions || []).find((s) => s.sessionId === sessionId);
}

function persistProfile(profile: LearnerProfileState, tz?: string): void {
  // Touch updatedAt through the standard store write path.
  profile.updatedAt = nowIso();
  if (tz) profile.timezone = tz;
}

// ---------------------------------------------------------------------------
// AI prompt builders
// ---------------------------------------------------------------------------

interface TurnAiResult {
  replyDe: string;
  replyTranslationAr?: string;
  objectiveProgressPct: number;
  objectiveAchieved: boolean;
  evaluation: RoleplayTurnEvaluation;
  hintDe?: string;
  hintAr?: string;
}

function buildTurnSystemPrompt(scenario: NonNullable<ReturnType<typeof getScenarioById>>, cefr: CEFRLevel, turnCount: number): string {
  return [
    `Du spielst die Rolle "${scenario.character.name}" — ${scenario.character.role}.`,
    scenario.character.persona,
    `Situation: ${scenario.situationDe}`,
    `Die Rolle des Lernenden: ${scenario.learnerRoleDe}`,
    `Kommunikationsziel der Szene (von der Lernenden-Seite aus): ${scenario.objectiveDe}`,
    `Erfolgskriterien: ${scenario.successCriteria.join(' | ')}`,
    `Register: ${scenario.register === 'informal' ? 'lockeres Du' : scenario.register === 'formal' ? 'förmliches Sie' : 'natürliches Du/Sie je nach Rolle der Szene'}.`,
    `Sprachniveau-Direktive (${cefr}): ${CEFR_DIRECTIVES[cefr]}`,
    'VERHALTEN:',
    '- Bleib immer in der Charakterrolle, niemals ein generischer Chatbot.',
    '- Akzeptiere verschiedene korrekte Arten, dieselbe Bedeutung auszudrücken.',
    '- Stelle relevante Follow-up-Fragen und reagiere inhaltlich auf die Antwort des Lernenden.',
    '- Erzwinge NIEMALS einen exakt auswendig gelernten Satz.',
    '- Führe die Szene schrittweise zum Ziel; wenn das Ziel klar erreicht ist, schließe die Szene realistisch ab und setze objectiveAchieved=true.',
    `- Die Szene soll nach ca. ${Math.max(4, Math.min(MAX_TURNS_PER_SESSION, Math.round(scenario.estimatedMinutes / 1.5)))} Lernenden-Antworten abgeschlossen sein (bisher: ${turnCount}).`,
    '- Antworte AUSSCHLIESSLICH auf Deutsch; die arabischen Felder (replyTranslationAr, noteAr, hintAr) sind Hilfsübersetzungen.',
    '- Wenn die Lernenden-Antwort bedeutsame Grammatik-/Wortschatzfehler enthält, gib evaluation.severity="grammar" und eine korrigierte natürliche Version (correctionDe) an.',
    '- Reine stilistische Verbesserungen sind severity="minor"; korrektes Alternativdeutsch ist NICHT ein Fehler (severity="none").',
  ].join('\n');
}

function buildTurnUserPayload(
  scenario: NonNullable<ReturnType<typeof getScenarioById>>,
  history: RoleplayTurn[],
  userText: string
): string {
  const convo = history
    .slice(-PROMPT_CONTEXT_TURNS)
    .map((t) => `${t.role === 'character' ? `${scenario.character.name}` : 'Lernender'}: ${t.textDe}`)
    .join('\n');
  return [
    convo ? `Bisheriger Gesprächsverlauf:\n${convo}` : 'Das Gespräch beginnt jetzt.',
    `Neue Antwort des Lernenden: "${userText}"`,
    'Bewerte diese Antwort (Verständnis, Fehler) und antworte als Charakter. Fortschritt des Szenenziels einschätzen.',
    'Antworte als JSON mit den Feldern: replyDe (string), replyTranslationAr (string), objectiveProgressPct (0-100), objectiveAchieved (boolean), evaluation { understood (boolean), severity ("none"|"minor"|"grammar"), issueDe (string, optional), correctionDe (string, optional), noteAr (string, optional), hintDe (string, optional, kurzer kontextueller Tipp für die NÄCHSTE Antwort), hintAr (string, optional) }.',
  ].join('\n');
}

function normalizeAiTurn(raw: Record<string, unknown>): TurnAiResult {
  const replyDe = String(raw.replyDe || '').trim();
  const severityRaw = String((raw.evaluation as Record<string, unknown> | undefined)?.severity || 'none');
  const severity: RoleplayTurnEvaluation['severity'] =
    severityRaw === 'grammar' || severityRaw === 'minor' ? severityRaw : 'none';
  const evalRaw = (raw.evaluation as Record<string, unknown> | undefined) || {};
  return {
    replyDe,
    replyTranslationAr: String(raw.replyTranslationAr || '') || undefined,
    objectiveProgressPct: Math.max(0, Math.min(100, Math.round(Number(raw.objectiveProgressPct) || 0))),
    objectiveAchieved: Boolean(raw.objectiveAchieved),
    evaluation: {
      understood: evalRaw.understood !== false,
      severity,
      issueDe: String(evalRaw.issueDe || '') || undefined,
      correctionDe: String(evalRaw.correctionDe || '') || undefined,
      noteAr: String(evalRaw.noteAr || '') || undefined,
    },
    hintDe: String(raw.hintDe || '') || undefined,
    hintAr: String(raw.hintAr || '') || undefined,
  };
}

// ---------------------------------------------------------------------------
// Session lifecycle helpers
// ---------------------------------------------------------------------------

function createSessionId(): string {
  return `rp_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

function trimSessions(profile: LearnerProfileState): void {
  profile.roleplaySessions = (profile.roleplaySessions || []).slice(-MAX_SESSIONS_PER_PROFILE);
}

async function persistSessionToDb(
  userId: string,
  profileId: string,
  session: RoleplaySessionRecord
): Promise<void> {
  if (!isDatabaseConfigured()) return;
  await tryQuery(
    `INSERT INTO roleplay_sessions (user_id, profile_id, scenario_id, cefr_level, status, turns, transcript)
     VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)
     ON CONFLICT (id) DO NOTHING`,
    [userId, profileId, session.scenarioId, session.cefrLevel, 'active', session.turns.length, JSON.stringify(session.turns)]
  ).catch(() => undefined);
}

async function persistSessionFinishToDb(
  dbRowId: number | null,
  session: RoleplaySessionRecord
): Promise<void> {
  if (!dbRowId || !isDatabaseConfigured()) return;
  await tryQuery(
    `UPDATE roleplay_sessions SET status = 'finished', turns = $2::jsonb, feedback = $3::jsonb, finished_at = now() WHERE id = $1`,
    [dbRowId, JSON.stringify(session.turns), JSON.stringify(session.feedback || {})]
  ).catch(() => undefined);
}

async function recordSocialScenarioPoints(
  userId: string,
  sessionId: string,
  points: number
): Promise<boolean> {
  if (!isDatabaseConfigured()) return false;
  const res = await tryQuery(
    `INSERT INTO social_points_events (user_id, event_key, category, points)
     VALUES ($1, $2, 'roleplay_scenario', $3)
     ON CONFLICT (event_key) DO NOTHING
     RETURNING id`,
    [userId, `roleplay_complete:${userId}:${sessionId}`, Math.max(0, Math.round(points))]
  );
  return Boolean(res && res.rowCount && res.rowCount > 0);
}

// ---------------------------------------------------------------------------
// Route factory
// ---------------------------------------------------------------------------

interface RoleplayRouterRequest extends express.Request {
  userSession?: { sub: string; displayName: string; exp: number };
}

export function createRoleplayRouter(): express.Router {
  const router = express.Router();

  // ---- Scenario catalog (static, verified) --------------------------------
  router.get('/api/roleplay/scenarios', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      categories: SCENARIO_CATEGORIES,
      scenarios: ROLEPLAY_SCENARIOS.map((s) => ({
        id: s.id,
        categoryId: s.categoryId,
        titleDe: s.titleDe,
        titleEn: s.titleEn,
        titleAr: s.titleAr,
        descriptionDe: s.descriptionDe,
        descriptionEn: s.descriptionEn,
        descriptionAr: s.descriptionAr,
        cefrLevel: s.cefrLevel,
        estimatedMinutes: s.estimatedMinutes,
        objectiveDe: s.objectiveDe,
        objectiveEn: s.objectiveEn,
        objectiveAr: s.objectiveAr,
        character: { name: s.character.name, role: s.character.role },
        keyVocabulary: s.keyVocabulary,
        usefulPhrases: s.usefulPhrases,
        register: s.register,
      })),
    });
  });

  // ---- Start a session: registers it and generates the character opening --
  router.post('/api/roleplay/start', async (req, res) => {
    const profileId = profileIdFrom(req);
    if (!profileId) {
      res.status(400).json({ error: 'Valid X-DeutschFlow-Profile ID header is required.' });
      return;
    }
    const body = (req.body || {}) as { scenarioId?: string; cefrLevel?: CEFRLevel; timezone?: string };
    const scenario = getScenarioById(String(body.scenarioId || ''));
    if (!scenario) {
      res.status(404).json({ error: 'Scenario not found.' });
      return;
    }
    const profile = getOrCreateProfile(profileId, body.timezone);
    const cefr = (body.cefrLevel || profile.cefrLevel || 'A1') as CEFRLevel;

    const session: RoleplaySessionRecord = {
      sessionId: createSessionId(),
      scenarioId: scenario.id,
      cefrLevel: cefr,
      startedAt: nowIso(),
      turns: [],
    };

    let opening: TurnAiResult | null = null;
    try {
      const ai = await generateStructuredJson<TurnAiResult>({
        prompt: [
          'Eröffne die Szene als Charakter mit einer natürlichen ersten Sprecherrunde (Begrüßung + erste Frage/Aufforderung passend zur Situation).',
          buildTurnSystemPrompt(scenario, cefr, 0),
          'Antworte als JSON mit den Feldern: replyDe, replyTranslationAr, objectiveProgressPct (0), objectiveAchieved (false), evaluation { understood: true, severity: "none" }, hintDe (kurzer Tipp, wie die Lernenden zuerst antworten können), hintAr.',
        ].join('\n'),
        systemPrompt: 'Du bist ein Szenarien-Chat-Engine für Deutschlernende und antwortest ausschließlich als gültiges JSON-Objekt.',
        timeoutMs: 30_000,
      });
      opening = normalizeAiTurn(ai.data as unknown as Record<string, unknown>);
    } catch (err) {
      // Structured fallback: the scenario still works without the AI, but we
      // state honestly that the live character engine is unavailable.
      res.status(503).json({
        error: 'Der KI-Gesprächsdialog ist aktuell nicht verfügbar. Bitte versuche es gleich erneut.',
        errorAr: 'محادثة الذكاء الاصطناعي غير متاحة حالياً. حاول بعد قليل.',
        code: 'AI_UNAVAILABLE',
        detail: err instanceof Error ? err.message.slice(0, 160) : undefined,
      });
      return;
    }

    if (!opening.replyDe) {
      res.status(502).json({ error: 'Empty AI opening.', code: 'AI_EMPTY' });
      return;
    }

    session.turns.push({
      role: 'character',
      textDe: opening.replyDe,
      translationAr: opening.replyTranslationAr,
      at: nowIso(),
    });
    profile.roleplaySessions = [...(profile.roleplaySessions || []), session];
    trimSessions(profile);
    persistProfile(profile, body.timezone);
    buildWeeklyReport(profile); // refreshes weekly aggregates on next read

    res.json({
      session,
      scenario: { id: scenario.id, titleDe: scenario.titleDe, titleAr: scenario.titleAr },
      objective: { objectiveDe: scenario.objectiveDe, objectiveAr: scenario.objectiveAr },
    });
  });

  // ---- One conversation turn ----------------------------------------------
  router.post('/api/roleplay/turn', async (req, res) => {
    const profileId = profileIdFrom(req);
    if (!profileId) {
      res.status(400).json({ error: 'Valid X-DeutschFlow-Profile ID header is required.' });
      return;
    }
    const body = (req.body || {}) as { sessionId?: string; text?: string; timezone?: string };
    const userText = String(body.text || '').trim().slice(0, 600);
    if (!body.sessionId || !userText) {
      res.status(400).json({ error: 'sessionId and text are required.' });
      return;
    }
    const profile = getOrCreateProfile(profileId, body.timezone);
    const session = findSession(profile, String(body.sessionId));
    if (!session) {
      res.status(404).json({ error: 'Session not found.' });
      return;
    }
    if (session.finishedAt) {
      res.status(409).json({ error: 'Session already finished.' });
      return;
    }
    if (session.turns.length >= MAX_TURNS_PER_SESSION * 2) {
      res.status(409).json({ error: 'Turn limit reached — finish the session to get your report.', code: 'TURN_LIMIT' });
      return;
    }
    const scenario = getScenarioById(session.scenarioId);
    if (!scenario) {
      res.status(404).json({ error: 'Scenario missing.' });
      return;
    }

    let turn: TurnAiResult;
    try {
      const ai = await generateStructuredJson<TurnAiResult>({
        prompt: buildTurnUserPayload(scenario, session.turns, userText),
        systemPrompt: buildTurnSystemPrompt(scenario, session.cefrLevel, Math.floor(session.turns.length / 2)),
        timeoutMs: 30_000,
      });
      turn = normalizeAiTurn(ai.data as unknown as Record<string, unknown>);
    } catch (err) {
      res.status(503).json({
        error: 'Der KI-Gesprächsdialog ist aktuell nicht verfügbar. Deine Antwort wurde nicht verloren — sende sie erneut.',
        errorAr: 'محادثة الذكاء الاصطناعي غير متاحة حالياً. لم تُفقد رسالتك — أعد الإرسال.',
        code: 'AI_UNAVAILABLE',
        detail: err instanceof Error ? err.message.slice(0, 160) : undefined,
      });
      return;
    }
    if (!turn.replyDe) {
      res.status(502).json({ error: 'Empty AI reply.', code: 'AI_EMPTY' });
      return;
    }

    session.turns.push({ role: 'learner', textDe: userText, at: nowIso(), evaluation: turn.evaluation });
    session.turns.push({
      role: 'character',
      textDe: turn.replyDe,
      translationAr: turn.replyTranslationAr,
      at: nowIso(),
    });
    session.objectiveAchieved = turn.objectiveAchieved;
    persistProfile(profile);

    res.json({
      reply: {
        textDe: turn.replyDe,
        translationAr: turn.replyTranslationAr,
      },
      evaluation: turn.evaluation,
      hint: { de: turn.hintDe, ar: turn.hintAr },
      objectiveProgressPct: turn.objectiveProgressPct,
      objectiveAchieved: turn.objectiveAchieved,
      turnsCount: session.turns.length,
    });
  });

  // ---- On-demand contextual assistance (progressive disclosure) ------------
  router.post('/api/roleplay/suggest', async (req, res) => {
    const profileId = profileIdFrom(req);
    if (!profileId) {
      res.status(400).json({ error: 'Valid X-DeutschFlow-Profile ID header is required.' });
      return;
    }
    const body = (req.body || {}) as {
      sessionId?: string;
      kind?: 'phrase' | 'vocab' | 'grammar' | 'translation';
      timezone?: string;
    };
    const profile = getOrCreateProfile(profileId, body.timezone);
    const session = findSession(profile, String(body.sessionId || ''));
    if (!session) {
      res.status(404).json({ error: 'Session not found.' });
      return;
    }
    const scenario = getScenarioById(session.scenarioId);
    if (!scenario) {
      res.status(404).json({ error: 'Scenario missing.' });
      return;
    }
    const kind = body.kind || 'phrase';
    const staticHint = () => {
      if (kind === 'vocab') {
        const v = scenario.keyVocabulary[Math.floor(Math.random() * scenario.keyVocabulary.length)];
        return { de: `${v.de} — ${v.ar}`, ar: `${v.de}: ${v.ar}` };
      }
      const p = scenario.usefulPhrases[Math.floor(Math.random() * scenario.usefulPhrases.length)];
      return { de: p.de, ar: `${p.ar} (${p.en})` };
    };
    try {
      const lastChar = [...session.turns].reverse().find((t) => t.role === 'character');
      const ai = await generateStructuredJson<Record<string, unknown>>({
        prompt: [
          buildTurnSystemPrompt(scenario, session.cefrLevel, Math.floor(session.turns.length / 2)),
          lastChar ? `Letzte Charakterzeile: "${lastChar.textDe}"` : '',
          kind === 'phrase'
            ? 'Gib EINEN passenden deutschen Satzstarter, mit dem der Lernende jetzt sinnvoll antworten kann.'
            : kind === 'vocab'
              ? 'Gib 2–3 für die nächste Antwort relevante deutsche Wörter mit arabischer Übersetzung.'
              : kind === 'grammar'
                ? 'Erkläre in 1–2 Sätzen eine Grammatikstruktur, die in der nächsten Antwort nützlich ist.'
                : 'Gib eine kurze arabisch-deutsche Übersetzungshilfe, wie der Lernende seinen nächsten Gedanken ausdrücken kann.',
          'Antworte als JSON: { "de": string, "ar": string }.',
        ]
          .filter(Boolean)
          .join('\n'),
        systemPrompt: 'Du bist ein diskreter Lernassistent und antwortest ausschließlich als gültiges JSON-Objekt.',
        timeoutMs: 20_000,
      });
      const de = String(ai.data.de || '').trim();
      if (!de) throw new Error('empty');
      res.json({ kind, de, ar: String(ai.data.ar || '') || undefined, source: 'ai' });
    } catch {
      const fb = staticHint();
      res.json({ kind, ...fb, source: 'static' });
    }
  });

  // ---- Finish + structured learning report ---------------------------------
  router.post('/api/roleplay/finish', async (req, res) => {
    const profileId = profileIdFrom(req);
    if (!profileId) {
      res.status(400).json({ error: 'Valid X-DeutschFlow-Profile ID header is required.' });
      return;
    }
    const body = (req.body || {}) as { sessionId?: string; timezone?: string; durationSeconds?: number };
    const profile = getOrCreateProfile(profileId, body.timezone);
    const session = findSession(profile, String(body.sessionId || ''));
    if (!session) {
      res.status(404).json({ error: 'Session not found.' });
      return;
    }
    if (session.finishedAt && session.feedback) {
      res.json({ session, alreadyFinished: true });
      return;
    }
    const scenario = getScenarioById(session.scenarioId);
    if (!scenario) {
      res.status(404).json({ error: 'Scenario missing.' });
      return;
    }

    const convo = session.turns
      .slice(-20)
      .map((t) => `${t.role === 'character' ? scenario.character.name : 'Lernender'}: ${t.textDe}`)
      .join('\n');

    let report: RoleplayFeedbackReport;
    try {
      const ai = await generateStructuredJson<Record<string, unknown>>({
        prompt: [
          buildTurnSystemPrompt(scenario, session.cefrLevel, Math.floor(session.turns.length / 2)),
          `Kommunikationsziel: ${scenario.objectiveDe}`,
          `Gesprächsverlauf:\n${convo}`,
          'Erstelle den abschließenden strukturierten Lernbericht NUR aus dem echten Gespräch.',
          'Regeln: Trenne echte Fehler (Bedeutung/Grammatik) von reinen Stilpräferenzen; markiere korrektes Alternativdeutsch NIEMALS als Fehler.',
          'recommendedNextScenarioId muss EINE echte ID aus dieser Liste sein: ' + ROLEPLAY_SCENARIOS.map((s) => s.id).join(', ') + '.',
          'Antworte als JSON: { communicationSuccessPct (0-100), vocabularyPerformance (kurzer Text DE), grammarIssues (string[]), sentenceConstruction (kurzer Text DE), commonErrors: [{ wrongDe, correctDe, noteAr }], usefulExpressions: string[] (aus dem Gespräch), correctedSentences: [{ originalDe, correctedDe, explanationAr }] (max 4, nur echte Fehler), suggestedImprovements: string[] (max 3), recommendedNextScenarioId, summaryAr, summaryEn }.',
        ].join('\n'),
        systemPrompt: 'Du bist ein deutschsprachiger Sprachlern-Evaluator und antwortest ausschließlich als gültiges JSON-Objekt.',
        timeoutMs: 45_000,
      });
      const d = ai.data;
      report = {
        communicationSuccessPct: Math.max(0, Math.min(100, Math.round(Number(d.communicationSuccessPct) || 0))),
        vocabularyPerformance: String(d.vocabularyPerformance || ''),
        grammarIssues: Array.isArray(d.grammarIssues) ? d.grammarIssues.map(String).slice(0, 6) : [],
        sentenceConstruction: String(d.sentenceConstruction || ''),
        commonErrors: Array.isArray(d.commonErrors)
          ? (d.commonErrors as Array<Record<string, unknown>>).slice(0, 6).map((e) => ({
              wrongDe: String(e.wrongDe || ''),
              correctDe: String(e.correctDe || ''),
              noteAr: String(e.noteAr || '') || undefined,
            }))
          : [],
        usefulExpressions: Array.isArray(d.usefulExpressions) ? d.usefulExpressions.map(String).slice(0, 8) : [],
        correctedSentences: Array.isArray(d.correctedSentences)
          ? (d.correctedSentences as Array<Record<string, unknown>>).slice(0, 4).map((e) => ({
              originalDe: String(e.originalDe || ''),
              correctedDe: String(e.correctedDe || ''),
              explanationAr: String(e.explanationAr || '') || undefined,
            }))
          : [],
        suggestedImprovements: Array.isArray(d.suggestedImprovements) ? d.suggestedImprovements.map(String).slice(0, 3) : [],
        recommendedNextScenarioId: String(d.recommendedNextScenarioId || ''),
        summaryAr: String(d.summaryAr || ''),
        summaryEn: String(d.summaryEn || ''),
      };
      if (!getScenarioById(report.recommendedNextScenarioId)) {
        report.recommendedNextScenarioId = '';
      }
    } catch (err) {
      res.status(503).json({
        error: 'Der Lernbericht konnte gerade nicht erstellt werden. Die Sitzung bleibt offen — versuche es gleich erneut.',
        errorAr: 'تعذر إنشاء تقرير الجلسة الآن. الجلسة ما زالت مفتوحة — حاول مجدداً.',
        code: 'AI_UNAVAILABLE',
        detail: err instanceof Error ? err.message.slice(0, 160) : undefined,
      });
      return;
    }

    session.feedback = report;
    session.finishedAt = nowIso();
    session.objectiveAchieved = session.objectiveAchieved || report.communicationSuccessPct >= 60;

    // ---- Phase 2 integration -------------------------------------------------
    // 1) Learning activity + XP (idempotent per session via actionKey).
    const activity = recordLearnerActivity(profileId, {
      type: 'roleplay',
      timezone: body.timezone,
      durationSeconds: Math.max(60, Math.round(Number(body.durationSeconds) || scenario.estimatedMinutes * 60)),
      scorePct: report.communicationSuccessPct,
      cefrLevel: session.cefrLevel,
      skill: 'grammar',
      sourceId: scenario.id,
      sourceTitle: scenario.titleDe,
    });
    void activity;
    // 2) Real learner mistakes flow into Explain My Answer / Adaptive Learning.
    const mistakes: Array<Omit<UserMistake, 'id' | 'count' | 'lastSeenAt'>> = report.correctedSentences
      .filter((c) => c.originalDe && c.correctedDe)
      .map((c) => ({
        category: 'sentence_construction' as UserMistake['category'],
        promptDe: c.originalDe,
        expected: c.correctedDe,
        userAnswer: c.originalDe,
        explanationAr: c.explanationAr,
        cefrLevel: session.cefrLevel,
        errorTag: `roleplay:${scenario.id}`,
      }));
    if (mistakes.length > 0) {
      recordMistakesBatch(profileId, mistakes, body.timezone);
    }

    // 3) Canonical-account integration: DB session row + social points.
    const userId = userIdFrom(req);
    let socialPointsAwarded = false;
    if (userId) {
      socialPointsAwarded = await recordSocialScenarioPoints(userId, session.sessionId, 15);
      await persistSessionFinishToDb(null, session);
      await tryQuery(
        `INSERT INTO roleplay_sessions (user_id, profile_id, scenario_id, cefr_level, status, turns, feedback, finished_at)
         VALUES ($1, $2, $3, $4, 'finished', $5, $6::jsonb, now())`,
        [userId, profileId, scenario.id, session.cefrLevel, session.turns.length, JSON.stringify(session.feedback)]
      ).catch(() => undefined);
    }

    persistProfile(profile);
    const weekly = buildWeeklyReport(profile);
    res.json({
      session,
      xpAwarded: activity.xpAwarded,
      unlockedAchievements: activity.unlockedAchievements,
      socialPointsAwarded,
      weeklyReport: weekly.report,
      availableWeeks: weekly.availableWeeks,
    });
  });

  // ---- Session history ------------------------------------------------------
  router.get('/api/roleplay/sessions', (req, res) => {
    const profileId = profileIdFrom(req);
    if (!profileId) {
      res.status(400).json({ error: 'Valid X-DeutschFlow-Profile ID header is required.' });
      return;
    }
    const profile = getOrCreateProfile(profileId);
    const sessions = (profile.roleplaySessions || []).slice().reverse();
    const completed = sessions.filter((s) => s.finishedAt);
    res.json({
      sessions: sessions.slice(0, 30),
      stats: {
        totalCompleted: completed.length,
        averageScorePct: completed.length
          ? Math.round(
              completed.reduce((sum, s) => sum + (s.feedback?.communicationSuccessPct || 0), 0) / completed.length
            )
          : null,
        categoriesTouched: Array.from(new Set(completed.map((s) => getScenarioById(s.scenarioId)?.categoryId).filter(Boolean))),
      },
    });
  });

  return router;
}
