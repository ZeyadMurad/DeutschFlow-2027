// DeutschFlow Live Community — Broadcast Newsroom Interactive Whiteboard,
// Multi-Image & Resizable Video Presenter, and Screen Share Stage.
//
// Features:
// 1. Native display/window/tab capture via WebRTC (`getDisplayMedia`).
// 2. Broadcast Interactive Whiteboard (1280x720 3-layer compositing: base + ink + laser):
//    - Smooth freehand Pen & Highlighter with custom colors & sizes (touch/stylus/mouse).
//    - Shapes (Line, Arrow, Rectangle, Circle), typed Text annotations, Laser Pointer.
//    - Non-destructive Ink Eraser (`destination-out`), Undo, and Clear Board (مسح السبورة).
// 3. Multi-Image Board: load 1 or more images, switch between them, annotate on top or beside.
// 4. Video Player on Board: load a video file from device with Play/Pause, Seek, and
//    Full-Board vs Compact-Split layout (shrinks video to leave open writing space!).
// 5. Minimalist translucent side tool rail so writing & video remain 100% unobstructed.

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Circle,
  Columns2,
  Edit3,
  Eraser,
  FileText,
  Film,
  Highlighter,
  Image as ImageIcon,
  ImagePlus,
  Lock,
  Maximize,
  Maximize2,
  Minimize2,
  Minus,
  MonitorUp,
  Palette,
  Pause,
  Pen,
  Play,
  Presentation,
  Radio,
  RotateCcw,
  Sparkles,
  Square,
  Trash2,
  Type,
  Undo2,
  Unlock,
  Volume2,
  VolumeX,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { ActiveScreenShare } from '../../services/liveAudioClient';
import type { ScreenFrameState } from '../../services/liveRoomContext';
import type { UILanguage } from '../../types/media';

const T_SHARE = {
  ar: {
    shareTitle: 'مشاركة الشاشة والسبورة والملفات',
    shareSubtitle: 'اختر مشاركة شاشتك أو سبورة شرح احترافية أو صور/فيديو/PDF',
    nativeTitle: 'مشاركة شاشة الجهاز / التبويب',
    nativeSub: 'بث حي لنافذة المتصفح أو تطبيق أو شاشة الجهاز كاملة',
    nativeUnsupported: 'متصفح هذا الجهاز لا يدعم بث شاشة النظام مباشرة — استخدم السبورة أو عرض صورة/فيديو/PDF بالأسفل.',
    nativeDenied: 'تم إلغاء اختيار الشاشة أو رفض الإذن.',
    boardTitle: 'سبورة الشرح الاحترافية (قلم، صور، فيديو)',
    boardSub: 'سبورة تفاعلية كالقنوات الإخبارية: قلم ملون، أشكال، نصوص، صور متعددة وفيديو',
    boardInstant: 'فتح السبورة الفارغة فوراً',
    boardWithText: 'تخصيص عنوان ونص للسبورة',
    fileTitle: 'عرض صور أو ملف PDF أو درس نصي',
    fileSub: 'اختر صورة أو عدة صور أو ملف PDF متعدد الصفحات للشرح والكتابة عليها',
    videoTitle: 'عرض فيديو للشرح على السبورة',
    videoSub: 'شغّل فيديو مع الكتابة والشرح فوقه أو تصغيره لترك مساحة كتابة',
    boardHeadingPlaceholder: 'عنوان الدرس (اختياري)',
    boardBodyPlaceholder: 'اكتب ملاحظات أو أمثلة الدرس هنا (اختياري)...\nDer Tisch = الطاولة',
    boardStart: 'بدء العرض على السبورة',
    boardUpdate: 'تحديث السبورة',
    themeDark: 'داكن',
    themeEmerald: 'زمردي',
    themeLight: 'ورقي فاتح',
    presentingYou: 'أنت تشارك الآن',
    presentingBy: 'مشاركة شاشة:',
    modeScreen: 'شاشة حية',
    modeFile: 'سبورة / عرض',
    stopShare: 'إيقاف المشاركة',
    hostStop: 'إيقاف المشاركة',
    lockRoom: 'قفل المشاركة',
    unlockRoom: 'فتح المشاركة',
    expand: 'ملء الشاشة',
    collapse: 'تصغير',
    toolPen: 'قلم',
    toolHighlighter: 'تمييز',
    toolShapes: 'أشكال',
    toolText: 'نص',
    toolEraser: 'ممحاة',
    toolLaser: 'ليزر',
    toolUndo: 'تراجع',
    toolClearBoard: 'مسح السبورة',
    toolAddImages: 'إضافة صور',
    toolVideo: 'فيديو',
    toolThemeEdit: 'المظهر والنص',
    layoutFull: 'ملء السبورة',
    layoutSplit: 'تقسيم مع مساحة كتابة',
    textPlaceholder: 'اكتب النص واضغط إضافة…',
    addTextBtn: 'إضافة',
    cancelBtn: 'إلغاء',
    removeImg: 'إزالة الصورة',
    removeVid: 'إزالة الفيديو',
    loadingFile: 'جاري تجهيز العرض…',
    fileErr: 'تعذر قراءة الملف — جرب صورة أو فيديو أو ملف PDF صالح.',
    close: 'إغلاق',
  },
  en: {
    shareTitle: 'Share Screen, Whiteboard & Media',
    shareSubtitle: 'Present your screen, an interactive studio board, images, video, or PDF',
    nativeTitle: 'Share Device Screen / Tab',
    nativeSub: 'Live capture of a browser tab, app window, or entire screen',
    nativeUnsupported: 'This browser does not support native display capture — use Whiteboard, Images, Video, or PDF below.',
    nativeDenied: 'Screen selection was cancelled or permission was denied.',
    boardTitle: 'Broadcast Lesson Whiteboard (Pen, Images, Video)',
    boardSub: 'TV-newsroom style interactive board with pen, highlighter, shapes, text, images & video',
    boardInstant: 'Open Blank Whiteboard Now',
    boardWithText: 'Customize Heading & Notes',
    fileTitle: 'Present Image(s), PDF, or Text',
    fileSub: 'Pick one or multiple images, or a multi-page PDF to draw & teach on',
    videoTitle: 'Present Video on Whiteboard',
    videoSub: 'Play a lesson video full-board or shrunk beside a live writing pad',
    boardHeadingPlaceholder: 'Lesson title (optional)',
    boardBodyPlaceholder: 'Write lesson notes or examples (optional)...',
    boardStart: 'Start Whiteboard',
    boardUpdate: 'Update Board',
    themeDark: 'Dark',
    themeEmerald: 'Emerald',
    themeLight: 'Ivory',
    presentingYou: 'You are presenting',
    presentingBy: 'Presenting:',
    modeScreen: 'Live Screen',
    modeFile: 'Whiteboard',
    stopShare: 'Stop Sharing',
    hostStop: 'Stop Share',
    lockRoom: 'Lock Sharing',
    unlockRoom: 'Unlock Sharing',
    expand: 'Fullscreen',
    collapse: 'Collapse',
    toolPen: 'Pen',
    toolHighlighter: 'Highlighter',
    toolShapes: 'Shapes',
    toolText: 'Text',
    toolEraser: 'Eraser',
    toolLaser: 'Laser',
    toolUndo: 'Undo',
    toolClearBoard: 'Clear Board',
    toolAddImages: 'Add Images',
    toolVideo: 'Video',
    toolThemeEdit: 'Theme & Text',
    layoutFull: 'Full Board',
    layoutSplit: 'Compact + Writing Pad',
    textPlaceholder: 'Type note & tap Add…',
    addTextBtn: 'Add',
    cancelBtn: 'Cancel',
    removeImg: 'Remove image',
    removeVid: 'Remove video',
    loadingFile: 'Preparing presentation…',
    fileErr: 'Could not load file — try a valid image, video, or PDF.',
    close: 'Close',
  },
  de: {
    shareTitle: 'Bildschirm, Tafel & Medien teilen',
    shareSubtitle: 'Präsentiere Bildschirm, interaktive Tafel, Bilder, Video oder PDF',
    nativeTitle: 'Bildschirm / Tab teilen',
    nativeSub: 'Live-Übertragung eines Browser-Tabs oder Fensters',
    nativeUnsupported: 'Dieser Browser unterstützt keine native Bildschirmaufnahme — nutze Tafel, Bilder, Video oder PDF unten.',
    nativeDenied: 'Bildschirmauswahl abgebrochen oder Berechtigung verweigert.',
    boardTitle: 'Studio-Whiteboard (Stift, Bilder, Video)',
    boardSub: 'Interaktive Tafel mit Stift, Textmarker, Formen, Text, Bildern & Video',
    boardInstant: 'Leere Tafel sofort öffnen',
    boardWithText: 'Titel & Notizen festlegen',
    fileTitle: 'Bild(er), PDF oder Text präsentieren',
    fileSub: 'Ein oder mehrere Bilder oder ein mehrseitiges PDF zum Kommentieren wählen',
    videoTitle: 'Video auf der Tafel abspielen',
    videoSub: 'Video vollflächig oder kompakt neben einer Schreibfläche abspielen',
    boardHeadingPlaceholder: 'Folientitel (optional)',
    boardBodyPlaceholder: 'Notizen oder Beispiele eingeben (optional)…',
    boardStart: 'Tafel starten',
    boardUpdate: 'Aktualisieren',
    themeDark: 'Dunkel',
    themeEmerald: 'Smaragd',
    themeLight: 'Elfenbein',
    presentingYou: 'Du teilst gerade',
    presentingBy: 'Geteilt von:',
    modeScreen: 'Live-Bildschirm',
    modeFile: 'Whiteboard',
    stopShare: 'Teilen beenden',
    hostStop: 'Beenden',
    lockRoom: 'Teilen sperren',
    unlockRoom: 'Entsperren',
    expand: 'Vollbild',
    collapse: 'Verkleinern',
    toolPen: 'Stift',
    toolHighlighter: 'Marker',
    toolShapes: 'Formen',
    toolText: 'Text',
    toolEraser: 'Radierer',
    toolLaser: 'Laser',
    toolUndo: 'Rückgängig',
    toolClearBoard: 'Tafel löschen',
    toolAddImages: 'Bilder',
    toolVideo: 'Video',
    toolThemeEdit: 'Design & Text',
    layoutFull: 'Vollbild',
    layoutSplit: 'Kompakt + Schreibbereich',
    textPlaceholder: 'Text eingeben…',
    addTextBtn: 'Hinzufügen',
    cancelBtn: 'Abbrechen',
    removeImg: 'Bild entfernen',
    removeVid: 'Video entfernen',
    loadingFile: 'Wird vorbereitet…',
    fileErr: 'Datei konnte nicht geladen werden — bitte Bild, Video oder PDF wählen.',
    close: 'Schließen',
  },
} as const;

export type DrawTool = 'pen' | 'highlighter' | 'eraser' | 'shape' | 'text' | 'laser';
export type ShapeKind = 'line' | 'arrow' | 'rect' | 'circle';
export type BoardTheme = 'dark' | 'emerald' | 'light';
export type MediaLayout = 'full' | 'split';

export interface BoardImageItem {
  id: string;
  name: string;
  el: HTMLImageElement;
}

export interface BoardVideoItem {
  id: string;
  name: string;
  url: string;
  el: HTMLVideoElement;
}

type StrokeAnnotation = {
  kind: 'stroke';
  tool: 'pen' | 'highlighter' | 'eraser';
  color: string;
  size: number;
  points: Array<{ x: number; y: number }>;
};

type ShapeAnnotation = {
  kind: 'shape';
  shape: ShapeKind;
  color: string;
  size: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
};

type TextAnnotation = {
  kind: 'text';
  text: string;
  color: string;
  size: number;
  x: number;
  y: number;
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

const PEN_SIZES = [
  { label: 'S', px: 3 },
  { label: 'M', px: 7 },
  { label: 'L', px: 14 },
];

function wrapCanvasLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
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

function drawAnnotationItem(g: CanvasRenderingContext2D, item: AnnotationItem, W: number, H: number) {
  if (item.kind === 'stroke') {
    const pts = item.points;
    if (pts.length === 0) return;
    g.save();
    g.lineCap = 'round';
    g.lineJoin = 'round';
    if (item.tool === 'eraser') {
      g.globalCompositeOperation = 'destination-out';
      g.strokeStyle = 'rgba(0,0,0,1)';
      g.lineWidth = item.size * 2.8;
    } else if (item.tool === 'highlighter') {
      g.globalCompositeOperation = 'source-over';
      g.globalAlpha = 0.36;
      g.strokeStyle = item.color;
      g.lineWidth = Math.max(16, item.size * 3.4);
    } else {
      g.globalCompositeOperation = 'source-over';
      g.strokeStyle = item.color;
      g.lineWidth = item.size;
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

  if (item.kind === 'shape') {
    const x1 = item.x1 * W;
    const y1 = item.y1 * H;
    const x2 = item.x2 * W;
    const y2 = item.y2 * H;
    g.save();
    g.strokeStyle = item.color;
    g.fillStyle = item.color;
    g.lineWidth = Math.max(3, item.size);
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
      const headLen = Math.max(16, item.size * 3.2);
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
    return;
  }

  if (item.kind === 'text') {
    const px = item.x * W;
    const py = item.y * H;
    const fontPx = Math.round(item.size * 3.4 + 20);
    g.save();
    g.font = `800 ${fontPx}px system-ui, -apple-system, sans-serif`;
    g.textBaseline = 'middle';
    const lines = item.text.split(/\r?\n/);
    const maxW = Math.max(...lines.map((l) => g.measureText(l).width), 40);
    const lineH = fontPx * 1.25;
    const totalH = lines.length * lineH;
    const padX = 14;
    const padY = 8;
    const rx = Math.max(12, Math.min(W - maxW - padX * 2 - 12, px - maxW / 2 - padX));
    const ry = Math.max(12, Math.min(H - totalH - padY * 2 - 12, py - totalH / 2 - padY));

    const isDarkText = item.color.toLowerCase() === '#071c2b';
    g.fillStyle = isDarkText ? 'rgba(255,255,255,0.88)' : 'rgba(3,19,29,0.72)';
    drawRoundedRect(g, rx, ry, maxW + padX * 2, totalH + padY * 2, 12);
    g.fill();
    g.strokeStyle = item.color;
    g.globalAlpha = 0.45;
    g.lineWidth = 2;
    g.stroke();

    g.globalAlpha = 1;
    g.fillStyle = item.color;
    g.textAlign = 'start';
    lines.forEach((ln, idx) => {
      g.fillText(ln, rx + padX, ry + padY + lineH * (idx + 0.5));
    });
    g.restore();
  }
}

function drawBoardBackdrop(
  g: CanvasRenderingContext2D,
  W: number,
  H: number,
  theme: BoardTheme,
  splitLinesRight: boolean
) {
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

  // Subtle broadcast dot grid
  g.save();
  g.fillStyle = theme === 'light' ? 'rgba(6,78,66,0.08)' : 'rgba(255,255,255,0.06)';
  for (let gx = 48; gx < W - 32; gx += 48) {
    for (let gy = 48; gy < H - 32; gy += 48) {
      g.fillRect(gx, gy, 2, 2);
    }
  }
  g.restore();

  // Broadcast border
  g.strokeStyle = theme === 'light' ? 'rgba(6,78,66,0.16)' : 'rgba(62,242,223,0.22)';
  g.lineWidth = 2;
  g.strokeRect(18, 18, W - 36, H - 36);

  // When split layout is active, draw a dedicated right-hand writing pad with ruled lines
  if (splitLinesRight) {
    const padX = 674;
    const padY = 44;
    const padW = W - padX - 42;
    const padH = H - 88;
    g.save();
    g.fillStyle = theme === 'light' ? 'rgba(255,255,255,0.72)' : 'rgba(2,14,22,0.52)';
    drawRoundedRect(g, padX, padY, padW, padH, 20);
    g.fill();
    g.strokeStyle = theme === 'light' ? 'rgba(6,78,66,0.18)' : 'rgba(229,185,79,0.28)';
    g.lineWidth = 2;
    g.stroke();

    // Subtle ruled lines inside writing zone
    g.strokeStyle = theme === 'light' ? 'rgba(6,78,66,0.09)' : 'rgba(255,255,255,0.07)';
    g.lineWidth = 1;
    for (let ly = padY + 64; ly < padY + padH - 24; ly += 48) {
      g.beginPath();
      g.moveTo(padX + 22, ly);
      g.lineTo(padX + padW - 22, ly);
      g.stroke();
    }
    g.restore();
  }
}

function formatVideoTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const s = Math.floor(sec);
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${rem < 10 ? '0' : ''}${rem}`;
}

// ---------------------------------------------------------------------------
// Presenter Controller Hook (runs inside RoomScreen so Canvas lives across views)
// ---------------------------------------------------------------------------

export function useLessonPresenter(opts: {
  startCustomScreenStream: (
    stream: MediaStream,
    cfg: { mode: 'screen' | 'file'; title: string; sendSnapshots?: boolean }
  ) => Promise<boolean>;
  pushScreenFrame: (dataUrl: string, label?: string) => void;
  stopScreenShare: () => void;
}) {
  const { startCustomScreenStream, pushScreenFrame, stopScreenShare } = opts;
  const [source, setSource] = useState<PresentationSource | null>(null);
  const [page, setPage] = useState(1);
  const [zoom, setZoom] = useState(1);
  const [loadingFile, setLoadingFile] = useState(false);

  // Interactive broadcast whiteboard tool states
  const [tool, setTool] = useState<DrawTool>('pen');
  const [penColor, setPenColor] = useState<string>('#F3CF68');
  const [penSize, setPenSize] = useState<number>(7);
  const [shapeKind, setShapeKind] = useState<ShapeKind>('arrow');
  const [annotationsCount, setAnnotationsCount] = useState(0);

  // Multi-Image & Video board layers
  const [boardImages, setBoardImages] = useState<BoardImageItem[]>([]);
  const [activeImageIdx, setActiveImageIdx] = useState(0);
  const [boardVideo, setBoardVideo] = useState<BoardVideoItem | null>(null);
  const [mediaLayout, setMediaLayout] = useState<MediaLayout>('split');
  const [videoPlaying, setVideoPlaying] = useState(false);
  const [videoMuted, setVideoMuted] = useState(true);
  const [videoTime, setVideoTime] = useState(0);
  const [videoDuration, setVideoDuration] = useState(0);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const baseCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const inkCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const lastFrameSentRef = useRef(0);
  const laserPosRef = useRef<{ x: number; y: number } | null>(null);
  const annotationsRef = useRef<AnnotationItem[]>([]);
  const draftAnnotationRef = useRef<AnnotationItem | null>(null);
  const videoUrlRef = useRef<string | null>(null);

  const sourceRef = useRef<PresentationSource | null>(null);
  const pageRef = useRef(1);
  const boardImagesRef = useRef<BoardImageItem[]>([]);
  const boardVideoRef = useRef<BoardVideoItem | null>(null);
  const mediaLayoutRef = useRef<MediaLayout>('split');
  const zoomRef = useRef(1);

  sourceRef.current = source;
  pageRef.current = page;
  boardImagesRef.current = boardImages;
  boardVideoRef.current = boardVideo;
  mediaLayoutRef.current = mediaLayout;
  zoomRef.current = zoom;

  const ensureCanvases = useCallback(() => {
    if (!canvasRef.current) {
      const c = document.createElement('canvas');
      c.width = 1280;
      c.height = 720;
      canvasRef.current = c;
    }
    if (!baseCanvasRef.current) {
      const b = document.createElement('canvas');
      b.width = 1280;
      b.height = 720;
      baseCanvasRef.current = b;
    }
    if (!inkCanvasRef.current) {
      const i = document.createElement('canvas');
      i.width = 1280;
      i.height = 720;
      inkCanvasRef.current = i;
    }
    return {
      canvas: canvasRef.current,
      base: baseCanvasRef.current,
      ink: inkCanvasRef.current,
    };
  }, []);

  const currentLabel = useCallback((): string => {
    const src = sourceRef.current;
    if (!src) return '';
    if (src.kind === 'pdf') return `${src.title} (${pageRef.current}/${src.numPages})`;
    if (src.kind === 'text') return `${src.title} (${pageRef.current}/${src.pages.length})`;
    if (boardVideoRef.current) return boardVideoRef.current.name;
    return src.title;
  }, []);

  const redrawInkLayer = useCallback(() => {
    const { ink } = ensureCanvases();
    const g = ink.getContext('2d');
    if (!g) return;
    g.clearRect(0, 0, ink.width, ink.height);
    for (const item of annotationsRef.current) {
      drawAnnotationItem(g, item, ink.width, ink.height);
    }
    if (draftAnnotationRef.current) {
      drawAnnotationItem(g, draftAnnotationRef.current, ink.width, ink.height);
    }
  }, [ensureCanvases]);

  const flushComposite = useCallback(
    (forceSnapshot = false, throttleMs = 240) => {
      const { canvas, base, ink } = ensureCanvases();
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      // Draw static base layer (background, theme, text, PDF, or board image)
      ctx.drawImage(base, 0, 0, canvas.width, canvas.height);

      // Overlay live video frame when a video is loaded on the board
      const vid = boardVideoRef.current;
      if (vid && vid.el.readyState >= 2) {
        const vw = vid.el.videoWidth || 1280;
        const vh = vid.el.videoHeight || 720;
        if (mediaLayoutRef.current === 'split') {
          const boxX = 32;
          const boxY = 58;
          const boxW = 618;
          const boxH = 540;
          ctx.save();
          ctx.fillStyle = '#020B12';
          drawRoundedRect(ctx, boxX, boxY, boxW, boxH, 18);
          ctx.fill();
          ctx.clip();
          const scale = Math.min(boxW / vw, boxH / vh);
          const dw = vw * scale;
          const dh = vh * scale;
          ctx.drawImage(vid.el, boxX + (boxW - dw) / 2, boxY + (boxH - dh) / 2, dw, dh);
          ctx.restore();

          // Frame border + timestamp pill under compact video
          ctx.save();
          ctx.strokeStyle = 'rgba(62,242,223,0.38)';
          ctx.lineWidth = 2.5;
          drawRoundedRect(ctx, boxX, boxY, boxW, boxH, 18);
          ctx.stroke();
          ctx.fillStyle = 'rgba(255,255,255,0.72)';
          ctx.font = 'bold 18px system-ui, sans-serif';
          ctx.textAlign = 'start';
          const stamp = `${formatVideoTime(vid.el.currentTime)} / ${formatVideoTime(vid.el.duration)}`;
          ctx.fillText(stamp, boxX + 8, boxY + boxH + 30);
          ctx.restore();
        } else {
          const scale = Math.min((canvas.width - 36) / vw, (canvas.height - 36) / vh);
          const dw = vw * scale;
          const dh = vh * scale;
          ctx.drawImage(vid.el, (canvas.width - dw) / 2, (canvas.height - dh) / 2, dw, dh);
        }
      }

      // Draw transparent handwritten ink + shapes + typed texts ON TOP of media
      ctx.drawImage(ink, 0, 0, canvas.width, canvas.height);

      // Draw live broadcast red laser pointer
      const lp = laserPosRef.current;
      if (lp) {
        const lx = lp.x * canvas.width;
        const ly = lp.y * canvas.height;
        const grad = ctx.createRadialGradient(lx, ly, 2, lx, ly, 28);
        grad.addColorStop(0, 'rgba(255, 59, 48, 0.96)');
        grad.addColorStop(0.4, 'rgba(255, 59, 48, 0.45)');
        grad.addColorStop(1, 'rgba(255, 59, 48, 0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(lx, ly, 28, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.arc(lx, ly, 5.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#FF3B30';
        ctx.lineWidth = 3;
        ctx.stroke();
      }

      const now = Date.now();
      if (forceSnapshot || now - lastFrameSentRef.current >= throttleMs) {
        lastFrameSentRef.current = now;
        try {
          const url = canvas.toDataURL('image/webp', 0.76);
          pushScreenFrame(url, currentLabel());
        } catch {
          // ignore snapshot error
        }
      }
    },
    [ensureCanvases, pushScreenFrame, currentLabel]
  );

  // Redraw static base layer whenever source / page / zoom / boardImages / activeImageIdx / mediaLayout / boardVideo changes
  useEffect(() => {
    if (!source) return;
    let cancelled = false;
    const renderBase = async () => {
      const { base } = ensureCanvases();
      const g = base.getContext('2d');
      if (!g) return;
      const W = base.width;
      const H = base.height;

      if (source.kind === 'pdf') {
        g.fillStyle = '#071C2B';
        g.fillRect(0, 0, W, H);
        try {
          const pdfPage = await source.doc.getPage(page);
          if (cancelled) return;
          const vp0 = pdfPage.getViewport({ scale: 1 });
          const fitScale = Math.min((W - 40) / vp0.width, (H - 40) / vp0.height) * zoom;
          const vp = pdfPage.getViewport({ scale: Math.max(0.5, fitScale) });
          const tmp = document.createElement('canvas');
          tmp.width = Math.ceil(vp.width);
          tmp.height = Math.ceil(vp.height);
          const tg = tmp.getContext('2d');
          if (tg) {
            await pdfPage.render({ canvas: tmp, canvasContext: tg, viewport: vp }).promise;
            if (cancelled) return;
            g.fillStyle = '#061520';
            g.fillRect(0, 0, W, H);
            g.drawImage(tmp, (W - tmp.width) / 2, (H - tmp.height) / 2);
          }
        } catch {
          g.fillStyle = '#FFFFFF';
          g.font = 'bold 28px sans-serif';
          g.textAlign = 'center';
          g.fillText(source.title, W / 2, H / 2);
        }
      } else if (source.kind === 'text') {
        const grad = g.createLinearGradient(0, 0, W, H);
        grad.addColorStop(0, '#071C2B');
        grad.addColorStop(1, '#032F2A');
        g.fillStyle = grad;
        g.fillRect(0, 0, W, H);

        g.fillStyle = '#E5B94F';
        g.font = 'bold 26px system-ui, -apple-system, sans-serif';
        g.textAlign = 'start';
        g.fillText(`${source.title} — ${page}/${source.pages.length}`, 56, 62);

        g.strokeStyle = 'rgba(229,185,79,0.35)';
        g.lineWidth = 2;
        g.beginPath();
        g.moveTo(56, 82);
        g.lineTo(W - 56, 82);
        g.stroke();

        const lines = source.pages[page - 1] || [];
        const fontSize = Math.round(28 * Math.min(1.35, Math.max(0.85, zoom)));
        g.font = `600 ${fontSize}px system-ui, -apple-system, sans-serif`;
        g.fillStyle = '#F8F6EF';
        let y = 132;
        for (const ln of lines) {
          g.fillText(ln, 56, y, W - 112);
          y += fontSize * 1.45;
          if (y > H - 40) break;
        }
      } else if (source.kind === 'board') {
        const activeImg = boardImages[activeImageIdx] || null;
        const hasSplitZone = Boolean(boardVideo || activeImg) && mediaLayout === 'split';
        drawBoardBackdrop(g, W, H, source.theme, hasSplitZone);

        // If a board image is active (and no active video covering it)
        if (!boardVideo && activeImg) {
          const img = activeImg.el;
          const iw = img.naturalWidth || img.width || 1280;
          const ih = img.naturalHeight || img.height || 720;
          if (mediaLayout === 'split') {
            const boxX = 32;
            const boxY = 58;
            const boxW = 618;
            const boxH = 590;
            g.save();
            g.fillStyle = source.theme === 'light' ? 'rgba(6,78,66,0.06)' : 'rgba(2,14,22,0.55)';
            drawRoundedRect(g, boxX, boxY, boxW, boxH, 18);
            g.fill();
            g.clip();
            const fit = Math.min((boxW - 18) / iw, (boxH - 18) / ih) * zoom;
            const dw = iw * fit;
            const dh = ih * fit;
            g.drawImage(img, boxX + (boxW - dw) / 2, boxY + (boxH - dh) / 2, dw, dh);
            g.restore();

            g.strokeStyle = source.theme === 'light' ? 'rgba(6,78,66,0.22)' : 'rgba(62,242,223,0.35)';
            g.lineWidth = 2;
            drawRoundedRect(g, boxX, boxY, boxW, boxH, 18);
            g.stroke();
          } else {
            const fit = Math.min((W - 52) / iw, (H - 52) / ih) * zoom;
            const dw = iw * fit;
            const dh = ih * fit;
            g.drawImage(img, (W - dw) / 2, (H - dh) / 2, dw, dh);
          }
        }

        // Optional heading & body notes (drawn cleanly either full-width or inside right split pad)
        const textX = hasSplitZone ? 698 : 54;
        const textW = hasSplitZone ? W - 758 : W - 108;
        const showText = Boolean(source.heading.trim() || source.body.trim()) && (!activeImg && !boardVideo || hasSplitZone);
        if (showText) {
          let curY = hasSplitZone ? 86 : 74;
          if (source.heading.trim()) {
            g.fillStyle = source.theme === 'light' ? '#071C2B' : '#FFFFFF';
            g.font = `800 ${hasSplitZone ? 30 : 38}px system-ui, -apple-system, sans-serif`;
            g.textAlign = 'start';
            g.fillText(source.heading, textX, curY, textW);
            curY += hasSplitZone ? 22 : 24;
            g.fillStyle = source.theme === 'light' ? 'rgba(6,78,66,0.22)' : 'rgba(229,185,79,0.55)';
            g.fillRect(textX, curY, Math.min(160, textW), 4);
            curY += hasSplitZone ? 34 : 44;
          }
          if (source.body.trim()) {
            const fontSize = Math.round((hasSplitZone ? 24 : 29) * Math.min(1.35, Math.max(0.85, zoom)));
            g.font = `600 ${fontSize}px system-ui, -apple-system, sans-serif`;
            g.fillStyle = source.theme === 'light' ? '#17332E' : '#F2F7F6';
            const wrapped = wrapCanvasLines(g, source.body, textW);
            for (const ln of wrapped) {
              g.fillText(ln, textX, curY, textW);
              curY += fontSize * 1.48;
              if (curY > H - 48) break;
            }
          }
        }
      }

      if (!cancelled) {
        flushComposite(true);
      }
    };
    void renderBase();
    return () => {
      cancelled = true;
    };
  }, [
    source,
    page,
    zoom,
    boardImages,
    activeImageIdx,
    boardVideo,
    mediaLayout,
    ensureCanvases,
    flushComposite,
  ]);

  // Video animation loop + periodic heartbeat WS keyframe sync
  useEffect(() => {
    if (!source) return;
    if (boardVideo && videoPlaying) {
      let rafId = 0;
      let lastTick = 0;
      const loop = () => {
        const now = performance.now();
        if (now - lastTick >= 45) {
          lastTick = now;
          flushComposite(false, 220);
          setVideoTime(boardVideo.el.currentTime || 0);
        }
        rafId = requestAnimationFrame(loop);
      };
      rafId = requestAnimationFrame(loop);
      return () => cancelAnimationFrame(rafId);
    }

    const timer = window.setInterval(() => {
      const now = Date.now();
      if (now - lastFrameSentRef.current >= 1600) {
        flushComposite(true);
      } else if (laserPosRef.current) {
        flushComposite(false, 110);
      }
    }, 120);
    return () => window.clearInterval(timer);
  }, [source, boardVideo, videoPlaying, flushComposite]);

  const disposeVideoOnly = useCallback(() => {
    if (boardVideoRef.current) {
      try {
        boardVideoRef.current.el.pause();
        boardVideoRef.current.el.removeAttribute('src');
        boardVideoRef.current.el.load();
      } catch {
        // ignore
      }
    }
    if (videoUrlRef.current) {
      URL.revokeObjectURL(videoUrlRef.current);
      videoUrlRef.current = null;
    }
    boardVideoRef.current = null;
    setBoardVideo(null);
    setVideoPlaying(false);
    setVideoTime(0);
    setVideoDuration(0);
  }, []);

  const beginPresentingSource = useCallback(
    async (src: PresentationSource, initialPage = 1, keepAnnotations = false): Promise<boolean> => {
      const { canvas } = ensureCanvases();
      setSource(src);
      sourceRef.current = src;
      setPage(initialPage);
      pageRef.current = initialPage;
      setZoom(1);
      zoomRef.current = 1;
      laserPosRef.current = null;
      if (!keepAnnotations) {
        annotationsRef.current = [];
        draftAnnotationRef.current = null;
        setAnnotationsCount(0);
        redrawInkLayer();
      }

      let stream = streamRef.current;
      if (!stream || stream.getVideoTracks().every((t) => t.readyState === 'ended')) {
        const cap =
          (canvas as HTMLCanvasElement & { captureStream?: (fps?: number) => MediaStream }).captureStream?.(20) ||
          null;
        if (!cap) return false;
        stream = cap;
        streamRef.current = stream;
      }

      const ok = await startCustomScreenStream(stream, {
        mode: 'file',
        title: src.title,
        sendSnapshots: false,
      });
      if (!ok) {
        setSource(null);
        sourceRef.current = null;
        streamRef.current = null;
        return false;
      }
      return true;
    },
    [ensureCanvases, redrawInkLayer, startCustomScreenStream]
  );

  // Append 1 or more images onto the interactive whiteboard
  const addImagesToBoard = useCallback(
    async (files: FileList | File[]): Promise<{ ok: boolean; error?: boolean }> => {
      const list = Array.from(files).filter(
        (f) => f.type.startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp)$/i.test(f.name)
      );
      if (list.length === 0) return { ok: false, error: true };
      setLoadingFile(true);
      try {
        const loaded: BoardImageItem[] = [];
        for (const f of list) {
          const url = URL.createObjectURL(f);
          const img = new Image();
          await new Promise<void>((resolve, reject) => {
            img.onload = () => resolve();
            img.onerror = () => reject(new Error('img-fail'));
            img.src = url;
          });
          URL.revokeObjectURL(url);
          loaded.push({
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            name: f.name,
            el: img,
          });
        }

        // Clear any video if switching focus to images
        disposeVideoOnly();

        const isAlreadyBoard = sourceRef.current?.kind === 'board';
        const baseList = isAlreadyBoard ? boardImagesRef.current : [];
        const firstNewIdx = baseList.length;
        const nextImages = [...baseList, ...loaded];
        boardImagesRef.current = nextImages;
        setBoardImages(nextImages);
        setActiveImageIdx(firstNewIdx);
        setMediaLayout('split');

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
          return { ok, error: !ok };
        }
        return { ok: true };
      } catch {
        return { ok: false, error: true };
      } finally {
        setLoadingFile(false);
      }
    },
    [beginPresentingSource, disposeVideoOnly]
  );

  // Load a video onto the interactive whiteboard
  const loadVideoToBoard = useCallback(
    async (file: File): Promise<{ ok: boolean; error?: boolean }> => {
      setLoadingFile(true);
      try {
        disposeVideoOnly();
        const url = URL.createObjectURL(file);
        videoUrlRef.current = url;
        const vid = document.createElement('video');
        vid.playsInline = true;
        vid.muted = videoMuted;
        vid.preload = 'auto';
        vid.src = url;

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

        vid.addEventListener('ended', () => setVideoPlaying(false));
        const item: BoardVideoItem = {
          id: `${Date.now()}`,
          name: file.name,
          url,
          el: vid,
        };
        setBoardVideo(item);
        boardVideoRef.current = item;
        setVideoDuration(vid.duration || 0);
        setVideoTime(0);
        setMediaLayout('split');

        const isAlreadyBoard = sourceRef.current?.kind === 'board';
        if (!isAlreadyBoard) {
          const ok = await beginPresentingSource(
            {
              kind: 'board',
              title: file.name,
              heading: '',
              body: '',
              theme: 'dark',
            },
            1,
            false
          );
          if (!ok) {
            disposeVideoOnly();
            return { ok: false, error: true };
          }
        }

        try {
          await vid.play();
          setVideoPlaying(true);
        } catch {
          setVideoPlaying(false);
        }
        flushComposite(true);
        return { ok: true };
      } catch {
        disposeVideoOnly();
        return { ok: false, error: true };
      } finally {
        setLoadingFile(false);
      }
    },
    [beginPresentingSource, disposeVideoOnly, flushComposite, videoMuted]
  );

  const openDeviceFiles = useCallback(
    async (files: FileList | File[]): Promise<{ ok: boolean; error?: boolean }> => {
      const arr = Array.from(files);
      if (arr.length === 0) return { ok: false, error: true };
      const first = arr[0];
      const lower = first.name.toLowerCase();

      if (first.type.startsWith('video/') || /\.(mp4|webm|mov|m4v|mkv)$/i.test(lower)) {
        return await loadVideoToBoard(first);
      }

      if (first.type.startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp)$/i.test(lower)) {
        return await addImagesToBoard(arr);
      }

      setLoadingFile(true);
      try {
        disposeVideoOnly();
        setBoardImages([]);
        if (first.type === 'application/pdf' || lower.endsWith('.pdf')) {
          const pdfjsLib = await import('pdfjs-dist');
          const workerMod = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
          pdfjsLib.GlobalWorkerOptions.workerSrc = workerMod.default;
          const bytes = new Uint8Array(await first.arrayBuffer());
          const doc = await pdfjsLib.getDocument({ data: bytes }).promise;
          const ok = await beginPresentingSource({
            kind: 'pdf',
            title: first.name,
            doc,
            numPages: doc.numPages || 1,
          });
          return { ok, error: !ok };
        }

        const txt = await first.text();
        const { base } = ensureCanvases();
        const g = base.getContext('2d');
        let wrapped: string[] = [];
        if (g) {
          g.font = '600 28px system-ui, -apple-system, sans-serif';
          wrapped = wrapCanvasLines(g, txt, 1168);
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
    [addImagesToBoard, beginPresentingSource, disposeVideoOnly, ensureCanvases, loadVideoToBoard]
  );

  const openLessonBoard = useCallback(
    async (cfg: { heading: string; body: string; theme: BoardTheme }): Promise<boolean> => {
      const keepExisting = sourceRef.current?.kind === 'board';
      if (!keepExisting) {
        disposeVideoOnly();
        setBoardImages([]);
      }
      return await beginPresentingSource(
        {
          kind: 'board',
          title: cfg.heading.trim() || 'DeutschFlow Board',
          heading: cfg.heading.trim(),
          body: cfg.body,
          theme: cfg.theme,
        },
        1,
        keepExisting
      );
    },
    [beginPresentingSource, disposeVideoOnly]
  );

  const updateBoardTheme = useCallback((theme: BoardTheme) => {
    setSource((prev) => (prev?.kind === 'board' ? { ...prev, theme } : prev));
  }, []);

  // Annotation Pointer Actions
  const beginStrokeOrShape = useCallback(
    (x: number, y: number) => {
      if (tool === 'laser') {
        laserPosRef.current = { x, y };
        flushComposite(false, 90);
        return;
      }
      if (tool === 'pen' || tool === 'highlighter' || tool === 'eraser') {
        draftAnnotationRef.current = {
          kind: 'stroke',
          tool,
          color: penColor,
          size: penSize,
          points: [{ x, y }],
        };
        redrawInkLayer();
        flushComposite(false, 120);
        return;
      }
      if (tool === 'shape') {
        draftAnnotationRef.current = {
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
        flushComposite(false, 120);
      }
    },
    [tool, penColor, penSize, shapeKind, redrawInkLayer, flushComposite]
  );

  const moveStrokeOrShape = useCallback(
    (x: number, y: number) => {
      if (tool === 'laser') {
        laserPosRef.current = { x, y };
        flushComposite(false, 90);
        return;
      }
      const d = draftAnnotationRef.current;
      if (!d) return;
      if (d.kind === 'stroke') {
        const last = d.points[d.points.length - 1];
        if (!last || Math.hypot(x - last.x, y - last.y) >= 0.0025) {
          d.points.push({ x, y });
          redrawInkLayer();
          flushComposite(false, 100);
        }
      } else if (d.kind === 'shape') {
        d.x2 = x;
        d.y2 = y;
        redrawInkLayer();
        flushComposite(false, 100);
      }
    },
    [tool, redrawInkLayer, flushComposite]
  );

  const endStrokeOrShape = useCallback(() => {
    if (tool === 'laser') {
      laserPosRef.current = null;
      flushComposite(true, 0);
      return;
    }
    const d = draftAnnotationRef.current;
    if (!d) return;
    draftAnnotationRef.current = null;
    if (
      d.kind === 'stroke' ||
      (d.kind === 'shape' && Math.hypot(d.x2 - d.x1, d.y2 - d.y1) > 0.012)
    ) {
      annotationsRef.current = [...annotationsRef.current, d];
      setAnnotationsCount(annotationsRef.current.length);
    }
    redrawInkLayer();
    flushComposite(true, 0);
  }, [tool, redrawInkLayer, flushComposite]);

  const addTextAnnotation = useCallback(
    (text: string, x: number, y: number) => {
      const clean = text.trim();
      if (!clean) return;
      annotationsRef.current = [
        ...annotationsRef.current,
        {
          kind: 'text',
          text: clean,
          color: penColor,
          size: penSize,
          x,
          y,
        },
      ];
      setAnnotationsCount(annotationsRef.current.length);
      redrawInkLayer();
      flushComposite(true, 0);
    },
    [penColor, penSize, redrawInkLayer, flushComposite]
  );

  const undoAnnotation = useCallback(() => {
    if (annotationsRef.current.length === 0) return;
    annotationsRef.current = annotationsRef.current.slice(0, -1);
    setAnnotationsCount(annotationsRef.current.length);
    redrawInkLayer();
    flushComposite(true, 0);
  }, [redrawInkLayer, flushComposite]);

  const clearInkBoard = useCallback(() => {
    annotationsRef.current = [];
    draftAnnotationRef.current = null;
    setAnnotationsCount(0);
    redrawInkLayer();
    flushComposite(true, 0);
  }, [redrawInkLayer, flushComposite]);

  const removeActiveBoardImage = useCallback(() => {
    setBoardImages((prev) => {
      const next = prev.filter((_, i) => i !== activeImageIdx);
      setActiveImageIdx((cur) => Math.max(0, Math.min(cur, next.length - 1)));
      return next;
    });
  }, [activeImageIdx]);

  const toggleVideoPlay = useCallback(async () => {
    const vid = boardVideoRef.current?.el;
    if (!vid) return;
    if (vid.paused) {
      try {
        await vid.play();
        setVideoPlaying(true);
      } catch {
        setVideoPlaying(false);
      }
    } else {
      vid.pause();
      setVideoPlaying(false);
      flushComposite(true, 0);
    }
  }, [flushComposite]);

  const seekVideo = useCallback(
    (sec: number) => {
      const vid = boardVideoRef.current?.el;
      if (!vid) return;
      vid.currentTime = Math.max(0, Math.min(vid.duration || 0, sec));
      setVideoTime(vid.currentTime);
      flushComposite(true, 0);
    },
    [flushComposite]
  );

  const toggleVideoMute = useCallback(() => {
    setVideoMuted((m) => {
      const next = !m;
      if (boardVideoRef.current) {
        boardVideoRef.current.el.muted = next;
      }
      return next;
    });
  }, []);

  const clearPresenter = useCallback(() => {
    disposeVideoOnly();
    setBoardImages([]);
    setActiveImageIdx(0);
    setSource(null);
    sourceRef.current = null;
    laserPosRef.current = null;
    annotationsRef.current = [];
    draftAnnotationRef.current = null;
    setAnnotationsCount(0);
    if (inkCanvasRef.current) {
      inkCanvasRef.current.getContext('2d')?.clearRect(0, 0, 1280, 720);
    }
    if (baseCanvasRef.current) {
      baseCanvasRef.current.getContext('2d')?.clearRect(0, 0, 1280, 720);
    }
    if (canvasRef.current) {
      canvasRef.current.getContext('2d')?.clearRect(0, 0, 1280, 720);
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((tr) => tr.stop());
      streamRef.current = null;
    }
  }, [disposeVideoOnly]);

  const stopPresenting = useCallback(() => {
    clearPresenter();
    stopScreenShare();
  }, [clearPresenter, stopScreenShare]);

  const totalPages =
    source?.kind === 'pdf' ? source.numPages : source?.kind === 'text' ? source.pages.length : 1;

  return {
    source,
    page,
    setPage,
    totalPages,
    zoom,
    setZoom,
    loadingFile,
    canvasElement: canvasRef.current,
    tool,
    setTool,
    penColor,
    setPenColor,
    penSize,
    setPenSize,
    shapeKind,
    setShapeKind,
    annotationsCount,
    boardImages,
    activeImageIdx,
    setActiveImageIdx,
    boardVideo,
    mediaLayout,
    setMediaLayout,
    videoPlaying,
    videoMuted,
    videoTime,
    videoDuration,
    toggleVideoPlay,
    seekVideo,
    toggleVideoMute,
    disposeVideoOnly,
    removeActiveBoardImage,
    beginStrokeOrShape,
    moveStrokeOrShape,
    endStrokeOrShape,
    addTextAnnotation,
    undoAnnotation,
    clearInkBoard,
    updateBoardTheme,
    openDeviceFiles,
    addImagesToBoard,
    loadVideoToBoard,
    openLessonBoard,
    clearPresenter,
    stopPresenting,
  };
}

// Map pointer coordinates accurately onto the object-contain 16:9 canvas region
function mapPointerToCanvasNorm(
  e: React.PointerEvent<HTMLDivElement>,
  container: HTMLDivElement
): { x: number; y: number } | null {
  const rect = container.getBoundingClientRect();
  if (!rect.width || !rect.height) return null;
  const aspect = 16 / 9;
  let rw = rect.width;
  let rh = rw / aspect;
  if (rh > rect.height) {
    rh = rect.height;
    rw = rh * aspect;
  }
  const ox = rect.left + (rect.width - rw) / 2;
  const oy = rect.top + (rect.height - rh) / 2;
  const x = Math.max(0, Math.min(1, (e.clientX - ox) / rw));
  const y = Math.max(0, Math.min(1, (e.clientY - oy) / rh));
  return { x, y };
}

// ---------------------------------------------------------------------------
// Active Screen Share Stage (Viewer + Sharer + Subtle Broadcast Side Rail)
// ---------------------------------------------------------------------------

export const ScreenShareStage: React.FC<{
  lang: UILanguage;
  activeShare: ActiveScreenShare;
  isMine: boolean;
  isHost: boolean;
  locked: boolean;
  remoteStream: MediaStream | null;
  localStream: MediaStream | null;
  frame: ScreenFrameState | null;
  presenter: ReturnType<typeof useLessonPresenter>;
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
  presenter,
  onStopMine,
  onHostForceStop,
  onHostToggleLock,
  onOpenBoardEditor,
}) => {
  const t = T_SHARE[lang];
  const [expanded, setExpanded] = useState(false);
  const [videoReady, setVideoReady] = useState(false);
  const [openFlyout, setOpenFlyout] = useState<'style' | 'shapes' | 'theme' | null>(null);
  const [textDraftPos, setTextDraftPos] = useState<{ x: number; y: number } | null>(null);
  const [textDraft, setTextDraft] = useState('');

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const localCanvasHostRef = useRef<HTMLDivElement | null>(null);
  const addImageInputRef = useRef<HTMLInputElement | null>(null);
  const addVideoInputRef = useRef<HTMLInputElement | null>(null);
  const isDrawingRef = useRef(false);

  const activeVideoStream = isMine ? localStream : remoteStream;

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
    void el.play().catch(() => undefined);
    return () => {
      el.pause();
      el.srcObject = null;
    };
  }, [activeVideoStream]);

  // Mirror live presenter canvas inside local view so sharer gets zero-latency ink feedback
  useEffect(() => {
    if (!isMine || !presenter.source || !presenter.canvasElement || !localCanvasHostRef.current) return;
    const host = localCanvasHostRef.current;
    const cvs = presenter.canvasElement;
    cvs.className = 'h-full w-full object-contain select-none';
    host.innerHTML = '';
    host.appendChild(cvs);
    return () => {
      if (host.contains(cvs)) {
        host.removeChild(cvs);
      }
    };
  }, [isMine, presenter.source, presenter.canvasElement, expanded]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isMine || !presenter.source || !viewportRef.current) return;
    const pos = mapPointerToCanvasNorm(e, viewportRef.current);
    if (!pos) return;
    setOpenFlyout(null);
    if (presenter.tool === 'text') {
      setTextDraftPos(pos);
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

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isMine || !presenter.source || !viewportRef.current) return;
    if (!isDrawingRef.current && presenter.tool !== 'laser') return;
    if (presenter.tool === 'laser' && e.buttons === 0 && e.pointerType !== 'touch') return;
    const pos = mapPointerToCanvasNorm(e, viewportRef.current);
    if (!pos) return;
    presenter.moveStrokeOrShape(pos.x, pos.y);
  };

  const handlePointerUp = () => {
    if (!isMine || !presenter.source) return;
    if (isDrawingRef.current || presenter.tool === 'laser') {
      isDrawingRef.current = false;
      presenter.endStrokeOrShape();
    }
  };

  const handleCommitText = () => {
    if (textDraftPos && textDraft.trim()) {
      presenter.addTextAnnotation(textDraft, textDraftPos.x, textDraftPos.y);
    }
    setTextDraftPos(null);
    setTextDraft('');
  };

  const slideLabel = frame?.label || activeShare.lastLabel || activeShare.title;
  const fallbackDataUrl = frame?.dataUrl || activeShare.lastFrame || '';
  const hasInteractiveBoard = isMine && Boolean(presenter.source);
  const currentTheme = presenter.source?.kind === 'board' ? presenter.source.theme : 'dark';

  return (
    <div
      className={
        expanded
          ? 'fixed inset-0 z-[95] flex flex-col bg-[#03131D] text-white p-2 sm:p-4'
          : 'mx-3 mt-2 overflow-hidden rounded-2xl border border-[#3EF2DF]/35 bg-[#041621]/95 shadow-[0_14px_38px_rgba(0,0,0,0.45)]'
      }
    >
      {/* Hidden quick inputs for adding multi-images or video directly onto the whiteboard */}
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

      {/* Top Bar: Presenter Badge + Instant Stop + Lock + Expand */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-[#06222E]/90 px-3 py-1.5">
        <div className="flex min-w-0 items-center gap-2">
          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#3EF2DF]/15 border border-[#3EF2DF]/40 px-2 py-0.5 text-[10px] font-extrabold text-[#3EF2DF]">
            <Radio className="h-3 w-3 animate-pulse" />
            {activeShare.mode === 'file' ? t.modeFile : t.modeScreen}
          </span>
          <p className="truncate text-xs font-extrabold text-white">
            {isMine ? t.presentingYou : `${t.presentingBy} ${activeShare.sharerName}`}
          </p>
          {slideLabel ? (
            <span className="hidden sm:inline-block max-w-[170px] truncate rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-semibold text-white/75">
              {slideLabel}
            </span>
          ) : null}
        </div>

        <div className="flex items-center gap-1.5">
          {isHost ? (
            <>
              <button
                type="button"
                onClick={onHostToggleLock}
                title={locked ? t.unlockRoom : t.lockRoom}
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-extrabold transition ${
                  locked
                    ? 'bg-amber-400/20 text-amber-200 border border-amber-400/45'
                    : 'bg-white/10 text-white/80 hover:bg-white/15'
                }`}
              >
                {locked ? <Lock className="h-3 w-3" /> : <Unlock className="h-3 w-3" />}
                <span className="hidden sm:inline">{locked ? t.unlockRoom : t.lockRoom}</span>
              </button>
              <button
                type="button"
                onClick={isMine ? onStopMine : onHostForceStop}
                className="inline-flex items-center gap-1 rounded-full bg-red-600 px-2.5 py-1 text-[10px] font-extrabold text-white shadow hover:bg-red-700"
              >
                <Square className="h-2.5 w-2.5 fill-current" />
                <span>{t.hostStop}</span>
              </button>
            </>
          ) : isMine ? (
            <button
              type="button"
              onClick={onStopMine}
              className="inline-flex items-center gap-1 rounded-full bg-red-600 px-2.5 py-1 text-[10px] font-extrabold text-white shadow hover:bg-red-700"
            >
              <Square className="h-2.5 w-2.5 fill-current" />
              <span>{t.stopShare}</span>
            </button>
          ) : null}

          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="grid h-7 w-7 place-items-center rounded-full bg-white/10 text-white/85 hover:bg-white/20"
            aria-label={expanded ? t.collapse : t.expand}
            title={expanded ? t.collapse : t.expand}
          >
            {expanded ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
          </button>
        </div>
      </div>

      {/* Main Viewport + Subtle Side Broadcast Tool Rail */}
      <div
        ref={viewportRef}
        className={`relative flex items-center justify-center overflow-hidden bg-[#031018] ${
          expanded ? 'flex-1 rounded-b-xl' : 'h-[245px] sm:h-[330px] lg:h-[380px]'
        } ${hasInteractiveBoard ? 'cursor-crosshair touch-none' : ''}`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
      >
        {hasInteractiveBoard ? (
          <div ref={localCanvasHostRef} className="h-full w-full flex items-center justify-center touch-none" />
        ) : (
          <>
            {activeVideoStream ? (
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                onLoadedData={() => setVideoReady(true)}
                onPlaying={() => setVideoReady(true)}
                className={`h-full w-full object-contain ${videoReady ? 'block' : 'hidden'}`}
              />
            ) : null}
            {!videoReady && fallbackDataUrl ? (
              <img
                src={fallbackDataUrl}
                alt={slideLabel || activeShare.title}
                className="h-full w-full object-contain"
              />
            ) : null}
            {!videoReady && !fallbackDataUrl ? (
              <div className="flex flex-col items-center gap-2 text-center px-4 text-white/65">
                <MonitorUp className="h-8 w-8 text-[#3EF2DF] animate-pulse" />
                <p className="text-xs font-bold">{slideLabel || activeShare.title}</p>
              </div>
            ) : null}
          </>
        )}

        {/* Inline Floating Text Input when Text Tool is tapped */}
        {hasInteractiveBoard && textDraftPos ? (
          <div
            onPointerDown={(e) => e.stopPropagation()}
            className="absolute inset-x-4 bottom-3 z-30 mx-auto flex max-w-md items-center gap-1.5 rounded-full border border-white/20 bg-[#041824]/90 px-3 py-1.5 backdrop-blur-md shadow-xl"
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

        {/* Subtle Minimalist Broadcast Side Rail ("أيقونات خافته جدا وصغيره") */}
        {hasInteractiveBoard ? (
          <div
            onPointerDown={(e) => e.stopPropagation()}
            className="absolute end-1.5 top-1/2 z-20 -translate-y-1/2 flex items-center gap-1.5"
          >
            {/* Compact Flyout Popover when user picks colors/sizes, shapes, or theme/layout */}
            {openFlyout === 'style' ? (
              <div className="flex flex-col gap-1.5 rounded-2xl border border-white/15 bg-[#03131D]/85 p-2 backdrop-blur-md shadow-2xl">
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      presenter.setTool('pen');
                      setOpenFlyout(null);
                    }}
                    className={`rounded-lg px-2 py-1 text-[10px] font-bold ${
                      presenter.tool === 'pen' ? 'bg-[#E5B94F] text-[#041B18]' : 'bg-white/10 text-white/80'
                    }`}
                  >
                    {t.toolPen}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      presenter.setTool('highlighter');
                      setOpenFlyout(null);
                    }}
                    className={`rounded-lg px-2 py-1 text-[10px] font-bold ${
                      presenter.tool === 'highlighter' ? 'bg-[#3EF2DF] text-[#041B18]' : 'bg-white/10 text-white/80'
                    }`}
                  >
                    {t.toolHighlighter}
                  </button>
                </div>
                <div className="flex items-center gap-1">
                  {BROADCAST_COLORS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => {
                        presenter.setPenColor(c);
                        if (presenter.tool === 'eraser' || presenter.tool === 'laser') {
                          presenter.setTool('pen');
                        }
                        setOpenFlyout(null);
                      }}
                      className={`h-4 w-4 rounded-full border transition ${
                        presenter.penColor === c ? 'scale-125 border-white ring-1 ring-white/70' : 'border-white/30'
                      }`}
                      style={{ backgroundColor: c }}
                      aria-label={c}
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
                        setOpenFlyout(null);
                      }}
                      className={`flex-1 rounded-lg py-0.5 text-[10px] font-extrabold ${
                        presenter.penSize === s.px ? 'bg-white text-[#041B18]' : 'bg-white/10 text-white/75'
                      }`}
                    >
                      {s.label}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}

            {openFlyout === 'shapes' ? (
              <div className="flex items-center gap-1 rounded-2xl border border-white/15 bg-[#03131D]/85 p-1.5 backdrop-blur-md shadow-2xl">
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
                    className={`grid h-7 w-7 place-items-center rounded-lg ${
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

            {openFlyout === 'theme' ? (
              <div className="flex flex-col gap-1.5 rounded-2xl border border-white/15 bg-[#03131D]/88 p-2 backdrop-blur-md shadow-2xl min-w-[140px]">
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
                    {(presenter.boardImages.length > 0 || presenter.boardVideo) ? (
                      <div className="flex gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            presenter.setMediaLayout('full');
                            setOpenFlyout(null);
                          }}
                          className={`flex-1 flex items-center justify-center gap-1 rounded-lg py-1 text-[9px] font-bold ${
                            presenter.mediaLayout === 'full' ? 'bg-[#3EF2DF] text-[#041B18]' : 'bg-white/10 text-white/80'
                          }`}
                        >
                          <Maximize className="h-2.5 w-2.5" /> {t.layoutFull}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            presenter.setMediaLayout('split');
                            setOpenFlyout(null);
                          }}
                          className={`flex-1 flex items-center justify-center gap-1 rounded-lg py-1 text-[9px] font-bold ${
                            presenter.mediaLayout === 'split' ? 'bg-[#3EF2DF] text-[#041B18]' : 'bg-white/10 text-white/80'
                          }`}
                        >
                          <Columns2 className="h-2.5 w-2.5" /> {t.layoutSplit}
                        </button>
                      </div>
                    ) : null}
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
                ) : (
                  <div className="flex items-center justify-between gap-1">
                    <button
                      type="button"
                      onClick={() => presenter.setZoom((z) => Math.max(0.7, Number((z - 0.15).toFixed(2))))}
                      className="grid h-6 w-6 place-items-center rounded-lg bg-white/10 text-white/80"
                    >
                      <ZoomOut className="h-3 w-3" />
                    </button>
                    <span className="text-[10px] font-bold text-white/80">{Math.round(presenter.zoom * 100)}%</span>
                    <button
                      type="button"
                      onClick={() => presenter.setZoom((z) => Math.min(2, Number((z + 0.15).toFixed(2))))}
                      className="grid h-6 w-6 place-items-center rounded-lg bg-white/10 text-white/80"
                    >
                      <ZoomIn className="h-3 w-3" />
                    </button>
                  </div>
                )}
              </div>
            ) : null}

            {/* Slim Translucent Broadcast Side Rail */}
            <div className="flex flex-col items-center gap-0.5 rounded-2xl border border-white/10 bg-[#03131D]/45 p-1 backdrop-blur-md opacity-60 transition-opacity hover:opacity-100 focus-within:opacity-100">
              <button
                type="button"
                title={t.toolPen}
                onClick={() => {
                  if (presenter.tool === 'pen' || presenter.tool === 'highlighter') {
                    setOpenFlyout((f) => (f === 'style' ? null : 'style'));
                  } else {
                    presenter.setTool('pen');
                    setOpenFlyout('style');
                  }
                }}
                className={`relative grid h-6 w-6 sm:h-7 sm:w-7 place-items-center rounded-lg transition ${
                  presenter.tool === 'pen' || presenter.tool === 'highlighter'
                    ? 'bg-white/20 text-white'
                    : 'text-white/65 hover:bg-white/10 hover:text-white'
                }`}
              >
                {presenter.tool === 'highlighter' ? (
                  <Highlighter className="h-3.5 w-3.5" />
                ) : (
                  <Pen className="h-3.5 w-3.5" />
                )}
                <span
                  className="absolute bottom-0.5 end-0.5 h-1.5 w-1.5 rounded-full border border-black/40"
                  style={{ backgroundColor: presenter.penColor }}
                />
              </button>

              <button
                type="button"
                title={t.toolShapes}
                onClick={() => setOpenFlyout((f) => (f === 'shapes' ? null : 'shapes'))}
                className={`grid h-6 w-6 sm:h-7 sm:w-7 place-items-center rounded-lg transition ${
                  presenter.tool === 'shape'
                    ? 'bg-white/20 text-[#3EF2DF]'
                    : 'text-white/65 hover:bg-white/10 hover:text-white'
                }`}
              >
                <ArrowUpRight className="h-3.5 w-3.5" />
              </button>

              <button
                type="button"
                title={t.toolText}
                onClick={() => {
                  presenter.setTool('text');
                  setOpenFlyout(null);
                }}
                className={`grid h-6 w-6 sm:h-7 sm:w-7 place-items-center rounded-lg transition ${
                  presenter.tool === 'text'
                    ? 'bg-white/20 text-[#F3CF68]'
                    : 'text-white/65 hover:bg-white/10 hover:text-white'
                }`}
              >
                <Type className="h-3.5 w-3.5" />
              </button>

              <button
                type="button"
                title={t.toolEraser}
                onClick={() => {
                  presenter.setTool('eraser');
                  setOpenFlyout(null);
                }}
                className={`grid h-6 w-6 sm:h-7 sm:w-7 place-items-center rounded-lg transition ${
                  presenter.tool === 'eraser'
                    ? 'bg-white/20 text-white'
                    : 'text-white/65 hover:bg-white/10 hover:text-white'
                }`}
              >
                <Eraser className="h-3.5 w-3.5" />
              </button>

              <button
                type="button"
                title={t.toolLaser}
                onClick={() => {
                  presenter.setTool('laser');
                  setOpenFlyout(null);
                }}
                className={`grid h-6 w-6 sm:h-7 sm:w-7 place-items-center rounded-lg transition ${
                  presenter.tool === 'laser'
                    ? 'bg-red-500/35 text-red-200'
                    : 'text-white/65 hover:bg-white/10 hover:text-white'
                }`}
              >
                <Sparkles className="h-3.5 w-3.5" />
              </button>

              <span className="my-0.5 h-px w-4 bg-white/10" />

              <button
                type="button"
                title={t.toolUndo}
                disabled={presenter.annotationsCount === 0}
                onClick={() => presenter.undoAnnotation()}
                className="grid h-6 w-6 sm:h-7 sm:w-7 place-items-center rounded-lg text-white/65 hover:bg-white/10 hover:text-white disabled:opacity-25"
              >
                <Undo2 className="h-3.5 w-3.5" />
              </button>

              <button
                type="button"
                title={t.toolClearBoard}
                disabled={presenter.annotationsCount === 0}
                onClick={() => presenter.clearInkBoard()}
                className="grid h-6 w-6 sm:h-7 sm:w-7 place-items-center rounded-lg text-white/65 hover:bg-red-500/25 hover:text-red-200 disabled:opacity-25"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>

              <span className="my-0.5 h-px w-4 bg-white/10" />

              <button
                type="button"
                title={t.toolAddImages}
                onClick={() => {
                  setOpenFlyout(null);
                  addImageInputRef.current?.click();
                }}
                className="grid h-6 w-6 sm:h-7 sm:w-7 place-items-center rounded-lg text-white/65 hover:bg-white/10 hover:text-[#F3CF68]"
              >
                <ImagePlus className="h-3.5 w-3.5" />
              </button>

              <button
                type="button"
                title={t.toolVideo}
                onClick={() => {
                  setOpenFlyout(null);
                  addVideoInputRef.current?.click();
                }}
                className={`grid h-6 w-6 sm:h-7 sm:w-7 place-items-center rounded-lg transition ${
                  presenter.boardVideo ? 'bg-[#3EF2DF]/20 text-[#3EF2DF]' : 'text-white/65 hover:bg-white/10 hover:text-[#3EF2DF]'
                }`}
              >
                <Film className="h-3.5 w-3.5" />
              </button>

              <button
                type="button"
                title={t.toolThemeEdit}
                onClick={() => setOpenFlyout((f) => (f === 'theme' ? null : 'theme'))}
                className="grid h-6 w-6 sm:h-7 sm:w-7 place-items-center rounded-lg text-white/65 hover:bg-white/10 hover:text-white"
              >
                <Palette className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        ) : null}

        {/* Minimalist Floating Multi-Image Switcher Chip (Bottom-Start) */}
        {hasInteractiveBoard && !presenter.boardVideo && presenter.boardImages.length > 0 ? (
          <div
            onPointerDown={(e) => e.stopPropagation()}
            className="absolute bottom-2 start-2 z-20 flex items-center gap-1 rounded-full border border-white/15 bg-[#03131D]/65 px-2 py-0.5 text-[10px] text-white/85 backdrop-blur-md"
          >
            {presenter.boardImages.length > 1 ? (
              <>
                <button
                  type="button"
                  disabled={presenter.activeImageIdx <= 0}
                  onClick={() => presenter.setActiveImageIdx((i) => Math.max(0, i - 1))}
                  className="grid h-5 w-5 place-items-center rounded-full hover:bg-white/10 disabled:opacity-30"
                >
                  <ChevronLeft className="h-3.5 w-3.5 rtl:rotate-180" />
                </button>
                <span className="font-bold text-[#F3CF68]">
                  {presenter.activeImageIdx + 1}/{presenter.boardImages.length}
                </span>
                <button
                  type="button"
                  disabled={presenter.activeImageIdx >= presenter.boardImages.length - 1}
                  onClick={() =>
                    presenter.setActiveImageIdx((i) => Math.min(presenter.boardImages.length - 1, i + 1))
                  }
                  className="grid h-5 w-5 place-items-center rounded-full hover:bg-white/10 disabled:opacity-30"
                >
                  <ChevronRight className="h-3.5 w-3.5 rtl:rotate-180" />
                </button>
              </>
            ) : (
              <span className="max-w-[90px] truncate px-1 text-[9px] font-semibold text-white/75">
                {presenter.boardImages[0].name}
              </span>
            )}
            <button
              type="button"
              title={presenter.mediaLayout === 'split' ? t.layoutFull : t.layoutSplit}
              onClick={() => presenter.setMediaLayout((l) => (l === 'split' ? 'full' : 'split'))}
              className="grid h-5 w-5 place-items-center rounded-full bg-white/10 text-[#3EF2DF] hover:bg-white/20"
            >
              {presenter.mediaLayout === 'split' ? <Maximize className="h-2.5 w-2.5" /> : <Columns2 className="h-2.5 w-2.5" />}
            </button>
            <button
              type="button"
              title={t.removeImg}
              onClick={() => presenter.removeActiveBoardImage()}
              className="grid h-5 w-5 place-items-center rounded-full text-red-300 hover:bg-red-500/20"
            >
              <X className="h-3 w-3" />
            </button>
          </div>
        ) : null}

        {/* Minimalist Floating Video Control Pill (Play/Pause, Seek, Full/Split Toggle) */}
        {hasInteractiveBoard && presenter.boardVideo ? (
          <div
            onPointerDown={(e) => e.stopPropagation()}
            className="absolute bottom-2 start-2 z-20 flex items-center gap-1.5 rounded-full border border-white/15 bg-[#03131D]/72 px-2.5 py-1 text-[10px] text-white backdrop-blur-md"
          >
            <button
              type="button"
              onClick={() => void presenter.toggleVideoPlay()}
              className="grid h-6 w-6 place-items-center rounded-full bg-[#3EF2DF] text-[#041B18]"
            >
              {presenter.videoPlaying ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
            </button>
            <button
              type="button"
              onClick={() => presenter.seekVideo(0)}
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
              onChange={(e) => presenter.seekVideo(Number(e.target.value))}
              className="w-16 sm:w-24 accent-[#3EF2DF] h-1"
            />
            <span className="text-[9px] font-bold text-white/75 tabular-nums">
              {formatVideoTime(presenter.videoTime)}
            </span>
            <button
              type="button"
              onClick={() => presenter.toggleVideoMute()}
              className="grid h-5 w-5 place-items-center rounded-full text-white/75 hover:bg-white/10"
            >
              {presenter.videoMuted ? <VolumeX className="h-3 w-3" /> : <Volume2 className="h-3 w-3" />}
            </button>
            <button
              type="button"
              title={presenter.mediaLayout === 'split' ? t.layoutFull : t.layoutSplit}
              onClick={() => presenter.setMediaLayout((l) => (l === 'split' ? 'full' : 'split'))}
              className="inline-flex items-center gap-1 rounded-full bg-white/10 px-2 py-0.5 text-[9px] font-bold text-[#F3CF68] hover:bg-white/20"
            >
              {presenter.mediaLayout === 'split' ? (
                <Maximize className="h-2.5 w-2.5" />
              ) : (
                <Columns2 className="h-2.5 w-2.5" />
              )}
              <span className="hidden sm:inline">
                {presenter.mediaLayout === 'split' ? t.layoutFull : t.layoutSplit}
              </span>
            </button>
            <button
              type="button"
              title={t.removeVid}
              onClick={() => presenter.disposeVideoOnly()}
              className="grid h-5 w-5 place-items-center rounded-full text-red-300 hover:bg-red-500/20"
            >
              <X className="h-3 w-3" />
            </button>
          </div>
        ) : null}

        {/* Minimalist Floating PDF / Text Page Switcher */}
        {hasInteractiveBoard && presenter.totalPages > 1 ? (
          <div
            onPointerDown={(e) => e.stopPropagation()}
            className="absolute bottom-2 start-2 z-20 flex items-center gap-1 rounded-full border border-white/15 bg-[#03131D]/65 px-2 py-0.5 text-[10px] text-white backdrop-blur-md"
          >
            <button
              type="button"
              disabled={presenter.page <= 1}
              onClick={() => presenter.setPage((p) => Math.max(1, p - 1))}
              className="grid h-5 w-5 place-items-center rounded-full text-white disabled:opacity-30"
              aria-label="Prev page"
            >
              <ChevronLeft className="h-3.5 w-3.5 rtl:rotate-180" />
            </button>
            <span className="px-1 font-extrabold text-[#F3CF68]">
              {presenter.page}/{presenter.totalPages}
            </span>
            <button
              type="button"
              disabled={presenter.page >= presenter.totalPages}
              onClick={() => presenter.setPage((p) => Math.min(presenter.totalPages, p + 1))}
              className="grid h-5 w-5 place-items-center rounded-full text-white disabled:opacity-30"
              aria-label="Next page"
            >
              <ChevronRight className="h-3.5 w-3.5 rtl:rotate-180" />
            </button>
          </div>
        ) : null}
      </div>
    </div>
  );
};

// ---------------------------------------------------------------------------
// Screen / Whiteboard / Multi-Image / Video / File Picker Sheet
// ---------------------------------------------------------------------------

export const ScreenSharePickerModal: React.FC<{
  lang: UILanguage;
  open: boolean;
  onClose: () => void;
  nativeSupported: boolean;
  startNativeShare: () => Promise<{ ok: boolean; reason?: string }>;
  presenter: ReturnType<typeof useLessonPresenter>;
  initialBoardMode?: boolean;
}> = ({ lang, open, onClose, nativeSupported, startNativeShare, presenter, initialBoardMode = false }) => {
  const t = T_SHARE[lang];
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);
  const [boardOpen, setBoardOpen] = useState(initialBoardMode);
  const [heading, setHeading] = useState('');
  const [body, setBody] = useState('');
  const [theme, setTheme] = useState<BoardTheme>('dark');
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

  const handleNative = async () => {
    setErrMsg('');
    const res = await startNativeShare();
    if (res.ok) {
      onClose();
    } else if (res.reason === 'unsupported') {
      setErrMsg(t.nativeUnsupported);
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
          accept="image/*,.pdf,application/pdf,.txt,.md"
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
            {/* Option 1: Broadcast Interactive Whiteboard */}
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

            {/* Option 2: Multi-Image / PDF / Text */}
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

            {/* Option 3: Video Player on Whiteboard */}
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

            {/* Option 4: Native Display Share */}
            <button
              type="button"
              onClick={() => void handleNative()}
              className={`flex w-full items-center gap-3 rounded-2xl border p-3 text-start transition ${
                nativeSupported
                  ? 'border-white/20 bg-white/5 hover:bg-white/12'
                  : 'border-white/10 bg-white/5 opacity-70'
              }`}
            >
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-white/10 text-white/85">
                <MonitorUp className="h-5 w-5" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-extrabold text-white">{t.nativeTitle}</span>
                <span className="block text-[11px] text-white/65">
                  {nativeSupported ? t.nativeSub : t.nativeUnsupported}
                </span>
              </span>
            </button>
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
