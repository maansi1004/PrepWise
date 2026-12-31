import dns from 'node:dns/promises';
import net from 'node:net';

const FETCH_TIMEOUT_MS = 7000;
const MAX_REDIRECTS = 4;
const MAX_RESPONSE_BYTES = 1.5 * 1024 * 1024; // 1.5 MB streaming cap
const MAX_EXTRACTED_CHARS = 30000;
const ALLOWED_PORTS = new Set(['', '80', '443']);

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'metadata.google.internal',
  'metadata',
  'instance-data',
]);

// Checks whether an IPv4 dotted-quad string falls in any loopback, private,
// link-local (cloud metadata 169.254.169.254), CGNAT, multicast, or reserved range.
export function isPrivateIpv4(ip) {
  const parts = ip.split('.');
  if (parts.length !== 4) return true;
  const nums = parts.map((p) => (/^\d+$/.test(p) ? Number(p) : NaN));
  if (nums.some((n) => Number.isNaN(n) || n < 0 || n > 255)) return true;

  const [a, b, c] = nums;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local & cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true; // 192.0.0.0/24, 192.0.2.0/24
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15
  if (a === 198 && b === 51 && c === 100) return true; // 198.51.100.0/24
  if (a === 203 && b === 0 && c === 113) return true; // 203.0.113.0/24
  if (a >= 224) return true; // multicast & reserved
  return false;
}

export function isPrivateOrReservedIp(rawIp) {
  if (!rawIp || typeof rawIp !== 'string') return true;
  const ip = rawIp.trim().toLowerCase().replace(/^\[|\]$/g, '').split('%')[0];

  const version = net.isIP(ip);
  if (version === 4) return isPrivateIpv4(ip);
  if (version !== 6) return true;

  if (ip === '::' || ip === '::1') return true;
  if (ip.startsWith('fc') || ip.startsWith('fd')) return true; // fc00::/7 unique local
  if (/^fe[89ab]/.test(ip)) return true; // fe80::/10 link-local
  if (ip.startsWith('ff')) return true; // ff00::/8 multicast
  if (ip.startsWith('2001:db8:')) return true; // documentation range

  // IPv4-mapped IPv6: ::ffff:127.0.0.1 or ::ffff:7f00:0001
  if (ip.startsWith('::ffff:')) {
    const tail = ip.slice(7);
    if (net.isIP(tail) === 4) return isPrivateIpv4(tail);
    const hexMatch = tail.match(/^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
    if (hexMatch) {
      const hi = parseInt(hexMatch[1], 16);
      const lo = parseInt(hexMatch[2], 16);
      const v4 = `${(hi >> 8) & 255}.${hi & 255}.${(lo >> 8) & 255}.${lo & 255}`;
      return isPrivateIpv4(v4);
    }
    return true;
  }

  return false;
}

export function isBlockedHostname(rawHost) {
  if (!rawHost || typeof rawHost !== 'string') return true;
  const host = rawHost.trim().toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (!host) return true;
  if (BLOCKED_HOSTNAMES.has(host)) return true;
  if (
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.home.arpa')
  ) {
    return true;
  }

  // If it is already an IP literal, check private/reserved ranges directly.
  if (net.isIP(host)) return isPrivateOrReservedIp(host);

  // Reject single-label intranet hosts (e.g. http://redis/ or http://db/) and octal/hex integer IPs (e.g. http://2130706433/).
  if (!host.includes('.')) return true;
  if (/^(?:0x[0-9a-f]+|\d+)$/i.test(host.replace(/\./g, ''))) return true;

  return false;
}

// Validates URL structure, port, hostname, and every DNS A/AAAA record against SSRF ranges.
export async function assertSafePublicUrl(urlString, lookupFn = dns.lookup) {
  let parsed;
  try {
    parsed = new URL(urlString);
  } catch {
    return { ok: false, reason: 'invalid', error: 'Invalid URL' };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, reason: 'blocked', error: 'Only http:// and https:// links are supported' };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, reason: 'blocked', error: 'URLs with embedded credentials are not allowed' };
  }
  if (!ALLOWED_PORTS.has(parsed.port)) {
    return { ok: false, reason: 'blocked', error: 'Non-standard ports are not allowed for web extraction' };
  }

  const host = parsed.hostname.replace(/^\[|\]$/g, '');
  if (isBlockedHostname(host)) {
    return { ok: false, reason: 'blocked', error: 'Private or local network addresses are blocked' };
  }

  if (!net.isIP(host)) {
    try {
      const records = await lookupFn(host, { all: true, verbatim: true });
      if (!Array.isArray(records) || records.length === 0) {
        return { ok: false, reason: 'unreachable', error: 'Could not resolve link hostname' };
      }
      for (const rec of records) {
        if (isPrivateOrReservedIp(rec.address)) {
          return { ok: false, reason: 'blocked', error: 'Link resolves to a private or reserved IP address' };
        }
      }
    } catch {
      return { ok: false, reason: 'unreachable', error: 'Could not resolve link hostname' };
    }
  }

  return { ok: true, url: parsed.toString() };
}

const NAMED_ENTITIES = {
  nbsp: ' ',
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  '#39': "'",
  mdash: '—',
  ndash: '–',
  hellip: '…',
  rsquo: '’',
  lsquo: '‘',
  rdquo: '”',
  ldquo: '“',
  bull: '•',
  rarr: '→',
  larr: '←',
  le: '≤',
  ge: '≥',
  ne: '≠',
  times: '×',
};

export function decodeHtmlEntities(str = '') {
  return str
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
      const cp = parseInt(hex, 16);
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : '';
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      const cp = parseInt(dec, 10);
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : '';
    })
    .replace(/&([a-zA-Z0-9#]+);/g, (full, name) => {
      const key = name.toLowerCase();
      return Object.prototype.hasOwnProperty.call(NAMED_ENTITIES, key) ? NAMED_ENTITIES[key] : full;
    });
}

function extractMetaContent(html, attrPattern) {
  const re = new RegExp(`<meta\\b[^>]*${attrPattern}[^>]*>`, 'i');
  const tag = html.match(re)?.[0];
  if (!tag) return '';
  const content =
    tag.match(/\bcontent\s*=\s*"([^"]*)"/i)?.[1] ??
    tag.match(/\bcontent\s*=\s*'([^']*)'/i)?.[1] ??
    '';
  return decodeHtmlEntities(content).trim();
}

function htmlFragmentToText(fragment) {
  const withBreaks = fragment
    .replace(/<li\b[^>]*>/gi, '\n• ')
    .replace(/<br\b[^>]*\/?>/gi, '\n')
    .replace(/<\/(?:p|div|section|article|main|blockquote|pre|h[1-6]|tr|ul|ol|table|dd|dt)>/gi, '\n\n')
    .replace(/<\/(?:td|th)>/gi, '\t')
    .replace(/<[^>]+>/g, ' ');

  return decodeHtmlEntities(withBreaks)
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// Strips scripts, styles, SVGs, and navigation boilerplate, preferring <article> or <main>.
export function extractHtmlReadableText(html = '') {
  if (!html || typeof html !== 'string') return { title: '', text: '' };

  const rawTitle = html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1] || '';
  const pageTitle = decodeHtmlEntities(rawTitle.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
  const description =
    extractMetaContent(html, '(?:name|property)\\s*=\\s*["\'](?:og:description|description)["\']') || '';

  // Remove non-visible / executable / noisy blocks first.
  const cleaned = html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|noscript|svg|canvas|iframe|template|form)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ');

  // Prefer <article> or <main> if present and substantive; otherwise strip nav/footer/aside from body.
  const articleMatch =
    cleaned.match(/<article\b[^>]*>([\s\S]*?)<\/article>/i)?.[1] ||
    cleaned.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i)?.[1];

  let bodyText = '';
  if (articleMatch) {
    bodyText = htmlFragmentToText(articleMatch);
  }
  if (bodyText.length < 160) {
    const withoutChrome = cleaned.replace(/<(nav|footer|aside|header)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ');
    const bodyInner = withoutChrome.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i)?.[1] || withoutChrome;
    const fallbackText = htmlFragmentToText(bodyInner);
    if (fallbackText.length > bodyText.length) bodyText = fallbackText;
  }

  const parts = [pageTitle, description, bodyText].filter((s) => s && s.trim());
  // Deduplicate if bodyText already starts with pageTitle
  const unique = [];
  for (const part of parts) {
    if (!unique.some((existing) => existing.includes(part))) unique.push(part);
  }

  return {
    title: pageTitle,
    text: unique.join('\n\n').slice(0, MAX_EXTRACTED_CHARS).trim(),
  };
}

// Convert GitHub blob HTML URLs (github.com/owner/repo/blob/branch/path.md) to raw text URLs
// so Markdown/code study links yield clean source text instead of GitHub's JS shell.
function rewriteKnownContentUrl(urlString) {
  try {
    const u = new URL(urlString);
    if (u.hostname === 'github.com') {
      const m = u.pathname.match(/^\/([^/]+)\/([^/]+)\/blob\/(.+)$/);
      if (m) return `https://raw.githubusercontent.com/${m[1]}/${m[2]}/${m[3]}`;
    }
  } catch { /* ignore */ }
  return urlString;
}

async function readBodyCapped(response, maxBytes) {
  if (!response.body) {
    const text = await response.text();
    return text.slice(0, maxBytes);
  }
  const chunks = [];
  let total = 0;
  for await (const chunk of response.body) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    if (total + buf.length > maxBytes) {
      chunks.push(buf.subarray(0, maxBytes - total));
      break;
    }
    chunks.push(buf);
    total += buf.length;
  }
  return Buffer.concat(chunks).toString('utf8');
}

// Fetches a public http/https URL safely (validating every redirect hop against SSRF)
// and extracts clean readable study text. Never throws.
export async function fetchUrlText(
  initialUrl,
  { fetchFn = globalThis.fetch, lookupFn = dns.lookup } = {},
) {
  if (!initialUrl || typeof fetchFn !== 'function') {
    return { ok: false, reason: 'unavailable', text: '', error: 'URL fetcher unavailable' };
  }

  let currentUrl = rewriteKnownContentUrl(initialUrl);
  const signal = AbortSignal.timeout(FETCH_TIMEOUT_MS);

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const safe = await assertSafePublicUrl(currentUrl, lookupFn);
    if (!safe.ok) return { ok: false, reason: safe.reason, text: '', error: safe.error };

    let res;
    try {
      res = await fetchFn(safe.url, {
        method: 'GET',
        redirect: 'manual',
        signal,
        headers: {
          'User-Agent': 'PrepAllStudyBot/1.0 (+https://prepall.local)',
          Accept: 'text/html,application/xhtml+xml,text/markdown,text/plain;q=0.9,*/*;q=0.1',
        },
      });
    } catch (err) {
      return {
        ok: false,
        reason: 'network',
        text: '',
        error: err?.name === 'TimeoutError' ? 'Link took too long to respond' : 'Could not reach this link',
      };
    }

    if (res.status >= 300 && res.status < 400) {
      const location = res.headers?.get?.('location');
      if (!location) return { ok: false, reason: 'redirect', text: '', error: 'Redirect missing target URL' };
      try {
        currentUrl = new URL(location, safe.url).toString();
      } catch {
        return { ok: false, reason: 'invalid', text: '', error: 'Invalid redirect URL' };
      }
      continue;
    }

    if (!res.ok) {
      return {
        ok: false,
        reason: 'http',
        text: '',
        error: `Link returned HTTP ${res.status} (site may require login or block automated readers)`,
      };
    }

    const contentType = (res.headers?.get?.('content-type') || '').toLowerCase();
    const isHtml = contentType.includes('text/html') || contentType.includes('application/xhtml+xml');
    const isPlain =
      contentType.includes('text/plain') ||
      contentType.includes('text/markdown') ||
      contentType.includes('application/json') ||
      contentType === '';

    if (!isHtml && !isPlain) {
      return {
        ok: false,
        reason: 'unsupported_type',
        text: '',
        error: 'This link points to a binary or unsupported media stream rather than an article',
      };
    }

    try {
      const raw = await readBodyCapped(res, MAX_RESPONSE_BYTES);
      if (isHtml || /^\s*<!doctype html|^\s*<html\b/i.test(raw)) {
        const extracted = extractHtmlReadableText(raw);
        return { ok: true, title: extracted.title, text: extracted.text };
      }
      const text = raw.replace(/\r\n?/g, '\n').trim().slice(0, MAX_EXTRACTED_CHARS);
      return { ok: true, title: '', text };
    } catch {
      return { ok: false, reason: 'read_error', text: '', error: 'Could not read content from link' };
    }
  }

  return { ok: false, reason: 'redirect', text: '', error: 'Too many redirects' };
}
