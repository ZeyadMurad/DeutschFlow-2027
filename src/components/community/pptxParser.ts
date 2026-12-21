// DeutschFlow Live Community — Client-side PowerPoint (.pptx) OpenXML Slide Parser & Canvas Renderer.
// Parses slides, theme palette, backgrounds, shapes, styled/bulleted text boxes, images,
// tables, speaker notes, and embedded slide narration audio using JSZip + DOMParser.

import JSZip from 'jszip';

export interface PptxTextRun {
  text: string;
  bold: boolean;
  italic: boolean;
  fontSizePt: number;
  color: string;
}

export interface PptxParagraph {
  align: 'left' | 'center' | 'right';
  bullet: string;
  runs: PptxTextRun[];
}

export interface PptxShapeElement {
  kind: 'shape';
  x: number;
  y: number;
  w: number;
  h: number;
  fill: string | null;
  stroke: string | null;
  strokeW: number;
  paragraphs: PptxParagraph[];
  isEllipse?: boolean;
}

export interface PptxImageElement {
  kind: 'image';
  x: number;
  y: number;
  w: number;
  h: number;
  img: HTMLImageElement;
}

export interface PptxTableElement {
  kind: 'table';
  x: number;
  y: number;
  w: number;
  h: number;
  rows: string[][];
}

export type PptxElement = PptxShapeElement | PptxImageElement | PptxTableElement;

export interface PptxSlide {
  index: number;
  bgColor: string;
  bgImage: HTMLImageElement | null;
  elements: PptxElement[];
  notes: string;
  audioUrl: string | null;
  audioName: string | null;
}

export interface ParsedPptxDeck {
  title: string;
  slides: PptxSlide[];
  blobUrls: string[];
}

const DEFAULT_THEME_COLORS: Record<string, string> = {
  dk1: '#111827',
  lt1: '#FFFFFF',
  dk2: '#1F2937',
  lt2: '#F3F4F6',
  accent1: '#064E42',
  accent2: '#E5B94F',
  accent3: '#3EF2DF',
  accent4: '#2563EB',
  accent5: '#D97706',
  accent6: '#10B981',
  tx1: '#111827',
  tx2: '#374151',
  bg1: '#FFFFFF',
  bg2: '#F3F4F6',
};

function normalizeZipPath(baseDir: string, relTarget: string): string {
  const clean = relTarget.replace(/\\/g, '/');
  if (clean.startsWith('/')) return clean.slice(1);
  const parts = (baseDir ? baseDir.split('/') : []).concat(clean.split('/'));
  const stack: string[] = [];
  for (const p of parts) {
    if (!p || p === '.') continue;
    if (p === '..') stack.pop();
    else stack.push(p);
  }
  return stack.join('/');
}

function directChildren(el: Element, localName: string): Element[] {
  const out: Element[] = [];
  for (let i = 0; i < el.children.length; i++) {
    const c = el.children[i];
    if (c.localName === localName) out.push(c);
  }
  return out;
}

function firstChild(el: Element, localName: string): Element | null {
  for (let i = 0; i < el.children.length; i++) {
    const c = el.children[i];
    if (c.localName === localName) return c;
  }
  return null;
}

function parseColorFromNode(
  fillParent: Element | null,
  themeColors: Record<string, string>
): string | null {
  if (!fillParent) return null;
  if (firstChild(fillParent, 'noFill')) return null;
  const solid = firstChild(fillParent, 'solidFill') || fillParent;
  const srgb = firstChild(solid, 'srgbClr');
  if (srgb) {
    const val = srgb.getAttribute('val');
    if (val && /^[0-9A-Fa-f]{6}$/.test(val)) return `#${val}`;
  }
  const scheme = firstChild(solid, 'schemeClr');
  if (scheme) {
    const val = scheme.getAttribute('val') || '';
    if (themeColors[val]) return themeColors[val];
  }
  return null;
}

function parseThemeColors(xmlText: string | null): Record<string, string> {
  const map = { ...DEFAULT_THEME_COLORS };
  if (!xmlText) return map;
  try {
    const doc = new DOMParser().parseFromString(xmlText, 'application/xml');
    const scheme = doc.getElementsByTagNameNS('*', 'clrScheme')[0];
    if (!scheme) return map;
    for (let i = 0; i < scheme.children.length; i++) {
      const ch = scheme.children[i];
      const key = ch.localName;
      const srgb = ch.getElementsByTagNameNS('*', 'srgbClr')[0];
      const sysClr = ch.getElementsByTagNameNS('*', 'sysClr')[0];
      const val = srgb?.getAttribute('val') || sysClr?.getAttribute('lastClr');
      if (val && /^[0-9A-Fa-f]{6}$/.test(val)) {
        map[key] = `#${val}`;
      }
    }
    map.tx1 = map.dk1;
    map.tx2 = map.dk2;
    map.bg1 = map.lt1;
    map.bg2 = map.lt2;
  } catch {
    // fallback to defaults
  }
  return map;
}

function parseRels(xmlText: string | null, baseDir: string): Record<string, { target: string; type: string }> {
  const out: Record<string, { target: string; type: string }> = {};
  if (!xmlText) return out;
  try {
    const doc = new DOMParser().parseFromString(xmlText, 'application/xml');
    const rels = doc.getElementsByTagNameNS('*', 'Relationship');
    for (let i = 0; i < rels.length; i++) {
      const r = rels[i];
      const id = r.getAttribute('Id') || '';
      const tgt = r.getAttribute('Target') || '';
      const typ = r.getAttribute('Type') || '';
      if (id && tgt) {
        out[id] = { target: normalizeZipPath(baseDir, tgt), type: typ };
      }
    }
  } catch {
    // ignore
  }
  return out;
}

function getZipFile(zip: JSZip, path: string): JSZip.JSZipObject | null {
  const exact = zip.file(path);
  if (exact) return exact;
  const clean = path.replace(/^\/+/, '').toLowerCase();
  const keys = Object.keys(zip.files);
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    if (!zip.files[k]?.dir && k.replace(/^\/+/, '').toLowerCase() === clean) {
      return zip.files[k];
    }
  }
  return null;
}

function getBlipEmbedId(blip: Element | null): string {
  if (!blip) return '';
  return (
    blip.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'embed') ||
    blip.getAttribute('r:embed') ||
    blip.getAttribute('embed') ||
    ''
  );
}

async function loadImageFromZip(
  zip: JSZip,
  path: string,
  cache: Map<string, HTMLImageElement>,
  blobUrls: string[]
): Promise<HTMLImageElement | null> {
  const cached = cache.get(path);
  if (cached) return cached;
  // Skip vector/legacy Office image formats that browsers cannot decode directly
  if (/\.(emf|wmf|tif|tiff|bin)$/i.test(path)) return null;
  const entry = getZipFile(zip, path);
  if (!entry) return null;
  try {
    const blob = await entry.async('blob');
    const url = URL.createObjectURL(blob);
    blobUrls.push(url);
    const img = new Image();
    img.decoding = 'async';
    await new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => reject(new Error('img-load-timeout')), 6000);
      img.onload = () => {
        window.clearTimeout(timer);
        resolve();
      };
      img.onerror = () => {
        window.clearTimeout(timer);
        reject(new Error('img-load-fail'));
      };
      img.src = url;
    });
    cache.set(path, img);
    return img;
  } catch {
    return null;
  }
}

function parseXfrm(
  spPr: Element | null,
  slideW: number,
  slideH: number,
  offsetScale = { ox: 0, oy: 0, sx: 1, sy: 1 }
): { x: number; y: number; w: number; h: number } | null {
  if (!spPr) return null;
  const xfrm = firstChild(spPr, 'xfrm');
  if (!xfrm) return null;
  const off = firstChild(xfrm, 'off');
  const ext = firstChild(xfrm, 'ext');
  if (!off || !ext) return null;
  const rawX = Number(off.getAttribute('x') || 0);
  const rawY = Number(off.getAttribute('y') || 0);
  const rawW = Number(ext.getAttribute('cx') || 0);
  const rawH = Number(ext.getAttribute('cy') || 0);
  if (!rawW || !rawH) return null;
  return {
    x: offsetScale.ox + (rawX / slideW) * offsetScale.sx,
    y: offsetScale.oy + (rawY / slideH) * offsetScale.sy,
    w: (rawW / slideW) * offsetScale.sx,
    h: (rawH / slideH) * offsetScale.sy,
  };
}

function parseTextBody(
  txBody: Element | null,
  themeColors: Record<string, string>,
  fallbackColor: string,
  isTitlePlaceholder: boolean
): PptxParagraph[] {
  if (!txBody) return [];
  const paragraphs: PptxParagraph[] = [];
  const pList = directChildren(txBody, 'p');
  for (const p of pList) {
    const pPr = firstChild(p, 'pPr');
    const algnAttr = pPr?.getAttribute('algn') || 'l';
    const align: 'left' | 'center' | 'right' =
      algnAttr === 'ctr' ? 'center' : algnAttr === 'r' ? 'right' : 'left';
    let bullet = '';
    if (pPr) {
      const buChar = firstChild(pPr, 'buChar');
      const buAuto = firstChild(pPr, 'buAutoNum');
      if (buChar) bullet = `${buChar.getAttribute('char') || '•'} `;
      else if (buAuto) bullet = '• ';
    }
    const defRPr = pPr ? firstChild(pPr, 'defRPr') : null;
    const defSz = Number(defRPr?.getAttribute('sz') || 0);
    const defBold = defRPr?.getAttribute('b') === '1';

    const runs: PptxTextRun[] = [];
    for (let i = 0; i < p.children.length; i++) {
      const ch = p.children[i];
      if (ch.localName === 'r' || ch.localName === 'fld') {
        const rPr = firstChild(ch, 'rPr');
        const tNode = firstChild(ch, 't');
        const text = tNode?.textContent || '';
        if (!text) continue;
        const szAttr = Number(rPr?.getAttribute('sz') || defSz || (isTitlePlaceholder ? 3400 : 1800));
        const fontSizePt = Math.max(10, Math.min(72, szAttr / 100));
        const bold = rPr?.getAttribute('b') === '1' || defBold || isTitlePlaceholder;
        const italic = rPr?.getAttribute('i') === '1';
        const color = parseColorFromNode(rPr, themeColors) || fallbackColor;
        runs.push({ text, bold, italic, fontSizePt, color });
      } else if (ch.localName === 'br') {
        runs.push({ text: '\n', bold: false, italic: false, fontSizePt: 18, color: fallbackColor });
      }
    }
    if (runs.length > 0) {
      paragraphs.push({ align, bullet, runs });
    }
  }
  return paragraphs;
}

export function collectOrderedSlidePaths(entryKeys: string[], relTargets: string[]): string[] {
  const entrySet = new Set(entryKeys);
  const lowerMap = new Map<string, string>();
  for (const k of entryKeys) lowerMap.set(k.toLowerCase(), k);

  const resolveKey = (target: string): string | null => {
    const clean = target.replace(/^\/+/, '');
    if (entrySet.has(clean)) return clean;
    const alt = clean.startsWith('ppt/') ? clean : `ppt/${clean}`;
    if (entrySet.has(alt)) return alt;
    return lowerMap.get(clean.toLowerCase()) || lowerMap.get(alt.toLowerCase()) || null;
  };

  const slidePaths: string[] = [];
  const seenPaths = new Set<string>();
  for (const target of relTargets) {
    const resolved = resolveKey(target);
    if (resolved && !seenPaths.has(resolved)) {
      seenPaths.add(resolved);
      slidePaths.push(resolved);
    }
  }

  const zipSlideFiles = entryKeys
    .filter((k) => /^ppt\/slides\/slide\d+\.xml$/i.test(k))
    .sort((a, b) => {
      const na = Number(a.match(/slide(\d+)/i)?.[1] || 0);
      const nb = Number(b.match(/slide(\d+)/i)?.[1] || 0);
      return na - nb;
    });

  if (slidePaths.length === 0) {
    slidePaths.push(...zipSlideFiles);
  } else if (zipSlideFiles.length > slidePaths.length) {
    for (const p of zipSlideFiles) {
      if (!seenPaths.has(p)) {
        seenPaths.add(p);
        slidePaths.push(p);
      }
    }
  }
  return slidePaths;
}

export async function parsePptxFile(file: File): Promise<ParsedPptxDeck> {
  const zip = await JSZip.loadAsync(await file.arrayBuffer());
  const blobUrls: string[] = [];
  const imageCache = new Map<string, HTMLImageElement>();

  const themeXml = (await getZipFile(zip, 'ppt/theme/theme1.xml')?.async('string')) || null;
  const themeColors = parseThemeColors(themeXml);

  const presXmlText = await getZipFile(zip, 'ppt/presentation.xml')?.async('string');
  if (!presXmlText) throw new Error('Invalid PPTX');
  const presDoc = new DOMParser().parseFromString(presXmlText, 'application/xml');

  const sldSz = presDoc.getElementsByTagNameNS('*', 'sldSz')[0];
  const slideW = Number(sldSz?.getAttribute('cx') || 12192000) || 12192000;
  const slideH = Number(sldSz?.getAttribute('cy') || 6858000) || 6858000;

  const presRelsText = (await getZipFile(zip, 'ppt/_rels/presentation.xml.rels')?.async('string')) || null;
  const presRels = parseRels(presRelsText, 'ppt');

  const sldIds = presDoc.getElementsByTagNameNS('*', 'sldId');
  const orderedRelTargets: string[] = [];
  for (let i = 0; i < sldIds.length; i++) {
    const el = sldIds[i];
    const rId =
      el.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id') ||
      el.getAttribute('r:id') ||
      el.getAttribute('id') ||
      '';
    const rel = presRels[rId];
    if (rel?.target) orderedRelTargets.push(rel.target);
  }
  const slidePaths = collectOrderedSlidePaths(
    Object.keys(zip.files).filter((k) => !zip.files[k]?.dir),
    orderedRelTargets
  );

  const slides: PptxSlide[] = [];

  for (let idx = 0; idx < slidePaths.length; idx++) {
    const spath = slidePaths[idx];
    const slideXmlText = await getZipFile(zip, spath)?.async('string');
    if (!slideXmlText) continue;
    const sDoc = new DOMParser().parseFromString(slideXmlText, 'application/xml');
    if (sDoc.getElementsByTagName('parsererror').length > 0) continue;
    const spathDir = spath.includes('/') ? spath.slice(0, spath.lastIndexOf('/')) : 'ppt/slides';
    const spathName = spath.includes('/') ? spath.slice(spath.lastIndexOf('/') + 1) : spath;
    const relsFile = `${spathDir}/_rels/${spathName}.rels`;
    const rels = parseRels((await getZipFile(zip, relsFile)?.async('string')) || null, spathDir);

    // Slide background
    let bgColor = '#FFFFFF';
    let bgImage: HTMLImageElement | null = null;
    const cSld = sDoc.getElementsByTagNameNS('*', 'cSld')[0];
    const bgNode = cSld ? firstChild(cSld, 'bg') : null;
    const bgPr = bgNode ? firstChild(bgNode, 'bgPr') : null;
    if (bgPr) {
      const parsedBg = parseColorFromNode(bgPr, themeColors);
      if (parsedBg) bgColor = parsedBg;
      const blipFill = firstChild(bgPr, 'blipFill');
      const blip = blipFill ? firstChild(blipFill, 'blip') : null;
      const embedId = getBlipEmbedId(blip);
      if (embedId && rels[embedId]) {
        bgImage = await loadImageFromZip(zip, rels[embedId].target, imageCache, blobUrls);
      }
    }

    // Embedded audio detection inside slide rels
    let audioUrl: string | null = null;
    let audioName: string | null = null;
    for (const rel of Object.values(rels)) {
      if (/\.(mp3|wav|m4a|ogg|aac|webm)$/i.test(rel.target)) {
        const audioEntry = getZipFile(zip, rel.target);
        if (audioEntry) {
          const blob = await audioEntry.async('blob');
          audioUrl = URL.createObjectURL(blob);
          blobUrls.push(audioUrl);
          audioName = rel.target.split('/').pop() || 'Audio';
          break;
        }
      }
    }

    // Speaker notes
    let notes = '';
    for (const rel of Object.values(rels)) {
      if (rel.type.includes('notesSlide') || /notesSlide\d+\.xml$/i.test(rel.target)) {
        const notesText = await getZipFile(zip, rel.target)?.async('string');
        if (notesText) {
          const nDoc = new DOMParser().parseFromString(notesText, 'application/xml');
          const tNodes = nDoc.getElementsByTagNameNS('*', 't');
          const chunks: string[] = [];
          for (let ti = 0; ti < tNodes.length; ti++) {
            const val = (tNodes[ti].textContent || '').trim();
            if (val && !/^\d+$/.test(val)) chunks.push(val);
          }
          notes = chunks.join(' ').trim();
        }
        break;
      }
    }

    const elements: PptxElement[] = [];
    const spTree = cSld ? firstChild(cSld, 'spTree') : null;

    const processTree = async (
      tree: Element | null,
      offsetScale = { ox: 0, oy: 0, sx: 1, sy: 1 }
    ) => {
      if (!tree) return;
      for (let i = 0; i < tree.children.length; i++) {
        const node = tree.children[i];
        if (node.localName === 'pic') {
          const spPr = firstChild(node, 'spPr');
          const box = parseXfrm(spPr, slideW, slideH, offsetScale);
          const blipFill = firstChild(node, 'blipFill');
          const blip = blipFill ? firstChild(blipFill, 'blip') : null;
          const embedId = getBlipEmbedId(blip);
          if (box && embedId && rels[embedId]) {
            const img = await loadImageFromZip(zip, rels[embedId].target, imageCache, blobUrls);
            if (img) {
              elements.push({ kind: 'image', ...box, img });
            }
          }
        } else if (node.localName === 'sp') {
          const nvSpPr = firstChild(node, 'nvSpPr');
          const nvPr = nvSpPr ? firstChild(nvSpPr, 'nvPr') : null;
          const ph = nvPr ? firstChild(nvPr, 'ph') : null;
          const phType = ph?.getAttribute('type') || '';
          const isTitle = phType === 'title' || phType === 'ctrTitle';

          const spPr = firstChild(node, 'spPr');
          let box = parseXfrm(spPr, slideW, slideH, offsetScale);
          if (!box && isTitle) {
            box = { x: 0.06, y: 0.06, w: 0.88, h: 0.16 };
          } else if (!box && ph) {
            box = { x: 0.06, y: 0.24, w: 0.88, h: 0.66 };
          }
          if (!box) continue;

          const fill = parseColorFromNode(spPr, themeColors);
          const ln = spPr ? firstChild(spPr, 'ln') : null;
          const stroke = parseColorFromNode(ln, themeColors);
          const strokeW = Math.max(1, Number(ln?.getAttribute('w') || 12700) / 12700);
          const prstGeom = spPr ? firstChild(spPr, 'prstGeom') : null;
          const isEllipse = prstGeom?.getAttribute('prst') === 'ellipse';

          const bgDark = bgColor.toLowerCase() !== '#ffffff' && bgColor.toLowerCase() !== '#f3f4f6';
          const fallbackTextColor = fill
            ? fill.toLowerCase() === '#ffffff' || fill.toLowerCase() === '#f3f4f6'
              ? '#111827'
              : '#FFFFFF'
            : bgDark
              ? '#FFFFFF'
              : themeColors.tx1 || '#111827';

          const txBody = firstChild(node, 'txBody');
          const paragraphs = parseTextBody(txBody, themeColors, fallbackTextColor, isTitle);
          if (fill || stroke || paragraphs.length > 0) {
            elements.push({
              kind: 'shape',
              ...box,
              fill,
              stroke,
              strokeW,
              paragraphs,
              isEllipse,
            });
          }
        } else if (node.localName === 'graphicFrame') {
          const xfrm = firstChild(node, 'xfrm');
          const off = xfrm ? firstChild(xfrm, 'off') : null;
          const ext = xfrm ? firstChild(xfrm, 'ext') : null;
          if (!off || !ext) continue;
          const box = {
            x: offsetScale.ox + (Number(off.getAttribute('x') || 0) / slideW) * offsetScale.sx,
            y: offsetScale.oy + (Number(off.getAttribute('y') || 0) / slideH) * offsetScale.sy,
            w: (Number(ext.getAttribute('cx') || 0) / slideW) * offsetScale.sx,
            h: (Number(ext.getAttribute('cy') || 0) / slideH) * offsetScale.sy,
          };
          const tbl = node.getElementsByTagNameNS('*', 'tbl')[0];
          if (tbl && box.w > 0 && box.h > 0) {
            const trs = directChildren(tbl, 'tr');
            const rows: string[][] = [];
            for (const tr of trs) {
              const tcs = directChildren(tr, 'tc');
              const rowCells: string[] = [];
              for (const tc of tcs) {
                const tNodes = tc.getElementsByTagNameNS('*', 't');
                const txt: string[] = [];
                for (let j = 0; j < tNodes.length; j++) txt.push(tNodes[j].textContent || '');
                rowCells.push(txt.join(' ').trim());
              }
              if (rowCells.length > 0) rows.push(rowCells);
            }
            if (rows.length > 0) {
              elements.push({ kind: 'table', ...box, rows });
            }
          }
        } else if (node.localName === 'grpSp') {
          await processTree(node, offsetScale);
        }
      }
    };

    await processTree(spTree);

    slides.push({
      index: idx + 1,
      bgColor,
      bgImage,
      elements,
      notes,
      audioUrl,
      audioName,
    });
  }

  if (slides.length === 0) throw new Error('No slides found');
  return { title: file.name, slides, blobUrls };
}

export function revokePptxDeck(deck: ParsedPptxDeck | null): void {
  if (!deck) return;
  for (const url of deck.blobUrls) {
    try {
      URL.revokeObjectURL(url);
    } catch {
      // ignore
    }
  }
}

export function renderPptxSlideToCanvas(
  g: CanvasRenderingContext2D,
  slide: PptxSlide,
  W: number,
  H: number
): void {
  g.fillStyle = slide.bgColor || '#FFFFFF';
  g.fillRect(0, 0, W, H);

  if (slide.bgImage) {
    g.drawImage(slide.bgImage, 0, 0, W, H);
  }

  for (const el of slide.elements) {
    const px = el.x * W;
    const py = el.y * H;
    const pw = el.w * W;
    const ph = el.h * H;

    if (el.kind === 'image') {
      g.save();
      g.drawImage(el.img, px, py, pw, ph);
      g.restore();
      continue;
    }

    if (el.kind === 'table') {
      const rCount = el.rows.length;
      const cCount = Math.max(...el.rows.map((r) => r.length), 1);
      const cellW = pw / cCount;
      const cellH = ph / rCount;
      g.save();
      el.rows.forEach((row, rIdx) => {
        row.forEach((cell, cIdx) => {
          const cx = px + cIdx * cellW;
          const cy = py + rIdx * cellH;
          g.fillStyle = rIdx === 0 ? '#064E42' : rIdx % 2 === 1 ? '#F8FAFC' : '#FFFFFF';
          g.fillRect(cx, cy, cellW, cellH);
          g.strokeStyle = '#CBD5E1';
          g.lineWidth = 1;
          g.strokeRect(cx, cy, cellW, cellH);
          g.fillStyle = rIdx === 0 ? '#FFFFFF' : '#0F172A';
          g.font = `${rIdx === 0 ? '700' : '500'} ${Math.max(13, Math.min(20, cellH * 0.42))}px system-ui, sans-serif`;
          g.textAlign = 'start';
          g.textBaseline = 'middle';
          g.fillText(cell, cx + 10, cy + cellH / 2, Math.max(20, cellW - 20));
        });
      });
      g.restore();
      continue;
    }

    if (el.kind === 'shape') {
      g.save();
      if (el.fill) {
        g.fillStyle = el.fill;
        if (el.isEllipse) {
          g.beginPath();
          g.ellipse(px + pw / 2, py + ph / 2, pw / 2, ph / 2, 0, 0, Math.PI * 2);
          g.fill();
        } else {
          g.fillRect(px, py, pw, ph);
        }
      }
      if (el.stroke) {
        g.strokeStyle = el.stroke;
        g.lineWidth = el.strokeW;
        if (el.isEllipse) {
          g.beginPath();
          g.ellipse(px + pw / 2, py + ph / 2, pw / 2, ph / 2, 0, 0, Math.PI * 2);
          g.stroke();
        } else {
          g.strokeRect(px, py, pw, ph);
        }
      }

      // Word-wrap & render paragraphs inside shape box
      let curY = py + 12;
      const padX = 12;
      const maxW = Math.max(40, pw - padX * 2);
      for (const para of el.paragraphs) {
        const leadRun = para.runs[0];
        if (!leadRun) continue;
        const fullText = `${para.bullet}${para.runs.map((r) => r.text).join('')}`;
        const fontPx = Math.max(15, Math.min(58, Math.round(leadRun.fontSizePt * (W / 720))));
        g.font = `${leadRun.italic ? 'italic ' : ''}${leadRun.bold ? '700' : '500'} ${fontPx}px system-ui, -apple-system, sans-serif`;
        g.fillStyle = leadRun.color || '#111827';
        g.textAlign = para.align;
        g.textBaseline = 'top';

        const words = fullText.split(/\s+/);
        let line = '';
        const wrapped: string[] = [];
        for (const w of words) {
          const test = line ? `${line} ${w}` : w;
          if (g.measureText(test).width <= maxW) {
            line = test;
          } else {
            if (line) wrapped.push(line);
            line = w;
          }
        }
        if (line) wrapped.push(line);

        for (const ln of wrapped) {
          if (curY + fontPx > py + ph + 14) break;
          const tx =
            para.align === 'center'
              ? px + pw / 2
              : para.align === 'right'
                ? px + pw - padX
                : px + padX;
          g.fillText(ln, tx, curY, maxW);
          curY += fontPx * 1.28;
        }
        curY += fontPx * 0.25;
      }
      g.restore();
    }
  }
}
