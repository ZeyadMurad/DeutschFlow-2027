// DeutschFlow Live Community — short-lived, server-authorized join tokens (§9
// security model). A join token is minted by the trusted backend ONLY after
// the authenticated user passed every room check (visibility, capacity,
// friends/class membership). The WebSocket signaling layer accepts a socket
// into a room solely on this token — never on raw session tokens — and the
// token expires in 10 minutes, binding {roomId, userId, role}.

import crypto from 'crypto';
import { getAuthSigningSecret } from './webauthn.js';

export interface LiveJoinPayload {
  roomId: string;
  userId: string;
  role: 'host' | 'speaker' | 'listener';
  isModerator?: boolean;
  /** Optional scoped purpose: 'screen_publisher' binds a native capture socket to ownerUserId (video-only). */
  purpose?: 'room' | 'screen_publisher';
  ownerUserId?: string;
  exp: number; // epoch ms
}

const TOKEN_TTL_MS = 10 * 60 * 1000;

function hmac(payloadB64: string): string {
  return crypto.createHmac('sha256', getAuthSigningSecret()).update(payloadB64).digest('base64url');
}

export function signLiveJoinToken(params: {
  roomId: string;
  userId: string;
  role: LiveJoinPayload['role'];
  isModerator?: boolean;
  purpose?: 'room' | 'screen_publisher';
  ownerUserId?: string;
}): string {
  const payload: LiveJoinPayload = {
    roomId: params.roomId,
    userId: params.userId,
    role: params.role,
    isModerator: params.role === 'host' ? true : Boolean(params.isModerator),
    ...(params.purpose === 'screen_publisher' && params.ownerUserId
      ? { purpose: 'screen_publisher', ownerUserId: params.ownerUserId }
      : {}),
    exp: Date.now() + TOKEN_TTL_MS,
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${payloadB64}.${hmac(payloadB64)}`;
}

export function verifyLiveJoinToken(token: string | undefined | null): LiveJoinPayload | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payloadB64, sig] = parts;
  if (!payloadB64 || !sig) return null;
  const expected = hmac(payloadB64);
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as LiveJoinPayload;
    if (typeof payload.exp !== 'number' || payload.exp <= Date.now()) return null;
    if (!payload.roomId || !payload.userId) return null;
    if (payload.purpose === 'screen_publisher' && !payload.ownerUserId) return null;
    return payload;
  } catch {
    return null;
  }
}
