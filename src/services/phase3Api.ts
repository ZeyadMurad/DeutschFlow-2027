// DeutschFlow Phase 3 — client API layer for the immersive & social features.
// Mirrors the server contracts in server/roleplayRoutes.ts,
// server/socialRoutes.ts, server/radioKaraokeRoutes.ts and server/pushRoutes.ts.

import { getOrCreateLearnerProfileId, getStoredAuthToken } from './api';
import type { CEFRLevel, RoleplaySessionRecord } from '../types/media';

// ---------------------------------------------------------------------------
// Shared request helper — attaches the learner profile header
// ---------------------------------------------------------------------------

async function phase3Fetch<T>(path: string, init?: RequestInit): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-DeutschFlow-Profile': getOrCreateLearnerProfileId(),
    ...((init?.headers as Record<string, string>) || {}),
  };
  const res = await fetch(path, { ...init, headers });
  const json = (await res.json().catch(() => ({}))) as T & { error?: string; code?: string; detail?: string };
  if (!res.ok) {
    const err = new Error(json.error || `Request failed (${res.status})`) as Error & {
      status?: number;
      code?: string;
      detail?: string;
    };
    err.status = res.status;
    err.code = json.code;
    err.detail = json.detail;
    throw err;
  }
  return json;
}

function authHeaders(): Record<string, string> {
  const token = getStoredAuthToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

// ---------------------------------------------------------------------------
// Roleplay — Real-Life Germany Scenarios
// ---------------------------------------------------------------------------

export interface ScenarioCategoryMeta {
  id: string;
  labelAr: string;
  labelEn: string;
  labelDe: string;
  accentFrom: string;
  accentTo: string;
  icon: string;
}

export interface ScenarioKeyVocab {
  de: string;
  ar: string;
  en: string;
}

export interface ScenarioUsefulPhrase {
  de: string;
  ar: string;
  en: string;
}

export interface RoleplayScenarioMeta {
  id: string;
  categoryId: string;
  titleDe: string;
  titleEn: string;
  titleAr: string;
  descriptionDe: string;
  descriptionEn: string;
  descriptionAr: string;
  cefrLevel: CEFRLevel;
  estimatedMinutes: number;
  objectiveDe: string;
  objectiveEn: string;
  objectiveAr: string;
  character: { name: string; role: string };
  keyVocabulary: ScenarioKeyVocab[];
  usefulPhrases: ScenarioUsefulPhrase[];
  register: 'formal' | 'informal' | 'both';
}

export interface RoleplayCatalog {
  categories: ScenarioCategoryMeta[];
  scenarios: RoleplayScenarioMeta[];
}

export interface RoleplayTurnResponse {
  reply: { textDe: string; translationAr?: string };
  evaluation: {
    understood: boolean;
    severity: 'none' | 'minor' | 'grammar';
    issueDe?: string;
    correctionDe?: string;
    noteAr?: string;
  };
  hint: { de?: string; ar?: string };
  objectiveProgressPct: number;
  objectiveAchieved: boolean;
  turnsCount: number;
}

export async function fetchRoleplayCatalog(): Promise<RoleplayCatalog> {
  return phase3Fetch<RoleplayCatalog>('/api/roleplay/scenarios');
}

export async function startRoleplaySession(params: {
  scenarioId: string;
  cefrLevel?: CEFRLevel;
}): Promise<{ session: RoleplaySessionRecord; scenario: { id: string; titleDe: string; titleAr: string } }> {
  return phase3Fetch('/api/roleplay/start', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export async function sendRoleplayTurn(params: {
  sessionId: string;
  text: string;
}): Promise<RoleplayTurnResponse> {
  return phase3Fetch('/api/roleplay/turn', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export async function requestRoleplaySuggestion(
  sessionId: string,
  kind: 'phrase' | 'vocab' | 'grammar' | 'translation'
): Promise<{ de: string; ar?: string; source: 'ai' | 'static' }> {
  return phase3Fetch('/api/roleplay/suggest', {
    method: 'POST',
    body: JSON.stringify({ sessionId, kind }),
  });
}

export async function finishRoleplaySession(params: {
  sessionId: string;
  durationSeconds?: number;
}): Promise<{ session: RoleplaySessionRecord; socialPointsAwarded?: boolean }> {
  return phase3Fetch('/api/roleplay/finish', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export async function fetchRoleplayHistory(): Promise<{
  sessions: RoleplaySessionRecord[];
  stats: { totalCompleted: number; averageScorePct: number | null; categoriesTouched: string[] };
}> {
  return phase3Fetch('/api/roleplay/sessions');
}

// ---------------------------------------------------------------------------
// Social — Leaderboard & Friends
// ---------------------------------------------------------------------------

export interface SocialMe {
  me: {
    user_id: string;
    username: string;
    display_name: string;
    german_level: string | null;
    streak_current: number;
    streak_best: number;
    total_xp: number;
    coins: number;
  };
  prefs: SocialPrefs;
  weekXp: number;
  weekMinutes: number;
  friendsCount: number;
  pendingRequests: number;
  weeklyRank: number | null;
}

export interface SocialPrefs {
  leaderboardVisible: boolean;
  showDisplayName: boolean;
  showLevel: boolean;
  showStreak: boolean;
  friendRequestsEnabled: boolean;
}

export interface LeaderboardEntry {
  rank: number;
  userId: string | null;
  isMe: boolean;
  username: string;
  displayName: string;
  avatarUrl: string;
  level: string | null;
  streak: number;
  activityPoints: number;
  scenarioPoints: number;
  points: number;
}

export async function fetchSocialMe(): Promise<SocialMe> {
  return phase3Fetch<SocialMe>('/api/social/me', { headers: authHeaders() });
}

export async function fetchLeaderboard(params: {
  period: 'daily' | 'weekly' | 'monthly';
  scope: 'global' | 'friends';
  level?: string;
}): Promise<{ entries: LeaderboardEntry[]; me: LeaderboardEntry | null }> {
  const q = new URLSearchParams({ period: params.period, scope: params.scope });
  if (params.level) q.set('level', params.level);
  return phase3Fetch(`/api/social/leaderboard?${q.toString()}`, { headers: authHeaders() });
}

export async function updateSocialPrivacy(patch: Partial<SocialPrefs>): Promise<{ prefs: SocialPrefs }> {
  return phase3Fetch('/api/social/privacy', {
    method: 'PATCH',
    headers: authHeaders(),
    body: JSON.stringify(patch),
  });
}

export interface FriendsPayload {
  friends: Array<{
    userId?: string;
    username: string;
    displayName: string;
    avatarUrl: string;
    avatarV?: number;
    level: string | null;
    country?: string;
    streak: number;
    weekXp: number;
    liveNow?: boolean;
    friendsSince: string;
  }>;
  incomingRequests: Array<{ id: number; requester_username: string; requester_display: string; created_at: string }>;
  outgoingRequests: Array<{ id: number; addressee_username: string; addressee_display: string; created_at: string }>;
}

function notifyFriendsChanged(): void {
  try {
    window.dispatchEvent(new CustomEvent('deutschflow:friends-changed'));
  } catch {
    // ignore outside browser
  }
}

export async function fetchFriends(): Promise<FriendsPayload> {
  return phase3Fetch<FriendsPayload>('/api/social/friends', { headers: authHeaders() });
}

export async function sendFriendRequest(username: string): Promise<{ ok: boolean; autoAccepted?: boolean; pending?: boolean }> {
  const res = await phase3Fetch<{ ok: boolean; autoAccepted?: boolean; pending?: boolean }>('/api/social/friends/request', {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify({ username }),
  });
  notifyFriendsChanged();
  return res;
}

export async function cancelFriendRequest(requestId: number): Promise<{ ok: boolean; cancelled: boolean }> {
  const res = await phase3Fetch<{ ok: boolean; cancelled: boolean }>(`/api/social/friends/request/${encodeURIComponent(String(requestId))}`, { method: 'DELETE', headers: authHeaders() });
  notifyFriendsChanged();
  return res;
}

export async function respondFriendRequest(requestId: number, action: 'accept' | 'reject'): Promise<{ ok: boolean }> {
  const res = await phase3Fetch<{ ok: boolean }>('/api/social/friends/respond', {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify({ requestId, action }),
  });
  notifyFriendsChanged();
  return res;
}

export async function removeFriend(username: string): Promise<{ ok: boolean }> {
  const res = await phase3Fetch<{ ok: boolean }>(`/api/social/friends/${encodeURIComponent(username)}`, {
    method: 'DELETE',
    headers: authHeaders(),
  });
  notifyFriendsChanged();
  return res;
}

// ---------------------------------------------------------------------------
// Radio Karaoke — transcript sources
// ---------------------------------------------------------------------------

export interface RadioTranscriptSegment {
  tSec: number;
  endSec?: number;
  textDe: string;
  speaker?: string;
  sequence?: number;
}

export interface RadioKaraokeStatus {
  liveTranscriptionAvailable: boolean;
  transcriptionProviders: Array<{ id: string; name: string; model: string }>;
  maxCaptureSeconds: number;
  capturesPerHour: number;
}

export async function fetchRadioKaraokeStatus(): Promise<RadioKaraokeStatus> {
  return phase3Fetch<RadioKaraokeStatus>('/api/radio-karaoke/status');
}

export interface LiveTranscriptResult {
  available: boolean;
  source: 'live_recognition' | 'provider_timed' | 'dw_langsam_synced' | 'dw_langsam_official_text';
  sourceLabel?: string;
  synced?: boolean;
  reason?: string;
  textDe?: string;
  segments?: RadioTranscriptSegment[];
  captureStartedAt?: string;
  captureSeconds?: number;
  provider?: string;
  officialMatched?: boolean;
  cached?: boolean;
}

export async function captureLiveTranscript(params: {
  streamUrl: string;
  seconds?: number;
}): Promise<LiveTranscriptResult> {
  return phase3Fetch<LiveTranscriptResult>('/api/radio-karaoke/transcribe', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

// ---------------------------------------------------------------------------
// DW Langsam gesprochene Nachrichten — official text + audio (karaoke sync)
// ---------------------------------------------------------------------------

export interface SlowNewsItem {
  id: string;
  titleDe: string;
  audioUrl: string;
  articleUrl: string;
  pubDate: string | null;
}

export async function fetchSlowNews(): Promise<{
  available: boolean;
  items: SlowNewsItem[];
  source?: string;
  reason?: string;
}> {
  return phase3Fetch('/api/radio-karaoke/slow-news');
}

export async function alignSlowNewsEpisode(params: {
  id: string;
  audioUrl: string;
  articleUrl: string;
}): Promise<LiveTranscriptResult> {
  return phase3Fetch<LiveTranscriptResult>('/api/radio-karaoke/slow-news/align', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

// ---------------------------------------------------------------------------
// Push capabilities
// ---------------------------------------------------------------------------

export interface PushCapabilities {
  pushEnabled: boolean;
  vapidPublicKey: string | null;
}

export async function fetchPushCapabilities(): Promise<PushCapabilities> {
  return phase3Fetch<PushCapabilities>('/api/push/capabilities');
}

export async function subscribePush(subscription: {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}): Promise<{ ok: boolean }> {
  return phase3Fetch('/api/push/subscribe', {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify(subscription),
  });
}

export async function unsubscribePush(endpoint: string): Promise<{ ok: boolean }> {
  return phase3Fetch('/api/push/unsubscribe', {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify({ endpoint }),
  });
}
