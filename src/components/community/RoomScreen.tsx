// DeutschFlow Live Community — Virtual Auditorium Room Experience
// Faithful visual reproduction of the approved Virtual Auditorium design
// preserving 100% of existing working infrastructure:
// - WebRTC audio engine, speaker/listener roles, moderation, camera streams,
//   host camera moderation, desktop/fallback screen sharing, consent-based
//   recording, shareable room links, room vocabulary, chat, and the exact
//   floating radial whiteboard toolbar inside ScreenShareStage.

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Bookmark,
  BookOpen,
  Check,
  ChevronDown,
  Crown,
  Film,
  GraduationCap,
  Hand,
  LayoutGrid,
  Link2,
  Loader2,
  Lock,
  Maximize2,
  MessageSquare,
  Mic,
  MicOff,
  Minimize2,
  Monitor,
  MonitorUp,
  MoreHorizontal,
  PhoneOff,
  Plus,
  Radio,
  RefreshCw,
  Send,
  Settings2,
  Shield,
  ShieldAlert,
  Signal,
  Sparkles,
  Square,
  SwitchCamera,
  Unlock,
  UserMinus,
  Users,
  Video,
  VideoOff,
  Volume2,
  X,
} from 'lucide-react';
import { useLiveRoom } from '../../services/liveRoomContext';
import type { LivePeerInfo } from '../../services/liveAudioClient';
import { usernameAvatarUrl } from '../../services/accountApi';
import { fetchPartnerCandidates, type PartnerCandidate } from '../../services/liveCommunityApi';
import {
  ScreenSharePickerModal,
  ScreenShareStage,
  useLessonPresenter,
} from './ScreenShareStage';
import { AudioDeviceTestPanel } from './AudioDeviceTestPanel';
import { ParticipantVideoGrid, type StageLayoutMode } from './ParticipantVideoGrid';
import { InviteShareModal } from './InviteShareModal';
import {
  HostRecordingModal,
  RecordingConsentModal,
  RecordingsLibraryModal,
} from './RecordingControlsAndModal';
import {
  getDefaultPersonaForUser,
  loadSavedPersona,
  savePersona,
} from './AuditoriumPersonas';
import { AuditoriumSeatingArena } from './AuditoriumSeatingArena';
import { AuditoriumRightRail, sortSpeakersWithPriority } from './AuditoriumStageRails';
// Reference image room scene (photorealistic auditorium backdrop + live anchors)
import { ReferenceAuditoriumScene } from './ReferenceAuditoriumScene';
// §5b canonical seat + persona picker (58-seat hall availability)
import { personaForSeat } from './auditoriumSeatMap';
import { SeatPersonaPickerModal } from './SeatPersonaPickerModal';
import './auditorium-3d.css';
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
    micOn: 'الميكروفون',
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
    vocab: 'المفردات',
    saveAllDict: 'احفظ الكلمات في قاموسك الذكي',
    savedAllDone: 'حُفظت الكلمات في قاموسك الذكي ✓',
    leave: 'مغادرة الغرفة',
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
    connecting: 'جاري الاتصال بقاعة المحاضرات…',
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
    shareBusyToast: 'توجد شاشة مشاركة حالياً — يجب إغلاقها أولاً قبل مشاركة شاشة جديدة.',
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
    camOn: 'الكاميرا',
    camOff: 'إيقاف الكاميرا',
    camOpening: 'جاري الفتح…',
    camLocked: 'مقفلة',
    retryCam: 'إعادة محاولة الكاميرا',
    flipCam: 'تبديل أمامية / خلفية',
    selectCam: 'اختيار الكاميرا',
    lockAllCamsLbl: 'قفل الكاميرات للمشاركين',
    inviteCam: 'دعوة لتشغيل الكاميرا',
    stopCam: 'إيقاف بث الكاميرا الحالي',
    lockCam: 'قفل كاميرا المشارك',
    unlockCam: 'فك قفل الكاميرا',
    camInviteTitle: 'دعوة لتشغيل الكاميرا',
    camInviteSub: 'يدعوك لتشغيل الكاميرا الخاصة بك. يمكنك القبول أو الرفض.',
    camInviteAccept: 'قبول وتشغيل الكاميرا',
    camInviteDecline: 'رفض وإبقاء الكاميرا مغلقة',
    more: 'المزيد',
    layoutGrid: 'شبكة',
    layoutSpeaker: 'المتحدث',
    layoutPresentation: 'العرض',
    recBadge: 'REC',
    recControls: 'تسجيل الاجتماع',
    recLibrary: 'سجل التسجيلات',
    roomLinkBtn: 'رابط الغرفة',
    roomLinkHint: 'نسخ ومشاركة رابط الغرفة',
    choosePersona: 'شخصية مقعد الجمهور',
    startWhiteboard: 'فتح السبورة التفاعلية',
    whiteboardShort: 'السبورة',
    fullscreen: 'ملء الشاشة',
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
    micOn: 'Mic (on)',
    micOff: 'Mic (muted)',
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
    vocab: 'Vocabulary',
    saveAllDict: 'Save words to your Smart Dictionary',
    savedAllDone: 'Saved to your Smart Dictionary ✓',
    leave: 'Leave Room',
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
    connecting: 'Connecting to virtual auditorium…',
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
    shareBusyToast: 'Another screen is currently being shared — close it first before starting a new share.',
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
    camOn: 'Camera (on)',
    camOff: 'Camera',
    camOpening: 'Opening…',
    camLocked: 'Locked',
    retryCam: 'Retry camera',
    flipCam: 'Flip Front / Rear',
    selectCam: 'Camera Device',
    lockAllCamsLbl: 'Lock cameras for participants',
    inviteCam: 'Invite to turn on camera',
    stopCam: 'Stop current camera video',
    lockCam: 'Lock participant camera',
    unlockCam: 'Unlock participant camera',
    camInviteTitle: 'Camera Invitation',
    camInviteSub: 'invites you to turn on your camera. Your consent is required.',
    camInviteAccept: 'Accept & Turn On Camera',
    camInviteDecline: 'Decline & Keep Off',
    more: 'More',
    layoutGrid: 'Grid',
    layoutSpeaker: 'Speaker',
    layoutPresentation: 'Stage',
    recBadge: 'REC',
    recControls: 'Meeting Recording',
    recLibrary: 'Recordings Library',
    roomLinkBtn: 'Room Link',
    roomLinkHint: 'Copy & share room link',
    choosePersona: 'Audience Seat Persona',
    startWhiteboard: 'Open Whiteboard',
    whiteboardShort: 'Whiteboard',
    fullscreen: 'Fullscreen',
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
    micOn: 'Mikrofon (aktiv)',
    micOff: 'Mikrofon (stumm)',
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
    vocab: 'Vokabular',
    saveAllDict: 'Wörter im Smart Dictionary speichern',
    savedAllDone: 'Im Smart Dictionary gespeichert ✓',
    leave: 'Raum verlassen',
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
    connecting: 'Verbinde mit dem Auditorium…',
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
    shareBusyToast: 'Ein anderer Bildschirm wird bereits geteilt — bitte zuerst schließen.',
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
    camOn: 'Kamera (aktiv)',
    camOff: 'Kamera',
    camOpening: 'Öffnet…',
    camLocked: 'Gesperrt',
    retryCam: 'Kamera prüfen',
    flipCam: 'Kamera wechseln (Vorne/Hinten)',
    selectCam: 'Kamera auswählen',
    lockAllCamsLbl: 'Kameras für Teilnehmer sperren',
    inviteCam: 'Zum Einschalten der Kamera einladen',
    stopCam: 'Kamerabild beenden',
    lockCam: 'Teilnehmer-Kamera sperren',
    unlockCam: 'Kamera entsperren',
    camInviteTitle: 'Kamera-Einladung',
    camInviteSub: 'lädt dich ein, deine Kamera einzuschalten. Nur mit deiner Zustimmung.',
    camInviteAccept: 'Annehmen & Kamera starten',
    camInviteDecline: 'Ablehnen',
    more: 'Mehr',
    layoutGrid: 'Raster',
    layoutSpeaker: 'Sprecher',
    layoutPresentation: 'Bühne',
    recBadge: 'REC',
    recControls: 'Sitzungsaufnahme',
    recLibrary: 'Aufnahmen',
    roomLinkBtn: 'Raum-Link',
    roomLinkHint: 'Raum-Link kopieren und teilen',
    choosePersona: 'Publikums-Persona',
    startWhiteboard: 'Whiteboard öffnen',
    whiteboardShort: 'Whiteboard',
    fullscreen: 'Vollbild',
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
      <ellipse cx="60" cy="134" rx="34" ry="8" fill="#5A3905" opacity="0.7" />
      <ellipse cx="60" cy="130" rx="31" ry="7.5" fill="url(#dfGoldBody)" stroke="#FFF3B2" strokeWidth="1" />
      <ellipse cx="60" cy="127.5" rx="22" ry="4.5" fill="#FFF2B0" opacity="0.55" />
      <rect x="55" y="108" width="10" height="20" rx="3" fill="url(#dfGoldBody)" />
      <path
        d="M31 66v12c0 16.5 13 29 29 29s29-12.5 29-29V66"
        stroke="url(#dfGoldRim)"
        strokeWidth="6"
        strokeLinecap="round"
      />
      <circle cx="31" cy="70" r="4.5" fill="url(#dfGoldBody)" />
      <circle cx="89" cy="70" r="4.5" fill="url(#dfGoldBody)" />
      <rect x="40" y="18" width="40" height="76" rx="20" fill="url(#dfGoldBody)" stroke="#FFF4B8" strokeWidth="1.2" />
      <ellipse cx="53" cy="29" rx="6" ry="3.5" fill="#FFFCE6" opacity="0.7" transform="rotate(-18 53 29)" />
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
  const [desktopSidebarOpen, setDesktopSidebarOpen] = useState(false);
  const [desktopTab, setDesktopTab] = useState<'chat' | 'vocab' | 'queue'>('chat');
  const [vocabModalOpen, setVocabModalOpen] = useState(false);
  const [queueModalOpen, setQueueModalOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteTab, setInviteTab] = useState<'link' | 'friends'>('link');
  const [selectedPeer, setSelectedPeer] = useState<LivePeerInfo | null>(null);
  const [linkTooltipVisible, setLinkTooltipVisible] = useState(true);

  const [chatDraft, setChatDraft] = useState('');
  const [vocabFilter, setVocabFilter] = useState<'all' | 'new' | 'saved'>('all');
  const [vocabDraft, setVocabDraft] = useState({ phrase: '', meaning: '', article: '', plural: '', example: '' });
  const [showAddVocab, setShowAddVocab] = useState(false);
  const [vocabBusy, setVocabBusy] = useState(false);
  const [bulkSavedMsg, setBulkSavedMsg] = useState(false);

  const [friends, setFriends] = useState<PartnerCandidate[]>([]);
  const [friendsLoading, setFriendsLoading] = useState(false);

  const [layoutMode, setLayoutMode] = useState<StageLayoutMode>('speaker');
  const [moreSheetOpen, setMoreSheetOpen] = useState(false);
  const [recordingModalOpen, setRecordingModalOpen] = useState(false);
  const [recordingsLibOpen, setRecordingsLibOpen] = useState(false);
  const [camInviteBusy, setCamInviteBusy] = useState(false);
  const [personaPickerOpen, setPersonaPickerOpen] = useState(false);
  // §5b seat+persona picker state: preselected seat (from an empty-chair click),
  // claim busy flag and the last conflict/error message surfaced to the user.
  const [pendingSeatId, setPendingSeatId] = useState<string | null>(null);
  const [pickerBusy, setPickerBusy] = useState(false);
  const [pickerError, setPickerError] = useState<string | null>(null);
  const [myPersonaId, setMyPersonaId] = useState<string>(() => getDefaultPersonaForUser(ctx.myUserId));
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [rightRailCollapsed, setRightRailCollapsed] = useState(false);
  // Reference-room scene: pixel rect (in room-area coordinates) of the giant screen surface,
  // computed by <ReferenceAuditoriumScene> so the live display wall mounts exactly onto it.
  const [audScreenRect, setAudScreenRect] = useState<{
    left: number; top: number; width: number; height: number;
  } | null>(null);
  // ONE unified full-scene auditorium composition on EVERY viewport size — desktop,
  // tablet (portrait & landscape) and phones — so the room always looks identical to
  // the reference hall: backdrop, stage screen, seated audience. The scene re-fits
  // itself on resize/orientation changes via its own ResizeObserver; the smart fit
  // keeps the whole room visible on narrow/portrait containers (ambient letterbox).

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
    sendNewsState: ctx.sendNewsState,
    sendMediaState: ctx.sendMediaState,
    stopScreenShare: ctx.stopScreenShare,
    setMediaAudioTrack: ctx.setMediaAudioTrack,
    pushMediaAudioFrame: ctx.pushMediaAudioFrame,
    presentationBudget: ctx.presentationBudget,
    audioRouteKind: ctx.audioRouteKind,
    recordDiagnostic: ctx.recordDiagnostic,
  });

  const [speakingPulse, setSpeakingPulse] = useState(false);
  const [speakingPeers, setSpeakingPeers] = useState<Record<string, boolean>>({});
  const speakerRailRef = useRef<HTMLDivElement | null>(null);
  const lastTopSpeakerIdRef = useRef<string>('');
  const auditoriumRootRef = useRef<HTMLDivElement | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const desktopChatEndRef = useRef<HTMLDivElement | null>(null);
  const wasSharingRef = useRef(false);
  const personaPromptedRef = useRef<string>('');

  // Live mirror of my claimed seat — read inside the §5b gate timer so a seat
  // restored during the grace window cancels the gate before it opens.
  const mySeatIdRef = useRef('');
  useEffect(() => {
    mySeatIdRef.current = ctx.mySeatId;
  }, [ctx.mySeatId]);

  // Load saved audience persona & sync over light WS presence
  useEffect(() => {
    if (!ctx.myUserId) return;
    const saved = loadSavedPersona(ctx.myUserId);
    const resolved = saved || getDefaultPersonaForUser(ctx.myUserId);
    setMyPersonaId(resolved);
    ctx.setAudiencePersona(resolved);
  }, [ctx.myUserId, ctx.setAudiencePersona]);

  // §5b hard gate: a listener enters the hall ONLY through a booked seat. The
  // mandatory picker opens once per room whenever the listener holds no seat —
  // a seat restored on reconnect satisfies the gate, and a seat arriving during
  // the grace window is re-checked when the timer fires so nobody with a seat
  // ever sees the gate.
  useEffect(() => {
    if (!ctx.myUserId || ctx.myRole !== 'listener' || !room?.id) return;
    if (ctx.mySeatId || personaPromptedRef.current === room.id) return;
    personaPromptedRef.current = room.id;
    const timer = window.setTimeout(() => {
      if (mySeatIdRef.current) return;
      setPendingSeatId(null);
      setPickerError(null);
      setPersonaPickerOpen(true);
    }, 450);
    return () => window.clearTimeout(timer);
  }, [ctx.myUserId, ctx.myRole, room?.id, ctx.mySeatId]);

  // Dismiss helper tooltip next to Room Link gently after a few seconds
  useEffect(() => {
    const id = window.setTimeout(() => setLinkTooltipVisible(false), 7500);
    return () => window.clearTimeout(id);
  }, [room?.id]);

  // Keep fullscreen state synced with browser exit (Esc key)
  useEffect(() => {
    const onFs = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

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

  // Poll remote active speakers every 200ms; only trigger state update when active set changes
  useEffect(() => {
    let lastKey = '';
    const id = window.setInterval(() => {
      const next = ctx.getSpeakingPeers();
      const key = Object.keys(next)
        .filter((k) => next[k])
        .sort()
        .join('|');
      if (key !== lastKey) {
        lastKey = key;
        setSpeakingPeers(next);
      }
    }, 200);
    return () => {
      window.clearInterval(id);
    };
  }, [ctx.getSpeakingPeers]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    desktopChatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [ctx.chat, mobileChatOpen, desktopTab, desktopSidebarOpen]);

  useEffect(() => {
    if (mobileChatOpen || (desktopSidebarOpen && desktopTab === 'chat')) {
      ctx.clearUnreadChat();
    }
  }, [mobileChatOpen, desktopSidebarOpen, desktopTab, ctx]);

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

  // Priority-sorted speakers: Active speaker -> Host -> Mod -> remaining join order
  const speakers = useMemo(
    () =>
      sortSpeakersWithPriority(
        ctx.participants.filter((p) => p.role === 'host' || p.role === 'speaker'),
        ctx.myUserId,
        ctx.micState === 'on',
        speakingPulse,
        ctx.micMutedPeers,
        ctx.cameraEnabledPeers,
        speakingPeers
      ),
    [ctx.participants, ctx.myUserId, ctx.micState, speakingPulse, ctx.micMutedPeers, ctx.cameraEnabledPeers, speakingPeers]
  );

  // Auto-scroll speaker rail back to slot #1 when active speaker changes
  const topSpeakerId = speakers[0]?.userId || '';
  useEffect(() => {
    if (!topSpeakerId) return;
    if (lastTopSpeakerIdRef.current && lastTopSpeakerIdRef.current !== topSpeakerId) {
      speakerRailRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
    }
    lastTopSpeakerIdRef.current = topSpeakerId;
  }, [topSpeakerId]);

  const presenterPeer = useMemo(() => {
    const share = ctx.activeScreenShare;
    if (!share?.sharerUserId) return null;
    const peer = ctx.participants.find((p) => p.userId === share.sharerUserId);
    const isMe = share.sharerUserId === ctx.myUserId;
    const stream = isMe ? ctx.localCameraStream : ctx.remoteCameraStreams[share.sharerUserId] || null;
    const hasLiveCam = Boolean(stream && stream.getVideoTracks().some((tr) => tr.readyState === 'live'));
    const cameraOn = isMe
      ? hasLiveCam
      : Boolean(hasLiveCam || ctx.cameraEnabledPeers[share.sharerUserId] || peer?.cameraEnabled);
    const micOpenNow = isMe ? ctx.micState === 'on' : ctx.micMutedPeers[share.sharerUserId] === false;
    const speakingNow = isMe ? ctx.micState === 'on' && speakingPulse : Boolean(speakingPeers[share.sharerUserId]);
    return {
      userId: share.sharerUserId,
      name: peer?.name || share.sharerName || '',
      avatarUrl: peer?.username ? usernameAvatarUrl(peer.username, peer.avatarV) : '',
      stream,
      cameraOn: hasLiveCam && cameraOn,
      micOpen: micOpenNow,
      speaking: speakingNow,
      isMe,
      mirrored: isMe && peer?.cameraFacing !== 'environment',
    };
  }, [
    ctx.activeScreenShare,
    ctx.participants,
    ctx.myUserId,
    ctx.localCameraStream,
    ctx.remoteCameraStreams,
    ctx.cameraEnabledPeers,
    ctx.micState,
    ctx.micMutedPeers,
    speakingPulse,
    speakingPeers,
  ]);

  // Symmetric hero layout for up to 3 stage speakers when audio-only (Host centered!)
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
  // Users currently waiting in the speaking queue (nameplate hand indicator, §4).
  const waitingSpeakIds = useMemo(() => new Set(ctx.queue.map((q) => q.userId)), [ctx.queue]);
  const isHost = ctx.myRole === 'host';
  const canMod = ctx.canModerate;
  const isStage = ctx.myRole !== 'listener';

  const avatarFor = (p: LivePeerInfo) => (p.username ? usernameAvatarUrl(p.username, p.avatarV) : '');
  const micOpen = (userId: string) =>
    userId === ctx.myUserId ? ctx.micState === 'on' : ctx.micMutedPeers[userId] === false;

  const openInvite = async (tab: 'link' | 'friends' = 'friends') => {
    setInviteTab(tab);
    setInviteOpen(true);
    setLinkTooltipVisible(false);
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

  const handleSelectPersona = (personaId: string) => {
    setMyPersonaId(personaId);
    if (ctx.myUserId) savePersona(ctx.myUserId, personaId);
    ctx.setAudiencePersona(personaId);
  };

  // §5b: open the picker from an empty-chair click in the hall (seat preselected).
  const handleEmptySeatClick = (seatId: string) => {
    if (ctx.myRole !== 'listener') return;
    setPendingSeatId(seatId);
    setPickerError(null);
    setPersonaPickerOpen(true);
  };

  // §5b: confirm — atomically claim the picked seat (server authority). On a lost
  // race the message from the server is surfaced with refreshed availability.
  const handleConfirmSeat = async (seatId: string) => {
    if (!seatId) return;
    setPickerBusy(true);
    setPickerError(null);
    // §5: the persona is deterministically bound to the seat — the exact person
    // previewed in the picker is the exact person placed in the live seat.
    const boundPersona = personaForSeat(seatId);
    setMyPersonaId(boundPersona);
    if (ctx.myUserId) savePersona(ctx.myUserId, boundPersona);
    const res = await ctx.claimSeat(seatId, boundPersona);
    setPickerBusy(false);
    if (res.ok) {
      setPersonaPickerOpen(false);
      setPendingSeatId(null);
    } else {
      const code = res.code || '';
      const ar = lang === 'ar';
      let msg: string;
      if (code === 'SEAT_TAKEN') {
        msg = ar ? 'تم حجز هذا المقعد للتو من مستمع آخر. اختر مقعداً آخر من المتاح.' : 'That seat was just claimed by another listener. Please pick another available seat.';
      } else if (code === 'SEAT_ROLE') {
        msg = ar ? 'المتحدثون على المسرح ولا يجلسون في الجمهور.' : 'Speakers are on stage and do not sit in the audience.';
      } else {
        msg = res.message || (ar ? 'تعذر حجز المقعد الآن — حاول مرة أخرى.' : 'Could not claim the seat right now — please try again.');
      }
      setPickerError(msg);
    }
  };

  const closeSeatPicker = () => {
    // §5b hard gate: a listener WITHOUT a seat cannot dismiss the picker — the
    // hall is entered only through a confirmed seat. Cancel stays available for
    // seat changes/re-picks (mySeatId already held), and a cancel never leaks a
    // hold: claims happen only on confirm.
    if (!ctx.mySeatId) return;
    setPersonaPickerOpen(false);
    setPendingSeatId(null);
    setPickerError(null);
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

  const nativeShareSupported = ctx.screenCaptureCaps.supported;

  const isMyScreenShare = Boolean(
    ctx.activeScreenShare && ctx.activeScreenShare.sharerUserId === ctx.myUserId
  );

  const anyVideoActive =
    Boolean(ctx.localCameraStream) ||
    Object.keys(ctx.remoteCameraStreams).length > 0 ||
    Object.values(ctx.cameraEnabledPeers).some(Boolean);

  const hasShare = Boolean(ctx.activeScreenShare);
  const effectiveLayoutMode: StageLayoutMode =
    hasShare && layoutMode !== 'speaker' && layoutMode !== 'grid' ? 'presentation' : layoutMode;

  // Automatically emphasize presentation when a screen share / whiteboard starts
  const autoSwitchedShareRef = useRef(false);
  useEffect(() => {
    if (hasShare && !autoSwitchedShareRef.current) {
      autoSwitchedShareRef.current = true;
      setLayoutMode('presentation');
    } else if (!hasShare && autoSwitchedShareRef.current) {
      autoSwitchedShareRef.current = false;
      setLayoutMode('speaker');
    }
  }, [hasShare]);

  // Presenter heal: server asked us to re-emit the current composite (fix 2)
  useEffect(() => {
    if (!isMyScreenShare) return;
    presenter.resyncNow();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ctx.stageResyncSignal]);

  // Re-push the composite when the tab becomes visible again (mobile background)
  useEffect(() => {
    const onVis = () => {
      if (document.visibilityState === 'visible' && isMyScreenShare) presenter.resyncNow();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [isMyScreenShare, presenter.resyncNow]);

  // Viewer-side stale-frame watchdog: nudge the presenter quickly when frames haven't arrived (instant late-joiner heal)
  useEffect(() => {
    if (!ctx.activeScreenShare || isMyScreenShare) return;
    if (ctx.newsState) return;
    const id = window.setInterval(() => {
      if (ctx.activeScreenShare && !ctx.newsState && ctx.getScreenFrameAgeMs() > 5000) {
        ctx.nudgeStage();
      }
    }, 3000);
    return () => window.clearInterval(id);
  }, [ctx.activeScreenShare, isMyScreenShare, ctx.newsState, ctx.nudgeStage, ctx.getScreenFrameAgeMs]);

  const canFlipCamera =
    ctx.videoDevices.hasFrontAndRear || ctx.videoDevices.cameras.length > 1 || ctx.cameraState === 'on';

  const handleShareButtonClick = () => {
    if (isMyScreenShare) {
      // Stuck-state recovery: if the stage is mine but nothing is actually
      // presenting (no source), route to the picker instead of a no-op stop —
      // the presenter can ALWAYS open a new board / screen share (fix 1+2).
      if (!presenter.source) {
        setShareBoardEditMode(false);
        setSharePickerOpen(true);
        return;
      }
      presenter.stopPresenting();
      return;
    }
    if (hasShare && !isMyScreenShare) {
      // Strict single-presenter lock: nobody can request or start a share while another is open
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

  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement && auditoriumRootRef.current?.requestFullscreen) {
        await auditoriumRootRef.current.requestFullscreen();
        setIsFullscreen(true);
      } else if (document.fullscreenElement && document.exitFullscreen) {
        await document.exitFullscreen();
        setIsFullscreen(false);
      } else {
        setIsFullscreen((v) => !v);
      }
    } catch {
      setIsFullscreen((v) => !v);
    }
  };

  const toggleDesktopPanel = (tab: 'chat' | 'vocab' | 'queue') => {
    if (desktopSidebarOpen && desktopTab === tab) {
      setDesktopSidebarOpen(false);
    } else {
      setDesktopTab(tab);
      setDesktopSidebarOpen(true);
    }
  };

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
          isHostP ? 'w-[108px] sm:w-[122px] -translate-y-2 z-10' : 'w-[88px] sm:w-[100px]'
        }`}
      >
        <div className="relative">
          <span
            className={`absolute -inset-2 rounded-full transition-opacity duration-200 ${
              meSpeaking || (open && p.userId !== ctx.myUserId)
                ? 'opacity-100 animate-pulse ring-2 ring-[#3EF2DF]/80 shadow-[0_0_24px_rgba(62,242,223,0.45)]'
                : 'opacity-0'
            }`}
          />

          <div
            className={`relative rounded-full p-[3px] ${
              isHostP
                ? 'h-[92px] w-[92px] bg-gradient-to-br from-[#FFF4B8] via-[#F3CF68] to-[#B77E14] shadow-[0_0_32px_rgba(243,207,104,0.58)]'
                : 'h-[74px] w-[74px] bg-gradient-to-br from-[#B8FAFF] via-[#3EF2DF] to-[#0C6E85] shadow-[0_0_20px_rgba(62,242,223,0.38)]'
            }`}
          >
            <div className="flex h-full w-full items-center justify-center overflow-hidden rounded-full bg-[#062924]">
              <RoomAvatar src={avatarFor(p)} name={p.name} fallbackClass="text-xl font-extrabold text-[#F3CF68]" />
            </div>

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

  // Reusable Vocabulary Cards (IMG_e65c5fd2)
  const renderVocabCards = (compact = false) => (
    <div className="space-y-3">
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
              {q.note ? <p className="truncate text-[10px] italic text-white/65">“{q.note}”</p> : null}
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

  const recordingIsActive = Boolean(
    ctx.recordingState &&
      (ctx.recordingState.status === 'consent_pending' ||
        ctx.recordingState.status === 'recording' ||
        ctx.recordingState.status === 'paused')
  );

  const recFormattedTimer = `${String(Math.floor(ctx.recordingDurationSec / 3600)).padStart(2, '0')}:${String(
    Math.floor((ctx.recordingDurationSec % 3600) / 60)
  ).padStart(2, '0')}:${String(ctx.recordingDurationSec % 60).padStart(2, '0')}`;

  return (
    <div
      ref={auditoriumRootRef}
      className={`fixed inset-0 z-[70] flex flex-col select-none bg-[#010B0E] ${isFullscreen ? 'p-1.5' : 'p-0 lg:p-2'}`}
      onClickCapture={() => {
        if (ctx.audioBlocked) void ctx.enableAudioPlayback();
      }}
    >
      {/* Desktop optional Chat/Vocab/Queue drawer side-by-side when opened, otherwise FULL WIDESCREEN Virtual Auditorium */}
      <div
        className={`min-h-0 flex-1 ${
          desktopSidebarOpen ? 'lg:grid lg:grid-cols-[minmax(0,1fr)_340px] lg:gap-3' : 'flex flex-col'
        }`}
      >
        {/* ======== VIRTUAL AUDITORIUM SHELL — ONE unified viewport-fitting room (Exact Reference Composition) ======== */}
        <div className="df-auditorium-shell relative flex min-h-0 w-full flex-1 flex-col overflow-hidden rounded-none border-0 bg-gradient-to-b from-[#04181C] via-[#032325] to-[#021215] text-white shadow-[0_24px_80px_rgba(0,0,0,0.72)] lg:rounded-[28px] lg:border lg:border-[#3EF2DF]/30">

          {/* ======== TOP AUDITORIUM BAR (Matches 1000456481.png header) ======== */}
          <header className="relative z-20 flex flex-wrap items-center justify-between gap-2 border-b border-[#3EF2DF]/18 bg-[#03161A]/90 px-3 py-2.5 backdrop-blur-md sm:px-5">
            {/* Left cluster: Minimize + DeutschFlow Mark + Live badge + Participant/Capacity count */}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => ctx.setRoomViewOpen(false)}
                className="grid h-8 w-8 place-items-center rounded-full border border-white/15 bg-white/8 text-white/85 hover:bg-white/15"
                aria-label={t.lobby}
                title={t.lobby}
              >
                <ChevronDown className="h-4 w-4" />
              </button>

              <span className="hidden sm:inline-flex items-center gap-1.5 text-sm font-extrabold tracking-tight">
                <BookOpen className="h-4 w-4 text-[#F3CF68]" />
                <span className="text-white">Deutsch</span>
                <span className="text-[#F3CF68]">Flow</span>
              </span>

              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/35 bg-[#06322D] px-2.5 py-1 text-[11px] font-extrabold text-white">
                <span className="h-2 w-2 rounded-full bg-[#34D399] shadow-[0_0_8px_#34D399] animate-pulse motion-reduce:animate-none" />
                <span>{t.live}</span>
              </span>

              <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/8 px-2.5 py-1 font-mono-num text-xs font-bold text-white/95">
                <Users className="h-3.5 w-3.5 text-[#3EF2DF]" />
                <span>
                  {ctx.participants.length} / {room.capacity}
                </span>
              </span>
            </div>

            {/* Center cluster: Room Title & CEFR Badge + Layout Switcher */}
            <div className="order-last flex w-full items-center justify-between gap-2 pt-1 sm:order-none sm:w-auto sm:justify-center sm:pt-0">
              <div className="flex min-w-0 items-center gap-2 rounded-full border border-[#3EF2DF]/22 bg-[#042426]/90 px-3 py-1">
                <GraduationCap className="h-4 w-4 shrink-0 text-[#F3CF68]" />
                <span className="truncate text-xs font-extrabold text-white sm:max-w-[260px]">
                  {room.title}
                </span>
                <span className="shrink-0 rounded-full bg-[#E5B94F]/20 px-2 py-0.5 text-[10px] font-extrabold text-[#F3CF68]">
                  {room.cefr}
                </span>
              </div>

              {/* Compact Mode Switcher (Speaker | Grid | Presentation) */}
              <div className="flex items-center gap-0.5 rounded-full border border-white/12 bg-black/35 p-0.5 text-[10px] font-bold">
                {([
                  ['speaker', t.layoutSpeaker, Monitor],
                  ['grid', t.layoutGrid, LayoutGrid],
                  ...(hasShare ? [['presentation', t.layoutPresentation, MonitorUp] as const] : []),
                ] as const).map(([mode, label, IconComp]) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setLayoutMode(mode)}
                    className={`inline-flex items-center gap-1 rounded-full px-2 py-1 transition ${
                      effectiveLayoutMode === mode
                        ? 'bg-gradient-to-r from-[#F3CF68] to-[#E5B94F] text-[#041B18]'
                        : 'text-white/75 hover:text-white'
                    }`}
                  >
                    <IconComp className="h-3 w-3" />
                    <span className="hidden md:inline">{label}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Right cluster: HD Audio Signal + REC Timer + Mobile Queue + Settings + Fullscreen */}
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setAudioSheetOpen(true)}
                className="inline-flex h-8 items-center gap-1.5 rounded-full border border-[#3EF2DF]/30 bg-[#072B2D] px-2.5 text-[10px] font-extrabold text-[#3EF2DF] hover:bg-[#0B3F42]"
                title={t.audioResyncTitle}
              >
                <Signal className="h-3.5 w-3.5" />
                <span className="hidden xl:inline">{t.audioHdBtn}</span>
              </button>

              {recordingIsActive ? (
                canMod ? (
                  <button
                    type="button"
                    onClick={() => setRecordingModalOpen(true)}
                    className="inline-flex h-8 items-center gap-1.5 rounded-full border border-red-400/55 bg-red-950/75 px-2.5 text-[11px] font-extrabold text-white shadow hover:bg-red-900/80"
                    title={t.recControls}
                  >
                    <span className="font-mono-num text-white/95">{recFormattedTimer}</span>
                    <span
                      className={`h-2 w-2 rounded-full bg-red-500 ${
                        ctx.recordingState?.status === 'recording' ? 'animate-pulse' : ''
                      }`}
                    />
                    <span className="text-red-300">{t.recBadge}</span>
                  </button>
                ) : (
                  <div
                    role="status"
                    aria-live="polite"
                    className="inline-flex h-8 items-center gap-1.5 rounded-full border border-red-400/45 bg-red-950/70 px-2.5 text-[11px] font-extrabold text-white shadow select-none"
                  >
                    <span className="font-mono-num text-white/95">{recFormattedTimer}</span>
                    <span
                      className={`h-2 w-2 rounded-full bg-red-500 ${
                        ctx.recordingState?.status === 'recording' ? 'animate-pulse' : ''
                      }`}
                    />
                    <span className="text-red-300">{t.recBadge}</span>
                  </div>
                )
              ) : canMod ? (
                <button
                  type="button"
                  onClick={() => setRecordingModalOpen(true)}
                  className="inline-flex h-8 items-center gap-1 rounded-full border border-white/15 bg-white/8 px-2.5 text-[10px] font-extrabold text-white/85 hover:border-red-400/45 hover:text-red-300"
                  title={t.recControls}
                >
                  <span className="h-2 w-2 rounded-full bg-red-500/80" />
                  <span className="hidden sm:inline">{t.recBadge}</span>
                </button>
              ) : null}

              {canMod ? (
                <>
                  <button
                    type="button"
                    onClick={() => setQueueModalOpen(true)}
                    className="relative grid h-8 w-8 place-items-center rounded-full border border-white/15 bg-white/8 text-[#F3CF68] hover:bg-white/15 lg:hidden"
                    aria-label={t.queueTitle}
                  >
                    <Hand className="h-4 w-4" />
                    {ctx.queue.length > 0 ? (
                      <span className="absolute -end-0.5 -top-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-red-600 px-1 text-[9px] font-extrabold text-white">
                        {ctx.queue.length}
                      </span>
                    ) : null}
                  </button>
                  {ctx.queue.length > 0 && (
                    <button
                      type="button"
                      onClick={() => toggleDesktopPanel('queue')}
                      className="hidden lg:inline-flex relative h-8 items-center gap-1 rounded-full border border-[#E5B94F]/55 bg-[#E5B94F]/15 px-2.5 text-[11px] font-extrabold text-[#F3CF68] hover:bg-[#E5B94F]/25"
                    >
                      <Hand className="h-3.5 w-3.5" />
                      <span>{ctx.queue.length}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setSettingsOpen(true)}
                    className="grid h-8 w-8 place-items-center rounded-full border border-white/15 bg-white/8 text-white/85 hover:bg-white/15"
                    aria-label={t.settingsTitle}
                    title={t.settingsTitle}
                  >
                    <Settings2 className="h-4 w-4" />
                  </button>
                </>
              ) : null}

              <button
                type="button"
                onClick={() => void toggleFullscreen()}
                className="grid h-8 w-8 place-items-center rounded-full border border-white/15 bg-white/8 text-white/85 hover:bg-white/15"
                aria-label={t.fullscreen}
                title={t.fullscreen}
              >
                {isFullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
              </button>
            </div>
          </header>

          {/* Floating room alerts — overlay only, never shifts the unified auditorium layout */}
          <div className="pointer-events-none absolute inset-x-0 top-[66px] z-[45] mx-auto flex max-w-2xl flex-col gap-1.5 px-3">
          {/* ======== STAGE ALERTS / REAL-TIME REQUESTS / AUDIO UNBLOCK ======== */}
          {isHost && ctx.screenRequests.length > 0 ? (
            <div className="pointer-events-auto relative mx-3 space-y-1.5">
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

          {!isHost && ctx.screenRequestState === 'pending' ? (
            <div className="pointer-events-auto relative mx-3 flex items-center justify-between gap-2 rounded-2xl border border-amber-400/45 bg-amber-950/75 px-3.5 py-2 text-xs font-bold text-amber-200">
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
              className={`pointer-events-auto relative mx-3 flex items-center justify-between gap-2 rounded-2xl border px-3.5 py-2 text-xs font-bold shadow-lg ${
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
                      : ctx.screenPermissionToast.kind === 'busy'
                        ? t.shareBusyToast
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

          {ctx.audioBlocked ? (
            <button
              type="button"
              onClick={() => void ctx.enableAudioPlayback()}
              className="pointer-events-auto relative mx-4 flex items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-[#F3CF68] to-[#E5B94F] px-4 py-2 text-xs font-extrabold text-[#041B18] shadow-lg animate-pulse"
            >
              <Volume2 className="h-4 w-4" />
              <span>{t.enableAudio}</span>
            </button>
          ) : null}
          </div>

          {/* ======== UNIFIED AUDITORIUM SCENE — ONE continuous physical room (stage + audience together) ======== */}
          <div className="relative flex min-h-0 flex-1 flex-col md:block">
            {/* Single full-scene 3D canvas: walls + ceiling + stage architecture + seated audience in ONE camera */}
            {/* Reference auditorium room: the supplied image IS the physical room.
                Live stage display + seated personas are anchored onto its measured surfaces. */}
            {/* Reference auditorium room: the supplied image IS the physical room.
                Live stage display + seated personas are anchored onto its measured surfaces. */}
            <div className="absolute inset-0">
              <ReferenceAuditoriumScene
                occupancy={ctx.seatOccupancy}
                participants={ctx.participants}
                myUserId={ctx.myUserId}
                myPersonaId={myPersonaId}
                micMutedPeers={ctx.micMutedPeers}
                waitingSpeakUserIds={waitingSpeakIds}
                hallLabels={{
                  emptySeat: (n: number) => (lang === 'ar' ? `مقعد ${n}` : lang === 'de' ? `Platz ${n}` : `Seat ${n}`),
                  you: lang === 'ar' ? 'أنت' : lang === 'de' ? 'du' : 'you',
                  waitingSpeak: lang === 'ar' ? 'يطلب التحدث' : lang === 'de' ? 'Sprachwunsch' : 'Requesting to speak',
                  claimHint: lang === 'ar' ? 'احجز هذا المقعد' : lang === 'de' ? 'Diesen Platz nehmen' : 'Claim this seat',
                }}
                onSelectParticipant={(p) => setSelectedPeer(p)}
                onOpenPersonaPicker={() => {
                  setPendingSeatId(null);
                  setPickerError(null);
                  setPersonaPickerOpen(true);
                }}
                onEmptySeatClick={handleEmptySeatClick}
                canClaimSeats={ctx.myRole === 'listener'}
                mySeatId={ctx.mySeatId}
                onScreenRect={setAudScreenRect}
              />
            </div>

          {/* ======== CENTRAL LUMINOUS INTERACTIVE DISPLAY WALL — pixel-anchored onto the reference room's giant screen on every device ======== */}
          <div
            className="relative z-10 mx-1.5 mt-2 flex min-h-0 flex-1 flex-col sm:mx-4 md:mt-0 md:flex-none"
            style={
              audScreenRect
                ? ({
                    position: 'absolute',
                    inset: 'auto',
                    left: audScreenRect.left,
                    top: audScreenRect.top,
                    width: audScreenRect.width,
                    height: audScreenRect.height,
                    margin: 0,
                    '--df-stage-max-h': `${Math.max(56, Math.round(audScreenRect.height))}px`,
                  } as React.CSSProperties)
                : undefined
            }
          >
            <div className="relative flex min-h-0 flex-1 flex-row gap-0 overflow-hidden rounded-[16px] border-2 border-[#3EF2DF]/80 bg-[#021218] p-0 shadow-[0_0_32px_rgba(62,242,223,0.42),0_0_10px_rgba(56,189,248,0.52),inset_0_0_12px_rgba(62,242,223,0.16)] md:rounded-[14px]">
              {/* Side speaker rail — vertically scrollable Zoom-like list with active speaker promoted to slot #1 */}
              {hasShare && effectiveLayoutMode === 'presentation' && speakers.length > 0 ? (
                <div
                  ref={speakerRailRef}
                  className="pointer-events-auto flex h-full w-[94px] shrink-0 flex-col gap-1.5 overflow-y-auto overscroll-contain touch-pan-y snap-y snap-mandatory border-e border-[#3EF2DF]/30 bg-[#03141B] p-1 sm:w-[122px] lg:w-[156px] xl:w-[176px]"
                >
                  {speakers.map((peer) => {
                    const isMe = peer.userId === ctx.myUserId;
                    const camStream = isMe ? ctx.localCameraStream : ctx.remoteCameraStreams[peer.userId] || null;
                    const hasLiveCam = Boolean(camStream && camStream.getVideoTracks().some((tr) => tr.readyState === 'live'));
                    const camOn = isMe ? hasLiveCam : Boolean(hasLiveCam || ctx.cameraEnabledPeers[peer.userId] || peer.cameraEnabled);
                    const micOpen = isMe ? ctx.micState === 'on' : ctx.micMutedPeers[peer.userId] === false;
                    const isSpeakingNow = isMe
                      ? ctx.micState === 'on' && speakingPulse
                      : Boolean(micOpen && speakingPeers[peer.userId]);
                    return (
                      <button
                        key={peer.userId}
                        type="button"
                        onClick={() => setSelectedPeer(peer)}
                        title={peer.name}
                        className={`pointer-events-auto relative flex shrink-0 snap-start aspect-[4/3] min-h-[72px] w-full overflow-hidden rounded-[10px] border bg-[#04211F] transition ${
                          isSpeakingNow
                            ? 'border-[#3EF2DF] ring-2 ring-[#3EF2DF]/75 shadow-[0_0_16px_rgba(62,242,223,0.55)]'
                            : 'border-[#3EF2DF]/40 shadow-[0_6px_18px_rgba(0,0,0,0.5)] hover:border-[#3EF2DF]/85'
                        }`}
                      >
                        <span className="block h-full w-full">
                          {camStream && hasLiveCam && camOn ? (
                            <video
                              autoPlay
                              playsInline
                              muted
                              disableRemotePlayback
                              ref={(el) => {
                                if (!el) return;
                                if (el.srcObject !== camStream) {
                                  el.srcObject = camStream;
                                }
                                if (el.paused) {
                                  void el.play().catch(() => undefined);
                                }
                              }}
                              onLoadedMetadata={(e) => {
                                if (e.currentTarget.paused) void e.currentTarget.play().catch(() => undefined);
                              }}
                              onCanPlay={(e) => {
                                if (e.currentTarget.paused) void e.currentTarget.play().catch(() => undefined);
                              }}
                              className={`h-full w-full object-cover ${isMe && peer.cameraFacing !== 'environment' ? '-scale-x-100' : ''}`}
                            />
                          ) : (
                            <span className="grid h-full w-full place-items-center bg-[#06231F]">
                              <RoomAvatar src={avatarFor(peer)} name={peer.name} fallbackClass="text-lg font-extrabold text-[#F3CF68]" />
                            </span>
                          )}
                        </span>
                        <span className="absolute inset-x-1 bottom-1 flex items-center justify-center gap-1 rounded-md bg-[#021417]/82 px-1.5 py-0.5 backdrop-blur-sm shadow">
                          {micOpen ? (
                            <Mic className={`h-2.5 w-2.5 shrink-0 ${isSpeakingNow ? 'text-[#3EF2DF]' : 'text-emerald-400'}`} />
                          ) : (
                            <MicOff className="h-2.5 w-2.5 shrink-0 text-red-400" />
                          )}
                          <span className="truncate text-[9px] font-extrabold text-white lg:text-[10px]">
                            {peer.name}
                            {isMe ? (lang === 'ar' ? ' (أنت)' : lang === 'de' ? ' (du)' : ' (you)') : ''}
                          </span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              ) : null}

              {/* Main display column — the stage screen content fills the luminous blue-cyan wall edge to edge */}
              <div className="relative h-full min-h-0 min-w-0 flex-1 flex flex-col justify-between overflow-hidden">
                  {/* Keep ScreenShareStage mounted whenever ctx.activeScreenShare exists so switching layoutMode NEVER resets whiteboard state */}
                  {ctx.activeScreenShare ? (
                    <div className={effectiveLayoutMode === 'presentation' ? 'min-h-0 w-full flex-1 flex flex-col' : 'hidden'}>
                      <ScreenShareStage
                        lang={lang}
                        activeShare={ctx.activeScreenShare}
                        isMine={isMyScreenShare}
                        isHost={isHost}
                        locked={ctx.screenShareLocked}
                        hasPresentationAudio={ctx.hasPresentationAudio}
                        remoteStream={ctx.remoteScreenStream}
                        localStream={ctx.localScreenStream}
                        frame={ctx.screenFrame}
                        newsState={ctx.newsState}
                        mediaState={ctx.mediaState}
                        presenter={presenter}
                        presenterPeer={presenterPeer}
                        onStopMine={() => presenter.stopPresenting()}
                        onHostForceStop={() => ctx.hostForceStopScreenShare(ctx.activeScreenShare?.sharerUserId)}
                        onHostToggleLock={() => ctx.hostForceStopScreenShare(undefined, !ctx.screenShareLocked)}
                        onOpenBoardEditor={() => {
                          setShareBoardEditMode(true);
                          setSharePickerOpen(true);
                        }}
                      />
                    </div>
                  ) : null}

                  {/* Speaker-Focused Stage when NOT in Presentation mode (cameras active, grid toggle, or audio spotlight) */}
                  {!hasShare || effectiveLayoutMode !== 'presentation' ? (
                    anyVideoActive || effectiveLayoutMode === 'grid' || (hasShare && effectiveLayoutMode === 'speaker') ? (
                      <div className="flex-1 flex flex-col justify-center py-1">
                        <ParticipantVideoGrid
                          lang={lang}
                          peers={speakers}
                          myUserId={ctx.myUserId}
                          localCameraStream={ctx.localCameraStream}
                          remoteCameraStreams={ctx.remoteCameraStreams}
                          cameraEnabledPeers={ctx.cameraEnabledPeers}
                          lockedCameraUserIds={ctx.lockedCameraUserIds}
                          cameraAllLocked={ctx.cameraAllLocked}
                          micMutedPeers={ctx.micMutedPeers}
                          myMicOn={ctx.micState === 'on'}
                          mySpeaking={speakingPulse}
                          speakingPeers={speakingPeers}
                          layoutMode={effectiveLayoutMode}
                          hasActiveScreenShare={false}
                          canFlipCamera={canFlipCamera}
                          onFlipCamera={() => void ctx.switchCameraFacing()}
                          onSelectPeer={(p) => setSelectedPeer(p)}
                        />
                      </div>
                    ) : (
                      /* Audio-Only Luminous Auditorium Stage Spotlight */
                      <div className="relative flex flex-1 flex-col items-center justify-center overflow-hidden rounded-2xl border border-white/8 bg-[radial-gradient(ellipse_at_top,rgba(243,207,104,0.14),rgba(4,28,31,0.92)_62%)] px-3 py-5">
                        <div className="pointer-events-none absolute inset-0" aria-hidden="true">
                          <div className="absolute left-[14%] -top-4 h-44 w-16 -rotate-[16deg] bg-gradient-to-b from-[#9AE6FF]/16 via-[#3EF2DF]/5 to-transparent blur-[2px]" />
                          <div className="absolute right-[14%] -top-4 h-44 w-16 rotate-[16deg] bg-gradient-to-b from-[#9AE6FF]/16 via-[#3EF2DF]/5 to-transparent blur-[2px]" />
                          <div className="absolute left-1/2 -top-2 h-48 w-44 -translate-x-1/2 bg-gradient-to-b from-[#F3CF68]/18 via-[#E5B94F]/6 to-transparent blur-md" />
                        </div>

                        <div className="relative flex flex-wrap items-end justify-center gap-4 pt-3 pb-4">
                          {stageRowSpeakers.map(renderSpeakerAvatarCard)}
                          {speakers.length === 0 ? (
                            <p className="py-8 text-xs font-semibold text-white/55">{t.stage} — …</p>
                          ) : null}
                        </div>

                        {extraStageSpeakers.length > 0 ? (
                          <div className="relative mb-3 flex flex-wrap items-center justify-center gap-3">
                            {extraStageSpeakers.map(renderSpeakerAvatarCard)}
                          </div>
                        ) : null}

                        {/* Listener Stage CTA vs Stage Quick Controls */}
                        {!isStage ? (
                          <div className="relative mt-1 text-center">
                            {room.allowRequests === false ? (
                              <p className="py-2 text-xs font-semibold text-white/60">{t.reqDisabled}</p>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setReqSheet(true)}
                                className="group inline-flex flex-col items-center"
                              >
                                <span className="relative grid h-[74px] w-[74px] place-items-center rounded-full bg-[radial-gradient(circle,rgba(243,207,104,0.42),rgba(229,185,79,0.08)_72%)] ring-2 ring-[#FCE188]/85 shadow-[0_0_32px_rgba(243,207,104,0.42)] transition-transform duration-200 group-hover:scale-105">
                                  <GoldStudioMicSvg className="relative h-13 w-13 drop-shadow-[0_0_12px_rgba(243,207,104,0.65)]" />
                                </span>
                                <span className="mt-2 text-xs font-extrabold text-white">{t.tapToSpeak}</span>
                                <span className="text-[11px] font-bold text-[#F3CF68]">{t.joinStage}</span>
                              </button>
                            )}
                          </div>
                        ) : ctx.myRole === 'speaker' ? (
                          <div className="relative mt-2 flex flex-wrap items-center justify-center gap-2">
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
                          </div>
                        ) : null}
                      </div>
                    )
                  ) : null}

                  {/* Mic / Camera Error Banners with Retry paths */}
                  {isStage && ctx.micState === 'error' && ctx.micError ? (
                    <div className="mt-2 flex items-center justify-between gap-2 rounded-2xl border border-amber-400/50 bg-amber-950/85 px-3.5 py-2 text-xs font-semibold text-amber-200">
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

                  {isStage && ctx.cameraState === 'error' && ctx.cameraError ? (
                    <div className="mt-2 flex items-center justify-between gap-2 rounded-2xl border border-amber-400/50 bg-amber-950/85 px-3.5 py-2 text-xs font-semibold text-amber-200">
                      <span className="min-w-0">{ctx.cameraError}</span>
                      <button
                        type="button"
                        onClick={() => void ctx.toggleCamera()}
                        className="shrink-0 rounded-full bg-[#E5B94F] px-3 py-1 text-[11px] font-extrabold text-[#041B18]"
                      >
                        {t.retryCam}
                      </button>
                    </div>
                  ) : null}
                  {/* Collapsible Presentation Sidebar (PDF / PPTX / Word .docx / Text / Multi-page Board) — 100% overlay inside the screen so collapsing returns ALL width */}
                  {hasShare && effectiveLayoutMode === 'presentation' ? (
                    <AuditoriumRightRail
                      lang={lang}
                      presenter={presenter}
                      isMyShare={isMyScreenShare}
                      collapsed={rightRailCollapsed}
                      onToggleCollapse={() => setRightRailCollapsed((v) => !v)}
                    />
                  ) : null}
                </div>
              </div>
            </div>

            {/* ======== FOREGROUND AUDIENCE SEATING — floating slim chips over the unified room ======== */}
            <AuditoriumSeatingArena
              layout="unified"
              lang={lang}
              roomId={room.id}
              roomCapacity={room.capacity || 12}
              totalParticipants={ctx.participants.length}
              listeners={listeners}
              speakingQueue={ctx.queue}
              myUserId={ctx.myUserId}
              myRole={ctx.myRole}
              myPersonaId={myPersonaId}
              micMutedPeers={ctx.micMutedPeers}
              seatOccupancy={ctx.seatOccupancy}
              onSelectParticipant={(p) => setSelectedPeer(p)}
              onOpenPersonaPicker={() => {
                setPendingSeatId(null);
                setPickerError(null);
                setPersonaPickerOpen(true);
              }}
            />
          </div>

          {/* Mobile Inline Chat Preview + Quick Input (Preserved cleanly on < lg screens) */}
          <div className="relative z-10 border-t border-white/8 bg-[#021316] px-3 pt-2 pb-1.5 lg:hidden">
            {ctx.chat.length > 0 ? (
              (() => {
                const lastMsg = ctx.chat[ctx.chat.length - 1];
                return (
                  <button
                    type="button"
                    onClick={() => setMobileChatOpen(true)}
                    className="mb-1.5 flex w-full items-center gap-2 px-1 py-0.5 text-start"
                  >
                    <span className="h-7 w-7 shrink-0 overflow-hidden rounded-full border border-white/20 bg-[#064E42]">
                      <RoomAvatar
                        src={lastMsg.username ? usernameAvatarUrl(lastMsg.username) : ''}
                        name={lastMsg.name}
                        fallbackClass="text-[10px] font-bold text-[#F3CF68]"
                      />
                    </span>
                    <span className="min-w-0 flex-1 truncate text-xs text-white/90">
                      <strong className="me-1.5 font-extrabold text-[#F3CF68]">{lastMsg.name}:</strong>
                      {lastMsg.text}
                    </span>
                  </button>
                );
              })()
            ) : null}

            <div className="flex items-center gap-2 rounded-full border border-white/15 bg-[#061A26]/90 px-3 py-1">
              <MessageSquare className="h-3.5 w-3.5 shrink-0 text-white/60" />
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
                className="grid h-7 w-7 shrink-0 place-items-center rounded-full border border-white/15 bg-[#0A2532] text-white hover:bg-[#3EF2DF] hover:text-[#041B18]"
                aria-label={t.send}
              >
                <Send className="h-3 w-3 rtl:-scale-x-100" />
              </button>
            </div>
          </div>

          {/* ======== BOTTOM AUDITORIUM CONTROL DOCK (Matches 1000456481.png Bottom Bar) ======== */}
          <div className="relative z-20 flex flex-wrap items-center justify-between gap-2 border-t border-[#3EF2DF]/22 bg-[#021216]/95 px-3 py-2.5 backdrop-blur-md sm:px-5">
            {/* Left: Room Link Quick Button + Helper Callout */}
            <div className="relative flex items-center">
              {linkTooltipVisible && (
                <div className="hidden sm:block absolute bottom-full start-0 mb-2 whitespace-nowrap rounded-lg border border-white/15 bg-[#041F23]/95 px-2.5 py-1 text-[10px] font-semibold text-white/90 shadow-lg">
                  {t.roomLinkHint}
                </div>
              )}
              <button
                type="button"
                onClick={() => void openInvite('link')}
                className="inline-flex items-center gap-2 rounded-xl border border-[#3EF2DF]/50 bg-[#05292C] px-3 py-2 text-xs font-extrabold text-white shadow transition hover:border-[#3EF2DF] hover:bg-[#083B3E]"
                title={t.roomLinkHint}
              >
                <Link2 className="h-4 w-4 text-[#3EF2DF]" />
                <span className="hidden sm:inline">{t.roomLinkBtn}</span>
              </button>
            </div>

            {/* Center: Frosted Dock Capsule */}
            <div className="flex flex-wrap items-center justify-center gap-1.5 rounded-2xl border border-white/12 bg-[#052024]/90 px-2.5 py-1.5 shadow-inner sm:gap-2.5 sm:px-4">
              {/* STRICT SECURITY: Listeners NEVER see active mic/camera publish controls */}
              {isStage ? (
                <>
                  <button
                    type="button"
                    onClick={() => void ctx.toggleMic()}
                    className="flex items-center gap-1.5 rounded-xl px-2 py-1 transition hover:bg-white/8"
                    title={ctx.micState === 'on' ? t.micOn : t.micOff}
                    aria-pressed={ctx.micState === 'on'}
                  >
                    <span
                      className={`grid h-8 w-8 place-items-center rounded-full transition ${
                        ctx.micState === 'on'
                          ? 'bg-[#075145] text-[#34D399] ring-2 ring-[#34D399]/50 shadow-[0_0_12px_rgba(52,211,153,0.4)]'
                          : 'bg-white/10 text-white'
                      }`}
                    >
                      {ctx.micState === 'on' ? <Mic className="h-4 w-4" /> : <MicOff className="h-4 w-4" />}
                    </span>
                    <span className="hidden md:inline text-[11px] font-bold text-white/90">
                      {ctx.micState === 'on' ? t.micOn : t.micOff}
                    </span>
                  </button>

                  {/* Camera Toggle right beside Microphone */}
                  <button
                    type="button"
                    disabled={ctx.cameraState === 'requesting' || (ctx.cameraLocked && !isHost)}
                    onClick={() => void ctx.toggleCamera()}
                    className="flex items-center gap-1.5 rounded-xl px-2 py-1 transition hover:bg-white/8 disabled:opacity-60"
                    title={
                      ctx.cameraLocked && !isHost
                        ? t.camLocked
                        : ctx.cameraState === 'on'
                          ? t.camOn
                          : t.camOff
                    }
                    aria-pressed={ctx.cameraState === 'on'}
                  >
                    <span
                      className={`grid h-8 w-8 place-items-center rounded-full transition ${
                        ctx.cameraLocked && !isHost
                          ? 'border border-amber-400/40 bg-amber-500/15 text-amber-300'
                          : ctx.cameraState === 'on'
                            ? 'bg-[#075145] text-[#3EF2DF] ring-2 ring-[#3EF2DF]/50'
                            : ctx.cameraState === 'error'
                              ? 'bg-amber-500/20 text-amber-200 ring-1 ring-amber-400/50'
                              : 'bg-white/10 text-white'
                      }`}
                    >
                      {ctx.cameraState === 'requesting' ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : ctx.cameraLocked && !isHost ? (
                        <Lock className="h-4 w-4" />
                      ) : ctx.cameraState === 'on' ? (
                        <Video className="h-4 w-4" />
                      ) : (
                        <VideoOff className="h-4 w-4" />
                      )}
                    </span>
                    <span className="hidden md:inline text-[11px] font-bold text-white/90">
                      {ctx.cameraLocked && !isHost
                        ? t.camLocked
                        : ctx.cameraState === 'requesting'
                          ? t.camOpening
                          : ctx.cameraState === 'on'
                            ? t.camOn
                            : t.camOff}
                    </span>
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  disabled={room.allowRequests === false}
                  onClick={() => (ctx.requestState === 'pending' ? void ctx.cancelRequest() : setReqSheet(true))}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5B94F]/60 bg-[#E5B94F]/15 px-3 py-1.5 text-xs font-extrabold text-[#F3CF68] transition hover:bg-[#E5B94F]/25 disabled:opacity-45"
                >
                  <Hand className="h-4 w-4" />
                  <span>{ctx.requestState === 'pending' ? t.reqCancel : t.tapToSpeak}</span>
                </button>
              )}

              <span className="hidden sm:inline-block h-6 w-px bg-white/15" aria-hidden="true" />

              {/* Invite */}
              <button
                type="button"
                onClick={() => void openInvite('friends')}
                className="flex flex-col items-center gap-0.5 rounded-xl px-2 py-1 text-white/85 hover:bg-white/8 hover:text-white"
                title={t.invite}
              >
                <Users className="h-4 w-4" />
                <span className="text-[9.5px] font-bold">{t.invite}</span>
              </button>

              {/* Chat (Mobile sheet OR Desktop collapsible drawer) */}
              <button
                type="button"
                onClick={() => setMobileChatOpen((v) => !v)}
                className="relative flex flex-col items-center gap-0.5 rounded-xl px-2 py-1 text-white/85 hover:bg-white/8 hover:text-white lg:hidden"
                title={t.chat}
              >
                <MessageSquare className="h-4 w-4" />
                {ctx.unreadChatCount > 0 ? (
                  <span className="absolute end-0.5 top-0 grid h-4 min-w-4 place-items-center rounded-full bg-[#E5B94F] px-1 text-[9px] font-extrabold text-[#041B18]">
                    {ctx.unreadChatCount > 9 ? '9+' : ctx.unreadChatCount}
                  </span>
                ) : null}
                <span className="text-[9.5px] font-bold">{t.chat}</span>
              </button>
              <button
                type="button"
                onClick={() => toggleDesktopPanel('chat')}
                className={`hidden lg:flex relative flex-col items-center gap-0.5 rounded-xl px-2 py-1 transition ${
                  desktopSidebarOpen && desktopTab === 'chat'
                    ? 'bg-[#074441] text-[#3EF2DF]'
                    : 'text-white/85 hover:bg-white/8 hover:text-white'
                }`}
                title={t.chat}
              >
                <MessageSquare className="h-4 w-4" />
                {ctx.unreadChatCount > 0 ? (
                  <span className="absolute end-0.5 top-0 grid h-4 min-w-4 place-items-center rounded-full bg-[#E5B94F] px-1 text-[9px] font-extrabold text-[#041B18]">
                    {ctx.unreadChatCount > 9 ? '9+' : ctx.unreadChatCount}
                  </span>
                ) : null}
                <span className="text-[9.5px] font-bold">{t.chat}</span>
              </button>

              {/* Vocabulary (Mobile modal OR Desktop collapsible drawer) */}
              <button
                type="button"
                onClick={() => setVocabModalOpen(true)}
                className="relative flex flex-col items-center gap-0.5 rounded-xl px-2 py-1 text-[#F3CF68] hover:bg-white/8 lg:hidden"
                title={t.vocab}
              >
                <BookOpen className="h-4 w-4" />
                {ctx.vocab.length > 0 ? (
                  <span className="absolute end-0.5 top-0 grid h-4 min-w-4 place-items-center rounded-full bg-[#3EF2DF] px-1 text-[9px] font-extrabold text-[#041B18]">
                    {ctx.vocab.length}
                  </span>
                ) : null}
                <span className="text-[9.5px] font-bold">{t.vocab}</span>
              </button>
              <button
                type="button"
                onClick={() => toggleDesktopPanel('vocab')}
                className={`hidden lg:flex relative flex-col items-center gap-0.5 rounded-xl px-2 py-1 transition ${
                  desktopSidebarOpen && desktopTab === 'vocab'
                    ? 'bg-[#074441] text-[#F3CF68]'
                    : 'text-[#F3CF68]/90 hover:bg-white/8 hover:text-[#F3CF68]'
                }`}
                title={t.vocab}
              >
                <BookOpen className="h-4 w-4" />
                {ctx.vocab.length > 0 ? (
                  <span className="absolute end-0.5 top-0 grid h-4 min-w-4 place-items-center rounded-full bg-[#3EF2DF] px-1 text-[9px] font-extrabold text-[#041B18]">
                    {ctx.vocab.length}
                  </span>
                ) : null}
                <span className="text-[9.5px] font-bold">{t.vocab}</span>
              </button>

              {/* Whiteboard lives ONLY inside the Share Screen picker (single entry point, no duplicate dock icon) */}

              {/* Share Screen (Gold-framed primary presentation button matching reference) */}
              <button
                type="button"
                onClick={handleShareButtonClick}
                disabled={(!isHost && ctx.screenShareLocked && !isMyScreenShare) || (hasShare && !isMyScreenShare)}
                className={`flex flex-col items-center gap-0.5 rounded-xl border px-2.5 py-1 transition disabled:opacity-45 disabled:cursor-not-allowed ${
                  isMyScreenShare
                    ? 'border-red-400 bg-red-600/85 text-white shadow'
                    : hasShare && !isMyScreenShare
                      ? 'border-white/20 bg-white/5 text-white/50'
                      : ctx.screenRequestState === 'pending'
                        ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                        : 'border-[#E5B94F]/85 bg-[#092C2B] text-[#F3CF68] shadow-[0_0_16px_rgba(229,185,79,0.22)] hover:bg-[#0D3B39]'
                }`}
                title={
                  isMyScreenShare
                    ? t.forceStopShare
                    : hasShare && !isMyScreenShare
                      ? t.shareBusyToast
                      : t.shareBtn
                }
              >
                {(ctx.screenShareLocked && !isHost && !isMyScreenShare) || (hasShare && !isMyScreenShare) ? (
                  <Lock className="h-4 w-4" />
                ) : (
                  <MonitorUp className="h-4 w-4" />
                )}
                <span className="text-[9.5px] font-extrabold">
                  {isMyScreenShare ? t.forceStopShare : t.shareBtn}
                </span>
              </button>

              {/* More Menu */}
              <button
                type="button"
                onClick={() => setMoreSheetOpen(true)}
                className="relative flex flex-col items-center gap-0.5 rounded-xl px-2 py-1 text-white/85 hover:bg-white/8 hover:text-white"
                title={t.more}
              >
                <MoreHorizontal className="h-4 w-4" />
                {ctx.recordingState?.status === 'recording' ? (
                  <span className="absolute end-1 top-1 h-2 w-2 rounded-full bg-red-500" />
                ) : null}
                <span className="text-[9.5px] font-bold">{t.more}</span>
              </button>
            </div>

            {/* Right: Crimson Leave Room pill matching reference */}
            <button
              type="button"
              onClick={handleLeavePress}
              className="inline-flex items-center gap-2 rounded-xl border border-red-400/50 bg-gradient-to-b from-red-600 to-red-800 px-3.5 py-2 text-xs font-extrabold text-white shadow-lg transition hover:brightness-110"
              title={t.leave}
            >
              <PhoneOff className="h-4 w-4" />
              <span className="hidden sm:inline">{t.leave}</span>
            </button>
          </div>

          {/* ======== OVERLAYS: PENDING / INVITES / WELCOME / TOASTS / CLOSED ======== */}
          {!isStage && ctx.requestState === 'pending' ? (
            <div className="absolute inset-0 z-30 flex items-center justify-center bg-[#04181D]/78 px-5 backdrop-blur-md">
              <div className="relative mt-14 w-full max-w-[310px] rounded-[28px] border border-white/15 bg-gradient-to-b from-[#07262F]/95 via-[#061D26]/95 to-[#05161F]/95 px-6 pb-6 pt-16 text-center shadow-[0_26px_70px_rgba(0,0,0,0.65)]">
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

          {ctx.incomingCameraInvite ? (
            <div className="absolute inset-0 z-[36] flex items-center justify-center bg-[#04181D]/82 px-5 backdrop-blur-md">
              <div className="w-full max-w-[320px] rounded-[28px] border border-[#3EF2DF]/55 bg-[#07292E]/95 px-6 py-6 text-center shadow-[0_24px_65px_rgba(0,0,0,0.7)]">
                <div className="mx-auto mb-3 grid h-14 w-14 place-items-center rounded-full bg-[#064E42] text-[#3EF2DF] ring-2 ring-[#3EF2DF]/50">
                  <Video className="h-7 w-7" />
                </div>
                <p className="text-base font-extrabold text-[#F3CF68]">{t.camInviteTitle}</p>
                <p className="mt-2 text-xs leading-relaxed text-white/85">
                  <strong className="text-white">{ctx.incomingCameraInvite.byName}</strong> {t.camInviteSub}
                </p>
                <div className="mt-5 space-y-2.5">
                  <button
                    type="button"
                    disabled={camInviteBusy}
                    onClick={() => {
                      setCamInviteBusy(true);
                      void ctx.respondCameraInviteAction('accepted').finally(() => setCamInviteBusy(false));
                    }}
                    className="flex w-full items-center justify-center gap-2 rounded-full bg-gradient-to-r from-[#3EF2DF] to-[#23C2B2] py-2.5 text-sm font-extrabold text-[#041B18] shadow-lg disabled:opacity-50"
                  >
                    {camInviteBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Video className="h-4 w-4" />}
                    <span>{t.camInviteAccept}</span>
                  </button>
                  <button
                    type="button"
                    disabled={camInviteBusy}
                    onClick={() => {
                      setCamInviteBusy(true);
                      void ctx.respondCameraInviteAction('declined').finally(() => setCamInviteBusy(false));
                    }}
                    className="w-full rounded-full border border-white/25 bg-white/5 py-2.5 text-xs font-bold text-white/85 hover:bg-white/10 disabled:opacity-50"
                  >
                    {t.camInviteDecline}
                  </button>
                </div>
              </div>
            </div>
          ) : null}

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

          {ctx.cameraInviteSentToast ? (
            <div className="absolute inset-x-4 top-16 z-30 rounded-2xl border border-[#3EF2DF]/45 bg-[#062924]/95 px-4 py-2.5 text-center text-xs font-semibold text-[#3EF2DF] shadow-lg">
              {ctx.cameraInviteSentToast}
            </div>
          ) : null}
          {ctx.cameraInviteResultToast ? (
            <div className="absolute inset-x-4 top-16 z-30 rounded-2xl border border-[#E5B94F]/45 bg-[#062924]/95 px-4 py-2.5 text-center text-xs font-semibold text-white shadow-lg">
              <strong className="text-[#F3CF68]">{ctx.cameraInviteResultToast.name}</strong>{' '}
              ({ctx.cameraInviteResultToast.decision === 'accepted' ? t.approve : t.decline})
            </div>
          ) : null}
          {ctx.cameraModerationToast ? (
            <div className="absolute inset-x-4 top-16 z-30 rounded-2xl border border-amber-400/50 bg-[#2A190C]/95 px-4 py-2.5 text-center text-xs font-semibold text-amber-200 shadow-lg">
              {ctx.cameraModerationToast}
            </div>
          ) : null}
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

        {/* ======== DESKTOP COLLAPSIBLE SIDEBAR (Chat | Vocab | Queue) ======== */}
        {desktopSidebarOpen ? (
          <aside className="hidden lg:flex lg:flex-col rounded-[28px] bg-[#04191D] text-white border border-[#3EF2DF]/25 shadow-2xl overflow-hidden max-h-[760px]">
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
              <button
                type="button"
                onClick={() => setDesktopSidebarOpen(false)}
                className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-white/8 text-white/70 hover:text-white"
                aria-label={t.close}
              >
                <X className="h-3.5 w-3.5" />
              </button>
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
        ) : null}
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

      {/* ======== ROOM VOCABULARY MODAL ======== */}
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
                        void ctx.hostDemote(selectedPeer.userId);
                        setSelectedPeer(null);
                      }}
                      className="flex w-full items-center justify-center gap-2 rounded-full bg-[#F8F6EF] dark:bg-[#041B18] border border-[#064E42]/20 py-2.5 text-xs font-extrabold text-[#071C2B] dark:text-white"
                    >
                      <Users className="h-4 w-4" /> {t.demote}
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        void ctx.inviteCamera(selectedPeer.userId);
                        setSelectedPeer(null);
                      }}
                      className="flex w-full items-center justify-center gap-2 rounded-full bg-[#064E42]/12 dark:bg-[#3EF2DF]/15 border border-[#3EF2DF]/35 py-2.5 text-xs font-extrabold text-[#064E42] dark:text-[#3EF2DF]"
                    >
                      <Video className="h-4 w-4" /> {t.inviteCam}
                    </button>

                    {(ctx.cameraEnabledPeers[selectedPeer.userId] || selectedPeer.cameraEnabled) ? (
                      <button
                        type="button"
                        onClick={() => {
                          void ctx.hostStopCamera(selectedPeer.userId);
                          setSelectedPeer(null);
                        }}
                        className="flex w-full items-center justify-center gap-2 rounded-full bg-amber-500/15 py-2.5 text-xs font-extrabold text-amber-700 dark:text-amber-300"
                      >
                        <VideoOff className="h-4 w-4" /> {t.stopCam}
                      </button>
                    ) : null}

                    {(() => {
                      const peerCamLocked = Boolean(
                        selectedPeer.cameraLocked || ctx.lockedCameraUserIds.includes(selectedPeer.userId)
                      );
                      return (
                        <button
                          type="button"
                          onClick={() => {
                            void ctx.hostToggleCameraLock(selectedPeer.userId, !peerCamLocked);
                            setSelectedPeer(null);
                          }}
                          className="flex w-full items-center justify-center gap-2 rounded-full bg-[#F8F6EF] dark:bg-[#041B18] border border-[#064E42]/20 py-2.5 text-xs font-extrabold text-[#071C2B] dark:text-white"
                        >
                          {peerCamLocked ? <Unlock className="h-4 w-4" /> : <Lock className="h-4 w-4" />}
                          <span>{peerCamLocked ? t.unlockCam : t.lockCam}</span>
                        </button>
                      );
                    })()}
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
              <div className="space-y-2">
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

                <label className="flex items-center gap-2 text-xs font-semibold text-[#52615D] dark:text-[#A9C9C3]">
                  <input
                    type="checkbox"
                    checked={ctx.cameraAllLocked}
                    onChange={(e) => void ctx.hostToggleCameraLock(undefined, e.target.checked)}
                    className="h-4 w-4 accent-[#064E42]"
                  />
                  <span className="flex items-center gap-1.5">
                    {ctx.cameraAllLocked ? <Lock className="h-3.5 w-3.5 text-amber-500" /> : <Unlock className="h-3.5 w-3.5" />}
                    {t.lockAllCamsLbl}
                  </span>
                </label>
              </div>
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

      {/* ======== EXTENDED INVITE & SHAREABLE ROOM LINK MODAL ======== */}
      <InviteShareModal
        open={inviteOpen}
        onClose={() => setInviteOpen(false)}
        lang={lang}
        roomId={room.id}
        roomTitle={room.title}
        hostName={room.hostName || room.hostUsername || 'Host'}
        scheduledAt={room.scheduledAt}
        friends={friends}
        friendsLoading={friendsLoading}
        canManageLinks={canMod}
        initialTab={inviteTab}
      />

      {/* ======== SEAT + PERSONA SELECTION MODAL (§5b canonical hall picker) ======== */}
      <SeatPersonaPickerModal
        open={personaPickerOpen}
        lang={lang}
        occupancy={ctx.seatOccupancy}
        myUserId={ctx.myUserId}
        mySeatId={ctx.mySeatId}
        preselectedSeatId={pendingSeatId}
        busy={pickerBusy}
        errorText={pickerError}
        mandatory={!ctx.mySeatId}
        onPickSeat={(seatId) => {
          setPendingSeatId(seatId);
          setPickerError(null);
        }}
        onConfirm={handleConfirmSeat}
        onClose={closeSeatPicker}
      />

      {/* ======== REQUEST TO SPEAK INTRO SHEET ======== */}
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

      {/* ======== HOST EXIT CHOICE MODAL ======== */}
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

      {/* ======== ORGANIZED ROOM MORE MENU ======== */}
      {moreSheetOpen ? (
        <div
          className="fixed inset-0 z-[94] flex items-end justify-center bg-black/60 sm:items-center"
          onClick={() => setMoreSheetOpen(false)}
        >
          <div
            className="w-full max-w-sm rounded-t-[28px] sm:rounded-[28px] bg-[#071C2B] text-white border border-[#3EF2DF]/20 p-5 pb-7 shadow-2xl space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-extrabold text-[#F3CF68]">{t.more}</h3>
              <button type="button" onClick={() => setMoreSheetOpen(false)} className="text-white/70">
                <X className="h-5 w-5" />
              </button>
            </div>

            <button
              type="button"
              onClick={() => {
                setMoreSheetOpen(false);
                setPersonaPickerOpen(true);
              }}
              className="flex w-full items-center gap-3 rounded-2xl border border-[#3EF2DF]/30 bg-[#063235] px-4 py-3 text-xs font-extrabold text-[#3EF2DF] hover:bg-[#084448]"
            >
              <Sparkles className="h-4 w-4 text-[#F3CF68]" />
              <span>{t.choosePersona}</span>
            </button>

            {isStage && canFlipCamera ? (
              <button
                type="button"
                onClick={() => {
                  setMoreSheetOpen(false);
                  void ctx.switchCameraFacing();
                }}
                className="flex w-full items-center gap-3 rounded-2xl border border-white/10 bg-white/5 px-4 py-3 text-xs font-extrabold text-white hover:bg-white/10"
              >
                <SwitchCamera className="h-4 w-4 text-[#3EF2DF]" />
                <span>{t.flipCam}</span>
              </button>
            ) : null}

            {isStage && ctx.videoDevices.cameras.length > 1 ? (
              <label className="block rounded-2xl border border-white/10 bg-white/5 px-4 py-2.5 text-[11px] font-bold text-white/75">
                {t.selectCam}
                <select
                  value={ctx.selectedCameraId}
                  onChange={(e) => {
                    void ctx.selectCameraDevice(e.target.value);
                  }}
                  className="mt-1.5 w-full rounded-xl border border-white/15 bg-[#041B18] px-2.5 py-2 text-xs font-bold text-white"
                >
                  {ctx.videoDevices.cameras.map((d) => (
                    <option key={d.deviceId} value={d.deviceId}>
                      {d.label}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}

            {canMod ? (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setMoreSheetOpen(false);
                    setRecordingModalOpen(true);
                  }}
                  className="flex w-full items-center gap-3 rounded-2xl border border-red-400/35 bg-red-950/35 px-4 py-3 text-xs font-extrabold text-white hover:bg-red-900/40"
                >
                  <Radio className="h-4 w-4 text-red-400" />
                  <span>{t.recControls}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMoreSheetOpen(false);
                    setRecordingsLibOpen(true);
                  }}
                  className="flex w-full items-center gap-3 rounded-2xl border border-white/10 bg-white/5 px-4 py-3 text-xs font-extrabold text-white hover:bg-white/10"
                >
                  <Film className="h-4 w-4 text-[#F3CF68]" />
                  <span>{t.recLibrary}</span>
                </button>
              </>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* ======== MANDATORY RECORDING CONSENT MODAL ======== */}
      <RecordingConsentModal
        lang={lang}
        open={ctx.recordingConsentNeeded}
        recordingState={ctx.recordingState}
        roomTitle={room.title}
        onDecision={ctx.respondRecordingConsent}
      />

      {/* ======== HOST RECORDING CONTROLS MODAL ======== */}
      <HostRecordingModal
        lang={lang}
        open={recordingModalOpen && canMod}
        onClose={() => setRecordingModalOpen(false)}
        recordingState={ctx.recordingState}
        recordingDurationSec={ctx.recordingDurationSec}
        recordingUploadBytes={ctx.recordingUploadBytes}
        recordingError={ctx.recordingError}
        onStartConsent={ctx.startRecording}
        onBeginCapture={ctx.beginRecordingNow}
        onPause={ctx.pauseRecording}
        onResume={ctx.resumeRecording}
        onStop={ctx.stopRecording}
      />

      {/* ======== ROOM RECORDINGS LIBRARY & PLAYBACK MODAL (Host / Moderator Only) ======== */}
      <RecordingsLibraryModal
        lang={lang}
        open={recordingsLibOpen && canMod}
        onClose={() => setRecordingsLibOpen(false)}
        roomId={room.id}
      />

      {/* ======== SCREEN / FILE / LESSON BOARD PICKER ======== */}
      <ScreenSharePickerModal
        lang={lang}
        open={sharePickerOpen}
        onClose={() => setSharePickerOpen(false)}
        nativeSupported={nativeShareSupported}
        captureCaps={ctx.screenCaptureCaps}
        startNativeShare={(opts) => ctx.startNativeScreenShare(room.title, opts)}
        presenter={presenter}
        initialBoardMode={shareBoardEditMode}
      />
    </div>
  );
};
