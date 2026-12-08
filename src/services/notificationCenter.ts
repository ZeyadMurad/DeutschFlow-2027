// DeutschFlow — unified notification center service (the 🔔 bottom-nav icon).
//
// ONE inbox for everything the learner personally receives:
//   1. ownerReply — the platform owner answered one of MY private threads
//     (suggestion or notice reply). Deep-privacy: only this user and the
//     owner can ever read it.
//   2. notice — the owner published a general announcement (visible to every
//     user; the user can answer it privately).
//   3. reminder — today's smart learning reminder state (due SM-2 reviews,
//     daily goal, streak) — the same data the device-push scheduler uses.
//
// Read state is per-user and lives in localStorage: opening the center (or
// tapping "تحديد الكل كمقروء") stamps the newest activity timestamps, and
// the badge on the bell icon counts everything newer than that moment.

import { supportApi, type SupportThread } from './supportApi';

export type NotificationItemKind =
  | 'owner-reply'
  | 'notice'
  | 'reminder'
  | 'live-invite'
  | 'live-invite-result'
  | 'live-class'
  | 'live-reminder'
  | 'live-room';

export interface NotificationItem {
  id: string;
  kind: NotificationItemKind;
  /** Arabic display title (the center is Arabic-first like the app). */
  title: string;
  preview: string;
  at: string; // ISO
  unread: boolean;
  /** owner-reply only: the thread the user can continue in-place. */
  thread?: SupportThread;
  /** notice only */
  notice?: { id: string; text: string; replied?: boolean; adminReplied?: boolean };
  /** Live Community items: invitation id / room id / live status for actions */
  live?: { invitationId?: string; roomId?: string; status?: string; result?: string; kind: string };
}

export interface ReminderState {
  pushEnabled: boolean;
  dueReviews: number;
  dailyGoalMinutes: number;
  completedMinutesToday: number;
  goalDone: boolean;
  streak: number;
  activeToday: boolean;
  planTitle: string | null;
  planMessage: string | null;
}

export interface NotificationCenterData {
  items: NotificationItem[];
  reminder: ReminderState | null;
}

interface SeenState {
  lastClearedAt: string; // ISO — everything older is read
  readThreadIds: string[];
  readNoticeIds: string[];
  reminderReadDate: string; // YYYY-MM-DD
}

const SEEN_KEY = (userId: string) => `df_notif_seen_v1:${userId}`;

function todayKey(): string {
  return new Date().toISOString().slice(0, 10);
}

function loadSeen(userId: string): SeenState {
  try {
    const raw = localStorage.getItem(SEEN_KEY(userId));
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<SeenState>;
      return {
        lastClearedAt: typeof parsed.lastClearedAt === 'string' ? parsed.lastClearedAt : new Date(0).toISOString(),
        readThreadIds: Array.isArray(parsed.readThreadIds) ? parsed.readThreadIds : [],
        readNoticeIds: Array.isArray(parsed.readNoticeIds) ? parsed.readNoticeIds : [],
        reminderReadDate: typeof parsed.reminderReadDate === 'string' ? parsed.reminderReadDate : '',
      };
    }
  } catch {
    // fall through to a fresh state
  }
  return { lastClearedAt: new Date(0).toISOString(), readThreadIds: [], readNoticeIds: [], reminderReadDate: '' };
}

function saveSeen(userId: string, seen: SeenState): void {
  try {
    // Keep the explicit-read lists bounded; the timestamp alone is enough
    // once entries are older than the last clear.
    const cutoff = Date.parse(seen.lastClearedAt) || 0;
    seen.readThreadIds = seen.readThreadIds.slice(-500);
    seen.readNoticeIds = seen.readNoticeIds.slice(-500);
    void cutoff;
    localStorage.setItem(SEEN_KEY(userId), JSON.stringify(seen));
  } catch {
    // private mode / quota — badge simply stays honest on this device
  }
}

function bearer(): string {
  try {
    const token = localStorage.getItem('df_biometric_session_v1');
    return token ? `Bearer ${token}` : '';
  } catch {
    return '';
  }
}

async function fetchReminderState(): Promise<ReminderState | null> {
  if (!bearer()) return null;
  try {
    const res = await fetch('/api/notifications/plan', {
      headers: { Accept: 'application/json', ...(bearer() ? { Authorization: bearer() } : {}) },
    });
    if (!res.ok) return null;
    const d = (await res.json()) as {
      pushEnabled?: boolean;
      context?: {
        dueReviews?: number;
        dailyGoalMinutes?: number;
        completedMinutesToday?: number;
        goalDone?: boolean;
        streak?: number;
        activeToday?: boolean;
      } | null;
      plan?: { title?: string; message?: string } | null;
    };
    const c = d.context;
    if (!c && !d.plan) return null;
    return {
      pushEnabled: Boolean(d.pushEnabled),
      dueReviews: c?.dueReviews ?? 0,
      dailyGoalMinutes: c?.dailyGoalMinutes ?? 0,
      completedMinutesToday: c?.completedMinutesToday ?? 0,
      goalDone: Boolean(c?.goalDone),
      streak: c?.streak ?? 0,
      activeToday: Boolean(c?.activeToday),
      planTitle: d.plan?.title || null,
      planMessage: d.plan?.message || null,
    };
  } catch {
    return null;
  }
}

/** Newest admin message time in a thread (null when the user spoke last). */
function lastAdminAt(t: SupportThread): string | null {
  for (let i = t.messages.length - 1; i >= 0; i -= 1) {
    if (t.messages[i].from === 'admin') return t.messages[i].at;
  }
  return null;
}

interface LiveInboxItem {
  id: number;
  kind: string;
  title: string;
  body: string;
  data: Record<string, unknown>;
  readAt: string | null;
  createdAt: string;
}

/** Live Community inbox rows (invitations, results, class sessions,
 *  scheduled reminders) — server-side read state, so every device agrees. */
export async function fetchLiveInbox(): Promise<LiveInboxItem[]> {
  if (!bearer()) return [];
  try {
    const res = await fetch('/api/live/inbox', {
      headers: { Accept: 'application/json', ...(bearer() ? { Authorization: bearer() } : {}) },
    });
    if (!res.ok) return [];
    const d = (await res.json()) as { items?: LiveInboxItem[] };
    return d.items || [];
  } catch {
    return [];
  }
}

export async function markLiveInboxRead(): Promise<void> {
  if (!bearer()) return;
  try {
    await fetch('/api/live/inbox/read', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(bearer() ? { Authorization: bearer() } : {}) },
      body: JSON.stringify({ ids: 'all' }),
    });
  } catch {
    // offline — badge stays honest until the next open
  }
}

/** Build the concrete item list against a seen-store for one user. */
export async function buildNotificationItems(userId: string): Promise<{ data: NotificationCenterData; seen: SeenState }> {
  const [threadsRes, noticesRes, reminder, liveItems] = await Promise.all([
    supportApi.listMyThreads().catch(() => ({ threads: [] as SupportThread[] })),
    supportApi
      .listNotices()
      .catch(() => ({ notices: [] as Array<{ id: string; text: string; createdAt: string; replied?: boolean; adminReplied?: boolean }> })),
    fetchReminderState(),
    fetchLiveInbox(),
  ]);

  const seen = loadSeen(userId);
  const clearedMs = Date.parse(seen.lastClearedAt) || 0;
  const items: NotificationItem[] = [];

  // 1) Owner replies on my private threads (suggestions + notice answers)
  for (const t of threadsRes.threads || []) {
    const adminAt = lastAdminAt(t);
    if (!adminAt) continue; // user spoke last — nothing new for them
    const adminMs = Date.parse(adminAt) || 0;
    const explicitlyRead = seen.readThreadIds.includes(t.id);
    const unread = adminMs > clearedMs && !explicitlyRead;
    const lastAdmin = [...t.messages].reverse().find((m) => m.from === 'admin');
    items.push({
      id: `reply:${t.id}`,
      kind: 'owner-reply',
      title: t.kind === 'suggestion' ? 'رد المالك على اقتراحك' : 'رد المالك على ردك على الإشعار',
      preview: (lastAdmin?.text || '').slice(0, 140),
      at: adminAt,
      unread,
      thread: t,
    });
  }

  // 2) General notices from the platform owner
  for (const n of noticesRes.notices || []) {
    const nMs = Date.parse(n.createdAt) || 0;
    const unread = nMs > clearedMs && !seen.readNoticeIds.includes(n.id);
    items.push({
      id: `notice:${n.id}`,
      kind: 'notice',
      title: 'إشعار عام من إدارة المنصة',
      preview: (n.text || '').slice(0, 140),
      at: n.createdAt,
      unread,
      notice: { id: n.id, text: n.text, replied: n.replied, adminReplied: n.adminReplied },
    });
  }

  // 3) Today's smart reminder — one item per day while work is pending
  if (reminder && (reminder.dueReviews > 0 || !reminder.goalDone)) {
    const unread = seen.reminderReadDate !== todayKey();
    const parts: string[] = [];
    if (reminder.dueReviews > 0) parts.push(`${reminder.dueReviews} كلمة بانتظار مراجعتك`);
    if (!reminder.goalDone && reminder.dailyGoalMinutes > 0) {
      parts.push(
        reminder.activeToday
          ? `بقيت ${Math.max(1, reminder.dailyGoalMinutes - reminder.completedMinutesToday)} دقيقة لهدف اليوم`
          : `هدف اليوم ${reminder.dailyGoalMinutes} دقيقة لم تبدأ بعد`
      );
    }
    items.push({
      id: `reminder:${todayKey()}`,
      kind: 'reminder',
      title: 'تذكير اليوم الذكي',
      preview: `${parts.join(' — ')}${reminder.streak > 0 ? ` · سلسلتك ${reminder.streak} يوم 🔥` : ''}`,
      at: new Date().toISOString(),
      unread,
    });
  }

  // 4) Live Community: speaking invitations (with in-place accept/decline),
  //    their results, class sessions and scheduled reminders.
  for (const li of liveItems) {
    const data = li.data || {};
    items.push({
      id: `live:${li.id}`,
      kind: (li.kind as NotificationItemKind) || 'live-room',
      title: li.title,
      preview: li.body,
      at: li.createdAt,
      unread: !li.readAt,
      live: {
        invitationId: data.invitationId ? String(data.invitationId) : undefined,
        roomId: data.roomId ? String(data.roomId) : undefined,
        status: data.status ? String(data.status) : undefined,
        result: data.result ? String(data.result) : undefined,
        kind: li.kind,
      },
    });
  }

  items.sort((a, b) => b.at.localeCompare(a.at));
  return { data: { items, reminder }, seen };
}

/** Badge count for the bell icon (unseen items only). */
export async function computeUnreadCount(userId: string): Promise<number> {
  const { data } = await buildNotificationItems(userId);
  return data.items.filter((i) => i.unread).length;
}

/** Opening the center = reading everything: stamp the moment + clear the
 *  server-side Live Community inbox. */
export async function markAllNotificationsRead(userId: string, data: NotificationCenterData): Promise<void> {
  void markLiveInboxRead();
  const seen = loadSeen(userId);
  const nowIso = new Date().toISOString();
  seen.lastClearedAt = nowIso;
  const readThreads = new Set(seen.readThreadIds);
  const readNotices = new Set(seen.readNoticeIds);
  for (const item of data.items) {
    if (item.kind === 'owner-reply' && item.thread) readThreads.add(item.thread.id);
    if (item.kind === 'notice' && item.notice) readNotices.add(item.notice.id);
  }
  seen.readThreadIds = [...readThreads];
  seen.readNoticeIds = [...readNotices];
  seen.reminderReadDate = todayKey();
  saveSeen(userId, seen);
}
