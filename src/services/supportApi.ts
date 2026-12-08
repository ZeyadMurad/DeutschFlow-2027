// DeutschFlow — support & super-admin client API.
// Every call carries the standard HMAC Bearer session token; the server
// enforces privacy (a user sees ONLY their own threads) and super-admin
// authority (bound to the environment identity).
export interface SupportMsg {
  id: string;
  from: 'user' | 'admin';
  text: string;
  at: string;
}

export interface SupportThread {
  id: string;
  kind: 'suggestion' | 'notice-reply';
  subject: string;
  category?: string;
  noticeId?: string;
  status: 'open' | 'answered';
  createdAt: string;
  updatedAt: string;
  messages: SupportMsg[];
}

export interface AdminThread extends SupportThread {
  userId: string;
  username: string;
  displayName: string;
}

export interface GeneralNoticeView {
  id: string;
  text: string;
  createdAt: string;
  replied?: boolean;
  adminReplied?: boolean;
  lastActivityAt?: string;
  replies?: AdminThread[];
}

export interface UserStatRow {
  userId: string;
  username: string;
  displayName: string;
  country: string;
  germanLevel: string;
  totalXp: number;
  streak: number;
  createdAt: string;
  lastActiveDate: string | null;
}

export interface AdminStats {
  total: number;
  byCountry: Array<{ key: string; count: number; pct: number }>;
  byLevel: Array<{ key: string; count: number; pct: number }>;
  users: UserStatRow[];
}

function bearer(): string {
  try {
    const token = localStorage.getItem('df_biometric_session_v1');
    return token ? `Bearer ${token}` : '';
  } catch {
    return '';
  }
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const extraHeaders = (init?.headers as Record<string, string> | undefined) || {};
  const res = await fetch(path, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      ...(bearer() ? { Authorization: bearer() } : {}),
      ...extraHeaders,
    },
  });
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!res.ok) {
    const errFromData =
      data && typeof data === 'object' && 'error' in data
        ? String((data as { error: unknown }).error)
        : '';
    throw new Error(errFromData || `فشل الطلب (${res.status})`);
  }
  return data as T;
}

export const supportApi = {
  whoami: () => call<{ isSuperAdmin: boolean; userId: string | null }>('/api/support/whoami'),

  createThread: (payload: {
    kind: 'suggestion' | 'notice-reply';
    subject?: string;
    text: string;
    category?: string;
    noticeId?: string;
  }) =>
    call<{ ok: boolean; thread: SupportThread }>('/api/support/threads', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  listMyThreads: () => call<{ threads: SupportThread[] }>('/api/support/threads'),

  sendThreadMessage: (threadId: string, text: string) =>
    call<{ ok: boolean; thread: SupportThread }>(`/api/support/threads/${encodeURIComponent(threadId)}/messages`, {
      method: 'POST',
      body: JSON.stringify({ text }),
    }),

  listNotices: () => call<{ notices: GeneralNoticeView[] }>('/api/support/notices'),

  // ---- super admin ----
  adminOverview: () =>
    call<{ threads: AdminThread[]; notices: GeneralNoticeView[]; stats: AdminStats | null }>(
      '/api/support/admin/overview'
    ),

  adminReply: (threadId: string, text: string) =>
    call<{ ok: boolean; thread: AdminThread }>(
      `/api/support/admin/threads/${encodeURIComponent(threadId)}/messages`,
      { method: 'POST', body: JSON.stringify({ text }) }
    ),

  adminCreateNotice: (text: string) =>
    call<{ ok: boolean; notice: GeneralNoticeView }>('/api/support/admin/notices', {
      method: 'POST',
      body: JSON.stringify({ text }),
    }),

  adminDeleteNotice: (noticeId: string) =>
    call<{ ok: boolean }>(`/api/support/admin/notices/${encodeURIComponent(noticeId)}`, {
      method: 'DELETE',
    }),

  adminDeleteThread: (threadId: string) =>
    call<{ ok: boolean }>(`/api/support/admin/threads/${encodeURIComponent(threadId)}`, {
      method: 'DELETE',
    }),

  adminDeleteUser: (userId: string) =>
    call<{ ok: boolean; username: string }>(
      `/api/support/admin/users/${encodeURIComponent(userId)}/delete`,
      { method: 'POST' }
    ),
};
