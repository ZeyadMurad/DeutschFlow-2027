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
      return Boolean(localStorage.getItem('df_biometric_session_v1'));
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

  return (
    <div className="fixed inset-0 z-[99] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="w-full max-w-md rounded-[28px] border border-[#3EF2DF]/25 bg-[#071C2B] p-6 text-white shadow-2xl space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="flex items-center gap-2 text-base font-extrabold text-[#F3CF68]">
            <Radio className="h-4 w-4" />
            <span>{t.readyTitle}</span>
          </h3>
          <button type="button" onClick={onClose} aria-label={t.close} className="text-white/70 hover:text-white">
            <X className="h-5 w-5" />
          </button>
        </div>

        {loading ? (
          <div className="flex flex-col items-center gap-3 py-8">
            <Loader2 className="h-7 w-7 animate-spin text-[#F3CF68]" />
            <p className="text-xs font-semibold text-white/75">{t.checking}</p>
          </div>
        ) : info?.canJoin && info.room ? (
          <div className="space-y-4">
            <div className="rounded-2xl border border-[#3EF2DF]/25 bg-[#041B18] p-4 space-y-1.5">
              <p className="text-base font-extrabold text-white">{info.room.title}</p>
              <p className="flex items-center gap-1.5 text-xs font-semibold text-[#F3CF68]">
                <Crown className="h-3.5 w-3.5" />
                <span>
                  {t.host}: {info.room.hostName}
                </span>
              </p>
              <p className="flex items-center gap-1.5 text-xs text-white/75">
                <Users className="h-3.5 w-3.5 text-[#3EF2DF]" />
                <span>
                  {info.room.liveCount} / {info.room.capacity} {t.participants} · {info.room.cefr}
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
        ) : !isAuthed && info?.code === 'AUTH_REQUIRED' ? (
          <div className="space-y-4">
            <div className="rounded-2xl border border-[#3EF2DF]/25 bg-[#041B18] p-4 space-y-1.5">
              <p className="text-base font-extrabold text-white">{info?.room?.title || t.readyTitle}</p>
              <p className="text-xs leading-relaxed text-white/70">{t.guestHint}</p>
            </div>
            {errorMsg ? (
              <p className="rounded-xl bg-red-950/70 border border-red-400/40 px-3 py-2 text-xs text-red-200">
                {errorMsg}
              </p>
            ) : null}
            <input
              value={guestName}
              onChange={(e) => setGuestName(e.target.value)}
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
                {info?.room?.title ? (
                  <p className="text-xs text-white/75">
                    {info.room.title} ({info.room.hostName})
                  </p>
                ) : null}
                {info?.room?.scheduledAt ? (
                  <p className="text-xs text-[#F3CF68]">
                    {t.scheduled}:{' '}
                    {new Date(info.room.scheduledAt).toLocaleString(
                      lang === 'ar' ? 'ar' : lang === 'de' ? 'de-DE' : 'en-US'
                    )}
                  </p>
                ) : null}
              </div>
            </div>

            <div className="flex gap-2">
              {info?.code === 'NOT_FRIEND' ? (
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
              )}
              <button
                type="button"
                onClick={onClose}
                className="rounded-full border border-white/20 px-4 py-2.5 text-xs font-bold text-white/80"
              >
                {t.close}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
