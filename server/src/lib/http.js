export const str = (v) => (typeof v === 'string' ? v.trim() : '');

// Accepts "github.com/x" (adds https://). Only http/https are allowed.
// Returns { value } on success or { error } on failure.
export function normalizeUrl(input) {
  const raw = str(input);
  if (!raw) return { value: null };
  const withScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(raw) ? raw : `https://${raw}`;
  try {
    const u = new URL(withScheme);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return { error: 'URL must start with http:// or https://' };
    return { value: u.toString() };
  } catch {
    return { error: 'Invalid URL' };
  }
}

export function parseDate(input) {
  if (!input) return null;
  const d = new Date(input);
  return Number.isNaN(d.getTime()) ? null : d;
}
