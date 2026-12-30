import zlib from 'node:zlib';
import { extractPdfText } from './ai.js';

const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const PPTX_MIME = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const TEXT_MIMES = new Set(['text/plain', 'text/markdown', 'text/csv']);

// Zip-bomb safeguards when decompressing XML parts inside Office archives.
const MAX_ENTRY_BYTES = 10 * 1024 * 1024;
const MAX_TOTAL_BYTES = 25 * 1024 * 1024;
const MIN_RICH_PDF_CHARS = 50;

export function decodeXmlEntities(str = '') {
  return str
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&amp;/g, '&');
}

function cleanWhitespace(text = '') {
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function decodeTextBuffer(buffer) {
  if (!buffer || buffer.length === 0) return '';
  try {
    if (buffer.length >= 2 && buffer[0] === 0xff && buffer[1] === 0xfe) {
      return cleanWhitespace(new TextDecoder('utf-16le', { fatal: true }).decode(buffer.subarray(2)));
    }
    if (buffer.length >= 2 && buffer[0] === 0xfe && buffer[1] === 0xff) {
      return cleanWhitespace(new TextDecoder('utf-16be', { fatal: true }).decode(buffer.subarray(2)));
    }
    const slice =
      buffer.length >= 3 && buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf
        ? buffer.subarray(3)
        : buffer;
    return cleanWhitespace(new TextDecoder('utf-8', { fatal: true }).decode(slice));
  } catch {
    return '';
  }
}

function findEocd(buf) {
  const minPos = Math.max(0, buf.length - 65557);
  for (let i = buf.length - 22; i >= minPos; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) return i;
  }
  return -1;
}

function inflateSlice(slice, method, budget) {
  if (method === 0) {
    if (slice.length > budget) throw new Error('ZIP entry exceeds size limit');
    return slice;
  }
  if (method === 8) {
    return zlib.inflateRawSync(slice, { maxOutputLength: budget });
  }
  throw new Error(`Unsupported ZIP compression method ${method}`);
}

// Reads matching UTF-8 XML entries from a ZIP archive using Central Directory metadata
// (with a Local-File-Header fallback for minimal synthetic archives).
export function readZipXmlEntries(buffer, wantEntry) {
  const entries = new Map();
  if (!buffer || buffer.length < 30) return entries;

  let totalBytes = 0;
  const eocd = findEocd(buffer);

  if (eocd >= 0) {
    const count = buffer.readUInt16LE(eocd + 10);
    let pos = buffer.readUInt32LE(eocd + 16);

    for (let i = 0; i < count && pos + 46 <= buffer.length; i++) {
      if (buffer.readUInt32LE(pos) !== 0x02014b50) break;
      const method = buffer.readUInt16LE(pos + 10);
      const compSize = buffer.readUInt32LE(pos + 20);
      const uncompSize = buffer.readUInt32LE(pos + 24);
      const nameLen = buffer.readUInt16LE(pos + 28);
      const extraLen = buffer.readUInt16LE(pos + 30);
      const commentLen = buffer.readUInt16LE(pos + 32);
      const localOffset = buffer.readUInt32LE(pos + 42);
      const name = buffer.subarray(pos + 46, pos + 46 + nameLen).toString('utf8');
      pos += 46 + nameLen + extraLen + commentLen;

      if (!wantEntry(name)) continue;
      if (uncompSize > MAX_ENTRY_BYTES || totalBytes + uncompSize > MAX_TOTAL_BYTES) {
        throw new Error('Archive exceeds maximum uncompressed XML size');
      }
      if (localOffset + 30 > buffer.length || buffer.readUInt32LE(localOffset) !== 0x04034b50) continue;

      const localNameLen = buffer.readUInt16LE(localOffset + 26);
      const localExtraLen = buffer.readUInt16LE(localOffset + 28);
      const dataStart = localOffset + 30 + localNameLen + localExtraLen;
      const dataEnd = dataStart + compSize;
      if (dataEnd > buffer.length) continue;

      const budget = Math.min(MAX_ENTRY_BYTES, MAX_TOTAL_BYTES - totalBytes);
      const raw = inflateSlice(buffer.subarray(dataStart, dataEnd), method, budget);
      totalBytes += raw.length;
      entries.set(name, raw.toString('utf8'));
    }
    return entries;
  }

  // Fallback: walk sequential local headers when no central directory is present.
  let pos = 0;
  while (pos + 30 <= buffer.length && buffer.readUInt32LE(pos) === 0x04034b50) {
    const flag = buffer.readUInt16LE(pos + 6);
    if (flag & 0x08) break; // data-descriptor streams require a central directory
    const method = buffer.readUInt16LE(pos + 8);
    const compSize = buffer.readUInt32LE(pos + 18);
    const nameLen = buffer.readUInt16LE(pos + 26);
    const extraLen = buffer.readUInt16LE(pos + 28);
    const name = buffer.subarray(pos + 30, pos + 30 + nameLen).toString('utf8');
    const dataStart = pos + 30 + nameLen + extraLen;
    const dataEnd = dataStart + compSize;
    if (dataEnd > buffer.length) break;

    if (wantEntry(name)) {
      const budget = Math.min(MAX_ENTRY_BYTES, MAX_TOTAL_BYTES - totalBytes);
      const raw = inflateSlice(buffer.subarray(dataStart, dataEnd), method, budget);
      totalBytes += raw.length;
      entries.set(name, raw.toString('utf8'));
    }
    pos = dataEnd;
  }
  return entries;
}

export function extractDocxText(buffer) {
  try {
    const entries = readZipXmlEntries(
      buffer,
      (name) => name === 'word/document.xml' || name === 'word/footnotes.xml' || name === 'word/endnotes.xml',
    );
    const order = ['word/document.xml', 'word/footnotes.xml', 'word/endnotes.xml'];
    const parts = [];

    for (const key of order) {
      const xml = entries.get(key);
      if (!xml) continue;
      const out = [];
      const tokenRe = /<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:tab\b[^>]*\/?>|<\/w:tc>|<w:(?:br|cr)\b[^>]*\/?>|<\/w:(?:p|tr)>/g;
      for (const m of xml.matchAll(tokenRe)) {
        if (m[1] !== undefined) out.push(decodeXmlEntities(m[1]));
        else if (m[0].startsWith('<w:tab') || m[0] === '</w:tc>') out.push('\t');
        else out.push('\n');
      }
      const cleaned = cleanWhitespace(out.join(''));
      if (cleaned) parts.push(cleaned);
    }
    return parts.join('\n\n');
  } catch (err) {
    console.error('DOCX extraction failed:', err.message);
    return '';
  }
}

function numericOrder(a, b) {
  const na = Number(a.match(/(\d+)\.xml$/)?.[1] ?? 0);
  const nb = Number(b.match(/(\d+)\.xml$/)?.[1] ?? 0);
  return na - nb;
}

export function extractPptxText(buffer) {
  try {
    const entries = readZipXmlEntries(
      buffer,
      (name) => /^ppt\/(?:slides\/slide\d+|notesSlides\/notesSlide\d+)\.xml$/.test(name),
    );
    const slides = [...entries.keys()].filter((k) => k.startsWith('ppt/slides/')).sort(numericOrder);
    const notes = [...entries.keys()].filter((k) => k.startsWith('ppt/notesSlides/')).sort(numericOrder);

    const parseDrawingXml = (xml) => {
      const out = [];
      const tokenRe = /<a:t(?:\s[^>]*)?>([\s\S]*?)<\/a:t>|<a:br\b[^>]*\/?>|<\/a:(?:p|tr)>|<\/a:tc>/g;
      for (const m of xml.matchAll(tokenRe)) {
        if (m[1] !== undefined) out.push(decodeXmlEntities(m[1]));
        else if (m[0] === '</a:tc>') out.push('\t');
        else out.push('\n');
      }
      return cleanWhitespace(out.join(''));
    };

    const blocks = [];
    for (const key of [...slides, ...notes]) {
      const text = parseDrawingXml(entries.get(key));
      if (text) blocks.push(text);
    }
    return blocks.join('\n\n');
  } catch (err) {
    console.error('PPTX extraction failed:', err.message);
    return '';
  }
}

export function extractXlsxText(buffer) {
  try {
    const entries = readZipXmlEntries(
      buffer,
      (name) => name === 'xl/sharedStrings.xml' || /^xl\/worksheets\/sheet\d+\.xml$/.test(name),
    );

    const shared = [];
    const sharedXml = entries.get('xl/sharedStrings.xml');
    if (sharedXml) {
      for (const si of sharedXml.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)) {
        const runs = [];
        for (const t of si[1].matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)) {
          runs.push(decodeXmlEntities(t[1]));
        }
        shared.push(runs.join(''));
      }
    }

    const sheets = [...entries.keys()].filter((k) => k.startsWith('xl/worksheets/')).sort(numericOrder);
    const blocks = [];

    for (const key of sheets) {
      const xml = entries.get(key);
      const rows = [];
      for (const row of xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
        const cells = [];
        for (const cell of row[1].matchAll(/<c\b([^>]*)>([\s\S]*?)<\/c>/g)) {
          const type = cell[1].match(/\bt="([^"]+)"/)?.[1] || '';
          const inner = cell[2];
          let val = '';
          if (type === 'inlineStr') {
            const runs = [];
            for (const t of inner.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)) {
              runs.push(decodeXmlEntities(t[1]));
            }
            val = runs.join('');
          } else {
            const rawVal = inner.match(/<v>([\s\S]*?)<\/v>/)?.[1];
            if (rawVal !== undefined) {
              if (type === 's') val = shared[Number(rawVal)] ?? '';
              else if (type === 'b') val = rawVal === '1' ? 'TRUE' : 'FALSE';
              else val = decodeXmlEntities(rawVal);
            }
          }
          val = val.trim();
          if (val) cells.push(val);
        }
        if (cells.length) rows.push(cells.join('\t'));
      }
      if (rows.length) blocks.push(rows.join('\n'));
    }

    return cleanWhitespace(blocks.join('\n\n'));
  } catch (err) {
    console.error('XLSX extraction failed:', err.message);
    return '';
  }
}

// Unified extraction across every supported upload format.
// Returns { text: string, needsVision: boolean }:
// - Images always set needsVision = true (handled via Gemini Multimodal Vision).
// - PDFs with < 50 chars of selectable text (scanned/image-based PDFs) also set needsVision = true.
// - DOCX, PPTX, XLSX, TXT, MD, CSV extract text locally with zero external dependencies.
export async function extractDocumentText(buffer, mimeType) {
  if (!buffer || buffer.length === 0 || !mimeType) return { text: '', needsVision: false };

  if (mimeType.startsWith('image/')) {
    return { text: '', needsVision: true };
  }

  if (mimeType === 'application/pdf') {
    const text = (await extractPdfText(buffer)) || '';
    const trimmed = cleanWhitespace(text);
    return {
      text: trimmed,
      needsVision: trimmed.length < MIN_RICH_PDF_CHARS,
    };
  }

  if (TEXT_MIMES.has(mimeType)) {
    return { text: decodeTextBuffer(buffer), needsVision: false };
  }

  if (mimeType === DOCX_MIME) {
    return { text: extractDocxText(buffer), needsVision: false };
  }

  if (mimeType === PPTX_MIME) {
    return { text: extractPptxText(buffer), needsVision: false };
  }

  if (mimeType === XLSX_MIME) {
    return { text: extractXlsxText(buffer), needsVision: false };
  }

  return { text: '', needsVision: false };
}
