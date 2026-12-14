// DeutschFlow Live Community — THE LIVE AUDIO STAGE & ROOM EXPERIENCE
// (§5, §6, §7, §13 + IMG_2cb39fb6, IMG_9695a272, IMG_ccf51fbd.jpg, IMG_e65c5fd2).
//
// - Mobile: dark immersive stage matching IMG_2cb39fb6 & IMG_9695a272, inline chat
//   preview + quick input, floating dark bottom bar, full-sheet Room Vocabulary (IMG_e65c5fd2).
// - Desktop (lg+): 2-column split matching IMG_ccf51fbd.jpg — central speaker/listener
//   stage + floating control bar on the left, persistent Chat / Vocabulary / Queue
//   sidebar on the right.
// - Strict Security: listeners NEVER see active microphone publishing controls;
//   mic only unlocks after backend role promotion & refreshed join token.

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Bookmark,
  BookOpen,
  Check,
  ChevronDown,
  Crown,
  Hand,
  Loader2,
  Lock,
  MessageSquare,
  Mic,
  MicOff,
  MonitorUp,
  PhoneOff,
  Plus,
  Radio,
  RefreshCw,
  Send,
  Settings2,
  Shield,
  ShieldAlert,
  Sparkles,
  Square,
  Unlock,
  UserMinus,
  Users,
  Volume2,
  X,
  Video,
  VideoOff,
  SwitchCamera,
  Circle,
  Pause,
  Play,
  Link2,
  Copy,
  Share2,
  RotateCcw,
  Ban,
} from 'lucide-react';
import { useLiveRoom } from '../../services/liveRoomContext';
import type { LivePeerInfo } from '../../services/liveAudioClient';
import { usernameAvatarUrl } from '../../services/accountApi';
import {
  createRoomInviteLink,
  revokeRoomInviteLink,
  fetchRoomRecordings,
  deleteRoomRecording,
  type RoomRecordingMeta,
} from '../../services/liveCommunityApi';
import { fetchPartnerCandidates, sendPartnerInvitation, type PartnerCandidate } from '../../services/liveCommunityApi';
import {
  ScreenSharePickerModal,
  ScreenShareStage,
  useLessonPresenter,
} from './ScreenShareStage';
import { AudioDeviceTestPanel } from './AudioDeviceTestPanel';
import type { UILanguage } from '../../types/media';

const T = {
  ar: {
    lobby: 'عودة',
    live: 'مباشر',
    listeners: 'المستمعون',
    stage: 'على المسرح',
    host: 'المضيف',
    speaker: 'متحدث',
    mod: 'مشرف',
    you: 'أنت',
    micOn: 'الميكروفون مفتوح',
    micOff: 'مكتوم',
    muted: 'مكتوم',
    reqTitle: 'طلب التحدث على المسرح',
    reqIntro: 'مقدمة قصيرة للمضيف (اختياري)',
    reqSend: 'أرسل طلب التحدث',
    reqPending: 'تم إرسال طلبك!',
    reqPendingSub: 'سيعلمك المضيف فور أن يحين دورك.',
    reqCancel: 'إلغاء الطلب',
    stageWelcome: 'تمت دعوتك إلى المسرح!',
    declinedToast: 'اعتذر المضيف عن الطلب الآن — يمكنك المحاولة لاحقاً.',
    tapToSpeak: 'اضغط لطلب التحدث',
    joinStage: 'انضم إلى المسرح',
    micClosedHint: 'أنت تستمع الآن — الميكروفون معطل للمستمعين',
    reqDisabled: 'طلبات التحدث مغلقة في هذه الغرفة',
    chat: 'المحادثة',
    send: 'إرسال',
    chatPlaceholder: 'اكتب رسالة…',
    emptyChat: 'لا رسائل بعد — ابدأ التحية بالألمانية.',
    invite: 'دعوة',
    vocab: 'مفردات الغرفة',
    saveAllDict: 'احفظ الكلمات في قاموسك الذكي',
    savedAllDone: 'حُفظت الكلمات في قاموسك الذكي ✓',
    leave: 'مغادرة',
    queueTitle: 'طلبات الكلام',
    queueEmpty: 'لا طلبات كلام حالياً.',
    approve: 'قبول',
    decline: 'رفض',
    promote: 'دعوة للمسرح',
    demote: 'إعادة للمستمعين',
    mute: 'كتم الميكروفون',
    makeMod: 'تعيين مشرفاً',
    removeMod: 'إلغاء الإشراف',
    removeUser: 'إخراج من الغرفة',
    all: 'الكل',
    new: 'جديد',
    saved: 'محفوظة',
    saveDict: 'حفظ',
    savedDict: 'محفوظة ✓',
    addWord: 'أضف كلمة للغرفة',
    phrase: 'الكلمة بالألمانية *',
    meaning: 'المعنى',
    article: 'الأداة (der/die/das)',
    plural: 'الجمع',
    example: 'جملة مثال',
    emptyVocab: 'لا مفردات مشتركة بعد — أضف أول كلمة من الحوار.',
    closedTitle: 'انتهت الجلسة',
    removed: 'تم إخراجك من الغرفة',
    replaced: 'تم فتح جلسة أخرى على حسابك',
    hostLeft: 'غادر المضيف وانتهت الغرفة',
    hostEnded: 'أغلق المضيف الغرفة',
    ended: 'انتهت الغرفة',
    close: 'إغلاق',
    groupChat: 'حوار جماعي',
    noFriends: 'لا أصدقاء بعد — أضف أصدقاء من تبويب أصدقائي.',
    invited: 'أُرسلت الدعوة ✓',
    connecting: 'جاري الاتصال بغرفة الصوت…',
    peerFail: 'تعذر الصوت مع أحد المشاركين بسبب قيود الشبكة.',
    muteReq: 'طلب المشرف كتم ميكروفونك',
    settingsTitle: 'إعدادات الغرفة',
    saveSettings: 'حفظ التغييرات',
    endRoom: 'إنهاء الغرفة للجميع',
    roomTitleLbl: 'عنوان الغرفة',
    topicLbl: 'الموضوع',
    descLbl: 'الوصف',
    levelLbl: 'المستوى',
    capLbl: 'السعة',
    durLbl: 'المدة (د)',
    allowReqLbl: 'السماح بطلبات التحدث',
    retryMic: 'إعادة محاولة الميكروفون',
    enableAudio: 'اضغط هنا لتشغيل صوت الغرفة (منع المتصفح التشغيل التلقائي)',
    min: 'دقيقة',
    stepDown: 'العودة لوضع الاستماع',
    stageInviteTitle: 'دعوة للصعود إلى المسرح!',
    stageInviteSub: 'يدعوك للانضمام كمتحدث وتفعيل الميكروفون.',
    stageInviteAccept: 'قبول والانضمام للمسرح',
    stageInviteDecline: 'رفض والبقاء كمستمع',
    stageInviteSent: 'تم إرسال دعوة الصعود إلى المسرح',
    stageInviteAccepted: 'قبل دعوة المسرح وهو متحدث الآن 🎙️',
    stageInviteDeclined: 'فضّل البقاء في وضع الاستماع',
    shareBtn: 'مشاركة الشاشة',
    shareStartNow: 'اختر الشاشة / الملف',
    sharePending: 'بانتظار موافقة المضيف…',
    shareLocked: 'مشاركة الشاشة مقفلة',
    shareApprovedToast: 'تمت الموافقة على مشاركة الشاشة — اضغط للبدء',
    shareDeclinedToast: 'رفض المضيف طلب مشاركة الشاشة حالياً.',
    shareLockedToast: 'أقفل المضيف مشاركة الشاشة للجميع.',
    shareStoppedToast: 'أوقف المضيف مشاركة الشاشة.',
    shareReqTitle: 'يطلب مشاركة الشاشة',
    lockScreenLbl: 'قفل مشاركة الشاشة للمشاركين',
    forceStopShare: 'إيقاف مشاركة الشاشة',
    audioHdBtn: 'صوت HD',
    audioResyncTitle: 'نقاء صوت Zoom (منع الصدى والتأخير)',
    audioResyncSub: 'تعمل الغرفة بصوت Opus 48kHz منخفض التأخير مع عزل الصدى التلقائي.',
    audioResyncAction: 'إعادة مزامنة الصوت الآن',
    audioResyncDone: 'تمت مزامنة مسار الصوت ✓',
    hostExitTitle: 'مغادرة الغرفة',
    hostExitSub: 'اختر إن كنت تريد إبقاء الغرفة مفتوحة للعودة لاحقاً أم إنهاءها للجميع.',
    hostExitKeep: 'مغادرة مؤقتة (تبقى الغرفة مفتوحة)',
    hostExitKeepSub: 'يبقى المشاركون في الغرفة ويمكنك إعادة الانضمام في أي وقت.',
    hostExitEnd: 'إنهاء الغرفة للجميع',
    hostExitEndSub: 'تُغلق الجلسة فوراً ويخرج جميع المشاركين.',
    stayInRoom: 'البقاء في الغرفة',
    camOn: 'الكاميرا مفتوحة', camOff: 'تشغيل الكاميرا', camSwitch: 'تبديل الكاميرا',
    camErr: 'الكاميرا', camLocked: 'الكاميرا مقفلة', camInviteBtn: 'دعوة للكاميرا',
    camLockBtn: 'قفل الكاميرا', camUnlockBtn: 'فك القفل', camLockRoom: 'قفل كاميرا الجميع',
    camInviteTitle: 'دعوة لتشغيل الكاميرا', camInviteFrom: 'يدعوك المضيف', camAccept: 'أوافق', camDecline: 'اعتذار',
    recStart: 'بدء التسجيل', recStop: 'إيقاف وحفظ', recPause: 'إيقاف مؤقت', recResume: 'استئناف',
    recIndicator: 'جارٍ التسجيل', recConsentTitle: 'هذه الجلسة تُسجّل الآن',
    recConsentBody: 'بدأ المضيف تسجيل الجلسة (الصوت والفيديو). بموافقتك يُحفظ تسجيل الجلسة للغرفة. يمكنك المغادرة إن لم ترغب.',
    recConsentOk: 'أوافق على التسجيل', recNotice: 'التسجيل',
    shareLink: 'رابط الغرفة', shareGen: 'إنشاء رابط دعوة', shareCopy: 'نسخ', shareCopied: 'نُسخ ✓',
    shareNative: 'مشاركة', shareRotate: 'رابط جديد', shareRevoke: 'إبطال الرابط', shareRevoked: 'أُبطل الرابط ✓',
    shareHint: 'الزائر يمرّ بتسجيل الدخول أولاً ثم يعود إلى هذه الغرفة تلقائياً.',
    shareNone: 'لا يوجد رابط بعد.',
    shareHostOnly: 'إنشاء الرابط للمضيف فقط.',
    micForceMute: 'كتم الميكروفون فورًا', micAskUnmute: 'طلب فتح الميكروفون',
    micInviteTitle: 'طلب فتح الميكروفون', micInviteFrom: 'يدعوك المضيف لفتح الميكروفون',
    micAccept: 'أوافق وأفتح', micDecline: 'الإبقاء مكتومًا',
    recordingsTitle: 'تسجيلات الغرف', recordingsOpen: 'التسجيلات', noRecordings: 'لا تسجيلات بعد.',
    recSaved: 'حُفظ التسجيل', playRec: 'تشغيل', delRec: 'حذف', downloadRec: 'تنزيل',
    recUploadFail: 'تعذر حفظ التسجيل',
  },
  en: {
    lobby: 'Lobby',
    live: 'Live',
    listeners: 'Listeners',
    stage: 'On stage',
    host: 'Host',
    speaker: 'Speaker',
    mod: 'Mod',
    you: 'you',
    micOn: 'Mic on',
    micOff: 'Mute',
    muted: 'Muted',
    reqTitle: 'Request to Speak',
    reqIntro: 'Short introduction (optional)',
    reqSend: 'Send request',
    reqPending: 'Your request is sent!',
    reqPendingSub: "The host will let you know when it's your turn.",
    reqCancel: 'Cancel Request',
    stageWelcome: "You're invited to the stage!",
    declinedToast: 'The host declined for now — you can ask again later.',
    tapToSpeak: 'Tap to Request to Speak',
    joinStage: 'Join the stage',
    micClosedHint: 'Listening mode — mic stays disabled until approved',
    reqDisabled: 'Speaking requests are paused by the host',
    chat: 'Chat',
    send: 'Send',
    chatPlaceholder: 'Type a message...',
    emptyChat: 'No messages yet — say Hallo!',
    invite: 'Invite',
    vocab: 'Room Vocabulary',
    saveAllDict: 'Save words to your Smart Dictionary',
    savedAllDone: 'Saved to your Smart Dictionary ✓',
    leave: 'Leave',
    queueTitle: 'Requests',
    queueEmpty: 'No pending speaking requests.',
    approve: 'Accept',
    decline: 'Decline',
    promote: 'Invite to Stage',
    demote: 'Remove from Stage',
    mute: 'Mute Mic',
    makeMod: 'Assign Moderator',
    removeMod: 'Remove Moderator',
    removeUser: 'Remove Participant',
    all: 'All',
    new: 'New',
    saved: 'Saved',
    saveDict: 'Save',
    savedDict: 'Saved ✓',
    addWord: 'Add Word',
    phrase: 'German word *',
    meaning: 'Meaning',
    article: 'Article (der/die/das)',
    plural: 'Plural',
    example: 'Example sentence',
    emptyVocab: 'No vocabulary shared yet — add the first word from this conversation.',
    closedTitle: 'Session ended',
    removed: 'You were removed from the room',
    replaced: 'Another session was opened on your account',
    hostLeft: 'The host left and the room ended',
    hostEnded: 'The host ended the room',
    ended: 'Room ended',
    close: 'Close',
    groupChat: 'Group Conversation',
    noFriends: 'No friends yet — add friends from the My Friends tab.',
    invited: 'Sent ✓',
    connecting: 'Connecting to live room…',
    peerFail: 'Audio connection limited with a participant.',
    muteReq: 'A moderator asked you to mute your microphone',
    settingsTitle: 'Room Settings',
    saveSettings: 'Save Changes',
    endRoom: 'End Room for All',
    roomTitleLbl: 'Title',
    topicLbl: 'Topic',
    descLbl: 'Description',
    levelLbl: 'Level',
    capLbl: 'Capacity',
    durLbl: 'Duration (min)',
    allowReqLbl: 'Allow speaking requests',
    retryMic: 'Retry microphone',
    enableAudio: 'Tap here to enable speaker audio (browser autoplay blocked)',
    min: 'min',
    stepDown: 'Return to Listening Mode',
    stageInviteTitle: 'You are invited to the stage!',
    stageInviteSub: 'invites you to join the speaker stage and turn on your mic.',
    stageInviteAccept: 'Accept & Join Stage',
    stageInviteDecline: 'Decline & Stay Listener',
    stageInviteSent: 'Stage invitation sent',
    stageInviteAccepted: 'accepted the stage invite 🎙️',
    stageInviteDeclined: 'chose to stay in listening mode',
    shareBtn: 'Share Screen',
    shareStartNow: 'Choose Screen / File',
    sharePending: 'Waiting for host approval…',
    shareLocked: 'Screen share locked',
    shareApprovedToast: 'Host approved your screen share — tap to start',
    shareDeclinedToast: 'Host declined your screen share request.',
    shareLockedToast: 'Host locked screen sharing for participants.',
    shareStoppedToast: 'Host stopped screen sharing.',
    shareReqTitle: 'wants to share screen',
    lockScreenLbl: 'Lock screen sharing for participants',
    forceStopShare: 'Stop Screen Share',
    audioHdBtn: 'HD Audio',
    audioResyncTitle: 'Zoom-Class Crystal Audio',
    audioResyncSub: '48kHz fullband Opus with hardware echo cancellation & 20ms jitter buffer.',
    audioResyncAction: 'Resync Audio Now',
    audioResyncDone: 'Audio synchronized ✓',
    hostExitTitle: 'Leave Room',
    hostExitSub: 'Choose whether to keep the room live so you can rejoin later, or end it for everyone.',
    hostExitKeep: 'Leave Temporarily (Keep Room Live)',
    hostExitKeepSub: 'Participants stay inside and you can rejoin anytime from Live Rooms.',
    hostExitEnd: 'End Room for Everyone',
    hostExitEndSub: 'Closes the session immediately for all participants.',
    stayInRoom: 'Stay in Room',
    camOn: 'Camera on', camOff: 'Turn camera on', camSwitch: 'Switch camera',
    camErr: 'Camera', camLocked: 'Camera locked', camInviteBtn: 'Invite to camera',
    camLockBtn: 'Lock camera', camUnlockBtn: 'Unlock', camLockRoom: 'Lock all cameras',
    camInviteTitle: 'Camera invitation', camInviteFrom: 'The host invites you', camAccept: 'Accept', camDecline: 'Decline',
    recStart: 'Start recording', recStop: 'Stop & save', recPause: 'Pause', recResume: 'Resume',
    recIndicator: 'Recording', recConsentTitle: 'This session is being recorded',
    recConsentBody: 'The host started recording (audio & video). Accepting lets the session recording be saved for the room. You can leave if you prefer.',
    recConsentOk: 'I agree to recording', recNotice: 'Recording',
    shareLink: 'Room link', shareGen: 'Create invite link', shareCopy: 'Copy', shareCopied: 'Copied ✓',
    shareNative: 'Share', shareRotate: 'New link', shareRevoke: 'Revoke link', shareRevoked: 'Link revoked ✓',
    shareHint: 'Visitors sign in first, then return straight to this room.',
    shareNone: 'No link yet.',
    shareHostOnly: 'Only the host can create the link.',
    micForceMute: 'Mute microphone now', micAskUnmute: 'Ask to unmute',
    micInviteTitle: 'Unmute request', micInviteFrom: 'The host asks you to unmute',
    micAccept: 'Agree & unmute', micDecline: 'Stay muted',
    recordingsTitle: 'Room recordings', recordingsOpen: 'Recordings', noRecordings: 'No recordings yet.',
    recSaved: 'Recording saved', playRec: 'Play', delRec: 'Delete', downloadRec: 'Download',
    recUploadFail: 'Could not save the recording',
  },
  de: {
    lobby: 'Lobby',
    live: 'Live',
    listeners: 'Zuhörer',
    stage: 'Auf der Bühne',
    host: 'Gastgeber',
    speaker: 'Sprecher',
    mod: 'Mod',
    you: 'du',
    micOn: 'Mikro an',
    micOff: 'Stumm',
    muted: 'Stumm',
    reqTitle: 'Sprechen anfragen',
    reqIntro: 'Kurze Vorstellung (optional)',
    reqSend: 'Anfrage senden',
    reqPending: 'Anfrage gesendet!',
    reqPendingSub: 'Der Gastgeber gibt dir Bescheid, wenn du dran bist.',
    reqCancel: 'Anfrage abbrechen',
    stageWelcome: 'Du bist auf die Bühne eingeladen!',
    declinedToast: 'Der Gastgeber hat abgelehnt — versuche es später erneut.',
    tapToSpeak: 'Zum Sprechen tippen',
    joinStage: 'Auf die Bühne',
    micClosedHint: 'Zuhörermodus — Mikrofon bleibt bis zur Freigabe aus',
    reqDisabled: 'Sprechanfragen sind pausiert',
    chat: 'Chat',
    send: 'Senden',
    chatPlaceholder: 'Nachricht schreiben…',
    emptyChat: 'Noch keine Nachrichten — sag Hallo!',
    invite: 'Einladen',
    vocab: 'Raum-Vokabeln',
    saveAllDict: 'Wörter im Smart Dictionary speichern',
    savedAllDone: 'Im Smart Dictionary gespeichert ✓',
    leave: 'Verlassen',
    queueTitle: 'Anfragen',
    queueEmpty: 'Keine offenen Sprechanfragen.',
    approve: 'Annehmen',
    decline: 'Ablehnen',
    promote: 'Auf Bühne einladen',
    demote: 'Von Bühne nehmen',
    mute: 'Stummschalten',
    makeMod: 'Als Moderator ernennen',
    removeMod: 'Moderator entfernen',
    removeUser: 'Aus Raum entfernen',
    all: 'Alle',
    new: 'Neu',
    saved: 'Gespeichert',
    saveDict: 'Speichern',
    savedDict: 'Gespeichert ✓',
    addWord: 'Wort hinzufügen',
    phrase: 'Deutsches Wort *',
    meaning: 'Bedeutung',
    article: 'Artikel (der/die/das)',
    plural: 'Plural',
    example: 'Beispielsatz',
    emptyVocab: 'Noch keine Vokabeln — teile das erste Wort aus dem Gespräch.',
    closedTitle: 'Sitzung beendet',
    removed: 'Du wurdest aus dem Raum entfernt',
    replaced: 'Ein anderer Raum wurde geöffnet',
    hostLeft: 'Der Gastgeber hat den Raum verlassen',
    hostEnded: 'Der Gastgeber hat den Raum beendet',
    ended: 'Raum beendet',
    close: 'Schließen',
    groupChat: 'Gruppengespräch',
    noFriends: 'Noch keine Freunde — füge Freunde über „Meine Freunde“ hinzu.',
    invited: 'Gesendet ✓',
    connecting: 'Verbinde mit dem Audioraum…',
    peerFail: 'Audioverbindung mit einem Teilnehmer eingeschränkt.',
    muteReq: 'Der Moderator bittet dich, stumm zu schalten',
    settingsTitle: 'Raumeinstellungen',
    saveSettings: 'Änderungen speichern',
    endRoom: 'Raum für alle beenden',
    roomTitleLbl: 'Titel',
    topicLbl: 'Thema',
    descLbl: 'Beschreibung',
    levelLbl: 'Niveau',
    capLbl: 'Kapazität',
    durLbl: 'Dauer (Min.)',
    allowReqLbl: 'Sprechanfragen erlauben',
    retryMic: 'Mikrofon erneut prüfen',
    enableAudio: 'Hier tippen, um Raum-Audio zu aktivieren',
    min: 'Min.',
    stepDown: 'Als Zuhörer zurückkehren',
    stageInviteTitle: 'Einladung auf die Bühne!',
    stageInviteSub: 'lädt dich auf die Sprecher-Bühne ein.',
    stageInviteAccept: 'Annehmen & Sprechen',
    stageInviteDecline: 'Ablehnen & Zuhören',
    stageInviteSent: 'Bühnen-Einladung gesendet',
    stageInviteAccepted: 'ist jetzt auf der Bühne 🎙️',
    stageInviteDeclined: 'bleibt im Zuhörermodus',
    shareBtn: 'Bildschirm teilen',
    shareStartNow: 'Bildschirm / Datei wählen',
    sharePending: 'Warte auf Freigabe…',
    shareLocked: 'Teilen gesperrt',
    shareApprovedToast: 'Freigabe erteilt — zum Starten tippen',
    shareDeclinedToast: 'Bildschirmfreigabe wurde abgelehnt.',
    shareLockedToast: 'Bildschirmteilen wurde vom Gastgeber gesperrt.',
    shareStoppedToast: 'Bildschirmteilen vom Gastgeber beendet.',
    shareReqTitle: 'möchte Bildschirm teilen',
    lockScreenLbl: 'Bildschirmteilen für Teilnehmer sperren',
    forceStopShare: 'Bildschirmteilen beenden',
    audioHdBtn: 'HD Audio',
    audioResyncTitle: 'Kristallklares Audio (Zero-Echo)',
    audioResyncSub: '48kHz Opus mit Hardware-Echounterdrückung und 20ms Jitter-Puffer.',
    audioResyncAction: 'Audio jetzt synchronisieren',
    audioResyncDone: 'Audio synchronisiert ✓',
    hostExitTitle: 'Raum verlassen',
    hostExitSub: 'Wähle, ob der Raum offen bleibt oder für alle beendet wird.',
    hostExitKeep: 'Vorübergehend verlassen (Raum bleibt offen)',
    hostExitKeepSub: 'Teilnehmer bleiben im Raum und du kannst jederzeit wieder beitreten.',
    hostExitEnd: 'Raum für alle beenden',
    hostExitEndSub: 'Beendet die Sitzung sofort für alle Teilnehmer.',
    stayInRoom: 'Im Raum bleiben',
    camOn: 'Kamera an', camOff: 'Kamera einschalten', camSwitch: 'Kamera wechseln',
    camErr: 'Kamera', camLocked: 'Kamera gesperrt', camInviteBtn: 'Zur Kamera einladen',
    camLockBtn: 'Kamera sperren', camUnlockBtn: 'Entsperren', camLockRoom: 'Alle Kameras sperren',
    camInviteTitle: 'Kamera-Einladung', camInviteFrom: 'Der Gastgeber lädt ein', camAccept: 'Annehmen', camDecline: 'Ablehnen',
    recStart: 'Aufnahme starten', recStop: 'Stoppen & speichern', recPause: 'Pause', recResume: 'Fortsetzen',
    recIndicator: 'Aufnahme', recConsentTitle: 'Diese Sitzung wird aufgezeichnet',
    recConsentBody: 'Der Gastgeber hat die Aufnahme gestartet (Audio & Video). Mit Zustimmung wird die Sitzungsaufnahme für den Raum gespeichert. Du kannst auch gehen.',
    recConsentOk: 'Ich stimme zu', recNotice: 'Aufnahme',
    shareLink: 'Raum-Link', shareGen: 'Einladungslink erstellen', shareCopy: 'Kopieren', shareCopied: 'Kopiert ✓',
    shareNative: 'Teilen', shareRotate: 'Neuer Link', shareRevoke: 'Link widerrufen', shareRevoked: 'Widerrufen ✓',
    shareHint: 'Besucher melden sich zuerst an und kehren dann direkt in diesen Raum zurück.',
    shareNone: 'Noch kein Link.',
    shareHostOnly: 'Nur der Gastgeber kann den Link erstellen.',
    micForceMute: 'Mikrofon sofort stummschalten', micAskUnmute: 'Um Entstummen bitten',
    micInviteTitle: 'Entstumm-Anfrage', micInviteFrom: 'Der Gastgeber bittet um Entstummen',
    micAccept: 'Zustimmen & öffnen', micDecline: 'Stumm bleiben',
    recordingsTitle: 'Raumaufnahmen', recordingsOpen: 'Aufnahmen', noRecordings: 'Noch keine Aufnahmen.',
    recSaved: 'Aufnahme gespeichert', playRec: 'Abspielen', delRec: 'Löschen', downloadRec: 'Herunterladen',
    recUploadFail: 'Aufnahme konnte nicht gespeichert werden',
  },
} as const;

const ARTICLE_BADGE: Record<string, string> = {
  der: 'bg-sky-500/15 text-sky-700 dark:text-sky-300',
  die: 'bg-rose-500/15 text-rose-700 dark:text-rose-300',
  das: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
};

const ARTICLE_ARTWORK_BG: Record<string, string> = {
  der: 'from-sky-500/20 to-sky-900/40 text-sky-300',
  die: 'from-rose-500/20 to-rose-900/40 text-rose-300',
  das: 'from-emerald-500/20 to-emerald-900/40 text-emerald-300',
};

function initials(name: string): string {
  const s = (name || '?').trim();
  return s ? s[0].toUpperCase() : '?';
}

// §3 Zoom-style: the participant's LIVE CAMERA plays INSIDE their circular
// avatar; users with the camera off keep their profile picture / first letter.
const VideoAvatar: React.FC<{
  userId: string;
  name: string;
  src?: string;
  fallbackClass?: string;
  isLocal?: boolean;
}> = ({ userId, name, src, fallbackClass, isLocal }) => {
  const { localCameraStream, remoteCameraStreams } = useLiveRoom();
  const stream = isLocal
    ? localCameraStream
    : remoteCameraStreams[userId] || null;
  if (!stream || !stream.getVideoTracks().some((tr) => tr.readyState === 'live')) {
    return <RoomAvatar src={src} name={name} fallbackClass={fallbackClass} />;
  }
  return (
    <video
      ref={(el) => {
        if (el && el.srcObject !== stream) {
          el.srcObject = stream;
          el.play().catch(() => undefined);
        }
      }}
      autoPlay
      playsInline
      muted={isLocal}
      className={`h-full w-full object-cover ${isLocal ? 'scale-x-[-1]' : ''}`}
    />
  );
};

const RoomAvatar: React.FC<{ src?: string; name: string; fallbackClass?: string }> = ({
  src,
  name,
  fallbackClass = 'text-xs font-extrabold text-[#F3CF68]',
}) => {
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setFailed(false);
  }, [src]);
  if (src && !failed) {
    return <img src={src} alt={name} className="h-full w-full object-cover" onError={() => setFailed(true)} />;
  }
  return <span className={`grid h-full w-full place-items-center ${fallbackClass}`}>{initials(name)}</span>;
};

function genderHint(article: string): string {
  const a = article.trim().toLowerCase();
  if (a === 'der') return '(m)';
  if (a === 'die') return '(f)';
  if (a === 'das') return '(n)';
  return '';
}

function GoldStudioMicSvg({ className = 'h-16 w-16' }: { className?: string }) {
  return (
    <svg viewBox="0 0 120 150" fill="none" className={className} aria-hidden="true">
      <defs>
        <linearGradient id="dfGoldBody" x1="25%" y1="0%" x2="85%" y2="100%">
          <stop offset="0%" stopColor="#FFF6C4" />
          <stop offset="32%" stopColor="#F5CF64" />
          <stop offset="72%" stopColor="#D39627" />
          <stop offset="100%" stopColor="#8C5B0A" />
        </linearGradient>
        <linearGradient id="dfGoldRim" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#FFFBE0" />
          <stop offset="50%" stopColor="#F2C85B" />
          <stop offset="100%" stopColor="#A67013" />
        </linearGradient>
        <linearGradient id="dfGoldSlit" x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="#452B04" />
          <stop offset="50%" stopColor="#7A4F0B" />
          <stop offset="100%" stopColor="#3B2303" />
        </linearGradient>
      </defs>
      {/* Pedestal glow shadow */}
      <ellipse cx="60" cy="134" rx="34" ry="8" fill="#5A3905" opacity="0.7" />
      <ellipse cx="60" cy="130" rx="31" ry="7.5" fill="url(#dfGoldBody)" stroke="#FFF3B2" strokeWidth="1" />
      <ellipse cx="60" cy="127.5" rx="22" ry="4.5" fill="#FFF2B0" opacity="0.55" />
      {/* Center stand post */}
      <rect x="55" y="108" width="10" height="20" rx="3" fill="url(#dfGoldBody)" />
      {/* U-bracket cradle */}
      <path
        d="M31 66v12c0 16.5 13 29 29 29s29-12.5 29-29V66"
        stroke="url(#dfGoldRim)"
        strokeWidth="6"
        strokeLinecap="round"
      />
      <circle cx="31" cy="70" r="4.5" fill="url(#dfGoldBody)" />
      <circle cx="89" cy="70" r="4.5" fill="url(#dfGoldBody)" />
      {/* Capsule body */}
      <rect x="40" y="18" width="40" height="76" rx="20" fill="url(#dfGoldBody)" stroke="#FFF4B8" strokeWidth="1.2" />
      {/* Top shine */}
      <ellipse cx="53" cy="29" rx="6" ry="3.5" fill="#FFFCE6" opacity="0.7" transform="rotate(-18 53 29)" />
      {/* Grille slats */}
      {[34, 42, 50, 58, 66].map((y) => (
        <g key={y}>
          <rect x="44" y={y} width="13" height="3.6" rx="1.8" fill="url(#dfGoldSlit)" />
          <rect x="63" y={y} width="13" height="3.6" rx="1.8" fill="url(#dfGoldSlit)" />
        </g>
      ))}
      <rect x="40" y="74" width="40" height="3.2" fill="#9A660F" opacity="0.85" />
    </svg>
  );
}

export const RoomScreen: React.FC<{ lang: UILanguage }> = ({ lang }) => {
  const t = T[lang];
  const ctx = useLiveRoom();
  const room = ctx.active?.room;

  const [reqSheet, setReqSheet] = useState(false);
  const [reqIntro, setReqIntro] = useState('');
  const [mobileChatOpen, setMobileChatOpen] = useState(false);
  const [desktopTab, setDesktopTab] = useState<'chat' | 'vocab' | 'queue'>('chat');
  const [vocabModalOpen, setVocabModalOpen] = useState(false);
  const [queueModalOpen, setQueueModalOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  // --- Expansion state (camera/record/share) ---
  const [shareToken, setShareToken] = useState('');
  const [shareBusy, setShareBusy] = useState(false);
  const [shareCopied, setShareCopied] = useState(false);
  const [recordingsOpen, setRecordingsOpen] = useState(false);
  const [recordings, setRecordings] = useState<RoomRecordingMeta[]>([]);
  const [recordingsLoading, setRecordingsLoading] = useState(false);
  const [showAllListeners, setShowAllListeners] = useState(false);
  const [selectedPeer, setSelectedPeer] = useState<LivePeerInfo | null>(null);

  const [chatDraft, setChatDraft] = useState('');
  const [vocabFilter, setVocabFilter] = useState<'all' | 'new' | 'saved'>('all');
  const [vocabDraft, setVocabDraft] = useState({ phrase: '', meaning: '', article: '', plural: '', example: '' });
  const [showAddVocab, setShowAddVocab] = useState(false);
  const [vocabBusy, setVocabBusy] = useState(false);
  const [bulkSavedMsg, setBulkSavedMsg] = useState(false);

  const [friends, setFriends] = useState<PartnerCandidate[]>([]);
  const [friendsLoading, setFriendsLoading] = useState(false);
  const [inviteStatus, setInviteStatus] = useState<Record<string, 'sent' | 'fail'>>({});

  const [settingsDraft, setSettingsDraft] = useState({
    title: '',
    topic: '',
    description: '',
    cefr: 'mixed',
    capacity: 12,
    durationMinutes: 60,
    allowRequests: true,
  });
  const [settingsBusy, setSettingsBusy] = useState(false);
  const [stageInviteBusy, setStageInviteBusy] = useState(false);
  const [stepDownBusy, setStepDownBusy] = useState(false);
  const [sharePickerOpen, setSharePickerOpen] = useState(false);
  const [shareBoardEditMode, setShareBoardEditMode] = useState(false);
  const [audioSheetOpen, setAudioSheetOpen] = useState(false);
  const [audioResyncBusy, setAudioResyncBusy] = useState(false);
  const [audioResyncDone, setAudioResyncDone] = useState(false);
  const [hostExitModalOpen, setHostExitModalOpen] = useState(false);
  const [hostExitBusy, setHostExitBusy] = useState(false);

  const presenter = useLessonPresenter({
    startCustomScreenStream: ctx.startCustomScreenStream,
    pushScreenFrame: ctx.pushScreenFrame,
    stopScreenShare: ctx.stopScreenShare,
    setMediaAudioTrack: ctx.setMediaAudioTrack,
    pushMediaAudioFrame: ctx.pushMediaAudioFrame,
    presentationBudget: ctx.presentationBudget,
    audioRouteKind: ctx.audioRouteKind,
    recordDiagnostic: ctx.recordDiagnostic,
  });

  const [speakingPulse, setSpeakingPulse] = useState(false);
  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const desktopChatEndRef = useRef<HTMLDivElement | null>(null);
  const wasSharingRef = useRef(false);

  useEffect(() => {
    const sharingMine = Boolean(ctx.activeScreenShare && ctx.activeScreenShare.sharerUserId === ctx.myUserId);
    if (sharingMine) {
      wasSharingRef.current = true;
    } else if (wasSharingRef.current) {
      wasSharingRef.current = false;
      presenter.clearPresenter();
    }
  }, [ctx.activeScreenShare, ctx.myUserId, presenter.clearPresenter]);

  useEffect(() => {
    if (ctx.micState !== 'on') {
      setSpeakingPulse(false);
      return;
    }
    let lastPulse = false;
    const id = window.setInterval(() => {
      const next = ctx.localLevel() > 0.08;
      if (next !== lastPulse) {
        lastPulse = next;
        setSpeakingPulse(next);
      }
    }, 120);
    return () => {
      window.clearInterval(id);
    };
  }, [ctx.micState, ctx.localLevel]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    desktopChatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [ctx.chat, mobileChatOpen, desktopTab]);

  useEffect(() => {
    if (mobileChatOpen || desktopTab === 'chat') {
      ctx.clearUnreadChat();
    }
  }, [mobileChatOpen, desktopTab, ctx]);

  useEffect(() => {
    if (room && settingsOpen) {
      setSettingsDraft({
        title: room.title,
        topic: room.topic || '',
        description: room.description || '',
        cefr: room.cefr || 'mixed',
        capacity: room.capacity || 12,
        durationMinutes: room.durationMinutes || 60,
        allowRequests: room.allowRequests !== false,
      });
    }
  }, [room, settingsOpen]);

  const speakers = useMemo(
    () =>
      ctx.participants
        .filter((p) => p.role === 'host' || p.role === 'speaker')
        .sort((a, b) => (a.role === 'host' ? -1 : b.role === 'host' ? 1 : 0)),
    [ctx.participants]
  );
  // Symmetric hero layout for up to 3 stage speakers matching IMG_95e88d9d (Host centered!)
  const stageRowSpeakers = useMemo(() => {
    const top3 = speakers.slice(0, 3);
    const hostP = top3.find((s) => s.role === 'host');
    const others = top3.filter((s) => s.role !== 'host');
    if (hostP && others.length === 2) {
      return [others[0], hostP, others[1]];
    }
    return top3;
  }, [speakers]);
  const extraStageSpeakers = useMemo(() => speakers.slice(3, 6), [speakers]);
  const listeners = useMemo(() => ctx.participants.filter((p) => p.role === 'listener'), [ctx.participants]);
  const isHost = ctx.myRole === 'host';
  const canMod = ctx.canModerate;
  const isStage = ctx.myRole !== 'listener';

  const avatarFor = (p: LivePeerInfo) => (p.username ? usernameAvatarUrl(p.username, p.avatarV) : '');
  const micOpen = (userId: string) =>
    userId === ctx.myUserId ? ctx.micState === 'on' : ctx.micMutedPeers[userId] === false;

  const openInvite = async () => {
    setInviteOpen(true);
    setFriendsLoading(true);
    try {
      const res = await fetchPartnerCandidates({ onlyFriends: true });
      setFriends(res.partners.filter((p) => p.isFriend));
    } catch {
      setFriends([]);
    } finally {
      setFriendsLoading(false);
    }
  };

  // §7 room link actions — stable opaque token, host-authorized lifecycle.
  const buildInviteUrl = (token: string) => `${window.location.origin}${window.location.pathname}#/invite/${token}`;
  const ensureShareLink = async () => {
    if (shareToken || shareBusy) return;
    if (!room || !ctx.myIsModerator) return;
    setShareBusy(true);
    try {
      const res = await createRoomInviteLink(room.id, { rotate: false, expiresInDays: 7 });
      setShareToken(res.token);
    } catch {
      setShareToken('');
    } finally {
      setShareBusy(false);
    }
  };
  const rotateShareLink = async () => {
    if (!room || !ctx.myIsModerator || shareBusy) return;
    setShareBusy(true);
    try {
      const res = await createRoomInviteLink(room.id, { rotate: true, expiresInDays: 7 });
      setShareToken(res.token);
      setShareCopied(false);
    } finally {
      setShareBusy(false);
    }
  };
  const revokeShareLink = async () => {
    if (!room || !ctx.myIsModerator || !shareToken || shareBusy) return;
    setShareBusy(true);
    try {
      await revokeRoomInviteLink(room.id, shareToken);
      setShareToken('');
      setShareCopied(false);
    } finally {
      setShareBusy(false);
    }
  };
  const copyShareLink = async () => {
    if (!shareToken) return;
    try {
      await navigator.clipboard.writeText(buildInviteUrl(shareToken));
      setShareCopied(true);
      window.setTimeout(() => setShareCopied(false), 2500);
    } catch {
      // clipboard unavailable — the readable link is shown for manual copy
    }
  };
  const nativeShareLink = async () => {
    if (!shareToken) return;
    const url = buildInviteUrl(shareToken);
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: room?.title || 'DeutschFlow', text: 'انضم إلى غرفتي على DeutschFlow', url });
        return;
      } catch {
        // user dismissed the sheet
      }
    }
    await copyShareLink();
  };
  const openRecordings = async () => {
    setRecordingsOpen(true);
    setRecordingsLoading(true);
    try {
      const res = await fetchRoomRecordings();
      setRecordings(res.recordings);
    } catch {
      setRecordings([]);
    } finally {
      setRecordingsLoading(false);
    }
  };
  const fmtBytes = (n: number) => (n > 1024 * 1024 ? `${(n / (1024 * 1024)).toFixed(1)}MB` : `${Math.max(1, Math.round(n / 1024))}KB`);
  const recElapsedText = ctx.recording
    ? `${String(Math.floor(ctx.recordingElapsed / 60)).padStart(2, '0')}:${String(ctx.recordingElapsed % 60).padStart(2, '0')}`
    : '';
  const myDisplayName = ctx.participants.find((p) => p.userId === ctx.myUserId)?.name || t.you;


  const inviteFriend = async (userId: string) => {
    try {
      await sendPartnerInvitation(userId);
      setInviteStatus((s) => ({ ...s, [userId]: 'sent' }));
    } catch {
      setInviteStatus((s) => ({ ...s, [userId]: 'fail' }));
    }
  };

  const submitVocab = async () => {
    if (!vocabDraft.phrase.trim()) return;
    setVocabBusy(true);
    const ok = await ctx.addVocab(vocabDraft);
    setVocabBusy(false);
    if (ok) {
      setVocabDraft({ phrase: '', meaning: '', article: '', plural: '', example: '' });
      setShowAddVocab(false);
    }
  };

  const handleSaveAllVocab = async () => {
    await ctx.saveAllVocabToDictionary();
    setBulkSavedMsg(true);
    window.setTimeout(() => setBulkSavedMsg(false), 3000);
  };

  const handleSendChat = () => {
    const clean = chatDraft.trim();
    if (!clean) return;
    ctx.sendChat(clean);
    setChatDraft('');
  };

  const handleSaveSettings = async () => {
    setSettingsBusy(true);
    const ok = await ctx.updateRoomSettings(settingsDraft);
    setSettingsBusy(false);
    if (ok) setSettingsOpen(false);
  };

  if (!room) return null;

  const closedReasonText = ctx.closed
    ? ctx.closed.reason === 'removed'
      ? t.removed
      : ctx.closed.reason === 'replaced'
        ? t.replaced
        : ctx.closed.reason === 'hostLeft'
          ? t.hostLeft
          : ctx.closed.reason === 'hostEnded'
            ? t.hostEnded
            : t.ended
    : '';

  const visibleVocab = ctx.vocab.filter((v) =>
    vocabFilter === 'all' ? true : vocabFilter === 'saved' ? Boolean(ctx.dictSaved[v.id]) : !ctx.dictSaved[v.id]
  );

  const renderSpeakerAvatarCard = (p: LivePeerInfo) => {
    const isHostP = p.role === 'host';
    const open = micOpen(p.userId);
    const meSpeaking = p.userId === ctx.myUserId && speakingPulse;
    return (
      <button
        key={p.userId}
        type="button"
        onClick={() => setSelectedPeer(p)}
        className={`group relative flex flex-col items-center text-center transition duration-200 hover:scale-[1.03] ${
          isHostP ? 'w-[108px] sm:w-[120px] -translate-y-2 z-10' : 'w-[88px] sm:w-[98px]'
        }`}
      >
        <div className="relative">
          {/* Active voice pulse aura */}
          <span
            className={`absolute -inset-2 rounded-full transition-opacity duration-200 ${
              meSpeaking || (open && p.userId !== ctx.myUserId)
                ? 'opacity-100 animate-pulse ring-2 ring-[#3EF2DF]/80 shadow-[0_0_24px_rgba(62,242,223,0.45)]'
                : 'opacity-0'
            }`}
          />

          {/* Metallic gold (Host) vs icy cyan (Speaker) frame */}
          <div
            className={`relative rounded-full p-[3px] ${
              isHostP
                ? 'h-[92px] w-[92px] bg-gradient-to-br from-[#FFF4B8] via-[#F3CF68] to-[#B77E14] shadow-[0_0_32px_rgba(243,207,104,0.58)]'
                : 'h-[74px] w-[74px] bg-gradient-to-br from-[#B8FAFF] via-[#3EF2DF] to-[#0C6E85] shadow-[0_0_20px_rgba(62,242,223,0.38)]'
            }`}
          >
            <div className="flex h-full w-full items-center justify-center overflow-hidden rounded-full bg-[#062924]">
              <VideoAvatar
                userId={p.userId}
                name={p.name}
                src={avatarFor(p)}
                fallbackClass="text-xl font-extrabold text-[#F3CF68]"
                isLocal={p.userId === ctx.myUserId}
              />
            </div>

            {/* Dark circular mic status badge (IMG_95e88d9d) */}
            <span
              className={`absolute -bottom-0.5 -end-0.5 grid h-6 w-6 place-items-center rounded-full border-2 border-[#041B18] shadow-md ${
                open ? 'bg-[#072B2E] text-[#3EF2DF]' : 'bg-[#081F29] text-white/75'
              }`}
            >
              {open ? <Mic className="h-3 w-3" /> : <MicOff className="h-3 w-3" />}
            </span>
          </div>

          {isHostP ? (
            <span className="absolute -bottom-2.5 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-gradient-to-r from-[#FCE188] to-[#E5B94F] px-3 py-0.5 text-[10px] font-extrabold text-[#041B18] shadow-[0_4px_12px_rgba(229,185,79,0.5)]">
              {t.host}
            </span>
          ) : p.isModerator ? (
            <span className="absolute -bottom-2 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-[#3EF2DF] px-2 py-0.5 text-[9px] font-extrabold text-[#041B18] shadow">
              <Shield className="me-0.5 inline h-2.5 w-2.5" />
              {t.mod}
            </span>
          ) : null}
        </div>

        <p className="mt-3 max-w-full truncate text-xs font-extrabold text-white drop-shadow">
          {p.name}
          {p.userId === ctx.myUserId ? (
            <span className="ms-1 text-[10px] font-semibold text-white/60">({t.you})</span>
          ) : null}
        </p>
      </button>
    );
  };

  const nativeShareSupported =
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices && typeof navigator.mediaDevices.getDisplayMedia === 'function');

  const isMyScreenShare = Boolean(
    ctx.activeScreenShare && ctx.activeScreenShare.sharerUserId === ctx.myUserId
  );

  const handleShareButtonClick = () => {
    if (isMyScreenShare) {
      presenter.stopPresenting();
      return;
    }
    if (isHost || ctx.screenShareApproved) {
      setShareBoardEditMode(false);
      setSharePickerOpen(true);
      return;
    }
    if (ctx.screenShareLocked) return;
    if (ctx.screenRequestState === 'pending') {
      ctx.cancelScreenShareRequest();
      return;
    }
    ctx.requestScreenShare();
  };

  const handleResyncAudio = async () => {
    setAudioResyncBusy(true);
    setAudioResyncDone(false);
    await ctx.resyncAudio();
    setAudioResyncBusy(false);
    setAudioResyncDone(true);
    window.setTimeout(() => setAudioResyncDone(false), 3000);
  };

  const handleLeavePress = () => {
    if (isHost) {
      setHostExitModalOpen(true);
    } else {
      void ctx.leaveRoom();
    }
  };

  // Reusable Stage + Listeners block
  const renderStage = () => {
    const hasShare = Boolean(ctx.activeScreenShare);
    return (
    <div className="relative flex-1 flex flex-col">
      {/* Zoom-style Live Screen / Presentation Viewport */}
      {ctx.activeScreenShare ? (
        <ScreenShareStage
          lang={lang}
          activeShare={ctx.activeScreenShare}
          isMine={isMyScreenShare}
          isHost={isHost}
          locked={ctx.screenShareLocked}
          remoteStream={ctx.remoteScreenStream}
          localStream={ctx.localScreenStream}
          frame={ctx.screenFrame}
          presenter={presenter}
          onStopMine={() => presenter.stopPresenting()}
          onHostForceStop={() => ctx.hostForceStopScreenShare(ctx.activeScreenShare?.sharerUserId)}
          onHostToggleLock={() => ctx.hostForceStopScreenShare(undefined, !ctx.screenShareLocked)}
          onOpenBoardEditor={() => {
            setShareBoardEditMode(true);
            setSharePickerOpen(true);
          }}
        />
      ) : null}

      {/* Theatrical stage spotlights + 3D golden circular podium (compacted smoothly while presenting) */}
      <div className={`relative mx-auto w-full max-w-lg px-3 overflow-hidden ${hasShare ? 'pt-2 pb-2' : 'pt-1 pb-5'}`}>
        {!hasShare ? (
          <div className="pointer-events-none absolute inset-0" aria-hidden="true">
            {/* Upper theatrical beam lights */}
            <div className="absolute left-[8%] -top-4 h-48 w-16 -rotate-[18deg] bg-gradient-to-b from-[#9AE6FF]/18 via-[#3EF2DF]/6 to-transparent blur-[2px]" />
            <div className="absolute left-[29%] top-2 h-40 w-12 -rotate-[10deg] bg-gradient-to-b from-[#9AE6FF]/16 to-transparent blur-[2px]" />
            <div className="absolute right-[29%] top-2 h-40 w-12 rotate-[10deg] bg-gradient-to-b from-[#9AE6FF]/16 to-transparent blur-[2px]" />
            <div className="absolute right-[8%] -top-4 h-48 w-16 rotate-[18deg] bg-gradient-to-b from-[#9AE6FF]/18 via-[#3EF2DF]/6 to-transparent blur-[2px]" />
            {/* Warm overhead crown beam above Host */}
            <div className="absolute left-1/2 -top-2 h-52 w-44 -translate-x-1/2 bg-gradient-to-b from-[#F3CF68]/20 via-[#E5B94F]/8 to-transparent blur-md" />
            {/* 3D Illuminated Gold Circular Stage Podium */}
            <div className="absolute -bottom-3 left-1/2 h-16 w-[88%] max-w-[340px] -translate-x-1/2 rounded-[50%] bg-[radial-gradient(ellipse_at_center,rgba(243,207,104,0.34),rgba(229,185,79,0.09)_58%,transparent_75%)]" />
            <div className="absolute bottom-1 left-1/2 h-9 w-[86%] max-w-[320px] -translate-x-1/2 rounded-[50%] border border-[#F3CF68]/55 shadow-[0_0_24px_rgba(243,207,104,0.35)]" />
            <div className="absolute bottom-2.5 left-1/2 h-7 w-[64%] max-w-[230px] -translate-x-1/2 rounded-[50%] border-2 border-[#FCE188]/75 bg-gradient-to-b from-[#F3CF68]/25 to-[#8A5A0A]/25 shadow-[0_0_20px_rgba(243,207,104,0.5)]" />
            <div className="absolute bottom-4 left-1/2 h-3.5 w-[58%] max-w-[210px] -translate-x-1/2 rounded-[50%] bg-[#FFF2B0]/25 blur-[1px]" />
          </div>
        ) : null}

        {/* Speakers Stage Arrangement */}
        <div className={`relative flex flex-wrap items-end justify-center gap-3 ${hasShare ? 'pt-1 pb-1 scale-90 origin-center' : 'pt-4 pb-6'}`}>
          {stageRowSpeakers.map(renderSpeakerAvatarCard)}
          {speakers.length === 0 ? (
            <p className="py-10 text-xs font-semibold text-white/50">{t.stage} — …</p>
          ) : null}
        </div>
        {extraStageSpeakers.length > 0 ? (
          <div className="relative -mt-2 mb-3 flex flex-wrap items-center justify-center gap-3">
            {extraStageSpeakers.map(renderSpeakerAvatarCard)}
          </div>
        ) : null}
      </div>

      {/* Audience Listeners section (IMG_95e88d9d) */}
      <div className="mx-3 rounded-2xl bg-[#051B27]/85 border border-white/10 px-4 py-3 backdrop-blur-md">
        <div className="mb-2.5 flex items-center justify-between">
          <p className="text-xs font-extrabold text-white/95">
            {t.listeners} ({listeners.length})
          </p>
          {listeners.length > 5 ? (
            <button
              type="button"
              onClick={() => setShowAllListeners((v) => !v)}
              className="text-[11px] font-bold text-[#F3CF68] hover:underline"
            >
              {showAllListeners ? '−' : `+${listeners.length - 5}`}
            </button>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {(showAllListeners ? listeners : listeners.slice(0, 5)).map((p) => (
            <button
              key={p.userId}
              type="button"
              onClick={() => setSelectedPeer(p)}
              title={p.name}
              className="group relative flex flex-col items-center gap-1"
            >
              <span className="relative h-11 w-11 overflow-hidden rounded-full border-[1.5px] border-white/30 bg-[#064E42] shadow transition group-hover:border-[#E5B94F]">
                <VideoAvatar
                  userId={p.userId}
                  name={p.name}
                  src={avatarFor(p)}
                  fallbackClass="text-xs font-bold text-[#F3CF68]"
                  isLocal={p.userId === ctx.myUserId}
                />
              </span>
              <span className="max-w-[52px] truncate text-[10px] font-medium text-white/75">
                {p.name}
              </span>
            </button>
          ))}
          {!showAllListeners && listeners.length > 5 ? (
            <button
              type="button"
              onClick={() => setShowAllListeners(true)}
              className="mb-4 grid h-11 w-11 place-items-center rounded-full border-[1.5px] border-[#E5B94F]/75 bg-[#06222E] text-xs font-extrabold text-white hover:bg-[#E5B94F]/20"
            >
              +{listeners.length - 5}
            </button>
          ) : null}
          {listeners.length === 0 ? (
            <span className="text-xs font-medium text-white/45">—</span>
          ) : null}
        </div>
      </div>

      {/* Signature Golden Request to Speak Stage (IMG_95e88d9d) OR Active Speaker Step-Down */}
      {!isStage ? (
        <div className="relative px-4 pt-5 pb-3 text-center">
          {room.allowRequests === false ? (
            <p className="py-3 text-xs font-semibold text-white/60">{t.reqDisabled}</p>
          ) : (
            <button
              type="button"
              onClick={() => setReqSheet(true)}
              className="group mx-auto flex flex-col items-center"
            >
              <div className="relative flex items-center gap-5">
                {/* Left turquoise equalizer waves */}
                <span className="flex items-center gap-1.5 h-10" aria-hidden="true">
                  <span className="w-1.5 h-3.5 rounded-full bg-gradient-to-b from-[#3EF2DF]/45 to-[#064E42]" />
                  <span className="w-1.5 h-7 rounded-full bg-gradient-to-b from-[#3EF2DF]/80 to-[#064E42]" />
                  <span className="w-1.5 h-4 rounded-full bg-gradient-to-b from-[#3EF2DF]/60 to-[#064E42]" />
                  <span className="w-1.5 h-10 rounded-full bg-gradient-to-b from-[#5FF8E8] to-[#0B6656]" />
                  <span className="w-1.5 h-6 rounded-full bg-gradient-to-b from-[#3EF2DF]/75 to-[#064E42]" />
                </span>

                {/* Glowing Golden Microphone Orb */}
                <span className="relative grid h-[88px] w-[88px] place-items-center rounded-full bg-[radial-gradient(circle,rgba(243,207,104,0.42),rgba(229,185,79,0.08)_72%)] ring-2 ring-[#FCE188]/85 shadow-[0_0_38px_rgba(243,207,104,0.45)] transition-transform duration-200 group-hover:scale-105 group-active:scale-95">
                  <span className="pointer-events-none absolute -inset-3 rounded-full bg-[radial-gradient(circle,rgba(243,207,104,0.22),transparent_68%)]" />
                  <GoldStudioMicSvg className="relative h-16 w-16 drop-shadow-[0_0_12px_rgba(243,207,104,0.65)]" />
                </span>

                {/* Right turquoise equalizer waves */}
                <span className="flex items-center gap-1.5 h-10" aria-hidden="true">
                  <span className="w-1.5 h-6 rounded-full bg-gradient-to-b from-[#3EF2DF]/75 to-[#064E42]" />
                  <span className="w-1.5 h-10 rounded-full bg-gradient-to-b from-[#5FF8E8] to-[#0B6656]" />
                  <span className="w-1.5 h-4 rounded-full bg-gradient-to-b from-[#3EF2DF]/60 to-[#064E42]" />
                  <span className="w-1.5 h-7 rounded-full bg-gradient-to-b from-[#3EF2DF]/80 to-[#064E42]" />
                  <span className="w-1.5 h-3.5 rounded-full bg-gradient-to-b from-[#3EF2DF]/45 to-[#064E42]" />
                </span>
              </div>

              <span className="mt-3 text-[15px] font-extrabold text-white">{t.tapToSpeak}</span>
              <span className="text-xs font-bold text-[#F3CF68]">{t.joinStage}</span>
              <span className="mt-1 inline-flex items-center gap-1 text-[10px] font-medium text-white/45">
                <Volume2 className="h-3 w-3" /> {t.micClosedHint}
              </span>
            </button>
          )}
        </div>
      ) : (
        <div className="px-4 pt-3.5 pb-2 flex flex-wrap items-center justify-center gap-2 text-center">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#064E42] border border-[#3EF2DF]/35 px-3.5 py-1.5 text-xs font-bold text-[#3EF2DF]">
            <Sparkles className="h-3.5 w-3.5" /> {t.stage} · {speakers.length}
          </span>
          {ctx.myRole === 'speaker' ? (
            <button
              type="button"
              disabled={stepDownBusy}
              onClick={() => {
                setStepDownBusy(true);
                void ctx.stepDownToListener().finally(() => setStepDownBusy(false));
              }}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#E5B94F]/55 bg-[#E5B94F]/12 px-3.5 py-1.5 text-xs font-extrabold text-[#F3CF68] transition hover:bg-[#E5B94F]/22 disabled:opacity-50"
            >
              {stepDownBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Users className="h-3.5 w-3.5" />}
              <span>{t.stepDown}</span>
            </button>
          ) : null}
        </div>
      )}

      {/* Microphone permission error banner with Retry path for authorized speakers */}
      {isStage && ctx.micState === 'error' && ctx.micError ? (
        <div className="mx-3 mb-2 flex items-center justify-between gap-2 rounded-2xl border border-amber-400/50 bg-amber-950/85 px-3.5 py-2.5 text-xs font-semibold text-amber-200">
          <span className="min-w-0">{ctx.micError}</span>
          <button
            type="button"
            onClick={() => void ctx.toggleMic()}
            className="shrink-0 rounded-full bg-[#E5B94F] px-3 py-1 text-[11px] font-extrabold text-[#041B18]"
          >
            {t.retryMic}
          </button>
        </div>
      ) : null}
    </div>
    );
  };

  // Reusable Vocabulary Modal / Drawer (IMG_e65c5fd2)
  const renderVocabCards = (compact = false) => (
    <div className="space-y-3">
      {/* All / New / Saved filter pills */}
      <div className="flex gap-1.5">
        {([
          ['all', t.all],
          ['new', t.new],
          ['saved', t.saved],
        ] as const).map(([v, label]) => (
          <button
            key={v}
            type="button"
            onClick={() => setVocabFilter(v)}
            className={`flex-1 rounded-full py-1.5 text-xs font-extrabold transition ${
              vocabFilter === v
                ? 'bg-gradient-to-r from-[#F3CF68] to-[#E5B94F] text-[#041B18] shadow-sm'
                : 'bg-white/10 text-white/80 hover:bg-white/15'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Add word toggle for Host / Speakers */}
      {isStage ? (
        showAddVocab ? (
          <div className="rounded-2xl bg-white dark:bg-[#062924] p-3 text-[#071C2B] dark:text-white space-y-2">
            <div className="grid grid-cols-2 gap-2">
              <input
                value={vocabDraft.phrase}
                onChange={(e) => setVocabDraft((d) => ({ ...d, phrase: e.target.value }))}
                placeholder={t.phrase}
                className="rounded-xl border border-[#064E42]/15 bg-[#F8F6EF] dark:bg-[#041B18] px-2.5 py-2 text-xs font-semibold"
              />
              <input
                value={vocabDraft.meaning}
                onChange={(e) => setVocabDraft((d) => ({ ...d, meaning: e.target.value }))}
                placeholder={t.meaning}
                className="rounded-xl border border-[#064E42]/15 bg-[#F8F6EF] dark:bg-[#041B18] px-2.5 py-2 text-xs"
              />
              <input
                value={vocabDraft.article}
                onChange={(e) => setVocabDraft((d) => ({ ...d, article: e.target.value }))}
                placeholder={t.article}
                className="rounded-xl border border-[#064E42]/15 bg-[#F8F6EF] dark:bg-[#041B18] px-2.5 py-2 text-xs"
              />
              <input
                value={vocabDraft.plural}
                onChange={(e) => setVocabDraft((d) => ({ ...d, plural: e.target.value }))}
                placeholder={t.plural}
                className="rounded-xl border border-[#064E42]/15 bg-[#F8F6EF] dark:bg-[#041B18] px-2.5 py-2 text-xs"
              />
              <input
                value={vocabDraft.example}
                onChange={(e) => setVocabDraft((d) => ({ ...d, example: e.target.value }))}
                placeholder={t.example}
                className="col-span-2 rounded-xl border border-[#064E42]/15 bg-[#F8F6EF] dark:bg-[#041B18] px-2.5 py-2 text-xs"
              />
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => void submitVocab()}
                disabled={vocabBusy || !vocabDraft.phrase.trim()}
                className="flex-1 rounded-xl bg-[#064E42] py-2 text-xs font-extrabold text-white disabled:opacity-50"
              >
                {vocabBusy ? <Loader2 className="mx-auto h-4 w-4 animate-spin" /> : t.addWord}
              </button>
              <button
                type="button"
                onClick={() => setShowAddVocab(false)}
                className="rounded-xl border border-[#064E42]/20 px-3 py-2 text-xs font-bold text-[#77817E]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setShowAddVocab(true)}
            className="flex w-full items-center justify-center gap-1.5 rounded-2xl border border-[#E5B94F]/45 bg-[#E5B94F]/12 py-2 text-xs font-extrabold text-[#F3CF68] hover:bg-[#E5B94F]/20"
          >
            <Plus className="h-3.5 w-3.5" /> {t.addWord}
          </button>
        )
      ) : null}

      {/* Word Cards matching IMG_e65c5fd2 */}
      <div className={`${compact ? 'max-h-72' : 'max-h-[52vh]'} space-y-2.5 overflow-y-auto pe-1`}>
        {visibleVocab.map((v) => {
          const isSaved = Boolean(ctx.dictSaved[v.id]);
          const artLower = (v.article || '').toLowerCase();
          return (
            <div
              key={v.id}
              className="flex items-center gap-3 rounded-2xl bg-white dark:bg-[#062924] border border-[#064E42]/10 p-2.5 text-start shadow-sm"
            >
              <div
                className={`grid h-14 w-14 shrink-0 place-items-center rounded-xl bg-gradient-to-br ${
                  ARTICLE_ARTWORK_BG[artLower] || 'from-[#064E42] to-[#071C2B] text-[#F3CF68]'
                }`}
              >
                <span className="text-base font-extrabold">
                  {v.article ? v.article : initials(v.phrase)}
                </span>
              </div>

              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-extrabold text-[#071C2B] dark:text-white">
                  {v.article ? (
                    <span className={`me-1 rounded px-1.5 py-0.5 text-[10px] font-bold ${ARTICLE_BADGE[artLower] || 'bg-[#E5B94F]/15 text-[#8A6A14]'}`}>
                      {v.article}
                    </span>
                  ) : null}
                  {v.phrase}{' '}
                  {genderHint(v.article) ? (
                    <span className="text-xs font-semibold text-[#77817E]">{genderHint(v.article)}</span>
                  ) : null}
                  {v.plural ? <span className="ms-1 text-[11px] font-medium text-[#77817E]">· {v.plural}</span> : null}
                </p>
                {v.meaning ? (
                  <p className="truncate text-xs font-medium text-[#77817E] dark:text-[#A9C9C3]">{v.meaning}</p>
                ) : null}
                {v.example ? (
                  <p className="truncate text-[10px] italic text-[#77817E]/80 dark:text-[#A9C9C3]/80">“{v.example}”</p>
                ) : null}
                {v.creator ? (
                  <p className="mt-0.5 text-[10px] font-semibold text-[#064E42]/70 dark:text-[#3EF2DF]/70">
                    {v.creator}
                  </p>
                ) : null}
              </div>

              <button
                type="button"
                onClick={() => void ctx.saveVocabToDictionary(v)}
                disabled={isSaved}
                aria-label={isSaved ? t.savedDict : t.saveDict}
                className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl transition ${
                  isSaved
                    ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                    : 'bg-[#F8F6EF] text-[#064E42] hover:bg-[#064E42] hover:text-white dark:bg-[#041B18] dark:text-[#F3CF68]'
                }`}
              >
                <Bookmark className={`h-4 w-4 ${isSaved ? 'fill-current' : ''}`} />
              </button>
            </div>
          );
        })}

        {visibleVocab.length === 0 ? (
          <p className="rounded-2xl bg-white/10 px-4 py-4 text-center text-xs font-semibold text-white/70">
            {t.emptyVocab}
          </p>
        ) : null}
      </div>

      {/* Prominent Smart Dictionary bulk CTA (IMG_e65c5fd2 bottom bar) */}
      {ctx.vocab.length > 0 ? (
        <button
          type="button"
          onClick={() => void handleSaveAllVocab()}
          className="flex w-full items-center justify-between gap-2 rounded-2xl bg-[#E4F4EB] dark:bg-[#064E42] px-4 py-3 text-xs font-extrabold text-[#064E42] dark:text-white shadow-sm transition hover:brightness-95"
        >
          <span className="flex items-center gap-2.5">
            <span className="grid h-7 w-7 place-items-center rounded-full bg-[#064E42] text-white dark:bg-[#3EF2DF] dark:text-[#041B18]">
              <Check className="h-4 w-4" />
            </span>
            <span>{bulkSavedMsg ? t.savedAllDone : t.saveAllDict}</span>
          </span>
          <ArrowRight className="h-4 w-4 rtl:-scale-x-100" />
        </button>
      ) : null}
    </div>
  );

  // Reusable Speaking Queue List
  const renderQueuePanel = () => (
    <div className="space-y-2.5">
      {ctx.queue.length === 0 ? (
        <p className="py-6 text-center text-xs font-semibold text-white/55">{t.queueEmpty}</p>
      ) : (
        ctx.queue.map((q) => (
          <div
            key={q.id}
            className="flex items-center gap-2.5 rounded-2xl bg-white/8 border border-white/10 p-2.5"
          >
            <span className="grid h-9 w-9 shrink-0 place-items-center overflow-hidden rounded-full bg-[#064E42]">
              <RoomAvatar src={q.username ? usernameAvatarUrl(q.username) : ''} name={q.name} />
            </span>
            <div className="min-w-0 flex-1 text-start">
              <div className="flex items-center gap-1.5">
                <span className="truncate text-xs font-extrabold text-white">{q.name}</span>
                {q.germanLevel ? (
                  <span className="rounded bg-[#E5B94F]/20 px-1.5 py-0.5 text-[9px] font-extrabold text-[#F3CF68]">
                    {q.germanLevel}
                  </span>
                ) : null}
              </div>
              {q.note ? (
                <p className="truncate text-[10px] italic text-white/65">“{q.note}”</p>
              ) : null}
            </div>
            <div className="flex gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => void ctx.decideRequest(q.id, 'approved')}
                className="rounded-xl bg-gradient-to-r from-[#F3CF68] to-[#E5B94F] px-2.5 py-1.5 text-[11px] font-extrabold text-[#041B18]"
              >
                {t.approve}
              </button>
              <button
                type="button"
                onClick={() => void ctx.decideRequest(q.id, 'declined')}
                className="rounded-xl border border-white/20 bg-white/5 px-2.5 py-1.5 text-[11px] font-bold text-white/80"
              >
                {t.decline}
              </button>
            </div>
          </div>
        ))
      )}
    </div>
  );

  return (
    <div
      className="relative select-none"
      onClickCapture={() => {
        if (ctx.audioBlocked) void ctx.enableAudioPlayback();
      }}
    >
      {/* Desktop 2-column vs Mobile single immersive column */}
      <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_360px] lg:gap-4">
        {/* ======== MAIN IMMERSIVE AUDIO STAGE CARD ======== */}
        <div className="relative flex flex-col overflow-hidden rounded-[28px] bg-gradient-to-b from-[#071C2B] via-[#032F2A] to-[#041B18] text-white shadow-2xl border border-[#3EF2DF]/15 min-h-[560px]">
          {/* Stage ambient radial glows */}
          <div className="pointer-events-none absolute inset-0" aria-hidden="true">
            <div className="absolute -top-20 left-1/2 h-64 w-[125%] -translate-x-1/2 bg-[radial-gradient(ellipse_at_center,rgba(229,185,79,0.16),transparent_62%)]" />
            <div className="absolute -bottom-24 left-1/2 h-64 w-[120%] -translate-x-1/2 bg-[radial-gradient(ellipse_at_center,rgba(62,242,223,0.08),transparent_65%)]" />
          </div>

          {/* ---- Compact Live Header (IMG_95e88d9d) ---- */}
          <div className="relative z-10 flex items-center justify-between gap-2 px-4 pt-4">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => ctx.setRoomViewOpen(false)}
                className="grid h-8 w-8 place-items-center rounded-full bg-white/8 text-white/80 hover:bg-white/15"
                aria-label={t.lobby}
                title={t.lobby}
              >
                <ChevronDown className="h-4 w-4" />
              </button>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#083029] border border-[#3EF2DF]/25 px-3 py-1 text-xs font-extrabold">
                <span className="h-2 w-2 rounded-full bg-[#34D399] shadow-[0_0_8px_#34D399] animate-pulse" /> {t.live}
              </span>
              {ctx.recording?.active ? (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-red-600/90 px-2.5 py-1 text-[11px] font-bold text-white">
                  <Circle className="h-2.5 w-2.5 fill-white animate-pulse" /> {t.recIndicator} {recElapsedText}
                </span>
              ) : null}
            </div>

            <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 border border-white/10 px-3 py-1 text-xs font-bold text-white/95">
              <Users className="h-3.5 w-3.5 text-white/75" /> {ctx.participants.length}
            </span>

            <div className="flex items-center gap-1.5">
              {/* HD Audio Resync trigger (all participants) */}
              <button
                type="button"
                onClick={() => setAudioSheetOpen(true)}
                className="inline-flex h-8 items-center gap-1 rounded-full bg-[#083029] border border-[#3EF2DF]/25 px-2.5 text-[10px] font-extrabold text-[#3EF2DF] hover:bg-[#0B453B]"
                title={t.audioResyncTitle}
              >
                <Volume2 className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">{t.audioHdBtn}</span>
              </button>

              {/* Share Screen button (Host direct; Non-Host request -> approve -> share) */}
              <button
                type="button"
                onClick={handleShareButtonClick}
                disabled={!isHost && ctx.screenShareLocked && !isMyScreenShare}
                title={
                  isMyScreenShare
                    ? t.forceStopShare
                    : ctx.screenShareLocked && !isHost
                      ? t.shareLocked
                      : ctx.screenRequestState === 'pending'
                        ? t.sharePending
                        : ctx.screenShareApproved && !isHost
                          ? t.shareStartNow
                          : t.shareBtn
                }
                className={`inline-flex h-8 items-center gap-1 rounded-full px-2.5 text-[10px] font-extrabold transition ${
                  isMyScreenShare
                    ? 'bg-red-600 text-white shadow'
                    : ctx.screenRequestState === 'pending'
                      ? 'bg-amber-400/20 border border-amber-400/60 text-amber-200 animate-pulse'
                      : ctx.screenShareApproved && !isHost
                        ? 'bg-gradient-to-r from-[#3EF2DF] to-[#23C2B2] text-[#041B18] shadow'
                        : ctx.screenShareLocked && !isHost
                          ? 'bg-white/5 text-white/40 cursor-not-allowed'
                          : 'bg-white/10 text-white/90 hover:bg-white/20'
                }`}
              >
                {ctx.screenShareLocked && !isHost && !isMyScreenShare ? (
                  <Lock className="h-3.5 w-3.5" />
                ) : (
                  <MonitorUp className="h-3.5 w-3.5" />
                )}
                <span className="hidden sm:inline">
                  {isMyScreenShare
                    ? t.forceStopShare
                    : ctx.screenRequestState === 'pending'
                      ? t.reqCancel
                      : ctx.screenShareApproved && !isHost
                        ? t.shareStartNow
                        : t.shareBtn}
                </span>
              </button>

              {canMod ? (
                <>
                  <button
                    type="button"
                    onClick={() => setQueueModalOpen(true)}
                    className="relative grid h-8 w-8 place-items-center rounded-full bg-white/10 text-[#F3CF68] hover:bg-white/20 lg:hidden"
                    aria-label={t.queueTitle}
                  >
                    <Hand className="h-4 w-4" />
                    {ctx.queue.length > 0 ? (
                      <span className="absolute -end-0.5 -top-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-red-600 px-1 text-[9px] font-extrabold text-white">
                        {ctx.queue.length}
                      </span>
                    ) : null}
                  </button>
                  <button
                    type="button"
                    onClick={() => setSettingsOpen(true)}
                    className="grid h-8 w-8 place-items-center rounded-full bg-white/10 text-white/85 hover:bg-white/20"
                    aria-label={t.settingsTitle}
                  >
                    <Settings2 className="h-4 w-4" />
                  </button>
                </>
              ) : null}
              <button
                type="button"
                onClick={handleLeavePress}
                className="grid h-8 w-8 place-items-center rounded-full text-white/90 hover:bg-red-600/80"
                aria-label={t.leave}
              >
                <X className="h-5 w-5" />
              </button>
            </div>
          </div>

          {/* Room title / Subtitle (IMG_95e88d9d) */}
          <div className="relative z-10 px-4 pt-2 pb-1 text-center lg:px-6 lg:pt-3">
            <div className="lg:mx-auto lg:max-w-lg lg:rounded-2xl lg:bg-gradient-to-r lg:from-[#064E42] lg:via-[#085A4D] lg:to-[#0A3142] lg:border lg:border-white/15 lg:px-5 lg:py-3.5 lg:text-start">
              <h2 className="truncate text-[19px] font-extrabold tracking-tight text-white">{room.title}</h2>
              <p className="mt-0.5 truncate text-xs font-semibold text-white/75 lg:text-[#F3CF68]">
                {room.topic || t.groupChat} · {room.cefr}
                {room.durationMinutes ? ` · ${room.durationMinutes} ${t.min}` : ''}
              </p>
            </div>
          </div>

          {/* Host Real-Time Screen Share Request Notifications */}
          {isHost && ctx.screenRequests.length > 0 ? (
            <div className="relative z-20 mx-3 mt-2 space-y-1.5">
              {ctx.screenRequests.map((req) => (
                <div
                  key={req.userId}
                  className="flex items-center justify-between gap-2 rounded-2xl border border-[#3EF2DF]/50 bg-[#062E37]/95 px-3.5 py-2 shadow-lg"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-[#3EF2DF]/20 text-[#3EF2DF]">
                      <MonitorUp className="h-4 w-4" />
                    </span>
                    <p className="truncate text-xs font-bold text-white">
                      <strong className="text-[#F3CF68]">{req.name}</strong> {t.shareReqTitle}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => ctx.decideScreenShare(req.userId, 'approved')}
                      className="rounded-full bg-gradient-to-r from-[#F3CF68] to-[#E5B94F] px-3 py-1 text-[11px] font-extrabold text-[#041B18]"
                    >
                      {t.approve}
                    </button>
                    <button
                      type="button"
                      onClick={() => ctx.decideScreenShare(req.userId, 'declined')}
                      className="rounded-full border border-white/25 bg-white/10 px-2.5 py-1 text-[11px] font-bold text-white/85"
                    >
                      {t.decline}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          ) : null}

          {/* Non-host Screen Share Request Pending / Approved / Toast Banner */}
          {!isHost && ctx.screenRequestState === 'pending' ? (
            <div className="relative z-20 mx-3 mt-2 flex items-center justify-between gap-2 rounded-2xl border border-amber-400/45 bg-amber-950/75 px-3.5 py-2 text-xs font-bold text-amber-200">
              <span className="flex items-center gap-2 truncate">
                <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
                <span className="truncate">{t.sharePending}</span>
              </span>
              <button
                type="button"
                onClick={ctx.cancelScreenShareRequest}
                className="shrink-0 rounded-full border border-amber-300/45 px-2.5 py-0.5 text-[10px] font-extrabold text-white"
              >
                {t.reqCancel}
              </button>
            </div>
          ) : null}

          {ctx.screenPermissionToast ? (
            <div
              className={`relative z-20 mx-3 mt-2 flex items-center justify-between gap-2 rounded-2xl border px-3.5 py-2 text-xs font-bold shadow-lg ${
                ctx.screenPermissionToast.kind === 'approved'
                  ? 'border-[#3EF2DF]/55 bg-[#063A35]/95 text-[#3EF2DF]'
                  : 'border-amber-400/50 bg-[#2A190C]/95 text-amber-200'
              }`}
            >
              <span className="truncate">
                {ctx.screenPermissionToast.kind === 'approved'
                  ? t.shareApprovedToast
                  : ctx.screenPermissionToast.kind === 'declined'
                    ? t.shareDeclinedToast
                    : ctx.screenPermissionToast.kind === 'locked'
                      ? t.shareLockedToast
                      : t.shareStoppedToast}
              </span>
              <div className="flex shrink-0 items-center gap-1.5">
                {ctx.screenPermissionToast.kind === 'approved' ? (
                  <button
                    type="button"
                    onClick={() => {
                      ctx.clearScreenPermissionToast();
                      setShareBoardEditMode(false);
                      setSharePickerOpen(true);
                    }}
                    className="rounded-full bg-gradient-to-r from-[#F3CF68] to-[#E5B94F] px-3 py-1 text-[11px] font-extrabold text-[#041B18]"
                  >
                    {t.shareStartNow}
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={ctx.clearScreenPermissionToast}
                  className="grid h-6 w-6 place-items-center rounded-full bg-white/10 text-white/80"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ) : null}

          {/* Autoplay unblock CTA if mobile browser blocked audio */}
          {ctx.audioBlocked ? (
            <button
              type="button"
              onClick={() => void ctx.enableAudioPlayback()}
              className="relative z-20 mx-4 mt-2 flex items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-[#F3CF68] to-[#E5B94F] px-4 py-2 text-xs font-extrabold text-[#041B18] shadow-lg animate-pulse"
            >
              <Volume2 className="h-4 w-4" />
              <span>{t.enableAudio}</span>
            </button>
          ) : null}

          {/* Host/Speakers Stage + Listeners Grid + Golden Request Mic */}
          {renderStage()}

          {/* Inline Chat Preview + Quick Input (mobile matching IMG_95e88d9d) */}
          <div className="relative z-10 px-4 pt-1 pb-2 lg:hidden">
            {ctx.chat.length > 0 ? (
              (() => {
                const lastMsg = ctx.chat[ctx.chat.length - 1];
                const formattedAt = new Date(lastMsg.at).toLocaleTimeString(
                  lang === 'ar' ? 'ar' : lang === 'de' ? 'de-DE' : 'en-US',
                  { hour: 'numeric', minute: '2-digit' }
                );
                return (
                  <button
                    type="button"
                    onClick={() => setMobileChatOpen(true)}
                    className="mb-2.5 flex w-full items-center gap-2.5 px-1 py-1 text-start"
                  >
                    <span className="h-9 w-9 shrink-0 overflow-hidden rounded-full border border-white/20 bg-[#064E42]">
                      <RoomAvatar
                        src={lastMsg.username ? usernameAvatarUrl(lastMsg.username) : ''}
                        name={lastMsg.name}
                        fallbackClass="text-[11px] font-bold text-[#F3CF68]"
                      />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-2 text-xs">
                        <strong className="truncate font-extrabold text-white">{lastMsg.name}</strong>
                        <span className="shrink-0 text-[11px] font-medium text-white/45">{formattedAt}</span>
                      </span>
                      <span className="block truncate text-xs text-white/90">{lastMsg.text}</span>
                    </span>
                  </button>
                );
              })()
            ) : null}

            <div className="flex items-center gap-2.5 rounded-full border border-white/15 bg-[#061A26]/90 px-3.5 py-1.5">
              <MessageSquare className="h-4 w-4 shrink-0 text-white/60" />
              <input
                value={chatDraft}
                onChange={(e) => setChatDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleSendChat();
                }}
                placeholder={t.chatPlaceholder}
                maxLength={500}
                className="min-w-0 flex-1 bg-transparent text-xs text-white placeholder:text-white/45 focus:outline-none"
              />
              <button
                type="button"
                onClick={handleSendChat}
                className="grid h-8 w-8 shrink-0 place-items-center rounded-full border border-white/15 bg-[#0A2532] text-white hover:bg-[#3EF2DF] hover:text-[#041B18]"
                aria-label={t.send}
              >
                <Send className="h-3.5 w-3.5 rtl:-scale-x-100" />
              </button>
            </div>
          </div>

          {/* Bottom Control Dock (IMG_2cb39fb6 mobile + IMG_ccf51fbd desktop) */}
          <div className="relative z-10 mx-3 mb-3 mt-1 flex items-center justify-around gap-2 rounded-3xl border border-white/10 bg-[#071C2B]/90 px-3 py-2.5 backdrop-blur-md">
            {/* CRITICAL SECURITY: Listeners NEVER see active mic publish controls */}
            {isStage ? (
              <button
                type="button"
                onClick={() => void ctx.toggleMic()}
                className="flex flex-col items-center gap-1"
                title={ctx.micState === 'on' ? t.micOn : t.micOff}
              >
                <span
                  className={`grid h-11 w-11 place-items-center rounded-full transition ${
                    ctx.micState === 'on'
                      ? 'bg-[#064E42] text-[#3EF2DF] ring-2 ring-[#3EF2DF]/50'
                      : 'bg-white/10 text-white'
                  }`}
                >
                  {ctx.micState === 'on' ? <Mic className="h-5 w-5" /> : <MicOff className="h-5 w-5" />}
                </span>
                <span className="text-[10px] font-bold text-white/80">
                  {ctx.micState === 'on' ? t.micOn : t.micOff}
                </span>
              </button>
            ) : null}

            {/* §3 CAMERA — real publication beside the microphone (§8) */}
            <button
              type="button"
              onClick={() => void ctx.toggleCamera()}
              className="flex flex-col items-center gap-1"
              title={ctx.cameraOn ? t.camOn : t.camOff}
            >
              <span
                className={`grid h-11 w-11 place-items-center rounded-full transition ${
                  ctx.cameraOn
                    ? 'bg-[#064E42] text-[#3EF2DF] ring-2 ring-[#3EF2DF]/50'
                    : 'bg-white/10 text-white hover:bg-white/15'
                }`}
              >
                {ctx.cameraOn ? <Video className="h-5 w-5" /> : <VideoOff className="h-5 w-5" />}
              </span>
              <span className="text-[10px] font-bold text-white/80">
                {ctx.cameraOn ? t.camOn : t.camOff}
              </span>
            </button>

            {/* §6 RECORDING — moderator-authorized, consent-gated */}
            {ctx.myIsModerator && !ctx.recording?.active ? (
              <button type="button" onClick={ctx.startRecording} className="flex flex-col items-center gap-1" title={t.recStart}>
                <span className="grid h-11 w-11 place-items-center rounded-full bg-white/10 text-white hover:bg-white/15">
                  <Circle className="h-5 w-5" />
                </span>
                <span className="text-[10px] font-bold text-white/80">{t.recStart}</span>
              </button>
            ) : null}
            {ctx.recording?.active ? (
              <div className="flex items-center gap-1.5">
                <button type="button" onClick={ctx.recording.paused ? ctx.resumeRecording : ctx.pauseRecording}
                  className="flex flex-col items-center gap-1" title={ctx.recording.paused ? t.recResume : t.recPause}>
                  <span className="grid h-11 w-11 place-items-center rounded-full bg-red-600/90 text-white animate-pulse">
                    {ctx.recording.paused ? <Play className="h-5 w-5" /> : <Pause className="h-5 w-5" />}
                  </span>
                  <span className="text-[10px] font-bold text-white/80">{ctx.recording.paused ? t.recResume : recElapsedText}</span>
                </button>
                <button type="button" onClick={() => void ctx.stopRecording()} disabled={ctx.recordingBusy}
                  className="flex flex-col items-center gap-1" title={t.recStop}>
                  <span className="grid h-11 w-11 place-items-center rounded-full bg-red-700 text-white">
                    <Square className="h-4.5 w-4.5" />
                  </span>
                  <span className="text-[10px] font-bold text-white/80">{t.recStop}</span>
                </button>
              </div>
            ) : null}

            <button
              type="button"
              onClick={() => setMobileChatOpen((v) => !v)}
              className="relative flex flex-col items-center gap-1 lg:hidden"
            >
              <span
                className={`grid h-11 w-11 place-items-center rounded-full ${
                  mobileChatOpen ? 'bg-[#064E42] text-[#3EF2DF]' : 'bg-white/10 text-white/85'
                }`}
              >
                <MessageSquare className="h-5 w-5" />
              </span>
              {ctx.unreadChatCount > 0 ? (
                <span className="absolute end-0 top-0 grid h-4 min-w-4 place-items-center rounded-full bg-[#E5B94F] px-1 text-[9px] font-extrabold text-[#041B18]">
                  {ctx.unreadChatCount > 9 ? '9+' : ctx.unreadChatCount}
                </span>
              ) : null}
              <span className="text-[10px] font-bold text-white/80">{t.chat}</span>
            </button>

            <button
              type="button"
              onClick={() => void openInvite()}
              className="flex flex-col items-center gap-1"
            >
              <span className="grid h-11 w-11 place-items-center rounded-full bg-white/10 text-white/85 hover:bg-white/15">
                <Users className="h-5 w-5" />
              </span>
              <span className="text-[10px] font-bold text-white/80">{t.invite}</span>
            </button>

            <button
              type="button"
              onClick={() => setVocabModalOpen(true)}
              className="flex flex-col items-center gap-1 lg:hidden"
            >
              <span className="relative grid h-11 w-11 place-items-center rounded-full bg-white/10 text-[#F3CF68]">
                <BookOpen className="h-5 w-5" />
                {ctx.vocab.length > 0 ? (
                  <span className="absolute -end-0.5 -top-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-[#3EF2DF] px-1 text-[9px] font-extrabold text-[#041B18]">
                    {ctx.vocab.length}
                  </span>
                ) : null}
              </span>
              <span className="text-[10px] font-bold text-white/80">{t.vocab}</span>
            </button>

            <button
              type="button"
              onClick={handleLeavePress}
              className="flex flex-col items-center gap-1"
              title={t.leave}
            >
              <span className="grid h-11 w-11 place-items-center rounded-full bg-red-600 text-white shadow-md hover:bg-red-700">
                <PhoneOff className="h-5 w-5" />
              </span>
              <span className="text-[10px] font-bold text-red-400">{t.leave}</span>
            </button>
          </div>

          {/* ======== STATE 2 PENDING OVERLAY (IMG_9695a272) ======== */}
          {!isStage && ctx.requestState === 'pending' ? (
            <div className="absolute inset-0 z-30 flex items-center justify-center bg-[#04181D]/78 px-5 backdrop-blur-md">
              <div className="relative mt-14 w-full max-w-[310px] rounded-[28px] border border-white/15 bg-gradient-to-b from-[#07262F]/95 via-[#061D26]/95 to-[#05161F]/95 px-6 pb-6 pt-16 text-center shadow-[0_26px_70px_rgba(0,0,0,0.65)]">
                {/* Floating Golden Studio Mic on Illuminated Pedestal straddling card top */}
                <div className="pointer-events-none absolute -top-[78px] left-1/2 flex -translate-x-1/2 flex-col items-center">
                  <span className="absolute top-2 h-28 w-28 rounded-full bg-[radial-gradient(circle,rgba(243,207,104,0.38),transparent_68%)]" />
                  <GoldStudioMicSvg className="relative z-10 h-28 w-28 drop-shadow-[0_0_18px_rgba(243,207,104,0.65)]" />
                  <span className="-mt-4 h-5 w-36 rounded-[50%] border-2 border-[#FCE188]/85 bg-[radial-gradient(ellipse_at_center,rgba(243,207,104,0.35),transparent_70%)] shadow-[0_0_20px_rgba(243,207,104,0.6)]" />
                </div>

                <p className="text-[19px] font-extrabold text-white">{t.reqPending}</p>
                <p className="mt-2 text-xs leading-relaxed text-white/75">{t.reqPendingSub}</p>
                <Loader2 className="mx-auto my-5 h-7 w-7 animate-spin text-[#3EF2DF]" />
                <button
                  type="button"
                  onClick={() => {
                    void ctx.cancelRequest();
                    setReqSheet(false);
                  }}
                  className="w-full rounded-full border-[1.5px] border-[#E5B94F] py-2.5 text-sm font-extrabold text-white transition hover:bg-[#E5B94F]/15"
                >
                  {t.reqCancel}
                </button>
              </div>
            </div>
          ) : null}

          {/* ======== INCOMING HOST STAGE INVITATION PROMPT (Accept / Decline) ======== */}
          {!isStage && ctx.incomingStageInvite ? (
            <div className="absolute inset-0 z-[35] flex items-center justify-center bg-[#04181D]/82 px-5 backdrop-blur-md">
              <div className="relative mt-12 w-full max-w-[320px] rounded-[28px] border border-[#E5B94F]/55 bg-gradient-to-b from-[#07292E]/95 to-[#061822]/95 px-6 pb-6 pt-14 text-center shadow-[0_24px_65px_rgba(0,0,0,0.7)]">
                <div className="pointer-events-none absolute -top-[68px] left-1/2 flex -translate-x-1/2 flex-col items-center">
                  <span className="absolute top-2 h-24 w-24 rounded-full bg-[radial-gradient(circle,rgba(243,207,104,0.45),transparent_70%)] animate-pulse" />
                  <GoldStudioMicSvg className="relative z-10 h-24 w-24 drop-shadow-[0_0_16px_rgba(243,207,104,0.75)]" />
                </div>
                <p className="text-lg font-extrabold text-[#F3CF68]">{t.stageInviteTitle}</p>
                <p className="mt-2 text-xs leading-relaxed text-white/85">
                  <strong className="text-white">{ctx.incomingStageInvite.byName}</strong> {t.stageInviteSub}
                </p>
                <div className="mt-5 space-y-2.5">
                  <button
                    type="button"
                    disabled={stageInviteBusy}
                    onClick={() => {
                      setStageInviteBusy(true);
                      void ctx.respondStageInvite('accepted').finally(() => setStageInviteBusy(false));
                    }}
                    className="flex w-full items-center justify-center gap-2 rounded-full bg-gradient-to-r from-[#F9DD7B] to-[#E5B94F] py-2.5 text-sm font-extrabold text-[#041B18] shadow-lg disabled:opacity-50"
                  >
                    {stageInviteBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Mic className="h-4 w-4" />}
                    <span>{t.stageInviteAccept}</span>
                  </button>
                  <button
                    type="button"
                    disabled={stageInviteBusy}
                    onClick={() => {
                      setStageInviteBusy(true);
                      void ctx.respondStageInvite('declined').finally(() => setStageInviteBusy(false));
                    }}
                    className="w-full rounded-full border border-white/25 bg-white/5 py-2.5 text-xs font-bold text-white/85 hover:bg-white/10 disabled:opacity-50"
                  >
                    {t.stageInviteDecline}
                  </button>
                </div>
              </div>
            </div>
          ) : null}

          {/* State 4 Stage Welcome Transition */}
          {ctx.stageWelcome ? (
            <div className="absolute inset-0 z-30 grid place-items-center bg-[#041B18]/85 backdrop-blur-sm">
              <div className="flex flex-col items-center gap-3 px-8 text-center">
                <span className="grid h-20 w-20 place-items-center rounded-full bg-gradient-to-br from-[#F3CF68] to-[#C8962E] shadow-[0_0_50px_rgba(229,185,79,0.65)]">
                  <Mic className="h-9 w-9 text-[#041B18]" />
                </span>
                <p className="text-lg font-extrabold text-[#F3CF68]">{t.stageWelcome}</p>
              </div>
            </div>
          ) : null}

          {/* Polite Decline / Stage Invite / Peer / Mute Toasts */}
          {ctx.stageInviteSentToast ? (
            <div className="absolute inset-x-4 top-16 z-30 rounded-2xl border border-[#3EF2DF]/45 bg-[#062924]/95 px-4 py-2.5 text-center text-xs font-semibold text-[#3EF2DF] shadow-lg">
              {t.stageInviteSent} ({ctx.stageInviteSentToast.trim()}) ✓
            </div>
          ) : null}
          {ctx.stageInviteResultToast ? (
            <div className="absolute inset-x-4 top-16 z-30 rounded-2xl border border-[#E5B94F]/45 bg-[#062924]/95 px-4 py-2.5 text-center text-xs font-semibold text-white shadow-lg">
              <strong className="text-[#F3CF68]">{ctx.stageInviteResultToast.name}</strong>{' '}
              {ctx.stageInviteResultToast.decision === 'accepted' ? t.stageInviteAccepted : t.stageInviteDeclined}
            </div>
          ) : null}
          {ctx.declineToast ? (
            <div className="absolute inset-x-4 top-16 z-30 rounded-2xl border border-[#E5B94F]/40 bg-[#062924]/95 px-4 py-2.5 text-center text-xs font-semibold text-white/90 shadow-lg">
              {t.declinedToast}
            </div>
          ) : null}
          {ctx.peerFailToast ? (
            <div className="absolute inset-x-4 top-16 z-30 rounded-2xl border border-amber-300/40 bg-amber-950/95 px-4 py-2.5 text-center text-xs font-semibold text-amber-200 shadow-lg">
              {t.peerFail}
            </div>
          ) : null}
          {ctx.muteReqToast ? (
            <div className="absolute inset-x-4 top-16 z-30 rounded-2xl border border-[#E5B94F]/50 bg-[#231D08]/95 px-4 py-2.5 text-center text-xs font-semibold text-[#F3CF68] shadow-lg">
              {t.muteReq} — {ctx.muteReqToast}
            </div>
          ) : null}

          {ctx.connState === 'connecting' && !ctx.closed ? (
            <div className="absolute inset-0 z-30 grid place-items-center bg-[#041B18]/85">
              <div className="flex flex-col items-center gap-3">
                <Loader2 className="h-8 w-8 animate-spin text-[#F3CF68]" />
                <p className="text-sm font-bold text-white/85">{t.connecting}</p>
              </div>
            </div>
          ) : null}

          {ctx.closed ? (
            <div className="absolute inset-0 z-40 grid place-items-center bg-[#041B18]/95">
              <div className="flex flex-col items-center gap-4 px-8 text-center">
                <ShieldAlert className="h-10 w-10 text-[#F3CF68]" />
                <p className="text-sm font-bold text-white">{closedReasonText || t.closedTitle}</p>
                <button
                  type="button"
                  onClick={ctx.dismissClosed}
                  className="rounded-full bg-gradient-to-r from-[#F3CF68] to-[#E5B94F] px-6 py-2.5 text-sm font-extrabold text-[#041B18]"
                >
                  {t.close}
                </button>
              </div>
            </div>
          ) : null}
        </div>

        {/* ======== DESKTOP PERSISTENT SIDEBAR (IMG_ccf51fbd.jpg) ======== */}
        <aside className="hidden lg:flex lg:flex-col rounded-[28px] bg-[#071C2B] text-white border border-[#3EF2DF]/15 shadow-2xl overflow-hidden h-[620px]">
          {/* Sidebar tabs */}
          <div className="flex items-center gap-1 border-b border-white/10 p-3">
            <button
              type="button"
              onClick={() => setDesktopTab('chat')}
              className={`flex-1 rounded-full py-1.5 text-xs font-extrabold transition ${
                desktopTab === 'chat' ? 'bg-[#064E42] text-[#3EF2DF]' : 'text-white/65 hover:text-white'
              }`}
            >
              {t.chat}
            </button>
            <button
              type="button"
              onClick={() => setDesktopTab('vocab')}
              className={`flex-1 rounded-full py-1.5 text-xs font-extrabold transition ${
                desktopTab === 'vocab' ? 'bg-[#064E42] text-[#F3CF68]' : 'text-white/65 hover:text-white'
              }`}
            >
              {t.vocab} ({ctx.vocab.length})
            </button>
            {canMod ? (
              <button
                type="button"
                onClick={() => setDesktopTab('queue')}
                className={`relative flex-1 rounded-full py-1.5 text-xs font-extrabold transition ${
                  desktopTab === 'queue' ? 'bg-[#E5B94F] text-[#041B18]' : 'text-white/65 hover:text-white'
                }`}
              >
                {t.queueTitle}
                {ctx.queue.length > 0 ? ` (${ctx.queue.length})` : ''}
              </button>
            ) : null}
          </div>

          <div className="flex-1 overflow-y-auto p-3.5">
            {desktopTab === 'chat' ? (
              <div className="space-y-3">
                {ctx.chat.map((m, i) => (
                  <div key={`${m.at}-${i}`} className="flex items-start gap-2.5">
                    <span className="h-8 w-8 shrink-0 overflow-hidden rounded-full bg-[#064E42]">
                      <RoomAvatar
                        src={m.username ? usernameAvatarUrl(m.username) : ''}
                        name={m.name}
                        fallbackClass="text-[11px] font-bold text-[#F3CF68]"
                      />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-[11px] font-bold text-[#F3CF68]">
                        {m.name}
                        <span className="ms-1.5 text-[10px] font-normal text-white/45">
                          {new Date(m.at).toLocaleTimeString(lang === 'ar' ? 'ar' : lang === 'de' ? 'de-DE' : 'en-GB', {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </p>
                      <p className="mt-0.5 break-words text-xs leading-relaxed text-white/90">{m.text}</p>
                    </div>
                  </div>
                ))}
                {ctx.chat.length === 0 ? (
                  <p className="py-10 text-center text-xs text-white/50">{t.emptyChat}</p>
                ) : null}
                <div ref={desktopChatEndRef} />
              </div>
            ) : desktopTab === 'vocab' ? (
              renderVocabCards(false)
            ) : (
              renderQueuePanel()
            )}
          </div>

          {desktopTab === 'chat' ? (
            <div className="border-t border-white/10 p-3">
              <div className="flex items-center gap-2 rounded-full bg-white/8 px-3 py-1.5 border border-white/10">
                <input
                  value={chatDraft}
                  onChange={(e) => setChatDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleSendChat();
                  }}
                  placeholder={t.chatPlaceholder}
                  maxLength={500}
                  className="min-w-0 flex-1 bg-transparent text-xs text-white placeholder:text-white/45 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={handleSendChat}
                  className="rounded-full bg-gradient-to-r from-[#F3CF68] to-[#E5B94F] px-3.5 py-1.5 text-xs font-extrabold text-[#041B18]"
                >
                  {t.send}
                </button>
              </div>
            </div>
          ) : null}
        </aside>
      </div>

      {/* ======== MOBILE EXPANDABLE CHAT SHEET ======== */}
      {mobileChatOpen ? (
        <div className="fixed inset-0 z-[85] flex items-end bg-black/55 lg:hidden" onClick={() => setMobileChatOpen(false)}>
          <div
            className="w-full rounded-t-[28px] bg-[#071C2B] text-white border-t border-white/15 p-4 pb-6 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-sm font-extrabold text-white">{t.chat}</h3>
              <button type="button" onClick={() => setMobileChatOpen(false)} className="text-white/70">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="mb-3 max-h-64 space-y-2.5 overflow-y-auto pe-1">
              {ctx.chat.map((m, i) => (
                <div key={`${m.at}-${i}`} className="flex items-start gap-2">
                  <span className="h-7 w-7 shrink-0 overflow-hidden rounded-full bg-[#064E42]">
                    <RoomAvatar
                      src={m.username ? usernameAvatarUrl(m.username) : ''}
                      name={m.name}
                      fallbackClass="text-[10px] font-bold text-[#F3CF68]"
                    />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-[11px] font-bold text-[#F3CF68]">
                      {m.name}
                      <span className="ms-1.5 font-normal text-white/45">
                        {new Date(m.at).toLocaleTimeString(lang === 'ar' ? 'ar' : lang === 'de' ? 'de-DE' : 'en-GB', {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    </p>
                    <p className="break-words text-xs text-white/90">{m.text}</p>
                  </div>
                </div>
              ))}
              {ctx.chat.length === 0 ? <p className="py-6 text-center text-xs text-white/55">{t.emptyChat}</p> : null}
              <div ref={chatEndRef} />
            </div>
            <div className="flex gap-2">
              <input
                value={chatDraft}
                onChange={(e) => setChatDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleSendChat();
                }}
                placeholder={t.chatPlaceholder}
                maxLength={500}
                className="flex-1 rounded-full border border-white/15 bg-white/8 px-4 py-2 text-sm text-white placeholder:text-white/45"
              />
              <button
                type="button"
                onClick={handleSendChat}
                className="grid h-10 w-11 place-items-center rounded-full bg-gradient-to-r from-[#F3CF68] to-[#E5B94F] text-[#041B18]"
                aria-label={t.send}
              >
                <Send className="h-4 w-4 rtl:-scale-x-100" />
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* ======== ROOM VOCABULARY MODAL (IMG_e65c5fd2) ======== */}
      {vocabModalOpen ? (
        <div className="fixed inset-0 z-[90] flex items-end justify-center bg-black/60 sm:items-center" onClick={() => setVocabModalOpen(false)}>
          <div
            className="w-full max-w-md rounded-t-[28px] sm:rounded-[28px] bg-gradient-to-b from-[#071C2B] via-[#032F2A] to-[#064E42] text-white p-4 pb-6 shadow-2xl border border-[#3EF2DF]/20"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between">
              <button
                type="button"
                onClick={() => setVocabModalOpen(false)}
                className="grid h-9 w-9 place-items-center rounded-full bg-white/10 text-white"
                aria-label={t.close}
              >
                {lang === 'ar' ? <ArrowRight className="h-4 w-4" /> : <ArrowLeft className="h-4 w-4" />}
              </button>
              <h3 className="text-base font-extrabold text-white">{t.vocab}</h3>
              <span className="grid h-9 w-9 place-items-center text-[#F3CF68]">
                <Bookmark className="h-5 w-5 fill-current" />
              </span>
            </div>
            {renderVocabCards(true)}
          </div>
        </div>
      ) : null}

      {/* ======== MOBILE SPEAKING QUEUE MODAL ======== */}
      {queueModalOpen && canMod ? (
        <div className="fixed inset-0 z-[90] flex items-end justify-center bg-black/60 sm:items-center" onClick={() => setQueueModalOpen(false)}>
          <div
            className="w-full max-w-md rounded-t-[28px] sm:rounded-[28px] bg-[#071C2B] text-white p-5 pb-7 shadow-2xl border border-[#E5B94F]/30"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between">
              <h3 className="flex items-center gap-2 text-sm font-extrabold text-[#F3CF68]">
                <Hand className="h-4 w-4" /> {t.queueTitle} ({ctx.queue.length})
              </h3>
              <button type="button" onClick={() => setQueueModalOpen(false)} className="text-white/70">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="max-h-80 overflow-y-auto">{renderQueuePanel()}</div>
          </div>
        </div>
      ) : null}

      {/* ======== PARTICIPANT PROFILE & MODERATION SHEET ======== */}
      {selectedPeer ? (
        <div className="fixed inset-0 z-[92] flex items-end justify-center bg-black/55 sm:items-center" onClick={() => setSelectedPeer(null)}>
          <div
            className="w-full max-w-sm rounded-t-[28px] sm:rounded-[28px] bg-white dark:bg-[#062924] p-5 pb-7 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-3">
              <span className="h-14 w-14 overflow-hidden rounded-full bg-[#064E42] ring-2 ring-[#E5B94F]">
                <RoomAvatar
                  src={avatarFor(selectedPeer)}
                  name={selectedPeer.name}
                  fallbackClass="text-lg font-extrabold text-[#F3CF68]"
                />
              </span>
              <div className="min-w-0 flex-1">
                <h4 className="truncate text-base font-extrabold text-[#071C2B] dark:text-white">{selectedPeer.name}</h4>
                <p className="text-xs font-semibold text-[#77817E] dark:text-[#A9C9C3]">
                  {selectedPeer.username ? `@${selectedPeer.username} · ` : ''}
                  {selectedPeer.role === 'host'
                    ? t.host
                    : selectedPeer.role === 'speaker'
                      ? t.speaker
                      : t.listeners}
                  {selectedPeer.isModerator && selectedPeer.role !== 'host' ? ` · ${t.mod}` : ''}
                </p>
              </div>
              <button type="button" onClick={() => setSelectedPeer(null)} className="text-[#77817E]">
                <X className="h-5 w-5" />
              </button>
            </div>

            {selectedPeer.userId === ctx.myUserId && ctx.myRole === 'speaker' ? (
              <div className="mt-4">
                <button
                  type="button"
                  disabled={stepDownBusy}
                  onClick={() => {
                    setStepDownBusy(true);
                    void ctx.stepDownToListener().finally(() => {
                      setStepDownBusy(false);
                      setSelectedPeer(null);
                    });
                  }}
                  className="flex w-full items-center justify-center gap-2 rounded-full border border-[#E5B94F]/60 bg-[#E5B94F]/12 py-2.5 text-xs font-extrabold text-[#071C2B] dark:text-[#F3CF68]"
                >
                  {stepDownBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Users className="h-4 w-4" />}
                  <span>{t.stepDown}</span>
                </button>
              </div>
            ) : null}

            {canMod && selectedPeer.userId !== ctx.myUserId && selectedPeer.role !== 'host' ? (
              <div className="mt-4 space-y-2">
                {selectedPeer.role === 'listener' ? (
                  <>
                  <button
                    type="button"
                    onClick={() => {
                      void ctx.hostPromote(selectedPeer.userId);
                      setSelectedPeer(null);
                    }}
                    className="flex w-full items-center justify-center gap-2 rounded-full bg-[#064E42] py-2.5 text-xs font-extrabold text-white"
                  >
                    <Mic className="h-4 w-4" /> {t.promote}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      ctx.hostCameraInvite(selectedPeer.userId);
                      setSelectedPeer(null);
                    }}
                    className="flex w-full items-center justify-center gap-2 rounded-full bg-[#F8F6EF] dark:bg-[#041B18] border border-[#064E42]/20 py-2.5 text-xs font-extrabold text-[#071C2B] dark:text-white"
                  >
                    <Video className="h-4 w-4" /> {t.camInviteBtn}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      ctx.hostCameraLock(selectedPeer.userId, !ctx.cameraLockedUsers.includes(selectedPeer.userId));
                      setSelectedPeer(null);
                    }}
                    className="flex w-full items-center justify-center gap-2 rounded-full bg-[#F8F6EF] dark:bg-[#041B18] border border-[#064E42]/20 py-2.5 text-xs font-extrabold text-[#071C2B] dark:text-white"
                  >
                    <Ban className="h-4 w-4" />
                    {' '}
                    {ctx.cameraLockedUsers.includes(selectedPeer.userId) ? t.camUnlockBtn : t.camLockBtn}
                  </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        ctx.hostMute(selectedPeer.userId);
                        setSelectedPeer(null);
                      }}
                      className="flex w-full items-center justify-center gap-2 rounded-full bg-[#F8F6EF] dark:bg-[#041B18] border border-[#064E42]/20 py-2.5 text-xs font-extrabold text-[#071C2B] dark:text-white"
                    >
                      <MicOff className="h-4 w-4" /> {t.mute}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        ctx.hostMicForceMute(selectedPeer.userId);
                        setSelectedPeer(null);
                      }}
                      className="flex w-full items-center justify-center gap-2 rounded-full bg-[#F8F6EF] dark:bg-[#041B18] border border-[#064E42]/20 py-2.5 text-xs font-extrabold text-[#071C2B] dark:text-white"
                    >
                      <MicOff className="h-4 w-4" /> {t.micForceMute}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        ctx.hostMicInvite(selectedPeer.userId);
                        setSelectedPeer(null);
                      }}
                      className="flex w-full items-center justify-center gap-2 rounded-full bg-[#F8F6EF] dark:bg-[#041B18] border border-[#064E42]/20 py-2.5 text-xs font-extrabold text-[#071C2B] dark:text-white"
                    >
                      <Mic className="h-4 w-4" /> {t.micAskUnmute}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        void ctx.hostDemote(selectedPeer.userId);
                        setSelectedPeer(null);
                      }}
                      className="flex w-full items-center justify-center gap-2 rounded-full bg-[#F8F6EF] dark:bg-[#041B18] border border-[#064E42]/20 py-2.5 text-xs font-extrabold text-[#071C2B] dark:text-white"
                    >
                      <Users className="h-4 w-4" /> {t.demote}
                    </button>
                  </>
                )}

                {isHost && ctx.activeScreenShare?.sharerUserId === selectedPeer.userId ? (
                  <button
                    type="button"
                    onClick={() => {
                      ctx.hostForceStopScreenShare(selectedPeer.userId);
                      setSelectedPeer(null);
                    }}
                    className="flex w-full items-center justify-center gap-2 rounded-full bg-red-600/15 py-2.5 text-xs font-extrabold text-red-600"
                  >
                    <Square className="h-3.5 w-3.5 fill-current" /> {t.forceStopShare}
                  </button>
                ) : null}

                {isHost ? (
                  <button
                    type="button"
                    onClick={() => {
                      void ctx.hostToggleModerator(selectedPeer.userId, !selectedPeer.isModerator);
                      setSelectedPeer(null);
                    }}
                    className="flex w-full items-center justify-center gap-2 rounded-full bg-gradient-to-r from-[#F3CF68] to-[#E5B94F] py-2.5 text-xs font-extrabold text-[#041B18]"
                  >
                    <Shield className="h-4 w-4" /> {selectedPeer.isModerator ? t.removeMod : t.makeMod}
                  </button>
                ) : null}

                <button
                  type="button"
                  onClick={() => {
                    ctx.hostRemove(selectedPeer.userId);
                    setSelectedPeer(null);
                  }}
                  className="flex w-full items-center justify-center gap-2 rounded-full bg-red-600/12 py-2.5 text-xs font-extrabold text-red-600"
                >
                  <UserMinus className="h-4 w-4" /> {t.removeUser}
                </button>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* ======== HOST / MODERATOR ROOM SETTINGS MODAL ======== */}
      {settingsOpen && canMod ? (
        <div className="fixed inset-0 z-[92] flex items-end justify-center bg-black/60 sm:items-center" onClick={() => setSettingsOpen(false)}>
          <div
            className="w-full max-w-md rounded-t-[28px] sm:rounded-[28px] bg-white dark:bg-[#062924] p-5 pb-7 shadow-2xl space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-extrabold text-[#071C2B] dark:text-white">{t.settingsTitle}</h3>
              <button type="button" onClick={() => setSettingsOpen(false)} className="text-[#77817E]">
                <X className="h-5 w-5" />
              </button>
            </div>
            <label className="block text-[11px] font-bold text-[#77817E]">
              {t.roomTitleLbl}
              <input
                value={settingsDraft.title}
                onChange={(e) => setSettingsDraft((d) => ({ ...d, title: e.target.value }))}
                maxLength={80}
                className="mt-1 w-full rounded-xl border border-[#064E42]/15 bg-[#F8F6EF] dark:bg-[#041B18] px-3 py-2 text-sm text-[#071C2B] dark:text-white"
              />
            </label>
            <label className="block text-[11px] font-bold text-[#77817E]">
              {t.topicLbl}
              <input
                value={settingsDraft.topic}
                onChange={(e) => setSettingsDraft((d) => ({ ...d, topic: e.target.value }))}
                maxLength={160}
                className="mt-1 w-full rounded-xl border border-[#064E42]/15 bg-[#F8F6EF] dark:bg-[#041B18] px-3 py-2 text-sm text-[#071C2B] dark:text-white"
              />
            </label>
            <div className="grid grid-cols-3 gap-2">
              <label className="text-[11px] font-bold text-[#77817E]">
                {t.levelLbl}
                <select
                  value={settingsDraft.cefr}
                  onChange={(e) => setSettingsDraft((d) => ({ ...d, cefr: e.target.value }))}
                  className="mt-1 w-full rounded-xl border border-[#064E42]/15 bg-[#F8F6EF] dark:bg-[#041B18] px-2 py-2 text-xs font-bold text-[#071C2B] dark:text-white"
                >
                  {['mixed', 'A1', 'A2', 'B1', 'B2', 'C1', 'C2'].map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </label>
              <label className="text-[11px] font-bold text-[#77817E]">
                {t.capLbl}
                <input
                  type="number"
                  min={2}
                  max={50}
                  value={settingsDraft.capacity}
                  onChange={(e) => setSettingsDraft((d) => ({ ...d, capacity: Math.min(50, Math.max(2, Number(e.target.value) || 12)) }))}
                  className="mt-1 w-full rounded-xl border border-[#064E42]/15 bg-[#F8F6EF] dark:bg-[#041B18] px-2 py-2 text-xs font-bold text-[#071C2B] dark:text-white"
                />
              </label>
              <label className="text-[11px] font-bold text-[#77817E]">
                {t.durLbl}
                <input
                  type="number"
                  min={10}
                  max={240}
                  value={settingsDraft.durationMinutes}
                  onChange={(e) => setSettingsDraft((d) => ({ ...d, durationMinutes: Math.min(240, Math.max(10, Number(e.target.value) || 60)) }))}
                  className="mt-1 w-full rounded-xl border border-[#064E42]/15 bg-[#F8F6EF] dark:bg-[#041B18] px-2 py-2 text-xs font-bold text-[#071C2B] dark:text-white"
                />
              </label>
            </div>
            <label className="flex items-center gap-2 text-xs font-semibold text-[#52615D] dark:text-[#A9C9C3]">
              <input
                type="checkbox"
                checked={settingsDraft.allowRequests}
                onChange={(e) => setSettingsDraft((d) => ({ ...d, allowRequests: e.target.checked }))}
                className="h-4 w-4 accent-[#064E42]"
              />
              {t.allowReqLbl}
            </label>
            {isHost ? (
              <label className="flex items-center gap-2 text-xs font-semibold text-[#52615D] dark:text-[#A9C9C3]">
                <input
                  type="checkbox"
                  checked={ctx.screenShareLocked}
                  onChange={(e) => ctx.hostForceStopScreenShare(undefined, e.target.checked)}
                  className="h-4 w-4 accent-[#064E42]"
                />
                <span className="flex items-center gap-1.5">
                  {ctx.screenShareLocked ? <Lock className="h-3.5 w-3.5 text-amber-500" /> : <Unlock className="h-3.5 w-3.5" />}
                  {t.lockScreenLbl}
                </span>
              </label>
            ) : null}
            <button
              type="button"
              onClick={() => void handleSaveSettings()}
              disabled={settingsBusy}
              className="w-full rounded-full bg-[#064E42] py-2.5 text-sm font-extrabold text-white"
            >
              {settingsBusy ? <Loader2 className="mx-auto h-4 w-4 animate-spin" /> : t.saveSettings}
            </button>
            {isHost && ctx.activeScreenShare ? (
              <button
                type="button"
                onClick={() => {
                  ctx.hostForceStopScreenShare(ctx.activeScreenShare?.sharerUserId);
                  setSettingsOpen(false);
                }}
                className="w-full rounded-full bg-amber-500/15 py-2.5 text-xs font-extrabold text-amber-700 dark:text-amber-300"
              >
                {t.forceStopShare}
              </button>
            ) : null}
            {isHost ? (
              <button
                type="button"
                onClick={() => void ctx.hostEnd()}
                className="w-full rounded-full bg-red-600/12 py-2.5 text-xs font-extrabold text-red-600"
              >
                {t.endRoom}
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* ======== INVITE FRIENDS MODAL ======== */}
      {inviteOpen ? (
        <div className="fixed inset-0 z-[90] flex items-end justify-center bg-black/55 sm:items-center" onClick={() => setInviteOpen(false)}>
          <div
            className="w-full max-w-sm rounded-t-[28px] sm:rounded-[28px] bg-white dark:bg-[#062924] p-5 pb-7 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-sm font-extrabold text-[#071C2B] dark:text-white">{t.invite}</h3>
              <button type="button" onClick={() => setInviteOpen(false)} className="text-[#77817E]">
                <X className="h-5 w-5" />
              </button>
            </div>
            {/* §7 SHAREABLE ROOM LINK — same invite dialog, token-based */}
            <div className="mb-3 rounded-2xl border border-[#3EF2DF]/25 bg-[#05221F]/60 p-3.5">
              <p className="mb-2 flex items-center gap-1.5 text-[11px] font-extrabold text-[#3EF2DF]">
                <Link2 className="h-3.5 w-3.5" /> {t.shareLink}
              </p>
              {!ctx.myIsModerator ? (
                <p className="text-[11px] text-white/60">{t.shareHostOnly}</p>
              ) : !shareToken ? (
                <button type="button" onClick={() => void ensureShareLink()} disabled={shareBusy}
                  className="w-full rounded-xl bg-gradient-to-br from-[#F3CF68] to-[#C8962E] py-2.5 text-xs font-extrabold text-[#041B18] disabled:opacity-60">
                  {shareBusy ? <Loader2 className="mx-auto h-4 w-4 animate-spin" /> : t.shareGen}
                </button>
              ) : (
                <>
                  <div className="mb-2 flex items-center gap-1.5">
                    <code className="min-w-0 flex-1 truncate rounded-lg bg-black/40 px-2 py-1.5 text-[10px] text-[#A9C9C3]" dir="ltr">
                      {buildInviteUrl(shareToken)}
                    </code>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    <button type="button" onClick={() => void copyShareLink()}
                      className="rounded-xl bg-[#0B453B] py-2 text-[11px] font-bold text-[#3EF2DF]">
                      {shareCopied ? t.shareCopied : <><Copy className="me-1 inline h-3 w-3" />{t.shareCopy}</>}
                    </button>
                    <button type="button" onClick={() => void nativeShareLink()}
                      className="rounded-xl bg-[#0B453B] py-2 text-[11px] font-bold text-[#3EF2DF]">
                      <Share2 className="me-1 inline h-3 w-3" />{t.shareNative}
                    </button>
                    <button type="button" onClick={() => void rotateShareLink()} disabled={shareBusy}
                      className="rounded-xl bg-[#0B453B] py-2 text-[11px] font-bold text-[#3EF2DF] disabled:opacity-60">
                      <RotateCcw className="me-1 inline h-3 w-3" />{t.shareRotate}
                    </button>
                  </div>
                  <button type="button" onClick={() => void revokeShareLink()} disabled={shareBusy}
                    className="mt-1.5 w-full rounded-xl border border-red-500/40 py-1.5 text-[11px] font-bold text-red-300 disabled:opacity-60">
                    <Ban className="me-1 inline h-3 w-3" />{t.shareRevoke}
                  </button>
                  <p className="mt-1.5 text-[10px] leading-relaxed text-white/50">{t.shareHint}</p>
                </>
              )}
            </div>
            {friendsLoading ? (
              <div className="grid place-items-center py-6">
                <Loader2 className="h-6 w-6 animate-spin text-[#E5B94F]" />
              </div>
            ) : friends.length === 0 ? (
              <p className="py-4 text-center text-xs text-[#77817E] dark:text-[#A9C9C3]">{t.noFriends}</p>
            ) : (
              <div className="max-h-60 space-y-2 overflow-y-auto">
                {friends.map((f) => (
                  <div
                    key={f.userId}
                    className="flex items-center gap-2.5 rounded-2xl bg-[#F8F6EF] dark:bg-[#041B18] px-3 py-2"
                  >
                    <span className="h-9 w-9 shrink-0 overflow-hidden rounded-full bg-[#064E42]">
                      <RoomAvatar src={usernameAvatarUrl(f.username, f.avatarV)} name={f.displayName} />
                    </span>
                    <span className="min-w-0 flex-1 truncate text-xs font-extrabold text-[#071C2B] dark:text-white">
                      {f.displayName}
                    </span>
                    {inviteStatus[f.userId] === 'sent' ? (
                      <span className="text-xs font-bold text-emerald-600">{t.invited}</span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void inviteFriend(f.userId)}
                        className="rounded-full bg-[#064E42] px-3.5 py-1.5 text-xs font-extrabold text-white"
                      >
                        {t.invite}
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : null}

      {/* ======== REQUEST TO SPEAK INTRO SHEET (State 2 entry) ======== */}
      {reqSheet && ctx.requestState === 'idle' ? (
        <div className="fixed inset-0 z-[92] grid place-items-end bg-black/55 sm:place-items-center" onClick={() => setReqSheet(false)}>
          <div
            className="w-full max-w-sm rounded-t-[28px] bg-white dark:bg-[#062924] p-5 pb-8 sm:rounded-[28px] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mx-auto mb-4 grid h-16 w-16 place-items-center rounded-full bg-gradient-to-b from-[#F3CF68] to-[#C8962E] shadow-lg">
              <Mic className="h-7 w-7 text-[#041B18]" />
            </div>
            <h3 className="text-center text-base font-extrabold text-[#071C2B] dark:text-white">{t.reqTitle}</h3>
            <p className="mt-1 text-center text-xs text-[#77817E] dark:text-[#A9C9C3]">{t.reqPendingSub}</p>
            <input
              value={reqIntro}
              onChange={(e) => setReqIntro(e.target.value)}
              placeholder={t.reqIntro}
              maxLength={140}
              className="mt-4 w-full rounded-2xl border border-[#064E42]/15 bg-[#F8F6EF] dark:bg-[#041B18] px-3.5 py-2.5 text-sm text-[#071C2B] dark:text-white"
            />
            <button
              type="button"
              onClick={() => {
                ctx.requestToSpeak(reqIntro.trim());
                setReqIntro('');
                setReqSheet(false);
              }}
              className="mt-3 w-full rounded-full bg-gradient-to-r from-[#F3CF68] to-[#E5B94F] py-3 text-sm font-extrabold text-[#041B18] shadow"
            >
              <Radio className="me-1.5 inline h-4 w-4" /> {t.reqSend}
            </button>
            <button
              type="button"
              onClick={() => setReqSheet(false)}
              className="mt-2 w-full rounded-full border border-[#064E42]/20 py-2.5 text-sm font-bold text-[#77817E] dark:text-[#A9C9C3]"
            >
              {t.reqCancel}
            </button>
          </div>
        </div>
      ) : null}

      {/* ======== HD AUDIO CLARITY, DEVICE ROUTING & RESYNC MODAL ======== */}
      {audioSheetOpen ? (
        <div className="fixed inset-0 z-[93] flex items-end justify-center bg-black/60 sm:items-center" onClick={() => setAudioSheetOpen(false)}>
          <div
            className="w-full max-w-md max-h-[88vh] overflow-y-auto rounded-t-[28px] sm:rounded-[28px] bg-[#071C2B] text-white p-5 pb-7 shadow-2xl border border-[#3EF2DF]/25 space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="grid h-9 w-9 place-items-center rounded-xl bg-[#064E42] text-[#3EF2DF]">
                  <Volume2 className="h-5 w-5" />
                </span>
                <h3 className="text-sm font-extrabold text-white">{t.audioResyncTitle}</h3>
              </div>
              <button type="button" onClick={() => setAudioSheetOpen(false)} className="text-white/70">
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className="text-xs leading-relaxed text-white/75">{t.audioResyncSub}</p>
            <AudioDeviceTestPanel
              lang={lang}
              devices={ctx.audioDevices}
              selectedInputId={ctx.selectedInputId}
              selectedOutputId={ctx.selectedOutputId}
              routeKind={ctx.audioRouteKind}
              onRefreshDevices={ctx.refreshAudioDevices}
              onSelectInput={ctx.setInputDevice}
              onSelectOutput={ctx.setOutputDevice}
              networkStats={ctx.networkStats}
              canViewDiagnostics={canMod}
              getDiagnosticReport={ctx.getDiagnosticReport}
            />
            <button
              type="button"
              disabled={audioResyncBusy}
              onClick={() => void handleResyncAudio()}
              className="flex w-full items-center justify-center gap-2 rounded-full bg-gradient-to-r from-[#3EF2DF] to-[#23C2B2] py-2.5 text-sm font-extrabold text-[#041B18] shadow disabled:opacity-60"
            >
              {audioResyncBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
              <span>{audioResyncDone ? t.audioResyncDone : t.audioResyncAction}</span>
            </button>
          </div>
        </div>
      ) : null}

      {/* ======== HOST EXIT CHOICE MODAL (Keep Room Live vs End for Everyone) ======== */}
      {hostExitModalOpen && isHost ? (
        <div
          className="fixed inset-0 z-[94] flex items-end justify-center bg-black/65 sm:items-center"
          onClick={() => {
            if (!hostExitBusy) setHostExitModalOpen(false);
          }}
        >
          <div
            className="w-full max-w-sm rounded-t-[28px] sm:rounded-[28px] bg-[#071C2B] text-white p-5 pb-7 shadow-2xl border border-[#E5B94F]/35 space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="grid h-9 w-9 place-items-center rounded-xl bg-[#E5B94F]/15 text-[#F3CF68]">
                  <Crown className="h-5 w-5" />
                </span>
                <h3 className="text-base font-extrabold text-white">{t.hostExitTitle}</h3>
              </div>
              <button
                type="button"
                disabled={hostExitBusy}
                onClick={() => setHostExitModalOpen(false)}
                className="text-white/70 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className="text-xs leading-relaxed text-white/75">{t.hostExitSub}</p>

            <button
              type="button"
              disabled={hostExitBusy}
              onClick={() => {
                setHostExitBusy(true);
                void ctx.leaveRoom({ endRoom: false }).finally(() => {
                  setHostExitBusy(false);
                  setHostExitModalOpen(false);
                });
              }}
              className="w-full rounded-2xl border border-[#E5B94F]/60 bg-gradient-to-r from-[#064E42] to-[#083B33] p-3.5 text-start transition hover:border-[#F3CF68] disabled:opacity-50"
            >
              <span className="block text-sm font-extrabold text-[#F3CF68]">{t.hostExitKeep}</span>
              <span className="mt-0.5 block text-[11px] font-medium text-white/75">{t.hostExitKeepSub}</span>
            </button>

            <button
              type="button"
              disabled={hostExitBusy}
              onClick={() => {
                setHostExitBusy(true);
                void ctx.hostEnd().finally(() => {
                  setHostExitBusy(false);
                  setHostExitModalOpen(false);
                });
              }}
              className="w-full rounded-2xl border border-red-500/45 bg-red-950/55 p-3.5 text-start transition hover:bg-red-900/60 disabled:opacity-50"
            >
              <span className="block text-sm font-extrabold text-red-300">{t.hostExitEnd}</span>
              <span className="mt-0.5 block text-[11px] font-medium text-red-200/75">{t.hostExitEndSub}</span>
            </button>

            <button
              type="button"
              disabled={hostExitBusy}
              onClick={() => setHostExitModalOpen(false)}
              className="w-full rounded-full border border-white/15 bg-white/5 py-2.5 text-xs font-bold text-white/80 hover:bg-white/10"
            >
              {t.stayInRoom}
            </button>
          </div>
        </div>
      ) : null}

      {/* ======== SCREEN / FILE / LESSON BOARD PICKER ======== */}
      <ScreenSharePickerModal
        lang={lang}
        open={sharePickerOpen}
        onClose={() => setSharePickerOpen(false)}
        nativeSupported={nativeShareSupported}
        startNativeShare={() => ctx.startNativeScreenShare(room.title)}
        presenter={presenter}
        initialBoardMode={shareBoardEditMode}
      />

      {/* §4 CAMERA INVITATION — explicit consent, no auto-activation */}
      {ctx.cameraInvite ? (
        <div className="fixed inset-0 z-[92] grid place-items-center bg-black/55 px-4">
          <div className="w-full max-w-sm rounded-3xl bg-white p-5 text-center shadow-2xl dark:bg-[#062924]">
            <span className="mx-auto mb-3 grid h-14 w-14 place-items-center rounded-full bg-gradient-to-br from-[#F3CF68] to-[#C8962E]">
              <Video className="h-6 w-6 text-[#041B18]" />
            </span>
            <h3 className="text-base font-extrabold text-[#071C2B] dark:text-white">{t.camInviteTitle}</h3>
            <p className="mt-1 text-xs text-[#77817E] dark:text-[#A9C9C3]">
              {ctx.cameraInvite.byName} · {t.camInviteFrom}
            </p>
            <div className="mt-4 flex gap-2">
              <button type="button" onClick={() => ctx.answerCameraInvite(true)}
                className="flex-1 rounded-xl bg-gradient-to-br from-[#F3CF68] to-[#C8962E] py-2.5 text-sm font-extrabold text-[#041B18]">
                {t.camAccept}
              </button>
              <button type="button" onClick={() => ctx.answerCameraInvite(false)}
                className="flex-1 rounded-xl border border-[#0D4A42]/20 py-2.5 text-sm font-bold text-[#77817E] dark:text-[#A9C9C3]">
                {t.camDecline}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* §4 MIC INVITATION — the host ASKS; acceptance opens the mic directly */}
      {ctx.micInvite ? (
        <div className="fixed inset-0 z-[92] grid place-items-center bg-black/55 px-4">
          <div className="w-full max-w-sm rounded-3xl bg-white p-5 text-center shadow-2xl dark:bg-[#062924]">
            <span className="mx-auto mb-3 grid h-14 w-14 place-items-center rounded-full bg-gradient-to-br from-[#F3CF68] to-[#C8962E]">
              <Mic className="h-6 w-6 text-[#041B18]" />
            </span>
            <h3 className="text-base font-extrabold text-[#071C2B] dark:text-white">{t.micInviteTitle}</h3>
            <p className="mt-1 text-xs text-[#77817E] dark:text-[#A9C9C3]">
              {ctx.micInvite.byName} · {t.micInviteFrom}
            </p>
            <div className="mt-4 flex gap-2">
              <button type="button" onClick={() => ctx.answerMicInvite(true)}
                className="flex-1 rounded-xl bg-gradient-to-br from-[#F3CF68] to-[#C8962E] py-2.5 text-sm font-extrabold text-[#041B18]">
                {t.micAccept}
              </button>
              <button type="button" onClick={() => ctx.answerMicInvite(false)}
                className="flex-1 rounded-xl border border-[#0D4A42]/20 py-2.5 text-sm font-bold text-[#77817E] dark:text-[#A9C9C3]">
                {t.micDecline}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* §6 RECORDING CONSENT — mandatory before participating in a recording */}
      {ctx.recordingConsentNeeded && ctx.recording?.active && !ctx.recordingAcked ? (
        <div className="fixed inset-0 z-[93] grid place-items-center bg-black/65 px-4">
          <div className="w-full max-w-sm rounded-3xl bg-white p-5 text-center shadow-2xl dark:bg-[#062924]">
            <span className="mx-auto mb-3 grid h-14 w-14 place-items-center rounded-full bg-red-600">
              <Circle className="h-6 w-6 fill-white text-white" />
            </span>
            <h3 className="text-base font-extrabold text-[#071C2B] dark:text-white">{t.recConsentTitle}</h3>
            <p className="mt-1.5 text-xs leading-relaxed text-[#77817E] dark:text-[#A9C9C3]">{t.recConsentBody}</p>
            <button type="button" onClick={ctx.ackRecordingConsent}
              className="mt-4 w-full rounded-xl bg-gradient-to-br from-[#F3CF68] to-[#C8962E] py-2.5 text-sm font-extrabold text-[#041B18]">
              {t.recConsentOk}
            </button>
          </div>
        </div>
      ) : null}

      {/* toasts: camera errors + notices */}
      {ctx.cameraError ? (
        <div className="fixed top-16 inset-x-3 z-[88] mx-auto max-w-sm rounded-xl border border-amber-300/40 bg-[#2A2208]/95 px-4 py-2.5 text-center text-xs font-bold text-[#F3CF68]">
          {t.camErr}: {ctx.cameraError}
        </div>
      ) : null}
      {ctx.cameraInviteNotice || ctx.recordingNotice || ctx.micNotice ? (
        <div className="fixed top-16 inset-x-3 z-[88] mx-auto max-w-sm rounded-xl border border-[#3EF2DF]/40 bg-[#05221F]/95 px-4 py-2.5 text-center text-xs font-bold text-[#3EF2DF]">
          {ctx.cameraInviteNotice || ctx.recordingNotice || ctx.micNotice}
        </div>
      ) : null}
    </div>
  );
};
