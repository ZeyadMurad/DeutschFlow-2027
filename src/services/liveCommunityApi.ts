// DeutschFlow Live Community — typed REST client (brief §9 backend contract).
// Every call carries the standard session token via Bearer header;
// all authorization happens server-side.

import type { CEFRLevel, UILanguage } from '../types/media';

export interface LiveRoomParticipant {
  userId: string;
  username?: string;
  name: string;
  role: 'host' | 'speaker' | 'listener';
  isModerator?: boolean;
  avatarV?: number;
  live?: boolean;
  joinedAt?: string;
}

export interface RoomParticipantPreview {
  userId: string;
  username: string;
  displayName: string;
  role: string;
  avatarV: number;
}

export interface StageInviteInfo {
  inviteId: number;
  roomId: string;
  roomTitle: string;
  byUserId: string;
  byName: string;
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
  durationMinutes?: number;
  allowRequests: boolean;
  status: 'live' | 'scheduled' | 'ended';
  classId?: number | null;
  scheduledAt?: string | null;
  startedAt?: string | null;
  endedAt?: string | null;
  createdAt: string;
  hostName?: string;
  hostUsername?: string;
  hostAvatarV?: number;
  isOwner?: boolean;
  participants?: number;
  speakerCount?: number;
  liveCount?: number;
  hasCover?: boolean;
  participantPreviews?: RoomParticipantPreview[];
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
  lastSeenAt?: string | null;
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

export interface ClassStudentPreview {
  userId: string;
  username: string;
  displayName: string;
  avatarV: number;
}

export interface ClassRosterStudent extends ClassStudentPreview {
  germanLevel: string;
  addedAt: string;
}

export interface TeacherClass {
  id: number;
  title: string;
  description: string;
  created_at?: string;
  student_count?: string;
  teacher_username?: string;
  teacher_name?: string;
  teacher_avatar_v?: number;
  student_previews?: ClassStudentPreview[];
  active_room?: {
    id: string;
    title: string;
    topic: string;
    cefr: string;
    status: 'live' | 'scheduled';
    scheduledAt?: string | null;
    startedAt?: string | null;
    durationMinutes?: number;
  } | null;
}

export interface TeacherFeedbackEntry {
  id: number;
  roomId: string;
  roomTitle: string;
  topic: string;
  attended: boolean;
  note: string;
  suggestions?: string;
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

export interface SpeakingHistoryResponse {
  sessions: SpeakingHistoryEntry[];
  totalSessions: number;
  totalMinutes: number;
  roomsAttended: number;
  topicsPracticed: string[];
  feedbackCount: number;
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

export function fetchLiveCapabilities(): Promise<{
  enabled: boolean;
  topics: boolean;
  audio: string;
  video?: boolean;
  recordingStorage?: 's3' | 'local-ephemeral';
  maxRecordingMb?: number;
  retentionDays?: number;
}> {
  return jsonFetch('/api/live/capabilities');
}

export function fetchLiveTopics(cefr: string): Promise<{ topics: LiveTopic[] }> {
  return jsonFetch(`/api/live/topics?cefr=${encodeURIComponent(cefr)}`);
}

// --- rooms ---

export function fetchLiveRooms(filters: { cefr?: string; type?: string; q?: string } = {}): Promise<{ rooms: LiveRoom[] }> {
  const q = new URLSearchParams();
  if (filters.cefr) q.set('cefr', filters.cefr);
  if (filters.type) q.set('type', filters.type);
  if (filters.q) q.set('q', filters.q);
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
  durationMinutes?: number;
  allowRequests?: boolean;
  classId?: number;
  scheduledAt?: string;
  coverData?: string;
}): Promise<{ ok: boolean; room: LiveRoom | null }> {
  return jsonFetch('/api/live/rooms', { method: 'POST', body: JSON.stringify(params) });
}

export function updateLiveRoom(
  roomId: string,
  patch: {
    title?: string;
    topic?: string;
    description?: string;
    cefr?: string;
    capacity?: number;
    durationMinutes?: number;
    allowRequests?: boolean;
  }
): Promise<{ ok: boolean; room?: LiveRoom }> {
  return jsonFetch(`/api/live/rooms/${encodeURIComponent(roomId)}`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
}

export interface CameraInviteInfoApi {
  inviteId: number;
  roomId: string;
  roomTitle: string;
  byUserId: string;
  byName: string;
}

export interface RecordingStateApi {
  recordingId: string;
  status: 'consent_pending' | 'recording' | 'paused' | 'processing' | 'ready' | 'failed';
  hostUserId: string;
  hostName: string;
  startedAt?: number;
  policy: string;
  consents: Record<string, 'pending' | 'accepted' | 'declined'>;
}

export function joinLiveRoom(roomId: string): Promise<{
  ok: boolean;
  joinToken: string;
  role: 'host' | 'speaker' | 'listener';
  isModerator: boolean;
  wsPath: string;
  pendingStageInvite?: StageInviteInfo | null;
  pendingCameraInvite?: CameraInviteInfoApi | null;
  cameraAllLocked?: boolean;
  lockedCameraUserIds?: string[];
  recording?: RecordingStateApi | null;
  room: LiveRoom;
}> {
  // Guest direct entry: a pre-minted join token (invite-link guest flow) skips
  // the authenticated POST /join entirely — one-shot, then cleared.
  try {
    const raw = sessionStorage.getItem('df_direct_join_token_v1');
    if (raw) {
      const d = JSON.parse(raw) as { roomId: string; joinToken: string; room?: { title?: string; cefr?: string; topic?: string } };
      sessionStorage.removeItem('df_direct_join_token_v1');
      if (d.roomId === roomId && d.joinToken) {
        const room = {
          id: d.roomId,
          ownerId: '',
          title: d.room?.title || 'غرفة مباشرة',
          description: '',
          roomType: 'public' as const,
          cefr: (d.room?.cefr || 'mixed') as CEFRLevel | 'mixed',
          topic: d.room?.topic || '',
          language: 'de',
          capacity: 50,
          allowRequests: true,
          status: 'live' as const,
        } as unknown as LiveRoom;
        const guestJoinResult = {
          ok: true,
          joinToken: d.joinToken,
          role: 'listener',
          isModerator: false,
          wsPath: '/ws/live',
          room,
        } as unknown as { ok: boolean; joinToken: string; role: 'listener'; isModerator: boolean; wsPath: string; room: LiveRoom };
        return Promise.resolve(guestJoinResult);
      }
    }
  } catch {
    // ignore malformed stash
  }
  return jsonFetch(`/api/live/rooms/${encodeURIComponent(roomId)}/join`, { method: 'POST' });
}

export interface GuestJoinResponse {
  ok: boolean;
  roomId: string;
  joinToken: string;
  wsPath: string;
  guestUserId: string;
  name: string;
  room: { title: string; cefr: string; topic: string };
}

/** Account-less entry through a public-room invite link (server mints a short-lived listener token). */
export function joinRoomInviteAsGuest(token: string, name: string): Promise<GuestJoinResponse> {
  return jsonFetch(`/api/live/invite/${encodeURIComponent(token)}/guest`, {
    method: 'POST',
    body: JSON.stringify({ name }),
  });
}

/** Stash a pre-minted guest join token so the next joinLiveRoom(roomId) consumes it (§9-safe). */
export function stashDirectJoin(direct: { roomId: string; joinToken: string; room: GuestJoinResponse['room'] }): void {
  try {
    sessionStorage.setItem('df_direct_join_token_v1', JSON.stringify(direct));
  } catch {
    // ignore private-mode storage errors
  }
}

export function leaveLiveRoom(
  roomId: string,
  opts: { endRoom?: boolean } = {}
): Promise<{ ok: boolean; ended?: boolean }> {
  return jsonFetch(`/api/live/rooms/${encodeURIComponent(roomId)}/leave`, {
    method: 'POST',
    body: JSON.stringify(opts),
  });
}

export function endLiveRoom(roomId: string): Promise<{ ok: boolean }> {
  return jsonFetch(`/api/live/rooms/${encodeURIComponent(roomId)}/end`, { method: 'POST' });
}

export function stopRoomScreenShareApi(
  roomId: string,
  opts: { targetUserId?: string; lockRoom?: boolean; voluntary?: boolean } = {}
): Promise<{ ok: boolean }> {
  return jsonFetch(`/api/live/rooms/${encodeURIComponent(roomId)}/screen-share/stop`, {
    method: 'POST',
    body: JSON.stringify(opts),
  });
}

export function mintNativeScreenTokenApi(roomId: string): Promise<{
  ok: boolean;
  token: string;
  wsPath: string;
  publisherPeerId: string;
  ownerUserId: string;
  expiresInSec: number;
}> {
  return jsonFetch(`/api/live/rooms/${encodeURIComponent(roomId)}/screen-share/native-token`, {
    method: 'POST',
    body: JSON.stringify({}),
  });
}

export interface NativeAppStatus {
  packageId: string;
  appLinkScheme: string;
  androidApkAvailable: boolean;
  androidApkUrl: string | null;
  androidApkSource: 'env' | 'github-release' | 'none';
  verifiedAppLinks: boolean;
  iosReplayKitAvailable: false;
  reason?: 'not_published';
}

export function fetchNativeAppStatusApi(): Promise<NativeAppStatus> {
  return jsonFetch('/api/live/native-app-status', { method: 'GET' });
}

export function changeParticipantRole(roomId: string, target: string, role: 'speaker' | 'listener'): Promise<{ ok: boolean }> {
  return jsonFetch(`/api/live/rooms/${encodeURIComponent(roomId)}/role`, { method: 'POST', body: JSON.stringify({ target, role }) });
}

export function inviteListenerToStage(roomId: string, target: string): Promise<{ ok: boolean; inviteId: number }> {
  return jsonFetch(`/api/live/rooms/${encodeURIComponent(roomId)}/stage-invite`, {
    method: 'POST',
    body: JSON.stringify({ target }),
  });
}

export function respondToStageInvite(
  roomId: string,
  inviteId: number,
  decision: 'accepted' | 'declined'
): Promise<{ ok: boolean; decision: 'accepted' | 'declined' }> {
  return jsonFetch(`/api/live/rooms/${encodeURIComponent(roomId)}/stage-invite/respond`, {
    method: 'POST',
    body: JSON.stringify({ inviteId, decision }),
  });
}

export function stepDownFromStage(roomId: string): Promise<{ ok: boolean; role: 'listener' }> {
  return jsonFetch(`/api/live/rooms/${encodeURIComponent(roomId)}/step-down`, {
    method: 'POST',
    body: JSON.stringify({}),
  });
}

export function toggleModerator(roomId: string, target: string, isModerator: boolean): Promise<{ ok: boolean; isModerator: boolean }> {
  return jsonFetch(`/api/live/rooms/${encodeURIComponent(roomId)}/moderator`, {
    method: 'POST',
    body: JSON.stringify({ target, isModerator }),
  });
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

export function fetchSpeakingQueue(roomId: string): Promise<{
  queue: Array<{ id: number; userId: string; name: string; username?: string; germanLevel?: string; note?: string; createdAt: string }>;
}> {
  return jsonFetch(`/api/live/rooms/${encodeURIComponent(roomId)}/queue`);
}

export function decideSpeakingRequest(roomId: string, requestId: number, decision: 'approved' | 'declined'): Promise<{ ok: boolean }> {
  return jsonFetch(`/api/live/rooms/${encodeURIComponent(roomId)}/queue/decide`, { method: 'POST', body: JSON.stringify({ requestId, decision }) });
}

// --- partners + invitations ---

export function fetchPartnerCandidates(filters: {
  cefr?: string;
  friendsFirst?: boolean;
  onlyFriends?: boolean;
  time?: 'online' | 'today' | 'week' | '';
  q?: string;
  interest?: string;
} = {}): Promise<{ partners: PartnerCandidate[] }> {
  const q = new URLSearchParams();
  if (filters.cefr) q.set('cefr', filters.cefr);
  if (filters.friendsFirst) q.set('friendsFirst', '1');
  if (filters.onlyFriends) q.set('onlyFriends', '1');
  if (filters.time) q.set('time', filters.time);
  if (filters.q) q.set('q', filters.q);
  if (filters.interest) q.set('interest', filters.interest);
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

export function fetchClassRoster(classId: number): Promise<{ isTeacher: boolean; students: ClassRosterStudent[] }> {
  return jsonFetch(`/api/live/classes/${classId}/roster`);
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

export function createClassSession(
  classId: number,
  params: {
    title?: string;
    cefr?: string;
    topic?: string;
    scheduledAt?: string;
    durationMinutes?: number;
  }
): Promise<{ ok: boolean; room: LiveRoom | null; notified: number }> {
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

export function addRoomVocab(
  roomId: string,
  item: {
    phrase: string;
    meaning?: string;
    article?: string;
    plural?: string;
    example?: string;
    note?: string;
  }
): Promise<{ ok: boolean; created: boolean; duplicate: boolean; item: SharedVocabItem | null }> {
  return jsonFetch(`/api/live/rooms/${encodeURIComponent(roomId)}/vocab`, { method: 'POST', body: JSON.stringify(item) });
}

// --- teacher feedback ---

export function saveRoomFeedback(
  roomId: string,
  params: {
    studentId: string;
    attended: boolean;
    note?: string;
    suggestions?: string;
    rubric?: Record<string, number>;
  }
): Promise<{ ok: boolean }> {
  return jsonFetch(`/api/live/rooms/${encodeURIComponent(roomId)}/feedback`, { method: 'POST', body: JSON.stringify(params) });
}

export function fetchMyFeedback(): Promise<{ feedback: TeacherFeedbackEntry[] }> {
  return jsonFetch('/api/live/feedback/mine');
}

// --- history ---

export function fetchSpeakingHistory(): Promise<SpeakingHistoryResponse> {
  return jsonFetch('/api/live/history');
}

export function topicTitleFor(topic: LiveTopic | undefined, lang: UILanguage): string {
  if (!topic) return '';
  return topic.title[lang] || topic.title.ar || topic.title.en;
}

export async function fetchLiveIceServers(): Promise<{
  iceServers: RTCIceServer[];
  hasTurn: boolean;
  ttlSeconds: number;
}> {
  return jsonFetch('/api/live/ice-servers');
}

// --- camera moderation (brief §4) ---

export function inviteParticipantCamera(
  roomId: string,
  targetUserId: string
): Promise<{ ok: boolean; inviteId: number; cooldownSeconds: number }> {
  return jsonFetch(`/api/live/rooms/${encodeURIComponent(roomId)}/camera-invite`, {
    method: 'POST',
    body: JSON.stringify({ targetUserId }),
  });
}

export function respondCameraInvite(
  roomId: string,
  inviteId: number,
  decision: 'accepted' | 'declined'
): Promise<{ ok: boolean; decision: 'accepted' | 'declined' }> {
  return jsonFetch(`/api/live/rooms/${encodeURIComponent(roomId)}/camera-invite/respond`, {
    method: 'POST',
    body: JSON.stringify({ inviteId, decision }),
  });
}

export function stopParticipantCamera(
  roomId: string,
  targetUserId: string
): Promise<{ ok: boolean }> {
  return jsonFetch(`/api/live/rooms/${encodeURIComponent(roomId)}/camera-stop`, {
    method: 'POST',
    body: JSON.stringify({ targetUserId }),
  });
}

export function setRoomCameraLock(
  roomId: string,
  opts: { targetUserId?: string; locked: boolean }
): Promise<{ ok: boolean; locked: boolean }> {
  return jsonFetch(`/api/live/rooms/${encodeURIComponent(roomId)}/camera-lock`, {
    method: 'POST',
    body: JSON.stringify(opts),
  });
}

// --- shareable room invite links (brief §7) ---

export interface RoomInviteLinkRecord {
  id: number;
  tokenPrefix: string;
  maxUses: number | null;
  useCount: number;
  expiresAt: string | null;
  revokedAt: string | null;
  createdAt: string;
}

export interface RoomInvitePreviewResponse {
  valid: boolean;
  code:
    | 'VALID'
    | 'AUTH_REQUIRED'
    | 'NOT_FOUND'
    | 'LINK_REVOKED'
    | 'LINK_EXPIRED'
    | 'LINK_EXHAUSTED'
    | 'ROOM_ENDED'
    | 'ROOM_SCHEDULED'
    | 'ROOM_FULL'
    | 'NOT_FRIEND'
    | 'NOT_STUDENT';
  canJoin: boolean;
  requiresAuth?: boolean;
  room: {
    id?: string;
    title: string;
    topic: string;
    cefr: string;
    roomType: 'public' | 'friends' | 'class';
    status: string;
    hostName: string;
    scheduledAt?: string | null;
    durationMinutes?: number;
    capacity?: number;
    liveCount?: number;
  } | null;
  expiresAt?: string | null;
}

export function createRoomInviteLink(
  roomId: string,
  opts: { expiresHours?: number | null; maxUses?: number | null; regenerate?: boolean } = {}
): Promise<{ ok: boolean; id: number; token: string; path: string; expiresAt: string | null; maxUses: number | null }> {
  return jsonFetch(`/api/live/rooms/${encodeURIComponent(roomId)}/invite-link`, {
    method: 'POST',
    body: JSON.stringify(opts),
  });
}

export function listRoomInviteLinks(roomId: string): Promise<{ links: RoomInviteLinkRecord[] }> {
  return jsonFetch(`/api/live/rooms/${encodeURIComponent(roomId)}/invite-link`);
}

export function revokeRoomInviteLink(roomId: string, linkId: number): Promise<{ ok: boolean }> {
  return jsonFetch(
    `/api/live/rooms/${encodeURIComponent(roomId)}/invite-link/${encodeURIComponent(String(linkId))}`,
    { method: 'DELETE' }
  );
}

export function inspectRoomInviteLink(token: string): Promise<RoomInvitePreviewResponse> {
  return jsonFetch(`/api/live/invite/${encodeURIComponent(token)}`);
}

export function acceptRoomInviteLink(token: string): Promise<{ ok: boolean; roomId: string }> {
  return jsonFetch(`/api/live/invite/${encodeURIComponent(token)}/accept`, {
    method: 'POST',
    body: JSON.stringify({}),
  });
}

// --- meeting recording, consent, upload & playback (brief §6) ---

export interface LiveRecordingItem {
  id: string;
  roomId: string;
  roomTitle: string;
  hostUserId: string;
  hostName: string;
  title: string;
  status: 'consent_pending' | 'recording' | 'paused' | 'processing' | 'ready' | 'failed' | 'expired';
  consentPolicy: string;
  mimeType: string;
  storageProvider: 'local-ephemeral' | 's3';
  sizeBytes: number;
  durationSeconds: number | null;
  errorMessage: string | null;
  retentionExpiresAt: string | null;
  startedAt: string | null;
  endedAt: string | null;
  createdAt: string;
  streamUrl: string | null;
  downloadUrl: string | null;
  canDelete: boolean;
}

export function startRoomRecording(
  roomId: string,
  opts: { title?: string; policy?: 'all_consent' | 'continue_consented_only' } = {}
): Promise<{ ok: boolean; recording: RecordingStateApi }> {
  return jsonFetch(`/api/live/rooms/${encodeURIComponent(roomId)}/recording/start`, {
    method: 'POST',
    body: JSON.stringify(opts),
  });
}

export function beginRoomRecording(
  roomId: string,
  recordingId: string
): Promise<{ ok: boolean; recording: RecordingStateApi }> {
  return jsonFetch(`/api/live/rooms/${encodeURIComponent(roomId)}/recording/begin`, {
    method: 'POST',
    body: JSON.stringify({ recordingId }),
  });
}

export function submitRecordingConsent(
  roomId: string,
  recordingId: string,
  decision: 'accepted' | 'declined'
): Promise<{ ok: boolean; recording: RecordingStateApi }> {
  return jsonFetch(`/api/live/rooms/${encodeURIComponent(roomId)}/recording/consent`, {
    method: 'POST',
    body: JSON.stringify({ recordingId, decision }),
  });
}

export function pauseRoomRecording(
  roomId: string,
  recordingId: string
): Promise<{ ok: boolean; recording: RecordingStateApi }> {
  return jsonFetch(`/api/live/rooms/${encodeURIComponent(roomId)}/recording/pause`, {
    method: 'POST',
    body: JSON.stringify({ recordingId }),
  });
}

export function resumeRoomRecording(
  roomId: string,
  recordingId: string
): Promise<{ ok: boolean; recording: RecordingStateApi }> {
  return jsonFetch(`/api/live/rooms/${encodeURIComponent(roomId)}/recording/resume`, {
    method: 'POST',
    body: JSON.stringify({ recordingId }),
  });
}

export function stopRoomRecording(
  roomId: string,
  recordingId: string
): Promise<{ ok: boolean; status: string }> {
  return jsonFetch(`/api/live/rooms/${encodeURIComponent(roomId)}/recording/stop`, {
    method: 'POST',
    body: JSON.stringify({ recordingId }),
  });
}

export async function uploadRecordingChunk(
  roomId: string,
  recordingId: string,
  seq: number,
  chunk: Blob
): Promise<{ ok: boolean; seq: number; bytes: number }> {
  const { getStoredAuthToken } = await import('./api');
  const token = getStoredAuthToken();
  const headers: Record<string, string> = { 'Content-Type': 'application/octet-stream' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(
    `/api/live/rooms/${encodeURIComponent(roomId)}/recording/${encodeURIComponent(recordingId)}/chunk?seq=${seq}`,
    { method: 'POST', headers, body: chunk }
  );
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    throw new Error(String(data.error || `HTTP ${res.status}`));
  }
  return data as { ok: boolean; seq: number; bytes: number };
}

export function finalizeRoomRecording(
  roomId: string,
  recordingId: string,
  opts: { durationSec: number; mimeType: string; aborted?: boolean; error?: string }
): Promise<{ ok: boolean; recording?: LiveRecordingItem }> {
  return jsonFetch(
    `/api/live/rooms/${encodeURIComponent(roomId)}/recording/${encodeURIComponent(recordingId)}/finalize`,
    { method: 'POST', body: JSON.stringify(opts) }
  );
}

export function fetchRoomRecordings(roomId: string): Promise<{
  recordings: LiveRecordingItem[];
  storageProvider: 'local-ephemeral' | 's3';
}> {
  return jsonFetch(`/api/live/rooms/${encodeURIComponent(roomId)}/recordings`);
}

export function fetchAllMyRecordings(): Promise<{
  recordings: LiveRecordingItem[];
  storageProvider: 'local-ephemeral' | 's3';
}> {
  return jsonFetch('/api/live/recordings');
}

export function deleteRecordingApi(recordingId: string): Promise<{ ok: boolean }> {
  return jsonFetch(`/api/live/recordings/${encodeURIComponent(recordingId)}`, { method: 'DELETE' });
}


