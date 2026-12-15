// DeutschFlow — Google OAuth identity (Brief §6).
//
// Server-side authorization-code flow. Gated on GOOGLE_CLIENT_ID /
// GOOGLE_CLIENT_SECRET env vars; when absent the endpoints answer 503 and the
// UI hides the Google button (capabilities endpoint).
//
// Identity rules (anti-takeover):
//   - `google:<sub>` is the identity key. Linked identities may never be
//     re-linked to a different canonical user.
//   - A signed-in user may LINK Google to their account (state carries the
//     verified session user).
//   - A signed-out visitor signs UP: a canonical user is created with a
//     username derived from the email, completing onboarding afterwards.
import crypto from 'crypto';
import express from 'express';
import { createSession, findUserIdByIdentityKey, getProfile, linkIdentity } from './db/accountsRepo.js';
import { signUserSession, verifyUserSession, extractSessionToken } from './webauthn.js';
import { sanitizeUsername, isValidUsername } from './profileValidation.js';
import { query } from './db/pool.js';

const STATE_COOKIE = 'df_oauth_state';
const STATE_TTL_MS = 10 * 60 * 1000;

export function googleOAuthConfigured(): boolean {
  return Boolean(
    process.env.GOOGLE_CLIENT_ID &&
      process.env.GOOGLE_CLIENT_SECRET &&
      process.env.GOOGLE_CLIENT_ID.trim() &&
      process.env.GOOGLE_CLIENT_SECRET.trim()
  );
}

function originOf(req: express.Request): string {
  const configured = process.env.APP_URL;
  if (configured && configured.trim()) return configured.trim().replace(/\/$/, '');
  const encrypted =
    (req.socket as { encrypted?: boolean }).encrypted === true ||
    String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() === 'https';
  const proto = encrypted ? 'https' : 'http';
  return `${proto}://${req.headers.host}`;
}

function redirectUri(req: express.Request): string {
  return `${originOf(req)}/api/auth/google/callback`;
}

const SAFE_INVITE_RE = /^[A-Za-z0-9_-]{12,64}$/;

interface OAuthState {
  nonce: string;
  mode: 'signin' | 'link';
  linkUserId?: string;
  inviteToken?: string;
  createdAt: number;
}

function encodeState(state: OAuthState): string {
  return Buffer.from(JSON.stringify(state)).toString('base64url');
}

function decodeState(raw: string): OAuthState | null {
  try {
    const parsed = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')) as OAuthState;
    if (!parsed?.nonce || typeof parsed.mode !== 'string') return null;
    if (Date.now() - parsed.createdAt > STATE_TTL_MS) return null;
    return parsed;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Handlers (mounted by accountRoutes)
// ---------------------------------------------------------------------------

export async function handleGoogleStart(req: express.Request, res: express.Response): Promise<void> {
  if (!googleOAuthConfigured()) {
    res.status(503).json({ error: 'تسجيل الدخول عبر Google غير مُعدّ على الخادم بعد.' });
    return;
  }
  const linkMode = req.query.mode === 'link';
  let linkUserId: string | undefined;
  if (linkMode) {
    const session = verifyUserSession(extractSessionToken(req));
    if (!session) {
      res.status(401).json({ error: 'يجب تسجيل الدخول أولاً لربط حساب Google.' });
      return;
    }
    linkUserId = session.sub;
  }

  const rawInvite = typeof req.query.invite === 'string' ? req.query.invite.trim() : '';
  const inviteToken = SAFE_INVITE_RE.test(rawInvite) ? rawInvite : undefined;

  const state: OAuthState = {
    nonce: crypto.randomBytes(16).toString('hex'),
    mode: linkMode ? 'link' : 'signin',
    linkUserId,
    ...(inviteToken ? { inviteToken } : {}),
    createdAt: Date.now(),
  };

  const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  authUrl.searchParams.set('client_id', String(process.env.GOOGLE_CLIENT_ID));
  authUrl.searchParams.set('redirect_uri', redirectUri(req));
  authUrl.searchParams.set('response_type', 'code');
  authUrl.searchParams.set('scope', 'openid email profile');
  authUrl.searchParams.set('state', encodeState(state));
  authUrl.searchParams.set('prompt', linkMode ? 'consent' : 'select_account');

  res.cookie(STATE_COOKIE, state.nonce, {
    httpOnly: true,
    sameSite: 'lax',
    secure: true,
    maxAge: STATE_TTL_MS,
    path: '/api/auth/google',
  });
  res.redirect(authUrl.toString());
}

interface GoogleUserInfo {
  sub: string;
  email?: string;
  name?: string;
  email_verified?: boolean;
}

async function exchangeCode(code: string, req: express.Request): Promise<GoogleUserInfo> {
  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: String(process.env.GOOGLE_CLIENT_ID),
      client_secret: String(process.env.GOOGLE_CLIENT_SECRET || ''),
      redirect_uri: redirectUri(req),
      grant_type: 'authorization_code',
    }),
  });
  if (!tokenRes.ok) throw new Error(`token_exchange_failed:${tokenRes.status}`);
  const tokens = (await tokenRes.json()) as { access_token?: string; error?: string };
  if (!tokens.access_token) throw new Error(`token_exchange_failed:${tokens.error || 'no_access_token'}`);

  const infoRes = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
    headers: { Authorization: `Bearer ${tokens.access_token}` },
  });
  if (!infoRes.ok) throw new Error(`userinfo_failed:${infoRes.status}`);
  const info = (await infoRes.json()) as GoogleUserInfo;
  if (!info.sub) throw new Error('userinfo_missing_sub');
  return info;
}

async function uniqueUsername(base: string): Promise<string> {
  const clean = sanitizeUsername(base) || `learner_${crypto.randomBytes(4).toString('hex')}`;
  let candidate = clean;
  for (let i = 0; i < 10; i++) {
    const clash = await query<{ user_id: string }>(
      `SELECT user_id FROM user_profiles WHERE username = $1 LIMIT 1`,
      [candidate]
    );
    if (clash.rows.length === 0) return candidate;
    candidate = `${clean.slice(0, 26)}_${crypto.randomBytes(2).toString('hex')}`;
  }
  return `learner_${crypto.randomBytes(4).toString('hex')}`;
}

function readCookie(req: express.Request, name: string): string {
  const header = String(req.headers.cookie || '');
  for (const part of header.split(';')) {
    const [k, ...rest] = part.trim().split('=');
    if (k === name) return rest.join('=');
  }
  return '';
}

export async function handleGoogleCallback(req: express.Request, res: express.Response): Promise<void> {
  const appUrl = originOf(req);
  const fail = (message: string) => res.redirect(`${appUrl}/?authError=${encodeURIComponent(message)}#auth`);

  try {
    if (!googleOAuthConfigured()) return fail('Google OAuth غير مُعدّ على الخادم.');
    const qState = typeof req.query.state === 'string' ? req.query.state : '';
    const qCode = typeof req.query.code === 'string' ? req.query.code : '';
    const oauthState = decodeState(qState);
    const cookieState = readCookie(req, STATE_COOKIE);
    if (!oauthState || !qCode || !cookieState || cookieState !== oauthState.nonce) {
      return fail('انتهت صلاحية طلب Google أو فشل التحقق الأمني. أعد المحاولة.');
    }
    res.clearCookie(STATE_COOKIE, { path: '/api/auth/google' });

    const info = await exchangeCode(qCode, req);
    const identityKey = `google:${info.sub}`;
    const existingUserId = await findUserIdByIdentityKey(identityKey);

    let userId: string;
    let isNewUser = false;

    if (oauthState.mode === 'link') {
      // Linking must attach to the currently signed-in session user only
      const session = verifyUserSession(extractSessionToken(req));
      if (!session || !oauthState.linkUserId || session.sub !== oauthState.linkUserId) {
        return fail('انتهت الجلسة أثناء محاولة الربط. سجّل الدخول وأعد المحاولة.');
      }
      if (existingUserId && existingUserId !== session.sub) {
        return fail('حساب Google هذا مرتبط بمستخدم آخر بالفعل.');
      }
      userId = session.sub;
      await linkIdentity({
        userId,
        identityType: 'google',
        identityKey,
        provider: 'google',
        details: { email: info.email || null },
      });
    } else if (existingUserId) {
      userId = existingUserId;
    } else {
      // Fresh signup — create the canonical account (onboarding completes it)
      const emailLocal = (info.email || '').split('@')[0] || info.sub;
      const username = await uniqueUsername(emailLocal);
      const created = await query<{ user_id: string }>(
        `INSERT INTO user_profiles (username, display_name, profile_complete)
         VALUES ($1, $2, false)
         RETURNING user_id`,
        [isValidUsername(username) ? username : `learner_${crypto.randomBytes(4).toString('hex')}`,
         (info.name || 'DeutschFlow Learner').slice(0, 60)]
      );
      userId = created.rows[0].user_id;
      await linkIdentity({
        userId,
        identityType: 'google',
        identityKey,
        provider: 'google',
        details: { email: info.email || null, emailVerified: Boolean(info.email_verified) },
      });
      isNewUser = true;
    }

    const profile = await getProfile(userId);
    const token = signUserSession(userId, profile?.display_name || 'DeutschFlow Learner');
    await createSession({ userId, token, expiresAt: new Date(Date.now() + 30 * 86_400_000) }).catch(() => {});
    // Token travels in the URL fragment (never sent to servers/logs)
    const inviteQs =
      oauthState.inviteToken && SAFE_INVITE_RE.test(oauthState.inviteToken)
        ? `&invite=${encodeURIComponent(oauthState.inviteToken)}`
        : '';
    res.redirect(`${appUrl}/?googleAuth=ok${isNewUser ? '&newAccount=1' : ''}${inviteQs}#token=${encodeURIComponent(token)}`);
  } catch (err) {
    console.warn('[google-oauth] callback failed:', err instanceof Error ? err.message : err);
    fail('تعذر إكمال تسجيل الدخول عبر Google. أعد المحاولة.');
  }
}
