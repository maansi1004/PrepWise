// In-memory stand-in for webExtract.js during API/security tests so tests never hit the live internet.
export const pages = new Map();

export function resetWeb() {
  pages.clear();
}

export async function fetchUrlText(url) {
  if (pages.has(url)) return pages.get(url);
  return {
    ok: false,
    reason: 'network',
    text: '',
    error: 'Could not extract readable article text from this link.',
  };
}
