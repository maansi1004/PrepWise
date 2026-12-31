import { describe, it, expect, vi } from 'vitest';
import {
  isPrivateOrReservedIp,
  isBlockedHostname,
  assertSafePublicUrl,
  extractHtmlReadableText,
  fetchUrlText,
} from '../src/lib/webExtract.js';

const publicLookup = vi.fn(async () => [{ address: '93.184.216.34', family: 4 }]);

describe('SSRF IP & hostname guards', () => {
  it.each([
    '127.0.0.1',
    '127.0.1.5',
    '10.0.0.1',
    '172.16.0.1',
    '172.31.255.254',
    '192.168.1.10',
    '169.254.169.254', // AWS/GCP/Azure instance metadata
    '100.64.1.1',
    '0.0.0.0',
    '224.0.0.1',
    '::1',
    '::',
    'fe80::1',
    'fc00::1',
    'fd12:3456::1',
    '::ffff:127.0.0.1',
    '::ffff:169.254.169.254',
    '::ffff:7f00:0001',
  ])('blocks private/reserved IP %s', (ip) => {
    expect(isPrivateOrReservedIp(ip)).toBe(true);
  });

  it.each(['8.8.8.8', '1.1.1.1', '93.184.216.34', '2606:4700:4700::1111'])(
    'allows public IP %s',
    (ip) => {
      expect(isPrivateOrReservedIp(ip)).toBe(false);
    },
  );

  it.each([
    'localhost',
    'api.localhost',
    'printer.local',
    'metadata.google.internal',
    'redis',
    'postgres-db',
  ])('blocks internal hostname %s', (host) => {
    expect(isBlockedHostname(host)).toBe(true);
  });

  it('blocks DNS rebinding when a public domain resolves to a private IP', async () => {
    const rebindLookup = vi.fn(async () => [
      { address: '93.184.216.34', family: 4 },
      { address: '169.254.169.254', family: 4 },
    ]);
    const check = await assertSafePublicUrl('https://sneaky.example.com/article', rebindLookup);
    expect(check.ok).toBe(false);
    expect(check.reason).toBe('blocked');
  });

  it('blocks credentials in URLs and non-standard ports (e.g. :5432, :6379)', async () => {
    expect((await assertSafePublicUrl('https://user:pass@example.com/', publicLookup)).ok).toBe(false);
    expect((await assertSafePublicUrl('http://example.com:5432/', publicLookup)).ok).toBe(false);
    expect((await assertSafePublicUrl('https://example.com/docs', publicLookup)).ok).toBe(true);
  });
});

describe('extractHtmlReadableText', () => {
  it('strips scripts/styles/nav/footer, prefers <article>, and decodes HTML entities', () => {
    const html = `
      <!doctype html>
      <html>
        <head>
          <title>Consistent Hashing &mdash; System Design</title>
          <meta name="description" content="Distributing keys across dynamic nodes." />
          <style>body { color: red; }</style>
          <script>window.__SECRET__ = "ignore me";</script>
        </head>
        <body>
          <nav>Home | Login | Pricing | Subscribe</nav>
          <article>
            <h1>Consistent Hashing</h1>
            <p>Maps both servers and keys onto a 360&deg; ring so adding or removing a node only moves O(K/N) keys &rarr; minimal cache thrashing.</p>
            <ul>
              <li>Virtual nodes smooth out hot spots across heterogeneous hardware.</li>
              <li>Used in Dynamo, Cassandra, and distributed Memcached clusters.</li>
            </ul>
          </article>
          <footer>Copyright 2026</footer>
        </body>
      </html>
    `;
    const out = extractHtmlReadableText(html);
    expect(out.title).toBe('Consistent Hashing — System Design');
    expect(out.text).toContain('Distributing keys across dynamic nodes.');
    expect(out.text).toContain('only moves O(K/N) keys → minimal cache thrashing.');
    expect(out.text).toContain('• Virtual nodes smooth out hot spots');
    expect(out.text).not.toContain('__SECRET__');
    expect(out.text).not.toContain('Subscribe');
    expect(out.text).not.toContain('Copyright 2026');
  });
});

describe('fetchUrlText end-to-end safety & extraction', () => {
  const mkRes = (status, body, headers = {}) => ({
    status,
    ok: status >= 200 && status < 300,
    headers: { get: (k) => headers[k.toLowerCase()] ?? null },
    body: null,
    text: async () => body,
  });

  it('refuses to call fetch when a 302 redirect jumps to a private/metadata IP', async () => {
    const fetchFn = vi.fn().mockResolvedValueOnce(
      mkRes(302, '', { location: 'http://169.254.169.254/latest/meta-data/' }),
    );
    const res = await fetchUrlText('https://blog.example.com/post', {
      fetchFn,
      lookupFn: publicLookup,
    });
    expect(res.ok).toBe(false);
    expect(res.reason).toBe('blocked');
    expect(fetchFn).toHaveBeenCalledTimes(1); // second hop blocked BEFORE fetch!
  });

  it('rewrites GitHub blob URLs to raw content and extracts clean Markdown', async () => {
    const fetchFn = vi.fn().mockResolvedValueOnce(
      mkRes(200, '# Raft Consensus\nLeader election + log replication.', {
        'content-type': 'text/plain; charset=utf-8',
      }),
    );
    const res = await fetchUrlText('https://github.com/maansi/notes/blob/main/raft.md', {
      fetchFn,
      lookupFn: publicLookup,
    });
    expect(res.ok).toBe(true);
    expect(fetchFn.mock.calls[0][0]).toBe('https://raw.githubusercontent.com/maansi/notes/main/raft.md');
    expect(res.text).toContain('Raft Consensus');
  });

  it('rejects binary downloads at URLs cleanly', async () => {
    const fetchFn = vi.fn().mockResolvedValueOnce(
      mkRes(200, 'binary', { 'content-type': 'video/mp4' }),
    );
    const res = await fetchUrlText('https://cdn.example.com/demo.mp4', {
      fetchFn,
      lookupFn: publicLookup,
    });
    expect(res.ok).toBe(false);
    expect(res.reason).toBe('unsupported_type');
  });
});
