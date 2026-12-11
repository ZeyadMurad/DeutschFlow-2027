// DeutschFlow Live Community — Zoom-Style Screen Share Stage & Device File/Lesson Presenter.
//
// Supports:
// 1. Native display/window/tab capture via WebRTC (`getDisplayMedia`).
// 2. Device Image, Multi-Page PDF (`pdfjs-dist`), and `.txt` file slides rendered at 1280x720
//    and streamed simultaneously over WebRTC `canvas.captureStream(15)` + WS keyframes.
// 3. Instant Lesson Board (German + Arabic notes, dark/emerald/ivory themes) + interactive
//    red laser pointer & zoom controls — works reliably on Android Chrome tablets & phones.

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Edit3,
  FileText,
  Image as ImageIcon,
  Lock,
  Maximize2,
  Minimize2,
  MonitorUp,
  Presentation,
  Radio,
  Sparkles,
  Square,
  Unlock,
  Upload,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { ActiveScreenShare } from '../../services/liveAudioClient';
import type { ScreenFrameState } from '../../services/liveRoomContext';
import type { UILanguage } from '../../types/media';

const T_SHARE = {
  ar: {
    shareTitle: 'مشاركة الشاشة والملفات',
    shareSubtitle: 'اعرض شاشتك أو ملف درس أو صورة لجميع المشاركين في الغرفة',
    nativeTitle: 'مشاركة شاشة الجهاز / التبويب',
    nativeSub: 'بث حي لنافذة المتصفح أو تطبيق أو شاشة الجهاز كاملة',
    nativeUnsupported: 'متصفح هذا الجهاز لا يدعم بث شاشة النظام مباشرة — استخدم عرض ملف/صورة أو سبورة الدرس بالأسفل.',
    nativeDenied: 'تم إلغاء اختيار الشاشة أو رفض الإذن.',
    fileTitle: 'عرض صورة أو ملف PDF أو درس نصي',
    fileSub: 'اختر صورة من الاستوديو أو ملف PDF متعدد الصفحات للشرح مباشرة',
    boardTitle: 'سبورة شرح الدرس المباشرة',
    boardSub: 'اكتب جملاً ألمانية أو قواعد للشرح الفوري على المسرح',
    boardHeadingPlaceholder: 'عنوان الشرح (مثال: قواعد der / die / das)',
    boardBodyPlaceholder: 'اكتب الشرح أو الأمثلة هنا...\nDer Tisch = الطاولة\nDie Lampe = المصباح',
    boardStart: 'بدء العرض على الشاشة',
    boardUpdate: 'تحديث السبورة',
    themeDark: 'داكن',
    themeEmerald: 'زمردي',
    themeLight: 'ورقي فاتح',
    presentingYou: 'أنت تشارك الآن',
    presentingBy: 'مشاركة شاشة:',
    modeScreen: 'شاشة حية',
    modeFile: 'ملف / شرح',
    stopShare: 'إيقاف المشاركة',
    hostStop: 'إيقاف المشاركة',
    lockRoom: 'قفل المشاركة',
    unlockRoom: 'فتح المشاركة',
    lockedBadge: 'مقفلة من المضيف',
    expand: 'ملء الشاشة',
    collapse: 'تصغير',
    laser: 'مؤشر ليزر',
    laserHint: 'المس أو اسحب على الشاشة لتحريك مؤشر الليزر',
    editBoard: 'تعديل النص',
    switchFile: 'تغيير الملف',
    pageOf: 'صفحة',
    loadingFile: 'جاري تجهيز الملف للعرض…',
    fileErr: 'تعذر قراءة الملف — جرب صورة (PNG/JPG) أو ملف PDF صالح.',
    close: 'إغلاق',
  },
  en: {
    shareTitle: 'Share Screen & Files',
    shareSubtitle: 'Present your screen, a PDF/image, or a lesson board to everyone',
    nativeTitle: 'Share Device Screen / Tab',
    nativeSub: 'Live capture of a browser tab, app window, or entire screen',
    nativeUnsupported: 'This mobile browser does not support native display capture — use File/Image or Lesson Board below.',
    nativeDenied: 'Screen selection was cancelled or permission was denied.',
    fileTitle: 'Present Image, PDF or Text Lesson',
    fileSub: 'Pick a photo or multi-page PDF from your device to teach live',
    boardTitle: 'Live Lesson Whiteboard',
    boardSub: 'Type German examples or grammar notes and present live',
    boardHeadingPlaceholder: 'Slide title (e.g. der / die / das rules)',
    boardBodyPlaceholder: 'Write lesson notes or examples...\nDer Tisch = The table\nDie Lampe = The lamp',
    boardStart: 'Start Presenting',
    boardUpdate: 'Update Slide',
    themeDark: 'Dark',
    themeEmerald: 'Emerald',
    themeLight: 'Ivory',
    presentingYou: 'You are presenting',
    presentingBy: 'Presenting:',
    modeScreen: 'Live Screen',
    modeFile: 'Presentation',
    stopShare: 'Stop Sharing',
    hostStop: 'Stop Share',
    lockRoom: 'Lock Sharing',
    unlockRoom: 'Unlock Sharing',
    lockedBadge: 'Locked by Host',
    expand: 'Fullscreen',
    collapse: 'Collapse',
    laser: 'Laser',
    laserHint: 'Touch or drag across the slide to point',
    editBoard: 'Edit Slide',
    switchFile: 'Change File',
    pageOf: 'Page',
    loadingFile: 'Preparing file for presentation…',
    fileErr: 'Could not load this file — try an image or valid PDF.',
    close: 'Close',
  },
  de: {
    shareTitle: 'Bildschirm & Dateien teilen',
    shareSubtitle: 'Teile deinen Bildschirm, Bilder, PDFs oder eine Tafel mit dem Raum',
    nativeTitle: 'Bildschirm / Tab teilen',
    nativeSub: 'Live-Übertragung eines Browser-Tabs oder Fensters',
    nativeUnsupported: 'Dieser mobile Browser unterstützt keine native Bildschirmaufnahme — nutze Datei/Bild oder die Tafel unten.',
    nativeDenied: 'Bildschirmauswahl abgebrochen oder Berechtigung verweigert.',
    fileTitle: 'Bild, PDF oder Textdatei präsentieren',
    fileSub: 'Wähle ein Bild oder mehrseitiges PDF von deinem Gerät',
    boardTitle: 'Live-Unterrichtstafel',
    boardSub: 'Schreibe deutsche Beispiele oder Grammatik direkt auf die Bühne',
    boardHeadingPlaceholder: 'Folientitel (z. B. der / die / das)',
    boardBodyPlaceholder: 'Notizen oder Beispiele eingeben…',
    boardStart: 'Präsentation starten',
    boardUpdate: 'Aktualisieren',
    themeDark: 'Dunkel',
    themeEmerald: 'Smaragd',
    themeLight: 'Elfenbein',
    presentingYou: 'Du teilst gerade',
    presentingBy: 'Geteilt von:',
    modeScreen: 'Live-Bildschirm',
    modeFile: 'Präsentation',
    stopShare: 'Teilen beenden',
    hostStop: 'Beenden',
    lockRoom: 'Teilen sperren',
    unlockRoom: 'Entsperren',
    lockedBadge: 'Vom Gastgeber gesperrt',
    expand: 'Vollbild',
    collapse: 'Verkleinern',
    laser: 'Laserpointer',
    laserHint: 'Tippe oder ziehe zum Zeigen',
    editBoard: 'Bearbeiten',
    switchFile: 'Datei wechseln',
    pageOf: 'Seite',
    loadingFile: 'Datei wird vorbereitet…',
    fileErr: 'Datei konnte nicht geladen werden — bitte Bild oder PDF wählen.',
    close: 'Schließen',
  },
} as const;

export type PresentationSource =
  | {
      kind: 'image';
      title: string;
      bitmap: HTMLImageElement;
    }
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
      theme: 'dark' | 'emerald' | 'light';
    };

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
  const [laserEnabled, setLaserEnabled] = useState(true);
  const [laserPos, setLaserPos] = useState<{ x: number; y: number } | null>(null);
  const [loadingFile, setLoadingFile] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const baseCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const lastFrameSentRef = useRef(0);
  const laserPosRef = useRef<{ x: number; y: number } | null>(null);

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
    return { canvas: canvasRef.current, base: baseCanvasRef.current };
  }, []);

  const currentLabel = useCallback((src: PresentationSource | null, pg: number): string => {
    if (!src) return '';
    if (src.kind === 'pdf') return `${src.title} (${pg}/${src.numPages})`;
    if (src.kind === 'text') return `${src.title} (${pg}/${src.pages.length})`;
    return src.title;
  }, []);

  const flushComposite = useCallback(
    (forceSnapshot = false) => {
      const { canvas, base } = ensureCanvases();
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(base, 0, 0, canvas.width, canvas.height);

      const lp = laserPosRef.current;
      if (lp) {
        const lx = lp.x * canvas.width;
        const ly = lp.y * canvas.height;
        const grad = ctx.createRadialGradient(lx, ly, 2, lx, ly, 26);
        grad.addColorStop(0, 'rgba(255, 59, 48, 0.95)');
        grad.addColorStop(0.4, 'rgba(255, 59, 48, 0.45)');
        grad.addColorStop(1, 'rgba(255, 59, 48, 0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(lx, ly, 26, 0, Math.PI * 2);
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
      if (forceSnapshot || now - lastFrameSentRef.current >= 280) {
        lastFrameSentRef.current = now;
        try {
          const url = canvas.toDataURL('image/webp', 0.78);
          pushScreenFrame(url, currentLabel(source, page));
        } catch {
          // ignore
        }
      }
    },
    [ensureCanvases, pushScreenFrame, currentLabel, source, page]
  );

  // Redraw base slide whenever source / page / zoom changes
  useEffect(() => {
    if (!source) return;
    let cancelled = false;
    const renderBase = async () => {
      const { base } = ensureCanvases();
      const g = base.getContext('2d');
      if (!g) return;
      const W = base.width;
      const H = base.height;

      if (source.kind === 'image') {
        g.fillStyle = '#071C2B';
        g.fillRect(0, 0, W, H);
        const img = source.bitmap;
        const iw = img.naturalWidth || img.width || 1280;
        const ih = img.naturalHeight || img.height || 720;
        const fit = Math.min((W - 36) / iw, (H - 36) / ih) * zoom;
        const dw = iw * fit;
        const dh = ih * fit;
        g.drawImage(img, (W - dw) / 2, (H - dh) / 2, dw, dh);
      } else if (source.kind === 'pdf') {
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
        if (source.theme === 'light') {
          g.fillStyle = '#F8F6EF';
          g.fillRect(0, 0, W, H);
        } else if (source.theme === 'emerald') {
          const grad = g.createLinearGradient(0, 0, W, H);
          grad.addColorStop(0, '#064E42');
          grad.addColorStop(1, '#032F2A');
          g.fillStyle = grad;
          g.fillRect(0, 0, W, H);
        } else {
          const grad = g.createLinearGradient(0, 0, W, H);
          grad.addColorStop(0, '#071C2B');
          grad.addColorStop(1, '#041B18');
          g.fillStyle = grad;
          g.fillRect(0, 0, W, H);
        }

        // Subtle slide frame
        g.strokeStyle = source.theme === 'light' ? 'rgba(6,78,66,0.18)' : 'rgba(229,185,79,0.35)';
        g.lineWidth = 3;
        g.strokeRect(24, 24, W - 48, H - 48);

        // Brand tag
        g.fillStyle = source.theme === 'light' ? '#064E42' : '#E5B94F';
        g.font = 'bold 20px system-ui, -apple-system, sans-serif';
        g.fillText('DeutschFlow Live', 56, 68);

        // Heading
        g.fillStyle = source.theme === 'light' ? '#071C2B' : '#FFFFFF';
        g.font = '800 40px system-ui, -apple-system, sans-serif';
        g.fillText(source.heading || source.title, 56, 128, W - 112);

        // Divider
        g.fillStyle = source.theme === 'light' ? 'rgba(6,78,66,0.22)' : 'rgba(62,242,223,0.35)';
        g.fillRect(56, 148, 180, 4);

        // Body lines
        const fontSize = Math.round(30 * Math.min(1.4, Math.max(0.85, zoom)));
        g.font = `600 ${fontSize}px system-ui, -apple-system, sans-serif`;
        g.fillStyle = source.theme === 'light' ? '#17332E' : '#F2F7F6';
        const wrapped = wrapCanvasLines(g, source.body || '', W - 120);
        let y = 205;
        for (const ln of wrapped) {
          g.fillText(ln, 56, y, W - 112);
          y += fontSize * 1.48;
          if (y > H - 42) break;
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
  }, [source, page, zoom, ensureCanvases, flushComposite]);

  // Keep canvas stream alive + periodic WS keyframe sync for strict NAT peers
  useEffect(() => {
    if (!source) return;
    const timer = window.setInterval(() => {
      const now = Date.now();
      if (now - lastFrameSentRef.current >= 1600) {
        flushComposite(true);
      } else if (laserPosRef.current) {
        flushComposite(false);
      }
    }, 120);
    return () => window.clearInterval(timer);
  }, [source, flushComposite]);

  const beginPresentingSource = useCallback(
    async (src: PresentationSource, initialPage = 1): Promise<boolean> => {
      const { canvas } = ensureCanvases();
      setSource(src);
      setPage(initialPage);
      setZoom(1);
      laserPosRef.current = null;
      setLaserPos(null);

      // Keep same stream if already streaming canvas, otherwise start captureStream
      let stream = streamRef.current;
      if (!stream || stream.getVideoTracks().every((t) => t.readyState === 'ended')) {
        const cap =
          (canvas as HTMLCanvasElement & { captureStream?: (fps?: number) => MediaStream }).captureStream?.(15) ||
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
        streamRef.current = null;
        return false;
      }
      return true;
    },
    [ensureCanvases, startCustomScreenStream]
  );

  const openDeviceFile = useCallback(
    async (file: File): Promise<{ ok: boolean; error?: boolean }> => {
      setLoadingFile(true);
      try {
        const lower = file.name.toLowerCase();
        if (file.type.startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp)$/i.test(lower)) {
          const url = URL.createObjectURL(file);
          const img = new Image();
          await new Promise<void>((resolve, reject) => {
            img.onload = () => resolve();
            img.onerror = () => reject(new Error('img-load-fail'));
            img.src = url;
          });
          URL.revokeObjectURL(url);
          const ok = await beginPresentingSource({ kind: 'image', title: file.name, bitmap: img });
          return { ok, error: !ok };
        }

        if (file.type === 'application/pdf' || lower.endsWith('.pdf')) {
          const pdfjsLib = await import('pdfjs-dist');
          const workerMod = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
          pdfjsLib.GlobalWorkerOptions.workerSrc = workerMod.default;
          const bytes = new Uint8Array(await file.arrayBuffer());
          const doc = await pdfjsLib.getDocument({ data: bytes }).promise;
          const ok = await beginPresentingSource({
            kind: 'pdf',
            title: file.name,
            doc,
            numPages: doc.numPages || 1,
          });
          return { ok, error: !ok };
        }

        const txt = await file.text();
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
        const ok = await beginPresentingSource({ kind: 'text', title: file.name, pages });
        return { ok, error: !ok };
      } catch {
        return { ok: false, error: true };
      } finally {
        setLoadingFile(false);
      }
    },
    [beginPresentingSource, ensureCanvases]
  );

  const openLessonBoard = useCallback(
    async (cfg: { heading: string; body: string; theme: 'dark' | 'emerald' | 'light' }): Promise<boolean> => {
      return await beginPresentingSource({
        kind: 'board',
        title: cfg.heading.trim() || 'Lesson Board',
        heading: cfg.heading.trim() || 'DeutschFlow Lesson',
        body: cfg.body,
        theme: cfg.theme,
      });
    },
    [beginPresentingSource]
  );

  const updateLaser = useCallback(
    (pos: { x: number; y: number } | null) => {
      if (!laserEnabled && pos !== null) return;
      laserPosRef.current = pos;
      setLaserPos(pos);
      flushComposite(false);
    },
    [laserEnabled, flushComposite]
  );

  const clearPresenter = useCallback(() => {
    setSource(null);
    laserPosRef.current = null;
    setLaserPos(null);
    streamRef.current = null;
  }, []);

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
    laserEnabled,
    setLaserEnabled,
    laserPos,
    updateLaser,
    loadingFile,
    canvasElement: canvasRef.current,
    openDeviceFile,
    openLessonBoard,
    clearPresenter,
    stopPresenting,
  };
}

// ---------------------------------------------------------------------------
// Active Screen Share Stage (Viewer + Sharer + Host Controls)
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
  onSwitchFile: () => void;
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
  onSwitchFile,
}) => {
  const t = T_SHARE[lang];
  const [expanded, setExpanded] = useState(false);
  const [videoReady, setVideoReady] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const localCanvasHostRef = useRef<HTMLDivElement | null>(null);

  const activeVideoStream = isMine ? localStream : remoteStream;

  useEffect(() => {
    setVideoReady(false);
    const el = videoRef.current;
    if (!el || !activeVideoStream) return;
    if (el.srcObject !== activeVideoStream) {
      el.srcObject = activeVideoStream;
    }
    el.muted = true;
    void el.play().catch(() => undefined);
  }, [activeVideoStream]);

  // Pointer/touch laser mapping when presenter has interactive file/board active
  const handlePointer = (e: React.PointerEvent<HTMLDivElement>, active: boolean) => {
    if (!isMine || !presenter.source || !presenter.laserEnabled) return;
    if (!active) {
      presenter.updateLaser(null);
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const x = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const y = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    presenter.updateLaser({ x, y });
  };

  // Mirror live presenter canvas inside local view so sharer sees immediate feedback without video encode delay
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

  const slideLabel = frame?.label || activeShare.lastLabel || activeShare.title;
  const fallbackDataUrl = frame?.dataUrl || activeShare.lastFrame || '';

  const stageBody = (
    <div
      className={
        expanded
          ? 'fixed inset-0 z-[95] flex flex-col bg-[#03131D] text-white p-2 sm:p-4'
          : 'mx-3 mt-2 overflow-hidden rounded-2xl border border-[#3EF2DF]/35 bg-[#041621]/95 shadow-[0_14px_38px_rgba(0,0,0,0.45)]'
      }
    >
      {/* Top Bar: Presenter Badge + Host Force-Stop / Lock + Expand */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-[#06222E]/90 px-3 py-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#3EF2DF]/15 border border-[#3EF2DF]/40 px-2 py-0.5 text-[10px] font-extrabold text-[#3EF2DF]">
            <Radio className="h-3 w-3 animate-pulse" />
            {activeShare.mode === 'file' ? t.modeFile : t.modeScreen}
          </span>
          <p className="truncate text-xs font-extrabold text-white">
            {isMine ? t.presentingYou : `${t.presentingBy} ${activeShare.sharerName}`}
          </p>
          {slideLabel ? (
            <span className="hidden sm:inline-block max-w-[180px] truncate rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-semibold text-white/80">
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

      {/* Main Viewport */}
      <div
        className={`relative flex items-center justify-center overflow-hidden bg-[#031018] ${
          expanded ? 'flex-1 rounded-b-xl' : 'h-[230px] sm:h-[300px] lg:h-[340px]'
        }`}
        onPointerDown={(e) => handlePointer(e, true)}
        onPointerMove={(e) => {
          if (e.buttons > 0 || e.pointerType === 'touch') handlePointer(e, true);
        }}
        onPointerUp={(e) => handlePointer(e, false)}
        onPointerCancel={(e) => handlePointer(e, false)}
        onPointerLeave={(e) => handlePointer(e, false)}
      >
        {isMine && presenter.source ? (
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
      </div>

      {/* Sharer Presenter Toolbar for File / PDF / Lesson Board */}
      {isMine && presenter.source ? (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 bg-[#051B26] px-3 py-2 text-xs">
          <div className="flex items-center gap-1.5">
            {presenter.totalPages > 1 ? (
              <div className="flex items-center gap-1 rounded-full bg-white/10 px-2 py-0.5">
                <button
                  type="button"
                  disabled={presenter.page <= 1}
                  onClick={() => presenter.setPage((p) => Math.max(1, p - 1))}
                  className="grid h-6 w-6 place-items-center rounded-full text-white disabled:opacity-35"
                  aria-label="Prev page"
                >
                  <ChevronLeft className="h-4 w-4 rtl:rotate-180" />
                </button>
                <span className="px-1 text-[11px] font-extrabold text-[#F3CF68]">
                  {presenter.page} / {presenter.totalPages}
                </span>
                <button
                  type="button"
                  disabled={presenter.page >= presenter.totalPages}
                  onClick={() => presenter.setPage((p) => Math.min(presenter.totalPages, p + 1))}
                  className="grid h-6 w-6 place-items-center rounded-full text-white disabled:opacity-35"
                  aria-label="Next page"
                >
                  <ChevronRight className="h-4 w-4 rtl:rotate-180" />
                </button>
              </div>
            ) : null}

            <div className="flex items-center gap-1 rounded-full bg-white/10 px-1.5 py-0.5">
              <button
                type="button"
                onClick={() => presenter.setZoom((z) => Math.max(0.7, Number((z - 0.15).toFixed(2))))}
                className="grid h-6 w-6 place-items-center rounded-full text-white/85 hover:bg-white/10"
                aria-label="Zoom out"
              >
                <ZoomOut className="h-3.5 w-3.5" />
              </button>
              <span className="text-[10px] font-bold text-white/80">{Math.round(presenter.zoom * 100)}%</span>
              <button
                type="button"
                onClick={() => presenter.setZoom((z) => Math.min(2, Number((z + 0.15).toFixed(2))))}
                className="grid h-6 w-6 place-items-center rounded-full text-white/85 hover:bg-white/10"
                aria-label="Zoom in"
              >
                <ZoomIn className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => presenter.setLaserEnabled((v) => !v)}
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-extrabold transition ${
                presenter.laserEnabled
                  ? 'bg-red-500/25 text-red-200 border border-red-400/50'
                  : 'bg-white/10 text-white/70'
              }`}
            >
              <Sparkles className="h-3 w-3" /> {t.laser}
            </button>
            {presenter.source.kind === 'board' ? (
              <button
                type="button"
                onClick={onOpenBoardEditor}
                className="inline-flex items-center gap-1 rounded-full bg-[#E5B94F]/20 border border-[#E5B94F]/45 px-2.5 py-1 text-[10px] font-extrabold text-[#F3CF68]"
              >
                <Edit3 className="h-3 w-3" /> {t.editBoard}
              </button>
            ) : (
              <button
                type="button"
                onClick={onSwitchFile}
                className="inline-flex items-center gap-1 rounded-full bg-white/10 px-2.5 py-1 text-[10px] font-extrabold text-white/85 hover:bg-white/15"
              >
                <Upload className="h-3 w-3" /> {t.switchFile}
              </button>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );

  return stageBody;
};

// ---------------------------------------------------------------------------
// Screen / File / Whiteboard Picker Sheet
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
  const [boardOpen, setBoardOpen] = useState(initialBoardMode);
  const [heading, setHeading] = useState('');
  const [body, setBody] = useState('');
  const [theme, setTheme] = useState<'dark' | 'emerald' | 'light'>('emerald');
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

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setErrMsg('');
    const res = await presenter.openDeviceFile(file);
    if (res.ok) {
      onClose();
    } else {
      setErrMsg(t.fileErr);
    }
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
        className="w-full max-w-md rounded-t-[28px] sm:rounded-[28px] bg-gradient-to-b from-[#071C2B] via-[#042B27] to-[#062924] text-white p-5 pb-7 shadow-2xl border border-[#3EF2DF]/25 space-y-3.5"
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
          className="hidden"
          onChange={(e) => void handleFileChange(e)}
        />

        {errMsg ? (
          <div className="rounded-2xl border border-amber-400/50 bg-amber-950/75 px-3.5 py-2.5 text-xs font-semibold text-amber-200">
            {errMsg}
          </div>
        ) : null}

        {!boardOpen ? (
          <div className="space-y-2.5">
            {/* Option 1: Native Display Share */}
            <button
              type="button"
              onClick={() => void handleNative()}
              className={`flex w-full items-center gap-3 rounded-2xl border p-3.5 text-start transition ${
                nativeSupported
                  ? 'border-[#3EF2DF]/40 bg-[#064E42]/45 hover:bg-[#064E42]/70'
                  : 'border-white/10 bg-white/5 opacity-75'
              }`}
            >
              <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-[#3EF2DF]/15 text-[#3EF2DF]">
                <MonitorUp className="h-5 w-5" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-extrabold text-white">{t.nativeTitle}</span>
                <span className="block text-[11px] text-white/70">
                  {nativeSupported ? t.nativeSub : t.nativeUnsupported}
                </span>
              </span>
            </button>

            {/* Option 2: Device Image / PDF / Text */}
            <button
              type="button"
              disabled={presenter.loadingFile}
              onClick={() => fileInputRef.current?.click()}
              className="flex w-full items-center gap-3 rounded-2xl border border-[#E5B94F]/40 bg-[#E5B94F]/10 p-3.5 text-start transition hover:bg-[#E5B94F]/20 disabled:opacity-60"
            >
              <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-[#E5B94F]/20 text-[#F3CF68]">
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

            {/* Option 3: Lesson Board */}
            <button
              type="button"
              onClick={() => setBoardOpen(true)}
              className="flex w-full items-center gap-3 rounded-2xl border border-white/15 bg-white/8 p-3.5 text-start transition hover:bg-white/14"
            >
              <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-white/12 text-[#3EF2DF]">
                <Presentation className="h-5 w-5" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-extrabold text-white">{t.boardTitle}</span>
                <span className="block text-[11px] text-white/70">{t.boardSub}</span>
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
                ['emerald', t.themeEmerald],
                ['dark', t.themeDark],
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
