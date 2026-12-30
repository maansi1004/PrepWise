import { signUrls } from './storage.js';

// Turns DB rows into API responses: hides the internal storage key and adds a short-lived
// signed `fileUrl`. Signing failures never break a response; the file link is just null.
export async function presentResources(rows) {
  const list = Array.isArray(rows) ? rows : [rows];
  const keys = [...new Set(list.map((r) => r.storageKey).filter(Boolean))];

  let urls = new Map();
  if (keys.length) {
    try {
      urls = await signUrls(keys);
    } catch (err) {
      console.error('Could not sign file URLs:', err.message);
    }
  }

  const out = list.map(({ storageKey, ...rest }) => ({
    ...rest,
    fileUrl: storageKey ? urls.get(storageKey) ?? null : null,
  }));
  return Array.isArray(rows) ? out : out[0];
}
