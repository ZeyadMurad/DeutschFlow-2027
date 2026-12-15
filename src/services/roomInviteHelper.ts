// Safe Shareable Room Link helper (§7 + §11 Security)
// - Strictly validates opaque invite tokens (12-64 URL-safe chars)
// - Never constructs or follows arbitrary external redirect URLs (anti-open-redirect)
// - Preserves pending invitation across login, registration, biometric, and Google OAuth redirects

const PENDING_INVITE_STORAGE_KEY = 'df_pending_room_invite_v1';
const INVITE_TOKEN_RE = /^[A-Za-z0-9_-]{12,64}$/;

export function isValidInviteToken(raw: string | null | undefined): raw is string {
  return typeof raw === 'string' && INVITE_TOKEN_RE.test(raw.trim());
}

/**
 * Extracts a validated room invite token from the current URL (`/join/<token>` or `?invite=<token>`).
 * Returns null if missing or malformed.
 */
export function extractInviteTokenFromLocation(loc?: { pathname?: string; search?: string }): string | null {
  if (typeof window === 'undefined' && !loc) return null;
  const pathname = loc?.pathname ?? window.location.pathname;
  const search = loc?.search ?? window.location.search;

  const pathMatch = pathname.match(/^\/join\/([^/?#]+)\/?$/);
  if (pathMatch) {
    const candidate = decodeURIComponent(pathMatch[1] || '').trim();
    if (isValidInviteToken(candidate)) return candidate;
  }

  try {
    const params = new URLSearchParams(search);
    const q = (params.get('invite') || '').trim();
    if (isValidInviteToken(q)) return q;
  } catch {
    // Ignore malformed query
  }
  return null;
}

export function storePendingInviteToken(token: string): void {
  if (!isValidInviteToken(token)) return;
  try {
    sessionStorage.setItem(PENDING_INVITE_STORAGE_KEY, token.trim());
  } catch {
    // Ignore private mode storage errors
  }
}

export function readPendingInviteToken(): string | null {
  try {
    const val = sessionStorage.getItem(PENDING_INVITE_STORAGE_KEY);
    return isValidInviteToken(val) ? val.trim() : null;
  } catch {
    return null;
  }
}

export function clearPendingInviteToken(): void {
  try {
    sessionStorage.removeItem(PENDING_INVITE_STORAGE_KEY);
  } catch {
    // Ignore
  }
}

/**
 * Captures an invite token from the URL into sessionStorage (so reload / auth redirect preserves it)
 * and optionally tidies the browser URL without losing hash navigation.
 */
export function captureInviteFromCurrentUrl(cleanUrl = false): string | null {
  const fromUrl = extractInviteTokenFromLocation();
  if (fromUrl) {
    storePendingInviteToken(fromUrl);
    if (cleanUrl && typeof window !== 'undefined') {
      try {
        const url = new URL(window.location.href);
        let changed = false;
        if (url.pathname.startsWith('/join/')) {
          url.pathname = '/';
          changed = true;
        }
        if (url.searchParams.has('invite')) {
          url.searchParams.delete('invite');
          changed = true;
        }
        if (changed) {
          window.history.replaceState(null, '', url.pathname + url.search + url.hash);
        }
      } catch {
        // Ignore
      }
    }
    return fromUrl;
  }
  return readPendingInviteToken();
}

export function buildRoomInviteUrl(token: string): string {
  if (typeof window === 'undefined') return `/join/${encodeURIComponent(token)}`;
  return `${window.location.origin}/join/${encodeURIComponent(token)}`;
}
