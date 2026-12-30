// Upload validation: extension allowlist + magic-byte check of the real content.
// The browser-supplied MIME type is never trusted; the stored MIME comes from this table.

const ascii = (buf, start, end) => buf.subarray(start, end).toString('latin1');
const startsWith = (buf, bytes) => buf.length >= bytes.length && bytes.every((b, i) => buf[i] === b);

function looksLikeUtf16(buf, encoding) {
  if (buf.length < 4 || buf.length % 2 !== 0) return false;
  const head = buf.subarray(2, Math.min(buf.length, 8192));
  try {
    const text = new TextDecoder(encoding, { fatal: true }).decode(head, { stream: true });
    return !text.includes('\u0000');
  } catch {
    return false;
  }
}

function looksLikeText(buf) {
  if (startsWith(buf, [0xff, 0xfe])) return looksLikeUtf16(buf, 'utf-16le');
  if (startsWith(buf, [0xfe, 0xff])) return looksLikeUtf16(buf, 'utf-16be');

  const head = buf.subarray(0, 8192);
  if (head.includes(0)) return false;
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(head, { stream: true });
    return true;
  } catch {
    return false;
  }
}

const zipWith = (marker) => (buf) => startsWith(buf, [0x50, 0x4b, 0x03, 0x04]) && buf.includes(marker);
const jpeg = (buf) => startsWith(buf, [0xff, 0xd8, 0xff]);
const avif = (buf) => buf.length >= 12 && ascii(buf, 4, 8) === 'ftyp' && ['avif', 'avis'].includes(ascii(buf, 8, 12));
const bmp = (buf) =>
  buf.length >= 26 &&
  ascii(buf, 0, 2) === 'BM' &&
  buf.readUInt16LE(6) === 0 &&
  buf.readUInt16LE(8) === 0 &&
  buf.readUInt32LE(10) >= 26;

export const ALLOWED_TYPES = {
  pdf: { mime: 'application/pdf', test: (b) => b.subarray(0, 1024).includes('%PDF-') },
  png: { mime: 'image/png', test: (b) => startsWith(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]) },
  jpg: { mime: 'image/jpeg', test: jpeg },
  jpeg: { mime: 'image/jpeg', test: jpeg },
  gif: { mime: 'image/gif', test: (b) => ['GIF87a', 'GIF89a'].includes(ascii(b, 0, 6)) },
  webp: { mime: 'image/webp', test: (b) => ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 12) === 'WEBP' },
  avif: { mime: 'image/avif', test: avif },
  bmp: { mime: 'image/bmp', test: bmp },
  txt: { mime: 'text/plain', test: looksLikeText },
  md: { mime: 'text/markdown', test: looksLikeText },
  csv: { mime: 'text/csv', test: looksLikeText },
  docx: { mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', test: zipWith('word/') },
  pptx: { mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', test: zipWith('ppt/') },
  xlsx: { mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', test: zipWith('xl/') },
};

export const ALLOWED_EXTENSIONS = Object.keys(ALLOWED_TYPES);

// Returns { ok: true, ext, mime } or { ok: false, error }
export function validateUpload({ originalname = '', buffer }) {
  const dot = originalname.lastIndexOf('.');
  const ext = dot >= 0 ? originalname.slice(dot + 1).toLowerCase() : '';
  const type = ALLOWED_TYPES[ext];

  if (!type) {
    return {
      ok: false,
      error: `File type ${ext ? `".${ext}"` : '(no extension)'} is not supported. Allowed: ${ALLOWED_EXTENSIONS.join(', ')}.`,
    };
  }
  if (!buffer || buffer.length === 0) return { ok: false, error: 'The file is empty.' };
  if (!type.test(buffer)) {
    return { ok: false, error: `The file's contents do not match its ".${ext}" extension.` };
  }
  return { ok: true, ext, mime: type.mime };
}
