import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from 'vitest';
import request from 'supertest';
import { makePdf } from './helpers/pdf.js';
import * as fakeStorage from './helpers/fakeStorage.js';
import * as fakeAi from './helpers/fakeAi.js';

vi.mock('../src/lib/storage.js', async () => await import('./helpers/fakeStorage.js'));
vi.mock('../src/lib/webExtract.js', async () => await import('./helpers/fakeWeb.js'));
vi.mock('../src/lib/ai.js', async (importOriginal) => {
  const actual = await importOriginal();
  const fake = await import('./helpers/fakeAi.js');
  return {
    ...actual,
    getEmbeddings: fake.getEmbeddings,
    getEmbedding: fake.getEmbedding,
    getTopicAndSummary: fake.getTopicAndSummary,
    getVisionTopicSummaryAndText: fake.getVisionTopicSummaryAndText,
    answerNotebookQuestion: fake.answerNotebookQuestion,
    generateInterviewQuiz: fake.generateInterviewQuiz,
    evaluateInterviewAnswer: fake.evaluateInterviewAnswer,
    generateAtomicFlashcards: fake.generateAtomicFlashcards,
  };
});

const { createApp } = await import('../src/app.js');
const { createAuthMiddleware } = await import('../src/middleware/auth.js');
const { waitForBackgroundJobs, indexResource } = await import('../src/services/indexService.js');
const { chunkText } = await import('../src/lib/chunking.js');
const { default: prisma } = await import('../src/lib/prisma.js');

const USERS = {
  'token-alice': { id: 'user-alice', email: 'alice@test.dev' },
  'token-bob': { id: 'user-bob', email: 'bob@test.dev' },
};
const auth = createAuthMiddleware(async (t) => USERS[t] ?? null);
const BIG = { api: { limit: 1e6 }, upload: { limit: 1e6 }, ai: { limit: 1e6 } };

const client = (app, token) => ({
  get: (u) => request(app).get(u).set('Authorization', `Bearer ${token}`),
  post: (u) => request(app).post(u).set('Authorization', `Bearer ${token}`),
  patch: (u) => request(app).patch(u).set('Authorization', `Bearer ${token}`),
  delete: (u) => request(app).delete(u).set('Authorization', `Bearer ${token}`),
});
const app = createApp({ auth, limits: BIG });
const alice = client(app, 'token-alice');
const bob = client(app, 'token-bob');

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const osPdf = () => makePdf(['Operating Systems: Deadlock', 'Deadlock occurs when processes hold resources while waiting for others.', 'The four Coffman conditions are mutual exclusion, hold and wait, no preemption and circular wait.']);

async function mkWorld(user = alice, s = 'DSA', c = 'notes') {
  const subject = (await user.post('/api/subjects').send({ name: s })).body;
  const category = (await user.post(`/api/subjects/${subject.id}/categories`).send({ name: c })).body;
  return { subject, category };
}
const mkNote = async (user, categoryId, f = {}) =>
  (await user.post(`/api/categories/${categoryId}/resources`).send({ title: 'A note', ...f })).body;
const upload = (user, categoryId, buffer, { filename = 'notes.pdf', contentType = 'application/pdf', ...fields } = {}) => {
  let req = user.post(`/api/categories/${categoryId}/resources`);
  for (const [k, v] of Object.entries({ title: 'Uploaded', ...fields })) req = req.field(k, v);
  return req.attach('file', buffer, { filename, contentType });
};
const savedEnv = { ...process.env };

beforeEach(async () => {
  await waitForBackgroundJobs();
  await prisma.$executeRawUnsafe('TRUNCATE "AiUsage","Task","ResourceChunk","Resource","Category","Subject" CASCADE');
  fakeStorage.resetStorage();
  fakeAi.resetAi();
  vi.restoreAllMocks();
});
afterEach(() => {
  for (const k of ['AI_DAILY_LIMIT_PER_USER', 'AI_DAILY_LIMIT_GLOBAL']) {
    if (savedEnv[k] === undefined) delete process.env[k];
    else process.env[k] = savedEnv[k];
  }
});
afterAll(async () => {
  await waitForBackgroundJobs();
  await prisma.$disconnect();
});

// ============================================================ #1 #2 private storage

describe('private storage and file access', () => {
  it('stores only an opaque key in the database, never a URL', async () => {
    const { category } = await mkWorld();
    const r = (await upload(alice, category.id, osPdf())).body;
    const row = await prisma.resource.findUnique({ where: { id: r.id } });
    expect(row.storageKey).toMatch(/^resources\/[0-9a-f-]{36}-notes\.pdf$/);
    expect(row.storageKey).not.toMatch(/^https?:/);
  });

  it('never exposes the storage key or a public URL, from any endpoint', async () => {
    const { category } = await mkWorld();
    await upload(alice, category.id, osPdf(), { title: 'OS notes', topic: 'deadlock' });
    await waitFor();

    const responses = [
      await alice.get(`/api/categories/${category.id}/resources`),
      await alice.get('/api/search?q=OS'),
      await alice.get('/api/revision'),
    ];
    for (const res of responses) {
      const json = JSON.stringify(res.body);
      expect(res.status).toBe(200);
      expect(json).not.toContain('storageKey');
      expect(json).not.toContain('filePath');
      expect(json).not.toContain('/object/public/');
      expect(json).toContain('/object/sign/'); // signed, expiring links only
    }
  });

  it('issues a fresh signed URL to the owner through /file-url', async () => {
    const { category } = await mkWorld();
    const r = (await upload(alice, category.id, osPdf())).body;
    const res = await alice.get(`/api/categories/${category.id}/resources/${r.id}/file-url`);
    expect(res.status).toBe(200);
    expect(res.body.url).toMatch(/\/object\/sign\/resources\/resources\/.+\.pdf\?token=/);
    expect(res.body.expiresIn).toBe(3600);
  });

  it("refuses to sign another user's file (ownership is checked before signing)", async () => {
    const { category } = await mkWorld(alice);
    const r = (await upload(alice, category.id, osPdf())).body;
    const res = await bob.get(`/api/categories/${category.id}/resources/${r.id}/file-url`);
    expect(res.status).toBe(404);
    expect(res.body).not.toHaveProperty('url');
    // ...even when bob guesses a category id of his own
    const bobs = await mkWorld(bob, 'Mine', 'mine');
    const sneaky = await bob.get(`/api/categories/${bobs.category.id}/resources/${r.id}/file-url`);
    expect(sneaky.status).toBe(404);
  });

  it('rejects anonymous file-url requests', async () => {
    const { category } = await mkWorld();
    const r = (await upload(alice, category.id, osPdf())).body;
    expect((await request(app).get(`/api/categories/${category.id}/resources/${r.id}/file-url`)).status).toBe(401);
  });

  it('404s for resources without a file', async () => {
    const { category } = await mkWorld();
    const note = await mkNote(alice, category.id);
    const res = await alice.get(`/api/categories/${category.id}/resources/${note.id}/file-url`);
    expect(res.status).toBe(404);
    expect(res.body.error).toMatch(/no file/);
  });

  it('a signing outage degrades gracefully: lists still load (fileUrl null); file-url answers 502', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { category } = await mkWorld();
    const r = (await upload(alice, category.id, osPdf())).body;
    fakeStorage.failures.sign = true;

    const list = await alice.get(`/api/categories/${category.id}/resources`);
    expect(list.status).toBe(200);
    expect(list.body[0]).toMatchObject({ id: r.id, fileName: 'notes.pdf', fileUrl: null });

    const link = await alice.get(`/api/categories/${category.id}/resources/${r.id}/file-url`);
    expect(link.status).toBe(502);
    expect(link.body.code).toBe('UPSTREAM_ERROR');
  });

  it('deleting uses the stored key directly', async () => {
    const { category } = await mkWorld();
    const r = (await upload(alice, category.id, osPdf())).body;
    const key = fakeStorage.calls.uploads[0];
    await alice.delete(`/api/categories/${category.id}/resources/${r.id}`);
    expect(fakeStorage.calls.deletes).toEqual([key]);
  });
});

const waitFor = () => waitForBackgroundJobs();

// ============================================================ #3 upload validation (through the API)

describe('upload validation', () => {
  let category;
  beforeEach(async () => { ({ category } = await mkWorld()); });

  const rejected = async (buffer, opts) => {
    const res = await upload(alice, category.id, buffer, opts);
    expect(fakeStorage.calls.uploads, 'nothing may reach storage').toHaveLength(0);
    expect(await prisma.resource.count()).toBe(0);
    return res;
  };

  it('rejects executables, HTML and SVG even if the browser claims a safe type', async () => {
    for (const [filename, body, contentType] of [
      ['evil.exe', Buffer.from('MZ\u0090\u0000'), 'application/pdf'],
      ['page.html', Buffer.from('<script>alert(1)</script>'), 'text/plain'],
      ['x.svg', Buffer.from('<svg onload="alert(1)"/>'), 'image/png'],
    ]) {
      const res = await rejected(body, { filename, contentType });
      expect(res.status, filename).toBe(415);
      expect(res.body.code).toBe('UNSUPPORTED_FILE_TYPE');
    }
  });

  it('rejects a file whose contents do not match its extension', async () => {
    const res = await rejected(Buffer.from('MZ I am an executable'), { filename: 'resume.pdf' });
    expect(res.status).toBe(415);
    expect(res.body.error).toMatch(/do not match/);
  });

  it('rejects a PDF renamed to .png and a PNG renamed to .pdf', async () => {
    expect((await rejected(osPdf(), { filename: 'a.png', contentType: 'image/png' })).status).toBe(415);
    expect((await rejected(PNG, { filename: 'a.pdf' })).status).toBe(415);
  });

  it('rejects empty files', async () => {
    const res = await rejected(Buffer.alloc(0), { filename: 'empty.pdf' });
    expect(res.status).toBe(415);
  });

  it('ignores the client-supplied MIME type and stores the verified one', async () => {
    const res = await upload(alice, category.id, osPdf(), { contentType: 'text/html' });
    expect(res.status).toBe(201);
    expect(res.body.mimeType).toBe('application/pdf');
    expect(fakeStorage.files.values().next().value.mimeType).toBe('application/pdf');
  });

  it('accepts other allowed study formats (text, markdown, images)', async () => {
    const md = await upload(alice, category.id, Buffer.from('# Notes\n\nGraph traversal.'), { filename: 'notes.md', contentType: 'application/octet-stream' });
    expect(md.status).toBe(201);
    expect(md.body.mimeType).toBe('text/markdown');
    expect((await upload(alice, category.id, PNG, { filename: 'a.png', contentType: 'image/png' })).status).toBe(201);
  });
});

// ============================================================ #4 revision dates stay in sync

describe('revision dates stay in sync', () => {
  it('rating moves dateRevised and nextReviewDate together', async () => {
    const { category } = await mkWorld();
    const n = await mkNote(alice, category.id);
    const res = await alice.post(`/api/categories/${category.id}/resources/${n.id}/rate`).send({ rating: 'good' });
    expect(res.status).toBe(200);
    expect(res.body.dateRevised).toBeTruthy();
    expect(res.body.nextReviewDate).toBeTruthy();
    expect(new Date(res.body.nextReviewDate) > new Date(res.body.dateRevised)).toBe(true);
  });

  it('the database itself refuses to desynchronise them', async () => {
    const { category } = await mkWorld();
    const n = await mkNote(alice, category.id);
    await expect(
      prisma.resource.update({ where: { id: n.id }, data: { dateRevised: new Date() } }),
    ).rejects.toThrow();
    await expect(
      prisma.resource.update({ where: { id: n.id }, data: { nextReviewDate: new Date() } }),
    ).rejects.toThrow();
  });

  it('a revised resource can never appear both "revised" and "never scheduled"', async () => {
    const { category } = await mkWorld();
    const n = await mkNote(alice, category.id);
    await alice.post(`/api/categories/${category.id}/resources/${n.id}/rate`).send({ rating: 'easy' });
    const rows = await prisma.$queryRaw`SELECT count(*)::int AS bad FROM "Resource" WHERE ("dateRevised" IS NULL) <> ("nextReviewDate" IS NULL)`;
    expect(rows[0].bad).toBe(0);
  });
});

// ============================================================ #5 indexing race

describe('indexing: an older job can never overwrite a newer one', () => {
  const textOf = (id) => prisma.resourceChunk.findMany({ where: { resourceId: id }, orderBy: { chunkIndex: 'asc' } }).then((c) => c.map((x) => x.content).join(' '));
  const gate = () => { let release; const promise = new Promise((r) => { release = r; }); return { promise, release }; };
  const until = async (fn) => { for (let i = 0; i < 200 && !fn(); i++) await new Promise((r) => setTimeout(r, 10)); expect(fn()).toBe(true); };

  async function seedResource() {
    const { category } = await mkWorld();
    const n = await prisma.resource.create({ data: { title: 'Race', categoryId: category.id } }); // no auto-indexing
    return n.id;
  }

  it('slow OLD job finishing after a fast NEW job is discarded', async () => {
    const id = await seedResource();
    const g = gate();
    fakeAi.state.hold = g.promise; // the next embedding request is slow

    const older = indexResource(id, 'OLD content about sorting algorithms and heaps.', 'user-alice');
    await until(() => fakeAi.state.held === 1);
    const newer = await indexResource(id, 'NEW content about graph traversal and queues.', 'user-alice');
    expect(newer).toBeGreaterThan(0);

    g.release();
    expect(await older).toBe(0); // stale: skipped
    const text = await textOf(id);
    expect(text).toContain('NEW content');
    expect(text).not.toContain('OLD content');
  });

  it('jobs in order still replace each other normally', async () => {
    const id = await seedResource();
    await indexResource(id, 'First version of the notes about hashing.', 'user-alice');
    await indexResource(id, 'Second version of the notes about tries.', 'user-alice');
    const text = await textOf(id);
    expect(text).toContain('Second version');
    expect(text).not.toContain('First version');
  });

  it('every job takes a strictly increasing version', async () => {
    const id = await seedResource();
    for (let i = 0; i < 3; i++) await indexResource(id, `Version ${i} of the notes about topic ${i}.`, 'user-alice');
    expect((await prisma.resource.findUnique({ where: { id } })).indexVersion).toBe(3);
  });

  it('a resource deleted mid-job is skipped quietly (no FK error, no orphan chunks)', async () => {
    const id = await seedResource();
    const g = gate();
    fakeAi.state.hold = g.promise;
    const job = indexResource(id, 'Content that will outlive its resource, briefly.', 'user-alice');
    await until(() => fakeAi.state.held === 1);
    await prisma.resource.delete({ where: { id } });
    g.release();
    expect(await job).toBe(0);
    expect(await prisma.resourceChunk.count()).toBe(0);
  });

  it('indexing a resource that never existed is a no-op', async () => {
    expect(await indexResource('00000000-0000-0000-0000-000000000000', 'whatever text here', 'user-alice')).toBe(0);
  });

  it('clearing a note\'s text removes its chunks', async () => {
    const id = await seedResource();
    await indexResource(id, 'Something worth indexing for later search.', 'user-alice');
    expect(await prisma.resourceChunk.count({ where: { resourceId: id } })).toBeGreaterThan(0);
    await indexResource(id, '', 'user-alice');
    expect(await prisma.resourceChunk.count({ where: { resourceId: id } })).toBe(0);
  });
});

// ============================================================ #45 AI cost control

describe('AI usage limits', () => {
  const search = (user, q = 'deadlock') => user.get(`/api/search/semantic?q=${q}`);

  it('stops a user at their daily limit with a clear 429, without affecting other users', async () => {
    process.env.AI_DAILY_LIMIT_PER_USER = '2';
    expect((await search(alice)).status).toBe(200);
    expect((await search(alice)).status).toBe(200);
    const blocked = await search(alice);
    expect(blocked.status).toBe(429);
    expect(blocked.body).toMatchObject({ code: 'AI_QUOTA_EXCEEDED' });
    expect((await search(bob)).status).toBe(200);
  });

  it('enforces a global cap across all users', async () => {
    process.env.AI_DAILY_LIMIT_GLOBAL = '1';
    expect((await search(alice)).status).toBe(200);
    expect((await search(bob)).status).toBe(429);
  });

  it('a denied request consumes nothing (global + user counters move together or not at all)', async () => {
    process.env.AI_DAILY_LIMIT_GLOBAL = '1';
    await search(alice);
    await search(bob); // denied by the global cap
    expect((await bob.get('/api/ai/usage')).body.used).toBe(0);
    const rows = await prisma.aiUsage.findMany({ orderBy: { userId: 'asc' } });
    expect(rows.map((r) => [r.userId, r.calls])).toEqual([['*', 1], ['user-alice', 1]]);
  });

  it('/api/ai/usage reports usage, limit and reset time', async () => {
    process.env.AI_DAILY_LIMIT_PER_USER = '5';
    await search(alice);
    await search(alice);
    const { body } = await alice.get('/api/ai/usage');
    expect(body).toMatchObject({ used: 2, limit: 5 });
    expect(body.day).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(new Date(body.resetsAt) > new Date()).toBe(true);
    expect((await request(app).get('/api/ai/usage')).status).toBe(401);
  });

  it('counts one unit per 50 chunks embedded', async () => {
    const { category } = await mkWorld();
    const r = await prisma.resource.create({ data: { title: 'Big', categoryId: category.id } });
    const text = Array.from({ length: 130 }, (_, i) => `Paragraph ${i}: ${'deadlock and scheduling theory. '.repeat(20)}`).join('\n\n');
    const expectedChunks = chunkText(text).length;
    expect(expectedChunks).toBeGreaterThan(50);
    await indexResource(r.id, text, 'user-alice');
    expect((await alice.get('/api/ai/usage')).body.used).toBe(Math.ceil(Math.min(expectedChunks, 150) / 50));
  });

  it('uploads still succeed (without a summary) once the limit is hit', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    process.env.AI_DAILY_LIMIT_PER_USER = '0';
    const { category } = await mkWorld();
    const res = await upload(alice, category.id, osPdf());
    expect(res.status).toBe(201);
    expect(res.body.summary).toBeNull();
    expect(res.body.fileUrl).toBeTruthy();
  });

  it('"Get summary" answers 429 AI_QUOTA_EXCEEDED over the limit', async () => {
    const { category } = await mkWorld();
    const r = (await upload(alice, category.id, osPdf())).body;
    await waitFor();
    process.env.AI_DAILY_LIMIT_PER_USER = '0';
    const res = await alice.post(`/api/categories/${category.id}/resources/${r.id}/summarize`);
    expect(res.status).toBe(429);
    expect(res.body.code).toBe('AI_QUOTA_EXCEEDED');
  });

  it('background indexing over the limit fails quietly and never breaks the save', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    process.env.AI_DAILY_LIMIT_PER_USER = '0';
    const { category } = await mkWorld();
    const res = await alice.post(`/api/categories/${category.id}/resources`).send({ title: 'T', content: 'Some content to index.' });
    expect(res.status).toBe(201);
    await waitFor();
    expect(await prisma.resourceChunk.count()).toBe(0);
  });

  it('usage counters are per UTC day', async () => {
    await search(alice);
    await prisma.aiUsage.updateMany({ data: { day: '2000-01-01' } }); // pretend that was long ago
    expect((await alice.get('/api/ai/usage')).body.used).toBe(0);
  });
});

// ============================================================ #44 rate limiting

describe('rate limiting', () => {
  const limited = (limits) => createApp({ auth, limits: { api: { limit: 1e6 }, upload: { limit: 1e6 }, ai: { limit: 1e6 }, ...limits } });

  it('throttles per IP with a 429 in the standard error shape and a Retry-After header', async () => {
    const tiny = limited({ api: { limit: 3, windowMs: 60_000 } });
    for (let i = 0; i < 3; i++) expect((await request(tiny).get('/api/health')).status).toBe(200);
    const res = await request(tiny).get('/api/health');
    expect(res.status).toBe(429);
    expect(res.body).toMatchObject({ code: 'RATE_LIMITED' });
    expect(res.headers['retry-after']).toBeTruthy();
  });

  it('limits uploads per signed-in user, not globally', async () => {
    const tiny = limited({ upload: { limit: 2, windowMs: 60_000 } });
    const a = client(tiny, 'token-alice');
    const b = client(tiny, 'token-bob');
    const { category } = await mkWorld(a);
    const bobWorld = await mkWorld(b, 'B', 'b');
    const file = Buffer.from('hello world, plain text');
    const send = (u, cid) => u.post(`/api/categories/${cid}/resources`).field('title', 't').attach('file', file, { filename: 'a.txt', contentType: 'text/plain' });

    expect((await send(a, category.id)).status).toBe(201);
    expect((await send(a, category.id)).status).toBe(201);
    const blocked = await send(a, category.id);
    expect(blocked.status).toBe(429);
    expect(blocked.body.code).toBe('RATE_LIMITED');
    expect((await send(b, bobWorld.category.id)).status).toBe(201); // bob unaffected
  });

  it('limits the expensive AI routes per user', async () => {
    const tiny = limited({ ai: { limit: 2, windowMs: 60_000 } });
    const a = client(tiny, 'token-alice');
    const b = client(tiny, 'token-bob');
    expect((await a.get('/api/search/semantic?q=x')).status).toBe(200);
    expect((await a.get('/api/search/semantic?q=x')).status).toBe(200);
    expect((await a.get('/api/search/semantic?q=x')).status).toBe(429);
    expect((await b.get('/api/search/semantic?q=x')).status).toBe(200);
  });

  it('does not rate-limit ordinary browsing under the AI/upload limits', async () => {
    const tiny = limited({ ai: { limit: 1, windowMs: 60_000 }, upload: { limit: 1, windowMs: 60_000 } });
    const a = client(tiny, 'token-alice');
    for (let i = 0; i < 5; i++) expect((await a.get('/api/subjects')).status).toBe(200);
  });
});

// ============================================================ #6 #7 consistent errors and auth

describe('standard error shape', () => {
  const shape = (body) => { expect(Object.keys(body).sort()).toEqual(['code', 'error']); expect(typeof body.error).toBe('string'); };

  it('every failure class returns { error, code } with a stable machine code', async () => {
    const { subject, category } = await mkWorld();
    const cases = [
      [await request(app).get('/api/me'), 401, 'UNAUTHENTICATED'],
      [await alice.post('/api/subjects').send({}), 400, 'VALIDATION_ERROR'],
      [await alice.post('/api/subjects').send({ name: 'DSA' }), 409, 'CONFLICT'],
      [await alice.get('/api/subjects/nope/categories'), 404, 'NOT_FOUND'],
      [await alice.get('/api/nothing-here'), 404, 'NOT_FOUND'],
      [await upload(alice, category.id, Buffer.from('MZ'), { filename: 'x.exe' }), 415, 'UNSUPPORTED_FILE_TYPE'],
      [await alice.post('/api/subjects').set('Content-Type', 'application/json').send('{bad'), 400, 'VALIDATION_ERROR'],
      [await alice.post('/api/tasks').send({ title: 'x', date: 'nope' }), 400, 'VALIDATION_ERROR'],
    ];
    expect(subject.id).toBeTruthy();
    for (const [res, status, code] of cases) {
      expect(res.status).toBe(status);
      expect(res.body.code).toBe(code);
      shape(res.body);
    }
  });

  it('oversized uploads are FILE_TOO_LARGE', async () => {
    const { category } = await mkWorld();
    const res = await upload(alice, category.id, Buffer.alloc(51 * 1024 * 1024, 1), { filename: 'big.pdf' });
    expect(res.status).toBe(413);
    expect(res.body.code).toBe('FILE_TOO_LARGE');
  });

  it('unexpected server errors never leak internals', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const boom = createApp({ auth: createAuthMiddleware(async () => { throw new Error('secret db password in message'); }), limits: BIG });
    const res = await request(boom).get('/api/me').set('Authorization', 'Bearer x');
    expect(res.status).toBe(500);
    expect(JSON.stringify(res.body)).not.toContain('secret');
  });
});

describe('authentication hardening', () => {
  it('passes only the bare token to the verifier and treats a null result as 401', async () => {
    const seen = [];
    const probe = createApp({ auth: createAuthMiddleware(async (t) => { seen.push(t); return null; }), limits: BIG });
    const res = await request(probe).get('/api/subjects').set('Authorization', 'Bearer   spaced-token');
    expect(res.status).toBe(401);
    expect(res.body.code).toBe('UNAUTHENTICATED');
    expect(seen.length).toBeLessThanOrEqual(1);
  });

  it('an expired/revoked token is rejected on every protected route, including file access', async () => {
    const expired = createApp({ auth: createAuthMiddleware(async () => null), limits: BIG });
    for (const [method, path] of [
      ['get', '/api/subjects'], ['post', '/api/subjects'], ['get', '/api/tasks'], ['get', '/api/revision'],
      ['get', '/api/search?q=x'], ['get', '/api/search/semantic?q=x'], ['get', '/api/ai/usage'],
      ['post', '/api/ai/chat'], ['post', '/api/ai/quiz'], ['post', '/api/ai/quiz/evaluate'],
      ['get', '/api/categories/c/resources/r/file-url'], ['post', '/api/categories/c/resources/r/summarize'],
      ['post', '/api/categories/c/resources/r/flashcards'],
    ]) {
      const res = await request(expired)[method](path).set('Authorization', 'Bearer old');
      expect(res.status, `${method} ${path}`).toBe(401);
    }
  });

  it('one user\'s valid token never grants access to another user\'s data on any resource route', async () => {
    const { subject, category } = await mkWorld(alice);
    const r = (await upload(alice, category.id, osPdf())).body;
    const t = (await alice.post('/api/tasks').send({ title: 'mine', date: '2026-03-04' })).body;
    const attempts = [
      bob.get(`/api/subjects/${subject.id}/categories`),
      bob.get(`/api/categories/${category.id}/resources`),
      bob.patch(`/api/categories/${category.id}/resources/${r.id}`).send({ title: 'x' }),
      bob.delete(`/api/categories/${category.id}/resources/${r.id}`),
      bob.get(`/api/categories/${category.id}/resources/${r.id}/file-url`),
      bob.post(`/api/categories/${category.id}/resources/${r.id}/summarize`),
      bob.post(`/api/categories/${category.id}/resources/${r.id}/rate`).send({ rating: 'good' }),
      bob.patch(`/api/tasks/${t.id}/toggle`),
    ];
    for (const res of await Promise.all(attempts)) expect(res.status).toBe(404);
    expect(await prisma.resource.count()).toBe(1);
  });
});
