// DeutschFlow — Content watch (owner requirement): when the platform's real
// sources publish something NEW, subscribers get a device push even with the
// app closed («خبر جديد»), like Duolingo/Facebook push content notices.
//
// Honest mechanism: the watcher fetches the SAME live feeds the app's news
// module reads (Tagesschau + DW — real URLs from server/sources.ts), hashes
// each item GUID and stores it in the content_seen table. An item is "new"
// only if its GUID was never recorded. The very first sweep bootstraps the
// seen-set silently (no fake "new" flood on empty tables). Afterwards every
// genuinely new headline becomes one push to all opted-in subscribers,
// deduped per (user, day, guid) in notification_sent_log.
//
// Adding more feeds later = one entry in WATCH_FEEDS (podcast feeds fit the
// same pipeline: kind 'podcast', «حلقة جديدة»).

import { query, tryQuery, isDatabaseConfigured } from './db/pool.js';
import { XMLParser } from 'fast-xml-parser';
import { pushToUser } from './pushRoutes.js';

const xmlParser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
});

interface WatchFeed {
  key: string;
  url: string;
  kind: 'news' | 'podcast';
  label: string;
}

const WATCH_FEEDS: WatchFeed[] = [
  { key: 'tagesschau', url: 'https://www.tagesschau.de/infoservices/alle-meldungen-100~rss2.xml', kind: 'news', label: 'Tagesschau' },
  { key: 'dw-de', url: 'https://rss.dw.com/rdf/rss-de-all', kind: 'news', label: 'Deutsche Welle' },
];

const FETCH_TIMEOUT_MS = 12_000;
let sweepBusy = false;

async function ensureSeenTable(): Promise<boolean> {
  try {
    await query(`CREATE TABLE IF NOT EXISTS content_seen (
      feed_key TEXT NOT NULL,
      guid TEXT NOT NULL,
      first_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      PRIMARY KEY (feed_key, guid)
    )`);
    return true;
  } catch {
    return false;
  }
}

interface FeedItem {
  guid: string;
  title: string;
  link: string;
}

function extractItems(parsed: Record<string, unknown>): FeedItem[] {
  const out: FeedItem[] = [];
  const rss = parsed.rss as Record<string, unknown> | undefined;
  const rdf = parsed['rdf:RDF'] as Record<string, unknown> | undefined;
  const channel = (rss?.channel || rdf || {}) as Record<string, unknown>;
  // RSS 2.0 nests <item> inside <channel>; RDF/RSS 1.0 (DW) nests <item>
  // directly under <rdf:RDF>.
  const raw = channel.item ?? rdf?.item;
  const list = Array.isArray(raw) ? raw : raw ? [raw] : [];
  for (const it of list.slice(0, 12)) {
    const guid = String(it.guid || it['dc:identifier'] || it.link || '').trim();
    const title = String(it.title || '').replace(/<[^>]*>/g, '').trim();
    const link = String(it.link || '').trim();
    if (!guid || !title) continue;
    out.push({ guid, title: title.slice(0, 110), link });
  }
  return out;
}

async function fetchFeed(url: string): Promise<FeedItem[] | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: { 'User-Agent': 'DeutschFlow/1.0 (+https://deutschflow-304k.onrender.com)' },
    });
    if (!res.ok) return null;
    const xml = await res.text();
    return extractItems(xmlParser.parse(xml) as Record<string, unknown>);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function shortHash(input: string): string {
  let h = 5381;
  for (let i = 0; i < input.length; i += 1) h = ((h << 5) + h + input.charCodeAt(i)) >>> 0;
  return h.toString(36);
}

/** Push one content item to every push subscriber (they all opted in). */
async function pushContentToAll(feed: WatchFeed, item: FeedItem): Promise<number> {
  const subs = await tryQuery<{ user_id: string }>(`SELECT DISTINCT user_id FROM push_subscriptions LIMIT 500`);
  const users = subs?.rows || [];
  const dedupKind = `content:${shortHash(feed.key + ':' + item.guid)}`;
  const dayKey = new Date().toISOString().slice(0, 10);
  let delivered = 0;
  for (const row of users) {
    try {
      const ins = await tryQuery(
        `INSERT INTO notification_sent_log (user_id, day_key, kind) VALUES ($1,$2,$3)
         ON CONFLICT (user_id, day_key, kind) DO NOTHING`,
        [row.user_id, dayKey, dedupKind]
      );
      if (!ins || ins.rowCount !== 1) continue; // already told this user today
      pushToUser(row.user_id, {
        title: feed.kind === 'podcast' ? `حلقة جديدة — ${feed.label}` : `خبر جديد — ${feed.label}`,
        message: item.title,
        tag: `df-content-${dedupKind}`,
        kind: 'content',
        deepLink: '/#news',
      });
      delivered += 1;
    } catch {
      // one broken subscriber never blocks the rest
    }
  }
  return delivered;
}

/** One sweep: check each feed for genuinely new items (≤1 push per feed). */
export async function runContentSweep(): Promise<{ checked: number; newItems: number; pushed: number; bootstrapped: boolean }> {
  const result = { checked: 0, newItems: 0, pushed: 0, bootstrapped: false };
  if (sweepBusy) return result;
  if (!isDatabaseConfigured()) return result;
  if (!(await ensureSeenTable())) return result;
  sweepBusy = true;
  try {
    for (const feed of WATCH_FEEDS) {
      try {
        const items = await fetchFeed(feed.url);
        if (!items?.length) continue;
        result.checked += 1;
        const guids = items.map((i) => i.guid);
        // Which of these has the server NEVER seen?
        const known = await tryQuery<{ guid: string }>(
          `SELECT guid FROM content_seen WHERE feed_key = $1 AND guid = ANY($2)`,
          [feed.key, guids]
        );
        const knownSet = new Set((known?.rows || []).map((r) => r.guid));
        const fresh = items.filter((i) => !knownSet.has(i.guid));
        if (fresh.length === 0) continue;
        // Record everything as seen NOW (silently)…
        for (const it of fresh) {
          const ins = await tryQuery(
            `INSERT INTO content_seen (feed_key, guid) VALUES ($1,$2) ON CONFLICT (feed_key, guid) DO NOTHING`,
            [feed.key, it.guid]
          );
          if (ins && ins.rowCount === 1) result.newItems += 1;
        }
        // …unless this was the bootstrap sweep for the feed: then no pushes.
        const total = await tryQuery<{ c: string }>(
          `SELECT count(*)::text AS c FROM content_seen WHERE feed_key = $1`,
          [feed.key]
        );
        const isFirstSweep = (Number(total?.rows[0]?.c) || 0) === fresh.length;
        if (isFirstSweep) {
          result.bootstrapped = true;
          continue;
        }
        // Push the newest fresh item only (one notification per feed per sweep)
        const newest = fresh[0];
        result.pushed += await pushContentToAll(feed, newest);
      } catch {
        // one broken feed never blocks the others
      }
    }
  } finally {
    sweepBusy = false;
  }
  if (result.pushed > 0) console.log(`[content-watch] sweep: checked=${result.checked} fresh=${result.newItems} pushed=${result.pushed}`);
  return result;
}
