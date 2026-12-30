import { describe, it, expect, afterAll } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import request from 'supertest';

const { createApp } = await import('../src/app.js');
const { createAuthMiddleware } = await import('../src/middleware/auth.js');
const { default: prisma } = await import('../src/lib/prisma.js');

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const clientSrc = path.resolve(__dirname, '../../client/src');

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)],
  );
}

// Finds every `api.get/post/patch/delete(...)` call in the client and returns { method, url }.
function extractClientCalls() {
  const calls = [];
  for (const file of walk(clientSrc).filter((f) => /\.jsx?$/.test(f))) {
    const text = fs.readFileSync(file, 'utf8').replaceAll('${base}', '/categories/${categoryId}/resources');
    const literal = /api\.(get|post|patch|delete)\(\s*([`'"])((?:\\.|(?!\2).)*)\2/g;
    for (const m of text.matchAll(literal)) calls.push({ file: path.basename(file), method: m[1], raw: m[3] });
    for (const m of text.matchAll(/api\.(get|post|patch|delete)\(\s*base\b/g)) {
      calls.push({ file: path.basename(file), method: m[1], raw: '/categories/${categoryId}/resources' });
    }
  }
  // Dashboard builds its search URL from a variable: `${path}?q=...`
  return calls.flatMap((c) =>
    c.raw.startsWith('${path}')
      ? ['/search', '/search/semantic'].map((p) => ({ ...c, raw: p }))
      : [c],
  );
}

const toUrl = (raw) => `/api${raw.replace(/\$\{[^}]+\}/g, 'x').split('?')[0]}`;

const app = createApp({
  auth: createAuthMiddleware(async () => ({ id: 'contract-user', email: 'c@test.dev' })),
  limits: { api: { limit: 1e6 }, upload: { limit: 1e6 }, ai: { limit: 1e6 } },
});
const calls = extractClientCalls();

describe.skipIf(!fs.existsSync(clientSrc))('client ↔ server contract', () => {
  afterAll(async () => { await prisma.$disconnect(); });

  it('finds the client\'s API calls (guards against a vacuous pass)', () => {
    expect(calls.length).toBeGreaterThanOrEqual(20);
  });

  it.each(calls.map((c) => [`${c.method.toUpperCase()} ${toUrl(c.raw)}  (${c.file})`, c]))(
    '%s exists on the server',
    async (_label, c) => {
      const res = await request(app)[c.method](toUrl(c.raw)).set('Authorization', 'Bearer t').send({});
      const routeMissing = res.status === 404 && res.body?.error === 'Route not found';
      expect(routeMissing, `${c.method.toUpperCase()} ${toUrl(c.raw)} is called by client/${c.file} but the server has no such route`).toBe(false);
    },
  );
});
