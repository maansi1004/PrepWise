// Upload validation: extension allowlist + magic-byte check of the real content.
// The browser-supplied MIME type is never trusted; the stored MIME comes from this table.

const ascii = (buf, start, end) => buf.subarray(start, end).toString('latin1');
const startsWith = (buf, bytes) => bytes.every((b, i) => buf[i] === b);

function looksLikeText(buf) {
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

export const ALLOWED_TYPES = {
  pdf: { mime: 'application/pdf', test: (b) => b.subarray(0, 1024).includes('%PDF-') },
  png: { mime: 'image/png', test: (b) => startsWith(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]) },
  jpg: { mime: 'image/jpeg', test: jpeg },
  jpeg: { mime: 'image/jpeg', test: jpeg },
  gif: { mime: 'image/gif', test: (b) => ['GIF87a', 'GIF89a'].includes(ascii(b, 0, 6)) },
  webp: { mime: 'image/webp', test: (b) => ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 12) === 'WEBP' },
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
