// DeutschFlow Live Community — Broadcast Smartboard Studio & Multi-Media Stage.
//
// Capabilities:
// 1. 120Hz Coalesced Apple-Pencil Smooth Ink + Chisel Highlighter (O(1) incremental drawing, zero lag).
// 2. Fullscreen PPTX PowerPoint Decks (slides, images, tables, speaker notes, slide audio, jump-to-slide).
// 3. Fullscreen PDF Presenter (crisp rendering, Go-to-Page jump for large PDFs, per-page highlights).
// 4. Draggable & Corner-Resizable Multi-Image Stickers + Spotlight Lightbox Popup (tap to clarify, close to resume collage).
// 5. Full-Board (Fit / Fill) & Resizable Sticker Video Player with WebRTC Audio Broadcast to all participants.
// 6. Natural Box-Free Movable & Scalable Text Annotations + Geometric Shapes + Laser Pointer + Side Zoom/Pan.

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowUpRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Circle,
  Clock,
  Columns2,
  Download,
  Edit3,
  Eraser,
  Eye,
  EyeOff,
  FilePlus2,
  FileText,
  Film,
  Highlighter,
  Image as ImageIcon,
  ImagePlus,
  Lock,
  Maximize,
  Maximize2,
  Mic,
  MicOff,
  Minimize2,
  Minus,
  MonitorUp,
  MousePointer2,
  Palette,
  Pause,
  Pen,
  Play,
  Plus,
  Presentation,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Square,
  Trash2,
  Turtle,
  Type,
  Undo2,
  Unlock,
  User,
  Volume2,
  VolumeX,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { createPortal } from 'react-dom';
import type { ActiveScreenShare, RoomBoardMediaState, RoomNewsState } from '../../services/liveAudioClient';
import type { ScreenFrameState } from '../../services/liveRoomContext';
import { DwNewsStagePanel } from './DwNewsStagePanel';
import {
  detectScreenCaptureCapabilities,
  type ScreenCaptureCapabilities,
} from '../../services/audioDeviceManager';
import type { UILanguage } from '../../types/media';
import { createPcmWorkletCapture, type PcmCaptureHandle } from '../../services/audioWorkletCapture';
import type {
  AudioDiagnosticCategory,
  AudioDiagnosticEventType,
  AudioDiagnosticSeverity,
  AudioRouteKind,
  PresentationBudget,
} from '../../services/audioDiagnostics';
import {
  parsePptxFile,
  renderPptxSlideToCanvas,
  revokePptxDeck,
  type ParsedPptxDeck,
} from './pptxParser';
import {
  parseDocxFile,
  renderDocxPageToCanvas,
  type ParsedDocxDocument,
} from './docxParser';
import {
  alignSlowNewsEpisode,
  fetchSlowNews,
  type SlowNewsItem,
} from '../../services/phase3Api';

const T_SHARE = {
  ar: {
    shareTitle: 'مشاركة الشاشة والسبورة والعروض',
    shareSubtitle: 'اختر مشاركة شاشتك أو سبورة تفاعلية أو عرض PowerPoint أو PDF أو صور وفيديو',
    nativeTitle: 'مشاركة شاشة الجهاز / التبويب',
    nativeSub: 'بث حي مع صوت التبويب لنافذة المتصفح أو الشاشة كاملة',
    nativeAudioToggle: 'تضمين صوت التبويب / النظام (معزول عن الميكروفون)',
    nativeUnsupported: 'متصفح هذا الجهاز لا يدعم بث شاشة النظام مباشرة — استخدم السبورة أو العروض بالأسفل.',
    nativeAndroidHint:
      'متصفح أندرويد لا يتيح واجهة getDisplayMedia لبث شاشة النظام عبر الويب (يتطلب تطبيق أندرويد أصلي عبر MediaProjection). استخدم السبورة التفاعلية أو PowerPoint / PDF / الفيديو بالأسفل.',
    nativeIosHint:
      'متصفح iOS/iPadOS لا يدعم بث شاشة النظام من صفحات الويب؛ استخدم السبورة التفاعلية أو العروض بالأسفل.',
    nativeIframeHint:
      'تم تقييد مشاركة الشاشة داخل الإطار الحالي (display-capture policy) — افتح الرابط في نافذة مستقلة أو استخدم العروض.',
    nativeHttpsHint: 'مشاركة الشاشة تتطلب اتصالاً آمناً (HTTPS).',
    presAudioBadge: 'صوت العرض نشط',
    nativeDenied: 'تم إلغاء اختيار الشاشة أو رفض الإذن.',
    boardTitle: 'سبورة الشرح الذكية (كتابة، ملصقات، فيديو)',
    boardSub: 'قلم سلس، نصوص طبيعية، إضافة صور وفيديو وتحريكها وتصغيرها كملصقات',
    boardInstant: 'فتح السبورة الفارغة فوراً',
    boardWithText: 'تخصيص عنوان ونص للسبورة',
    fileTitle: 'عرض PowerPoint (.pptx) أو Word (.docx) أو PDF أو صور',
    fileSub: 'عرض الشرائح والانتقال لأي صفحة، تظليل النصوص، أو إضافة صور متعددة',
    videoTitle: 'عرض فيديو بصوت واضح للجميع',
    videoSub: 'بث الفيديو والصوت لجميع المشاركين بوضع ملء السبورة أو كملصق قابل للكتابة حوله',
    boardHeadingPlaceholder: 'عنوان الدرس (اختياري)',
    boardBodyPlaceholder: 'اكتب ملاحظات أو أمثلة الدرس هنا (اختياري)...',
    boardStart: 'بدء العرض على السبورة',
    boardUpdate: 'تحديث السبورة',
    themeDark: 'داكن',
    themeEmerald: 'زمردي',
    themeLight: 'ورقي فاتح',
    presentingYou: 'أنت تشارك الآن',
    presentingBy: 'مشاركة شاشة:',
    sharingActive: 'مشاركة نشطة',
    modeScreen: 'شاشة حية',
    modeFile: 'سبورة / عرض',
    stopShare: 'إيقاف المشاركة',
    hostStop: 'إيقاف المشاركة',
    lockRoom: 'قفل المشاركة',
    unlockRoom: 'فتح المشاركة',
    expand: 'ملء الشاشة',
    collapse: 'تصغير',
    toolPen: 'قلم كتابة سلس',
    toolHighlighter: 'قلم تظليل وتمييز',
    toolSelect: 'تحريك وتكبير الملصقات والنصوص',
    toolShapes: 'أشكال',
    toolText: 'إضافة نص',
    toolEraser: 'ممحاة',
    toolLaser: 'مؤشر ليزر',
    toolUndo: 'تراجع',
    toolClearBoard: 'مسح السبورة',
    toolAddImages: 'إضافة صور كملصقات',
    toolVideo: 'فيديو بالصوت',
    toolPptPdf: 'PDF / PowerPoint / Word',
    toolThemeEdit: 'المظهر والنص',
    toolZoomIn: 'تقريب',
    toolZoomOut: 'تبعيد',
    toolZoomReset: 'إعادة 100%',
    layoutFull: 'ملء السبورة',
    layoutFill: 'تعبئة الشاشة',
    layoutSticker: 'تصغير كملصق',
    spotlightZoom: 'تكبير الصورة للشرح',
    spotlightClose: 'عودة للسبورة والملصقات',
    stickersTitle: 'ملصقات',
    textPlaceholder: 'اكتب النص ثم اضغط إضافة…',
    addTextBtn: 'إضافة',
    cancelBtn: 'إلغاء',
    removeImg: 'حذف',
    removeVid: 'إزالة الفيديو',
    goToPage: 'انتقال لصفحة',
    goBtn: 'انتقال',
    slideAudio: 'صوت الشريحة',
    speakerNotes: 'ملاحظات المقدم:',
    loadingFile: 'جاري تجهيز العرض…',
    fileErr: 'تعذر قراءة الملف — جرب PowerPoint (.pptx) أو Word (.docx) أو PDF أو صورة أو فيديو.',
    pptLegacyHint: 'ملفات .ppt القديمة غير مدعومة مباشرة؛ احفظ الملف بصيغة .pptx أو PDF.',
    docLegacyHint: 'ملفات .doc القديمة غير مدعومة مباشرة؛ احفظ الملف بصيغة .docx أو PDF.',
    close: 'إغلاق',
    toolRadial: 'أدوات السبورة',
    toolDwNews: 'أخبار DW البطيئة',
    dwTitle: 'أخبار DW البطيئة',
    dwSubtitle: 'استمع مع النص المتزامن على السبورة',
    dwLoading: 'جاري تحميل الأخبار…',
    dwError: 'تعذر تحميل أخبار DW الآن — حاول لاحقاً.',
    dwNoSync: 'النص المتزامن لهذا الخبر غير متاح حالياً — اختر خبراً آخر.',
    dwPreparing: 'جاري التحضير…',
    dwShowBoard: 'عرض على السبورة ↗',
    dwEndBoard: 'إنهاء العرض',
    dwLiveBoard: 'نص متزامن حي',
    toolAddPage: 'إضافة صفحة جديدة',
    toolDeletePage: 'حذف هذه الصفحة',
    toolCurtain: 'ستارة الشرح',
    toolTimer: 'مؤقت الحصة',
    toolDownload: 'حفظ لقطة PNG',
    templateLabel: 'تخطيط السبورة',
    tplBlank: 'حرة',
    tplGrid: 'مسطرة',
    tplVocab: 'مفردات',
    tplDialogue: 'حوار',
    timerStop: 'إيقاف المؤقت',
    curtainDrag: 'اسحب الستارة للكشف',
    fitPage: 'ملاءمة الصفحة',
    fitWidth: 'ملاءمة العرض',
    newCleanBoard: 'سبورة شرح جديدة',
    backToContent: 'العودة للمحتوى',
    hidePresenterPip: 'إخفاء صورة المقدم',
    showPresenterPip: 'إظهار صورة المقدم',
    pptxFill: 'تعبئة العرض',
  },
  en: {
    shareTitle: 'Share Screen, Whiteboard & Slides',
    shareSubtitle: 'Present your screen, studio whiteboard, PowerPoint (.pptx), PDF, images, or video',
    nativeTitle: 'Share Device Screen / Tab',
    nativeSub: 'Live capture of a browser tab, app window, or entire screen with audio',
    nativeAudioToggle: 'Share tab/system audio (kept separate from mic)',
    nativeUnsupported: 'This browser does not support native display capture — use Whiteboard, PPTX, PDF, Images, or Video below.',
    nativeAndroidHint:
      'Android web browsers do not expose OS-level screen capture (getDisplayMedia); full device broadcasting on Android requires a native app using Android MediaProjection. Use Whiteboard, PPTX/PDF, or Video below.',
    nativeIosHint:
      'iOS/iPadOS web browsers do not allow OS screen capture from web pages. Use Whiteboard, PPTX/PDF, or Video below.',
    nativeIframeHint:
      'Display capture is blocked by the current frame policy — open DeutschFlow directly in its own tab or use Whiteboard/Slides.',
    nativeHttpsHint: 'Display capture requires a secure HTTPS context.',
    presAudioBadge: 'Presentation audio live',
    nativeDenied: 'Screen selection was cancelled or permission was denied.',
    boardTitle: 'Interactive Studio Whiteboard (Ink, Stickers, Video)',
    boardSub: 'Apple-Pencil-smooth ink, free-moving text, pinnable resizable image & video stickers',
    boardInstant: 'Open Blank Whiteboard Now',
    boardWithText: 'Customize Heading & Notes',
    fileTitle: 'Present PowerPoint (.pptx), Word (.docx), PDF, or Images',
    fileSub: 'Full slide decks with jump-to-page, text highlighting, or multi-image collage stickers',
    videoTitle: 'Present Video with Live Room Audio',
    videoSub: 'Broadcast video & audio to everyone fullscreen or as a movable sticker beside notes',
    boardHeadingPlaceholder: 'Lesson title (optional)',
    boardBodyPlaceholder: 'Write lesson notes or examples (optional)...',
    boardStart: 'Start Whiteboard',
    boardUpdate: 'Update Board',
    themeDark: 'Dark',
    themeEmerald: 'Emerald',
    themeLight: 'Ivory',
    presentingYou: 'You are presenting',
    presentingBy: 'Presenting:',
    sharingActive: 'Sharing active',
    modeScreen: 'Live Screen',
    modeFile: 'Whiteboard',
    stopShare: 'Stop Sharing',
    hostStop: 'Stop Share',
    lockRoom: 'Lock Sharing',
    unlockRoom: 'Unlock Sharing',
    expand: 'Fullscreen',
    collapse: 'Collapse',
    toolPen: 'Smooth Pen',
    toolHighlighter: 'Highlighter',
    toolSelect: 'Move & Resize Stickers/Text',
    toolShapes: 'Shapes',
    toolText: 'Add Text',
    toolEraser: 'Eraser',
    toolLaser: 'Laser',
    toolUndo: 'Undo',
    toolClearBoard: 'Clear Board',
    toolAddImages: 'Add Image Stickers',
    toolVideo: 'Video + Audio',
    toolPptPdf: 'PDF / PowerPoint / Word',
    toolThemeEdit: 'Theme & Notes',
    toolZoomIn: 'Zoom In',
    toolZoomOut: 'Zoom Out',
    toolZoomReset: 'Reset 100%',
    layoutFull: 'Full Screen',
    layoutFill: 'Fill Frame',
    layoutSticker: 'Sticker Size',
    spotlightZoom: 'Inspect Fullscreen',
    spotlightClose: 'Return to Board',
    stickersTitle: 'Stickers',
    textPlaceholder: 'Type note & tap Add…',
    addTextBtn: 'Add',
    cancelBtn: 'Cancel',
    removeImg: 'Delete',
    removeVid: 'Remove Video',
    goToPage: 'Go to page',
    goBtn: 'Go',
    slideAudio: 'Slide Audio',
    speakerNotes: 'Speaker Notes:',
    loadingFile: 'Preparing presentation…',
    fileErr: 'Could not load file — try .pptx, .docx, .pdf, image, or video.',
    pptLegacyHint: 'Legacy .ppt format is unsupported; save/export as .pptx or .pdf.',
    docLegacyHint: 'Legacy .doc format is unsupported; save/export as .docx or .pdf.',
    close: 'Close',
    toolRadial: 'Studio Tools',
    toolDwNews: 'DW Slow News',
    dwTitle: 'DW Slow News',
    dwSubtitle: 'Listen with synced text on the board',
    dwLoading: 'Loading episodes…',
    dwError: 'Could not load DW news right now — try later.',
    dwNoSync: 'Synced text unavailable for this episode — pick another.',
    dwPreparing: 'Preparing…',
    dwShowBoard: 'Show on board ↗',
    dwEndBoard: 'End board show',
    dwLiveBoard: 'Live synced text',
    toolAddPage: 'Add New Page',
    toolDeletePage: 'Delete This Page',
    toolCurtain: 'Reveal Curtain',
    toolTimer: 'Lesson Timer',
    toolDownload: 'Save PNG Snapshot',
    templateLabel: 'Board Layout',
    tplBlank: 'Clean',
    tplGrid: 'Lines',
    tplVocab: 'Vocab',
    tplDialogue: 'Dialogue',
    timerStop: 'Stop Timer',
    curtainDrag: 'Drag curtain to reveal',
    fitPage: 'Fit Page',
    fitWidth: 'Fit Width',
    newCleanBoard: 'New clean board',
    backToContent: 'Back to content',
    hidePresenterPip: 'Hide presenter',
    showPresenterPip: 'Show presenter',
    pptxFill: 'Fill Slide',
  },
  de: {
    shareTitle: 'Bildschirm, Tafel & Präsentation teilen',
    shareSubtitle: 'Bildschirm, interaktive Tafel, PowerPoint (.pptx), PDF, Bilder oder Video teilen',
    nativeTitle: 'Bildschirm / Tab teilen',
    nativeSub: 'Live-Übertragung eines Browser-Tabs oder Fensters inkl. Audio',
    nativeAudioToggle: 'Tab-/System-Audio mitübertragen (vom Mikrofon getrennt)',
    nativeUnsupported: 'Dieser Browser unterstützt keine native Bildschirmaufnahme — nutze Tafel, PPTX, PDF, Bilder oder Video unten.',
    nativeAndroidHint:
      'Android-Browser bieten im Web kein getDisplayMedia für System-Bildschirmaufnahmen (für vollständige Mobil-Übertragung wäre eine native Android-App mit MediaProjection nötig). Nutze unten Whiteboard, PPTX/PDF oder Video.',
    nativeIosHint:
      'iOS-/iPadOS-Browser blockieren System-Bildschirmaufnahmen auf Webseiten. Nutze unten Whiteboard, PPTX/PDF oder Video.',
    nativeIframeHint:
      'Bildschirmfreigabe ist durch eine Frame-Richtlinie blockiert — öffne DeutschFlow in einem eigenen Tab.',
    nativeHttpsHint: 'Bildschirmfreigabe erfordert HTTPS.',
    presAudioBadge: 'Präsentations-Audio aktiv',
    nativeDenied: 'Bildschirmauswahl abgebrochen oder Berechtigung verweigert.',
    boardTitle: 'Studio-Whiteboard (Stift, Sticker, Video)',
    boardSub: 'Flüssige Handschrift, beweglicher Text & frei skalierbare Bild-/Video-Sticker',
    boardInstant: 'Leere Tafel sofort öffnen',
    boardWithText: 'Titel & Notizen festlegen',
    fileTitle: 'PowerPoint (.pptx), Word (.docx), PDF oder Bilder zeigen',
    fileSub: 'Folien mit Seitensprung, Textmarker oder mehreren Bild-Stickern',
    videoTitle: 'Video mit Raum-Audio präsentieren',
    videoSub: 'Video & Ton an alle übertragen — Vollbild oder als kompakter Sticker',
    boardHeadingPlaceholder: 'Folientitel (optional)',
    boardBodyPlaceholder: 'Notizen oder Beispiele eingeben (optional)…',
    boardStart: 'Tafel starten',
    boardUpdate: 'Aktualisieren',
    themeDark: 'Dunkel',
    themeEmerald: 'Smaragd',
    themeLight: 'Elfenbein',
    presentingYou: 'Du teilst gerade',
    presentingBy: 'Geteilt von:',
    sharingActive: 'Aktive Freigabe',
    modeScreen: 'Live-Bildschirm',
    modeFile: 'Whiteboard',
    stopShare: 'Teilen beenden',
    hostStop: 'Beenden',
    lockRoom: 'Teilen sperren',
    unlockRoom: 'Entsperren',
    expand: 'Vollbild',
    collapse: 'Verkleinern',
    toolPen: 'Stift',
    toolHighlighter: 'Textmarker',
    toolSelect: 'Verschieben & Skalieren',
    toolShapes: 'Formen',
    toolText: 'Text',
    toolEraser: 'Radierer',
    toolLaser: 'Laser',
    toolUndo: 'Rückgängig',
    toolClearBoard: 'Tafel löschen',
    toolAddImages: 'Bild-Sticker hinzufügen',
    toolVideo: 'Video + Audio',
    toolPptPdf: 'PDF / PowerPoint / Word',
    toolThemeEdit: 'Design & Text',
    toolZoomIn: 'Vergrößern',
    toolZoomOut: 'Verkleinern',
    toolZoomReset: '100%',
    layoutFull: 'Vollbild',
    layoutFill: 'Ausfüllen',
    layoutSticker: 'Sticker-Größe',
    spotlightZoom: 'Großansicht',
    spotlightClose: 'Zurück zur Tafel',
    stickersTitle: 'Sticker',
    textPlaceholder: 'Text eingeben…',
    addTextBtn: 'Hinzufügen',
    cancelBtn: 'Abbrechen',
    removeImg: 'Entfernen',
    removeVid: 'Video entfernen',
    goToPage: 'Gehe zu Seite',
    goBtn: 'Los',
    slideAudio: 'Folien-Audio',
    speakerNotes: 'Vortragsnotizen:',
    loadingFile: 'Wird vorbereitet…',
    fileErr: 'Datei konnte nicht geladen werden — bitte .pptx, .docx, .pdf, Bild oder Video wählen.',
    pptLegacyHint: 'Altes .ppt-Format wird nicht unterstützt — bitte als .pptx oder .pdf speichern.',
    docLegacyHint: 'Altes .doc-Format wird nicht unterstützt — bitte als .docx oder .pdf speichern.',
    close: 'Schließen',
    toolRadial: 'Tafel-Werkzeuge',
    toolDwNews: 'DW Langsame Nachrichten',
    dwTitle: 'DW Langsame Nachrichten',
    dwSubtitle: 'Mit synchronem Text auf der Tafel',
    dwLoading: 'Beiträge werden geladen…',
    dwError: 'DW-Nachrichten konnten nicht geladen werden.',
    dwNoSync: 'Kein synchroner Text für diesen Beitrag verfügbar.',
    dwPreparing: 'Wird vorbereitet…',
    dwShowBoard: 'Auf der Tafel zeigen ↗',
    dwEndBoard: 'Tafelshow beenden',
    dwLiveBoard: 'Live-synchroner Text',
    toolAddPage: 'Neue Seite',
    toolDeletePage: 'Diese Seite löschen',
    toolCurtain: 'Abdeckvorhang',
    toolTimer: 'Unterrichts-Timer',
    toolDownload: 'PNG speichern',
    templateLabel: 'Tafel-Layout',
    tplBlank: 'Frei',
    tplGrid: 'Liniert',
    tplVocab: 'Vokabeln',
    tplDialogue: 'Dialog',
    timerStop: 'Timer stoppen',
    curtainDrag: 'Zum Aufdecken ziehen',
    fitPage: 'Ganze Seite',
    fitWidth: 'Seitenbreite',
    newCleanBoard: 'Neue freie Tafel',
    backToContent: 'Zurück zum Inhalt',
    hidePresenterPip: 'Präsentator ausblenden',
    showPresenterPip: 'Präsentator anzeigen',
    pptxFill: 'Folie füllen',
  },
} as const;

export type DrawTool = 'pen' | 'highlighter' | 'select' | 'eraser' | 'shape' | 'text' | 'laser';
export type ShapeKind = 'line' | 'arrow' | 'rect' | 'circle';
export type BoardTheme = 'dark' | 'emerald' | 'light';
export type BoardTemplate = 'blank' | 'grid' | 'vocab' | 'dialogue';
export type VideoFitMode = 'contain' | 'cover' | 'sticker';

export interface BoardPageData {
  heading: string;
  body: string;
  theme: BoardTheme;
  template: BoardTemplate;
}

export interface StickerBox {
  x: number; // normalized 0..1 of canvas width
  y: number; // normalized 0..1 of canvas height
  w: number;
  h: number;
}

export interface BoardImageSticker extends StickerBox {
  id: string;
  name: string;
  el: HTMLImageElement;
}

export interface BoardVideoItem {
  id: string;
  name: string;
  url: string;
  el: HTMLVideoElement;
  fitMode: VideoFitMode;
  box: StickerBox;
  posterCanvas?: HTMLCanvasElement;
}

type StrokeAnnotation = {
  id: string;
  kind: 'stroke';
  tool: 'pen' | 'highlighter' | 'eraser';
  color: string;
  size: number;
  points: Array<{ x: number; y: number }>;
};

type ShapeAnnotation = {
  id: string;
  kind: 'shape';
  shape: ShapeKind;
  color: string;
  size: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
};

export type TextAnnotation = {
  id: string;
  kind: 'text';
  text: string;
  color: string;
  fontSize: number; // canvas px on 1280x720 (e.g. 22..90)
  x: number; // center x normalized 0..1
  y: number; // center y normalized 0..1
};

export type AnnotationItem = StrokeAnnotation | ShapeAnnotation | TextAnnotation;

export type PresentationSource =
  | {
      kind: 'pdf';
      title: string;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      doc: any;
      numPages: number;
    }
  | {
      kind: 'pptx';
      title: string;
      deck: ParsedPptxDeck;
      numPages: number;
    }
  | {
      kind: 'docx';
      title: string;
      doc: ParsedDocxDocument;
      numPages: number;
    }
  | {
      kind: 'text';
      title: string;
      pages: string[][];
    }
  | {
      kind: 'board';
      title: string;
      heading: string;
      body: string;
      theme: BoardTheme;
      template?: BoardTemplate;
    }
  | {
      kind: 'news';
      title: string;
      segments: Array<{ tSec: number; endSec?: number; textDe: string }>;
      audioUrl: string;
      episodeId: string;
      numPages: number;
    };

const BROADCAST_COLORS = [
  '#FFFFFF',
  '#F3CF68',
  '#3EF2DF',
  '#FF453A',
  '#34D399',
  '#60A5FA',
  '#071C2B',
];

const HIGHLIGHT_COLORS = ['#FACC15', '#3EF2DF', '#F472B6', '#34D399', '#FB923C'];

const PEN_SIZES = [
  { label: 'Fine', px: 2.6 },
  { label: 'Med', px: 5 },
  { label: 'Bold', px: 9.5 },
  { label: 'XL', px: 16 },
];

function nextId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function wrapCanvasLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const paragraphs = text.split(/\r?\n/);
  const lines: string[] = [];
  for (const para of paragraphs) {
    if (!para.trim()) {
      lines.push('');
      continue;
    }
    const words = para.split(/\s+/);
    let current = '';
    for (const w of words) {
      const candidate = current ? `${current} ${w}` : w;
      if (ctx.measureText(candidate).width <= maxWidth) {
        current = candidate;
      } else {
        if (current) lines.push(current);
        current = w;
      }
    }
    if (current) lines.push(current);
  }
  return lines;
}

function drawRoundedRect(
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

const STAGE_HD_W = 1920;
const STAGE_HD_H = 1080;

function drawStrokeOrShape(g: CanvasRenderingContext2D, item: StrokeAnnotation | ShapeAnnotation, W: number, H: number) {
  const uiScale = W / 1280;
  if (item.kind === 'stroke') {
    const pts = item.points;
    if (pts.length === 0) return;
    g.save();
    if (item.tool === 'eraser') {
      g.globalCompositeOperation = 'destination-out';
      g.lineCap = 'round';
      g.lineJoin = 'round';
      g.strokeStyle = 'rgba(0,0,0,1)';
      g.lineWidth = Math.max(14, item.size * 3.4) * uiScale;
    } else if (item.tool === 'highlighter') {
      g.globalCompositeOperation = 'source-over';
      g.lineCap = 'square';
      g.lineJoin = 'round';
      g.globalAlpha = 0.34;
      g.strokeStyle = item.color;
      g.lineWidth = Math.max(18, item.size * 3.8) * uiScale;
    } else {
      g.globalCompositeOperation = 'source-over';
      g.lineCap = 'round';
      g.lineJoin = 'round';
      g.strokeStyle = item.color;
      g.lineWidth = item.size * uiScale;
    }

    g.beginPath();
    if (pts.length === 1) {
      g.arc(pts[0].x * W, pts[0].y * H, g.lineWidth / 2, 0, Math.PI * 2);
      g.fillStyle = g.strokeStyle;
      g.fill();
    } else {
      g.moveTo(pts[0].x * W, pts[0].y * H);
      for (let i = 1; i < pts.length - 1; i++) {
        const mx = ((pts[i].x + pts[i + 1].x) / 2) * W;
        const my = ((pts[i].y + pts[i + 1].y) / 2) * H;
        g.quadraticCurveTo(pts[i].x * W, pts[i].y * H, mx, my);
      }
      const last = pts[pts.length - 1];
      g.lineTo(last.x * W, last.y * H);
      g.stroke();
    }
    g.restore();
    return;
  }

  // Geometric shape
  const x1 = item.x1 * W;
  const y1 = item.y1 * H;
  const x2 = item.x2 * W;
  const y2 = item.y2 * H;
  g.save();
  g.strokeStyle = item.color;
  g.fillStyle = item.color;
  g.lineWidth = Math.max(2.5, item.size) * uiScale;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  if (item.shape === 'line') {
    g.beginPath();
    g.moveTo(x1, y1);
    g.lineTo(x2, y2);
    g.stroke();
  } else if (item.shape === 'arrow') {
    g.beginPath();
    g.moveTo(x1, y1);
    g.lineTo(x2, y2);
    g.stroke();
    const angle = Math.atan2(y2 - y1, x2 - x1);
    const headLen = Math.max(15, item.size * 3.2) * uiScale;
    g.beginPath();
    g.moveTo(x2, y2);
    g.lineTo(x2 - headLen * Math.cos(angle - Math.PI / 6), y2 - headLen * Math.sin(angle - Math.PI / 6));
    g.lineTo(x2 - headLen * Math.cos(angle + Math.PI / 6), y2 - headLen * Math.sin(angle + Math.PI / 6));
    g.closePath();
    g.fill();
  } else if (item.shape === 'rect') {
    g.strokeRect(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1));
  } else if (item.shape === 'circle') {
    const cx = (x1 + x2) / 2;
    const cy = (y1 + y2) / 2;
    const rx = Math.max(4, Math.abs(x2 - x1) / 2);
    const ry = Math.max(4, Math.abs(y2 - y1) / 2);
    g.beginPath();
    g.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    g.stroke();
  }
  g.restore();
}

// Natural box-free editorial text rendering
function drawNaturalText(g: CanvasRenderingContext2D, item: TextAnnotation, W: number, H: number) {
  const uiScale = W / 1280;
  const px = item.x * W;
  const py = item.y * H;
  const fontPx = Math.max(16, Math.min(96, item.fontSize)) * uiScale;
  g.save();
  g.font = `700 ${fontPx}px system-ui, -apple-system, sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const isVeryDark = item.color.toLowerCase() === '#071c2b';
  g.shadowColor = isVeryDark ? 'rgba(255,255,255,0.45)' : 'rgba(0,0,0,0.62)';
  g.shadowBlur = 4 * uiScale;
  g.shadowOffsetX = 0;
  g.shadowOffsetY = 1.5 * uiScale;
  g.fillStyle = item.color;
  const lines = item.text.split(/\r?\n/);
  const lineH = fontPx * 1.24;
  const startY = py - ((lines.length - 1) * lineH) / 2;
  lines.forEach((ln, idx) => {
    g.fillText(ln, px, startY + idx * lineH);
  });
  g.restore();
}

function estimateTextNormBox(item: TextAnnotation, W = STAGE_HD_W, H = STAGE_HD_H): StickerBox {
  const uiScale = W / 1280;
  const fontPx = Math.max(16, Math.min(96, item.fontSize)) * uiScale;
  const lines = item.text.split(/\r?\n/);
  const maxChars = Math.max(...lines.map((l) => l.length), 2);
  const pw = Math.min(W * 0.85, Math.max(90 * uiScale, maxChars * fontPx * 0.58 + 26 * uiScale));
  const ph = Math.max(36 * uiScale, lines.length * fontPx * 1.28 + 14 * uiScale);
  return {
    x: Math.max(0.01, Math.min(1 - pw / W, item.x - pw / (2 * W))),
    y: Math.max(0.01, Math.min(1 - ph / H, item.y - ph / (2 * H))),
    w: pw / W,
    h: ph / H,
  };
}

function drawBoardBackdrop(
  g: CanvasRenderingContext2D,
  W: number,
  H: number,
  theme: BoardTheme,
  template: BoardTemplate = 'blank'
) {
  const uiScale = W / 1280;
  if (theme === 'light') {
    g.fillStyle = '#F8F6EF';
    g.fillRect(0, 0, W, H);
  } else if (theme === 'emerald') {
    const grad = g.createLinearGradient(0, 0, W, H);
    grad.addColorStop(0, '#064E42');
    grad.addColorStop(1, '#032520');
    g.fillStyle = grad;
    g.fillRect(0, 0, W, H);
  } else {
    const grad = g.createLinearGradient(0, 0, W, H);
    grad.addColorStop(0, '#071C2B');
    grad.addColorStop(1, '#04171D');
    g.fillStyle = grad;
    g.fillRect(0, 0, W, H);
  }

  // Fine classroom dot matrix
  g.save();
  g.fillStyle = theme === 'light' ? 'rgba(6,78,66,0.07)' : 'rgba(255,255,255,0.05)';
  const step = Math.round(40 * uiScale);
  const dot = Math.max(1.5, 1.5 * uiScale);
  for (let gx = step; gx < W - 20; gx += step) {
    for (let gy = step; gy < H - 20; gy += step) {
      g.fillRect(gx, gy, dot, dot);
    }
  }
  g.restore();

  if (template === 'grid') {
    g.save();
    g.strokeStyle = theme === 'light' ? 'rgba(6,78,66,0.14)' : 'rgba(62,242,223,0.12)';
    g.lineWidth = 1.25 * uiScale;
    const padX = 40 * uiScale;
    const rowStep = 52 * uiScale;
    for (let ly = 84 * uiScale; ly < H - 30; ly += rowStep) {
      g.beginPath();
      g.moveTo(padX, ly);
      g.lineTo(W - padX, ly);
      g.stroke();
    }
    g.restore();
  } else if (template === 'vocab') {
    g.save();
    const inkCol = theme === 'light' ? 'rgba(6,78,66,0.22)' : 'rgba(229,185,79,0.28)';
    g.strokeStyle = inkCol;
    g.lineWidth = 2 * uiScale;
    g.beginPath();
    g.moveTo(W * 0.44, 54 * uiScale);
    g.lineTo(W * 0.44, H - 40 * uiScale);
    g.moveTo(44 * uiScale, 108 * uiScale);
    g.lineTo(W - 44 * uiScale, 108 * uiScale);
    g.stroke();

    g.fillStyle = theme === 'light' ? '#064E42' : '#F3CF68';
    g.font = `800 ${Math.round(22 * uiScale)}px system-ui, -apple-system, sans-serif`;
    g.textAlign = 'start';
    g.fillText('Das Wort / المصطلح', 54 * uiScale, 88 * uiScale);
    g.fillText('Bedeutung & Beispiel / المعنى والمثال', W * 0.44 + 24 * uiScale, 88 * uiScale);
    g.restore();
  } else if (template === 'dialogue') {
    g.save();
    const cardBg = theme === 'light' ? 'rgba(6,78,66,0.05)' : 'rgba(255,255,255,0.04)';
    const cardBorder = theme === 'light' ? 'rgba(6,78,66,0.18)' : 'rgba(62,242,223,0.22)';
    g.fillStyle = cardBg;
    g.strokeStyle = cardBorder;
    g.lineWidth = 2 * uiScale;
    drawRoundedRect(g, 42 * uiScale, 46 * uiScale, W * 0.44, H - 92 * uiScale, 18 * uiScale);
    g.fill();
    g.stroke();
    drawRoundedRect(g, W * 0.52, 46 * uiScale, W * 0.44, H - 92 * uiScale, 18 * uiScale);
    g.fill();
    g.stroke();
    g.fillStyle = theme === 'light' ? '#064E42' : '#3EF2DF';
    g.font = `800 ${Math.round(22 * uiScale)}px system-ui, -apple-system, sans-serif`;
    g.textAlign = 'start';
    g.fillText('Person A', 66 * uiScale, 86 * uiScale);
    g.fillStyle = theme === 'light' ? '#A46F10' : '#F3CF68';
    g.fillText('Person B', W * 0.52 + 24 * uiScale, 86 * uiScale);
    g.restore();
  }

  // Edge-to-edge board surface — no redundant inner border stroke inside the glowing auditorium frame.
}

function formatVideoTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const s = Math.floor(sec);
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${rem < 10 ? '0' : ''}${rem}`;
}

// ---------------------------------------------------------------------------
// Presenter Controller Hook
// ---------------------------------------------------------------------------

export function useLessonPresenter(opts: {
  startCustomScreenStream: (
    stream: MediaStream,
    cfg: { mode: 'screen' | 'file'; title: string; sendSnapshots?: boolean }
  ) => Promise<boolean>;
  setMediaAudioTrack: (track: MediaStreamTrack | null) => Promise<void>;
  pushMediaAudioFrame?: (ch0: Float32Array, ch1: Float32Array | null, sampleRate: number) => void;
  pushScreenFrame: (dataUrl: string, label?: string, force?: boolean) => void;
  sendNewsState?: (
    state:
      | null
      | ({ full: true } & Omit<RoomNewsState, 'updatedAt'>)
      | { full?: false; playing: boolean; timeSec: number }
  ) => void;
  sendMediaState?: (state: null | Omit<RoomBoardMediaState, 'updatedAt'>) => void;
  stopScreenShare: () => void;
  presentationBudget?: PresentationBudget;
  audioRouteKind?: AudioRouteKind;
  recordDiagnostic?: (
    type: AudioDiagnosticEventType,
    category: AudioDiagnosticCategory,
    severity: AudioDiagnosticSeverity,
    detail: string
  ) => void;
}) {
  const {
    startCustomScreenStream,
    setMediaAudioTrack,
    pushMediaAudioFrame,
    pushScreenFrame,
    sendNewsState,
    sendMediaState,
    stopScreenShare,
    presentationBudget,
    audioRouteKind,
    recordDiagnostic,
  } = opts;
  const pushMediaAudioFrameRef = useRef(pushMediaAudioFrame);
  pushMediaAudioFrameRef.current = pushMediaAudioFrame;
  const sendNewsStateRef = useRef(sendNewsState);
  sendNewsStateRef.current = sendNewsState;
  const sendMediaStateRef = useRef(sendMediaState);
  sendMediaStateRef.current = sendMediaState;
  const presentationBudgetRef = useRef(presentationBudget);
  presentationBudgetRef.current = presentationBudget;
  const audioRouteKindRef = useRef<AudioRouteKind>(audioRouteKind || 'speaker');
  audioRouteKindRef.current = audioRouteKind || 'speaker';
  const recordDiagnosticRef = useRef(recordDiagnostic);
  recordDiagnosticRef.current = recordDiagnostic;

  const [source, setSource] = useState<PresentationSource | null>(null);
  const [page, setPage] = useState(1);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [loadingFile, setLoadingFile] = useState(false);

  // Interactive broadcast whiteboard tools
  const [tool, setTool] = useState<DrawTool>('pen');
  const [penColor, setPenColor] = useState<string>('#FFFFFF');
  const [highlightColor, setHighlightColor] = useState<string>('#FACC15');
  const [penSize, setPenSize] = useState<number>(2.6);
  const [shapeKind, setShapeKind] = useState<ShapeKind>('arrow');
  const [annotationsCount, setAnnotationsCount] = useState(0);
  const [textItems, setTextItems] = useState<TextAnnotation[]>([]);

  // Floating Pinned Stickers + Spotlight Lightbox + Resizable Video
  const [stickers, setStickers] = useState<BoardImageSticker[]>([]);
  const [selectedObjectId, setSelectedObjectId] = useState<string | null>(null);
  const [spotlightStickerId, setSpotlightStickerId] = useState<string | null>(null);

  const [boardVideos, setBoardVideos] = useState<BoardVideoItem[]>([]);
  const [activeVideoId, setActiveVideoId] = useState<string | null>(null);
  const [videoPlaying, setVideoPlaying] = useState(false);
  const [videoMuted, setVideoMuted] = useState(false);
  const [videoTime, setVideoTime] = useState(0);
  const [videoDuration, setVideoDuration] = useState(0);

  const activeBoardVideo =
    boardVideos.find((v) => v.id === activeVideoId) ||
    boardVideos.find((v) => v.fitMode !== 'sticker') ||
    boardVideos[boardVideos.length - 1] ||
    null;
  const boardVideo = activeBoardVideo;
  const videoFitMode: VideoFitMode = activeBoardVideo?.fitMode || 'contain';
  const videoBox: StickerBox = activeBoardVideo?.box || { x: 0.04, y: 0.07, w: 0.44, h: 0.48 };

  // Multi-page whiteboard & studio widgets
  const [boardTotalPages, setBoardTotalPages] = useState(1);
  const [curtainOpen, setCurtainOpen] = useState(false);
  const [curtainFraction, setCurtainFraction] = useState(0.45);
  const [timerRemaining, setTimerRemaining] = useState(0);
  const [timerRunning, setTimerRunning] = useState(false);

  // PPTX slide audio playback state
  const [slideAudioPlaying, setSlideAudioPlaying] = useState(false);

  // --- DW slow-news board broadcast (karaoke text synced to audio) ---
  const newsAudioRef = useRef<HTMLAudioElement | null>(null);
  const newsCtxRef = useRef<AudioContext | null>(null);
  const newsWorkletRef = useRef<{ dispose: () => void } | null>(null);
  const newsTimeRef = useRef(0);
  const newsPlayingRef = useRef(false);
  const newsTickRef = useRef<number | null>(null);
  const newsLayoutRef = useRef<Array<{ t0: number; y0: number; y1: number }>>([]);
  const [newsTime, setNewsTime] = useState(0);
  const [newsPlaying, setNewsPlaying] = useState(false);


  // 4-Layer Pipeline: base (slide/bg/pdf/pptx/docx) -> composite (base + stickers/videos + text + ink) -> canvas
  const stageSizeRef = useRef({ w: STAGE_HD_W, h: STAGE_HD_H });
  const customStageAspectRef = useRef(false);
  const [stageAspect, setStageAspect] = useState({ w: STAGE_HD_W, h: STAGE_HD_H });
  const [pdfFitMode, setPdfFitMode] = useState<'fit-page' | 'fit-width'>('fit-page');
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const baseCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const inkCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const lastFrameSentRef = useRef(0);
  const inkDirtyRef = useRef(false);
  const rafCompositeRef = useRef<number | null>(null);

  // Mutable refs for 120fps O(1) drawing loop without React re-render stalls
  const laserPosRef = useRef<{ x: number; y: number } | null>(null);
  const annotationsByPageRef = useRef<Map<number, Array<StrokeAnnotation | ShapeAnnotation>>>(new Map());
  const textItemsByPageRef = useRef<Map<number, TextAnnotation[]>>(new Map());
  const stickersByPageRef = useRef<Map<number, BoardImageSticker[]>>(new Map());
  const videosByPageRef = useRef<Map<number, BoardVideoItem[]>>(new Map());
  const boardPagesRef = useRef<BoardPageData[]>([]);
  const textItemsRef = useRef<TextAnnotation[]>([]);
  const stickersRef = useRef<BoardImageSticker[]>([]);
  const boardVideosRef = useRef<BoardVideoItem[]>([]);
  const activeVideoIdRef = useRef<string | null>(null);
  const draftItemRef = useRef<StrokeAnnotation | ShapeAnnotation | null>(null);
  const lastDrawnPointIdxRef = useRef(0);

  // WebAudio media router + reusable per-video graph so ANY poster video can replay cleanly without InvalidStateError
  const hiddenMediaHostRef = useRef<HTMLDivElement | null>(null);
  const videoAudioGraphsRef = useRef<
    Map<
      string,
      {
        ctx: AudioContext;
        monitorGain: GainNode;
        audioTrack: MediaStreamTrack | null;
        worklet: PcmCaptureHandle | null;
      }
    >
  >(new Map());
  const slideAudioElRef = useRef<HTMLAudioElement | null>(null);
  const slideAudioCtxRef = useRef<AudioContext | null>(null);
  const slideWorkletRef = useRef<PcmCaptureHandle | null>(null);
  const snapshotBusyRef = useRef(false);
  const pendingSnapshotRef = useRef<{ force: boolean } | null>(null);
  const [newsDuration, setNewsDuration] = useState(0);
  const [newsBuffering, setNewsBuffering] = useState(false);
  const [newsPlayBlocked, setNewsPlayBlocked] = useState(false);
  const newsAudioUrlRef = useRef('');
  const pdfCacheRef = useRef<Map<string, HTMLCanvasElement>>(new Map());

  const sourceRef = useRef<PresentationSource | null>(null);
  const pageRef = useRef(1);
  const zoomRef = useRef(1);
  const panRef = useRef({ x: 0, y: 0 });
  const boardVideoRef = useRef<BoardVideoItem | null>(null);
  const videoFitModeRef = useRef<VideoFitMode>('contain');
  const videoBoxRef = useRef<StickerBox>({ x: 0.04, y: 0.07, w: 0.44, h: 0.48 });
  const spotlightIdRef = useRef<string | null>(null);
  const curtainOpenRef = useRef(false);
  const curtainFracRef = useRef(0.45);
  const timerRemRef = useRef(0);
  // Synced presenter viewport slice (fraction of full canvas height visible to presenter on portrait PDF/DOCX)
  const viewSliceRef = useRef<{ y: number; h: number }>({ y: 0, h: 1 });
  // Stack of paused content sources so "+" opens a clean blank explanation board and "Back" restores exact state
  const savedSourceStackRef = useRef<
    Array<{
      source: PresentationSource;
      page: number;
      pdfFitMode: 'fit-page' | 'fit-width';
      annotations: Map<number, Array<StrokeAnnotation | ShapeAnnotation>>;
      texts: Map<number, TextAnnotation[]>;
      stickers: Map<number, BoardImageSticker[]>;
      boardPages: BoardPageData[];
      stageW: number;
      stageH: number;
      customAspect: boolean;
    }>
  >([]);
  const [hasPreviousContent, setHasPreviousContent] = useState(false);

  sourceRef.current = source;
  pageRef.current = page;
  zoomRef.current = zoom;
  panRef.current = pan;
  boardVideosRef.current = boardVideos;
  activeVideoIdRef.current = activeBoardVideo?.id || null;
  boardVideoRef.current = activeBoardVideo;
  videoFitModeRef.current = videoFitMode;
  videoBoxRef.current = videoBox;
  spotlightIdRef.current = spotlightStickerId;
  curtainOpenRef.current = curtainOpen;
  curtainFracRef.current = curtainFraction;
  timerRemRef.current = timerRemaining;
  textItemsRef.current = textItems;
  stickersRef.current = stickers;

  const ensureHiddenMediaHost = useCallback((): HTMLDivElement | null => {
    if (typeof document === 'undefined') return null;
    if (!hiddenMediaHostRef.current) {
      const div = document.createElement('div');
      div.setAttribute('aria-hidden', 'true');
      div.style.cssText =
        'position:fixed;left:0;top:0;width:2px;height:2px;opacity:0.001;pointer-events:none;overflow:hidden;z-index:-1;';
      document.body.appendChild(div);
      hiddenMediaHostRef.current = div;
    }
    return hiddenMediaHostRef.current;
  }, []);

  useEffect(() => {
    return () => {
      if (hiddenMediaHostRef.current) {
        try {
          hiddenMediaHostRef.current.remove();
        } catch {
          // ignore
        }
        hiddenMediaHostRef.current = null;
      }
    };
  }, []);

  const ensureCanvases = useCallback(() => {
    const targetW = stageSizeRef.current.w;
    const targetH = stageSizeRef.current.h;
    if (!canvasRef.current) {
      const c = document.createElement('canvas');
      c.width = targetW;
      c.height = targetH;
      canvasRef.current = c;
    }
    if (!baseCanvasRef.current) {
      const b = document.createElement('canvas');
      b.width = targetW;
      b.height = targetH;
      baseCanvasRef.current = b;
    }
    if (!inkCanvasRef.current) {
      const i = document.createElement('canvas');
      i.width = targetW;
      i.height = targetH;
      inkCanvasRef.current = i;
    }
    return {
      canvas: canvasRef.current,
      base: baseCanvasRef.current,
      ink: inkCanvasRef.current,
    };
  }, []);

  const setStageResolution = useCallback(
    (w: number, h: number) => {
      const rw = Math.max(640, Math.round(w));
      const rh = Math.max(480, Math.round(h));
      if (stageSizeRef.current.w === rw && stageSizeRef.current.h === rh) return;
      stageSizeRef.current = { w: rw, h: rh };
      const { canvas, base, ink } = ensureCanvases();
      if (canvas.width !== rw || canvas.height !== rh) {
        canvas.width = rw;
        canvas.height = rh;
      }
      if (base.width !== rw || base.height !== rh) {
        base.width = rw;
        base.height = rh;
      }
      if (ink.width !== rw || ink.height !== rh) {
        ink.width = rw;
        ink.height = rh;
      }
      setStageAspect({ w: rw, h: rh });
    },
    [ensureCanvases]
  );

  const currentLabel = useCallback((): string => {
    const src = sourceRef.current;
    if (!src) return '';
    if (src.kind === 'pdf' || src.kind === 'pptx') {
      return `${src.title} (${pageRef.current}/${src.numPages || 1})`;
    }
    if (src.kind === 'text') {
      return `${src.title} (${pageRef.current}/${src.pages.length || 1})`;
    }
    if (boardVideoRef.current) return boardVideoRef.current.name;
    return src.title;
  }, []);

  const getPageAnnotations = useCallback((pg = pageRef.current) => {
    return annotationsByPageRef.current.get(pg) || [];
  }, []);

  const setPageAnnotations = useCallback((pg: number, items: Array<StrokeAnnotation | ShapeAnnotation>) => {
    annotationsByPageRef.current.set(pg, items);
    setAnnotationsCount(items.length + textItemsRef.current.length);
  }, []);

  const redrawInkLayer = useCallback(() => {
    const { ink } = ensureCanvases();
    const g = ink.getContext('2d');
    if (!g) return;
    g.clearRect(0, 0, ink.width, ink.height);
    const list = getPageAnnotations(pageRef.current);
    for (const item of list) {
      drawStrokeOrShape(g, item, ink.width, ink.height);
    }
    if (draftItemRef.current) {
      drawStrokeOrShape(g, draftItemRef.current, ink.width, ink.height);
    }
  }, [ensureCanvases, getPageAnnotations]);

  // O(1) incremental drawing for ultra-smooth 120fps Apple-Pencil curves
  const drawIncrementalStrokeOnInk = useCallback(
    (stroke: StrokeAnnotation) => {
      const { ink } = ensureCanvases();
      const g = ink.getContext('2d');
      if (!g) return;
      const pts = stroke.points;
      const start = Math.max(0, lastDrawnPointIdxRef.current);
      if (pts.length === 0) return;

      const W = ink.width;
      const H = ink.height;
      const uiScale = W / 1280;

      g.save();
      if (stroke.tool === 'eraser') {
        g.globalCompositeOperation = 'destination-out';
        g.lineCap = 'round';
        g.lineJoin = 'round';
        g.strokeStyle = 'rgba(0,0,0,1)';
        g.lineWidth = Math.max(14, stroke.size * 3.4) * uiScale;
      } else if (stroke.tool === 'highlighter') {
        g.globalCompositeOperation = 'source-over';
        g.lineCap = 'square';
        g.lineJoin = 'round';
        g.globalAlpha = 0.34;
        g.strokeStyle = stroke.color;
        g.lineWidth = Math.max(18, stroke.size * 3.8) * uiScale;
      } else {
        g.globalCompositeOperation = 'source-over';
        g.lineCap = 'round';
        g.lineJoin = 'round';
        g.strokeStyle = stroke.color;
        g.lineWidth = stroke.size * uiScale;
      }

      if (pts.length === 1) {
        g.beginPath();
        g.arc(pts[0].x * W, pts[0].y * H, g.lineWidth / 2, 0, Math.PI * 2);
        g.fillStyle = g.strokeStyle;
        g.fill();
      } else if (stroke.tool === 'highlighter') {
        // Highlighter looks cleaner redrawn with uniform alpha so segments don't overlap darker
        redrawInkLayer();
      } else {
        // O(1) smooth quadratic segment onto inkCanvas
        for (let i = Math.max(1, start); i < pts.length; i++) {
          const p0 = i >= 2 ? pts[i - 2] : pts[i - 1];
          const p1 = pts[i - 1];
          const p2 = pts[i];
          const m1x = ((p0.x + p1.x) / 2) * W;
          const m1y = ((p0.y + p1.y) / 2) * H;
          const m2x = ((p1.x + p2.x) / 2) * W;
          const m2y = ((p1.y + p2.y) / 2) * H;
          g.beginPath();
          if (i === 1) {
            g.moveTo(p1.x * W, p1.y * H);
            g.lineTo(m2x, m2y);
          } else {
            g.moveTo(m1x, m1y);
            g.quadraticCurveTo(p1.x * W, p1.y * H, m2x, m2y);
          }
          g.stroke();
        }
      }
      g.restore();
      lastDrawnPointIdxRef.current = pts.length - 1;
    },
    [ensureCanvases, redrawInkLayer]
  );

  // Fast composite (pure GPU/Canvas blitting, ZERO toDataURL blocking unless requested!)
  const renderCompositeOnly = useCallback(() => {
    const { canvas, base, ink } = ensureCanvases();
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const W = canvas.width;
    const H = canvas.height;
    const uiScale = W / 1280;

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.clearRect(0, 0, W, H);
    ctx.save();
    const z = zoomRef.current;
    const p = panRef.current;
    ctx.translate(W / 2, H / 2);
    ctx.scale(z, z);
    ctx.translate(-W / 2 + p.x * W, -H / 2 + p.y * H);

    const allVideos = boardVideosRef.current;
    const fullStageVideo =
      !spotlightIdRef.current
        ? allVideos.find((v) => v.fitMode !== 'sticker' && v.id === activeVideoIdRef.current) ||
          allVideos.find((v) => v.fitMode !== 'sticker') ||
          null
        : null;
    const isFullStageVideo = Boolean(fullStageVideo);

    // 1. Base backdrop / PDF / PPTX / DOCX / Text slide (use deep cinema backdrop behind full-stage videos)
    if (isFullStageVideo) {
      ctx.fillStyle = '#030D14';
      ctx.fillRect(0, 0, W, H);
    } else {
      ctx.drawImage(base, 0, 0, W, H);
    }

    // 2. Pinned image stickers (free draggable collage at full sharpness!)
    if (!isFullStageVideo) {
      for (const st of stickersRef.current) {
        const sx = st.x * W;
        const sy = st.y * H;
        const sw = st.w * W;
        const sh = st.h * H;
        const isFullStageSingle =
          stickersRef.current.length === 1 && st.w >= 0.92 && st.h >= 0.92 && allVideos.length === 0;

        ctx.save();
        if (isFullStageSingle) {
          ctx.fillStyle = '#030D14';
          ctx.fillRect(0, 0, W, H);
        } else {
          drawRoundedRect(ctx, sx, sy, sw, sh, 12 * uiScale);
          ctx.fillStyle = 'rgba(4,20,30,0.72)';
          ctx.fill();
          ctx.clip();
        }
        const iw = st.el.naturalWidth || st.el.width || sw;
        const ih = st.el.naturalHeight || st.el.height || sh;
        const fit = Math.min(sw / iw, sh / ih);
        const dw = iw * fit;
        const dh = ih * fit;
        ctx.drawImage(st.el, sx + (sw - dw) / 2, sy + (sh - dh) / 2, dw, dh);
        ctx.restore();

        if (!isFullStageSingle) {
          ctx.save();
          ctx.strokeStyle = 'rgba(229,185,79,0.58)';
          ctx.lineWidth = 2 * uiScale;
          drawRoundedRect(ctx, sx, sy, sw, sh, 12 * uiScale);
          ctx.stroke();
          ctx.restore();
        }
      }
    }

    // 3a. Pinned Video Posters / Stickers (multiple simultaneous videos arranged on the whiteboard!)
    if (!isFullStageVideo) {
      for (const v of allVideos) {
        if (v.fitMode !== 'sticker') continue;
        const vb = v.box;
        const bx = vb.x * W;
        const by = vb.y * H;
        const bw = vb.w * W;
        const bh = vb.h * H;
        const hasLiveFrame = v.el.readyState >= 2;
        const drawSrc: CanvasImageSource | null = hasLiveFrame ? v.el : v.posterCanvas || null;
        const vw = hasLiveFrame
          ? v.el.videoWidth || STAGE_HD_W
          : v.posterCanvas?.width || STAGE_HD_W;
        const vh = hasLiveFrame
          ? v.el.videoHeight || STAGE_HD_H
          : v.posterCanvas?.height || STAGE_HD_H;

        ctx.save();
        ctx.fillStyle = '#020B12';
        drawRoundedRect(ctx, bx, by, bw, bh, 12 * uiScale);
        ctx.fill();
        ctx.clip();
        if (drawSrc) {
          const sc = Math.min(bw / vw, bh / vh);
          const dw = vw * sc;
          const dh = vh * sc;
          ctx.drawImage(drawSrc, bx + (bw - dw) / 2, by + (bh - dh) / 2, dw, dh);
        }
        // Subtle play glyph overlay on paused poster so users know it can be played again
        if (v.el.paused) {
          const cx = bx + bw / 2;
          const cy = by + bh / 2;
          const r = Math.max(16 * uiScale, Math.min(bw, bh) * 0.14);
          ctx.fillStyle = 'rgba(3, 19, 29, 0.62)';
          ctx.beginPath();
          ctx.arc(cx, cy, r, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = 'rgba(62, 242, 223, 0.85)';
          ctx.lineWidth = 2 * uiScale;
          ctx.stroke();
          ctx.fillStyle = '#FFFFFF';
          ctx.beginPath();
          ctx.moveTo(cx - r * 0.28, cy - r * 0.42);
          ctx.lineTo(cx + r * 0.46, cy);
          ctx.lineTo(cx - r * 0.28, cy + r * 0.42);
          ctx.closePath();
          ctx.fill();
        }
        ctx.restore();

        ctx.save();
        ctx.strokeStyle =
          v.id === activeVideoIdRef.current ? 'rgba(62,242,223,0.9)' : 'rgba(62,242,223,0.48)';
        ctx.lineWidth = (v.id === activeVideoIdRef.current ? 3 : 2) * uiScale;
        drawRoundedRect(ctx, bx, by, bw, bh, 12 * uiScale);
        ctx.stroke();
        ctx.restore();
      }
    }

    // 3b. Active Full-Stage Video (Fill / Fit edge-to-edge)
    if (fullStageVideo && (fullStageVideo.el.readyState >= 2 || fullStageVideo.posterCanvas)) {
      const useLive = fullStageVideo.el.readyState >= 2;
      const drawSrc: CanvasImageSource = useLive
        ? fullStageVideo.el
        : fullStageVideo.posterCanvas!;
      const vw = useLive
        ? fullStageVideo.el.videoWidth || STAGE_HD_W
        : fullStageVideo.posterCanvas!.width || STAGE_HD_W;
      const vh = useLive
        ? fullStageVideo.el.videoHeight || STAGE_HD_H
        : fullStageVideo.posterCanvas!.height || STAGE_HD_H;
      if (fullStageVideo.fitMode === 'cover') {
        const sc = Math.max(W / vw, H / vh);
        const dw = vw * sc;
        const dh = vh * sc;
        ctx.drawImage(drawSrc, (W - dw) / 2, (H - dh) / 2, dw, dh);
      } else {
        if (Math.abs(vw / vh - W / H) > 0.015) {
          ctx.save();
          ctx.filter = 'blur(24px) brightness(0.42)';
          const bgSc = Math.max(W / vw, H / vh);
          ctx.drawImage(drawSrc, (W - vw * bgSc) / 2, (H - vh * bgSc) / 2, vw * bgSc, vh * bgSc);
          ctx.restore();
        }
        const sc = Math.min(W / vw, H / vh);
        const dw = vw * sc;
        const dh = vh * sc;
        ctx.drawImage(drawSrc, (W - dw) / 2, (H - dh) / 2, dw, dh);
      }
    }

    // 4. Natural Box-Free Text Items
    for (const tx of textItemsRef.current) {
      drawNaturalText(ctx, tx, W, H);
    }

    // 5. Ink & Highlighter & Shapes layer
    ctx.drawImage(ink, 0, 0, W, H);
    ctx.restore();

    // 6. Presentation Spotlight Reveal Curtain
    if (curtainOpenRef.current && !spotlightIdRef.current) {
      const cy = Math.max(0.05, Math.min(0.95, curtainFracRef.current)) * H;
      ctx.save();
      ctx.fillStyle = 'rgba(2, 14, 22, 0.94)';
      ctx.fillRect(0, cy, W, H - cy);
      ctx.strokeStyle = '#F3CF68';
      ctx.lineWidth = 3 * uiScale;
      ctx.beginPath();
      ctx.moveTo(0, cy);
      ctx.lineTo(W, cy);
      ctx.stroke();
      ctx.restore();
    }

    // 7. Broadcast Lesson Timer Badge
    if (timerRemRef.current > 0) {
      const lbl = formatVideoTime(timerRemRef.current);
      ctx.save();
      drawRoundedRect(ctx, W - 134 * uiScale, 20 * uiScale, 114 * uiScale, 40 * uiScale, 20 * uiScale);
      ctx.fillStyle = 'rgba(3, 19, 29, 0.85)';
      ctx.fill();
      ctx.strokeStyle = timerRemRef.current <= 10 ? '#FF453A' : '#F3CF68';
      ctx.lineWidth = 2.5 * uiScale;
      ctx.stroke();
      ctx.fillStyle = timerRemRef.current <= 10 ? '#FCA5A5' : '#F3CF68';
      ctx.font = `800 ${Math.round(22 * uiScale)}px system-ui, -apple-system, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(lbl, W - 77 * uiScale, 41 * uiScale);
      ctx.restore();
    }

    // 8. Spotlight Lightbox Popup
    if (spotlightIdRef.current) {
      const spot = stickersRef.current.find((s) => s.id === spotlightIdRef.current);
      if (spot) {
        ctx.save();
        ctx.fillStyle = 'rgba(2, 12, 18, 0.88)';
        ctx.fillRect(0, 0, W, H);
        const iw = spot.el.naturalWidth || spot.el.width || W;
        const ih = spot.el.naturalHeight || spot.el.height || H;
        const maxW = W * 0.94;
        const maxH = H * 0.92;
        const sc = Math.min(maxW / iw, maxH / ih);
        const dw = iw * sc;
        const dh = ih * sc;
        const dx = (W - dw) / 2;
        const dy = (H - dh) / 2;
        drawRoundedRect(ctx, dx - 6 * uiScale, dy - 6 * uiScale, dw + 12 * uiScale, dh + 12 * uiScale, 16 * uiScale);
        ctx.fillStyle = '#06222E';
        ctx.fill();
        ctx.strokeStyle = '#F3CF68';
        ctx.lineWidth = 3 * uiScale;
        ctx.stroke();
        ctx.drawImage(spot.el, dx, dy, dw, dh);
        ctx.restore();
      }
    }

    // 9. Broadcast Red Laser Pointer
    const lp = laserPosRef.current;
    if (lp) {
      const lx = ((lp.x + p.x - 0.5) * z + 0.5) * W;
      const ly = ((lp.y + p.y - 0.5) * z + 0.5) * H;
      const rad = 28 * uiScale;
      const grad = ctx.createRadialGradient(lx, ly, 2 * uiScale, lx, ly, rad);
      grad.addColorStop(0, 'rgba(255, 59, 48, 0.96)');
      grad.addColorStop(0.4, 'rgba(255, 59, 48, 0.45)');
      grad.addColorStop(1, 'rgba(255, 59, 48, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(lx, ly, rad, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(lx, ly, 5.5 * uiScale, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#FF3B30';
      ctx.lineWidth = 3 * uiScale;
      ctx.stroke();
    }
  }, [ensureCanvases]);

  const scheduleComposite = useCallback(() => {
    if (rafCompositeRef.current !== null) return;
    rafCompositeRef.current = requestAnimationFrame(() => {
      rafCompositeRef.current = null;
      renderCompositeOnly();
    });
  }, [renderCompositeOnly]);

  const flushComposite = useCallback(
    (forceSnapshot = false, throttleMs = 140) => {
      // DW Slow News renders as native synchronized HTML synced via news_state — NEVER burn CPU encoding hidden canvas frames.
      if (sourceRef.current?.kind === 'news') return;
      renderCompositeOnly();
      const { canvas } = ensureCanvases();
      const now = Date.now();
      const budget = presentationBudgetRef.current;
      const effectiveThrottle = Math.max(throttleMs, Math.min(260, budget?.snapshotIntervalMs ?? throttleMs));
      if (budget?.disableSnapshots && !forceSnapshot && now - lastFrameSentRef.current < 4500) {
        return;
      }
      const shouldSend =
        forceSnapshot || (effectiveThrottle > 0 && now - lastFrameSentRef.current >= effectiveThrottle);
      if (!shouldSend) return;
      if (snapshotBusyRef.current) {
        // Queue trailing-edge flush so page turns / pen-up updates are NEVER silently dropped!
        pendingSnapshotRef.current = {
          force: Boolean(pendingSnapshotRef.current?.force || forceSnapshot),
        };
        return;
      }

      lastFrameSentRef.current = now;
      inkDirtyRef.current = false;
      const quality = budget?.webpQuality ?? 0.76;
      const portraitPage = canvas.height > canvas.width * 1.05;
      const srcKind = sourceRef.current?.kind;
      const slice = viewSliceRef.current;
      const isSlicedDoc =
        (srcKind === 'pdf' || srcKind === 'docx') && slice.h < 0.99 && canvas.height > 200;
      const encodeQuality = portraitPage || isSlicedDoc ? Math.max(0.8, quality) : quality;
      let encodeCanvas: HTMLCanvasElement = canvas;
      if (isSlicedDoc) {
        // Crop strictly to the presenter's visible vertical viewport slice so ALL listeners see the
        // exact half-page (plus live ink/text annotations) in real time with zero manual scrolling!
        try {
          const sy = Math.max(0, Math.min(canvas.height - 64, Math.round(slice.y * canvas.height)));
          const sh = Math.max(
            64,
            Math.min(canvas.height - sy, Math.round(slice.h * canvas.height))
          );
          const scale = Math.min(1, 1280 / canvas.width);
          const tmp = document.createElement('canvas');
          tmp.width = Math.max(320, Math.round(canvas.width * scale));
          tmp.height = Math.max(180, Math.round(sh * scale));
          const tg = tmp.getContext('2d');
          if (tg) {
            tg.imageSmoothingEnabled = true;
            tg.imageSmoothingQuality = 'high';
            tg.drawImage(canvas, 0, sy, canvas.width, sh, 0, 0, tmp.width, tmp.height);
            encodeCanvas = tmp;
          }
        } catch {
          encodeCanvas = canvas;
        }
      } else if (portraitPage && canvas.height > 1800) {
        // Scale oversized encode canvases (portrait PDF or 1920+ landscape) to keep WebP encode crisp & <25ms
        try {
          const scale = Math.min(1, 1200 / canvas.width);
          const tmp = document.createElement('canvas');
          tmp.width = Math.round(canvas.width * scale);
          tmp.height = Math.round(canvas.height * scale);
          const tg = tmp.getContext('2d');
          if (tg) {
            tg.imageSmoothingEnabled = true;
            tg.imageSmoothingQuality = 'high';
            tg.drawImage(canvas, 0, 0, tmp.width, tmp.height);
            encodeCanvas = tmp;
          }
        } catch {
          encodeCanvas = canvas;
        }
      } else if (!portraitPage && canvas.width > 1440) {
        try {
          const scale = 1440 / canvas.width;
          const tmp = document.createElement('canvas');
          tmp.width = 1440;
          tmp.height = Math.max(360, Math.round(canvas.height * scale));
          const tg = tmp.getContext('2d');
          if (tg) {
            tg.imageSmoothingEnabled = true;
            tg.imageSmoothingQuality = 'high';
            tg.drawImage(canvas, 0, 0, tmp.width, tmp.height);
            encodeCanvas = tmp;
          }
        } catch {
          encodeCanvas = canvas;
        }
      }
      const label = currentLabel();
      const startedAt = performance.now();
      const MAX_SNAPSHOT_BYTES = 330_000;
      const isForced = forceSnapshot;
      snapshotBusyRef.current = true;
      const releaseBusy = () => {
        snapshotBusyRef.current = false;
        const queued = pendingSnapshotRef.current;
        if (queued) {
          pendingSnapshotRef.current = null;
          window.setTimeout(() => flushComposite(queued.force, 0), 0);
        }
      };
      const finishPush = (dataUrl: string) => {
        const elapsed = performance.now() - startedAt;
        if (elapsed > 140) {
          recordDiagnosticRef.current?.(
            'presentation_overload',
            'presentation_overload',
            'warn',
            `Slow snapshot encode (${Math.round(elapsed)}ms)`
          );
        }
        pushScreenFrame(dataUrl, label, isForced);
        releaseBusy();
      };
      // Adaptive encode: dense pages must NEVER be dropped by the server's
      // 360KB cap (dropped frames = viewers frozen on the old page, fix 4).
      const tryEncode = (target: HTMLCanvasElement, q: number, attempt: number) => {
        const done = (url: string | null) => {
          if (url && url.length <= MAX_SNAPSHOT_BYTES) {
            finishPush(url);
            return;
          }
          if (attempt >= 3) {
            if (url) finishPush(url);
            else releaseBusy();
            return;
          }
          if (attempt === 0) {
            tryEncode(target, Math.max(0.45, q * 0.72), attempt + 1);
            return;
          }
          try {
            const scale = 0.75;
            const smaller = document.createElement('canvas');
            smaller.width = Math.max(320, Math.round(target.width * scale));
            smaller.height = Math.max(200, Math.round(target.height * scale));
            const sg = smaller.getContext('2d');
            if (!sg) {
              if (url) finishPush(url);
              else releaseBusy();
              return;
            }
            sg.imageSmoothingEnabled = true;
            sg.imageSmoothingQuality = 'high';
            sg.drawImage(target, 0, 0, smaller.width, smaller.height);
            tryEncode(smaller, Math.max(0.45, q * 0.85), attempt + 1);
          } catch {
            if (url) finishPush(url);
            else releaseBusy();
          }
        };
        try {
          if (typeof target.toBlob === 'function') {
            target.toBlob(
              (blob) => {
                if (!blob) {
                  done(null);
                  return;
                }
                const reader = new FileReader();
                reader.onloadend = () => done(typeof reader.result === 'string' ? reader.result : null);
                reader.onerror = () => done(null);
                reader.readAsDataURL(blob);
              },
              'image/webp',
              q
            );
          } else {
            done(target.toDataURL('image/webp', q));
          }
        } catch {
          done(null);
        }
      };
      tryEncode(encodeCanvas, encodeQuality, 0);
    },
    [renderCompositeOnly, ensureCanvases, pushScreenFrame, currentLabel]
  );

  // Sync composite whenever structural/ink UI layers change (exclude DW news HTML ticks & 1s timerRemaining!)
  useEffect(() => {
    if (!source || source.kind === 'news') return;
    redrawInkLayer();
    flushComposite(true, 0);
  }, [
    source,
    stickers,
    boardVideos,
    activeVideoId,
    textItems,
    spotlightStickerId,
    curtainOpen,
    curtainFraction,
    zoom,
    pan,
    redrawInkLayer,
    flushComposite,
  ]);

  // Lightweight composite-only refresh on 1s lesson countdown ticks (zero ink redraw or snapshot spike)
  useEffect(() => {
    if (!source || !timerRunning) return;
    scheduleComposite();
  }, [source, timerRunning, timerRemaining, scheduleComposite]);

  // Countdown tick for Broadcast Lesson Timer
  useEffect(() => {
    if (!timerRunning) return;
    const id = window.setInterval(() => {
      setTimerRemaining((prev) => {
        if (prev <= 1) {
          setTimerRunning(false);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [timerRunning]);

  // Render static base layer (high-DPI LRU-cached PDF + neighbor preload, 1080p PPTX slide, text, or board)
  useEffect(() => {
    if (!source || source.kind === 'news') return;
    let cancelled = false;
    let preloadTimer: number | null = null;

    const renderPdfPageToCanvas = async (
      pdfDoc: Extract<PresentationSource, { kind: 'pdf' }>['doc'],
      docTitle: string,
      numPages: number,
      pgNum: number,
      targetW: number,
      targetH: number
    ): Promise<HTMLCanvasElement | null> => {
      const pdfPage = await pdfDoc.getPage(pgNum);
      const vp0 = pdfPage.getViewport({ scale: 1 });
      const isPortraitPage = vp0.height > vp0.width * 1.05;
      const desiredW = isPortraitPage ? 1920 : STAGE_HD_W;
      const desiredH = isPortraitPage
        ? Math.min(2880, Math.max(1920, Math.round(1920 * (vp0.height / vp0.width))))
        : STAGE_HD_H;
      const W = targetW > 0 ? desiredW : desiredW;
      const H = targetH > 0 ? desiredH : desiredH;

      const cacheKey = `${docTitle}::${numPages}::${pgNum}::${W}x${H}`;
      const cached = pdfCacheRef.current.get(cacheKey);
      if (cached) {
        pdfCacheRef.current.delete(cacheKey);
        pdfCacheRef.current.set(cacheKey, cached);
        return cached;
      }

      const fitScale = Math.min(W / vp0.width, H / vp0.height);
      const dprBoost =
        typeof window !== 'undefined' ? Math.min(2.25, Math.max(1.75, window.devicePixelRatio || 1.75)) : 1.75;
      const maxBufferScale = 3840 / Math.max(vp0.width, vp0.height);
      const hiResScale = Math.min(maxBufferScale, Math.max(fitScale * dprBoost, 2.0));
      const vp = pdfPage.getViewport({ scale: hiResScale });

      const pageCanvas = document.createElement('canvas');
      pageCanvas.width = W;
      pageCanvas.height = H;
      const pgCtx = pageCanvas.getContext('2d');
      if (!pgCtx) return null;
      pgCtx.imageSmoothingEnabled = true;
      pgCtx.imageSmoothingQuality = 'high';
      pgCtx.fillStyle = '#FFFFFF';
      pgCtx.fillRect(0, 0, W, H);

      const tmp = document.createElement('canvas');
      tmp.width = Math.ceil(vp.width);
      tmp.height = Math.ceil(vp.height);
      const tg = tmp.getContext('2d');
      if (!tg) return null;
      tg.imageSmoothingEnabled = true;
      tg.imageSmoothingQuality = 'high';
      await pdfPage.render({ canvas: tmp, canvasContext: tg, viewport: vp }).promise;

      const pageAspect = vp0.width / Math.max(1, vp0.height);
      const canvasAspect = W / Math.max(1, H);
      const arMismatch =
        canvasAspect >= pageAspect ? canvasAspect / pageAspect : pageAspect / canvasAspect;
      const drawScale =
        arMismatch <= 1.3 ? Math.max(W / vp0.width, H / vp0.height) : Math.min(W / vp0.width, H / vp0.height);
      const dw = vp0.width * drawScale;
      const dh = vp0.height * drawScale;
      pgCtx.drawImage(tmp, (W - dw) / 2, (H - dh) / 2, dw, dh);
      pdfCacheRef.current.set(cacheKey, pageCanvas);
      if (pdfCacheRef.current.size > 12) {
        const oldestKey = pdfCacheRef.current.keys().next().value;
        if (oldestKey) pdfCacheRef.current.delete(oldestKey);
      }
      return pageCanvas;
    };

    const renderBase = async () => {
      if (source.kind === 'pdf') {
        try {
          const rendered = await renderPdfPageToCanvas(
            source.doc,
            source.title,
            source.numPages,
            page,
            stageSizeRef.current.w,
            stageSizeRef.current.h
          );
          if (cancelled) return;
          if (rendered) {
            setStageResolution(rendered.width, rendered.height);
            const { base } = ensureCanvases();
            const g = base.getContext('2d');
            if (g) {
              g.imageSmoothingEnabled = true;
              g.imageSmoothingQuality = 'high';
              g.fillStyle = '#FFFFFF';
              g.fillRect(0, 0, base.width, base.height);
              g.drawImage(rendered, 0, 0, base.width, base.height);
            }
          }
          // Preload next & previous pages asynchronously without competing with active speech frames
          preloadTimer = window.setTimeout(() => {
            if (cancelled || sourceRef.current !== source) return;
            const targets = [page + 1, page - 1].filter((n) => n >= 1 && n <= source.numPages);
            void (async () => {
              for (const n of targets) {
                if (cancelled || sourceRef.current !== source) break;
                const k = `${source.title}::${source.numPages}::${n}::${stageSizeRef.current.w}x${stageSizeRef.current.h}`;
                if (!pdfCacheRef.current.has(k)) {
                  await renderPdfPageToCanvas(
                    source.doc,
                    source.title,
                    source.numPages,
                    n,
                    stageSizeRef.current.w,
                    stageSizeRef.current.h
                  ).catch(() => null);
                }
              }
            })();
          }, 120);
        } catch {
          const { base } = ensureCanvases();
          const g = base.getContext('2d');
          if (g) {
            g.fillStyle = '#FFFFFF';
            g.font = 'bold 34px sans-serif';
            g.textAlign = 'center';
            g.fillText(source.title, base.width / 2, base.height / 2);
          }
        }
      } else if (source.kind === 'docx') {
        const docW = 1654;
        const docH = 2339;
        setStageResolution(docW, docH);
        const { base } = ensureCanvases();
        const g = base.getContext('2d');
        if (!g) return;
        const pgData = source.doc.pages[page - 1] || source.doc.pages[0];
        if (pgData) {
          renderDocxPageToCanvas(g, source.title, pgData, source.numPages, base.width, base.height);
        }
      } else {
        if (source.kind !== 'board') {
          setStageResolution(STAGE_HD_W, STAGE_HD_H);
        }
        const { base } = ensureCanvases();
        const g = base.getContext('2d');
        if (!g) return;
        const W = base.width;
        const H = base.height;
        const uiScale = W / 1280;
        g.imageSmoothingEnabled = true;
        g.imageSmoothingQuality = 'high';

        if (source.kind === 'pptx') {
          // Full-bleed edge-to-edge 16:9 slide rendering (no wasted letterboxing).
          const slide = source.deck.slides[page - 1];
          const off = document.createElement('canvas');
          off.width = 1920;
          off.height = 1080;
          const og = off.getContext('2d');
          if (og && slide) {
            renderPptxSlideToCanvas(og, slide, 1920, 1080);
          }
          g.fillStyle = slide?.bgColor || '#FFFFFF';
          g.fillRect(0, 0, W, H);
          if (og) {
            g.drawImage(off, 0, 0, W, H);
          }
        } else if (source.kind === 'text') {
          const grad = g.createLinearGradient(0, 0, W, H);
          grad.addColorStop(0, '#071C2B');
          grad.addColorStop(1, '#032F2A');
          g.fillStyle = grad;
          g.fillRect(0, 0, W, H);

          g.fillStyle = '#E5B94F';
          g.font = `bold ${Math.round(26 * uiScale)}px system-ui, -apple-system, sans-serif`;
          g.textAlign = 'start';
          g.fillText(`${source.title} — ${page}/${source.pages.length}`, 56 * uiScale, 62 * uiScale);

          g.strokeStyle = 'rgba(229,185,79,0.35)';
          g.lineWidth = 2 * uiScale;
          g.beginPath();
          g.moveTo(56 * uiScale, 82 * uiScale);
          g.lineTo(W - 56 * uiScale, 82 * uiScale);
          g.stroke();

          const lines = source.pages[page - 1] || [];
          const fontSize = Math.round(28 * uiScale);
          g.font = `600 ${fontSize}px system-ui, -apple-system, sans-serif`;
          g.fillStyle = '#F8F6EF';
          let y = 132 * uiScale;
          for (const ln of lines) {
            g.fillText(ln, 56 * uiScale, y, W - 112 * uiScale);
            y += fontSize * 1.45;
            if (y > H - 40 * uiScale) break;
          }
        } else if (source.kind === 'board') {
          drawBoardBackdrop(g, W, H, source.theme, source.template || 'blank');
          if (source.heading.trim() || source.body.trim()) {
            let curY = 72 * uiScale;
            if (source.heading.trim()) {
              g.fillStyle = source.theme === 'light' ? '#071C2B' : '#FFFFFF';
              g.font = `800 ${Math.round(38 * uiScale)}px system-ui, -apple-system, sans-serif`;
              g.textAlign = 'start';
              g.fillText(source.heading, 54 * uiScale, curY, W - 108 * uiScale);
              curY += 22 * uiScale;
              g.fillStyle = source.theme === 'light' ? 'rgba(6,78,66,0.22)' : 'rgba(229,185,79,0.55)';
              g.fillRect(54 * uiScale, curY, 160 * uiScale, 4 * uiScale);
              curY += 44 * uiScale;
            }
            if (source.body.trim()) {
              const bodyFont = Math.round(28 * uiScale);
              g.font = `600 ${bodyFont}px system-ui, -apple-system, sans-serif`;
              g.fillStyle = source.theme === 'light' ? '#17332E' : '#F2F7F6';
              const wrapped = wrapCanvasLines(g, source.body, W - 108 * uiScale);
              for (const ln of wrapped) {
                g.fillText(ln, 54 * uiScale, curY, W - 108 * uiScale);
                curY += bodyFont * 1.48;
                if (curY > H - 44 * uiScale) break;
              }
            }
          }
        }
      }

      if (!cancelled) {
        redrawInkLayer();
        flushComposite(true, 0);
      }
    };
    void renderBase();
    return () => {
      cancelled = true;
      if (preloadTimer !== null) window.clearTimeout(preloadTimer);
    };
  }, [source, page, stageAspect, ensureCanvases, setStageResolution, redrawInkLayer, flushComposite]);

  // Video rAF playback loop (paced by adaptive PresentationBudget) + periodic WS heartbeat
  const anyVideoPlaying = videoPlaying || boardVideos.some((v) => !v.el.paused);
  useEffect(() => {
    if (!source || source.kind === 'news') return;
    if (boardVideo && anyVideoPlaying) {
      let rafId = 0;
      let lastTick = 0;
      const loop = () => {
        const now = performance.now();
        const targetFps = presentationBudgetRef.current?.targetFps || 24;
        const minInterval = Math.max(38, Math.round(1000 / targetFps));
        if (now - lastTick >= minInterval) {
          lastTick = now;
          const snapMs = presentationBudgetRef.current?.snapshotIntervalMs || 260;
          flushComposite(false, snapMs);
          if (boardVideoRef.current) {
            setVideoTime(boardVideoRef.current.el.currentTime || 0);
          }
        }
        rafId = requestAnimationFrame(loop);
      };
      rafId = requestAnimationFrame(loop);
      return () => cancelAnimationFrame(rafId);
    }

    const timer = window.setInterval(() => {
      const now = Date.now();
      const snapMs = Math.max(110, Math.min(260, presentationBudgetRef.current?.snapshotIntervalMs || 160));
      if (inkDirtyRef.current && now - lastFrameSentRef.current >= snapMs) {
        flushComposite(true, 0);
      } else if (!presentationBudgetRef.current?.disableSnapshots && now - lastFrameSentRef.current >= 2200) {
        flushComposite(true, 0);
      } else if (laserPosRef.current) {
        flushComposite(false, 110);
      }
    }, 110);
    return () => window.clearInterval(timer);
  }, [source, boardVideo, anyVideoPlaying, flushComposite]);

  const disposeSlideAudio = useCallback(() => {
    try {
      slideWorkletRef.current?.dispose();
    } catch {
      // ignore
    }
    slideWorkletRef.current = null;
    if (slideAudioElRef.current) {
      try {
        slideAudioElRef.current.pause();
        slideAudioElRef.current.src = '';
      } catch {
        // ignore
      }
      slideAudioElRef.current = null;
    }
    if (slideAudioCtxRef.current) {
      try {
        void slideAudioCtxRef.current.close();
      } catch {
        // ignore
      }
      slideAudioCtxRef.current = null;
    }
    setSlideAudioPlaying(false);
  }, []);


  const captureVideoPoster = useCallback((vid: HTMLVideoElement): HTMLCanvasElement | null => {
    if (vid.readyState < 2 || !vid.videoWidth || !vid.videoHeight) return null;
    try {
      const maxW = 960;
      const scale = Math.min(1, maxW / Math.max(vid.videoWidth, vid.videoHeight));
      const c = document.createElement('canvas');
      c.width = Math.max(160, Math.round(vid.videoWidth * scale));
      c.height = Math.max(90, Math.round(vid.videoHeight * scale));
      const g = c.getContext('2d');
      if (!g) return null;
      g.drawImage(vid, 0, 0, c.width, c.height);
      return c;
    } catch {
      return null;
    }
  }, []);

  const disposeVideoAudioGraph = useCallback((id: string) => {
    const graph = videoAudioGraphsRef.current.get(id);
    if (!graph) return;
    try {
      graph.worklet?.dispose();
    } catch {
      // ignore
    }
    try {
      void graph.ctx.close();
    } catch {
      // ignore
    }
    videoAudioGraphsRef.current.delete(id);
  }, []);

  const teardownSingleVideoElement = useCallback(
    (v: BoardVideoItem) => {
      disposeVideoAudioGraph(v.id);
      try {
        v.el.pause();
        v.el.removeAttribute('src');
        v.el.load();
        v.el.remove();
      } catch {
        // ignore
      }
      if (v.url) {
        try {
          URL.revokeObjectURL(v.url);
        } catch {
          // ignore
        }
      }
    },
    [disposeVideoAudioGraph]
  );

  const disposeAllVideos = useCallback(
    (clearRemoteAudio = true) => {
      if (clearRemoteAudio) {
        void setMediaAudioTrack(null);
      }
      const seen = new Set<string>();
      const allLists: BoardVideoItem[][] = [boardVideosRef.current, ...Array.from(videosByPageRef.current.values())];
      for (const list of allLists) {
        for (const v of list) {
          if (seen.has(v.id)) continue;
          seen.add(v.id);
          teardownSingleVideoElement(v);
        }
      }
      for (const key of Array.from(videoAudioGraphsRef.current.keys())) {
        disposeVideoAudioGraph(key);
      }
      videosByPageRef.current.clear();
      boardVideosRef.current = [];
      boardVideoRef.current = null;
      activeVideoIdRef.current = null;
      setBoardVideos([]);
      setActiveVideoId(null);
      setVideoPlaying(false);
      setVideoTime(0);
      setVideoDuration(0);
    },
    [disposeVideoAudioGraph, setMediaAudioTrack, teardownSingleVideoElement]
  );

  const removeVideoById = useCallback(
    (id: string) => {
      const cur = boardVideosRef.current;
      const target = cur.find((v) => v.id === id);
      if (!target) return;
      const wasActive = activeVideoIdRef.current === id;
      teardownSingleVideoElement(target);
      const next = cur.filter((v) => v.id !== id);
      boardVideosRef.current = next;
      videosByPageRef.current.set(pageRef.current, next);
      setBoardVideos(next);
      setSelectedObjectId((sel) => (sel === id ? null : sel));
      if (wasActive) {
        void setMediaAudioTrack(null);
        const fallback = next.find((v) => v.fitMode !== 'sticker') || next[next.length - 1] || null;
        activeVideoIdRef.current = fallback?.id || null;
        boardVideoRef.current = fallback;
        setActiveVideoId(fallback?.id || null);
        setVideoPlaying(fallback ? !fallback.el.paused : false);
        setVideoTime(fallback ? fallback.el.currentTime || 0 : 0);
        setVideoDuration(fallback ? fallback.el.duration || 0 : 0);
      }
      if (!next.some((v) => v.fitMode !== 'sticker')) {
        customStageAspectRef.current = false;
      }
      flushComposite(true, 0);
    },
    [flushComposite, setMediaAudioTrack, teardownSingleVideoElement]
  );

  const disposeVideoOnly = useCallback(
    (clearRemoteAudio = true) => {
      disposeAllVideos(clearRemoteAudio);
    },
    [disposeAllVideos]
  );

  // Stop PPTX slide audio cleanly whenever slide changes
  useEffect(() => {
    if (slideAudioPlaying) {
      disposeSlideAudio();
      void setMediaAudioTrack(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page]);

  // Restore per-page text/stickers/videos/heading/theme when navigating multi-page whiteboard
  useEffect(() => {
    if (sourceRef.current?.kind !== 'board') return;
    // Pause any active video from the previous page so audio never bleeds across board pages
    for (const v of boardVideosRef.current) {
      if (!v.el.paused) {
        v.posterCanvas = captureVideoPoster(v.el) || v.posterCanvas;
        v.el.pause();
      }
    }
    const pgText = textItemsByPageRef.current.get(page) || [];
    const pgStickers = stickersByPageRef.current.get(page) || [];
    const pgVideos = videosByPageRef.current.get(page) || [];
    textItemsRef.current = pgText;
    setTextItems(pgText);
    stickersRef.current = pgStickers;
    setStickers(pgStickers);
    boardVideosRef.current = pgVideos;
    setBoardVideos(pgVideos);
    const nextActiveVid = pgVideos.find((v) => v.fitMode !== 'sticker') || pgVideos[pgVideos.length - 1] || null;
    activeVideoIdRef.current = nextActiveVid?.id || null;
    boardVideoRef.current = nextActiveVid;
    setActiveVideoId(nextActiveVid?.id || null);
    setVideoPlaying(false);
    setVideoTime(nextActiveVid ? nextActiveVid.el.currentTime || 0 : 0);
    setVideoDuration(nextActiveVid ? nextActiveVid.el.duration || 0 : 0);
    setAnnotationsCount((annotationsByPageRef.current.get(page)?.length || 0) + pgText.length);
    const pgMeta = boardPagesRef.current[page - 1];
    if (pgMeta) {
      setSource((prev) =>
        prev?.kind === 'board' &&
        (prev.heading !== pgMeta.heading ||
          prev.body !== pgMeta.body ||
          prev.theme !== pgMeta.theme ||
          (prev.template || 'blank') !== pgMeta.template)
          ? {
              ...prev,
              heading: pgMeta.heading,
              body: pgMeta.body,
              theme: pgMeta.theme,
              template: pgMeta.template,
            }
          : prev
      );
    }
  }, [captureVideoPoster, page]);

  const beginPresentingSource = useCallback(
    async (src: PresentationSource, initialPage = 1, keepAnnotations = false): Promise<boolean> => {
      const { canvas } = ensureCanvases();
      const isSavedPptx =
        sourceRef.current?.kind === 'pptx' &&
        savedSourceStackRef.current.some((entry) => entry.source === sourceRef.current);
      if (sourceRef.current?.kind === 'pptx' && sourceRef.current !== src && !isSavedPptx) {
        revokePptxDeck(sourceRef.current.deck);
      }
      if (src.kind === 'board') {
        if (!keepAnnotations || boardPagesRef.current.length === 0) {
          boardPagesRef.current = [
            {
              heading: src.heading,
              body: src.body,
              theme: src.theme,
              template: src.template || 'blank',
            },
          ];
          setBoardTotalPages(1);
        } else {
          const curIdx = Math.max(0, initialPage - 1);
          boardPagesRef.current[curIdx] = {
            heading: src.heading,
            body: src.body,
            theme: src.theme,
            template: src.template || boardPagesRef.current[curIdx]?.template || 'blank',
          };
        }
      }
      viewSliceRef.current = { y: 0, h: 1 };
      setSource(src);
      sourceRef.current = src;
      setPage(initialPage);
      pageRef.current = initialPage;
      setZoom(1);
      zoomRef.current = 1;
      setPan({ x: 0, y: 0 });
      panRef.current = { x: 0, y: 0 };
      laserPosRef.current = null;
      setSpotlightStickerId(null);
      setSelectedObjectId(null);
      if (!keepAnnotations) {
        annotationsByPageRef.current.clear();
        textItemsByPageRef.current.clear();
        stickersByPageRef.current.clear();
        draftItemRef.current = null;
        setTextItems([]);
        textItemsRef.current = [];
        setAnnotationsCount(0);
        redrawInkLayer();
      }

      if (sourceRef.current !== src) {
        pdfCacheRef.current.clear();
      }
      let stream = streamRef.current;
      if (!stream || stream.getVideoTracks().length === 0 || stream.getVideoTracks().every((t) => t.readyState === 'ended')) {
        const capFps = Math.min(24, presentationBudgetRef.current?.targetFps || 24);
        const cap =
          (canvas as HTMLCanvasElement & { captureStream?: (fps?: number) => MediaStream }).captureStream?.(capFps) ||
          null;
        if (!cap) return false;
        stream = cap;
        streamRef.current = stream;
      }

      lastFrameSentRef.current = 0;
      const ok = await startCustomScreenStream(stream, {
        mode: 'file',
        title: src.title,
        sendSnapshots: false,
      });
      if (!ok) {
        setSource(null);
        sourceRef.current = null;
        if (streamRef.current) {
          streamRef.current.getTracks().forEach((tr) => tr.stop());
          streamRef.current = null;
        }
        return false;
      }
      sendMediaStateRef.current?.({
        kind: src.kind,
        playing: src.kind === 'news',
        title: src.title,
      });
      if (src.kind !== 'news') {
        window.setTimeout(() => flushComposite(true, 0), 40);
      }
      return true;
    },
    [ensureCanvases, flushComposite, redrawInkLayer, startCustomScreenStream]
  );

  const stopNewsAudio = useCallback((notifyRemote = true) => {
    if (newsTickRef.current !== null) {
      window.clearInterval(newsTickRef.current);
      newsTickRef.current = null;
    }
    if (newsAudioRef.current) {
      try {
        newsAudioRef.current.onended = null;
        newsAudioRef.current.ontimeupdate = null;
        newsAudioRef.current.onloadedmetadata = null;
        newsAudioRef.current.onwaiting = null;
        newsAudioRef.current.onplaying = null;
        newsAudioRef.current.oncanplay = null;
        newsAudioRef.current.onerror = null;
        newsAudioRef.current.pause();
        newsAudioRef.current.removeAttribute('src');
        newsAudioRef.current.load();
      } catch {
        // ignore
      }
      newsAudioRef.current = null;
    }
    try {
      newsWorkletRef.current?.dispose();
    } catch {
      // ignore
    }
    newsWorkletRef.current = null;
    if (newsCtxRef.current) {
      try {
        void newsCtxRef.current.close();
      } catch {
        // ignore
      }
      newsCtxRef.current = null;
    }
    newsAudioUrlRef.current = '';
    newsPlayingRef.current = false;
    setNewsPlaying(false);
    setNewsBuffering(false);
    setNewsPlayBlocked(false);
    newsTimeRef.current = 0;
    setNewsTime(0);
    setNewsDuration(0);
    if (notifyRemote) {
      sendNewsStateRef.current?.(null);
    }
    void setMediaAudioTrack(null);
  }, [setMediaAudioTrack]);

  const attachNewsListeners = useCallback((aud: HTMLAudioElement) => {
    aud.onloadedmetadata = () => {
      if (Number.isFinite(aud.duration) && aud.duration > 0) {
        setNewsDuration(aud.duration);
      }
    };
    aud.ontimeupdate = () => {
      newsTimeRef.current = aud.currentTime || 0;
      setNewsTime(newsTimeRef.current);
    };
    aud.onwaiting = () => setNewsBuffering(true);
    aud.oncanplay = () => setNewsBuffering(false);
    aud.onplaying = () => {
      setNewsBuffering(false);
      setNewsPlayBlocked(false);
      newsPlayingRef.current = true;
      setNewsPlaying(true);
      sendNewsStateRef.current?.({ playing: true, timeSec: aud.currentTime || newsTimeRef.current });
    };
    aud.onpause = () => {
      if (aud.ended) return;
      newsPlayingRef.current = false;
      setNewsPlaying(false);
      setNewsBuffering(false);
      sendNewsStateRef.current?.({ playing: false, timeSec: aud.currentTime || newsTimeRef.current });
    };
    aud.onended = () => {
      newsPlayingRef.current = false;
      setNewsPlaying(false);
      setNewsBuffering(false);
      sendNewsStateRef.current?.({ playing: false, timeSec: newsTimeRef.current });
    };
    aud.onerror = () => {
      setNewsBuffering(false);
      newsPlayingRef.current = false;
      setNewsPlaying(false);
    };
  }, []);

  const playNewsEpisode = useCallback(
    async (
      ep: { title: string; audioUrl: string },
      segments: Array<{ tSec: number; endSec?: number; textDe: string }>
    ): Promise<boolean> => {
      // Switching episodes directly: don't flash null to viewers before the new episode arrives.
      stopNewsAudio(false);

      // Build & start loading direct native MP3 immediately (no createMediaElementSource CORS silence trap!)
      const aud = new Audio();
      aud.preload = 'auto';
      aud.setAttribute('playsinline', '');
      aud.src = ep.audioUrl;
      newsAudioRef.current = aud;
      newsAudioUrlRef.current = ep.audioUrl;
      attachNewsListeners(aud);
      setNewsBuffering(true);
      setNewsPlayBlocked(false);
      // Kick off loading & play synchronously while user click gesture is still active
      const playPromise = aud.play().catch(() => {
        setNewsPlayBlocked(true);
        setNewsBuffering(false);
        return undefined;
      });

      const ok = await beginPresentingSource({
        kind: 'news',
        title: ep.title,
        segments,
        audioUrl: ep.audioUrl,
        episodeId: ep.title,
        numPages: 1,
      });
      if (!ok) {
        stopNewsAudio(true);
        return false;
      }
      setTool('select');
      // Broadcast full DW transcript + native audio URL immediately so viewers buffer in parallel!
      sendNewsStateRef.current?.({
        full: true,
        title: ep.title,
        audioUrl: ep.audioUrl,
        segments,
        playing: true,
        timeSec: 0,
      });
      newsPlayingRef.current = true;
      setNewsPlaying(true);
      void playPromise;

      if (newsTickRef.current !== null) {
        window.clearInterval(newsTickRef.current);
      }
      newsTickRef.current = window.setInterval(() => {
        const curEl = newsAudioRef.current;
        if (!curEl) return;
        const cur = curEl.currentTime || newsTimeRef.current;
        newsTimeRef.current = cur;
        setNewsTime(cur);
        if (newsPlayingRef.current) {
          sendNewsStateRef.current?.({ playing: true, timeSec: cur });
        }
      }, 1000);
      return true;
    },
    [attachNewsListeners, beginPresentingSource, stopNewsAudio]
  );

  const pauseNewsAudio = useCallback(() => {
    const aud = newsAudioRef.current;
    if (aud) {
      try {
        aud.pause();
      } catch {
        // ignore
      }
    }
    newsPlayingRef.current = false;
    setNewsPlaying(false);
    setNewsBuffering(false);
    sendNewsStateRef.current?.({ playing: false, timeSec: aud?.currentTime ?? newsTimeRef.current });
  }, []);

  const resumeNewsAudio = useCallback(async () => {
    let aud = newsAudioRef.current;
    const targetUrl =
      newsAudioUrlRef.current ||
      (sourceRef.current?.kind === 'news' ? sourceRef.current.audioUrl : '');
    if (!aud && targetUrl) {
      aud = new Audio();
      aud.preload = 'auto';
      aud.setAttribute('playsinline', '');
      aud.src = targetUrl;
      newsAudioRef.current = aud;
      newsAudioUrlRef.current = targetUrl;
      attachNewsListeners(aud);
    }
    if (!aud) return;
    if (aud.ended && Number.isFinite(aud.duration) && aud.duration > 0) {
      aud.currentTime = 0;
      newsTimeRef.current = 0;
      setNewsTime(0);
    } else if (Math.abs((aud.currentTime || 0) - newsTimeRef.current) > 0.6 && newsTimeRef.current > 0) {
      try {
        aud.currentTime = newsTimeRef.current;
      } catch {
        // ignore
      }
    }
    setNewsPlayBlocked(false);
    try {
      await aud.play();
      newsPlayingRef.current = true;
      setNewsPlaying(true);
      setNewsBuffering(false);
      sendNewsStateRef.current?.({ playing: true, timeSec: aud.currentTime || newsTimeRef.current });
    } catch {
      // Retry once after reload if the remote HTTP stream dropped while paused
      try {
        const resumeAt = newsTimeRef.current;
        aud.load();
        await new Promise<void>((res) => {
          const timer = window.setTimeout(res, 1500);
          aud!.addEventListener(
            'canplay',
            () => {
              window.clearTimeout(timer);
              res();
            },
            { once: true }
          );
        });
        if (resumeAt > 0) {
          try {
            aud.currentTime = resumeAt;
          } catch {
            // ignore
          }
        }
        await aud.play();
        newsPlayingRef.current = true;
        setNewsPlaying(true);
        setNewsBuffering(false);
        sendNewsStateRef.current?.({ playing: true, timeSec: aud.currentTime || resumeAt });
      } catch {
        newsPlayingRef.current = false;
        setNewsPlaying(false);
        setNewsBuffering(false);
        setNewsPlayBlocked(true);
        sendNewsStateRef.current?.({ playing: false, timeSec: newsTimeRef.current });
      }
    }
  }, [attachNewsListeners]);

  const seekNews = useCallback((tSec: number) => {
    const target = Math.max(0, tSec);
    const aud = newsAudioRef.current;
    if (aud) {
      try {
        aud.currentTime = target;
      } catch {
        // ignore
      }
    }
    newsTimeRef.current = target;
    setNewsTime(target);
    sendNewsStateRef.current?.({ playing: newsPlayingRef.current, timeSec: target });
  }, []);

  // Leaving the news board (any other source) tears the broadcast audio down.
  useEffect(() => {
    if (sourceRef.current && sourceRef.current.kind !== 'news') {
      stopNewsAudio();
    }
  }, [source, stopNewsAudio]);

  useEffect(
    () => () => {
      stopNewsAudio();
    },
    [stopNewsAudio]
  );


  // Append 1 or more images as draggable, resizable stickers (NEVER wipes existing videos or stickers!)
  const addImagesToBoard = useCallback(
    async (files: FileList | File[]): Promise<{ ok: boolean; error?: boolean }> => {
      const list = Array.from(files).filter(
        (f) => f.type.startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp|svg)$/i.test(f.name)
      );
      if (list.length === 0) return { ok: false, error: true };
      setLoadingFile(true);
      try {
        const loaded: BoardImageSticker[] = [];
        const isAlreadyBoard = sourceRef.current?.kind === 'board' || boardVideosRef.current.length > 0;
        const existingCount = stickersRef.current.length + boardVideosRef.current.length;
        // Shrink any fullscreen video into a paused poster so the newly added image poster is visible side-by-side
        if (boardVideosRef.current.some((v) => v.fitMode !== 'sticker')) {
          const updatedVids = boardVideosRef.current.map((v, vi) => {
            if (v.fitMode === 'sticker') return v;
            const posterCanvas = captureVideoPoster(v.el) || v.posterCanvas;
            if (!v.el.paused) v.el.pause();
            const slotIdx = vi % 4;
            return {
              ...v,
              posterCanvas,
              fitMode: 'sticker' as VideoFitMode,
              box: {
                x: Math.min(0.60, 0.04 + (slotIdx % 2) * 0.40),
                y: Math.min(0.56, 0.06 + Math.floor(slotIdx / 2) * 0.44),
                w: 0.36,
                h: 0.38,
              },
            };
          });
          boardVideosRef.current = updatedVids;
          videosByPageRef.current.set(pageRef.current, updatedVids);
          setBoardVideos(updatedVids);
          setVideoPlaying(false);
          customStageAspectRef.current = false;
        }
        for (let i = 0; i < list.length; i++) {
          const f = list[i];
          const url = URL.createObjectURL(f);
          const img = new Image();
          await new Promise<void>((resolve, reject) => {
            img.onload = () => resolve();
            img.onerror = () => reject(new Error('img-fail'));
            img.src = url;
          });
          if (typeof img.decode === 'function') {
            await img.decode().catch(() => undefined);
          }
          URL.revokeObjectURL(url);
          const idx = existingCount + i;
          // Smart non-overlapping poster slot placement
          const col = idx % 2;
          const row = Math.floor(idx / 2) % 2;
          const isSingleFresh = !isAlreadyBoard && existingCount === 0 && list.length === 1;
          // Keep the board canvas synced to the FULL screen-frame aspect ratio so the entire area
          // from speaker rail to glowing edge is drawable/interactive; image draws crisp & centered!
          if (isSingleFresh) {
            customStageAspectRef.current = false;
            setPdfFitMode('fit-page');
          }
          const defaultW = isSingleFresh ? 1 : 0.36;
          const defaultH = isSingleFresh ? 1 : 0.40;
          const x = isSingleFresh ? 0 : Math.min(0.60, 0.04 + col * 0.42);
          const y = isSingleFresh ? 0 : Math.min(0.56, 0.06 + row * 0.44);
          loaded.push({
            id: nextId(),
            name: f.name,
            el: img,
            x,
            y,
            w: defaultW,
            h: defaultH,
          });
        }

        const nextStickers = [...(isAlreadyBoard ? stickersRef.current : []), ...loaded];
        stickersRef.current = nextStickers;
        stickersByPageRef.current.set(pageRef.current, nextStickers);
        setStickers(nextStickers);
        setSelectedObjectId(loaded[0].id);

        if (!isAlreadyBoard) {
          const ok = await beginPresentingSource(
            {
              kind: 'board',
              title: loaded[0].name,
              heading: '',
              body: '',
              theme: 'dark',
            },
            1,
            false
          );
          if (ok) {
            setTool('select');
          }
          return { ok, error: !ok };
        }
        setTool('select');
        flushComposite(true, 0);
        return { ok: true };
      } catch {
        return { ok: false, error: true };
      } finally {
        setLoadingFile(false);
      }
    },
    [beginPresentingSource, captureVideoPoster, flushComposite, setStageResolution]
  );

  // Load a video onto the board WITHOUT deleting existing videos or image posters!
  // Any previously fullscreen video auto-shrinks into a paused poster snapshot.
  const loadVideoToBoard = useCallback(
    async (file: File): Promise<{ ok: boolean; error?: boolean }> => {
      setLoadingFile(true);
      // Pre-create & unlock AudioContext SYNCHRONOUSLY while user file-input gesture is active
      let preUnlockedCtx: AudioContext | null = null;
      try {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (AudioCtx) {
          preUnlockedCtx = new AudioCtx({ latencyHint: 'interactive' });
          if (preUnlockedCtx.state === 'suspended') {
            void preUnlockedCtx.resume().catch(() => undefined);
          }
        }
      } catch {
        preUnlockedCtx = null;
      }

      const itemId = nextId();
      let url = '';
      try {
        disposeSlideAudio();

        url = URL.createObjectURL(file);
        const vid = document.createElement('video');
        vid.playsInline = true;
        vid.muted = false; // Audio is routed through WebAudio so local monitor & room broadcast share one source
        vid.preload = 'auto';
        vid.src = url;
        // Mount in hidden DOM host so mobile Chrome/Safari never throttles video audio decoding
        const host = ensureHiddenMediaHost();
        if (host) host.appendChild(vid);

        await new Promise<void>((resolve, reject) => {
          const onReady = () => {
            cleanup();
            resolve();
          };
          const onErr = () => {
            cleanup();
            reject(new Error('video-fail'));
          };
          const cleanup = () => {
            vid.removeEventListener('loadeddata', onReady);
            vid.removeEventListener('error', onErr);
          };
          vid.addEventListener('loadeddata', onReady);
          vid.addEventListener('error', onErr);
        });

        vid.addEventListener('ended', () => {
          if (activeVideoIdRef.current === itemId) {
            setVideoPlaying(false);
            sendMediaStateRef.current?.({
              kind: 'video',
              playing: false,
              timeSec: vid.currentTime || 0,
              durationSec: vid.duration || 0,
              title: file.name,
            });
          }
          flushComposite(true, 0);
        });
        vid.addEventListener('play', () => {
          const g = videoAudioGraphsRef.current.get(itemId);
          if (g?.ctx.state === 'suspended') {
            void g.ctx.resume().catch(() => undefined);
          }
          if (activeVideoIdRef.current === itemId) {
            sendMediaStateRef.current?.({
              kind: 'video',
              playing: true,
              timeSec: vid.currentTime || 0,
              durationSec: vid.duration || 0,
              title: file.name,
            });
          }
        });
        vid.addEventListener('pause', () => {
          if (activeVideoIdRef.current === itemId && !vid.ended) {
            sendMediaStateRef.current?.({
              kind: 'video',
              playing: false,
              timeSec: vid.currentTime || 0,
              durationSec: vid.duration || 0,
              title: file.name,
            });
          }
        });

        const existingVideos = boardVideosRef.current;
        const isAlreadyBoard = sourceRef.current?.kind === 'board' || existingVideos.length > 0;
        const hasExistingMedia = existingVideos.length > 0 || stickersRef.current.length > 0;

        // Auto-shrink any previous fullscreen video into a paused poster snapshot & pause other videos
        const preservedVideos: BoardVideoItem[] = existingVideos.map((prev, idx) => {
          const posterCanvas = captureVideoPoster(prev.el) || prev.posterCanvas;
          if (!prev.el.paused) prev.el.pause();
          if (prev.fitMode !== 'sticker') {
            const slotIdx = idx % 4;
            return {
              ...prev,
              posterCanvas,
              fitMode: 'sticker' as VideoFitMode,
              box: {
                x: Math.min(0.60, 0.04 + (slotIdx % 2) * 0.42),
                y: Math.min(0.56, 0.06 + Math.floor(slotIdx / 2) * 0.44),
                w: 0.34,
                h: 0.36,
              },
            };
          }
          return { ...prev, posterCanvas };
        });

        // Always keep board canvas filling 100% of the stage frame edge-to-edge so annotations
        // and video cover the full width from the speaker rail to the far cyan border (no dead strips).
        customStageAspectRef.current = false;
        setPdfFitMode('fit-page');

        const slotCount = preservedVideos.length + stickersRef.current.length;
        const item: BoardVideoItem = {
          id: itemId,
          name: file.name,
          url,
          el: vid,
          fitMode: hasExistingMedia ? 'sticker' : 'contain',
          box: {
            x: Math.min(0.60, 0.04 + (slotCount % 2) * 0.42),
            y: Math.min(0.56, 0.06 + (Math.floor(slotCount / 2) % 2) * 0.44),
            w: 0.36,
            h: 0.38,
          },
          posterCanvas: captureVideoPoster(vid) || undefined,
        };
        const nextVideos = [...preservedVideos, item];
        boardVideosRef.current = nextVideos;
        videosByPageRef.current.set(pageRef.current, nextVideos);
        setBoardVideos(nextVideos);
        activeVideoIdRef.current = item.id;
        boardVideoRef.current = item;
        setActiveVideoId(item.id);
        setSelectedObjectId(hasExistingMedia ? item.id : null);
        setVideoDuration(vid.duration || 0);
        setVideoTime(0);
        setVideoMuted(false);

        if (!isAlreadyBoard) {
          const ok = await beginPresentingSource(
            {
              kind: 'board',
              title: file.name,
              heading: '',
              body: '',
              theme: 'dark',
              template: 'blank',
            },
            1,
            false
          );
          if (!ok) {
            if (preUnlockedCtx) void preUnlockedCtx.close().catch(() => undefined);
            removeVideoById(item.id);
            return { ok: false, error: true };
          }
        }

        // Route <video> audio into reusable per-video WebAudio graph (WebRTC track + WS media_pcm tap)
        let audioTrack: MediaStreamTrack | null = null;
        try {
          const AudioCtx =
            window.AudioContext ||
            (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
          const actx = preUnlockedCtx || (AudioCtx ? new AudioCtx({ latencyHint: 'interactive' }) : null);
          if (actx) {
            if (actx.state === 'suspended') {
              await actx.resume().catch(() => undefined);
            }
            const srcNode = actx.createMediaElementSource(vid);
            const monitorGain = actx.createGain();
            monitorGain.gain.value = audioRouteKindRef.current === 'speaker' ? 0.24 : 0.42;
            srcNode.connect(monitorGain);
            monitorGain.connect(actx.destination);

            const dest = actx.createMediaStreamDestination();
            srcNode.connect(dest);
            audioTrack = dest.stream.getAudioTracks()[0] || null;

            const worklet = await createPcmWorkletCapture({
              ctx: actx,
              source: srcNode,
              targetSr: 24000,
              frameSamples: 480,
              highPass: false,
              onFrame: (frame, sr) => {
                // Only push audio frames from the active video so paused/background videos never bleed
                if (activeVideoIdRef.current !== itemId) return;
                pushMediaAudioFrameRef.current?.(frame, null, sr);
              },
            });
            videoAudioGraphsRef.current.set(itemId, {
              ctx: actx,
              monitorGain,
              audioTrack,
              worklet,
            });
          }
        } catch {
          if (preUnlockedCtx) void preUnlockedCtx.close().catch(() => undefined);
          audioTrack = null;
        }

        if (!audioTrack) {
          try {
            const cap = (vid as HTMLVideoElement & { captureStream?: () => MediaStream }).captureStream?.();
            audioTrack = cap?.getAudioTracks()[0] || null;
          } catch {
            // ignore
          }
        }
        await setMediaAudioTrack(audioTrack);

        try {
          await vid.play();
          setVideoPlaying(true);
        } catch {
          setVideoPlaying(false);
        }
        if (hasExistingMedia) {
          setTool('select');
        }
        flushComposite(true, 0);
        return { ok: true };
      } catch {
        if (preUnlockedCtx) void preUnlockedCtx.close().catch(() => undefined);
        if (url) {
          try {
            URL.revokeObjectURL(url);
          } catch {
            // ignore
          }
        }
        return { ok: false, error: true };
      } finally {
        setLoadingFile(false);
      }
    },
    [
      beginPresentingSource,
      captureVideoPoster,
      disposeSlideAudio,
      ensureHiddenMediaHost,
      flushComposite,
      removeVideoById,
      setMediaAudioTrack,
      setStageResolution,
    ]
  );

  // Play/pause embedded PowerPoint slide audio and broadcast it over WebRTC + WS media_pcm
  const toggleSlideAudio = useCallback(async () => {
    if (sourceRef.current?.kind !== 'pptx') return;
    const slide = sourceRef.current.deck.slides[pageRef.current - 1];
    if (!slide?.audioUrl) return;

    if (slideAudioElRef.current && !slideAudioElRef.current.paused) {
      slideAudioElRef.current.pause();
      setSlideAudioPlaying(false);
      return;
    }

    if (!slideAudioElRef.current) {
      const aud = new Audio(slide.audioUrl);
      aud.crossOrigin = 'anonymous';
      aud.onended = () => setSlideAudioPlaying(false);
      slideAudioElRef.current = aud;
      const host = ensureHiddenMediaHost();
      if (host) host.appendChild(aud);
      try {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (AudioCtx) {
          const actx = new AudioCtx({ latencyHint: 'interactive' });
          slideAudioCtxRef.current = actx;
          if (actx.state === 'suspended') await actx.resume().catch(() => undefined);
          const node = actx.createMediaElementSource(aud);
          const monitorGain = actx.createGain();
          monitorGain.gain.value = audioRouteKindRef.current === 'speaker' ? 0.28 : 0.48;
          node.connect(monitorGain);
          monitorGain.connect(actx.destination);
          const dest = actx.createMediaStreamDestination();
          node.connect(dest);
          const track = dest.stream.getAudioTracks()[0] || null;
          slideWorkletRef.current?.dispose();
          slideWorkletRef.current = await createPcmWorkletCapture({
            ctx: actx,
            source: node,
            targetSr: 24000,
            frameSamples: 480,
            highPass: false,
            onFrame: (frame, sr) => {
              pushMediaAudioFrameRef.current?.(frame, null, sr);
            },
          });
          if (track) await setMediaAudioTrack(track);
        }
      } catch {
        // ignore
      }
    } else if (slideAudioCtxRef.current?.state === 'suspended') {
      await slideAudioCtxRef.current.resume().catch(() => undefined);
    }

    try {
      await slideAudioElRef.current.play();
      setSlideAudioPlaying(true);
    } catch {
      setSlideAudioPlaying(false);
    }
  }, [ensureHiddenMediaHost, setMediaAudioTrack]);

  const openDeviceFiles = useCallback(
    async (
      files: FileList | File[]
    ): Promise<{ ok: boolean; error?: boolean; legacyPpt?: boolean; legacyDoc?: boolean }> => {
      const arr = Array.from(files);
      if (arr.length === 0) return { ok: false, error: true };
      const first = arr[0];
      const lower = first.name.toLowerCase();

      if (lower.endsWith('.ppt')) {
        return { ok: false, error: true, legacyPpt: true };
      }
      if (lower.endsWith('.doc') && !lower.endsWith('.docx')) {
        return { ok: false, error: true, legacyDoc: true };
      }

      if (first.type.startsWith('video/') || /\.(mp4|webm|mov|m4v|mkv)$/i.test(lower)) {
        return await loadVideoToBoard(first);
      }

      if (first.type.startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp|svg)$/i.test(lower)) {
        return await addImagesToBoard(arr);
      }

      setLoadingFile(true);
      try {
        // Opening a brand-new file resets the quick-board return stack and frees any paused PPTX decks.
        for (const saved of savedSourceStackRef.current) {
          if (saved.source.kind === 'pptx') revokePptxDeck(saved.source.deck);
        }
        savedSourceStackRef.current = [];
        setHasPreviousContent(false);
        disposeAllVideos(true);
        disposeSlideAudio();
        setStickers([]);
        stickersRef.current = [];

        if (
          lower.endsWith('.pptx') ||
          first.type === 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
        ) {
          customStageAspectRef.current = true;
          setStageResolution(STAGE_HD_W, STAGE_HD_H);
          setPdfFitMode('fit-page');
          setTool('select');
          const deck = await parsePptxFile(first);
          const ok = await beginPresentingSource({
            kind: 'pptx',
            title: first.name,
            deck,
            numPages: deck.slides.length,
          });
          return { ok, error: !ok };
        }

        if (
          lower.endsWith('.docx') ||
          first.type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
        ) {
          const doc = await parseDocxFile(first);
          customStageAspectRef.current = true;
          setStageResolution(1654, 2339);
          setPdfFitMode('fit-width');
          setTool('select');
          const ok = await beginPresentingSource({
            kind: 'docx',
            title: first.name,
            doc,
            numPages: Math.max(1, doc.pages.length),
          });
          return { ok, error: !ok };
        }

        if (first.type === 'application/pdf' || lower.endsWith('.pdf')) {
          const pdfjsLib = await import('pdfjs-dist');
          const workerMod = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
          pdfjsLib.GlobalWorkerOptions.workerSrc = workerMod.default;
          const bytes = new Uint8Array(await first.arrayBuffer());
          const doc = await pdfjsLib.getDocument({ data: bytes }).promise;
          let portraitDefaultFit = false;
          try {
            const p1 = await doc.getPage(1);
            const vp1 = p1.getViewport({ scale: 1 });
            if (vp1.height > vp1.width * 1.05) {
              portraitDefaultFit = true;
              customStageAspectRef.current = true;
              setStageResolution(
                1920,
                Math.min(2880, Math.max(1920, Math.round(1920 * (vp1.height / vp1.width))))
              );
            } else {
              customStageAspectRef.current = true;
              setStageResolution(STAGE_HD_W, STAGE_HD_H);
            }
          } catch {
            customStageAspectRef.current = true;
            setStageResolution(STAGE_HD_W, STAGE_HD_H);
          }
          setPdfFitMode(portraitDefaultFit ? 'fit-width' : 'fit-page');
          setTool('select');
          const ok = await beginPresentingSource({
            kind: 'pdf',
            title: first.name,
            doc,
            numPages: doc.numPages || 1,
          });
          return { ok, error: !ok };
        }

        customStageAspectRef.current = true;
        setStageResolution(STAGE_HD_W, STAGE_HD_H);
        setPdfFitMode('fit-page');
        const txt = await first.text();
        const { base } = ensureCanvases();
        const g = base.getContext('2d');
        const uiScale = base.width / 1280;
        let wrapped: string[] = [];
        if (g) {
          g.font = `600 ${Math.round(28 * uiScale)}px system-ui, -apple-system, sans-serif`;
          wrapped = wrapCanvasLines(g, txt, base.width - 112 * uiScale);
        } else {
          wrapped = txt.split(/\r?\n/);
        }
        const pages: string[][] = [];
        for (let i = 0; i < wrapped.length; i += 12) {
          pages.push(wrapped.slice(i, i + 12));
        }
        if (pages.length === 0) pages.push(['—']);
        const ok = await beginPresentingSource({ kind: 'text', title: first.name, pages });
        return { ok, error: !ok };
      } catch {
        return { ok: false, error: true };
      } finally {
        setLoadingFile(false);
      }
    },
    [
      addImagesToBoard,
      beginPresentingSource,
      disposeAllVideos,
      disposeSlideAudio,
      ensureCanvases,
      loadVideoToBoard,
      setStageResolution,
    ]
  );

  const openLessonBoard = useCallback(
    async (cfg: { heading: string; body: string; theme: BoardTheme }): Promise<boolean> => {
      const keepExisting = sourceRef.current?.kind === 'board';
      const activeTemplate =
        sourceRef.current?.kind === 'board' ? sourceRef.current.template || 'blank' : 'blank';
      if (!keepExisting) {
        customStageAspectRef.current = false;
        disposeVideoOnly(true);
        disposeSlideAudio();
        setStickers([]);
        stickersRef.current = [];
        stickersByPageRef.current.clear();
        textItemsByPageRef.current.clear();
      }
      return await beginPresentingSource(
        {
          kind: 'board',
          title: cfg.heading.trim() || 'DeutschFlow Board',
          heading: cfg.heading.trim(),
          body: cfg.body,
          theme: cfg.theme,
          template: activeTemplate,
        },
        keepExisting ? pageRef.current : 1,
        keepExisting
      );
    },
    [beginPresentingSource, disposeSlideAudio, disposeVideoOnly]
  );

  const updateBoardTheme = useCallback((theme: BoardTheme) => {
    const idx = Math.max(0, pageRef.current - 1);
    if (boardPagesRef.current[idx]) {
      boardPagesRef.current[idx] = { ...boardPagesRef.current[idx], theme };
    }
    setSource((prev) => (prev?.kind === 'board' ? { ...prev, theme } : prev));
  }, []);

  const updateBoardTemplate = useCallback((template: BoardTemplate) => {
    const idx = Math.max(0, pageRef.current - 1);
    if (boardPagesRef.current[idx]) {
      boardPagesRef.current[idx] = { ...boardPagesRef.current[idx], template };
    }
    setSource((prev) => (prev?.kind === 'board' ? { ...prev, template } : prev));
  }, []);

  const addBoardPage = useCallback(() => {
    if (sourceRef.current?.kind !== 'board') return;
    const cur = boardPagesRef.current[Math.max(0, pageRef.current - 1)] || {
      heading: sourceRef.current.heading,
      body: sourceRef.current.body,
      theme: sourceRef.current.theme,
      template: sourceRef.current.template || 'blank',
    };
    const nextPages = [
      ...boardPagesRef.current,
      { heading: '', body: '', theme: cur.theme, template: cur.template },
    ];
    boardPagesRef.current = nextPages;
    setBoardTotalPages(nextPages.length);
    setPage(nextPages.length);
  }, []);

  const setViewportSlice = useCallback(
    (y: number, h: number, force = false) => {
      const clampedH = Math.max(0.1, Math.min(1, Number.isFinite(h) ? h : 1));
      const clampedY = Math.max(0, Math.min(1 - clampedH, Number.isFinite(y) ? y : 0));
      const prev = viewSliceRef.current;
      const changed = Math.abs(prev.y - clampedY) > 0.004 || Math.abs(prev.h - clampedH) > 0.004;
      viewSliceRef.current = { y: clampedY, h: clampedH };
      if (changed || force) {
        flushComposite(force, force ? 0 : 80);
      }
    },
    [flushComposite]
  );

  // Floating "+" button: on board adds a new blank page; on ANY other content (PDF, PPTX, DOCX, video, text, news)
  // saves the current content onto the stack, pauses active media cleanly, and opens a fresh blank explanation board.
  const openQuickCleanBoard = useCallback(async () => {
    const curSource = sourceRef.current;
    if (!curSource) return;
    if (curSource.kind === 'board') {
      addBoardPage();
      return;
    }
    savedSourceStackRef.current.push({
      source: curSource,
      page: pageRef.current,
      pdfFitMode,
      annotations: new Map(annotationsByPageRef.current),
      texts: new Map(textItemsByPageRef.current),
      stickers: new Map(stickersByPageRef.current),
      boardPages: [...boardPagesRef.current],
      stageW: stageSizeRef.current.w,
      stageH: stageSizeRef.current.h,
      customAspect: customStageAspectRef.current,
    });
    setHasPreviousContent(true);
    // Pause slide audio / news audio cleanly without destroying saved resources
    if (slideAudioElRef.current && !slideAudioElRef.current.paused) {
      slideAudioElRef.current.pause();
      setSlideAudioPlaying(false);
    }
    if (curSource.kind === 'news') {
      pauseNewsAudio();
    }
    customStageAspectRef.current = false;
    viewSliceRef.current = { y: 0, h: 1 };
    setStickers([]);
    stickersRef.current = [];
    setTool('pen');
    await beginPresentingSource(
      {
        kind: 'board',
        title: 'DeutschFlow Board',
        heading: '',
        body: '',
        theme: 'dark',
        template: 'blank',
      },
      1,
      false
    );
  }, [addBoardPage, beginPresentingSource, pauseNewsAudio, pdfFitMode]);

  const returnToPreviousContent = useCallback(async () => {
    const saved = savedSourceStackRef.current.pop();
    setHasPreviousContent(savedSourceStackRef.current.length > 0);
    if (!saved) return;
    annotationsByPageRef.current = saved.annotations;
    textItemsByPageRef.current = saved.texts;
    stickersByPageRef.current = saved.stickers;
    boardPagesRef.current = saved.boardPages;
    customStageAspectRef.current = saved.customAspect;
    setStageResolution(saved.stageW, saved.stageH);
    setPdfFitMode(saved.pdfFitMode);
    viewSliceRef.current = { y: 0, h: 1 };
    const restoredStickers = saved.stickers.get(saved.page) || [];
    stickersRef.current = restoredStickers;
    setStickers(restoredStickers);
    const restoredTexts = saved.texts.get(saved.page) || [];
    textItemsRef.current = restoredTexts;
    setTextItems(restoredTexts);
    setSource(saved.source);
    sourceRef.current = saved.source;
    setPage(saved.page);
    pageRef.current = saved.page;
    setZoom(1);
    zoomRef.current = 1;
    setPan({ x: 0, y: 0 });
    panRef.current = { x: 0, y: 0 };
    setSelectedObjectId(null);
    setSpotlightStickerId(null);
    setTool('select');
    redrawInkLayer();
    flushComposite(true, 0);
  }, [flushComposite, redrawInkLayer, setStageResolution]);

  // Delete any specific whiteboard page/copy, disposing videos on that page and shifting subsequent pages cleanly
  const deleteBoardPage = useCallback(
    (targetPageNum?: number) => {
      if (sourceRef.current?.kind !== 'board') return;
      const curPages = boardPagesRef.current;
      if (curPages.length <= 1) return;
      const target = Math.max(1, Math.min(curPages.length, targetPageNum ?? pageRef.current));

      // Dispose video elements that lived exclusively on the deleted page
      const doomedVideos = videosByPageRef.current.get(target) || [];
      let killedActiveAudio = false;
      for (const v of doomedVideos) {
        if (activeVideoIdRef.current === v.id) {
          killedActiveAudio = true;
        }
        teardownSingleVideoElement(v);
      }
      if (killedActiveAudio) {
        void setMediaAudioTrack(null);
      }

      const shiftMap = <T,>(map: Map<number, T>) => {
        const entries = Array.from(map.entries());
        map.clear();
        for (const [k, val] of entries) {
          if (k < target) map.set(k, val);
          else if (k > target) map.set(k - 1, val);
        }
      };
      shiftMap(annotationsByPageRef.current);
      shiftMap(textItemsByPageRef.current);
      shiftMap(stickersByPageRef.current);
      shiftMap(videosByPageRef.current);

      const nextPages = curPages.filter((_, idx) => idx !== target - 1);
      boardPagesRef.current = nextPages;
      const nextActivePage = Math.max(
        1,
        Math.min(
          nextPages.length,
          pageRef.current > target
            ? pageRef.current - 1
            : pageRef.current === target
              ? Math.min(target, nextPages.length)
              : pageRef.current
        )
      );

      pageRef.current = nextActivePage;
      setBoardTotalPages(nextPages.length);
      setPage(nextActivePage);

      const pgText = textItemsByPageRef.current.get(nextActivePage) || [];
      const pgStickers = stickersByPageRef.current.get(nextActivePage) || [];
      const pgVideos = videosByPageRef.current.get(nextActivePage) || [];
      textItemsRef.current = pgText;
      setTextItems(pgText);
      stickersRef.current = pgStickers;
      setStickers(pgStickers);
      boardVideosRef.current = pgVideos;
      setBoardVideos(pgVideos);
      const nextActiveVid = pgVideos.find((v) => v.fitMode !== 'sticker') || pgVideos[pgVideos.length - 1] || null;
      activeVideoIdRef.current = nextActiveVid?.id || null;
      boardVideoRef.current = nextActiveVid;
      setActiveVideoId(nextActiveVid?.id || null);
      setVideoPlaying(false);
      setVideoTime(nextActiveVid ? nextActiveVid.el.currentTime || 0 : 0);
      setVideoDuration(nextActiveVid ? nextActiveVid.el.duration || 0 : 0);
      setAnnotationsCount((annotationsByPageRef.current.get(nextActivePage)?.length || 0) + pgText.length);
      setSelectedObjectId(null);
      setSpotlightStickerId(null);

      const pgMeta = nextPages[nextActivePage - 1];
      if (pgMeta) {
        setSource((prev) =>
          prev?.kind === 'board'
            ? {
                ...prev,
                heading: pgMeta.heading,
                body: pgMeta.body,
                theme: pgMeta.theme,
                template: pgMeta.template,
              }
            : prev
        );
      }
      redrawInkLayer();
      flushComposite(true, 0);
    },
    [flushComposite, redrawInkLayer, setMediaAudioTrack, teardownSingleVideoElement]
  );

  const startLessonTimer = useCallback((seconds: number) => {
    if (seconds <= 0) {
      setTimerRunning(false);
      setTimerRemaining(0);
      return;
    }
    setTimerRemaining(seconds);
    setTimerRunning(true);
  }, []);

  const downloadSnapshot = useCallback(() => {
    flushComposite(true, 0);
    const cvs = canvasRef.current;
    if (!cvs) return;
    try {
      const url = cvs.toDataURL('image/png');
      const a = document.createElement('a');
      a.href = url;
      a.download = `deutschflow-board-p${pageRef.current}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
    } catch {
      // ignore
    }
  }, [flushComposite]);

  // Active writing color (Pen vs Highlighter)
  const activeColor = tool === 'highlighter' ? highlightColor : penColor;

  // Stroke & Laser Handlers (O(1) per sample, zero lag!)
  const beginStrokeOrShape = useCallback(
    (x: number, y: number) => {
      if (tool === 'laser') {
        laserPosRef.current = { x, y };
        scheduleComposite();
        return;
      }
      if (tool === 'pen' || tool === 'highlighter' || tool === 'eraser') {
        const stroke: StrokeAnnotation = {
          id: nextId(),
          kind: 'stroke',
          tool,
          color: tool === 'highlighter' ? highlightColor : penColor,
          size: penSize,
          points: [{ x, y }],
        };
        draftItemRef.current = stroke;
        lastDrawnPointIdxRef.current = 0;
        drawIncrementalStrokeOnInk(stroke);
        inkDirtyRef.current = true;
        scheduleComposite();
        return;
      }
      if (tool === 'shape') {
        draftItemRef.current = {
          id: nextId(),
          kind: 'shape',
          shape: shapeKind,
          color: penColor,
          size: penSize,
          x1: x,
          y1: y,
          x2: x,
          y2: y,
        };
        redrawInkLayer();
        inkDirtyRef.current = true;
        scheduleComposite();
      }
    },
    [
      tool,
      highlightColor,
      penColor,
      penSize,
      shapeKind,
      drawIncrementalStrokeOnInk,
      redrawInkLayer,
      scheduleComposite,
    ]
  );

  const pushStrokePoints = useCallback(
    (pts: Array<{ x: number; y: number }>) => {
      if (tool === 'laser' && pts.length > 0) {
        laserPosRef.current = pts[pts.length - 1];
        scheduleComposite();
        return;
      }
      const d = draftItemRef.current;
      if (!d) return;
      if (d.kind === 'stroke') {
        let added = false;
        for (const pt of pts) {
          const last = d.points[d.points.length - 1];
          // Sub-pixel threshold for super natural cursive curves
          if (!last || Math.hypot(pt.x - last.x, pt.y - last.y) >= 0.00045) {
            d.points.push(pt);
            added = true;
          }
        }
        if (added) {
          drawIncrementalStrokeOnInk(d);
          inkDirtyRef.current = true;
          scheduleComposite();
        }
      } else if (d.kind === 'shape' && pts.length > 0) {
        const last = pts[pts.length - 1];
        d.x2 = last.x;
        d.y2 = last.y;
        redrawInkLayer();
        inkDirtyRef.current = true;
        scheduleComposite();
      }
    },
    [tool, drawIncrementalStrokeOnInk, redrawInkLayer, scheduleComposite]
  );

  const endStrokeOrShape = useCallback(() => {
    if (tool === 'laser') {
      laserPosRef.current = null;
      flushComposite(true, 0);
      return;
    }
    const d = draftItemRef.current;
    if (!d) return;
    draftItemRef.current = null;
    if (
      d.kind === 'stroke' ||
      (d.kind === 'shape' && Math.hypot(d.x2 - d.x1, d.y2 - d.y1) > 0.01)
    ) {
      const cur = getPageAnnotations(pageRef.current);
      setPageAnnotations(pageRef.current, [...cur, d]);
    }
    redrawInkLayer();
    flushComposite(true, 0);
  }, [tool, getPageAnnotations, setPageAnnotations, redrawInkLayer, flushComposite]);

  // Natural Box-Free Text Operations
  const addTextAnnotation = useCallback(
    (text: string, x: number, y: number): string | null => {
      const clean = text.trim();
      if (!clean) return null;
      const item: TextAnnotation = {
        id: nextId(),
        kind: 'text',
        text: clean,
        color: penColor,
        fontSize: Math.max(24, Math.min(54, Math.round(penSize * 4 + 18))),
        x,
        y,
      };
      const next = [...textItemsRef.current, item];
      textItemsRef.current = next;
      textItemsByPageRef.current.set(pageRef.current, next);
      setTextItems(next);
      setAnnotationsCount(getPageAnnotations(pageRef.current).length + next.length);
      setSelectedObjectId(item.id);
      setTool('select');
      return item.id;
    },
    [penColor, penSize, getPageAnnotations]
  );

  const updateTextAnnotation = useCallback((id: string, patch: Partial<TextAnnotation>) => {
    const next = textItemsRef.current.map((tx) => (tx.id === id ? { ...tx, ...patch } : tx));
    textItemsRef.current = next;
    textItemsByPageRef.current.set(pageRef.current, next);
    setTextItems(next);
  }, []);

  const removeTextAnnotation = useCallback(
    (id: string) => {
      const next = textItemsRef.current.filter((tx) => tx.id !== id);
      textItemsRef.current = next;
      textItemsByPageRef.current.set(pageRef.current, next);
      setTextItems(next);
      setAnnotationsCount(getPageAnnotations(pageRef.current).length + next.length);
      setSelectedObjectId((cur) => (cur === id ? null : cur));
    },
    [getPageAnnotations]
  );

  // Sticker Move / Resize / Spotlight Popup Operations
  const updateSticker = useCallback((id: string, patch: Partial<StickerBox>) => {
    const next = stickersRef.current.map((s) => (s.id === id ? { ...s, ...patch } : s));
    stickersRef.current = next;
    stickersByPageRef.current.set(pageRef.current, next);
    setStickers(next);
  }, []);

  const removeSticker = useCallback((id: string) => {
    const next = stickersRef.current.filter((s) => s.id !== id);
    stickersRef.current = next;
    stickersByPageRef.current.set(pageRef.current, next);
    setStickers(next);
    setSpotlightStickerId((cur) => (cur === id ? null : cur));
    setSelectedObjectId((cur) => (cur === id ? null : cur));
  }, []);

  const toggleStickerSizePreset = useCallback((id: string) => {
    const s = stickersRef.current.find((item) => item.id === id);
    if (!s) return;
    const isFull = s.w > 0.85 && s.h > 0.85;
    if (isFull) {
      updateSticker(id, { x: 0.04, y: 0.07, w: 0.36, h: 0.40 });
      if (!boardVideosRef.current.some((v) => v.fitMode !== 'sticker')) {
        customStageAspectRef.current = false;
      }
    } else {
      updateSticker(id, { x: 0.02, y: 0.02, w: 0.96, h: 0.96 });
    }
  }, [updateSticker]);

  const undoAnnotation = useCallback(() => {
    const cur = getPageAnnotations(pageRef.current);
    if (cur.length > 0) {
      setPageAnnotations(pageRef.current, cur.slice(0, -1));
      redrawInkLayer();
      flushComposite(true, 0);
      return;
    }
    if (textItemsRef.current.length > 0) {
      const next = textItemsRef.current.slice(0, -1);
      textItemsRef.current = next;
      textItemsByPageRef.current.set(pageRef.current, next);
      setTextItems(next);
      setAnnotationsCount(0);
    }
  }, [getPageAnnotations, setPageAnnotations, redrawInkLayer, flushComposite]);

  const clearInkBoard = useCallback(() => {
    setPageAnnotations(pageRef.current, []);
    draftItemRef.current = null;
    textItemsRef.current = [];
    textItemsByPageRef.current.set(pageRef.current, []);
    setTextItems([]);
    setAnnotationsCount(0);
    redrawInkLayer();
    flushComposite(true, 0);
  }, [setPageAnnotations, redrawInkLayer, flushComposite]);

  // Multi-Video Controls (switch active poster, play/pause, shrink/expand, drag/resize)
  const selectAndActivateVideo = useCallback(
    async (id: string, opts?: { autoPlay?: boolean; expand?: boolean }) => {
      const target = boardVideosRef.current.find((v) => v.id === id);
      if (!target) return;

      const updated = boardVideosRef.current.map((v, idx) => {
        if (v.id === id) {
          if (opts?.expand) {
            return { ...v, fitMode: 'contain' as VideoFitMode };
          }
          return v;
        }
        // Pause all other videos & snapshot their frame so posters remain crisp
        const posterCanvas = captureVideoPoster(v.el) || v.posterCanvas;
        if (!v.el.paused) v.el.pause();
        if (opts?.expand && v.fitMode !== 'sticker') {
          const slotIdx = idx % 4;
          return {
            ...v,
            posterCanvas,
            fitMode: 'sticker' as VideoFitMode,
            box: {
              x: Math.min(0.60, 0.04 + (slotIdx % 2) * 0.42),
              y: Math.min(0.56, 0.06 + Math.floor(slotIdx / 2) * 0.44),
              w: 0.34,
              h: 0.36,
            },
          };
        }
        return { ...v, posterCanvas };
      });
      boardVideosRef.current = updated;
      videosByPageRef.current.set(pageRef.current, updated);
      setBoardVideos(updated);

      const nextTarget = updated.find((v) => v.id === id) || target;
      activeVideoIdRef.current = id;
      boardVideoRef.current = nextTarget;
      setActiveVideoId(id);
      setVideoDuration(nextTarget.el.duration || 0);
      setVideoTime(nextTarget.el.currentTime || 0);

      // Re-route WebRTC audio track cleanly to this video's reusable WebAudio graph
      const graph = videoAudioGraphsRef.current.get(id);
      if (graph) {
        if (graph.ctx.state === 'suspended') {
          await graph.ctx.resume().catch(() => undefined);
        }
        await setMediaAudioTrack(graph.audioTrack);
      }

      if (opts?.autoPlay) {
        try {
          await nextTarget.el.play();
          setVideoPlaying(true);
        } catch {
          setVideoPlaying(false);
        }
      } else {
        setVideoPlaying(!nextTarget.el.paused);
      }
      flushComposite(true, 0);
    },
    [captureVideoPoster, flushComposite, setMediaAudioTrack]
  );

  const setVideoFitMode = useCallback(
    (next: VideoFitMode) => {
      const targetId = activeVideoIdRef.current;
      if (!targetId) return;
      const updated = boardVideosRef.current.map((v, idx) => {
        if (v.id === targetId) {
          const posterCanvas = captureVideoPoster(v.el) || v.posterCanvas;
          return { ...v, fitMode: next, posterCanvas };
        }
        if (next !== 'sticker' && v.fitMode !== 'sticker') {
          const posterCanvas = captureVideoPoster(v.el) || v.posterCanvas;
          if (!v.el.paused) v.el.pause();
          const slotIdx = idx % 4;
          return {
            ...v,
            posterCanvas,
            fitMode: 'sticker' as VideoFitMode,
            box: {
              x: Math.min(0.60, 0.04 + (slotIdx % 2) * 0.42),
              y: Math.min(0.56, 0.06 + Math.floor(slotIdx / 2) * 0.44),
              w: 0.34,
              h: 0.36,
            },
          };
        }
        return v;
      });
      boardVideosRef.current = updated;
      videosByPageRef.current.set(pageRef.current, updated);
      setBoardVideos(updated);
      if (next === 'sticker' && !updated.some((v) => v.fitMode !== 'sticker')) {
        customStageAspectRef.current = false;
      }
      flushComposite(true, 0);
    },
    [captureVideoPoster, flushComposite]
  );

  const setVideoBox = useCallback((box: StickerBox) => {
    const targetId = activeVideoIdRef.current;
    if (!targetId) return;
    const updated = boardVideosRef.current.map((v) => (v.id === targetId ? { ...v, box } : v));
    boardVideosRef.current = updated;
    videosByPageRef.current.set(pageRef.current, updated);
    setBoardVideos(updated);
  }, []);

  const toggleVideoPlay = useCallback(async () => {
    const active = boardVideoRef.current;
    if (!active) return;
    const vid = active.el;
    const graph = videoAudioGraphsRef.current.get(active.id);
    if (graph?.ctx.state === 'suspended') {
      await graph.ctx.resume().catch(() => undefined);
    }
    if (vid.paused) {
      // Pause any other playing video so only one audio source feeds WebRTC
      for (const v of boardVideosRef.current) {
        if (v.id !== active.id && !v.el.paused) {
          v.posterCanvas = captureVideoPoster(v.el) || v.posterCanvas;
          v.el.pause();
        }
      }
      if (graph) {
        await setMediaAudioTrack(graph.audioTrack);
      }
      try {
        await vid.play();
        if (graph?.ctx.state === 'suspended') {
          void graph.ctx.resume().catch(() => undefined);
        }
        setVideoPlaying(true);
      } catch {
        setVideoPlaying(false);
      }
    } else {
      active.posterCanvas = captureVideoPoster(vid) || active.posterCanvas;
      vid.pause();
      setVideoPlaying(false);
      flushComposite(true, 0);
    }
  }, [captureVideoPoster, flushComposite, setMediaAudioTrack]);

  const seekVideo = useCallback(
    (sec: number) => {
      const active = boardVideoRef.current;
      if (!active) return;
      const vid = active.el;
      const graph = videoAudioGraphsRef.current.get(active.id);
      if (graph?.ctx.state === 'suspended') {
        void graph.ctx.resume().catch(() => undefined);
      }
      vid.currentTime = Math.max(0, Math.min(vid.duration || 0, sec));
      setVideoTime(vid.currentTime);
      flushComposite(true, 0);
    },
    [flushComposite]
  );

  const toggleVideoMuteLocal = useCallback(() => {
    setVideoMuted((m) => {
      const next = !m;
      const targetGain = next ? 0 : audioRouteKindRef.current === 'speaker' ? 0.24 : 0.42;
      for (const g of videoAudioGraphsRef.current.values()) {
        g.monitorGain.gain.value = targetGain;
      }
      return next;
    });
  }, []);

  const zoomBy = useCallback((delta: number) => {
    setZoom((prev) => {
      const next = Math.max(1, Math.min(3, Number((prev + delta).toFixed(2))));
      if (next <= 1) setPan({ x: 0, y: 0 });
      return next;
    });
  }, []);

  const resetZoomPan = useCallback(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, []);

  const clearPresenter = useCallback(() => {
    disposeVideoOnly(true);
    disposeSlideAudio();
    stopNewsAudio();
    pdfCacheRef.current.clear();
    snapshotBusyRef.current = false;
    pendingSnapshotRef.current = null;
    viewSliceRef.current = { y: 0, h: 1 };
    for (const saved of savedSourceStackRef.current) {
      if (saved.source.kind === 'pptx' && saved.source !== sourceRef.current) {
        revokePptxDeck(saved.source.deck);
      }
    }
    savedSourceStackRef.current = [];
    setHasPreviousContent(false);
    if (sourceRef.current?.kind === 'pptx') {
      revokePptxDeck(sourceRef.current.deck);
    }
    setStickers([]);
    stickersRef.current = [];
    setTextItems([]);
    textItemsRef.current = [];
    setSelectedObjectId(null);
    setSpotlightStickerId(null);
    setSource(null);
    sourceRef.current = null;
    laserPosRef.current = null;
    annotationsByPageRef.current.clear();
    textItemsByPageRef.current.clear();
    stickersByPageRef.current.clear();
    boardPagesRef.current = [];
    setBoardTotalPages(1);
    setCurtainOpen(false);
    setTimerRunning(false);
    setTimerRemaining(0);
    draftItemRef.current = null;
    setAnnotationsCount(0);
    setZoom(1);
    setPan({ x: 0, y: 0 });
    if (rafCompositeRef.current !== null) {
      cancelAnimationFrame(rafCompositeRef.current);
      rafCompositeRef.current = null;
    }
    if (inkCanvasRef.current) {
      inkCanvasRef.current.getContext('2d')?.clearRect(0, 0, inkCanvasRef.current.width, inkCanvasRef.current.height);
    }
    if (baseCanvasRef.current) {
      baseCanvasRef.current.getContext('2d')?.clearRect(0, 0, baseCanvasRef.current.width, baseCanvasRef.current.height);
    }
    if (canvasRef.current) {
      canvasRef.current.getContext('2d')?.clearRect(0, 0, canvasRef.current.width, canvasRef.current.height);
    }
    customStageAspectRef.current = false;
    stageSizeRef.current = { w: STAGE_HD_W, h: STAGE_HD_H };
    setStageAspect({ w: STAGE_HD_W, h: STAGE_HD_H });
    setPdfFitMode('fit-page');
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((tr) => tr.stop());
      streamRef.current = null;
    }
    lastFrameSentRef.current = 0;
  }, [disposeSlideAudio, disposeVideoOnly, stopNewsAudio]);

  /** Re-render + re-push the current composite immediately (server resync heal, fix 2). */
  const resyncNow = useCallback(() => {
    redrawInkLayer();
    flushComposite(true, 0);
  }, [redrawInkLayer, flushComposite]);

  const stopPresenting = useCallback(() => {
    clearPresenter();
    stopScreenShare();
  }, [clearPresenter, stopScreenShare]);

  const totalPages =
    source?.kind === 'pdf'
      ? source.numPages
      : source?.kind === 'pptx'
        ? source.numPages
        : source?.kind === 'docx'
          ? source.numPages
          : source?.kind === 'text'
            ? source.pages.length
            : source?.kind === 'board'
              ? boardTotalPages
              : 1;

  const activeSlideNotes =
    source?.kind === 'pptx' ? source.deck.slides[page - 1]?.notes || '' : '';
  const activeSlideHasAudio = Boolean(
    source?.kind === 'pptx' && source.deck.slides[page - 1]?.audioUrl
  );

  return {
    source,
    page,
    setPage,
    totalPages,
    zoom,
    pan,
    setPan,
    zoomBy,
    resetZoomPan,
    stageAspect,
    setStageResolution,
    pdfFitMode,
    setPdfFitMode,
    loadingFile,
    canvasElement: canvasRef.current,
    tool,
    setTool,
    penColor,
    setPenColor,
    highlightColor,
    setHighlightColor,
    activeColor,
    penSize,
    setPenSize,
    shapeKind,
    setShapeKind,
    annotationsCount,
    textItems,
    stickers,
    selectedObjectId,
    setSelectedObjectId,
    spotlightStickerId,
    setSpotlightStickerId,
    boardVideos,
    activeVideoId,
    setActiveVideoId,
    selectAndActivateVideo,
    removeVideoById,
    disposeAllVideos,
    boardVideo,
    videoFitMode,
    setVideoFitMode,
    videoBox,
    setVideoBox,
    videoPlaying,
    videoMuted,
    videoTime,
    videoDuration,
    toggleVideoPlay,
    seekVideo,
    toggleVideoMuteLocal,
    disposeVideoOnly,
    updateSticker,
    removeSticker,
    toggleStickerSizePreset,
    beginStrokeOrShape,
    pushStrokePoints,
    endStrokeOrShape,
    addTextAnnotation,
    updateTextAnnotation,
    removeTextAnnotation,
    undoAnnotation,
    clearInkBoard,
    updateBoardTheme,
    updateBoardTemplate,
    addBoardPage,
    deleteBoardPage,
    hasPreviousContent,
    openQuickCleanBoard,
    returnToPreviousContent,
    setViewportSlice,
    curtainOpen,
    setCurtainOpen,
    curtainFraction,
    setCurtainFraction,
    timerRemaining,
    timerRunning,
    startLessonTimer,
    downloadSnapshot,
    openDeviceFiles,
    addImagesToBoard,
    loadVideoToBoard,
    openLessonBoard,
    clearPresenter,
    stopPresenting,
    resyncNow,
    newsLayoutRef,
    activeSlideNotes,
    activeSlideHasAudio,
    slideAudioPlaying,
    newsPlaying,
    newsTime,
    newsDuration,
    newsBuffering,
    newsPlayBlocked,
    playNewsEpisode,
    pauseNewsAudio,
    resumeNewsAudio,
    seekNews,
    stopNewsAudio,
    toggleSlideAudio,
  };
}

// Compute actual rendered canvas box inside container using the live canvas rect when available
function getCanvasBoxInContainer(container: HTMLDivElement, aspect = 16 / 9) {
  const rect = container.getBoundingClientRect();
  let rw = rect.width;
  let rh = rw / aspect;
  if (rh > rect.height) {
    rh = rect.height;
    rw = rh * aspect;
  }
  const ox = (rect.width - rw) / 2;
  const oy = (rect.height - rh) / 2;
  return { rect, rw, rh, ox, oy };
}

function clientToScreenNorm(
  clientX: number,
  clientY: number,
  container: HTMLDivElement,
  canvasEl?: HTMLCanvasElement | null
): { sx: number; sy: number } | null {
  if (canvasEl && canvasEl.isConnected) {
    const cRect = canvasEl.getBoundingClientRect();
    if (cRect.width > 0 && cRect.height > 0) {
      return {
        sx: Math.max(0, Math.min(1, (clientX - cRect.left) / cRect.width)),
        sy: Math.max(0, Math.min(1, (clientY - cRect.top) / cRect.height)),
      };
    }
  }
  const aspect = canvasEl && canvasEl.height > 0 ? canvasEl.width / canvasEl.height : 16 / 9;
  const { rect, rw, rh, ox, oy } = getCanvasBoxInContainer(container, aspect);
  if (!rw || !rh) return null;
  return {
    sx: Math.max(0, Math.min(1, (clientX - (rect.left + ox)) / rw)),
    sy: Math.max(0, Math.min(1, (clientY - (rect.top + oy)) / rh)),
  };
}

function screenToBoardNorm(sx: number, sy: number, zoom: number, pan: { x: number; y: number }) {
  return {
    x: (sx - 0.5) / zoom + 0.5 - pan.x,
    y: (sy - 0.5) / zoom + 0.5 - pan.y,
  };
}

function boardToScreenPct(bx: number, by: number, zoom: number, pan: { x: number; y: number }) {
  return {
    leftPct: ((bx + pan.x - 0.5) * zoom + 0.5) * 100,
    topPct: ((by + pan.y - 0.5) * zoom + 0.5) * 100,
  };
}

// ---------------------------------------------------------------------------
// Active Screen Share Stage
// ---------------------------------------------------------------------------

// Sticky fullscreen state survives StageView remounts: rotating a tablet
// re-creates the component — the expanded board must NOT collapse (fix 6).
let stickyStageExpanded = false;

export interface PresenterPipPeer {
  userId: string;
  name: string;
  avatarUrl: string;
  stream: MediaStream | null;
  cameraOn: boolean;
  micOpen: boolean;
  speaking: boolean;
  isMe: boolean;
  mirrored: boolean;
}

export const ScreenShareStage: React.FC<{
  lang: UILanguage;
  activeShare: ActiveScreenShare;
  isMine: boolean;
  isHost: boolean;
  locked: boolean;
  remoteStream: MediaStream | null;
  localStream: MediaStream | null;
  frame: ScreenFrameState | null;
  newsState?: RoomNewsState | null;
  mediaState?: RoomBoardMediaState | null;
  presenter: ReturnType<typeof useLessonPresenter>;
  presenterPeer?: PresenterPipPeer | null;
  hasPresentationAudio?: boolean;
  onStopMine: () => void;
  onHostForceStop: () => void;
  onHostToggleLock: () => void;
  onOpenBoardEditor: () => void;
}> = ({
  lang,
  activeShare,
  isMine,
  isHost,
  locked,
  remoteStream,
  localStream,
  frame,
  newsState,
  mediaState,
  presenter,
  presenterPeer = null,
  hasPresentationAudio = false,
  onStopMine,
  onHostForceStop,
  onHostToggleLock,
  onOpenBoardEditor,
}) => {
  void isHost;
  void locked;
  void onHostForceStop;
  void onHostToggleLock;
  const t = T_SHARE[lang];
  const [expanded, setExpandedState] = useState(stickyStageExpanded);
  const setExpanded = useCallback((v: boolean | ((prev: boolean) => boolean)) => {
    setExpandedState((prev) => {
      const next = typeof v === 'function' ? (v as (p: boolean) => boolean)(prev) : v;
      stickyStageExpanded = next;
      return next;
    });
  }, []);
  const [videoReady, setVideoReady] = useState(false);
  const [radialOpen, setRadialOpen] = useState(false);
  const [openFlyout, setOpenFlyout] = useState<'pen' | 'highlighter' | 'shapes' | 'theme' | 'timer' | 'dwnews' | null>(null);
  const [textDraftPos, setTextDraftPos] = useState<{ x: number; y: number; editId?: string } | null>(null);
  const [textDraft, setTextDraft] = useState('');
  const [jumpOpen, setJumpOpen] = useState(false);
  const [jumpValue, setJumpValue] = useState('');
  const [hudHeight, setHudHeight] = useState(420);
  const [videoControlsVisible, setVideoControlsVisible] = useState(true);
  const [pageTurnToast, setPageTurnToast] = useState<string | null>(null);
  const [pipHidden, setPipHidden] = useState(false);
  const videoHideTimerRef = useRef<number | null>(null);
  const pageToastTimerRef = useRef<number | null>(null);
  const scrollThrottleRef = useRef<number>(0);
  const scrollTrailingTimerRef = useRef<number | null>(null);
  const tapStartRef = useRef<{ x: number; y: number; t: number } | null>(null);
  // DW slow-news flyout state
  const [dwEpisodes, setDwEpisodes] = useState<SlowNewsItem[]>([]);
  const [dwLoading, setDwLoading] = useState(false);
  const [dwError, setDwError] = useState<string | null>(null);
  const [dwBusyId, setDwBusyId] = useState<string | null>(null);
  const dwLoadedRef = useRef(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const isRtl = lang === 'ar' || (typeof document !== 'undefined' && document.documentElement.dir === 'rtl');
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const hudLayerRef = useRef<HTMLDivElement | null>(null);
  const localCanvasHostRef = useRef<HTMLDivElement | null>(null);
  const addImageInputRef = useRef<HTMLInputElement | null>(null);
  const addVideoInputRef = useRef<HTMLInputElement | null>(null);
  const addFileInputRef = useRef<HTMLInputElement | null>(null);

  const isDrawingRef = useRef(false);
  const draggingCurtainRef = useRef(false);
  const dragOpRef = useRef<{
    kind: 'move_sticker' | 'resize_sticker' | 'move_video' | 'resize_video' | 'move_text' | 'pan';
    id: string;
    startSx: number;
    startSy: number;
    origX: number;
    origY: number;
    origW: number;
    origH: number;
    moved: boolean;
  } | null>(null);

  const activeVideoStream = isMine ? localStream : remoteStream;

  // Load/refresh DW slow-news episodes when the flyout opens (always fresh list)
  const loadDwEpisodes = useCallback(
    (force = false) => {
      if (dwLoading && !force) return;
      dwLoadedRef.current = true;
      setDwLoading(true);
      setDwError(null);
      fetchSlowNews()
        .then((res) => {
          setDwEpisodes(res.items || []);
          setDwLoading(false);
        })
        .catch(() => {
          setDwError(t.dwError);
          setDwLoading(false);
        });
    },
    [dwLoading, t.dwError]
  );

  useEffect(() => {
    if (openFlyout !== 'dwnews') return;
    if (!dwLoadedRef.current || dwEpisodes.length === 0) {
      loadDwEpisodes();
    }
  }, [openFlyout, dwEpisodes.length, loadDwEpisodes]);

  const pickDwEpisode = async (ep: SlowNewsItem) => {
    if (dwBusyId) return;
    setDwBusyId(ep.id);
    setDwError(null);
    try {
      const res = await alignSlowNewsEpisode({ id: ep.id, audioUrl: ep.audioUrl, articleUrl: ep.articleUrl });
      if (res.available && res.segments && res.segments.length > 0) {
        const ok = await presenter.playNewsEpisode({ title: ep.titleDe, audioUrl: ep.audioUrl }, res.segments);
        if (ok) setOpenFlyout(null);
      } else {
        setDwError(t.dwNoSync);
      }
    } catch {
      setDwError(t.dwError);
    } finally {
      setDwBusyId(null);
    }
  };

  // Fullscreen mode: Esc always returns to the stage-in-hall view
  useEffect(() => {
    if (!expanded) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setExpanded(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [expanded]);

  useEffect(() => {
    setVideoReady(false);
    const el = videoRef.current;
    if (!el) return;
    if (!activeVideoStream) {
      el.pause();
      el.srcObject = null;
      return;
    }
    if (el.srcObject !== activeVideoStream) {
      el.srcObject = activeVideoStream;
    }
    el.muted = true;
    if (el.readyState >= 2 || el.videoWidth > 0) {
      setVideoReady(true);
    }
    void el.play().catch(() => undefined);
    return () => {
      el.pause();
      el.srcObject = null;
    };
  }, [activeVideoStream, activeShare.startedAt, activeShare.sharerUserId]);

  const hasInteractiveBoard = isMine && Boolean(presenter.source);
  const hasFullStageVideo = presenter.boardVideos.some((v) => v.fitMode !== 'sticker');
  const canFitScroll = Boolean(
    hasInteractiveBoard &&
      (presenter.source?.kind === 'pdf' ||
        presenter.source?.kind === 'docx' ||
        presenter.stageAspect.h > presenter.stageAspect.w * 1.02)
  );
  const isScrollableFit = canFitScroll && presenter.pdfFitMode === 'fit-width';

  // Auto-hide ALL floating overlay bars (page nav, +1, delete page, stickers, fit/zoom, video bar)
  // so the stage stays 100% clean; tapping the screen, mouse movement, or wake pill reveals them!
  const scheduleVideoControlsHide = useCallback(
    (delayMs = 2600) => {
      if (videoHideTimerRef.current !== null) {
        window.clearTimeout(videoHideTimerRef.current);
        videoHideTimerRef.current = null;
      }
      if (radialOpen || jumpOpen || textDraftPos || openFlyout) {
        setVideoControlsVisible(true);
        return;
      }
      videoHideTimerRef.current = window.setTimeout(() => {
        setVideoControlsVisible(false);
        videoHideTimerRef.current = null;
      }, delayMs);
    },
    [radialOpen, jumpOpen, textDraftPos, openFlyout]
  );

  const revealVideoControls = useCallback(
    (delayMs = 3400) => {
      setVideoControlsVisible(true);
      scheduleVideoControlsHide(delayMs);
    },
    [scheduleVideoControlsHide]
  );

  const showTurnToast = useCallback((label: string) => {
    setPageTurnToast(label);
    if (pageToastTimerRef.current !== null) {
      window.clearTimeout(pageToastTimerRef.current);
    }
    pageToastTimerRef.current = window.setTimeout(() => {
      setPageTurnToast(null);
      pageToastTimerRef.current = null;
    }, 900);
  }, []);

  const turnPage = useCallback(
    (delta: -1 | 1) => {
      if (presenter.totalPages <= 1) return;
      const next = Math.max(1, Math.min(presenter.totalPages, presenter.page + delta));
      if (next === presenter.page) return;
      presenter.setPage(next);
      showTurnToast(`${next} / ${presenter.totalPages}`);
    },
    [presenter, showTurnToast]
  );

  // Brief reveal on source change, then auto-hide cleanly so presentation fills the screen unobstructed
  useEffect(() => {
    if (!hasInteractiveBoard) {
      setVideoControlsVisible(false);
      return;
    }
    setVideoControlsVisible(true);
    scheduleVideoControlsHide(2600);
    return () => {
      if (videoHideTimerRef.current !== null) {
        window.clearTimeout(videoHideTimerRef.current);
        videoHideTimerRef.current = null;
      }
    };
  }, [hasInteractiveBoard, presenter.source?.kind, scheduleVideoControlsHide]);

  // Keep controls visible while radial menu / flyout / jump input / text input are open
  useEffect(() => {
    if (radialOpen || jumpOpen || textDraftPos || openFlyout) {
      if (videoHideTimerRef.current !== null) {
        window.clearTimeout(videoHideTimerRef.current);
        videoHideTimerRef.current = null;
      }
      setVideoControlsVisible(true);
    }
  }, [radialOpen, jumpOpen, textDraftPos, openFlyout]);

  // Observe non-scrolling HUD height so circular radial menu arcs never clip on short screens
  useEffect(() => {
    const el = hudLayerRef.current;
    if (!el) return;
    const syncH = () => {
      if (el.clientHeight > 60) setHudHeight(el.clientHeight);
    };
    syncH();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(syncH);
    ro.observe(el);
    return () => ro.disconnect();
  }, [hasInteractiveBoard, expanded]);

  // Reset presenter PiP visibility when sharer changes
  useEffect(() => {
    setPipHidden(false);
  }, [activeShare.sharerUserId]);

  // Sync exact presenter PDF/DOCX scroll viewport slice so listeners ALWAYS follow presenter's scroll automatically
  const syncViewportSlice = useCallback(
    (force = false) => {
      if (!isMine || !presenter.source) return;
      const vp = viewportRef.current;
      const isDoc = presenter.source.kind === 'pdf' || presenter.source.kind === 'docx';
      if (!isDoc || !vp || !isScrollableFit || vp.scrollHeight <= vp.clientHeight + 8) {
        presenter.setViewportSlice(0, 1, force);
        return;
      }
      const y = vp.scrollTop / vp.scrollHeight;
      const h = vp.clientHeight / vp.scrollHeight;
      presenter.setViewportSlice(y, h, force);
    },
    [isMine, presenter.source, isScrollableFit, presenter.setViewportSlice]
  );

  // Reset scroll to top on page/source switch and broadcast the exact visible slice right after layout
  useEffect(() => {
    if (!isMine || !presenter.source) return;
    if (viewportRef.current) {
      viewportRef.current.scrollTop = 0;
    }
    const raf = requestAnimationFrame(() => {
      syncViewportSlice(true);
    });
    const tId = window.setTimeout(() => syncViewportSlice(true), 220);
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(tId);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isMine, presenter.source, presenter.page, presenter.pdfFitMode, expanded]);

  useEffect(() => {
    return () => {
      if (scrollTrailingTimerRef.current !== null) {
        window.clearTimeout(scrollTrailingTimerRef.current);
        scrollTrailingTimerRef.current = null;
      }
    };
  }, []);

  const handleViewportScroll = useCallback(() => {
    if (!isMine || !isScrollableFit) return;
    const now = Date.now();
    if (now - scrollThrottleRef.current >= 90) {
      scrollThrottleRef.current = now;
      syncViewportSlice(false);
    }
    if (scrollTrailingTimerRef.current !== null) {
      window.clearTimeout(scrollTrailingTimerRef.current);
    }
    scrollTrailingTimerRef.current = window.setTimeout(() => {
      scrollTrailingTimerRef.current = null;
      scrollThrottleRef.current = Date.now();
      syncViewportSlice(true);
    }, 140);
  }, [isMine, isScrollableFit, syncViewportSlice]);

  // Mount live high-DPI presenter canvas locally filling 100% edge-to-edge on whiteboards/videos/images/PPTX
  useEffect(() => {
    if (!isMine || !presenter.source || !presenter.canvasElement || !localCanvasHostRef.current) return;
    const host = localCanvasHostRef.current;
    const cvs = presenter.canvasElement;
    if (isScrollableFit) {
      cvs.className = 'block w-full h-auto select-none';
    } else if (presenter.source.kind === 'board') {
      // Board canvas matches viewportRef's exact aspect ratio -> ZERO dead margins, 100% drawable edge-to-edge!
      cvs.className = 'block w-full h-full select-none';
    } else if (presenter.source.kind === 'pptx' && presenter.pdfFitMode === 'fit-width') {
      cvs.className = 'block w-full h-full object-cover select-none';
    } else {
      cvs.className = 'block w-full h-full object-contain select-none';
    }
    host.innerHTML = '';
    host.appendChild(cvs);
    return () => {
      if (host.contains(cvs)) {
        host.removeChild(cvs);
      }
    };
  }, [isMine, presenter.source, presenter.canvasElement, isScrollableFit, presenter.stageAspect, presenter.pdfFitMode, expanded]);

  // Sync dynamic canvas aspect ONLY for blank boards — keep PPTX exact 16:9 (1920x1080) and PDF/DOCX exact A4!
  useEffect(() => {
    if (!isMine || presenter.source?.kind !== 'board') {
      return;
    }
    const vp = viewportRef.current;
    if (!vp) return;
    const syncBoardToFrame = () => {
      if (vp.clientWidth < 80 || vp.clientHeight < 60) return;
      const dpr = Math.min(2, typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1);
      const w = Math.min(2048, Math.max(960, Math.round(vp.clientWidth * dpr)));
      const h = Math.max(240, Math.round((vp.clientHeight / vp.clientWidth) * w));
      presenter.setStageResolution(w, h);
    };
    syncBoardToFrame();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(syncBoardToFrame);
    ro.observe(vp);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isMine, presenter.source?.kind, expanded]);

  // Pointer Down handler across Pen / Highlighter / Select / Text / Shapes / Laser / Eraser
  const handleViewportPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isMine || !presenter.source || !viewportRef.current) return;

    // DW slow-news board: tap a paragraph to jump the audio there (fix 7)
    if (presenter.source.kind === 'news') {
      const rect = viewportRef.current.getBoundingClientRect();
      const cvH = presenter.canvasElement?.height || 0;
      if (rect.height > 0 && cvH > 0) {
        const cy = ((e.clientY - rect.top) / rect.height) * cvH;
        const hit = presenter.newsLayoutRef.current.find((seg: { t0: number; y0: number; y1: number }) => cy >= seg.y0 - 6 && cy <= seg.y1 + 14);
        if (hit) {
          presenter.seekNews(hit.t0);
          if (!presenter.newsPlaying) void presenter.resumeNewsAudio();
          tapStartRef.current = null;
          return;
        }
      }
    }

    const scr = clientToScreenNorm(e.clientX, e.clientY, viewportRef.current, presenter.canvasElement);
    if (!scr) return;
    const pos = screenToBoardNorm(scr.sx, scr.sy, presenter.zoom, presenter.pan);
    setOpenFlyout(null);
    setRadialOpen(false);
    setJumpOpen(false);

    if (presenter.spotlightStickerId) {
      if (presenter.tool === 'pen' || presenter.tool === 'highlighter' || presenter.tool === 'laser' || presenter.tool === 'eraser') {
        isDrawingRef.current = true;
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // ignore
        }
        presenter.beginStrokeOrShape(pos.x, pos.y);
      }
      return;
    }

    if (presenter.tool === 'select') {
      tapStartRef.current = { x: e.clientX, y: e.clientY, t: Date.now() };
      // Hit-test text items first (on top), then stickers, then compact video, else pan if zoomed
      for (let i = presenter.textItems.length - 1; i >= 0; i--) {
        const tx = presenter.textItems[i];
        const b = estimateTextNormBox(tx, presenter.stageAspect.w, presenter.stageAspect.h);
        if (pos.x >= b.x && pos.x <= b.x + b.w && pos.y >= b.y && pos.y <= b.y + b.h) {
          presenter.setSelectedObjectId(tx.id);
          dragOpRef.current = {
            kind: 'move_text',
            id: tx.id,
            startSx: scr.sx,
            startSy: scr.sy,
            origX: tx.x,
            origY: tx.y,
            origW: 0,
            origH: 0,
            moved: false,
          };
          try {
            e.currentTarget.setPointerCapture(e.pointerId);
          } catch {
            // ignore
          }
          return;
        }
      }
      for (let i = presenter.stickers.length - 1; i >= 0; i--) {
        const st = presenter.stickers[i];
        if (pos.x >= st.x && pos.x <= st.x + st.w && pos.y >= st.y && pos.y <= st.y + st.h) {
          presenter.setSelectedObjectId(st.id);
          dragOpRef.current = {
            kind: 'move_sticker',
            id: st.id,
            startSx: scr.sx,
            startSy: scr.sy,
            origX: st.x,
            origY: st.y,
            origW: st.w,
            origH: st.h,
            moved: false,
          };
          try {
            e.currentTarget.setPointerCapture(e.pointerId);
          } catch {
            // ignore
          }
          return;
        }
      }
      for (let i = presenter.boardVideos.length - 1; i >= 0; i--) {
        const v = presenter.boardVideos[i];
        if (v.fitMode !== 'sticker') continue;
        const vb = v.box;
        if (pos.x >= vb.x && pos.x <= vb.x + vb.w && pos.y >= vb.y && pos.y <= vb.y + vb.h) {
          void presenter.selectAndActivateVideo(v.id);
          presenter.setSelectedObjectId(v.id);
          revealVideoControls(3800);
          dragOpRef.current = {
            kind: 'move_video',
            id: v.id,
            startSx: scr.sx,
            startSy: scr.sy,
            origX: vb.x,
            origY: vb.y,
            origW: vb.w,
            origH: vb.h,
            moved: false,
          };
          try {
            e.currentTarget.setPointerCapture(e.pointerId);
          } catch {
            // ignore
          }
          return;
        }
      }
      if (hasFullStageVideo) {
        revealVideoControls(3400);
      }
      presenter.setSelectedObjectId(null);
      if (presenter.zoom > 1) {
        dragOpRef.current = {
          kind: 'pan',
          id: 'pan',
          startSx: scr.sx,
          startSy: scr.sy,
          origX: presenter.pan.x,
          origY: presenter.pan.y,
          origW: 0,
          origH: 0,
          moved: false,
        };
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // ignore
        }
      }
      return;
    }

    if (presenter.tool === 'text') {
      setTextDraftPos({ x: pos.x, y: pos.y });
      setTextDraft('');
      return;
    }

    isDrawingRef.current = true;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    presenter.beginStrokeOrShape(pos.x, pos.y);
  };

  const handleViewportPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isMine || !presenter.source || !viewportRef.current) return;

    if (draggingCurtainRef.current) {
      const scr = clientToScreenNorm(e.clientX, e.clientY, viewportRef.current, presenter.canvasElement);
      if (scr) {
        presenter.setCurtainFraction(Math.max(0.06, Math.min(0.94, scr.sy)));
      }
      return;
    }

    const drag = dragOpRef.current;
    if (drag) {
      const scr = clientToScreenNorm(e.clientX, e.clientY, viewportRef.current, presenter.canvasElement);
      if (!scr) return;
      const dsx = (scr.sx - drag.startSx) / presenter.zoom;
      const dsy = (scr.sy - drag.startSy) / presenter.zoom;
      if (Math.hypot(scr.sx - drag.startSx, scr.sy - drag.startSy) > 0.008) {
        drag.moved = true;
      }
      if (drag.kind === 'move_sticker') {
        presenter.updateSticker(drag.id, {
          x: Math.max(-0.1, Math.min(0.95, drag.origX + dsx)),
          y: Math.max(-0.1, Math.min(0.95, drag.origY + dsy)),
        });
      } else if (drag.kind === 'resize_sticker') {
        presenter.updateSticker(drag.id, {
          w: Math.max(0.14, Math.min(0.98, drag.origW + dsx)),
          h: Math.max(0.14, Math.min(0.98, drag.origH + dsy)),
        });
      } else if (drag.kind === 'move_video') {
        presenter.setVideoBox({
          x: Math.max(0, Math.min(0.85, drag.origX + dsx)),
          y: Math.max(0, Math.min(0.85, drag.origY + dsy)),
          w: drag.origW,
          h: drag.origH,
        });
      } else if (drag.kind === 'resize_video') {
        presenter.setVideoBox({
          x: drag.origX,
          y: drag.origY,
          w: Math.max(0.2, Math.min(0.96, drag.origW + dsx)),
          h: Math.max(0.2, Math.min(0.96, drag.origH + dsy)),
        });
      } else if (drag.kind === 'move_text') {
        presenter.updateTextAnnotation(drag.id, {
          x: Math.max(0.05, Math.min(0.95, drag.origX + dsx)),
          y: Math.max(0.05, Math.min(0.95, drag.origY + dsy)),
        });
      } else if (drag.kind === 'pan') {
        const limit = (presenter.zoom - 1) / (2 * presenter.zoom);
        presenter.setPan({
          x: Math.max(-limit, Math.min(limit, drag.origX + dsx * presenter.zoom)),
          y: Math.max(-limit, Math.min(limit, drag.origY + dsy * presenter.zoom)),
        });
      }
      return;
    }

    if (!isDrawingRef.current && presenter.tool !== 'laser') return;
    if (presenter.tool === 'laser' && e.buttons === 0 && e.pointerType !== 'touch') return;

    // Coalesce high-frequency Apple Pencil / stylus events for ultra-smooth handwriting!
    const nativeEv = e.nativeEvent as PointerEvent & { getCoalescedEvents?: () => PointerEvent[] };
    const rawEvents =
      typeof nativeEv.getCoalescedEvents === 'function' ? nativeEv.getCoalescedEvents() : [];
    const list = rawEvents.length > 0 ? rawEvents : [nativeEv];
    const pts: Array<{ x: number; y: number }> = [];
    for (const ev of list) {
      const scr = clientToScreenNorm(ev.clientX, ev.clientY, viewportRef.current, presenter.canvasElement);
      if (scr) {
        pts.push(screenToBoardNorm(scr.sx, scr.sy, presenter.zoom, presenter.pan));
      }
    }
    if (pts.length > 0) {
      presenter.pushStrokePoints(pts);
    }
  };

  const handleViewportPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isMine || !presenter.source) return;
    if (draggingCurtainRef.current) {
      draggingCurtainRef.current = false;
      tapStartRef.current = null;
      return;
    }
    const drag = dragOpRef.current;
    if (drag) {
      dragOpRef.current = null;
      tapStartRef.current = null;
      // Clean single tap on a sticker opens Spotlight Popup Lightbox!
      if (drag.kind === 'move_sticker' && !drag.moved) {
        presenter.setSpotlightStickerId(drag.id);
      }
      return;
    }
    if (presenter.tool === 'select' && tapStartRef.current && viewportRef.current) {
      const start = tapStartRef.current;
      tapStartRef.current = null;
      const dx = e.clientX - start.x;
      const dy = e.clientY - start.y;
      const dist = Math.hypot(dx, dy);
      const elapsed = Date.now() - start.t;
      const vpRect = viewportRef.current.getBoundingClientRect();

      // Horizontal swipe page turn when zoomed out (natural RTL/LTR reading direction)
      if (presenter.totalPages > 1 && presenter.zoom <= 1.05 && Math.abs(dx) >= 56 && Math.abs(dx) > Math.abs(dy) * 1.4) {
        const swipeNext = isRtl ? dx > 0 : dx < 0;
        turnPage(swipeNext ? 1 : -1);
        return;
      }

      // Clean quick tap: outer 14% edges turn pages, center reveals/toggles floating HUD controls!
      if (dist < 14 && elapsed < 450 && vpRect.width > 80) {
        const fromLeft = e.clientX - vpRect.left;
        const fromRight = vpRect.right - e.clientX;
        if (presenter.totalPages > 1 && presenter.zoom <= 1.05 && fromLeft < vpRect.width * 0.14) {
          turnPage(isRtl ? 1 : -1);
          return;
        }
        if (presenter.totalPages > 1 && presenter.zoom <= 1.05 && fromRight < vpRect.width * 0.14) {
          turnPage(isRtl ? -1 : 1);
          return;
        }
        // Center tap toggles / reveals floating bars cleanly
        setVideoControlsVisible((prev) => {
          const next = !prev;
          if (next) {
            scheduleVideoControlsHide(3600);
          } else if (videoHideTimerRef.current !== null) {
            window.clearTimeout(videoHideTimerRef.current);
            videoHideTimerRef.current = null;
          }
          return next;
        });
        return;
      }
    }
    if (isDrawingRef.current || presenter.tool === 'laser') {
      isDrawingRef.current = false;
      presenter.endStrokeOrShape();
    }
  };

  const handleCommitText = () => {
    if (textDraftPos) {
      if (textDraftPos.editId) {
        if (textDraft.trim()) {
          presenter.updateTextAnnotation(textDraftPos.editId, { text: textDraft.trim() });
        }
      } else {
        presenter.addTextAnnotation(textDraft, textDraftPos.x, textDraftPos.y);
      }
    }
    setTextDraftPos(null);
    setTextDraft('');
  };

  const handleJumpPage = () => {
    const num = Math.round(Number(jumpValue));
    if (Number.isFinite(num) && num >= 1 && num <= presenter.totalPages) {
      presenter.setPage(num);
    }
    setJumpOpen(false);
    setJumpValue('');
  };

  const slideLabel = frame?.label || activeShare.lastLabel || activeShare.title;
  const fallbackDataUrl = frame?.dataUrl || activeShare.lastFrame || '';
  // File-mode viewers render the presenter's high-quality canvas snapshot with
  // the SAME fit logic as the presenter's own board (portrait → fit-width
  // scroll, landscape → contain) so every listener sees exactly what the
  // presenter sees — never a letterboxed vertical strip.
  const [, setFileSnapshotPortrait] = useState(false);
  const viewerSnapshotMode = !isMine && activeShare.mode === 'file' && Boolean(fallbackDataUrl);
  // Locked viewer viewport: viewers ALWAYS see the presenter's exact cropped viewport slice (no independent scrolling).
  const viewerSnapshotScroll = false;
  void viewerSnapshotMode;
  const activePptxBg =
    presenter.source?.kind === 'pptx'
      ? presenter.source.deck.slides[presenter.page - 1]?.bgColor || '#030D14'
      : '';
  const currentTheme = presenter.source?.kind === 'board' ? presenter.source.theme : 'dark';
  const showDeepMediaBackdrop = Boolean(hasFullStageVideo) || (presenter.stickers.length === 1 && presenter.boardVideos.length === 0);

  const selectedSticker = presenter.stickers.find((s) => s.id === presenter.selectedObjectId) || null;
  const selectedText = presenter.textItems.find((tx) => tx.id === presenter.selectedObjectId) || null;
  const selectedVideoItem =
    presenter.boardVideos.find(
      (v) => v.fitMode === 'sticker' && v.id === presenter.selectedObjectId
    ) || null;
  const selectedVideoBox = selectedVideoItem ? selectedVideoItem.box : null;

  const stageInner = (
    <div className="flex h-full w-full flex-col min-h-0 overflow-hidden text-white">
      {/* Hidden device file inputs */}
      <input
        ref={addImageInputRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={(e) => {
          const files = e.target.files;
          if (files && files.length > 0) void presenter.addImagesToBoard(files);
          e.target.value = '';
        }}
      />
      <input
        ref={addVideoInputRef}
        type="file"
        accept="video/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void presenter.loadVideoToBoard(file);
          e.target.value = '';
        }}
      />
      <input
        ref={addFileInputRef}
        type="file"
        accept=".pptx,.ppt,.docx,.doc,.pdf,application/pdf,application/vnd.openxmlformats-officedocument.presentationml.presentation,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/msword,image/*,.txt,.md"
        className="hidden"
        onChange={(e) => {
          const files = e.target.files;
          if (files && files.length > 0) void presenter.openDeviceFiles(files);
          e.target.value = '';
        }}
      />

      {/* NO top bar — the anchored stage screen is pure display. All controls live in
          the translucent floating HUD layer inside the screen, so the presentation fills
          the physical screen frame edge to edge and controls NEVER scroll off screen. */}

      {/* Main High-DPI Studio Viewport (Adaptive Landscape / Portrait PDF / Fit-Width Scroll) */}
      <div className="relative flex-1 flex flex-col min-h-0 overflow-hidden">
        <div
          ref={viewportRef}
          onScroll={handleViewportScroll}
          style={{
            background:
              presenter.source?.kind === 'pptx' && activePptxBg
                ? activePptxBg
                : presenter.source?.kind === 'board' && !showDeepMediaBackdrop
                  ? currentTheme === 'light'
                    ? '#F8F6EF'
                    : currentTheme === 'emerald'
                      ? 'linear-gradient(135deg,#064E42,#032520)'
                      : 'linear-gradient(135deg,#071C2B,#04171D)'
                  : '#030D14',
          }}
          className={`relative flex justify-center w-full flex-1 min-h-0 ${
            isScrollableFit || viewerSnapshotScroll
              ? 'items-start overflow-y-auto overflow-x-hidden'
              : 'items-center overflow-hidden'
          } ${
            expanded ? 'rounded-b-xl' : ''
          } ${
            hasInteractiveBoard
              ? presenter.tool === 'select'
                ? isScrollableFit
                  ? 'cursor-grab active:cursor-grabbing touch-pan-y'
                  : 'cursor-grab active:cursor-grabbing touch-none'
                : 'cursor-crosshair touch-none'
              : ''
          }`}
          onPointerDown={(e) => {
            revealVideoControls(3800);
            handleViewportPointerDown(e);
          }}
          onPointerMove={(e) => {
            if (e.pointerType === 'mouse' && (!hasInteractiveBoard || presenter.tool === 'select')) {
              revealVideoControls(3200);
            }
            handleViewportPointerMove(e);
          }}
          onPointerUp={handleViewportPointerUp}
          onPointerCancel={() => {
            tapStartRef.current = null;
            isDrawingRef.current = false;
            dragOpRef.current = null;
            draggingCurtainRef.current = false;
          }}
        >
          {isMine && presenter.source?.kind === 'news' ? (
            <DwNewsStagePanel
              lang={lang}
              state={{
                title: presenter.source.title,
                audioUrl: presenter.source.audioUrl,
                segments: presenter.source.segments,
                playing: presenter.newsPlaying,
                timeSec: presenter.newsTime,
                updatedAt: Date.now(),
              }}
              isPresenter
              durationSec={presenter.newsDuration}
              buffering={presenter.newsBuffering}
              playBlocked={presenter.newsPlayBlocked}
              onTogglePlay={() =>
                presenter.newsPlaying ? presenter.pauseNewsAudio() : void presenter.resumeNewsAudio()
              }
              onSeek={(sec) => presenter.seekNews(sec)}
              onRefreshList={() => loadDwEpisodes(true)}
              onBackToList={() => {
                presenter.pauseNewsAudio();
                setRadialOpen(true);
                setOpenFlyout('dwnews');
                loadDwEpisodes(true);
              }}
              onClose={() => {
                presenter.stopNewsAudio();
                onStopMine();
              }}
              onUserInteract={() => revealVideoControls(3600)}
            />
          ) : !isMine && newsState && newsState.segments.length > 0 ? (
            <DwNewsStagePanel
              lang={lang}
              state={newsState}
              isPresenter={false}
              onTogglePlay={() => undefined}
              onSeek={() => undefined}
              onBackToList={() => undefined}
              onClose={() => undefined}
              onUserInteract={() => revealVideoControls(3600)}
            />
          ) : hasInteractiveBoard ? (
            <div
              className={`relative flex items-center justify-center leading-none ${
                isScrollableFit ? 'w-full' : 'h-full w-full'
              }`}
            >
              <div
                ref={localCanvasHostRef}
                className={`leading-none ${
                  isScrollableFit
                    ? presenter.tool === 'select'
                      ? 'touch-pan-y w-full'
                      : 'touch-none w-full'
                    : 'touch-none h-full w-full'
                }`}
              />
              {/* Presenter Interactive Reveal Curtain Handle */}
              {presenter.curtainOpen && !presenter.spotlightStickerId ? (
                <div
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    draggingCurtainRef.current = true;
                  }}
                  className="absolute inset-x-0 z-10 flex items-center justify-center cursor-ns-resize py-2 -translate-y-1/2"
                  style={{ top: `${presenter.curtainFraction * 100}%` }}
                >
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-[#F3CF68] bg-[#03131D]/90 px-3 py-0.5 text-[10px] font-extrabold text-[#F3CF68] shadow-xl">
                    <Eye className="h-3 w-3" /> {t.curtainDrag}
                  </span>
                </div>
              ) : null}

              {/* Presenter-Only Selection Overlay for Resizable Image Sticker */}
              {!presenter.spotlightStickerId && presenter.tool === 'select' && selectedSticker ? (
                (() => {
                  const tl = boardToScreenPct(selectedSticker.x, selectedSticker.y, presenter.zoom, presenter.pan);
                  const br = boardToScreenPct(
                    selectedSticker.x + selectedSticker.w,
                    selectedSticker.y + selectedSticker.h,
                    presenter.zoom,
                    presenter.pan
                  );
                  return (
                    <div
                      onPointerDown={(e) => e.stopPropagation()}
                      className="pointer-events-none absolute z-10 border-2 border-dashed border-[#F3CF68] rounded-xl"
                      style={{
                        left: `${tl.leftPct}%`,
                        top: `${tl.topPct}%`,
                        width: `${Math.max(5, br.leftPct - tl.leftPct)}%`,
                        height: `${Math.max(5, br.topPct - tl.topPct)}%`,
                      }}
                    >
                      <div className="pointer-events-auto absolute -top-7 start-0 flex items-center gap-1 rounded-full bg-[#03131D]/90 border border-[#F3CF68]/50 px-1.5 py-0.5 shadow-lg">
                        <button
                          type="button"
                          title={t.spotlightZoom}
                          onClick={() => presenter.setSpotlightStickerId(selectedSticker.id)}
                          className="grid h-5 w-5 place-items-center rounded-full bg-[#E5B94F] text-[#041B18]"
                        >
                          <ZoomIn className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          title={selectedSticker.w > 0.85 ? t.layoutSticker : t.layoutFull}
                          onClick={() => presenter.toggleStickerSizePreset(selectedSticker.id)}
                          className="grid h-5 w-5 place-items-center rounded-full bg-white/15 text-white"
                        >
                          {selectedSticker.w > 0.85 ? <Columns2 className="h-3 w-3" /> : <Maximize className="h-3 w-3" />}
                        </button>
                        <button
                          type="button"
                          title={t.removeImg}
                          onClick={() => presenter.removeSticker(selectedSticker.id)}
                          className="grid h-5 w-5 place-items-center rounded-full bg-red-600/80 text-white"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </div>
                      <button
                        type="button"
                        aria-label="Resize"
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          if (!viewportRef.current) return;
                          const scr = clientToScreenNorm(
                            e.clientX,
                            e.clientY,
                            viewportRef.current,
                            presenter.canvasElement
                          );
                          if (!scr) return;
                          dragOpRef.current = {
                            kind: 'resize_sticker',
                            id: selectedSticker.id,
                            startSx: scr.sx,
                            startSy: scr.sy,
                            origX: selectedSticker.x,
                            origY: selectedSticker.y,
                            origW: selectedSticker.w,
                            origH: selectedSticker.h,
                            moved: true,
                          };
                        }}
                        className="pointer-events-auto absolute -bottom-2 -end-2 h-5 w-5 rounded-full bg-[#F3CF68] border-2 border-[#03131D] shadow cursor-nwse-resize"
                      />
                    </div>
                  );
                })()
              ) : null}

              {/* Presenter-Only Selection Overlay for Compact Resizable Video Poster (Multi-Video!) */}
              {!presenter.spotlightStickerId && presenter.tool === 'select' && selectedVideoItem && selectedVideoBox ? (
                (() => {
                  const tl = boardToScreenPct(selectedVideoBox.x, selectedVideoBox.y, presenter.zoom, presenter.pan);
                  const br = boardToScreenPct(
                    selectedVideoBox.x + selectedVideoBox.w,
                    selectedVideoBox.y + selectedVideoBox.h,
                    presenter.zoom,
                    presenter.pan
                  );
                  const isVidPlaying = !selectedVideoItem.el.paused;
                  return (
                    <div
                      onPointerDown={(e) => e.stopPropagation()}
                      className="pointer-events-none absolute z-10 border-2 border-dashed border-[#3EF2DF] rounded-xl"
                      style={{
                        left: `${tl.leftPct}%`,
                        top: `${tl.topPct}%`,
                        width: `${Math.max(8, br.leftPct - tl.leftPct)}%`,
                        height: `${Math.max(8, br.topPct - tl.topPct)}%`,
                      }}
                    >
                      <div className="pointer-events-auto absolute -top-7 start-0 flex items-center gap-1 rounded-full bg-[#03131D]/92 border border-[#3EF2DF]/55 px-1.5 py-0.5 shadow-lg">
                        <button
                          type="button"
                          title={isVidPlaying ? t.timerStop : selectedVideoItem.name}
                          onClick={() => {
                            if (presenter.activeVideoId !== selectedVideoItem.id) {
                              void presenter.selectAndActivateVideo(selectedVideoItem.id, { autoPlay: true });
                            } else {
                              void presenter.toggleVideoPlay();
                            }
                            revealVideoControls(2800);
                          }}
                          className="grid h-5 w-5 place-items-center rounded-full bg-[#3EF2DF] text-[#041B18]"
                        >
                          {isVidPlaying ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
                        </button>
                        <button
                          type="button"
                          title={t.layoutFull}
                          onClick={() => {
                            void presenter.selectAndActivateVideo(selectedVideoItem.id, { expand: true });
                            revealVideoControls(3000);
                          }}
                          className="grid h-5 w-5 place-items-center rounded-full bg-white/15 text-white hover:bg-white/25"
                        >
                          <Maximize className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          title={t.removeVid}
                          onClick={() => presenter.removeVideoById(selectedVideoItem.id)}
                          className="grid h-5 w-5 place-items-center rounded-full bg-red-600/85 text-white"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </div>
                      <button
                        type="button"
                        aria-label="Resize video"
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          if (!viewportRef.current) return;
                          const scr = clientToScreenNorm(
                            e.clientX,
                            e.clientY,
                            viewportRef.current,
                            presenter.canvasElement
                          );
                          if (!scr) return;
                          dragOpRef.current = {
                            kind: 'resize_video',
                            id: selectedVideoItem.id,
                            startSx: scr.sx,
                            startSy: scr.sy,
                            origX: selectedVideoBox.x,
                            origY: selectedVideoBox.y,
                            origW: selectedVideoBox.w,
                            origH: selectedVideoBox.h,
                            moved: true,
                          };
                        }}
                        className="pointer-events-auto absolute -bottom-2 -end-2 h-5 w-5 rounded-full bg-[#3EF2DF] border-2 border-[#03131D] shadow cursor-nwse-resize"
                      />
                    </div>
                  );
                })()
              ) : null}

              {/* Presenter-Only Selection Overlay for Movable/Scalable Box-Free Text */}
              {!presenter.spotlightStickerId && presenter.tool === 'select' && selectedText ? (
                (() => {
                  const box = estimateTextNormBox(
                    selectedText,
                    presenter.stageAspect.w,
                    presenter.stageAspect.h
                  );
                  const tl = boardToScreenPct(box.x, box.y, presenter.zoom, presenter.pan);
                  const br = boardToScreenPct(box.x + box.w, box.y + box.h, presenter.zoom, presenter.pan);
                  return (
                    <div
                      onPointerDown={(e) => e.stopPropagation()}
                      className="pointer-events-none absolute z-10 border border-dashed border-white/65 rounded-lg"
                      style={{
                        left: `${tl.leftPct}%`,
                        top: `${tl.topPct}%`,
                        width: `${Math.max(6, br.leftPct - tl.leftPct)}%`,
                        height: `${Math.max(6, br.topPct - tl.topPct)}%`,
                      }}
                    >
                      <div className="pointer-events-auto absolute -top-7 start-0 flex items-center gap-1 rounded-full bg-[#03131D]/90 border border-white/25 px-1.5 py-0.5 shadow-lg">
                        <button
                          type="button"
                          onClick={() =>
                            presenter.updateTextAnnotation(selectedText.id, {
                              fontSize: Math.max(16, selectedText.fontSize - 5),
                            })
                          }
                          className="grid h-5 w-5 place-items-center rounded-full bg-white/15 text-white text-[10px] font-bold"
                        >
                          <Minus className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            presenter.updateTextAnnotation(selectedText.id, {
                              fontSize: Math.min(92, selectedText.fontSize + 5),
                            })
                          }
                          className="grid h-5 w-5 place-items-center rounded-full bg-white/15 text-white text-[10px] font-bold"
                        >
                          <Plus className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setTextDraftPos({ x: selectedText.x, y: selectedText.y, editId: selectedText.id });
                            setTextDraft(selectedText.text);
                          }}
                          className="grid h-5 w-5 place-items-center rounded-full bg-[#3EF2DF]/25 text-[#3EF2DF]"
                        >
                          <Edit3 className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => presenter.removeTextAnnotation(selectedText.id)}
                          className="grid h-5 w-5 place-items-center rounded-full bg-red-600/80 text-white"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                  );
                })()
              ) : null}
            </div>
          ) : (
            <>
              {/* Smooth hybrid viewer rendering:
                  - When a board video is actively playing AND live WebRTC video stream is flowing,
                    show the 24fps WebRTC <video> directly (butter-smooth Zoom-grade motion!).
                  - For static/annotated content (slides, PDF, PPTX, DOCX, board, ink) OR while
                    WebRTC video is still connecting, show crisp snapshots updated IN PLACE (no key remount flash!). */}
              {(() => {
                const preferLiveVideo = Boolean(
                  activeVideoStream &&
                    (activeShare.mode === 'screen' ||
                      (mediaState?.kind === 'video' && mediaState.playing))
                );
                return (
                  <>
                    {fallbackDataUrl && !preferLiveVideo ? (
                      <img
                        src={fallbackDataUrl}
                        alt={slideLabel || activeShare.title}
                        onLoad={(e) => {
                          const el = e.currentTarget;
                          setFileSnapshotPortrait(el.naturalHeight > el.naturalWidth * 1.02);
                        }}
                        className={
                          viewerSnapshotScroll
                            ? 'w-full h-auto select-none'
                            : 'h-full w-full object-contain select-none'
                        }
                      />
                    ) : null}
                    {activeVideoStream && (preferLiveVideo || !fallbackDataUrl) ? (
                      <video
                        key={`${activeShare.sharerUserId}-${activeShare.startedAt}-${activeVideoStream.id}`}
                        ref={videoRef}
                        autoPlay
                        playsInline
                        muted
                        disableRemotePlayback
                        onLoadedMetadata={() => setVideoReady(true)}
                        onLoadedData={() => setVideoReady(true)}
                        onCanPlay={() => setVideoReady(true)}
                        onPlaying={() => setVideoReady(true)}
                        className={`h-full w-full object-contain transition-opacity duration-150 ${
                          videoReady ? 'opacity-100 relative z-[1]' : 'opacity-0 pointer-events-none absolute inset-0'
                        }`}
                      />
                    ) : null}
                    {fallbackDataUrl && preferLiveVideo && !videoReady ? (
                      <img
                        src={fallbackDataUrl}
                        alt={slideLabel || activeShare.title}
                        className="absolute inset-0 h-full w-full object-contain select-none"
                      />
                    ) : null}
                  </>
                );
              })()}
              {!fallbackDataUrl && !activeVideoStream ? (
                <div className="flex flex-col items-center gap-2 text-center px-4 text-white/65">
                  <MonitorUp className="h-8 w-8 text-[#3EF2DF] animate-pulse" />
                  <p className="text-xs font-bold">{slideLabel || activeShare.title}</p>
                </div>
              ) : null}
            </>
          )}
        </div>

        {/* Non-scrolling HUD layer: pinned directly inside screen bounds so Pen Orb + Page/Zoom/Fit NEVER vanish in fit-width or fullscreen */}
        <div ref={hudLayerRef} className="pointer-events-none absolute inset-0 z-30">
        {/* Floating fullscreen toggle — ALWAYS reachable for BOTH host & all viewers (crisp on tap/hover/expanded) */}
        <button
          type="button"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={() => {
            setExpanded((v) => !v);
            revealVideoControls(3200);
          }}
          className={`pointer-events-auto absolute end-2.5 top-2.5 z-40 grid h-9 w-9 place-items-center rounded-full border shadow-xl backdrop-blur-md transition ${
            expanded
              ? 'border-[#F3CF68] bg-[#E5B94F] text-[#041B18] opacity-100'
              : 'border-white/30 bg-[#041824]/85 text-white hover:border-[#3EF2DF] hover:text-[#3EF2DF]'
          } ${videoControlsVisible || expanded ? 'opacity-100' : 'opacity-65 hover:opacity-100'}`}
          title={expanded ? t.collapse : t.expand}
          aria-label={expanded ? t.collapse : t.expand}
        >
          {expanded ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
        </button>
        {/* Close Spotlight Lightbox Button */}
        {hasInteractiveBoard && presenter.spotlightStickerId ? (
          <button
            type="button"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => presenter.setSpotlightStickerId(null)}
            className="pointer-events-auto absolute top-2.5 start-2.5 z-30 inline-flex items-center gap-1.5 rounded-full bg-[#E5B94F] px-3 py-1 text-[11px] font-extrabold text-[#041B18] shadow-xl hover:brightness-95"
          >
            <X className="h-3.5 w-3.5" />
            <span>{t.spotlightClose}</span>
          </button>
        ) : presenterPeer ? (
          /* Zoom-like circular hideable presenter mini-badge in top corner of whiteboard */
          !pipHidden ? (
            <div
              onPointerDown={(e) => e.stopPropagation()}
              className="pointer-events-auto absolute top-2.5 start-2.5 z-40 group"
            >
              <div
                className={`relative h-12 w-12 sm:h-14 sm:w-14 overflow-hidden rounded-full border-2 bg-[#06231F] shadow-[0_6px_22px_rgba(0,0,0,0.62)] transition ${
                  presenterPeer.speaking
                    ? 'border-[#3EF2DF] ring-2 ring-[#3EF2DF]/80 shadow-[0_0_18px_rgba(62,242,223,0.65)]'
                    : 'border-white/55'
                }`}
                title={presenterPeer.name}
              >
                {presenterPeer.cameraOn && presenterPeer.stream ? (
                  <video
                    autoPlay
                    playsInline
                    muted
                    disableRemotePlayback
                    ref={(el) => {
                      if (!el) return;
                      if (el.srcObject !== presenterPeer.stream) {
                        el.srcObject = presenterPeer.stream;
                      }
                      if (el.paused) {
                        void el.play().catch(() => undefined);
                      }
                    }}
                    onLoadedMetadata={(e) => {
                      if (e.currentTarget.paused) void e.currentTarget.play().catch(() => undefined);
                    }}
                    onLoadedData={(e) => {
                      if (e.currentTarget.paused) void e.currentTarget.play().catch(() => undefined);
                    }}
                    onCanPlay={(e) => {
                      if (e.currentTarget.paused) void e.currentTarget.play().catch(() => undefined);
                    }}
                    className={`h-full w-full object-cover ${presenterPeer.mirrored ? '-scale-x-100' : ''}`}
                  />
                ) : presenterPeer.avatarUrl ? (
                  <img
                    src={presenterPeer.avatarUrl}
                    alt={presenterPeer.name}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <span className="grid h-full w-full place-items-center text-sm font-extrabold text-[#F3CF68]">
                    {(presenterPeer.name || 'D').slice(0, 1).toUpperCase()}
                  </span>
                )}
                <span className="absolute bottom-0.5 inset-x-0 flex justify-center">
                  <span
                    className={`grid h-4 w-4 place-items-center rounded-full bg-[#021417]/88 shadow ${
                      presenterPeer.micOpen ? 'text-emerald-400' : 'text-red-400'
                    }`}
                  >
                    {presenterPeer.micOpen ? <Mic className="h-2.5 w-2.5" /> : <MicOff className="h-2.5 w-2.5" />}
                  </span>
                </span>
              </div>
              <button
                type="button"
                aria-label={t.hidePresenterPip}
                title={t.hidePresenterPip}
                onClick={() => setPipHidden(true)}
                className="absolute -top-1 -end-1 grid h-5 w-5 place-items-center rounded-full border border-white/30 bg-[#03131D]/92 text-white/90 shadow-md transition hover:bg-red-600 hover:border-red-400"
              >
                <X className="h-2.5 w-2.5" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => setPipHidden(false)}
              title={t.showPresenterPip}
              aria-label={t.showPresenterPip}
              className="pointer-events-auto absolute top-2.5 start-2.5 z-40 grid h-7 w-7 place-items-center rounded-full border border-white/30 bg-[#03131D]/78 text-white/85 backdrop-blur-md shadow-lg transition hover:border-[#3EF2DF] hover:text-[#3EF2DF]"
            >
              <User className="h-3.5 w-3.5" />
            </button>
          )
        ) : null}

        {/* Inline Floating Text Input */}
        {hasInteractiveBoard && textDraftPos ? (
          <div
            onPointerDown={(e) => e.stopPropagation()}
            className="pointer-events-auto absolute inset-x-4 bottom-3 z-30 mx-auto flex max-w-md items-center gap-1.5 rounded-full border border-white/25 bg-[#041824]/92 px-3 py-1.5 backdrop-blur-md shadow-2xl"
          >
            <input
              autoFocus
              value={textDraft}
              onChange={(e) => setTextDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleCommitText();
                if (e.key === 'Escape') setTextDraftPos(null);
              }}
              placeholder={t.textPlaceholder}
              maxLength={140}
              className="min-w-0 flex-1 bg-transparent text-xs font-bold text-white placeholder:text-white/45 focus:outline-none"
            />
            <button
              type="button"
              onClick={handleCommitText}
              className="rounded-full bg-[#E5B94F] px-3 py-1 text-[10px] font-extrabold text-[#041B18]"
            >
              {t.addTextBtn}
            </button>
            <button
              type="button"
              onClick={() => setTextDraftPos(null)}
              className="grid h-6 w-6 place-items-center rounded-full bg-white/10 text-white/75"
              aria-label={t.cancelBtn}
            >
              <X className="h-3 w-3" />
            </button>
          </div>
        ) : null}

        {/* Compact Circular Radial Floating Studio Launcher Orb */}
        {hasInteractiveBoard ? (
          <div
            onPointerDown={(e) => e.stopPropagation()}
            className="pointer-events-auto absolute end-2.5 top-1/2 z-30 -translate-y-1/2 flex items-center justify-center"
          >
            {/* Pen orb sits directly inside the glowing stage frame with no side buttons (expand/lock/stop live in Room header/dock) */}
            {/* Radial Double-Arc Ring Tools when Orb is Open */}
            {radialOpen
              ? (() => {
                  const dirSign = isRtl ? 1 : -1;
                  const innerTools: Array<{
                    key: string;
                    title: string;
                    icon: React.ReactNode;
                    active?: boolean;
                    dot?: string;
                    onClick: () => void;
                  }> = [
                    {
                      key: 'pen',
                      title: t.toolPen,
                      icon: <Pen className="h-3.5 w-3.5" />,
                      active: presenter.tool === 'pen',
                      dot: presenter.penColor,
                      onClick: () => {
                        presenter.setTool('pen');
                        setOpenFlyout('pen');
                        setRadialOpen(false);
                      },
                    },
                    {
                      key: 'highlighter',
                      title: t.toolHighlighter,
                      icon: <Highlighter className="h-3.5 w-3.5" />,
                      active: presenter.tool === 'highlighter',
                      dot: presenter.highlightColor,
                      onClick: () => {
                        presenter.setTool('highlighter');
                        setOpenFlyout('highlighter');
                        setRadialOpen(false);
                      },
                    },
                    {
                      key: 'select',
                      title: t.toolSelect,
                      icon: <MousePointer2 className="h-3.5 w-3.5" />,
                      active: presenter.tool === 'select',
                      onClick: () => {
                        presenter.setTool('select');
                        setOpenFlyout(null);
                        setRadialOpen(false);
                      },
                    },
                    {
                      key: 'text',
                      title: t.toolText,
                      icon: <Type className="h-3.5 w-3.5" />,
                      active: presenter.tool === 'text',
                      onClick: () => {
                        presenter.setTool('text');
                        setOpenFlyout(null);
                        setRadialOpen(false);
                      },
                    },
                    {
                      key: 'shapes',
                      title: t.toolShapes,
                      icon: <ArrowUpRight className="h-3.5 w-3.5" />,
                      active: presenter.tool === 'shape',
                      onClick: () => {
                        setOpenFlyout('shapes');
                        setRadialOpen(false);
                      },
                    },
                    {
                      key: 'eraser',
                      title: t.toolEraser,
                      icon: <Eraser className="h-3.5 w-3.5" />,
                      active: presenter.tool === 'eraser',
                      onClick: () => {
                        presenter.setTool('eraser');
                        setOpenFlyout(null);
                        setRadialOpen(false);
                      },
                    },
                  ];

                  const outerTools: Array<{
                    key: string;
                    title: string;
                    icon: React.ReactNode;
                    active?: boolean;
                    disabled?: boolean;
                    danger?: boolean;
                    onClick: () => void;
                  }> = [
                    {
                      key: 'laser',
                      title: t.toolLaser,
                      icon: <Sparkles className="h-3.5 w-3.5" />,
                      active: presenter.tool === 'laser',
                      onClick: () => {
                        presenter.setTool('laser');
                        setOpenFlyout(null);
                        setRadialOpen(false);
                      },
                    },
                    {
                      key: 'undo',
                      title: t.toolUndo,
                      icon: <Undo2 className="h-3.5 w-3.5" />,
                      disabled: presenter.annotationsCount === 0,
                      onClick: () => {
                        presenter.undoAnnotation();
                        setRadialOpen(false);
                      },
                    },
                    {
                      key: 'clear',
                      title: t.toolClearBoard,
                      icon: <Trash2 className="h-3.5 w-3.5" />,
                      disabled: presenter.annotationsCount === 0,
                      danger: true,
                      onClick: () => {
                        presenter.clearInkBoard();
                        setRadialOpen(false);
                      },
                    },
                    {
                      key: 'images',
                      title: t.toolAddImages,
                      icon: <ImagePlus className="h-3.5 w-3.5" />,
                      onClick: () => {
                        setOpenFlyout(null);
                        setRadialOpen(false);
                        addImageInputRef.current?.click();
                      },
                    },
                    {
                      key: 'video',
                      title: t.toolVideo,
                      icon: <Film className="h-3.5 w-3.5" />,
                      active: Boolean(presenter.boardVideo),
                      onClick: () => {
                        setOpenFlyout(null);
                        setRadialOpen(false);
                        addVideoInputRef.current?.click();
                      },
                    },
                    {
                      key: 'zoomIn',
                      title: t.toolZoomIn,
                      icon: <ZoomIn className="h-3.5 w-3.5" />,
                      onClick: () => {
                        presenter.zoomBy(0.3);
                        setRadialOpen(false);
                      },
                    },
                    {
                      key: 'zoomOut',
                      title: presenter.zoom > 1 ? t.toolZoomReset : t.toolZoomOut,
                      icon: <ZoomOut className="h-3.5 w-3.5" />,
                      disabled: presenter.zoom <= 1,
                      onClick: () => {
                        presenter.zoomBy(-0.3);
                        setRadialOpen(false);
                      },
                    },
                    {
                      key: 'addPage',
                      title: t.toolAddPage,
                      icon: <FilePlus2 className="h-3.5 w-3.5" />,
                      disabled: presenter.source?.kind !== 'board',
                      onClick: () => {
                        presenter.addBoardPage();
                        setRadialOpen(false);
                      },
                    },
                    {
                      key: 'curtain',
                      title: t.toolCurtain,
                      icon: presenter.curtainOpen ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />,
                      active: presenter.curtainOpen,
                      onClick: () => {
                        presenter.setCurtainOpen((v) => !v);
                        setRadialOpen(false);
                      },
                    },
                    {
                      key: 'timer',
                      title: t.toolTimer,
                      icon: <Clock className="h-3.5 w-3.5" />,
                      active: presenter.timerRemaining > 0,
                      onClick: () => {
                        setOpenFlyout('timer');
                        setRadialOpen(false);
                      },
                    },
                    {
                      key: 'theme',
                      title: t.toolThemeEdit,
                      icon: <Palette className="h-3.5 w-3.5" />,
                      onClick: () => {
                        setOpenFlyout('theme');
                        setRadialOpen(false);
                      },
                    },
                    {
                      key: 'dwnews',
                      title: t.toolDwNews,
                      icon: <Turtle className="h-3.5 w-3.5" />,
                      active: presenter.source?.kind === 'news',
                      onClick: () => {
                        setOpenFlyout('dwnews');
                        setRadialOpen(false);
                      },
                    },
                    {
                      key: 'docs',
                      title: t.toolPptPdf,
                      icon: <FileText className="h-3.5 w-3.5" />,
                      onClick: () => {
                        setOpenFlyout(null);
                        setRadialOpen(false);
                        addFileInputRef.current?.click();
                      },
                    },
                    {
                      key: 'download',
                      title: t.toolDownload,
                      icon: <Download className="h-3.5 w-3.5" />,
                      onClick: () => {
                        presenter.downloadSnapshot();
                        setRadialOpen(false);
                      },
                    },
                  ];

                  const innerRadius = Math.max(42, Math.min(54, Math.round(hudHeight * 0.21)));
                  const outerRadius = Math.max(74, Math.min(104, Math.round(hudHeight * 0.36)));

                  const renderArcItem = (
                    item: (typeof innerTools)[number] & { disabled?: boolean; danger?: boolean },
                    idx: number,
                    total: number,
                    radiusPx: number
                  ) => {
                    const degSpan = total <= 6 ? 132 : 162;
                    const deg = -degSpan / 2 + (idx / Math.max(1, total - 1)) * degSpan;
                    const rad = (deg * Math.PI) / 180;
                    const dx = Math.round(dirSign * Math.cos(rad) * radiusPx);
                    const dy = Math.round(Math.sin(rad) * radiusPx);
                    return (
                      <button
                        key={item.key}
                        type="button"
                        disabled={item.disabled}
                        title={item.title}
                        onClick={item.onClick}
                        style={{ transform: `translate(${dx}px, ${dy}px)` }}
                        className={`absolute grid h-7 w-7 sm:h-8 sm:w-8 place-items-center rounded-full border backdrop-blur-md shadow-xl transition hover:scale-110 disabled:opacity-25 ${
                          item.active
                            ? 'border-[#F3CF68] bg-[#E5B94F] text-[#041B18]'
                            : item.danger
                              ? 'border-red-400/40 bg-[#041824]/92 text-red-200 hover:bg-red-600/80'
                              : 'border-white/25 bg-[#041824]/92 text-white hover:border-[#3EF2DF] hover:text-[#3EF2DF]'
                        }`}
                      >
                        {item.icon}
                        {item.dot ? (
                          <span
                            className="absolute bottom-0.5 end-0.5 h-2 w-2 rounded-full border border-black/50"
                            style={{ backgroundColor: item.dot }}
                          />
                        ) : null}
                      </button>
                    );
                  };

                  return (
                    <>
                      {innerTools.map((it, idx) => renderArcItem(it, idx, innerTools.length, innerRadius))}
                      {outerTools.map((it, idx) => renderArcItem(it, idx, outerTools.length, outerRadius))}
                    </>
                  );
                })()
              : null}

            {/* Floating Flyout Popovers (Pen, Highlighter, Shapes, Theme/Layout/Files, Lesson Timer) */}
            {openFlyout === 'dwnews' ? (
              <div className="me-2 flex max-h-[62vh] w-72 flex-col overflow-hidden rounded-2xl border border-white/15 bg-[#03131D]/95 shadow-2xl backdrop-blur-md">
                <div className="flex items-center justify-between gap-2 border-b border-white/10 px-3 py-2">
                  <div className="flex items-center gap-1.5">
                    <Turtle className="h-4 w-4 text-[#3EF2DF]" />
                    <div className="flex flex-col">
                      <span className="text-[11px] font-extrabold text-white">{t.dwTitle}</span>
                      <span className="text-[9px] text-white/55">{t.dwSubtitle}</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => loadDwEpisodes(true)}
                      disabled={dwLoading}
                      title={t.dwTitle}
                      className="grid h-7 w-7 place-items-center rounded-full border border-white/15 bg-white/5 text-white/80 hover:border-[#3EF2DF]/50 hover:text-[#3EF2DF] disabled:opacity-50"
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${dwLoading ? 'animate-spin' : ''}`} />
                    </button>
                    {presenter.source?.kind === 'news' ? (
                      <button
                        type="button"
                        onClick={() => {
                          presenter.stopNewsAudio();
                          setOpenFlyout(null);
                        }}
                        className="rounded-full bg-red-600/80 px-2.5 py-1 text-[9px] font-bold text-white hover:bg-red-600"
                      >
                        {t.dwEndBoard}
                      </button>
                    ) : null}
                  </div>
                </div>
                <div className="flex-1 overflow-y-auto p-2">
                  {dwLoading ? (
                    <div className="py-6 text-center text-[11px] text-white/60">{t.dwLoading}</div>
                  ) : dwError ? (
                    <div className="py-4 text-center text-[11px] font-bold text-amber-300">{dwError}</div>
                  ) : (
                    <div className="flex flex-col gap-1.5">
                      {dwEpisodes.map((ep) => (
                        <button
                          key={ep.id}
                          type="button"
                          disabled={dwBusyId === ep.id}
                          onClick={() => void pickDwEpisode(ep)}
                          className={`flex flex-col items-start gap-0.5 rounded-xl border px-2.5 py-2 text-start transition ${
                            dwBusyId === ep.id
                              ? 'border-[#F3CF68]/60 bg-[#E5B94F]/15'
                              : 'border-white/10 bg-white/5 hover:border-[#3EF2DF]/50 hover:bg-[#3EF2DF]/10'
                          } disabled:opacity-60`}
                        >
                          <span className="text-[11px] font-bold text-white">🐢 {ep.titleDe}</span>
                          <span className="text-[9px] text-white/45">
                            {ep.pubDate ? new Date(ep.pubDate).toISOString().slice(0, 10) : 'DW'} · DW Deutsch lernen
                          </span>
                          <span className="text-[9px] font-bold text-[#3EF2DF]">
                            {dwBusyId === ep.id ? t.dwPreparing : t.dwShowBoard}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                {presenter.source?.kind === 'news' ? (
                  <div className="flex items-center gap-2 border-t border-white/10 px-2.5 py-2">
                    <button
                      type="button"
                      onClick={() => (presenter.newsPlaying ? presenter.pauseNewsAudio() : void presenter.resumeNewsAudio())}
                      className="grid h-8 w-8 place-items-center rounded-full bg-[#E5B94F] text-[#041B18] shadow"
                    >
                      {presenter.newsPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                    </button>
                    <span className="text-[10px] font-bold text-white/80">
                      {Math.floor(presenter.newsTime / 60)}:{String(Math.floor(presenter.newsTime % 60)).padStart(2, '0')}
                    </span>
                    <span className="ms-auto text-[9px] font-bold text-[#3EF2DF]/80">{t.dwLiveBoard}</span>
                  </div>
                ) : null}
              </div>
            ) : null}

            {openFlyout === 'pen' ? (
              <div className="me-2 flex flex-col gap-1.5 rounded-2xl border border-white/15 bg-[#03131D]/92 p-2 backdrop-blur-md shadow-2xl">
                <div className="flex items-center gap-1">
                  {BROADCAST_COLORS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => {
                        presenter.setPenColor(c);
                        presenter.setTool('pen');
                        setOpenFlyout(null);
                      }}
                      className={`h-4 w-4 rounded-full border transition ${
                        presenter.penColor === c ? 'scale-125 border-white ring-1 ring-white/75' : 'border-white/30'
                      }`}
                      style={{ backgroundColor: c }}
                    />
                  ))}
                </div>
                <div className="flex items-center gap-1">
                  {PEN_SIZES.map((s) => (
                    <button
                      key={s.label}
                      type="button"
                      onClick={() => {
                        presenter.setPenSize(s.px);
                        presenter.setTool('pen');
                        setOpenFlyout(null);
                      }}
                      className={`flex-1 rounded-lg px-1.5 py-0.5 text-[9px] font-extrabold ${
                        presenter.penSize === s.px ? 'bg-white text-[#041B18]' : 'bg-white/10 text-white/75'
                      }`}
                    >
                      {s.label}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}

            {openFlyout === 'highlighter' ? (
              <div className="me-2 flex items-center gap-1 rounded-2xl border border-white/15 bg-[#03131D]/92 p-1.5 backdrop-blur-md shadow-2xl">
                {HIGHLIGHT_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => {
                      presenter.setHighlightColor(c);
                      presenter.setTool('highlighter');
                      setOpenFlyout(null);
                    }}
                    className={`h-5 w-5 rounded-full border transition ${
                      presenter.highlightColor === c ? 'scale-115 border-white ring-1 ring-white' : 'border-white/30'
                    }`}
                    style={{ backgroundColor: c }}
                  />
                ))}
              </div>
            ) : null}

            {openFlyout === 'shapes' ? (
              <div className="me-2 flex items-center gap-1 rounded-2xl border border-white/15 bg-[#03131D]/92 p-1.5 backdrop-blur-md shadow-2xl">
                {([
                  ['line', Minus],
                  ['arrow', ArrowUpRight],
                  ['rect', Square],
                  ['circle', Circle],
                ] as const).map(([kind, Icon]) => (
                  <button
                    key={kind}
                    type="button"
                    onClick={() => {
                      presenter.setShapeKind(kind);
                      presenter.setTool('shape');
                      setOpenFlyout(null);
                    }}
                    className={`grid h-6 w-6 place-items-center rounded-lg ${
                      presenter.tool === 'shape' && presenter.shapeKind === kind
                        ? 'bg-[#E5B94F] text-[#041B18]'
                        : 'bg-white/10 text-white/80 hover:bg-white/20'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                  </button>
                ))}
              </div>
            ) : null}

            {openFlyout === 'timer' ? (
              <div className="me-2 flex items-center gap-1 rounded-2xl border border-white/15 bg-[#03131D]/92 p-1.5 backdrop-blur-md shadow-2xl">
                {[60, 120, 300].map((sec) => (
                  <button
                    key={sec}
                    type="button"
                    onClick={() => {
                      presenter.startLessonTimer(sec);
                      setOpenFlyout(null);
                    }}
                    className="rounded-lg bg-white/10 px-2 py-1 text-[10px] font-extrabold text-[#F3CF68] hover:bg-white/20"
                  >
                    {sec / 60}m
                  </button>
                ))}
                {presenter.timerRemaining > 0 ? (
                  <button
                    type="button"
                    onClick={() => {
                      presenter.startLessonTimer(0);
                      setOpenFlyout(null);
                    }}
                    className="rounded-lg bg-red-600/80 px-2 py-1 text-[10px] font-extrabold text-white"
                  >
                    {t.timerStop}
                  </button>
                ) : null}
              </div>
            ) : null}

            {openFlyout === 'theme' ? (
              <div className="me-2 flex flex-col gap-1.5 rounded-2xl border border-white/15 bg-[#03131D]/92 p-2 backdrop-blur-md shadow-2xl min-w-[156px]">
                {presenter.source?.kind === 'board' ? (
                  <>
                    <div className="flex gap-1">
                      {([
                        ['dark', t.themeDark],
                        ['emerald', t.themeEmerald],
                        ['light', t.themeLight],
                      ] as const).map(([key, lbl]) => (
                        <button
                          key={key}
                          type="button"
                          onClick={() => {
                            presenter.updateBoardTheme(key);
                            setOpenFlyout(null);
                          }}
                          className={`flex-1 rounded-lg px-1.5 py-1 text-[9px] font-extrabold ${
                            currentTheme === key ? 'bg-[#E5B94F] text-[#041B18]' : 'bg-white/10 text-white/75'
                          }`}
                        >
                          {lbl}
                        </button>
                      ))}
                    </div>
                    <p className="text-[9px] font-bold text-white/50 px-0.5">{t.templateLabel}</p>
                    <div className="grid grid-cols-2 gap-1">
                      {([
                        ['blank', t.tplBlank],
                        ['grid', t.tplGrid],
                        ['vocab', t.tplVocab],
                        ['dialogue', t.tplDialogue],
                      ] as const).map(([tplKey, tplLbl]) => (
                        <button
                          key={tplKey}
                          type="button"
                          onClick={() => {
                            presenter.updateBoardTemplate(tplKey);
                            setOpenFlyout(null);
                          }}
                          className={`rounded-lg px-1.5 py-1 text-[9px] font-extrabold ${
                            (presenter.source?.kind === 'board' && (presenter.source.template || 'blank') === tplKey)
                              ? 'bg-[#3EF2DF] text-[#041B18]'
                              : 'bg-white/10 text-white/75'
                          }`}
                        >
                          {tplLbl}
                        </button>
                      ))}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setOpenFlyout(null);
                        onOpenBoardEditor();
                      }}
                      className="flex items-center justify-center gap-1 rounded-lg bg-white/10 py-1 text-[10px] font-bold text-white/85 hover:bg-white/15"
                    >
                      <Edit3 className="h-3 w-3" /> {t.toolThemeEdit}
                    </button>
                  </>
                ) : null}
                <button
                  type="button"
                  onClick={() => {
                    setOpenFlyout(null);
                    addFileInputRef.current?.click();
                  }}
                  className="flex items-center justify-center gap-1 rounded-lg bg-[#3EF2DF]/20 py-1 text-[10px] font-bold text-[#3EF2DF] hover:bg-[#3EF2DF]/30"
                >
                  <FileText className="h-3 w-3" /> {t.toolPptPdf}
                </button>
              </div>
            ) : null}

            {/* Single Compact Translucent Circular Studio Pen Orb Trigger */}
            <button
              type="button"
              title={t.toolRadial}
              aria-label={t.toolRadial}
              onClick={() => {
                setOpenFlyout(null);
                setRadialOpen((v) => !v);
              }}
              className={`relative grid h-10 w-10 place-items-center rounded-full border shadow-xl backdrop-blur-md transition-all ${
                radialOpen
                  ? 'border-[#F3CF68] bg-[#E5B94F] text-[#041B18] opacity-100 scale-105'
                  : 'border-white/20 bg-[#03131D]/35 text-white/85 opacity-35 hover:opacity-100 hover:bg-[#03131D]/85 hover:border-[#3EF2DF]'
              }`}
            >
              {radialOpen ? <X className="h-4 w-4" /> : <Pen className="h-4 w-4" />}
              {!radialOpen ? (
                <span
                  className="absolute bottom-1 end-1 h-2 w-2 rounded-full border border-black/50"
                  style={{ backgroundColor: presenter.activeColor }}
                />
              ) : null}
            </button>
          </div>
        ) : null}

        {/* Subtle Edge Page-Turn Arrows (visible only when controls are revealed & totalPages > 1) */}
        {hasInteractiveBoard && presenter.totalPages > 1 ? (
          <>
            <button
              type="button"
              aria-label="Prev page"
              disabled={presenter.page <= 1}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => {
                turnPage(-1);
                revealVideoControls(3000);
              }}
              className={`pointer-events-auto absolute start-2 top-1/2 -translate-y-1/2 z-20 grid h-9 w-9 place-items-center rounded-full border border-white/20 bg-[#03131D]/55 text-white backdrop-blur-md shadow-lg transition-all duration-200 disabled:opacity-0 hover:bg-[#03131D]/90 hover:border-[#3EF2DF] ${
                videoControlsVisible ? 'opacity-75' : 'opacity-0 pointer-events-none'
              }`}
            >
              <ChevronLeft className="h-4 w-4 rtl:rotate-180" />
            </button>
            <button
              type="button"
              aria-label="Next page"
              disabled={presenter.page >= presenter.totalPages}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => {
                turnPage(1);
                revealVideoControls(3000);
              }}
              className={`pointer-events-auto absolute end-14 top-1/2 -translate-y-1/2 z-20 grid h-9 w-9 place-items-center rounded-full border border-white/20 bg-[#03131D]/55 text-white backdrop-blur-md shadow-lg transition-all duration-200 disabled:opacity-0 hover:bg-[#03131D]/90 hover:border-[#3EF2DF] ${
                videoControlsVisible ? 'opacity-75' : 'opacity-0 pointer-events-none'
              }`}
            >
              <ChevronRight className="h-4 w-4 rtl:rotate-180" />
            </button>
          </>
        ) : null}

        {/* Brief Floating Page-Turn Toast */}
        {hasInteractiveBoard && pageTurnToast ? (
          <div className="pointer-events-none absolute top-3 left-1/2 -translate-x-1/2 z-40 rounded-full border border-[#3EF2DF]/45 bg-[#03131D]/82 px-3 py-1 font-mono-num text-xs font-extrabold text-[#F3CF68] shadow-xl backdrop-blur-md">
            <span dir="ltr">{pageTurnToast}</span>
          </div>
        ) : null}

        {/* Bottom-Start Floating Pills Bar — ALWAYS has "+" clean board + Back chip + Fit/Zoom on ALL content types, and stays gently accessible in fullscreen */}
        {hasInteractiveBoard ? (
          <div
            onPointerDown={(e) => {
              e.stopPropagation();
              revealVideoControls(3800);
            }}
            onMouseEnter={() => revealVideoControls(4200)}
            onMouseLeave={() => scheduleVideoControlsHide(1800)}
            className={`absolute bottom-2 start-2 z-30 flex flex-wrap items-center gap-1.5 max-w-[92%] transition-all duration-200 ${
              videoControlsVisible
                ? 'opacity-100 translate-y-0 pointer-events-auto'
                : expanded
                  ? 'opacity-75 translate-y-0 hover:opacity-100 pointer-events-auto'
                  : 'opacity-0 translate-y-2 pointer-events-none'
            }`}
          >
            {/* Multi-Page / PDF / PPTX Navigation + Direct Page Jump + Embedded Audio */}
            {presenter.totalPages > 1 || presenter.source?.kind === 'board' ? (
              <div className="flex items-center gap-1 rounded-full border border-white/15 bg-[#03131D]/82 px-2 py-0.5 text-[10px] text-white backdrop-blur-md">
                {presenter.totalPages > 1 ? (
                  <>
                    <button
                      type="button"
                      disabled={presenter.page <= 1}
                      onClick={() => presenter.setPage((p) => Math.max(1, p - 1))}
                      className="grid h-5 w-5 place-items-center rounded-full text-white disabled:opacity-30"
                      aria-label="Prev page"
                    >
                      <ChevronLeft className="h-3.5 w-3.5 rtl:rotate-180" />
                    </button>

                    {!jumpOpen ? (
                      <button
                        type="button"
                        title={t.goToPage}
                        onClick={() => {
                          setJumpValue(String(presenter.page));
                          setJumpOpen(true);
                        }}
                        className="rounded-full bg-white/10 px-2 py-0.5 font-extrabold text-[#F3CF68] hover:bg-white/20"
                      >
                        <span dir="ltr" className="font-mono-num">
                          {presenter.page} / {presenter.totalPages}
                        </span>
                      </button>
                    ) : (
                      <div className="flex items-center gap-1">
                        <input
                          autoFocus
                          type="number"
                          min={1}
                          max={presenter.totalPages}
                          value={jumpValue}
                          onChange={(e) => setJumpValue(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') handleJumpPage();
                            if (e.key === 'Escape') setJumpOpen(false);
                          }}
                          className="w-12 rounded-md bg-white/15 px-1.5 py-0.5 text-center text-[10px] font-bold text-white focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={handleJumpPage}
                          className="grid h-5 w-5 place-items-center rounded-full bg-[#3EF2DF] text-[#041B18]"
                          title={t.goBtn}
                        >
                          <Check className="h-3 w-3" />
                        </button>
                      </div>
                    )}

                    <button
                      type="button"
                      disabled={presenter.page >= presenter.totalPages}
                      onClick={() => presenter.setPage((p) => Math.min(presenter.totalPages, p + 1))}
                      className="grid h-5 w-5 place-items-center rounded-full text-white disabled:opacity-30"
                      aria-label="Next page"
                    >
                      <ChevronRight className="h-3.5 w-3.5 rtl:rotate-180" />
                    </button>
                  </>
                ) : null}

                {presenter.source?.kind === 'board' ? (
                  <>
                    <button
                      type="button"
                      title={t.toolAddPage}
                      onClick={() => {
                        presenter.addBoardPage();
                        revealVideoControls(3200);
                      }}
                      className="inline-flex items-center gap-0.5 rounded-full bg-[#3EF2DF]/20 px-2 py-0.5 text-[9px] font-extrabold text-[#3EF2DF] hover:bg-[#3EF2DF]/30"
                    >
                      <Plus className="h-2.5 w-2.5" /> {presenter.totalPages === 1 ? '1' : ''}
                    </button>
                    {presenter.totalPages > 1 ? (
                      <button
                        type="button"
                        title={t.toolDeletePage}
                        aria-label={t.toolDeletePage}
                        onClick={() => {
                          presenter.deleteBoardPage(presenter.page);
                          revealVideoControls(3200);
                        }}
                        className="grid h-5 w-5 place-items-center rounded-full bg-red-600/25 text-red-300 hover:bg-red-600/80 hover:text-white"
                      >
                        <Trash2 className="h-2.5 w-2.5" />
                      </button>
                    ) : null}
                  </>
                ) : null}

                {presenter.activeSlideHasAudio ? (
                  <button
                    type="button"
                    onClick={() => void presenter.toggleSlideAudio()}
                    className="ms-1 inline-flex items-center gap-1 rounded-full bg-[#E5B94F] px-2 py-0.5 text-[9px] font-extrabold text-[#041B18]"
                  >
                    {presenter.slideAudioPlaying ? <Pause className="h-2.5 w-2.5" /> : <Volume2 className="h-2.5 w-2.5" />}
                    <span>{t.slideAudio}</span>
                  </button>
                ) : null}
              </div>
            ) : null}

            {/* Universal Floating "+" Clean Explanation Board + Back-to-Content + Fit/Zoom Controls */}
            <div className="flex items-center gap-1 rounded-full border border-white/15 bg-[#03131D]/82 px-2 py-0.5 text-[10px] text-white backdrop-blur-md">
              {presenter.hasPreviousContent ? (
                <button
                  type="button"
                  title={t.backToContent}
                  onClick={() => {
                    void presenter.returnToPreviousContent();
                    revealVideoControls(3400);
                  }}
                  className="inline-flex items-center gap-1 rounded-full bg-[#E5B94F]/90 px-2 py-0.5 font-extrabold text-[#041B18] hover:brightness-105"
                >
                  <ArrowLeft className="h-3 w-3 rtl:rotate-180" />
                  <span>{t.backToContent}</span>
                </button>
              ) : null}
              <button
                type="button"
                title={presenter.source?.kind === 'board' ? t.toolAddPage : t.newCleanBoard}
                aria-label={presenter.source?.kind === 'board' ? t.toolAddPage : t.newCleanBoard}
                onClick={() => {
                  void presenter.openQuickCleanBoard();
                  revealVideoControls(3400);
                }}
                className="grid h-6 w-6 place-items-center rounded-full bg-[#3EF2DF]/22 text-[#3EF2DF] border border-[#3EF2DF]/45 hover:bg-[#3EF2DF] hover:text-[#041B18] transition"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
              {canFitScroll || presenter.source?.kind === 'pptx' ? (
                <button
                  type="button"
                  onClick={() =>
                    presenter.setPdfFitMode((m) => (m === 'fit-page' ? 'fit-width' : 'fit-page'))
                  }
                  className="inline-flex items-center gap-1 rounded-full bg-white/10 px-2 py-0.5 font-extrabold text-[#3EF2DF] hover:bg-white/20"
                >
                  {presenter.pdfFitMode === 'fit-width' ? (
                    <>
                      <Minimize2 className="h-2.5 w-2.5" />
                      <span>{t.fitPage}</span>
                    </>
                  ) : (
                    <>
                      <Maximize className="h-2.5 w-2.5" />
                      <span>{presenter.source?.kind === 'pptx' ? t.pptxFill : t.fitWidth}</span>
                    </>
                  )}
                </button>
              ) : null}
              {presenter.source?.kind === 'pdf' ||
              presenter.source?.kind === 'pptx' ||
              presenter.source?.kind === 'docx' ||
              canFitScroll ? (
                <>
                  <button
                    type="button"
                    disabled={presenter.zoom <= 1}
                    onClick={() => presenter.zoomBy(-0.25)}
                    title={t.toolZoomOut}
                    className="grid h-5 w-5 place-items-center rounded-full text-white hover:bg-white/15 disabled:opacity-30"
                  >
                    <ZoomOut className="h-3 w-3" />
                  </button>
                  {presenter.zoom > 1 ? (
                    <button
                      type="button"
                      onClick={() => presenter.resetZoomPan()}
                      title={t.toolZoomReset}
                      className="rounded-full bg-white/10 px-1.5 py-0.5 font-mono-num text-[9px] font-bold text-[#F3CF68]"
                    >
                      {Math.round(presenter.zoom * 100)}%
                    </button>
                  ) : null}
                  <button
                    type="button"
                    disabled={presenter.zoom >= 3}
                    onClick={() => presenter.zoomBy(0.25)}
                    title={t.toolZoomIn}
                    className="grid h-5 w-5 place-items-center rounded-full text-white hover:bg-white/15 disabled:opacity-30"
                  >
                    <ZoomIn className="h-3 w-3" />
                  </button>
                </>
              ) : null}
            </div>

            {/* Pinned Image Stickers Quick-Inspect Bar */}
            {presenter.stickers.length > 0 && !presenter.spotlightStickerId ? (
              <div className="flex flex-wrap items-center gap-1 rounded-full border border-white/15 bg-[#03131D]/72 px-2 py-0.5 text-[10px] text-white/85 backdrop-blur-md">
                <span className="text-[9px] font-bold text-white/60 px-1">{t.stickersTitle}:</span>
                {presenter.stickers.map((s, idx) => (
                  <button
                    key={s.id}
                    type="button"
                    title={t.spotlightZoom}
                    onClick={() => presenter.setSpotlightStickerId(s.id)}
                    className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-extrabold transition ${
                      presenter.selectedObjectId === s.id
                        ? 'bg-[#E5B94F] text-[#041B18]'
                        : 'bg-white/12 text-white hover:bg-[#E5B94F]/30'
                    }`}
                  >
                    <ZoomIn className="h-2.5 w-2.5" /> {idx + 1}
                  </button>
                ))}
              </div>
            ) : null}

            {/* Quick Video Poster Switcher Pills when multiple videos share the whiteboard */}
            {presenter.boardVideos.length > 1 ? (
              <div className="flex flex-wrap items-center gap-1 rounded-full border border-[#3EF2DF]/30 bg-[#03131D]/78 px-2 py-0.5 text-[10px] text-white/90 backdrop-blur-md">
                {presenter.boardVideos.map((v, idx) => (
                  <button
                    key={v.id}
                    type="button"
                    title={v.name}
                    onClick={() => {
                      void presenter.selectAndActivateVideo(v.id);
                      presenter.setSelectedObjectId(v.id);
                      revealVideoControls(3800);
                    }}
                    className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-extrabold transition ${
                      presenter.activeVideoId === v.id
                        ? 'bg-[#3EF2DF] text-[#041B18]'
                        : 'bg-white/12 text-white hover:bg-[#3EF2DF]/25'
                    }`}
                  >
                    <Film className="h-2.5 w-2.5" /> {idx + 1}
                  </button>
                ))}
              </div>
            ) : null}

            {/* Video Playback & Full/Fill/Sticker Bar (follows unified auto-hiding floating HUD) */}
            {presenter.boardVideo ? (
              <div
                onPointerDown={() => revealVideoControls(3800)}
                className="flex flex-wrap items-center gap-1.5 rounded-full border border-white/15 bg-[#03131D]/82 px-2.5 py-1 text-[10px] text-white backdrop-blur-md"
              >
                <button
                  type="button"
                  onClick={() => {
                    void presenter.toggleVideoPlay();
                    revealVideoControls(2200);
                  }}
                  className="grid h-6 w-6 place-items-center rounded-full bg-[#3EF2DF] text-[#041B18]"
                >
                  {presenter.videoPlaying ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    presenter.seekVideo(0);
                    revealVideoControls(2800);
                  }}
                  className="grid h-5 w-5 place-items-center rounded-full text-white/75 hover:bg-white/10"
                >
                  <RotateCcw className="h-3 w-3" />
                </button>
                <input
                  type="range"
                  min={0}
                  max={Math.max(1, presenter.videoDuration)}
                  step={0.2}
                  value={Math.min(presenter.videoTime, presenter.videoDuration || 1)}
                  onChange={(e) => {
                    presenter.seekVideo(Number(e.target.value));
                    revealVideoControls(3200);
                  }}
                  className="w-16 sm:w-24 accent-[#3EF2DF] h-1"
                />
                <span className="text-[9px] font-bold text-white/75 tabular-nums">
                  {formatVideoTime(presenter.videoTime)}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    presenter.toggleVideoMuteLocal();
                    revealVideoControls(2800);
                  }}
                  className="grid h-5 w-5 place-items-center rounded-full text-white/75 hover:bg-white/10"
                >
                  {presenter.videoMuted ? <VolumeX className="h-3 w-3" /> : <Volume2 className="h-3 w-3" />}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const next: VideoFitMode =
                      presenter.videoFitMode === 'contain'
                        ? 'cover'
                        : presenter.videoFitMode === 'cover'
                          ? 'sticker'
                          : 'contain';
                    presenter.setVideoFitMode(next);
                    if (next === 'sticker' && presenter.boardVideo) {
                      presenter.setSelectedObjectId(presenter.boardVideo.id);
                      presenter.setTool('select');
                    }
                    revealVideoControls(3000);
                  }}
                  className="inline-flex items-center gap-1 rounded-full bg-white/12 px-2 py-0.5 text-[9px] font-bold text-[#F3CF68] hover:bg-white/20"
                >
                  {presenter.videoFitMode === 'contain' ? (
                    <>
                      <Maximize className="h-2.5 w-2.5" /> {t.layoutFull}
                    </>
                  ) : presenter.videoFitMode === 'cover' ? (
                    <>
                      <Maximize2 className="h-2.5 w-2.5" /> {t.layoutFill}
                    </>
                  ) : (
                    <>
                      <Columns2 className="h-2.5 w-2.5" /> {t.layoutSticker}
                    </>
                  )}
                </button>
                <button
                  type="button"
                  title={t.removeVid}
                  onClick={() => presenter.removeVideoById(presenter.boardVideo!.id)}
                  className="grid h-5 w-5 place-items-center rounded-full text-red-300 hover:bg-red-500/20"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            ) : null}
          </div>
        ) : null}

        {/* Subtle bottom-center wake handle so user can summon hidden floating bars even while Pen tool is active */}
        {hasInteractiveBoard && !videoControlsVisible && !expanded ? (
          <button
            type="button"
            aria-label="Show controls"
            onPointerDown={(e) => {
              e.stopPropagation();
              revealVideoControls(4000);
            }}
            onClick={(e) => {
              e.stopPropagation();
              revealVideoControls(4000);
            }}
            className="pointer-events-auto absolute bottom-0 inset-x-1/4 z-20 flex h-6 items-end justify-center pb-1"
          >
            <span className="h-1 w-14 rounded-full bg-white/35 backdrop-blur-sm transition hover:bg-[#3EF2DF]" />
          </button>
        ) : null}
        </div>
      </div>

      {/* Private Presenter-Only Speaker Notes Strip (when PPTX slide has speaker notes) */}
      {hasInteractiveBoard && presenter.activeSlideNotes ? (
        <div className="border-t border-white/10 bg-[#051C28] px-3 py-1.5 text-[11px] text-white/80">
          <span className="font-extrabold text-[#F3CF68] me-1.5">{t.speakerNotes}</span>
          <span>{presenter.activeSlideNotes}</span>
        </div>
      ) : null}
    </div>
  );

  // Fullscreen board: teleport to <body> so the fill cannot be trapped by any
  // parent stacking context — the collapse button is always visible on top.
  if (expanded && typeof document !== 'undefined') {
    return createPortal(
      <div className="fixed inset-0 z-[9999] flex flex-col bg-[#03131D] text-white p-1 sm:p-2">{stageInner}</div>,
      document.body
    );
  }
  return (
    <div className="h-full w-full flex-col min-h-0 overflow-hidden rounded-lg bg-[#030D14] text-white">
      {stageInner}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Screen / Whiteboard / PPTX / PDF / Multi-Image / Video Picker Modal
// ---------------------------------------------------------------------------

export const ScreenSharePickerModal: React.FC<{
  lang: UILanguage;
  open: boolean;
  onClose: () => void;
  nativeSupported: boolean;
  captureCaps?: ScreenCaptureCapabilities;
  startNativeShare: (opts?: { withAudio?: boolean }) => Promise<{ ok: boolean; reason?: string }>;
  presenter: ReturnType<typeof useLessonPresenter>;
  initialBoardMode?: boolean;
}> = ({ lang, open, onClose, nativeSupported, captureCaps, startNativeShare, presenter, initialBoardMode = false }) => {
  const t = T_SHARE[lang];
  const caps = captureCaps || detectScreenCaptureCapabilities();
  const isNativeSupported = captureCaps ? caps.supported : nativeSupported;
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);
  const [boardOpen, setBoardOpen] = useState(initialBoardMode);
  const [heading, setHeading] = useState('');
  const [body, setBody] = useState('');
  const [theme, setTheme] = useState<BoardTheme>('dark');
  const [includeAudio, setIncludeAudio] = useState(true);
  const [errMsg, setErrMsg] = useState('');

  useEffect(() => {
    if (!open) return;
    setErrMsg('');
    setBoardOpen(initialBoardMode);
    if (presenter.source?.kind === 'board') {
      setHeading(presenter.source.heading);
      setBody(presenter.source.body);
      setTheme(presenter.source.theme);
    }
  }, [open, initialBoardMode, presenter.source]);

  if (!open) return null;

  const unsupportedReasonText =
    caps.reasonCode === 'android-unsupported'
      ? t.nativeAndroidHint
      : caps.reasonCode === 'ios-unsupported'
        ? t.nativeIosHint
        : caps.reasonCode === 'iframe-blocked'
          ? t.nativeIframeHint
          : caps.reasonCode === 'insecure-context'
            ? t.nativeHttpsHint
            : t.nativeUnsupported;

  const handleNative = async () => {
    if (!isNativeSupported) {
      setErrMsg(unsupportedReasonText);
      return;
    }
    setErrMsg('');
    const res = await startNativeShare({ withAudio: includeAudio && caps.supportsSystemAudioCapture });
    if (res.ok) {
      onClose();
    } else if (res.reason === 'unsupported') {
      setErrMsg(unsupportedReasonText);
    } else {
      setErrMsg(t.nativeDenied);
    }
  };

  const handleFilesChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setErrMsg('');
    const res = await presenter.openDeviceFiles(files);
    e.target.value = '';
    if (res.ok) {
      onClose();
    } else if (res.legacyPpt) {
      setErrMsg(t.pptLegacyHint);
    } else if (res.legacyDoc) {
      setErrMsg(t.docLegacyHint);
    } else {
      setErrMsg(t.fileErr);
    }
  };

  const handleVideoChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setErrMsg('');
    const res = await presenter.loadVideoToBoard(file);
    if (res.ok) {
      onClose();
    } else {
      setErrMsg(t.fileErr);
    }
  };

  const handleInstantBoard = async () => {
    setErrMsg('');
    const ok = await presenter.openLessonBoard({ heading: '', body: '', theme: 'dark' });
    if (ok) onClose();
  };

  const handleBoardSubmit = async () => {
    setErrMsg('');
    const ok = await presenter.openLessonBoard({ heading, body, theme });
    if (ok) onClose();
  };

  return (
    <div
      className="fixed inset-0 z-[94] flex items-end justify-center bg-black/65 sm:items-center"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-t-[28px] sm:rounded-[28px] bg-gradient-to-b from-[#071C2B] via-[#042B27] to-[#062924] text-white p-5 pb-7 shadow-2xl border border-[#3EF2DF]/25 space-y-3"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-base font-extrabold text-white">{t.shareTitle}</h3>
            <p className="text-[11px] text-white/65">{t.shareSubtitle}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="grid h-8 w-8 place-items-center rounded-full bg-white/10 text-white/80 hover:bg-white/20"
            aria-label={t.close}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept=".pptx,.ppt,.docx,.doc,.pdf,application/pdf,application/vnd.openxmlformats-officedocument.presentationml.presentation,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/msword,image/*,.txt,.md"
          multiple
          className="hidden"
          onChange={(e) => void handleFilesChange(e)}
        />
        <input
          ref={videoInputRef}
          type="file"
          accept="video/*"
          className="hidden"
          onChange={(e) => void handleVideoChange(e)}
        />

        {errMsg ? (
          <div className="rounded-2xl border border-amber-400/50 bg-amber-950/75 px-3.5 py-2.5 text-xs font-semibold text-amber-200">
            {errMsg}
          </div>
        ) : null}

        {!boardOpen ? (
          <div className="space-y-2.5">
            {!isNativeSupported ? (
              <div className="rounded-2xl border border-amber-400/40 bg-amber-950/60 px-3.5 py-2.5 text-[11px] leading-relaxed font-semibold text-amber-200">
                {unsupportedReasonText}
              </div>
            ) : null}

            {/* Option 1: Broadcast Interactive Studio Whiteboard */}
            <div className="rounded-2xl border border-[#E5B94F]/45 bg-[#E5B94F]/10 p-3 space-y-2">
              <div className="flex items-center gap-3">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#E5B94F]/20 text-[#F3CF68]">
                  <Presentation className="h-5 w-5" />
                </span>
                <div className="min-w-0 flex-1">
                  <span className="block text-sm font-extrabold text-white">{t.boardTitle}</span>
                  <span className="block text-[11px] text-white/70">{t.boardSub}</span>
                </div>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => void handleInstantBoard()}
                  className="flex-1 rounded-xl bg-gradient-to-r from-[#F3CF68] to-[#E5B94F] py-2 text-xs font-extrabold text-[#041B18] shadow"
                >
                  {t.boardInstant}
                </button>
                <button
                  type="button"
                  onClick={() => setBoardOpen(true)}
                  className="rounded-xl border border-white/20 bg-white/8 px-3 py-2 text-[11px] font-bold text-white/90 hover:bg-white/15"
                >
                  {t.boardWithText}
                </button>
              </div>
            </div>

            {/* Option 2: PowerPoint (.pptx), PDF, or Multi-Image */}
            <button
              type="button"
              disabled={presenter.loadingFile}
              onClick={() => fileInputRef.current?.click()}
              className="flex w-full items-center gap-3 rounded-2xl border border-[#3EF2DF]/35 bg-[#064E42]/45 p-3 text-start transition hover:bg-[#064E42]/70 disabled:opacity-60"
            >
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#3EF2DF]/15 text-[#3EF2DF]">
                {presenter.loadingFile ? (
                  <FileText className="h-5 w-5 animate-pulse" />
                ) : (
                  <ImageIcon className="h-5 w-5" />
                )}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-extrabold text-white">
                  {presenter.loadingFile ? t.loadingFile : t.fileTitle}
                </span>
                <span className="block text-[11px] text-white/70">{t.fileSub}</span>
              </span>
            </button>

            {/* Option 3: Video Player with Live Room Audio */}
            <button
              type="button"
              disabled={presenter.loadingFile}
              onClick={() => videoInputRef.current?.click()}
              className="flex w-full items-center gap-3 rounded-2xl border border-white/15 bg-white/8 p-3 text-start transition hover:bg-white/14 disabled:opacity-60"
            >
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-white/12 text-[#F3CF68]">
                <Film className="h-5 w-5" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-extrabold text-white">{t.videoTitle}</span>
                <span className="block text-[11px] text-white/70">{t.videoSub}</span>
              </span>
            </button>

            {/* Option 4: Native Display Share (only enabled when runtime actually supports getDisplayMedia) */}
            {isNativeSupported ? (
              <div className="rounded-2xl border border-white/20 bg-white/5 p-3 space-y-2">
                <button
                  type="button"
                  onClick={() => void handleNative()}
                  className="flex w-full items-center gap-3 text-start transition hover:opacity-90"
                >
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#3EF2DF]/15 text-[#3EF2DF]">
                    <MonitorUp className="h-5 w-5" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-extrabold text-white">{t.nativeTitle}</span>
                    <span className="block text-[11px] text-white/65">{t.nativeSub}</span>
                  </span>
                </button>
                {caps.supportsSystemAudioCapture ? (
                  <label className="flex items-center gap-2 pt-1 border-t border-white/10 text-[11px] text-white/80 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={includeAudio}
                      onChange={(e) => setIncludeAudio(e.target.checked)}
                      className="h-3.5 w-3.5 accent-[#3EF2DF] rounded"
                    />
                    <span>{t.nativeAudioToggle}</span>
                  </label>
                ) : null}
              </div>
            ) : (
              <div
                aria-disabled="true"
                className="flex w-full items-center gap-3 rounded-2xl border border-white/10 bg-white/5 p-3 text-start opacity-60 cursor-not-allowed"
              >
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-white/10 text-white/75">
                  <MonitorUp className="h-5 w-5" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-extrabold text-white">{t.nativeTitle}</span>
                  <span className="block text-[11px] text-white/65">{t.nativeUnsupported}</span>
                </span>
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            <input
              value={heading}
              onChange={(e) => setHeading(e.target.value)}
              placeholder={t.boardHeadingPlaceholder}
              maxLength={80}
              className="w-full rounded-xl border border-white/15 bg-white/10 px-3 py-2 text-sm font-bold text-white placeholder:text-white/45 focus:outline-none focus:border-[#E5B94F]"
            />
            <textarea
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder={t.boardBodyPlaceholder}
              rows={5}
              maxLength={1200}
              className="w-full rounded-xl border border-white/15 bg-white/10 px-3 py-2 text-sm text-white placeholder:text-white/45 focus:outline-none focus:border-[#E5B94F]"
            />
            <div className="flex gap-2">
              {([
                ['dark', t.themeDark],
                ['emerald', t.themeEmerald],
                ['light', t.themeLight],
              ] as const).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setTheme(key)}
                  className={`flex-1 rounded-full py-1.5 text-xs font-extrabold transition ${
                    theme === key
                      ? 'bg-[#E5B94F] text-[#041B18]'
                      : 'bg-white/10 text-white/80 hover:bg-white/15'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => void handleBoardSubmit()}
                className="flex-1 rounded-full bg-gradient-to-r from-[#F3CF68] to-[#E5B94F] py-2.5 text-sm font-extrabold text-[#041B18] shadow-lg"
              >
                {presenter.source?.kind === 'board' ? t.boardUpdate : t.boardStart}
              </button>
              <button
                type="button"
                onClick={() => setBoardOpen(false)}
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
