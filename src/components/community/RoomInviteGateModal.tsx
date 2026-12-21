import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CalendarClock,
  Crown,
  Loader2,
  Lock,
  Radio,
  Users,
  X,
} from 'lucide-react';
import {
  acceptRoomInviteLink,
  inspectRoomInviteLink,
  joinRoomInviteAsGuest,
  stashDirectJoin,
  type RoomInvitePreviewResponse,
} from '../../services/liveCommunityApi';
import { getStoredAuthToken } from '../../services/api';
import type { UILanguage } from '../../types/media';

interface RoomInviteGateModalProps {
  token: string | null;
  lang: UILanguage;
  onEnterRoom: (roomId: string) => void;
  onBrowseRooms: () => void;
  onBrowseFriends: () => void;
  onClose: () => void;
}

const T = {
  ar: {
    checking: 'جاري التحقق من رابط الدعوة…',
    readyTitle: 'دعوة للانضمام إلى غرفة مباشرة',
    joinNow: 'انضمام إلى الغرفة الآن',
    joining: 'جاري الدخول…',
    host: 'المضيف',
    participants: 'متصل',
    scheduled: 'مجدولة في',
    errInvalid: 'رابط الدعوة غير صالح أو لم يعد موجوداً.',
    errExpired: 'انتهت صلاحية رابط الدعوة هذا.',
    errRevoked: 'تم إلغاء رابط الدعوة من قبل المضيف.',
    errExhausted: 'بلغ رابط الدعوة الحد الأقصى للاستخدامات.',
    errEnded: 'انتهت هذه الغرفة بالفعل.',
    errScheduled: 'هذه الغرفة مجدولة ولم تبدأ بعد.',
    errFriends: 'هذه الغرفة مخصصة لأصدقاء المضيف فقط.',
    errClass: 'هذه الغرفة مخصصة لطلاب هذا الفصل فقط.',
    errFull: 'الغرفة مكتملة العدد حالياً.',
    browseRooms: 'استعراض الغرف المباشرة',
    goFriends: 'فتح قائمة الأصدقاء',
    close: 'إغلاق',
    guestHint: 'لديك رابط غرفة — أدخل اسمك وادخل مباشرة بدون تسجيل دخول. عند خروجك أو انتهاء الغرفة ستُعاد إلى صفحة البداية.',
    guestNamePh: 'اسمك في الغرفة',
    guestJoin: 'الدخول كزائر',
  },
  en: {
    checking: 'Checking room invitation…',
    readyTitle: 'Live Room Invitation',
    joinNow: 'Join Room Now',
    joining: 'Joining…',
    host: 'Host',
    participants: 'online',
    scheduled: 'Scheduled for',
    errInvalid: 'This invitation link is invalid or unavailable.',
    errExpired: 'This invitation link has expired.',
    errRevoked: 'This invitation link was revoked by the host.',
    errExhausted: 'This invitation link has reached its maximum uses.',
    errEnded: 'This live room has already ended.',
    errScheduled: 'This room is scheduled and has not started yet.',
    errFriends: 'This private room is open to the host’s friends only.',
    errClass: 'This classroom session is restricted to enrolled students.',
    errFull: 'This room is currently at full capacity.',
    browseRooms: 'Browse Live Rooms',
    goFriends: 'Go to Friends',
    close: 'Close',
    guestHint: 'You have a room link — enter your name and join directly without signing in. On exit or when the room ends you return to the landing page.',
    guestNamePh: 'Your name in the room',
    guestJoin: 'Join as guest',
  },
  de: {
    checking: 'Einladungslink wird geprüft…',
    readyTitle: 'Einladung zum Live-Raum',
    joinNow: 'Jetzt beitreten',
    joining: 'Beitritt läuft…',
    host: 'Gastgeber',
    participants: 'online',
    scheduled: 'Geplant für',
    errInvalid: 'Dieser Einladungslink ist ungültig oder existiert nicht.',
    errExpired: 'Dieser Einladungslink ist abgelaufen.',
    errRevoked: 'Dieser Link wurde vom Gastgeber widerrufen.',
    errExhausted: 'Dieser Link hat das Nutzungslimit erreicht.',
    errEnded: 'Dieser Raum ist bereits beendet.',
    errScheduled: 'Dieser Raum ist geplant und noch nicht gestartet.',
    errFriends: 'Dieser Raum ist nur für Freunde des Gastgebers zugänglich.',
    errClass: 'Dieser Klassenraum ist nur für angemeldete Schüler.',
    errFull: 'Dieser Raum ist derzeit voll belegt.',
    browseRooms: 'Live-Räume ansehen',
    goFriends: 'Zu den Freunden',
    close: 'Schließen',
    guestHint: 'Du hast einen Raum-Link — gib deinen Namen ein und tritt ohne Anmeldung direkt bei. Beim Verlassen oder Raumende kehrst du zur Startseite zurück.',
    guestNamePh: 'Dein Name im Raum',
    guestJoin: 'Als Gast beitreten',
  },
} as const;

export const RoomInviteGateModal: React.FC<RoomInviteGateModalProps> = ({
  token,
  lang,
  onEnterRoom,
  onBrowseRooms,
  onBrowseFriends,
  onClose,
}) => {
  const t = T[lang];
  const [loading, setLoading] = useState(true);
  const [joining, setJoining] = useState(false);
  const [info, setInfo] = useState<RoomInvitePreviewResponse | null>(null);
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [guestName, setGuestName] = useState('');
  const [isAuthed] = useState(() => {
    try {
      return Boolean(getStoredAuthToken());
    } catch {
      return false;
    }
  });

  useEffect(() => {
    if (!token) return;
    let alive = true;
    setLoading(true);
    setErrorMsg('');
    setInfo(null);
    void inspectRoomInviteLink(token)
      .then((res) => {
        if (!alive) return;
        setInfo(res);
      })
      .catch((err) => {
        if (!alive) return;
        setErrorMsg(err instanceof Error ? err.message : t.errInvalid);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [token, t.errInvalid]);

  if (!token) return null;

  const statusText = (status?: string) => {
    switch (status) {
      case 'LINK_EXPIRED':
        return t.errExpired;
      case 'LINK_REVOKED':
        return t.errRevoked;
      case 'LINK_EXHAUSTED':
        return t.errExhausted;
      case 'ROOM_ENDED':
        return t.errEnded;
      case 'ROOM_SCHEDULED':
        return t.errScheduled;
      case 'NOT_FRIEND':
        return t.errFriends;
      case 'NOT_STUDENT':
        return t.errClass;
      case 'ROOM_FULL':
        return t.errFull;
      default:
        return t.errInvalid;
    }
  };

  const handleJoin = async () => {
    setJoining(true);
    setErrorMsg('');
    try {
      if (isAuthed) {
        const res = await acceptRoomInviteLink(token);
        onEnterRoom(res.roomId);
        return;
      }
      // Guest path: name-only entry, server mints a short-lived listener token
      const res = await joinRoomInviteAsGuest(token, guestName.trim() || 'زائر');
      stashDirectJoin({ roomId: res.roomId, joinToken: res.joinToken, room: res.room });
      try {
        sessionStorage.setItem('df_guest_session_v1', '1');
      } catch {
        // ignore
      }
      onEnterRoom(res.roomId);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t.errInvalid);
      setJoining(false);
    }
  };

  const handleCloseGate = () => {
    if (!isAuthed) {
      try {
        window.history.replaceState({}, '', '/');
      } catch {
        // ignore
      }
      onClose();
      return;
    }
    onClose();
  };

  const previewRoom = info?.room || (info && (info as unknown as { roomTitle?: string }).roomTitle
    ? {
        id: (info as unknown as { roomId?: string }).roomId,
        title: (info as unknown as { roomTitle?: string }).roomTitle || t.readyTitle,
        topic: (info as unknown as { topic?: string }).topic || '',
        cefr: (info as unknown as { cefr?: string }).cefr || '',
        roomType: ((info as unknown as { roomType?: string }).roomType || 'public') as 'public' | 'friends' | 'class',
        status: (info as unknown as { status?: string }).status || 'live',
        hostName: (info as unknown as { hostName?: string }).hostName || '',
        scheduledAt: (info as unknown as { scheduledAt?: string | null }).scheduledAt || null,
        capacity: (info as unknown as { capacity?: number }).capacity || 0,
        liveCount: (info as unknown as { liveCount?: number; participantCount?: number }).liveCount ??
          (info as unknown as { participantCount?: number }).participantCount ?? 0,
        hasCover: Boolean((info as unknown as { hasCover?: boolean }).hasCover),
      }
    : null);
  const canJoinAuthed = Boolean(
    isAuthed && (info?.canJoin || (info as unknown as { canEnter?: boolean })?.canEnter) && previewRoom
  );
  const canJoinGuest = Boolean(
    !isAuthed &&
      info?.code === 'AUTH_REQUIRED' &&
      (!previewRoom?.roomType || previewRoom.roomType === 'public')
  );
  const coverUrl =
    previewRoom?.id && (previewRoom as { hasCover?: boolean }).hasCover
      ? `/api/live/rooms/${encodeURIComponent(previewRoom.id)}/cover`
      : null;

  return (
    <div className="fixed inset-0 z-[99] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="w-full max-w-md overflow-hidden rounded-[28px] border border-[#3EF2DF]/25 bg-[#071C2B] text-white shadow-2xl">
        {coverUrl ? (
          <div className="relative h-36 w-full overflow-hidden border-b border-[#3EF2DF]/20 bg-[#041B18]">
            <img src={coverUrl} alt={previewRoom?.title || ''} className="h-full w-full object-cover" />
            <div className="absolute inset-0 bg-gradient-to-t from-[#071C2B] via-[#071C2B]/25 to-transparent" />
            <button
              type="button"
              onClick={handleCloseGate}
              aria-label={t.close}
              className="absolute end-3 top-3 grid h-8 w-8 place-items-center rounded-full bg-black/50 text-white/85 backdrop-blur hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        ) : null}

        <div className="p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="flex items-center gap-2 text-base font-extrabold text-[#F3CF68]">
              <Radio className="h-4 w-4" />
              <span>{t.readyTitle}</span>
            </h3>
            {!coverUrl ? (
              <button type="button" onClick={handleCloseGate} aria-label={t.close} className="text-white/70 hover:text-white">
                <X className="h-5 w-5" />
              </button>
            ) : null}
          </div>

          {loading ? (
            <div className="flex flex-col items-center gap-3 py-8">
              <Loader2 className="h-7 w-7 animate-spin text-[#F3CF68]" />
              <p className="text-xs font-semibold text-white/75">{t.checking}</p>
            </div>
          ) : canJoinAuthed && previewRoom ? (
            <div className="space-y-4">
              <div className="rounded-2xl border border-[#3EF2DF]/25 bg-[#041B18] p-4 space-y-1.5">
                <p className="text-base font-extrabold text-white">{previewRoom.title}</p>
                {previewRoom.hostName ? (
                  <p className="flex items-center gap-1.5 text-xs font-semibold text-[#F3CF68]">
                    <Crown className="h-3.5 w-3.5" />
                    <span>
                      {t.host}: {previewRoom.hostName}
                    </span>
                  </p>
                ) : null}
                <p className="flex items-center gap-1.5 text-xs text-white/75">
                  <Users className="h-3.5 w-3.5 text-[#3EF2DF]" />
                  <span>
                    {previewRoom.liveCount ?? 0} / {previewRoom.capacity ?? 0} {t.participants}
                    {previewRoom.cefr ? ` · ${previewRoom.cefr}` : ''}
                    {previewRoom.topic ? ` · ${previewRoom.topic}` : ''}
                  </span>
                </p>
              </div>

              {errorMsg ? (
                <p className="rounded-xl bg-red-950/70 border border-red-400/40 px-3 py-2 text-xs text-red-200">
                  {errorMsg}
                </p>
              ) : null}

              <button
                type="button"
                disabled={joining}
                onClick={() => void handleJoin()}
                className="flex w-full items-center justify-center gap-2 rounded-full bg-gradient-to-r from-[#F3CF68] to-[#E5B94F] py-3 text-sm font-extrabold text-[#041B18] shadow-lg disabled:opacity-60"
              >
                {joining ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                <span>{joining ? t.joining : t.joinNow}</span>
              </button>
            </div>
          ) : canJoinGuest ? (
            <div className="space-y-4">
              <div className="rounded-2xl border border-[#3EF2DF]/25 bg-[#041B18] p-4 space-y-1.5">
                <p className="text-base font-extrabold text-white">{previewRoom?.title || t.readyTitle}</p>
                {previewRoom?.hostName ? (
                  <p className="flex items-center gap-1.5 text-xs font-semibold text-[#F3CF68]">
                    <Crown className="h-3.5 w-3.5" />
                    <span>
                      {t.host}: {previewRoom.hostName}
                    </span>
                  </p>
                ) : null}
                {previewRoom?.capacity ? (
                  <p className="flex items-center gap-1.5 text-xs text-white/75">
                    <Users className="h-3.5 w-3.5 text-[#3EF2DF]" />
                    <span>
                      {previewRoom.liveCount ?? 0} / {previewRoom.capacity} {t.participants}
                      {previewRoom.cefr ? ` · ${previewRoom.cefr}` : ''}
                    </span>
                  </p>
                ) : null}
                <p className="pt-1 text-xs leading-relaxed text-white/70">{t.guestHint}</p>
              </div>
              {errorMsg ? (
                <p className="rounded-xl bg-red-950/70 border border-red-400/40 px-3 py-2 text-xs text-red-200">
                  {errorMsg}
                </p>
              ) : null}
              <input
                value={guestName}
                onChange={(e) => setGuestName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !joining) void handleJoin();
                }}
                placeholder={t.guestNamePh}
                maxLength={24}
                className="w-full rounded-xl border border-white/15 bg-white/5 px-3 py-2.5 text-sm text-white outline-none transition focus:border-[#3EF2DF]/60"
              />
              <button
                type="button"
                disabled={joining}
                onClick={() => void handleJoin()}
                className="flex w-full items-center justify-center gap-2 rounded-full bg-gradient-to-r from-[#3EF2DF] to-[#2BC9B7] py-3 text-sm font-extrabold text-[#041B18] shadow-lg disabled:opacity-60"
              >
                {joining ? <Loader2 className="h-4 w-4 animate-spin" /> : <Users className="h-4 w-4" />}
                <span>{joining ? t.joining : t.guestJoin}</span>
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="rounded-2xl border border-amber-400/40 bg-amber-950/40 p-4 flex items-start gap-3">
                {info?.code === 'NOT_FRIEND' || info?.code === 'NOT_STUDENT' ? (
                  <Lock className="h-5 w-5 shrink-0 text-amber-300 mt-0.5" />
                ) : info?.code === 'ROOM_SCHEDULED' ? (
                  <CalendarClock className="h-5 w-5 shrink-0 text-amber-300 mt-0.5" />
                ) : (
                  <AlertCircle className="h-5 w-5 shrink-0 text-amber-300 mt-0.5" />
                )}
                <div className="min-w-0 space-y-1">
                  <p className="text-sm font-bold text-amber-100">
                    {errorMsg || statusText(info?.code)}
                  </p>
                  {previewRoom?.title ? (
                    <p className="text-xs text-white/75">
                      {previewRoom.title}
                      {previewRoom.hostName ? ` (${previewRoom.hostName})` : ''}
                    </p>
                  ) : null}
                  {previewRoom?.scheduledAt ? (
                    <p className="text-xs text-[#F3CF68]">
                      {t.scheduled}:{' '}
                      {new Date(previewRoom.scheduledAt).toLocaleString(
                        lang === 'ar' ? 'ar' : lang === 'de' ? 'de-DE' : 'en-US'
                      )}
                    </p>
                  ) : null}
                </div>
              </div>

              <div className="flex gap-2">
                {isAuthed ? (
                  info?.code === 'NOT_FRIEND' ? (
                    <button
                      type="button"
                      onClick={onBrowseFriends}
                      className="flex-1 rounded-full bg-[#064E42] py-2.5 text-xs font-extrabold text-[#3EF2DF]"
                    >
                      {t.goFriends}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={onBrowseRooms}
                      className="flex-1 rounded-full bg-gradient-to-r from-[#F3CF68] to-[#E5B94F] py-2.5 text-xs font-extrabold text-[#041B18]"
                    >
                      {t.browseRooms}
                    </button>
                  )
                ) : (
                  <button
                    type="button"
                    onClick={handleCloseGate}
                    className="flex-1 rounded-full bg-gradient-to-r from-[#F3CF68] to-[#E5B94F] py-2.5 text-xs font-extrabold text-[#041B18]"
                  >
                    {t.close}
                  </button>
                )}
                {isAuthed ? (
                  <button
                    type="button"
                    onClick={handleCloseGate}
                    className="rounded-full border border-white/20 px-4 py-2.5 text-xs font-bold text-white/80"
                  >
                    {t.close}
                  </button>
                ) : null}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
