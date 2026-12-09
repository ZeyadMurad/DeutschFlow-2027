// DeutschFlow Live Community — typed REST client (brief §9 backend contract).
// Every call carries the standard session token via authHeaders-style helper
// from accountApi; all authorization happens server-side.

import type { CEFRLevel, UILanguage } from '../types/media';

export interface LiveRoomParticipant {
  userId: string;
  username?: string;
  name: string;
  role: 'host' | 'speaker' | 'listener';
  live?: boolean;
  joinedAt?: string;
}

export interface LiveRoom {
  id: string;
  ownerId: string;
  title: string;
  description: string;
  roomType: 'public' | 'friends' | 'class';
  cefr: CEFRLevel | 'mixed';
  topic: string;
  language: string;
  capacity: number;
  allowRequests: boolean;
  status: 'live' | 'scheduled' | 'ended';
  classId?: number | null;
  scheduledAt?: string | null;
  startedAt?: string | null;
  endedAt?: string | null;
  createdAt: string;
  hostName?: string;
  hostUsername?: string;
  participants?: number;
  liveCount?: number;
  hasCover?: boolean;
  participantList?: LiveRoomParticipant[];
}

export interface LiveTopic {
  id: number;
  cefr: string;
  category: string;
  title: { ar: string; de: string; en: string };
  prompts: { ar: string[]; de: string[]; en: string[] };
}

export interface PartnerCandidate {
  userId: string;
  username: string;
  displayName: string;
  country: string;
  germanLevel: string;
  totalXp: number;
  streak: number;
  isFriend: boolean;
  liveNow: boolean;
  /** Profile updated_at epoch — changes whenever avatar/name/level change. */
  avatarV: number;
  /** §8 comma tags shown on the partner card (user-editable). */
  interests: string;
}

export interface PartnerInvitation {
  id: string;
  senderId?: string;
  recipientId?: string;
  name: string;
  username?: string;
  status?: string;
  createdAt: string;
}

export interface SharedVocabItem {
  id: number;
  phrase: string;
  meaning: string;
  article: string;
  plural: string;
  example: string;
  note: string;
  creator: string;
}

export interface TeacherClass {
  id: number;
  title: string;
  description: string;
  created_at?: string;
  student_count?: string;
  teacher_username?: string;
  teacher_name?: string;
}

export interface TeacherFeedbackEntry {
  id: number;
  roomId: string;
  roomTitle: string;
  topic: string;
  attended: boolean;
  note: string;
  rubric: Record<string, number>;
  durationMinutes: number | null;
  teacher: string;
  createdAt: string;
}

export interface SpeakingHistoryEntry {
  roomId: string;
  title: string;
  topic: string;
  cefr: string;
  roomType: string;
  status: string;
  role: string;
  host: string;
  classTitle: string | null;
  joinedAt: string;
  durationMinutes: number | null;
}

async function jsonFetch<T>(url: string, init?: RequestInit): Promise<T> {
  const { getStoredAuthToken } = await import('./api');
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const token = getStoredAuthToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(url, { ...init, headers: { ...headers, ...(init?.headers as Record<string, string>) } });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const err = new Error(String(data.error || `HTTP ${res.status}`)) as Error & { code?: string; status?: number };
    err.code = String(data.code || '');
    err.status = res.status;
    throw err;
  }
  return data as T;
}

// --- capabilities + topics ---

export function fetchLiveCapabilities(): Promise<{ enabled: boolean; topics: boolean; audio: string }> {
  return jsonFetch('/api/live/capabilities');
}

export function fetchLiveTopics(cefr: string): Promise<{ topics: LiveTopic[] }> {
  return jsonFetch(`/api/live/topics?cefr=${encodeURIComponent(cefr)}`);
}

// --- rooms ---

export function fetchLiveRooms(filters: { cefr?: string; type?: string } = {}): Promise<{ rooms: LiveRoom[] }> {
  const q = new URLSearchParams();
  if (filters.cefr) q.set('cefr', filters.cefr);
  if (filters.type) q.set('type', filters.type);
  const qs = q.toString();
  return jsonFetch(`/api/live/rooms${qs ? `?${qs}` : ''}`);
}

export function fetchMyLiveRooms(): Promise<{ rooms: LiveRoom[] }> {
  return jsonFetch('/api/live/rooms/mine');
}

export function createLiveRoom(params: {
  title: string;
  description?: string;
  roomType: 'public' | 'friends' | 'class';
  cefr?: string;
  topic?: string;
  capacity?: number;
  allowRequests?: boolean;
  classId?: number;
  scheduledAt?: string;
  coverData?: string;
}): Promise<{ ok: boolean; room: LiveRoom | null }> {
  return jsonFetch('/api/live/rooms', { method: 'POST', body: JSON.stringify(params) });
}

export function joinLiveRoom(roomId: string): Promise<{
  ok: boolean;
  joinToken: string;
  role: 'host' | 'speaker' | 'listener';
  wsPath: string;
  room: LiveRoom;
}> {
  return jsonFetch(`/api/live/rooms/${encodeURIComponent(roomId)}/join`, { method: 'POST' });
}

export function leaveLiveRoom(roomId: string): Promise<{ ok: boolean; ended?: boolean }> {
  return jsonFetch(`/api/live/rooms/${encodeURIComponent(roomId)}/leave`, { method: 'POST' });
}

export function endLiveRoom(roomId: string): Promise<{ ok: boolean }> {
  return jsonFetch(`/api/live/rooms/${encodeURIComponent(roomId)}/end`, { method: 'POST' });
}

export function changeParticipantRole(roomId: string, target: string, role: 'speaker' | 'listener'): Promise<{ ok: boolean }> {
  return jsonFetch(`/api/live/rooms/${encodeURIComponent(roomId)}/role`, { method: 'POST', body: JSON.stringify({ target, role }) });
}

export function removeParticipant(roomId: string, target: string): Promise<{ ok: boolean }> {
  return jsonFetch(`/api/live/rooms/${encodeURIComponent(roomId)}/remove`, { method: 'POST', body: JSON.stringify({ target }) });
}

export function cancelSpeakingRequest(roomId: string): Promise<{ ok: boolean; cancelled: boolean }> {
  return jsonFetch(`/api/live/rooms/${encodeURIComponent(roomId)}/queue/cancel`, { method: 'POST', body: JSON.stringify({}) });
}

export function saveMyInterests(interests: string): Promise<{ ok: boolean; interests: string }> {
  return jsonFetch('/api/live/interests', { method: 'POST', body: JSON.stringify({ interests }) });
}

export function fetchSpeakingQueue(roomId: string): Promise<{ queue: Array<{ id: number; userId: string; name: string; note?: string; createdAt: string }> }> {
  return jsonFetch(`/api/live/rooms/${encodeURIComponent(roomId)}/queue`);
}

export function decideSpeakingRequest(roomId: string, requestId: number, decision: 'approved' | 'declined'): Promise<{ ok: boolean }> {
  return jsonFetch(`/api/live/rooms/${encodeURIComponent(roomId)}/queue/decide`, { method: 'POST', body: JSON.stringify({ requestId, decision }) });
}

// --- partners + invitations ---

export function fetchPartnerCandidates(filters: { cefr?: string; friendsFirst?: boolean; q?: string } = {}): Promise<{ partners: PartnerCandidate[] }> {
  const q = new URLSearchParams();
  if (filters.cefr) q.set('cefr', filters.cefr);
  if (filters.friendsFirst) q.set('friendsFirst', '1');
  if (filters.q) q.set('q', filters.q);
  const qs = q.toString();
  return jsonFetch(`/api/live/partners${qs ? `?${qs}` : ''}`);
}

export function sendPartnerInvitation(recipientId: string): Promise<{ ok: boolean; invitationId: string; expiresInSeconds: number }> {
  return jsonFetch('/api/live/invitations', { method: 'POST', body: JSON.stringify({ recipientId }) });
}

export function fetchMyInvitations(): Promise<{ incoming: PartnerInvitation[]; outgoing: PartnerInvitation[] }> {
  return jsonFetch('/api/live/invitations');
}

export function respondToInvitation(id: string, decision: 'accepted' | 'declined'): Promise<{ ok: boolean; roomId?: string }> {
  return jsonFetch(`/api/live/invitations/${encodeURIComponent(id)}/respond`, { method: 'POST', body: JSON.stringify({ decision }) });
}

export function cancelInvitation(id: string): Promise<{ ok: boolean }> {
  return jsonFetch(`/api/live/invitations/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

// --- classes (teacher) ---

export function fetchMyClasses(): Promise<{ teaching: TeacherClass[]; attending: TeacherClass[] }> {
  return jsonFetch('/api/live/classes');
}

export function createTeacherClass(params: { title: string; description?: string }): Promise<{ ok: boolean; classId: number }> {
  return jsonFetch('/api/live/classes', { method: 'POST', body: JSON.stringify(params) });
}

export function addClassStudent(classId: number, username: string): Promise<{ ok: boolean }> {
  return jsonFetch(`/api/live/classes/${classId}/students`, { method: 'POST', body: JSON.stringify({ username }) });
}

export function removeClassStudent(classId: number, studentId: string): Promise<{ ok: boolean }> {
  return jsonFetch(`/api/live/classes/${classId}/students/${encodeURIComponent(studentId)}`, { method: 'DELETE' });
}

export function createClassSession(classId: number, params: {
  title?: string;
  cefr?: string;
  topic?: string;
  scheduledAt?: string;
}): Promise<{ ok: boolean; room: LiveRoom | null; notified: number }> {
  return jsonFetch(`/api/live/classes/${classId}/sessions`, { method: 'POST', body: JSON.stringify(params) });
}

export interface ClassRoomRecord {
  id: string;
  title: string;
  topic: string;
  status: string;
  startedAt: string | null;
  endedAt: string | null;
  participants: Array<{ userId: string; name: string; username: string; role: string; minutes: number | null; feedbackSaved: boolean }>;
}

export function fetchClassRooms(classId: number): Promise<{ rooms: ClassRoomRecord[] }> {
  return jsonFetch(`/api/live/classes/${classId}/rooms`);
}

// --- shared vocabulary board ---

export function fetchRoomVocab(roomId: string): Promise<{ items: SharedVocabItem[] }> {
  return jsonFetch(`/api/live/rooms/${encodeURIComponent(roomId)}/vocab`);
}

export function addRoomVocab(roomId: string, item: {
  phrase: string;
  meaning?: string;
  article?: string;
  plural?: string;
  example?: string;
  note?: string;
}): Promise<{ ok: boolean; created: boolean; duplicate: boolean; item: SharedVocabItem | null }> {
  return jsonFetch(`/api/live/rooms/${encodeURIComponent(roomId)}/vocab`, { method: 'POST', body: JSON.stringify(item) });
}

// --- teacher feedback ---

export function saveRoomFeedback(roomId: string, params: {
  studentId: string;
  attended: boolean;
  note?: string;
  rubric?: Record<string, number>;
}): Promise<{ ok: boolean }> {
  return jsonFetch(`/api/live/rooms/${encodeURIComponent(roomId)}/feedback`, { method: 'POST', body: JSON.stringify(params) });
}

export function fetchMyFeedback(): Promise<{ feedback: TeacherFeedbackEntry[] }> {
  return jsonFetch('/api/live/feedback/mine');
}

// --- history ---

export function fetchSpeakingHistory(): Promise<{ sessions: SpeakingHistoryEntry[]; totalSessions: number; feedbackCount: number }> {
  return jsonFetch('/api/live/history');
}

export function topicTitleFor(topic: LiveTopic | undefined, lang: UILanguage): string {
  if (!topic) return '';
  return topic.title[lang] || topic.title.ar || topic.title.en;
}
