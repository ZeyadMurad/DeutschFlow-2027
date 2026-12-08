// DeutschFlow — WebAuthn fingerprint authentication (Passkeys).
// Enables the landing-page fingerprint login: first visit registers the
// user's device biometric, later visits re-recognise it and unlock the app.
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type express from 'express';
import {
  generateRegistrationOptions,
  verifyRegistrationResponse,
  generateAuthenticationOptions,
  verifyAuthenticationResponse,
} from '@simplewebauthn/server';
import type {
  AuthenticationResponseJSON,
  RegistrationResponseJSON,
} from '@simplewebauthn/server';
import { isDatabaseConfigured, tryQuery } from './db/pool.js';
import {
  createSession,
  findUserIdByIdentityKey,
  getCredential,
  isSessionActive,
  linkIdentity,
  listUserCredentials,
  rescueSessionRow,
  revokeSession,
  setPasswordHash,
  updateCredentialCounter,
  upsertCredential,
} from './db/accountsRepo.js';
import { hashPassword } from './passwordAuth.js';
import { sanitizeUsername } from './profileValidation.js';
import { query } from './db/pool.js';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const WEBAUTHN_STORE_PATH = path.join(DATA_DIR, 'deutschflow-webauthn.json');
const CHALLENGE_TTL_MS = 3 * 60 * 1000; // challenge valid for 3 minutes
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // sessions valid for 30 days
const MAX_CREDENTIALS_PER_USER = 5;

// Ephemeral fallback signing key when AUTH_SESSION_SECRET env is unset
const EPHEMERAL_SIGNING_KEY = crypto.randomBytes(32).toString('hex');

function getSigningSecret(): string {
  const envSecret = process.env.AUTH_SESSION_SECRET || process.env.ADMIN_SESSION_SECRET;
  if (envSecret && envSecret.trim().length >= 16) return envSecret.trim();
  return EPHEMERAL_SIGNING_KEY;
}

/** Stable signing secret for OTHER server modules that mint short-lived,
 *  server-authorized artifacts (e.g. Live Community join tokens, §9 security
 *  model). Never exposed to the client. */
export function getAuthSigningSecret(): string {
  return getSigningSecret();
}

// ---------------------------------------------------------------------------
// Persistent store — biometric identity must survive server restarts,
// otherwise "recognise my fingerprint next time" breaks on every redeploy.
// ---------------------------------------------------------------------------

interface PendingChallenge {
  challenge: string;
  createdAt: number;
  purpose: 'register' | 'auth';
}

interface AuthChallenge extends PendingChallenge {
  allowed?: string[];
}

interface StoredCredential {
  id: string;
  // publicKey persisted as base64 so it survives JSON round-trips across restarts
  publicKey: Uint8Array;
  publicKeyB64?: string;
  counter: number;
  transports?: string[];
  deviceName?: string;
  registeredAt: string;
  lastUsedAt?: string;
}

interface WebAuthnStore {
  users: Record<
    string,
    {
      credentials: StoredCredential[];
      createdAt: string;
      displayName: string;
    }
  >;
}

interface ChallengeStore {
  register: Record<string, PendingChallenge>;
  auth: Record<string, AuthChallenge>;
}

// In-memory caches over the on-disk store (same pattern as admin.ts)
let inMemoryStore: WebAuthnStore | null = null;
let inMemoryChallenges: ChallengeStore = { register: {}, auth: {} };

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  }
}

function reviveCredential(raw: unknown): StoredCredential | null {
  if (!raw || typeof raw !== 'object') return null;
  const c = raw as Record<string, unknown>;
  if (typeof c.id !== 'string') return null;
  const b64 =
    typeof c.publicKeyB64 === 'string'
      ? c.publicKeyB64
      : c.publicKey instanceof Uint8Array
        ? Buffer.from(c.publicKey as Uint8Array).toString('base64')
        : '';
  if (!b64) return null;
  return {
    id: c.id,
    publicKey: new Uint8Array(Buffer.from(b64, 'base64')),
    publicKeyB64: b64,
    counter: typeof c.counter === 'number' ? c.counter : 0,
    transports: Array.isArray(c.transports) ? (c.transports as string[]) : [],
    deviceName: typeof c.deviceName === 'string' ? c.deviceName : undefined,
    registeredAt: typeof c.registeredAt === 'string' ? c.registeredAt : new Date().toISOString(),
    lastUsedAt: typeof c.lastUsedAt === 'string' ? c.lastUsedAt : undefined,
  };
}

function readStore(): WebAuthnStore {
  if (inMemoryStore) return inMemoryStore;
  try {
    if (fs.existsSync(WEBAUTHN_STORE_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(WEBAUTHN_STORE_PATH, 'utf8')) as Partial<WebAuthnStore>;
      inMemoryStore = {
        users:
          parsed.users && typeof parsed.users === 'object'
            ? Object.fromEntries(
                Object.entries(parsed.users).map(([k, v]) => [
                  k,
                  {
                    createdAt: typeof v.createdAt === 'string' ? v.createdAt : new Date().toISOString(),
                    displayName: typeof v.displayName === 'string' ? v.displayName : 'DeutschFlow Learner',
                    credentials: Array.isArray(v.credentials)
                      ? v.credentials.map(reviveCredential).filter((c): c is StoredCredential => c !== null)
                      : [],
                  },
                ])
              )
            : {},
      };
      return inMemoryStore;
    }
  } catch {
    // Fall back to a clean store on corrupt files
  }
  inMemoryStore = { users: {} };
  return inMemoryStore;
}

function writeStore(store: WebAuthnStore): void {
  inMemoryStore = store;
  try {
    ensureDataDir();
    fs.writeFileSync(WEBAUTHN_STORE_PATH, JSON.stringify(store, null, 2), { mode: 0o600 });
  } catch {
    // Keep operating via the in-memory store if the FS is read-only
  }
}

function pruneChallenges(): void {
  const now = Date.now();
  for (const scope of ['register', 'auth'] as const) {
    for (const [userId, entry] of Object.entries(inMemoryChallenges[scope])) {
      if (now - entry.createdAt > CHALLENGE_TTL_MS) {
        delete inMemoryChallenges[scope][userId];
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Sessions — HMAC-signed tokens, same scheme as admin.ts admin tokens.
// ---------------------------------------------------------------------------

interface UserSessionPayload {
  sub: string;
  role: 'user';
  displayName: string;
  iat: number;
  exp: number;
}

export function signUserSession(userId: string, displayName: string): string {
  const payload: UserSessionPayload = {
    sub: userId,
    role: 'user',
    displayName,
    iat: Date.now(),
    exp: Date.now() + SESSION_TTL_MS,
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sigB64 = crypto
    .createHmac('sha256', getSigningSecret())
    .update(payloadB64)
    .digest('base64url');
  return `${payloadB64}.${sigB64}`;
}

export function verifyUserSession(token: string | undefined | null): UserSessionPayload | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payloadB64, sigB64] = parts;
  if (!payloadB64 || !sigB64) return null;

  const expectedSigB64 = crypto
    .createHmac('sha256', getSigningSecret())
    .update(payloadB64)
    .digest('base64url');

  const sigBuf = Buffer.from(sigB64);
  const expBuf = Buffer.from(expectedSigB64);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as UserSessionPayload;
    if (parsed.role !== 'user' || typeof parsed.exp !== 'number' || parsed.exp <= Date.now()) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function extractSessionToken(req: express.Request): string | null {
  const auth = req.headers.authorization;
  if (!auth || typeof auth !== 'string') return null;
  const match = auth.match(/^Bearer\s+(.+)$/i);
  return match?.[1]?.trim() || null;
}

export async function requireUserSession(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
): Promise<void> {
  const token = extractSessionToken(req);
  const session = verifyUserSession(token);
  if (!session) {
    res.status(401).json({ error: 'انتهت صلاحية جلسة الدخول. يرجى تسجيل الدخول مجدداً.' });
    return;
  }
  // Server-side revocation (Brief §7): when the database is available, the
  // token must still map to an active session row. On DB outage the HMAC
  // signature remains authoritative so users are never locked out.
  if (token && isDatabaseConfigured()) {
    try {
      const active = await isSessionActive(token);
      if (!active) {
        // Self-healing: the signature is valid against the current secret, so
        // a missing row only means the token predates the database (or a
        // deploy window). If the user still exists, recreate the row —
        // infrastructure events must never log a verified user out.
        const rescued = await rescueSessionRow(session.sub, token);
        if (!rescued) {
          res.status(401).json({ error: 'تم إنهاء هذه الجلسة. يرجى تسجيل الدخول من جديد.' });
          return;
        }
      }
    } catch {
      // Revocation check unavailable — stateless signature stands
    }
  }
  (req as express.Request & { userSession?: UserSessionPayload }).userSession = session;
  next();
}

// ---------------------------------------------------------------------------
// Relying Party (RP) identity
// ---------------------------------------------------------------------------

function rpName(): string {
  return 'DeutschFlow';
}

function rpID(req: express.Request): string {
  const configured = process.env.WEBAUTHN_RP_ID;
  if (configured && configured.trim()) return configured.trim();
  // Derive from the request origin so it works on localhost and Render alike
  const host = req.headers.host || 'localhost';
  return String(host).split(':')[0];
}

function rpOrigin(req: express.Request): string {
  const configured = process.env.WEBAUTHN_RP_ORIGIN;
  if (configured && configured.trim()) return configured.trim();
  const encrypted =
    (req.socket as { encrypted?: boolean } & import('net').Socket).encrypted === true ||
    String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() === 'https';
  const proto = encrypted ? 'https' : 'http';
  const host = req.headers.host || `localhost:${PORT_FALLBACK}`;
  return `${proto}://${host}`;
}

const PORT_FALLBACK = 3000;

// Simple per-IP rate limiter for auth endpoints (brute-force protection)
const RATE_WINDOW_MS = 60 * 1000;
const RATE_MAX_REQUESTS = 30;
const rateBuckets = new Map<string, { count: number; resetAt: number }>();

export function authRateLimit(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
): void {
  const ip =
    (req.headers['x-forwarded-for'] as string | undefined)?.split(',')[0].trim() ||
    req.socket.remoteAddress ||
    'unknown';
  const now = Date.now();
  const bucket = rateBuckets.get(ip);
  if (!bucket || now > bucket.resetAt) {
    rateBuckets.set(ip, { count: 1, resetAt: now + RATE_WINDOW_MS });
    next();
    return;
  }
  bucket.count += 1;
  if (bucket.count > RATE_MAX_REQUESTS) {
    res.status(429).json({ error: 'عدد محاولات كبير. انتظر دقيقة ثم أعد المحاولة.' });
    return;
  }
  next();
}

// ---------------------------------------------------------------------------
// Public API used by server.ts
// ---------------------------------------------------------------------------

export function getWebAuthnStatus(): { enabled: boolean; registeredUsers: number } {
  const store = readStore();
  const users = Object.values(store.users).filter((u) => u.credentials.length > 0);
  return { enabled: users.length > 0, registeredUsers: users.length };
}

export async function handleRegistrationStart(
  req: express.Request,
  res: express.Response
): Promise<void> {
  pruneChallenges();
  const body = (req.body || {}) as { userId?: string; deviceName?: string };
  const rawId = typeof body.userId === 'string' ? body.userId.trim().toLowerCase() : '';
  const deviceName = typeof body.deviceName === 'string' ? body.deviceName.trim().slice(0, 60) : '';

  // Empty userId is allowed: a unique learner_<hex> id is generated below.
  if (rawId && !/^[a-z0-9@._-]{3,40}$/.test(rawId)) {
    res.status(400).json({
      error: 'معرّف مستخدم غير صالح. استخدم حروفاً إنجليزية وأرقاماً (3–40 حرفاً) أو اتركه فارغاً ليُنشأ تلقائياً.',
    });
    return;
  }

  const store = readStore();
  const existing = store.users[rawId];
  if (existing && existing.credentials.length >= MAX_CREDENTIALS_PER_USER) {
    res.status(400).json({ error: 'بلغ هذا الحساب الحد الأقصى للأجهزة المسجّلة (5).' });
    return;
  }

  const userId = rawId || `learner_${crypto.randomBytes(6).toString('hex')}`;
  const options = await generateRegistrationOptions({
    rpName: rpName(),
    rpID: rpID(req),
    userName: userId,
    // A stable user handle derived from the learner id itself: the phone
    // recognises "the same account" and replaces its existing passkey for
    // this site instead of piling up a new one after every server-side data
    // wipe (Render's free plan) — one passkey per device in the end.
    userID: new TextEncoder().encode(`df:${userId}`),
    userDisplayName: existing?.displayName || 'DeutschFlow Learner',
    attestationType: 'none',
    // NOTE: deliberately NO excludeCredentials. With residentKey 'preferred'
    // Chromium keeps the existing passkey for the same user handle and throws
    // a NotAllowedError instead of creating the replacement credential, which
    // surfaced as "finger not recognised" after a server data wipe. The
    // user-handle match itself already guarantees one passkey per site.
    authenticatorSelection: {
      // Only the device's own built-in authenticator (the phone's fingerprint
      // sensor) — never a USB key or a passkey on another device.
      authenticatorAttachment: 'platform',
      residentKey: 'preferred',
      userVerification: 'required', // require the biometric tap itself
    },
  });

  inMemoryChallenges.register[userId] = {
    challenge: options.challenge,
    createdAt: Date.now(),
    purpose: 'register',
  };

  res.setHeader('Cache-Control', 'no-store');
  res.json({ userId, options, deviceName });
}

// ---------------------------------------------------------------------------
// Canonical account resolution — maps a passkey enrollment to the ONE
// canonical user identity (Brief §2/§3). Falls back to the legacy JSON store
// whenever the database is unavailable; never blocks authentication.
// ---------------------------------------------------------------------------

interface CanonicalUserResolution {
  userId: string;
  username: string;
  displayName: string;
  profileComplete: boolean;
  isNew: boolean;
}

async function uniqueUsernameInDb(base: string): Promise<string> {
  let candidate = base;
  for (let i = 0; i < 10; i++) {
    const clash = await query<{ user_id: string }>(
      `SELECT user_id FROM user_profiles WHERE username = $1 LIMIT 1`,
      [candidate]
    );
    if (clash.rows.length === 0) return candidate;
    candidate = `${base.slice(0, 26)}_${crypto.randomBytes(2).toString('hex')}`;
  }
  return `learner_${crypto.randomBytes(4).toString('hex')}`;
}

async function resolveOrCreateCanonicalUser(params: {
  legacyUserId: string;
  credentialId: string;
  publicKeyB64: string;
  counter: number;
  transports: string[];
  deviceName?: string;
  profile?: { username?: string; country?: string; german_level?: string };
}): Promise<CanonicalUserResolution | null> {
  if (!isDatabaseConfigured()) return null;
  try {
    // 1) The credential may already be enrolled to an existing account
    const existingCred = await getCredential(params.credentialId);
    if (existingCred) {
      await upsertCredential({
        credentialId: params.credentialId,
        userId: existingCred.user_id,
        publicKeyB64: params.publicKeyB64,
        counter: params.counter,
        transports: params.transports,
        deviceName: params.deviceName,
      });
      const profile = await tryQuery<Record<string, unknown>>(
        `SELECT username, display_name, profile_complete FROM user_profiles WHERE user_id = $1`,
        [existingCred.user_id]
      );
      const p = profile?.rows[0];
      return {
        userId: existingCred.user_id,
        username: String(p?.username || params.legacyUserId),
        displayName: String(p?.display_name || 'DeutschFlow Learner'),
        profileComplete: Boolean(p?.profile_complete),
        isNew: false,
      };
    }

    // 2) The legacy learner id may have been imported into the database
    const legacyUserId = await findUserIdByIdentityKey(`legacy:${params.legacyUserId}`);
    if (legacyUserId) {
      await upsertCredential({
        credentialId: params.credentialId,
        userId: legacyUserId,
        publicKeyB64: params.publicKeyB64,
        counter: params.counter,
        transports: params.transports,
        deviceName: params.deviceName,
      });
      await linkIdentity({
        userId: legacyUserId,
        identityType: 'passkey',
        identityKey: params.credentialId,
        provider: 'webauthn',
        details: { deviceName: params.deviceName || null },
      }).catch(() => {});
      const profile = await tryQuery<Record<string, unknown>>(
        `SELECT username, display_name, profile_complete FROM user_profiles WHERE user_id = $1`,
        [legacyUserId]
      );
      const p = profile?.rows[0];
      return {
        userId: legacyUserId,
        username: String(p?.username || params.legacyUserId),
        displayName: String(p?.display_name || 'DeutschFlow Learner'),
        profileComplete: Boolean(p?.profile_complete),
        isNew: false,
      };
    }

    // 3) Fresh canonical account
    const wanted = params.profile?.username || sanitizeUsername(params.legacyUserId);
    const username = await uniqueUsernameInDb(wanted || `learner_${crypto.randomBytes(4).toString('hex')}`);
    const profileComplete = Boolean(params.profile?.username && params.profile?.country && params.profile?.german_level);
    const inserted = await query<Record<string, unknown>>(
      `INSERT INTO user_profiles (username, display_name, country, german_level, profile_complete)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING user_id, username, display_name, profile_complete`,
      [
        username,
        // Owner request: the chosen username is the DEFAULT display name
        // (identifiable in the Live Community partner lists); the user can
        // change it later from profile settings.
        username,
        params.profile?.country || null,
        params.profile?.german_level || null,
        profileComplete,
      ]
    );
    const userId = String(inserted.rows[0].user_id);
    await upsertCredential({
      credentialId: params.credentialId,
      userId,
      publicKeyB64: params.publicKeyB64,
      counter: params.counter,
      transports: params.transports,
      deviceName: params.deviceName,
    });
    await linkIdentity({
      userId,
      identityType: 'passkey',
      identityKey: params.credentialId,
      provider: 'webauthn',
      details: { legacyUserId: params.legacyUserId },
    }).catch(() => {});
    return {
      userId,
      username: String(inserted.rows[0].username),
      displayName: String(inserted.rows[0].display_name),
      profileComplete: Boolean(inserted.rows[0].profile_complete),
      isNew: true,
    };
  } catch (err) {
    console.warn('[webauthn] canonical account resolution failed (legacy fallback):', err instanceof Error ? err.message : err);
    return null;
  }
}

export async function handleRegistrationFinish(
  req: express.Request,
  res: express.Response
): Promise<void> {
  pruneChallenges();
  const body = (req.body || {}) as {
    userId?: string;
    deviceName?: string;
    credential?: RegistrationResponseJSON;
    profile?: { username?: string; country?: string; german_level?: string };
    password?: string;
  };
  const userId = typeof body.userId === 'string' ? body.userId.trim().toLowerCase() : '';
  const deviceName = typeof body.deviceName === 'string' ? body.deviceName.trim().slice(0, 60) : '';
  const credential = body.credential;
  const profileInput = body.profile && typeof body.profile === 'object' ? body.profile : undefined;

  const pending = userId ? inMemoryChallenges.register[userId] : undefined;
  if (!pending || pending.purpose !== 'register') {
    res.status(400).json({ error: 'انتهت صلاحية طلب التسجيل أو غير موجود. ابدأ التسجيل من جديد.' });
    return;
  }
  if (!credential || typeof credential !== 'object') {
    res.status(400).json({ error: 'بيانات البصمة المستلمة غير مكتملة.' });
    return;
  }

  try {
    const verification = await verifyRegistrationResponse({
      response: credential as RegistrationResponseJSON,
      expectedChallenge: pending.challenge,
      expectedOrigin: rpOrigin(req),
      expectedRPID: rpID(req),
      requireUserVerification: true,
    });

    if (!verification.verified || !verification.registrationInfo) {
      res.status(400).json({ error: 'تعذر التحقق من تسجيل البصمة. أعد المحاولة.' });
      return;
    }

    const { credential: regCredential } = verification.registrationInfo;
    const store = readStore();
    const user = store.users[userId] || {
      credentials: [],
      createdAt: new Date().toISOString(),
      displayName: 'DeutschFlow Learner',
    };

    const existingCred = user.credentials.find((c) => c.id === regCredential.id);
    const stored: StoredCredential = {
      id: regCredential.id,
      publicKey: regCredential.publicKey,
      publicKeyB64: Buffer.from(regCredential.publicKey).toString('base64'),
      counter: regCredential.counter || 0,
      transports: (credential.response?.transports as string[] | undefined) || [],
      deviceName: deviceName || undefined,
      registeredAt: new Date().toISOString(),
    };
    if (existingCred) {
      Object.assign(existingCred, stored);
    } else {
      // Server-side data was wiped (e.g. Render's free plan redeploys): keep
      // only the newest credential for this device, replacing earlier ones
      // from the same enrollment window, so the phone's single replaced
      // passkey and the server stay in sync instead of accumulating.
      user.credentials = [
        ...(user.credentials.length > 0
          ? user.credentials.slice(-Math.max(0, MAX_CREDENTIALS_PER_USER - 2))
          : []),
        stored,
      ];
    }
    store.users[userId] = user;
    writeStore(store);
    delete inMemoryChallenges.register[userId];

    // Username clash guard: the wizard reserves the chosen name while the
    // browser ceremony runs, but a concurrent registration may have taken it
    // meanwhile. A taken name must never silently turn into "username_ab12" —
    // the user picks a new one instead. Re-enrolling the same passkey on the
    // same account stays allowed.
    if (profileInput?.username && isDatabaseConfigured()) {
      const clash = await tryQuery<{ user_id: string }>(
        `SELECT user_id FROM user_profiles WHERE username = $1 LIMIT 1`,
        [sanitizeUsername(profileInput.username)]
      );
      if (clash?.rows[0]) {
        const ownCred = await getCredential(regCredential.id).catch(() => null);
        if (!ownCred || ownCred.user_id !== clash.rows[0].user_id) {
          res.status(409).json({ error: 'اسم المستخدم محجوز بالفعل. اختر اسماً آخر.', code: 'USERNAME_TAKEN' });
          return;
        }
      }
    }

    // Canonical identity (database) — best-effort, legacy store stays truth
    // when the DB is unavailable.
    const canonical = await resolveOrCreateCanonicalUser({
      legacyUserId: userId,
      credentialId: regCredential.id,
      publicKeyB64: stored.publicKeyB64 as string,
      counter: stored.counter,
      transports: stored.transports || [],
      deviceName: deviceName || undefined,
      profile: profileInput,
    });
    const sessionToken = signUserSession(canonical?.userId || userId, canonical?.displayName || user.displayName);
    if (canonical) {
      await createSession({
        userId: canonical.userId,
        token: sessionToken,
        expiresAt: new Date(Date.now() + SESSION_TTL_MS),
      }).catch(() => {});
      // The wizard may also store a password (username + password sign-in).
      // Stored as scrypt — never plaintext, never logged.
      if (typeof body.password === 'string' && body.password.length >= 8 && body.password.length <= 128) {
        await setPasswordHash(canonical.userId, hashPassword(body.password)).catch(() => {});
      }
    }

    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ok: true,
      userId: canonical?.userId || userId,
      token: sessionToken,
      displayName: canonical?.displayName || user.displayName,
      username: canonical?.username,
      profileComplete: canonical ? canonical.profileComplete : false,
      deviceCount: user.credentials.length,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'فشل التحقق من التسجيل';
    res.status(400).json({ error: `فشل تسجيل البصمة: ${msg}` });
  }
}

export async function handleAuthenticationStart(
  req: express.Request,
  res: express.Response
): Promise<void> {
  pruneChallenges();
  const body = (req.body || {}) as { username?: string };
  const wantedUsername = typeof body.username === 'string' ? body.username.trim().toLowerCase() : '';

  // Database-backed credential listing (canonical accounts, cross-device)
  let allowedCredentials: Array<{ id: string }> = [];
  if (isDatabaseConfigured()) {
    try {
      if (wantedUsername) {
        // Username-assisted passkey sign-in (Brief §5). The database is the
        // source of truth: an unknown username is a distinct, actionable
        // error — it must NOT fall through to the legacy-store lookup below,
        // which would answer with the generic "nothing enrolled yet" text.
        const prof = await query<{ user_id: string; profile_complete: boolean }>(
          `SELECT user_id, profile_complete FROM user_profiles WHERE username = $1 LIMIT 1`,
          [wantedUsername]
        );
        if (!prof.rows[0]) {
          res.status(404).json({
            error: 'لا يوجد هذا الحساب على المنصة. يرجى إنشاء حساب أولاً.',
            code: 'USERNAME_NOT_FOUND',
          });
          return;
        }
        const creds = await listUserCredentials(String(prof.rows[0].user_id));
        if (creds.length === 0) {
          res.status(404).json({
            error:
              'حسابك موجود لكن لم تُسجَّل له بصمة على هذا الخادم. ادخل بحساب Google أو أنشئ حساباً جديداً بالبصمة.',
            code: 'NO_PASSKEY_FOR_USER',
          });
          return;
        }
        allowedCredentials = creds.map((c) => ({ id: c.credential_id }));
      } else {
        const rows = await query<{ credential_id: string }>(
          `SELECT credential_id FROM webauthn_credentials`
        );
        allowedCredentials = rows.rows.map((r) => ({ id: r.credential_id }));
      }
    } catch (err) {
      console.warn('[webauthn] DB credential listing failed (legacy fallback):', err instanceof Error ? err.message : err);
    }
  }

  if (allowedCredentials.length === 0 && !isDatabaseConfigured()) {
    // Legacy JSON store fallback — only authoritative when the database is off
    const store = readStore();
    const filtered = wantedUsername ? Object.entries(store.users).filter(([id]) => id === wantedUsername) : Object.entries(store.users);
    const allCredentials: Array<{ cred: StoredCredential }> = [];
    for (const [, user] of filtered) {
      for (const cred of user.credentials) {
        allCredentials.push({ cred });
      }
    }
    if (allCredentials.length === 0) {
      // code: lets the client tell "nobody enrolled" apart from other failures
      res.status(404).json({ error: 'لا توجد بصمات مسجّلة على هذا الخادم بعد.', code: 'NOT_ENROLLED' });
      return;
    }
    allowedCredentials = allCredentials.map(({ cred }) => ({ id: cred.id }));
  }

  const options = await generateAuthenticationOptions({
    rpID: rpID(req),
    userVerification: 'required',
    allowCredentials: allowedCredentials,
  });

  // Each attempt gets its own id so the finish step checks exactly the
  // challenge this browser answered — never an older, abandoned attempt.
  const requestId = crypto.randomBytes(16).toString('hex');
  inMemoryChallenges.auth[requestId] = {
    challenge: options.challenge,
    createdAt: Date.now(),
    purpose: 'auth',
    allowed: allowedCredentials.map(({ id }) => id),
  };

  res.setHeader('Cache-Control', 'no-store');
  res.json({ options, requestId });
}

export async function handleAuthenticationFinish(
  req: express.Request,
  res: express.Response
): Promise<void> {
  pruneChallenges();
  const body = (req.body || {}) as { credential?: AuthenticationResponseJSON; requestId?: unknown };
  const credential = body.credential;
  if (!credential || typeof credential !== 'object' || typeof credential.id !== 'string') {
    res.status(400).json({ error: 'بيانات البصمة المستلمة غير مكتملة.' });
    return;
  }

  // The challenge is the one issued to this attempt. A requestId that is not
  // pending any more is an expired attempt and is refused as such; only when
  // the client sends none at all are the other pending challenges tried.
  const requestId = typeof body.requestId === 'string' ? body.requestId : '';
  const own = requestId ? inMemoryChallenges.auth[requestId] : undefined;
  const candidates: Array<[string, AuthChallenge]> = requestId
    ? own
      ? [[requestId, own]]
      : []
    : Object.entries(inMemoryChallenges.auth).filter(([, entry]) => entry.allowed?.includes(credential.id));
  if (candidates.length === 0) {
    // Unknown attempt, or older than CHALLENGE_TTL_MS — the user just retries
    res.status(400).json({ error: 'انتهت صلاحية طلب الدخول. أعد المحاولة.', code: 'CHALLENGE_EXPIRED' });
    return;
  }

  // Preferred path: the credential lives in the database (canonical account)
  if (isDatabaseConfigured()) {
    try {
      const dbCred = await getCredential(credential.id);
      if (dbCred) {
        for (const [challengeKey, entry] of candidates) {
          try {
            const verification = await verifyAuthenticationResponse({
              response: credential as AuthenticationResponseJSON,
              expectedChallenge: entry.challenge,
              expectedOrigin: rpOrigin(req),
              expectedRPID: rpID(req),
              credential: {
                id: dbCred.credential_id,
                publicKey: new Uint8Array(Buffer.from(dbCred.public_key_b64, 'base64')),
                counter: Number(dbCred.counter),
                transports: Array.isArray(dbCred.transports) ? dbCred.transports : [],
              },
              requireUserVerification: true,
            });
            if (!verification.verified) continue;

            await updateCredentialCounter(dbCred.credential_id, verification.authenticationInfo.newCounter);
            delete inMemoryChallenges.auth[challengeKey];

            const prof = await tryQuery<Record<string, unknown>>(
              `SELECT username, display_name, profile_complete FROM user_profiles WHERE user_id = $1`,
              [dbCred.user_id]
            );
            const p = prof?.rows[0];
            const displayName = String(p?.display_name || 'DeutschFlow Learner');
            const sessionToken = signUserSession(dbCred.user_id, displayName);
            await createSession({
              userId: dbCred.user_id,
              token: sessionToken,
              expiresAt: new Date(Date.now() + SESSION_TTL_MS),
            }).catch(() => {});

            res.setHeader('Cache-Control', 'no-store');
            res.json({
              ok: true,
              userId: dbCred.user_id,
              token: sessionToken,
              displayName,
              username: p?.username || undefined,
              profileComplete: Boolean(p?.profile_complete),
            });
            return;
          } catch {
            // Not the challenge the device signed — try the next pending one
          }
        }
        // The credential IS known but answered no valid challenge / failed.
        res.status(401).json({ error: 'فشل التحقق من البصمة. أعد المحاولة.' });
        return;
      }
    } catch (err) {
      console.warn('[webauthn] DB authentication failed (legacy fallback):', err instanceof Error ? err.message : err);
    }
  }

  // Legacy JSON-store path (unchanged behaviour when DB is off/unavailable)
  const store = readStore();
  let ownerUserId: string | null = null;
  let matched: StoredCredential | null = null;
  for (const [userId, user] of Object.entries(store.users)) {
    const cred = user.credentials.find((c) => c.id === credential.id);
    if (cred) {
      ownerUserId = userId;
      matched = cred;
      break;
    }
  }
  if (!ownerUserId || !matched) {
    // The device holds a passkey this server no longer knows (its data was reset)
    res.status(400).json({ error: 'البصمة غير مسجّلة على هذا الخادم.', code: 'UNKNOWN_CREDENTIAL' });
    return;
  }

  for (const [challengeKey, entry] of candidates) {
    try {
      const verification = await verifyAuthenticationResponse({
        response: credential as AuthenticationResponseJSON,
        expectedChallenge: entry.challenge,
        expectedOrigin: rpOrigin(req),
        expectedRPID: rpID(req),
        credential: {
          id: matched.id,
          publicKey: new Uint8Array(matched.publicKey),
          counter: matched.counter,
          transports: matched.transports,
        },
        requireUserVerification: true,
      });

      if (!verification.verified) {
        continue;
      }

      // Update counter + last used
      matched.counter = verification.authenticationInfo.newCounter;
      matched.lastUsedAt = new Date().toISOString();
      writeStore(store);
      delete inMemoryChallenges.auth[challengeKey];

      const user = store.users[ownerUserId];
      const sessionToken = signUserSession(ownerUserId, user.displayName);
      res.setHeader('Cache-Control', 'no-store');
      res.json({
        ok: true,
        userId: ownerUserId,
        token: sessionToken,
        displayName: user.displayName,
      });
      return;
    } catch {
      // This pending challenge is not the one the device signed — try the next
    }
  }

  res.status(401).json({ error: 'فشل التحقق من البصمة. أعد المحاولة.' });
}

// Super-admin identity lives ONLY in the environment (Render env vars):
// SUPER_ADMIN_USERNAMES is a comma-separated list of platform usernames that
// carry full platform authority. Nothing sensitive is hardcoded here.
function isSuperAdminUsername(username: string | undefined | null): boolean {
  const list = (process.env.SUPER_ADMIN_USERNAMES || '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  return Boolean(username) && list.includes(String(username).toLowerCase());
}

export function handleSessionCheck(req: express.Request, res: express.Response): void {
  const session = verifyUserSession(extractSessionToken(req));
  res.setHeader('Cache-Control', 'no-store');
  if (!session) {
    res.json({ authenticated: false });
    return;
  }
  // Enrich with the canonical account info when the database is reachable
  if (isDatabaseConfigured()) {
    tryQuery<Record<string, unknown>>(
      `SELECT username, display_name, profile_complete FROM user_profiles WHERE user_id = $1`,
      [session.sub]
    )
      .then((res2) => {
        const p = res2?.rows[0];
        if (!p) {
          // The account no longer exists — it was permanently deleted by the
          // super admin. The signed token must NOT keep answering as a live
          // session, or the deleted member would never be pushed out of the
          // app (owner requirement: deletion kicks the user out immediately).
          res.json({ authenticated: false, reason: 'ACCOUNT_DELETED' });
          return;
        }
        const username = (p?.username as string | undefined) || undefined;
        res.json({
          authenticated: true,
          userId: session.sub,
          displayName: String(p?.display_name || session.displayName),
          username,
          profileComplete: Boolean(p?.profile_complete),
          isSuperAdmin: isSuperAdminUsername(username),
          expiresAt: new Date(session.exp).toISOString(),
        });
      })
      .catch(() => {
        res.json({
          authenticated: true,
          userId: session.sub,
          displayName: session.displayName,
          expiresAt: new Date(session.exp).toISOString(),
        });
      });
    return;
  }
  res.json({
    authenticated: true,
    userId: session.sub,
    displayName: session.displayName,
    expiresAt: new Date(session.exp).toISOString(),
  });
}

export async function handleLogout(req: express.Request, res: express.Response): Promise<void> {
  // Revoke the server-side session row when the database is available;
  // signed tokens remain stateless otherwise (client discards them).
  const token = extractSessionToken(req);
  if (token && verifyUserSession(token) && isDatabaseConfigured()) {
    await revokeSession(token).catch(() => {});
  }
  res.setHeader('Cache-Control', 'no-store');
  res.json({ ok: true });
}

// ---------------------------------------------------------------------------
// Biometric opt-in for EXISTING signed-in accounts (owner request): the user
// enables fingerprint sign-in from the side menu AFTER creating a real
// account. The passkey is attached to their canonical user_id — the ceremony
// can never mint a second account. The client gates the LOGIN-screen
// fingerprint button on this opt-in, so an unregistered visitor can never
// slip past the gateway through biometrics alone.
// ---------------------------------------------------------------------------

function requireEnrollmentSession(req: express.Request): UserSessionPayload | null {
  const session = verifyUserSession(extractSessionToken(req));
  return session || null;
}

/** POST /api/auth/webauthn/enroll/start — signed-in only. */
export async function handleEnrollmentStart(
  req: express.Request,
  res: express.Response
): Promise<void> {
  pruneChallenges();
  const session = requireEnrollmentSession(req);
  if (!session) {
    res.status(401).json({ error: 'سجّل الدخول بحسابك أولاً لتفعيل الدخول بالبصمة.', code: 'NO_SESSION' });
    return;
  }
  if (!isDatabaseConfigured()) {
    res.status(503).json({ error: 'تفعيل البصمة يتطلب قاعدة البيانات.', code: 'DB_NOT_CONFIGURED' });
    return;
  }
  try {
    const prof = await query<{ username: string; display_name: string }>(
      `SELECT username, display_name FROM user_profiles WHERE user_id = $1 LIMIT 1`,
      [session.sub]
    );
    const username = String(prof.rows[0]?.username || session.sub);
    const existing = await listUserCredentials(session.sub);
    const options = await generateRegistrationOptions({
      rpName: rpName(),
      rpID: rpID(req),
      userName: username,
      // Same stable handle scheme as the gateway wizard → re-enabling on this
      // account replaces the device's passkey instead of piling new ones.
      userID: new TextEncoder().encode(`df:${username}`),
      userDisplayName: String(prof.rows[0]?.display_name || 'DeutschFlow Learner'),
      attestationType: 'none',
      authenticatorSelection: {
        authenticatorAttachment: 'platform',
        residentKey: 'preferred',
        userVerification: 'required',
      },
    });
    const enrollKey = `enroll:${username}`;
    inMemoryChallenges.register[enrollKey] = {
      challenge: options.challenge,
      createdAt: Date.now(),
      purpose: 'register',
    };
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true, enrollKey, options, existingCredentials: existing.length });
  } catch (err) {
    console.warn('[webauthn] enroll start failed:', err instanceof Error ? err.message : err);
    res.status(502).json({ error: 'تعذر بدء تفعيل البصمة. أعد المحاولة.' });
  }
}

/** POST /api/auth/webauthn/enroll/finish — signed-in only; attaches the
 *  verified passkey to the canonical account of the session. */
export async function handleEnrollmentFinish(
  req: express.Request,
  res: express.Response
): Promise<void> {
  pruneChallenges();
  const session = requireEnrollmentSession(req);
  if (!session) {
    res.status(401).json({ error: 'انتهت صلاحية الجلسة. سجّل الدخول من جديد.', code: 'NO_SESSION' });
    return;
  }
  const body = (req.body || {}) as {
    enrollKey?: string;
    deviceName?: string;
    credential?: RegistrationResponseJSON;
  };
  const enrollKey = typeof body.enrollKey === 'string' ? body.enrollKey : '';
  const credential = body.credential;
  const pending = enrollKey.startsWith('enroll:') ? inMemoryChallenges.register[enrollKey] : undefined;
  if (!pending || pending.purpose !== 'register') {
    res.status(400).json({ error: 'انتهت صلاحية طلب التفعيل. ابدأ من جديد.', code: 'CHALLENGE_EXPIRED' });
    return;
  }
  if (!credential || typeof credential !== 'object') {
    res.status(400).json({ error: 'بيانات البصمة المستلمة غير مكتملة.' });
    return;
  }
  if (!isDatabaseConfigured()) {
    res.status(503).json({ error: 'تفعيل البصمة يتطلب قاعدة البيانات.', code: 'DB_NOT_CONFIGURED' });
    return;
  }
  try {
    const verification = await verifyRegistrationResponse({
      response: credential as RegistrationResponseJSON,
      expectedChallenge: pending.challenge,
      expectedOrigin: rpOrigin(req),
      expectedRPID: rpID(req),
      requireUserVerification: true,
    });
    if (!verification.verified || !verification.registrationInfo) {
      res.status(400).json({ error: 'تعذر التحقق من تسجيل البصمة. أعد المحاولة.' });
      return;
    }
    const { credential: regCredential } = verification.registrationInfo;
    const deviceName = typeof body.deviceName === 'string' ? body.deviceName.trim().slice(0, 60) : '';
    const transports = (credential.response?.transports as string[] | undefined) || [];
    await upsertCredential({
      credentialId: regCredential.id,
      userId: session.sub,
      publicKeyB64: Buffer.from(regCredential.publicKey).toString('base64'),
      counter: regCredential.counter || 0,
      transports,
      deviceName: deviceName || 'القائمة الجانبية',
    });
    await linkIdentity({
      userId: session.sub,
      identityType: 'passkey',
      identityKey: regCredential.id,
      provider: 'webauthn',
      details: { enrolledFrom: 'side-menu' },
    }).catch(() => {});
    delete inMemoryChallenges.register[enrollKey];
    const creds = await listUserCredentials(session.sub);
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true, enabled: true, credentials: creds.length });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'فشل التحقق من التفعيل';
    res.status(400).json({ error: `فشل تفعيل البصمة: ${msg}` });
  }
}
