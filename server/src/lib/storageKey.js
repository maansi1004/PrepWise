import { v4 as uuidv4 } from 'uuid';

// Supabase Storage rejects keys containing spaces, brackets, etc.
export function sanitizeFileName(name = 'file') {
  const cleaned = String(name)
    .normalize('NFKD')
    .replace(/[^a-zA-Z0-9.\-_]/g, '_')
    .replace(/_+/g, '_');

  const dot = cleaned.lastIndexOf('.');
  const ext = dot > 0 ? cleaned.slice(dot, dot + 11) : '';
  const base = (dot > 0 ? cleaned.slice(0, dot) : cleaned).slice(0, 80) || 'file';
  return `${base}${ext}`;
}

export function buildStorageKey(originalName) {
  return `resources/${uuidv4()}-${sanitizeFileName(originalName)}`;
}

// multer reads multipart filenames as latin1; recover UTF-8 names when possible.
export function decodeFileName(name = '') {
  const decoded = Buffer.from(name, 'latin1').toString('utf8');
  return decoded.includes('\uFFFD') ? name : decoded;
}
