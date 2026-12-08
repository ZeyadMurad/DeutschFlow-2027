// DeutschFlow — username + password authentication (scrypt, no plaintext ever).
// Complements the passkey gateway: users can sign in with the exact
// username/password they registered with, or fast-track with their fingerprint.
// Distinct, actionable errors: unknown username vs wrong password are never
// merged into one message.
import crypto from 'crypto';
import type express from 'express';
import {
  createSession,
  createProfile,
  emailAvailable,
  getCredentialsByUsername,
  setPasswordHash,
  usernameAvailable,
} from './db/accountsRepo.js';
import { isDatabaseConfigured } from './db/pool.js';
import { COUNTRIES, GERMAN_LEVELS } from './profileValidation.js';
import { signUserSession } from './webauthn.js';
import { isAccountDeleted } from './supportAdmin.js';

const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // matches WebAuthn sessions
const USERNAME_RE = /^[a-z0-9_.]{3,32}$/;
const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;
const PASSWORD_MIN = 8;
const PASSWORD_MAX = 128;

// Stricter per-IP limiter for password attempts (brute-force defence):
// 10 attempts / minute, separate from the shared auth bucket.
const PW_WINDOW_MS = 60 * 1000;
const PW_MAX_ATTEMPTS = 10;
const pwBuckets = new Map<string, { count: number; resetAt: number }>();

function passwordRateLimit(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
): void {
  const ip =
    (req.headers['x-forwarded-for'] as string | undefined)?.split(',')[0].trim() ||
    req.socket.remoteAddress ||
    'unknown';
  const now = Date.now();
  const bucket = pwBuckets.get(ip);
  if (!bucket || now > bucket.resetAt) {
    pwBuckets.set(ip, { count: 1, resetAt: now + PW_WINDOW_MS });
    next();
    return;
  }
  bucket.count += 1;
  if (bucket.count > PW_MAX_ATTEMPTS) {
    res.status(429).json({ error: 'محاولات كثيرة. انتظر دقيقة ثم أعد المحاولة.' });
    return;
  }
  next();
}

// --- scrypt hashing ----------------------------------------------------------

/** scrypt "salt:hash" hex — exported so the WebAuthn wizard can store the
 *  password chosen during fingerprint registration. */
export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password.normalize('NFKC'), salt, 64, { N: 16384, r: 8, p: 1 });
  return `scrypt:${salt.toString('hex')}:${hash.toString('hex')}`;
}

function verifyPassword(password: string, stored: string): boolean {
  try {
    const parts = stored.split(':');
    if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
    const salt = Buffer.from(parts[1], 'hex');
    const expected = Buffer.from(parts[2], 'hex');
    const actual = crypto.scryptSync(password.normalize('NFKC'), salt, expected.length, {
      N: 16384,
      r: 8,
      p: 1,
    });
    return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

function validatePassword(pw: unknown): pw is string {
  return typeof pw === 'string' && pw.length >= PASSWORD_MIN && pw.length <= PASSWORD_MAX && pw.trim().length > 0;
}

function validCountry(code: unknown): code is string {
  return typeof code === 'string' && COUNTRIES.some((c) => c.code === code);
}

function validLevel(lv: unknown): lv is string {
  return typeof lv === 'string' && (GERMAN_LEVELS as readonly string[]).includes(lv);
}

type RouterRequest = express.Request & { userSession?: { sub: string; displayName: string } };

// --- handlers ----------------------------------------------------------------

async function issueSession(res: express.Response, userId: string, displayName: string): Promise<void> {
  const token = signUserSession(userId, displayName);
  if (isDatabaseConfigured()) {
    await createSession({ userId, token, expiresAt: new Date(Date.now() + SESSION_TTL_MS) }).catch(() => {});
  }
  res.setHeader('Cache-Control', 'no-store');
  res.json({
    ok: true,
    userId,
    token,
    displayName,
  });
}

/** POST /api/auth/password/register
 *  Creates the full account (username + EMAIL + country + level + password).
 *  The email is required (owner request) and unique; it also enables signing
 *  in with the email instead of the username. No WebAuthn ceremony here —
 *  biometric sign-in is enabled later from the side menu (enroll endpoints). */
async function handlePasswordRegister(req: express.Request, res: express.Response): Promise<void> {
  if (!isDatabaseConfigured()) {
    res.status(503).json({ error: 'قاعدة البيانات غير مفعلة على الخادم.' });
    return;
  }
  const body = (req.body || {}) as Record<string, unknown>;
  const username = String(body.username || '').trim().toLowerCase();
  const email = String(body.email || '').trim().toLowerCase();
  if (!USERNAME_RE.test(username)) {
    res.status(400).json({ error: 'اسم المستخدم غير صالح (3–32: أحرف إنجليزية صغيرة، أرقام، _ أو .).', code: 'USERNAME_INVALID' });
    return;
  }
  if (!EMAIL_RE.test(email) || email.length > 254) {
    res.status(400).json({ error: 'يرجى إدخال بريد إلكتروني صحيح — سيُستخدم للدخول أيضاً.', code: 'EMAIL_INVALID' });
    return;
  }
  if (!validCountry(body.country) || !validLevel(body.german_level)) {
    res.status(400).json({ error: 'يرجى اختيار الدولة والمستوى اللغوي.', code: 'PROFILE_INCOMPLETE' });
    return;
  }
  if (!validatePassword(body.password)) {
    res.status(400).json({
      error: `كلمة المرور قصيرة — ${PASSWORD_MIN} أحرف/أرقام على الأقل.`,
      code: 'PASSWORD_TOO_SHORT',
    });
    return;
  }
  try {
    // A username the administration deleted can never come back.
    if (await isAccountDeleted(username)) {
      res.status(403).json({
        error: 'لا يمكن إعادة استخدام اسم المستخدم هذا — تم حذف الحساب السابق نهائياً من المنصة.',
        code: 'ACCOUNT_DELETED',
      });
      return;
    }
    if (!(await usernameAvailable(username))) {
      res.status(409).json({ error: 'اسم المستخدم محجوز بالفعل. اختر اسماً آخر.', code: 'USERNAME_TAKEN' });
      return;
    }
    if (!(await emailAvailable(email))) {
      res.status(409).json({ error: 'هذا البريد الإلكتروني مسجَّل على المنصة بالفعل — سجّل الدخول به أو استخدم بريداً آخر.', code: 'EMAIL_TAKEN' });
      return;
    }
    const profile = await createProfile({
      username,
      email,
      country: body.country,
      german_level: body.german_level,
      profile_complete: true,
    });
    await setPasswordHash(profile.user_id, hashPassword(body.password));
    await issueSession(res, profile.user_id, profile.display_name);
  } catch (err) {
    console.warn('[password-auth] register failed:', err instanceof Error ? err.message : err);
    res.status(502).json({ error: 'تعذر إنشاء الحساب. أعد المحاولة.' });
  }
}

/** POST /api/auth/password/login
 *  Sign in with the registered username OR email + password (owner request:
 *  one identifier field accepts both). Errors name the source: unknown
 *  account vs wrong password are never merged. */
async function handlePasswordLogin(req: express.Request, res: express.Response): Promise<void> {
  if (!isDatabaseConfigured()) {
    res.status(503).json({ error: 'قاعدة البيانات غير مفعلة على الخادم.' });
    return;
  }
  const body = (req.body || {}) as Record<string, unknown>;
  const identifier = String(body.username || '').trim().toLowerCase();
  const password = String(body.password || '');
  if (!identifier || !password) {
    res.status(400).json({ error: 'أدخل اسم المستخدم أو البريد الإلكتروني وكلمة المرور.', code: 'MISSING_FIELDS' });
    return;
  }
  try {
    const cred = await getCredentialsByUsername(identifier);
    if (!cred) {
      // Deleted accounts answer with their own explicit code — a former
      // member must never wonder whether their old account still exists.
      if (!identifier.includes('@') && (await isAccountDeleted(identifier))) {
        res.status(403).json({
          error: 'تم حذف هذا الحساب نهائياً من المنصة من قبل الإدارة.',
          code: 'ACCOUNT_DELETED',
        });
        return;
      }
      // Same shape of answer for "never existed" and "deleted for good".
      res.status(404).json({
        error: 'هذا الحساب غير مسجل على المنصة. تحقق من اسم المستخدم أو البريد الإلكتروني، أو أنشئ حساباً جديداً.',
        code: 'USERNAME_NOT_FOUND',
      });
      return;
    }
    if (!cred.password_hash) {
      res.status(401).json({
        error: 'حسابك لا يملك كلمة مرور — استخدم الدخول السريع بالبصمة.',
        code: 'NO_PASSWORD_SET',
      });
      return;
    }
    if (!verifyPassword(password, cred.password_hash)) {
      res.status(401).json({
        error: 'كلمة المرور خطأ. يرجى التأكد من كلمة المرور.',
        code: 'WRONG_PASSWORD',
      });
      return;
    }
    await issueSession(res, cred.user_id, cred.display_name);
  } catch (err) {
    console.warn('[password-auth] login failed:', err instanceof Error ? err.message : err);
    res.status(502).json({ error: 'تعذر تسجيل الدخول. أعد المحاولة.' });
  }
}

/** POST /api/auth/password/set — attach/update the password of the signed-in
 *  account (used by the passkey wizard to store the password chosen there). */
async function handlePasswordSet(req: RouterRequest, res: express.Response): Promise<void> {
  if (!isDatabaseConfigured()) {
    res.status(503).json({ error: 'قاعدة البيانات غير مفعلة على الخادم.' });
    return;
  }
  const session = req.userSession;
  if (!session) {
    res.status(401).json({ error: 'لا توجد جلسة صالحة.' });
    return;
  }
  const body = (req.body || {}) as Record<string, unknown>;
  if (!validatePassword(body.password)) {
    res.status(400).json({ error: `كلمة المرور قصيرة — ${PASSWORD_MIN} أحرف/أرقام على الأقل.`, code: 'PASSWORD_TOO_SHORT' });
    return;
  }
  try {
    await setPasswordHash(session.sub, hashPassword(body.password));
    res.json({ ok: true });
  } catch {
    res.status(502).json({ error: 'تعذر حفظ كلمة المرور.' });
  }
}

/** Mounted by createAccountRouter() — password gateway endpoints. */
export function registerPasswordAuthRoutes(router: express.Router): void {
  router.post('/api/auth/password/register', passwordRateLimit, (req, res) => {
    void handlePasswordRegister(req, res);
  });
  router.post('/api/auth/password/login', passwordRateLimit, (req, res) => {
    void handlePasswordLogin(req, res);
  });
  router.post('/api/auth/password/set', passwordRateLimit, (req, res) => {
    void handlePasswordSet(req as RouterRequest, res);
  });
}

// Exported for tests / future password-change flows.
export const _internals = { hashPassword, verifyPassword, validatePassword };
