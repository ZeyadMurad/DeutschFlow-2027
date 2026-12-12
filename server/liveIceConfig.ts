// Server-side STUN / TURN ICE server resolver for DeutschFlow Live Community.
// Secrets and static/ephemeral TURN credentials stay strictly on the server and are
// issued only to authenticated users via GET /api/live/ice-servers.

import crypto from 'crypto';

export interface IceServerEntry {
  urls: string | string[];
  username?: string;
  credential?: string;
}

export interface LiveIceConfigResult {
  iceServers: IceServerEntry[];
  hasTurn: boolean;
  ttlSeconds: number;
  providers: Array<'stun' | 'turn-hmac' | 'turn-static' | 'cloudflare-turn' | 'metered-turn'>;
}

const DEFAULT_STUN_SERVERS: IceServerEntry[] = [
  { urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
];

interface CachedTurn {
  expiresAt: number;
  servers: IceServerEntry[];
}

let cfTurnCache: CachedTurn | null = null;
let cfTurnCooldownUntil = 0;
let cfTurnLastHealthy: boolean | null = null;
let meteredTurnCache: CachedTurn | null = null;

function parseTurnUrls(raw: string | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(',')
    .map((u) => u.trim())
    .filter((u) => /^turns?:[^,\s]+$/i.test(u));
}

export function hasServerTurnConfigured(): boolean {
  const urls = parseTurnUrls(process.env.TURN_URLS);
  const hasHmac = urls.length > 0 && Boolean(process.env.TURN_SHARED_SECRET?.trim());
  const hasStatic =
    urls.length > 0 &&
    Boolean(process.env.TURN_USER?.trim()) &&
    Boolean(process.env.TURN_PASS?.trim());
  const hasCloudflareEnv = Boolean(
    process.env.CLOUDFLARE_TURN_TOKEN_ID?.trim() &&
      process.env.CLOUDFLARE_TURN_API_TOKEN?.trim()
  );
  const hasCloudflare = hasCloudflareEnv && cfTurnLastHealthy !== false;
  const hasMetered = Boolean(
    process.env.METERED_DOMAIN?.trim() && process.env.METERED_SECRET_KEY?.trim()
  );
  return hasHmac || hasStatic || hasCloudflare || hasMetered;
}

/** Generate coturn REST API time-limited HMAC-SHA1 credentials (UDP + TCP/TLS URLs). */
export function buildHmacTurnServer(
  urls: string[],
  sharedSecret: string,
  userId: string,
  ttlSeconds = 3600,
  nowMs = Date.now()
): IceServerEntry {
  const expiry = Math.floor(nowMs / 1000) + Math.max(300, ttlSeconds);
  const safeUser = String(userId || 'anon').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 36) || 'user';
  const username = `${expiry}:${safeUser}`;
  const credential = crypto.createHmac('sha1', sharedSecret).update(username).digest('base64');
  return {
    urls: urls.length === 1 ? urls[0] : urls,
    username,
    credential,
  };
}

async function fetchCloudflareTurn(ttlSeconds: number): Promise<IceServerEntry[]> {
  const tokenId = process.env.CLOUDFLARE_TURN_TOKEN_ID?.trim();
  const apiToken = process.env.CLOUDFLARE_TURN_API_TOKEN?.trim();
  if (!tokenId || !apiToken) {
    cfTurnLastHealthy = null;
    return [];
  }
  const now = Date.now();
  if (cfTurnCache && cfTurnCache.expiresAt > now + 60_000) {
    return cfTurnCache.servers;
  }
  if (cfTurnCooldownUntil > now) {
    return cfTurnCache?.servers || [];
  }
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const resp = await fetch(
      `https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(tokenId)}/credentials/generate-ice-servers`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ ttl: ttlSeconds }),
        signal: controller.signal,
      }
    );
    clearTimeout(timer);
    if (!resp.ok) {
      let reason = '';
      try {
        const errBody = (await resp.json()) as { error?: string };
        if (typeof errBody?.error === 'string') reason = errBody.error.slice(0, 120);
      } catch {
        // ignore non-json error body
      }
      cfTurnLastHealthy = false;
      cfTurnCooldownUntil = now + 60_000;
      console.warn(`[live-ice] Cloudflare TURN returned HTTP ${resp.status}${reason ? `: ${reason}` : ''}`);
      return cfTurnCache?.servers || [];
    }
    const data = (await resp.json()) as { iceServers?: IceServerEntry[] };
    const servers = Array.isArray(data.iceServers)
      ? data.iceServers.filter((s) => s && s.urls && (Array.isArray(s.urls) ? s.urls.length > 0 : true))
      : [];
    if (servers.length > 0) {
      cfTurnLastHealthy = true;
      cfTurnCooldownUntil = 0;
      cfTurnCache = {
        servers,
        expiresAt: now + Math.min(25 * 60_000, Math.floor((ttlSeconds * 1000) / 2)),
      };
    } else {
      cfTurnLastHealthy = false;
      cfTurnCooldownUntil = now + 60_000;
    }
    return servers;
  } catch (err) {
    cfTurnLastHealthy = false;
    cfTurnCooldownUntil = now + 30_000;
    console.warn('[live-ice] Cloudflare TURN fetch error:', err instanceof Error ? err.message : 'unknown');
    return cfTurnCache?.servers || [];
  }
}

async function fetchMeteredTurn(): Promise<IceServerEntry[]> {
  const domain = process.env.METERED_DOMAIN?.trim().replace(/^https?:\/\//, '').replace(/\/+$/, '');
  const secretKey = process.env.METERED_SECRET_KEY?.trim();
  if (!domain || !secretKey) return [];
  const now = Date.now();
  if (meteredTurnCache && meteredTurnCache.expiresAt > now + 60_000) {
    return meteredTurnCache.servers;
  }
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const resp = await fetch(
      `https://${encodeURIComponent(domain)}/api/v1/turn/credentials?apiKey=${encodeURIComponent(secretKey)}`,
      { signal: controller.signal }
    );
    clearTimeout(timer);
    if (!resp.ok) return meteredTurnCache?.servers || [];
    const data = (await resp.json()) as IceServerEntry[];
    const servers = Array.isArray(data)
      ? data.filter((s) => s && s.urls && (Array.isArray(s.urls) ? s.urls.length > 0 : true))
      : [];
    if (servers.length > 0) {
      meteredTurnCache = {
        servers,
        expiresAt: now + 20 * 60_000,
      };
    }
    return servers;
  } catch {
    return meteredTurnCache?.servers || [];
  }
}

export async function resolveLiveIceServers(userId: string): Promise<LiveIceConfigResult> {
  const ttlSeconds = 3600;
  const iceServers: IceServerEntry[] = [...DEFAULT_STUN_SERVERS];
  const providers: LiveIceConfigResult['providers'] = ['stun'];
  let hasTurn = false;

  const turnUrls = parseTurnUrls(process.env.TURN_URLS);
  const sharedSecret = process.env.TURN_SHARED_SECRET?.trim();
  if (turnUrls.length > 0 && sharedSecret) {
    iceServers.push(buildHmacTurnServer(turnUrls, sharedSecret, userId, ttlSeconds));
    providers.push('turn-hmac');
    hasTurn = true;
  } else if (turnUrls.length > 0 && process.env.TURN_USER?.trim() && process.env.TURN_PASS?.trim()) {
    iceServers.push({
      urls: turnUrls.length === 1 ? turnUrls[0] : turnUrls,
      username: process.env.TURN_USER.trim(),
      credential: process.env.TURN_PASS.trim(),
    });
    providers.push('turn-static');
    hasTurn = true;
  }

  const [cfServers, meteredServers] = await Promise.all([
    fetchCloudflareTurn(ttlSeconds),
    fetchMeteredTurn(),
  ]);

  if (cfServers.length > 0) {
    for (const s of cfServers) {
      // Skip duplicate pure STUN if already included, keep TURN entries
      const urlsStr = Array.isArray(s.urls) ? s.urls.join(',') : String(s.urls || '');
      if (/\bturns?:/i.test(urlsStr)) {
        iceServers.push(s);
        hasTurn = true;
      }
    }
    if (hasTurn) providers.push('cloudflare-turn');
  }

  if (meteredServers.length > 0) {
    for (const s of meteredServers) {
      const urlsStr = Array.isArray(s.urls) ? s.urls.join(',') : String(s.urls || '');
      if (/\bturns?:/i.test(urlsStr)) {
        iceServers.push(s);
        hasTurn = true;
      }
    }
    if (hasTurn) providers.push('metered-turn');
  }

  return {
    iceServers,
    hasTurn,
    ttlSeconds,
    providers,
  };
}
