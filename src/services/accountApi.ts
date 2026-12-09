// DeutschFlow — unified account client (Brief §4/§7/§8/§9/§10).
// Talks to /api/account/* with the same Bearer session token used for
// WebAuthn sessions. All failures surface as Error with the server's
// (Arabic) message so components can show them directly.
import type { CEFRLevel, LearnerProfileState } from '../types/media';

export interface AccountCapabilities {
  database: { configured: boolean; healthy: boolean };
  google: { enabled: boolean; redirectUri: string };
  passkey: boolean;
  levels: readonly string[];
  countries: ReadonlyArray<{ code: string; ar: string; en: string }>;
}

export interface AccountProfile {
  user_id: string;
  username: string;
  display_name: string;
  country: string | null;
  german_level: string | null;
  has_avatar: boolean;
  avatar_mime: string | null;
  streak_current: number;
  streak_best: number;
  total_xp: number;
  coins: number;
  profile_complete: boolean;
  created_at: string;
  updated_at?: string;
}

export interface AccountMeResponse {
  profile: AccountProfile;
  identities: Array<{ identity_type: 'passkey' | 'google'; provider: string; linked_at: string }>;
  counts: { vocabulary: number; achievements: number; activities: number; credentials: number };
  learning: {
    state: LearnerProfileState | null;
    streakReset: boolean;
    lastActiveDate: string | null;
  };
}

function authHeaders(): Record<string, string> {
  const token = (() => {
    try {
      return localStorage.getItem('df_biometric_session_v1');
    } catch {
      return null;
    }
  })();
  return {
    'Content-Type': 'application/json',
    Accept: 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

async function parse<T>(res: Response): Promise<T> {
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    throw new Error('استجابة غير صالحة من الخادم.');
  }
  if (!res.ok) {
    const message = (data as { error?: string })?.error || `فشل الطلب (${res.status}).`;
    throw new Error(message);
  }
  return data as T;
}

// ---------------------------------------------------------------------------
// Capabilities (public)
// ---------------------------------------------------------------------------

export async function fetchAccountCapabilities(): Promise<AccountCapabilities> {
  const res = await fetch('/api/account/capabilities', { headers: { Accept: 'application/json' } });
  return parse<AccountCapabilities>(res);
}

// ---------------------------------------------------------------------------
// Username availability + onboarding
// ---------------------------------------------------------------------------

export async function checkUsernameAvailable(username: string): Promise<{ available: boolean; valid: boolean }> {
  const res = await fetch(`/api/account/username-available?u=${encodeURIComponent(username)}`, {
    headers: { Accept: 'application/json' },
  });
  return parse<{ available: boolean; valid: boolean }>(res);
}

export interface OnboardingPayload {
  username: string;
  country: string;
  germanLevel: CEFRLevel;
  displayName?: string;
  avatarDataUrl?: string;
}

export async function completeAccountOnboarding(payload: OnboardingPayload): Promise<AccountProfile> {
  const res = await fetch('/api/account/register', {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify({
      username: payload.username,
      country: payload.country,
      german_level: payload.germanLevel,
      display_name: payload.displayName,
    }),
  });
  const data = await parse<{ ok?: boolean; profile?: AccountProfile }>(res);
  if (!data.profile) throw new Error('تعذر إنشاء الحساب.');
  if (payload.avatarDataUrl) {
    const [, mimeAndData] = payload.avatarDataUrl.split(',');
    const mime = payload.avatarDataUrl.slice(5, payload.avatarDataUrl.indexOf(';'));
    await uploadAccountAvatar({ data: `data:${mime};base64,${mimeAndData}`, mime });
  }
  return data.profile;
}

// ---------------------------------------------------------------------------
// Profile / avatar
// ---------------------------------------------------------------------------

export async function fetchAccountMe(): Promise<AccountMeResponse> {
  const res = await fetch('/api/account/me', { headers: authHeaders() });
  return parse<AccountMeResponse>(res);
}

export async function updateAccountProfile(patch: {
  display_name?: string;
  country?: string;
  german_level?: CEFRLevel;
}): Promise<AccountProfile> {
  const res = await fetch('/api/account/profile', {
    method: 'PATCH',
    headers: authHeaders(),
    body: JSON.stringify(patch),
  });
  const data = await parse<{ ok?: boolean; profile?: AccountProfile }>(res);
  if (!data.profile) throw new Error('تعذر تحديث الملف الشخصي.');
  return data.profile;
}

export async function uploadAccountAvatar(params: { data: string; mime: string }): Promise<void> {
  const res = await fetch('/api/account/avatar', {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify(params),
  });
  await parse<{ ok: boolean }>(res);
}

export function avatarUrl(userId: string, bust?: number): string {
  return `/api/account/avatar/${encodeURIComponent(userId)}${bust ? `?v=${bust}` : ''}`;
}

/** Public portrait by USERNAME (partner/friend cards only know usernames).
 *  `version` = the profile's updated_at epoch — changing the avatar, name or
 *  level produces a new URL, so every viewer refetches immediately. */
export function usernameAvatarUrl(username: string, version?: number): string {
  return `/api/social/avatar/${encodeURIComponent(username)}${version ? `?v=${version}` : ''}`;
}

// ---------------------------------------------------------------------------
// Canonical learning-data sync (server = authoritative record)
// ---------------------------------------------------------------------------

export interface AccountSyncExtras {
  deviceProfileId?: string;
  favorites?: Array<{ id: string; type: string; title?: string; payload?: Record<string, unknown> }>;
  examResults?: Array<Record<string, unknown>>;
  rewards?: Array<{ id: string; kind?: 'temporary' | 'permanent'; expiresAt?: string; meta?: Record<string, unknown> }>;
  /** device app-data blob (podcast positions, custom sources, history…) */
  appData?: Record<string, unknown>;
}

export interface AccountSyncResponse {
  ok: boolean;
  state: LearnerProfileState;
  persisted: { vocabulary: number; achievements: number };
  activity: { streakCurrent: number; streakBest: number } | null;
  streakReset: boolean;
}

export async function syncLearningData(params: {
  state: LearnerProfileState;
  qualifyingActivity?: { minutes?: number; xp?: number };
  extras?: AccountSyncExtras;
}): Promise<AccountSyncResponse> {
  const res = await fetch('/api/account/learning/sync', {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify(params),
    // keepalive lets the FINAL flush reach the server even when the tab/app
    // is closing (pagehide) — the last actions are never dropped.
    keepalive: true,
  });
  return parse<AccountSyncResponse>(res);
}

export async function fetchCanonicalLearningState(): Promise<{
  ok: boolean;
  state: LearnerProfileState | null;
  streakReset: boolean;
  lastActiveDate: string | null;
  appData: Record<string, unknown> | null;
  favorites?: Array<{ id: string; type: string; title: string | null; payload: Record<string, unknown> }>;
}> {
  const res = await fetch('/api/account/learning/state', { headers: authHeaders() });
  return parse<{
    ok: boolean;
    state: LearnerProfileState | null;
    streakReset: boolean;
    lastActiveDate: string | null;
    appData: Record<string, unknown> | null;
    favorites?: Array<{ id: string; type: string; title: string | null; payload: Record<string, unknown> }>;
  }>(res);
}

// ---------------------------------------------------------------------------
// Logout (server-side revocation) + permanent deletion
// ---------------------------------------------------------------------------

export async function logoutAccount(): Promise<void> {
  try {
    await fetch('/api/account/logout', { method: 'POST', headers: authHeaders() });
  } catch {
    // Best effort — the token is discarded client-side regardless
  }
}

export async function deleteAccountForever(username: string): Promise<string> {
  const res = await fetch('/api/account/delete', {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify({ confirm: 'DELETE', username }),
  });
  const data = await parse<{ ok?: boolean; note?: string }>(res);
  return data.note || 'تم حذف الحساب نهائياً.';
}
