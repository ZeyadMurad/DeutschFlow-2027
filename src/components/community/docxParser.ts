// Lightweight browser-side DOCX (Word .docx) parser & crisp high-DPI canvas renderer.
// Uses the already-installed jszip package and native DOMParser — zero extra dependencies.

import JSZip from 'jszip';

export interface DocxBlock {
  kind: 'heading1' | 'heading2' | 'heading3' | 'paragraph' | 'bullet' | 'table';
  text: string;
  rows?: string[][];
  isRtl?: boolean;
}

export interface DocxPage {
  pageNumber: number;
  title: string;
  blocks: DocxBlock[];
}

export interface ParsedDocxDocument {
  title: string;
  pages: DocxPage[];
}

const RTL_REGEX = /[\u0591-\u07FF\uFB1D-\uFDFD\uFE70-\uFEFC]/;

function hasRtlText(s: string): boolean {
  return RTL_REGEX.test(s);
}

function extractTextFromElement(el: Element): string {
  const parts: string[] = [];
  const walk = (node: Node) => {
    if (node.nodeType === 1) {
      const e = node as Element;
      const local = e.localName || e.tagName.split(':').pop() || '';
      if (local === 't') {
        parts.push(e.textContent || '');
        return;
      }
      if (local === 'tab') {
        parts.push('    ');
        return;
      }
      if (local === 'br' || local === 'cr') {
        parts.push('\n');
        return;
      }
    }
    for (let i = 0; i < node.childNodes.length; i++) {
      walk(node.childNodes[i]);
    }
  };
  walk(el);
  return parts.join('').replace(/\u00a0/g, ' ').trim();
}

function detectParagraphKind(pEl: Element): DocxBlock['kind'] {
  const pPr = Array.from(pEl.children).find(
    (c) => (c.localName || c.tagName.split(':').pop()) === 'pPr'
  );
  if (!pPr) return 'paragraph';

  let styleVal = '';
  let hasNumPr = false;
  for (const ch of Array.from(pPr.children)) {
    const ln = ch.localName || ch.tagName.split(':').pop() || '';
    if (ln === 'pStyle') {
      styleVal =
        ch.getAttribute('w:val') || ch.getAttribute('val') || '';
    } else if (ln === 'numPr') {
      hasNumPr = true;
    }
  }
  const lower = styleVal.toLowerCase();
  if (lower.includes('title') || lower === 'heading1' || lower === 'berschrift1' || lower === 'h1') {
    return 'heading1';
  }
  if (lower.includes('subtitle') || lower === 'heading2' || lower === 'berschrift2' || lower === 'h2') {
    return 'heading2';
  }
  if (lower.startsWith('heading') || lower.includes('berschrift') || lower === 'h3') {
    return 'heading3';
  }
  if (hasNumPr || lower.includes('list') || lower.includes('bullet')) {
    return 'bullet';
  }
  return 'paragraph';
}

function estimateBlockUnits(block: DocxBlock): number {
  if (block.kind === 'table' && block.rows) {
    return Math.max(3, block.rows.length * 1.4 + 1);
  }
  const charsPerLine = block.kind === 'heading1' ? 46 : block.kind === 'heading2' ? 58 : 88;
  const lines = block.text
    .split(/\r?\n/)
    .reduce((acc, ln) => acc + Math.max(1, Math.ceil(ln.length / charsPerLine)), 0);
  const weight =
    block.kind === 'heading1'
      ? 2.1
      : block.kind === 'heading2'
        ? 1.65
        : block.kind === 'heading3'
          ? 1.35
          : 1;
  return lines * weight + 0.55;
}

export async function parseDocxFile(file: File): Promise<ParsedDocxDocument> {
  const buf = await file.arrayBuffer();
  const zip = await JSZip.loadAsync(buf);
  const docEntry = zip.file('word/document.xml');
  if (!docEntry) {
    throw new Error('docx-missing-document-xml');
  }
  const xmlText = await docEntry.async('text');
  const parser = new DOMParser();
  const xmlDoc = parser.parseFromString(xmlText, 'application/xml');
  const parserErr = xmlDoc.getElementsByTagName('parsererror')[0];
  if (parserErr) {
    throw new Error('docx-invalid-xml');
  }

  const bodyEl =
    Array.from(xmlDoc.getElementsByTagName('*')).find(
      (el) => (el.localName || el.tagName.split(':').pop()) === 'body'
    ) || xmlDoc.documentElement;

  const blocks: DocxBlock[] = [];
  for (const child of Array.from(bodyEl.children)) {
    const ln = child.localName || child.tagName.split(':').pop() || '';
    if (ln === 'p') {
      const text = extractTextFromElement(child);
      if (!text) continue;
      blocks.push({
        kind: detectParagraphKind(child),
        text,
        isRtl: hasRtlText(text),
      });
    } else if (ln === 'tbl') {
      const rows: string[][] = [];
      for (const tr of Array.from(child.children)) {
        const trLn = tr.localName || tr.tagName.split(':').pop() || '';
        if (trLn !== 'tr') continue;
        const cells: string[] = [];
        for (const tc of Array.from(tr.children)) {
          const tcLn = tc.localName || tc.tagName.split(':').pop() || '';
          if (tcLn !== 'tc') continue;
          const cellText = Array.from(tc.children)
            .filter((c) => (c.localName || c.tagName.split(':').pop()) === 'p')
            .map(extractTextFromElement)
            .filter(Boolean)
            .join(' ');
          cells.push(cellText);
        }
        if (cells.some((c) => c.length > 0)) {
          rows.push(cells);
        }
      }
      if (rows.length > 0) {
        const joined = rows.map((r) => r.join(' ')).join(' ');
        blocks.push({
          kind: 'table',
          text: joined,
          rows,
          isRtl: hasRtlText(joined),
        });
      }
    }
  }

  if (blocks.length === 0) {
    blocks.push({ kind: 'paragraph', text: file.name, isRtl: hasRtlText(file.name) });
  }

  // Paginate cleanly into balanced A4-like reading pages (~28 line units per page)
  const MAX_UNITS_PER_PAGE = 26;
  const pages: DocxPage[] = [];
  let bucket: DocxBlock[] = [];
  let units = 0;

  for (const blk of blocks) {
    const u = estimateBlockUnits(blk);
    if (bucket.length > 0 && units + u > MAX_UNITS_PER_PAGE) {
      const firstHeading = bucket.find((b) => b.kind.startsWith('heading'))?.text || bucket[0].text;
      pages.push({
        pageNumber: pages.length + 1,
        title: firstHeading.slice(0, 60),
        blocks: bucket,
      });
      bucket = [];
      units = 0;
    }
    bucket.push(blk);
    units += u;
  }
  if (bucket.length > 0) {
    const firstHeading = bucket.find((b) => b.kind.startsWith('heading'))?.text || bucket[0].text;
    pages.push({
      pageNumber: pages.length + 1,
      title: firstHeading.slice(0, 60),
      blocks: bucket,
    });
  }

  return {
    title: file.name,
    pages,
  };
}

function wrapTextLines(ctx: CanvasRenderingContext2D, text: string, maxW: number): string[] {
  const out: string[] = [];
  for (const para of text.split(/\r?\n/)) {
    const clean = para.trim();
    if (!clean) {
      out.push('');
      continue;
    }
    const words = clean.split(/\s+/);
    let line = '';
    for (const w of words) {
      const next = line ? `${line} ${w}` : w;
      if (ctx.measureText(next).width <= maxW) {
        line = next;
      } else {
        if (line) out.push(line);
        line = w;
      }
    }
    if (line) out.push(line);
  }
  return out;
}

/** Render a crisp white academic Word page onto a canvas at high resolution. */
export function renderDocxPageToCanvas(
  ctx: CanvasRenderingContext2D,
  docTitle: string,
  page: DocxPage,
  totalPages: number,
  W: number,
  H: number
) {
  const s = W / 1280;
  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  // Crisp paper background
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, W, H);

  // Subtle top accent bar
  ctx.fillStyle = '#064E42';
  ctx.fillRect(0, 0, W, 6 * s);

  const padX = 76 * s;
  const maxW = W - padX * 2;
  let y = 52 * s;

  // Quiet running header
  ctx.font = `600 ${Math.round(15 * s)}px system-ui, -apple-system, sans-serif`;
  ctx.fillStyle = '#64748B';
  ctx.direction = hasRtlText(docTitle) ? 'rtl' : 'ltr';
  ctx.textAlign = hasRtlText(docTitle) ? 'right' : 'left';
  ctx.fillText(docTitle, hasRtlText(docTitle) ? W - padX : padX, y, maxW - 90 * s);

  ctx.direction = 'ltr';
  ctx.textAlign = 'right';
  ctx.fillText(`${page.pageNumber} / ${totalPages}`, W - padX, y);
  y += 14 * s;

  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = Math.max(1, 1.5 * s);
  ctx.beginPath();
  ctx.moveTo(padX, y);
  ctx.lineTo(W - padX, y);
  ctx.stroke();
  y += 38 * s;

  for (const blk of page.blocks) {
    if (y > H - 56 * s) break;
    const isRtl = Boolean(blk.isRtl);
    ctx.direction = isRtl ? 'rtl' : 'ltr';
    ctx.textAlign = isRtl ? 'right' : 'left';
    const anchorX = isRtl ? W - padX : padX;

    if (blk.kind === 'table' && blk.rows && blk.rows.length > 0) {
      const colCount = Math.max(...blk.rows.map((r) => r.length), 1);
      const colW = maxW / colCount;
      const cellPadX = 10 * s;
      const cellFontPx = Math.round(18 * s);
      ctx.font = `500 ${cellFontPx}px system-ui, -apple-system, sans-serif`;

      for (let ri = 0; ri < blk.rows.length; ri++) {
        const row = blk.rows[ri];
        const cellLines = row.map((cell) => wrapTextLines(ctx, cell || ' ', colW - cellPadX * 2));
        const maxLines = Math.max(...cellLines.map((l) => l.length), 1);
        const rowH = Math.max(36 * s, maxLines * (cellFontPx * 1.35) + 16 * s);
        if (y + rowH > H - 46 * s) break;

        ctx.fillStyle = ri === 0 ? '#EFF6F5' : ri % 2 === 0 ? '#F8FAFC' : '#FFFFFF';
        ctx.fillRect(padX, y, maxW, rowH);
        ctx.strokeStyle = '#CBD5E1';
        ctx.lineWidth = Math.max(1, 1 * s);
        ctx.strokeRect(padX, y, maxW, rowH);

        for (let ci = 0; ci < colCount; ci++) {
          const cx = isRtl ? padX + maxW - (ci + 1) * colW : padX + ci * colW;
          if (ci > 0) {
            ctx.beginPath();
            ctx.moveTo(cx, y);
            ctx.lineTo(cx, y + rowH);
            ctx.stroke();
          }
          ctx.fillStyle = ri === 0 ? '#064E42' : '#0F172A';
          ctx.font = `${ri === 0 ? '700' : '500'} ${cellFontPx}px system-ui, -apple-system, sans-serif`;
          const lines = cellLines[ci] || [];
          let ly = y + cellFontPx + 8 * s;
          for (const ln of lines) {
            ctx.fillText(ln, isRtl ? cx + colW - cellPadX : cx + cellPadX, ly, colW - cellPadX * 2);
            ly += cellFontPx * 1.32;
          }
        }
        y += rowH;
      }
      y += 18 * s;
      continue;
    }

    let fontPx = 22 * s;
    let weight = '400';
    let color = '#1E293B';
    let gapAfter = 14 * s;
    let indent = 0;
    let drawText = blk.text;

    if (blk.kind === 'heading1') {
      fontPx = 36 * s;
      weight = '800';
      color = '#071C2B';
      gapAfter = 22 * s;
    } else if (blk.kind === 'heading2') {
      fontPx = 28 * s;
      weight = '700';
      color = '#064E42';
      gapAfter = 16 * s;
    } else if (blk.kind === 'heading3') {
      fontPx = 24 * s;
      weight = '700';
      color = '#0F172A';
      gapAfter = 12 * s;
    } else if (blk.kind === 'bullet') {
      indent = 24 * s;
      drawText = `• ${blk.text}`;
      gapAfter = 10 * s;
    }

    ctx.font = `${weight} ${Math.round(fontPx)}px system-ui, -apple-system, sans-serif`;
    ctx.fillStyle = color;
    const lines = wrapTextLines(ctx, drawText, maxW - indent);
    const lineH = fontPx * 1.42;
    for (const ln of lines) {
      if (y > H - 46 * s) break;
      ctx.fillText(ln, isRtl ? anchorX - indent : anchorX + indent, y);
      y += lineH;
    }
    if (blk.kind === 'heading1') {
      ctx.fillStyle = '#0D9488';
      const barW = Math.min(180 * s, maxW * 0.25);
      ctx.fillRect(isRtl ? W - padX - barW : padX, y - lineH * 0.45, barW, 4 * s);
    }
    y += gapAfter;
  }

  ctx.restore();
}
