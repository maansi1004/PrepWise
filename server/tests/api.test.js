import { describe, it, expect, beforeEach, afterAll, vi } from 'vitest';
import request from 'supertest';
import { makePdf } from './helpers/pdf.js';
import { makeDocx, makePptx } from './helpers/zip.js';
import * as fakeStorage from './helpers/fakeStorage.js';
import * as fakeAi from './helpers/fakeAi.js';
import * as fakeWeb from './helpers/fakeWeb.js';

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
const { waitForBackgroundJobs } = await import('../src/services/indexService.js');
const { default: prisma } = await import('../src/lib/prisma.js');

// ------------------------------------------------------------------ harness

const USERS = {
  'token-alice': { id: 'user-alice', email: 'alice@test.dev' },
  'token-bob': { id: 'user-bob', email: 'bob@test.dev' },
};
const BIG = { api: { limit: 1e6 }, upload: { limit: 1e6 }, ai: { limit: 1e6 } };
const authFor = () => createAuthMiddleware(async (t) => USERS[t] ?? null);
const app = createApp({ auth: authFor(), limits: BIG });

const as = (token) => ({
  get: (u) => request(app).get(u).set('Authorization', `Bearer ${token}`),
  post: (u) => request(app).post(u).set('Authorization', `Bearer ${token}`),
  patch: (u) => request(app).patch(u).set('Authorization', `Bearer ${token}`),
  delete: (u) => request(app).delete(u).set('Authorization', `Bearer ${token}`),
});
const alice = as('token-alice');
const bob = as('token-bob');

const osPdf = () =>
  makePdf([
    'Operating Systems: Deadlock',
    'Deadlock occurs when processes hold resources while waiting for others.',
    'The four Coffman conditions are mutual exclusion, hold and wait, no preemption and circular wait.',
  ]);

async function mkSubject(user = alice, name = 'DSA') {
  const res = await user.post('/api/subjects').send({ name });
  expect(res.status).toBe(201);
  return res.body;
}
async function mkCategory(user, subjectId, name = 'notes') {
  const res = await user.post(`/api/subjects/${subjectId}/categories`).send({ name });
  expect(res.status).toBe(201);
  return res.body;
}
async function mkWorld(user = alice, subjectName = 'DSA', categoryName = 'notes') {
  const subject = await mkSubject(user, subjectName);
  const category = await mkCategory(user, subject.id, categoryName);
  return { subject, category };
}
async function mkNote(user, categoryId, fields = {}) {
  const res = await user.post(`/api/categories/${categoryId}/resources`).send({ title: 'A note', ...fields });
  expect(res.status).toBe(201);
  return res.body;
}
const upload = (user, categoryId, buffer, { filename = 'notes.pdf', contentType = 'application/pdf', ...fields } = {}) => {
  let req = user.post(`/api/categories/${categoryId}/resources`);
  for (const [k, v] of Object.entries({ title: 'Uploaded file', ...fields })) req = req.field(k, v);
  return req.attach('file', buffer, { filename, contentType });
};

beforeEach(async () => {
  await waitForBackgroundJobs();
  await prisma.$executeRawUnsafe('TRUNCATE "AiUsage","Task","ResourceChunk","Resource","Category","Subject" CASCADE');
  fakeStorage.resetStorage();
  fakeAi.resetAi();
  fakeWeb.resetWeb();
  vi.restoreAllMocks();
});

afterAll(async () => {
  await waitForBackgroundJobs();
  await prisma.$disconnect();
});

// ------------------------------------------------------------------ platform

describe('platform: health, auth, errors', () => {
  it('GET /api/health is public', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
  });

  it('rejects requests with no token', async () => {
    for (const path of ['/api/me', '/api/subjects', '/api/tasks', '/api/revision', '/api/search?q=x']) {
      const res = await request(app).get(path);
      expect(res.status, path).toBe(401);
    }
  });

  it('rejects an invalid token and a non-Bearer scheme', async () => {
    expect((await request(app).get('/api/me').set('Authorization', 'Bearer nope')).status).toBe(401);
    expect((await request(app).get('/api/me').set('Authorization', 'Basic token-alice')).status).toBe(401);
    expect((await request(app).get('/api/me').set('Authorization', 'Bearer')).status).toBe(401);
  });

  it('GET /api/me returns the verified user', async () => {
    const res = await alice.get('/api/me');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ id: 'user-alice', email: 'alice@test.dev' });
  });

  it('turns an auth-service outage into a 500 (not a hang or a leak)', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const broken = createApp({ auth: createAuthMiddleware(async () => { throw new Error('supabase down'); }) });
    const res = await request(broken).get('/api/me').set('Authorization', 'Bearer x');
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: 'Internal server error', code: 'INTERNAL_ERROR' });
  });

  it('returns JSON 404 for unknown routes and 400 for malformed JSON', async () => {
    const missing = await alice.get('/api/does-not-exist');
    expect(missing.status).toBe(404);
    expect(missing.body.error).toBe('Route not found');

    const bad = await alice.post('/api/subjects').set('Content-Type', 'application/json').send('{"name": ');
    expect(bad.status).toBe(400);
    expect(bad.body.error).toBe('Malformed JSON body');
  });
});

// ------------------------------------------------------------------ subjects

describe('subjects', () => {
  it('creates, lists, renames and deletes', async () => {
    const created = await alice.post('/api/subjects').send({ name: '  DSA  ' });
    expect(created.status).toBe(201);
    expect(created.body.name).toBe('DSA');
    expect(created.body.userId).toBe('user-alice');

    await alice.post('/api/subjects').send({ name: 'OS' });
    const list = await alice.get('/api/subjects');
    expect(list.body.map((s) => s.name)).toEqual(['DSA', 'OS']);

    const renamed = await alice.patch(`/api/subjects/${created.body.id}`).send({ name: 'Algorithms' });
    expect(renamed.status).toBe(200);
    expect(renamed.body.name).toBe('Algorithms');

    expect((await alice.delete(`/api/subjects/${created.body.id}`)).status).toBe(204);
    expect((await alice.get('/api/subjects')).body.map((s) => s.name)).toEqual(['OS']);
  });

  it('validates names', async () => {
    expect((await alice.post('/api/subjects').send({})).status).toBe(400);
    expect((await alice.post('/api/subjects').send({ name: '   ' })).status).toBe(400);
    expect((await alice.post('/api/subjects').send({ name: 'x'.repeat(81) })).status).toBe(400);
    const s = await mkSubject();
    expect((await alice.patch(`/api/subjects/${s.id}`).send({ name: '' })).status).toBe(400);
  });

  it('rejects duplicate names per user with 409, but different users may reuse a name', async () => {
    await mkSubject(alice, 'DSA');
    expect((await alice.post('/api/subjects').send({ name: 'DSA' })).status).toBe(409);
    expect((await bob.post('/api/subjects').send({ name: 'DSA' })).status).toBe(201);

    const other = await mkSubject(alice, 'OS');
    expect((await alice.patch(`/api/subjects/${other.id}`).send({ name: 'DSA' })).status).toBe(409);
  });

  it('isolates users: others see nothing and cannot rename or delete', async () => {
    const s = await mkSubject(alice);
    expect((await bob.get('/api/subjects')).body).toEqual([]);
    expect((await bob.patch(`/api/subjects/${s.id}`).send({ name: 'hacked' })).status).toBe(404);
    expect((await bob.delete(`/api/subjects/${s.id}`)).status).toBe(404);
    expect((await alice.get('/api/subjects')).body[0].name).toBe('DSA');
  });

  it('404s on unknown ids', async () => {
    const ghost = '00000000-0000-0000-0000-000000000000';
    expect((await alice.patch(`/api/subjects/${ghost}`).send({ name: 'x' })).status).toBe(404);
    expect((await alice.delete(`/api/subjects/${ghost}`)).status).toBe(404);
  });
});

// ------------------------------------------------------------------ categories

describe('categories', () => {
  it('creates, lists, renames and deletes within a subject', async () => {
    const s = await mkSubject();
    const c = await mkCategory(alice, s.id, 'pdf');
    await mkCategory(alice, s.id, 'links');

    const list = await alice.get(`/api/subjects/${s.id}/categories`);
    expect(list.body.map((x) => x.name)).toEqual(['pdf', 'links']);

    const renamed = await alice.patch(`/api/subjects/${s.id}/categories/${c.id}`).send({ name: 'papers' });
    expect(renamed.body.name).toBe('papers');

    expect((await alice.delete(`/api/subjects/${s.id}/categories/${c.id}`)).status).toBe(204);
    expect((await alice.get(`/api/subjects/${s.id}/categories`)).body).toHaveLength(1);
  });

  it('validates and rejects duplicates', async () => {
    const s = await mkSubject();
    const c = await mkCategory(alice, s.id, 'pdf');
    expect((await alice.post(`/api/subjects/${s.id}/categories`).send({})).status).toBe(400);
    expect((await alice.post(`/api/subjects/${s.id}/categories`).send({ name: 'x'.repeat(61) })).status).toBe(400);
    expect((await alice.post(`/api/subjects/${s.id}/categories`).send({ name: 'pdf' })).status).toBe(409);
    const c2 = await mkCategory(alice, s.id, 'links');
    expect((await alice.patch(`/api/subjects/${s.id}/categories/${c2.id}`).send({ name: 'pdf' })).status).toBe(409);
    expect((await alice.patch(`/api/subjects/${s.id}/categories/${c.id}`).send({ name: ' ' })).status).toBe(400);
  });

  it("blocks access to another user's subject and categories", async () => {
    const s = await mkSubject(alice);
    const c = await mkCategory(alice, s.id);
    expect((await bob.get(`/api/subjects/${s.id}/categories`)).status).toBe(404);
    expect((await bob.post(`/api/subjects/${s.id}/categories`).send({ name: 'x' })).status).toBe(404);
    expect((await bob.patch(`/api/subjects/${s.id}/categories/${c.id}`).send({ name: 'x' })).status).toBe(404);
    expect((await bob.delete(`/api/subjects/${s.id}/categories/${c.id}`)).status).toBe(404);
  });

  it('refuses to address a category through the wrong subject', async () => {
    const s1 = await mkSubject(alice, 'A');
    const s2 = await mkSubject(alice, 'B');
    const c = await mkCategory(alice, s1.id);
    expect((await alice.patch(`/api/subjects/${s2.id}/categories/${c.id}`).send({ name: 'x' })).status).toBe(404);
    expect((await alice.delete(`/api/subjects/${s2.id}/categories/${c.id}`)).status).toBe(404);
  });

  it('deleting a subject cascades to categories and resources', async () => {
    const { subject, category } = await mkWorld();
    await mkNote(alice, category.id);
    await alice.delete(`/api/subjects/${subject.id}`);
    expect(await prisma.category.count()).toBe(0);
    expect(await prisma.resource.count()).toBe(0);
  });
});

// ------------------------------------------------------------------ resources (text)

describe('resources: notes and links', () => {
  it('creates a note with defaults for spaced repetition', async () => {
    const { category } = await mkWorld();
    const res = await alice
      .post(`/api/categories/${category.id}/resources`)
      .send({ title: ' Two pointers ', topic: ' arrays ', content: 'Use left and right indices.' });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      title: 'Two pointers',
      topic: 'arrays',
      content: 'Use left and right indices.',
      url: null,
      fileUrl: null,
      easeFactor: 2.5,
      intervalDays: 0,
      nextReviewDate: null,
      dateRevised: null,
    });
  });

  it('requires a title and bounds its length', async () => {
    const { category } = await mkWorld();
    const url = `/api/categories/${category.id}/resources`;
    expect((await alice.post(url).send({})).status).toBe(400);
    expect((await alice.post(url).send({ title: '  ' })).status).toBe(400);
    expect((await alice.post(url).send({ title: 'x'.repeat(201) })).status).toBe(400);
  });

  it('normalizes bare domains and rejects unsafe URLs', async () => {
    const { category } = await mkWorld();
    const url = `/api/categories/${category.id}/resources`;
    const ok = await alice.post(url).send({ title: 'Repo', url: 'github.com/maansi1004' });
    expect(ok.body.url).toBe('https://github.com/maansi1004');
    expect((await alice.post(url).send({ title: 'x', url: 'javascript:alert(1)' })).status).toBe(400);
    expect((await alice.post(url).send({ title: 'x', url: 'http://' })).status).toBe(400);
  });

  it('lists newest first and only for the owner', async () => {
    const { category } = await mkWorld();
    await mkNote(alice, category.id, { title: 'first' });
    await mkNote(alice, category.id, { title: 'second' });
    const list = await alice.get(`/api/categories/${category.id}/resources`);
    expect(list.body.map((r) => r.title)).toEqual(['second', 'first']);
    expect((await bob.get(`/api/categories/${category.id}/resources`)).status).toBe(404);
  });

  it("won't create resources in someone else's category", async () => {
    const { category } = await mkWorld(alice);
    const res = await bob.post(`/api/categories/${category.id}/resources`).send({ title: 'sneaky' });
    expect(res.status).toBe(404);
    expect(await prisma.resource.count()).toBe(0);
  });

  it('updates fields partially without touching the rest', async () => {
    const { category } = await mkWorld();
    const r = await mkNote(alice, category.id, { title: 'Old', topic: 'graphs', content: 'keep me' });
    const res = await alice.patch(`/api/categories/${category.id}/resources/${r.id}`).send({ title: 'New' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ title: 'New', topic: 'graphs', content: 'keep me' });
  });

  it('clears optional fields with empty strings and validates edits', async () => {
    const { category } = await mkWorld();
    const r = await mkNote(alice, category.id, { topic: 'graphs', url: 'example.com' });
    const base = `/api/categories/${category.id}/resources/${r.id}`;
    const cleared = await alice.patch(base).send({ topic: '', url: '' });
    expect(cleared.body.topic).toBeNull();
    expect(cleared.body.url).toBeNull();
    expect((await alice.patch(base).send({ title: '' })).status).toBe(400);
    expect((await alice.patch(base).send({ url: 'javascript:x' })).status).toBe(400);
  });

  it('refuses manual revision dates (the scheduler owns them)', async () => {
    const { category } = await mkWorld();
    const r = await mkNote(alice, category.id);
    const base = `/api/categories/${category.id}/resources/${r.id}`;
    for (const body of [{ dateRevised: '2026-05-01T00:00:00.000Z' }, { dateRevised: null }, { nextReviewDate: '2026-05-01T00:00:00.000Z' }]) {
      const res = await alice.patch(base).send(body);
      expect(res.status).toBe(400);
      expect(res.body.error).toMatch(/Rate the resource instead/);
    }
    const fresh = await prisma.resource.findUnique({ where: { id: r.id } });
    expect(fresh.dateRevised).toBeNull();
    expect(fresh.nextReviewDate).toBeNull();
  });

  it('deletes a resource; other users cannot update or delete it', async () => {
    const { category } = await mkWorld();
    const r = await mkNote(alice, category.id);
    const base = `/api/categories/${category.id}/resources/${r.id}`;
    expect((await bob.patch(base).send({ title: 'x' })).status).toBe(404);
    expect((await bob.delete(base)).status).toBe(404);
    expect(await prisma.resource.count()).toBe(1);
    expect((await alice.delete(base)).status).toBe(204);
    expect(await prisma.resource.count()).toBe(0);
  });
});

// ------------------------------------------------------------------ uploads

describe('resources: file uploads', () => {
  it('uploads a PDF: stores the file, auto-fills topic and summary from AI', async () => {
    const { category } = await mkWorld();
    const res = await upload(alice, category.id, osPdf(), { title: 'OS notes' });

    expect(res.status).toBe(201);
    expect(res.body.mimeType).toBe('application/pdf');
    expect(res.body.fileName).toBe('notes.pdf');
    expect(res.body.fileSize).toBeGreaterThan(1000);
    expect(res.body.fileUrl).toMatch(/^https:\/\/test\.supabase\.co\/storage\/v1\/object\/sign\/resources\/resources\/.+-notes\.pdf\?token=/);
    expect(res.body).not.toHaveProperty('storageKey');
    expect(res.body).not.toHaveProperty('filePath');
    expect(res.body.topic).toBe('Fake Topic');
    expect(res.body.summary).toContain('Summary:');
    expect(fakeStorage.files.size).toBe(1);
  });

  it('never overrides a topic the user typed', async () => {
    const { category } = await mkWorld();
    const res = await upload(alice, category.id, osPdf(), { topic: 'My own topic' });
    expect(res.body.topic).toBe('My own topic');
    expect(res.body.summary).toBeTruthy();
  });

  it('sanitizes awkward filenames for the storage key but keeps the display name', async () => {
    const { category } = await mkWorld();
    const nasty = '26TS13_[SRIB-PRISM] Methods & Privacy (3) (1).pdf';
    const res = await upload(alice, category.id, osPdf(), { filename: nasty });
    expect(res.status).toBe(201);
    expect(res.body.fileName).toBe(nasty);
    const [key] = fakeStorage.calls.uploads;
    expect(key).toMatch(/^resources\/[0-9a-f-]{36}-[a-zA-Z0-9._-]+\.pdf$/);
  });

  it('preserves non-ASCII display filenames', async () => {
    const { category } = await mkWorld();
    const res = await upload(alice, category.id, osPdf(), { filename: 'résumé-финал.pdf' });
    expect(res.status).toBe(201);
    expect(res.body.fileName).toBe('résumé-финал.pdf');
  });

  it('runs Vision OCR on images: blank images stay empty, study diagrams get AI summary + semantic index', async () => {
    const { category } = await mkWorld();
    const blankPng = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
      'base64',
    );
    const blankRes = await upload(alice, category.id, blankPng, { filename: 'blank.png', contentType: 'image/png' });
    expect(blankRes.status).toBe(201);
    expect(blankRes.body).toMatchObject({ mimeType: 'image/png', summary: null, topic: null });
    expect(fakeAi.state.visionCalls).toBe(1);

    const diagramPng = Buffer.concat([
      blankPng,
      Buffer.from('VISION: Consistent hashing ring with virtual nodes and shard replication'),
    ]);
    const diagRes = await upload(alice, category.id, diagramPng, {
      title: 'Sharding Diagram',
      filename: 'sharding.png',
      contentType: 'image/png',
    });
    expect(diagRes.status).toBe(201);
    expect(diagRes.body.topic).toBe('Visual Topic');
    expect(diagRes.body.summary).toContain('Vision summary:');

    await waitForBackgroundJobs();
    const hits = await alice.get('/api/search/semantic?q=consistent hashing virtual nodes');
    expect(hits.body[0]?.id).toBe(diagRes.body.id);
  });

  it('extracts text, AI summary, and semantic chunks from DOCX, PPTX, and Markdown uploads', async () => {
    const { category } = await mkWorld();
    const docx = makeDocx([
      'Two-Phase Commit Protocol in Distributed Databases',
      'Coordinator asks all participants to prepare before broadcasting the final commit or abort decision.',
    ]);
    const docxRes = await upload(alice, category.id, docx, {
      title: '2PC Notes',
      filename: '2pc.docx',
      contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    });
    expect(docxRes.status).toBe(201);
    expect(docxRes.body.topic).toBe('Fake Topic');
    expect(docxRes.body.summary).toContain('Summary:');

    const pptx = makePptx([
      ['Bloom Filters Overview', 'Probabilistic space-efficient data structure testing set membership with zero false negatives.'],
    ]);
    const pptxRes = await upload(alice, category.id, pptx, {
      title: 'Bloom Slides',
      filename: 'bloom.pptx',
      contentType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    });
    expect(pptxRes.status).toBe(201);
    expect(pptxRes.body.summary).toContain('Summary:');

    await waitForBackgroundJobs();
    const search = await alice.get('/api/search/semantic?q=Bloom probabilistic false negatives');
    expect(search.body[0]?.id).toBe(pptxRes.body.id);
  });

  it('still saves a PDF that has no usable text (summary simply stays empty)', async () => {
    const { category } = await mkWorld();
    const res = await upload(alice, category.id, makePdf(['hi']), { title: 'scan' });
    expect(res.status).toBe(201);
    expect(res.body.summary).toBeNull();
    expect(res.body.fileUrl).toBeTruthy();
  });

  it('rejects a missing title before touching storage', async () => {
    const { category } = await mkWorld();
    const res = await upload(alice, category.id, osPdf(), { title: '' });
    expect(res.status).toBe(400);
    expect(fakeStorage.calls.uploads).toHaveLength(0);
  });

  it('rejects uploads into a category the user does not own, before storing anything', async () => {
    const { category } = await mkWorld(alice);
    const res = await upload(bob, category.id, osPdf());
    expect(res.status).toBe(404);
    expect(fakeStorage.calls.uploads).toHaveLength(0);
  });

  it('fails cleanly (500, no row) when storage is down', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { category } = await mkWorld();
    fakeStorage.failures.upload = true;
    const res = await upload(alice, category.id, osPdf());
    expect(res.status).toBe(500);
    expect(res.body.error).toBe('File upload failed');
    expect(await prisma.resource.count()).toBe(0);
  });

  it('removes the stored file if the database insert fails (no orphans)', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { category } = await mkWorld();
    // A NUL byte passes validation but Postgres rejects it, giving a genuine DB failure after the upload succeeded.
    const res = await upload(alice, category.id, osPdf(), { title: 'bad\u0000title' });
    expect(res.status).toBe(500);
    expect(res.body.error).toBe('Failed to create resource');
    expect(await prisma.resource.count()).toBe(0);
    expect(fakeStorage.calls.uploads).toHaveLength(1);
    expect(fakeStorage.calls.deletes).toEqual(fakeStorage.calls.uploads);
    expect(fakeStorage.files.size).toBe(0);
  });

  it('rejects files over 50MB with 413 and a readable message', async () => {
    const { category } = await mkWorld();
    const big = Buffer.alloc(51 * 1024 * 1024, 1);
    const res = await upload(alice, category.id, big, { filename: 'huge.bin', contentType: 'application/octet-stream' });
    expect(res.status).toBe(413);
    expect(res.body.error).toMatch(/50MB/);
    expect(fakeStorage.calls.uploads).toHaveLength(0);
  });

  it('rejects a second file field with 400', async () => {
    const { category } = await mkWorld();
    const res = await alice
      .post(`/api/categories/${category.id}/resources`)
      .field('title', 'two files')
      .attach('file', osPdf(), { filename: 'a.pdf', contentType: 'application/pdf' })
      .attach('other', osPdf(), { filename: 'b.pdf', contentType: 'application/pdf' });
    expect(res.status).toBe(400);
  });

  it('deleting a resource also deletes its stored file', async () => {
    const { category } = await mkWorld();
    const r = (await upload(alice, category.id, osPdf())).body;
    const [key] = fakeStorage.calls.uploads;
    expect((await alice.delete(`/api/categories/${category.id}/resources/${r.id}`)).status).toBe(204);
    expect(fakeStorage.calls.deletes).toEqual([key]);
    expect(fakeStorage.files.size).toBe(0);
  });

  it('still deletes the row when storage cleanup fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { category } = await mkWorld();
    const r = (await upload(alice, category.id, osPdf())).body;
    fakeStorage.failures.delete = true;
    expect((await alice.delete(`/api/categories/${category.id}/resources/${r.id}`)).status).toBe(204);
    expect(await prisma.resource.count()).toBe(0);
  });
});

// ------------------------------------------------------------------ storage cleanup on cascade

describe('storage cleanup when deleting subjects and categories', () => {
  async function seed() {
    const { subject, category } = await mkWorld();
    const other = await mkCategory(alice, subject.id, 'links');
    await upload(alice, category.id, osPdf(), { title: 'one', filename: 'one.pdf' });
    await upload(alice, other.id, osPdf(), { title: 'two', filename: 'two.pdf' });
    await mkNote(alice, category.id, { title: 'plain note' });
    await waitForBackgroundJobs();
    return { subject, category, other };
  }

  it('deleting a subject removes every file beneath it', async () => {
    const { subject } = await seed();
    expect(fakeStorage.files.size).toBe(2);
    expect((await alice.delete(`/api/subjects/${subject.id}`)).status).toBe(204);
    expect(fakeStorage.files.size).toBe(0);
    expect(fakeStorage.calls.deletes).toHaveLength(2);
    expect(await prisma.resource.count()).toBe(0);
    expect(await prisma.resourceChunk.count()).toBe(0);
  });

  it('deleting a category removes only its own files', async () => {
    const { subject, category } = await seed();
    expect((await alice.delete(`/api/subjects/${subject.id}/categories/${category.id}`)).status).toBe(204);
    expect(fakeStorage.files.size).toBe(1);
    expect(await prisma.resource.count()).toBe(1);
  });

  it('succeeds even if storage cleanup fails (rows are already gone)', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { subject } = await seed();
    fakeStorage.failures.delete = true;
    expect((await alice.delete(`/api/subjects/${subject.id}`)).status).toBe(204);
    expect(await prisma.subject.count()).toBe(0);
  });
});

// ------------------------------------------------------------------ summarize

describe('POST /resources/:id/summarize', () => {
  const url = (cid, rid) => `/api/categories/${cid}/resources/${rid}/summarize`;

  it('regenerates the summary for a stored PDF and fills a blank topic', async () => {
    const { category } = await mkWorld();
    const r = (await upload(alice, category.id, osPdf(), { topic: '' })).body;
    await prisma.resource.update({ where: { id: r.id }, data: { summary: null, topic: null } });

    const res = await alice.post(url(category.id, r.id));
    expect(res.status).toBe(200);
    expect(res.body.summary).toContain('Summary:');
    expect(res.body.topic).toBe('Fake Topic');
  });

  it('keeps an existing topic', async () => {
    const { category } = await mkWorld();
    const r = (await upload(alice, category.id, osPdf(), { topic: 'Mine' })).body;
    const res = await alice.post(url(category.id, r.id));
    expect(res.body.topic).toBe('Mine');
  });

  it('works on any file resource (PDF, Office, text, image) and rejects non-file notes', async () => {
    const { category } = await mkWorld();
    const note = await mkNote(alice, category.id);
    expect((await alice.post(url(category.id, note.id))).status).toBe(400);

    const md = Buffer.from(
      '# Event Loop Architecture\nMicrotasks (Promises) always drain completely before the next macrotask timer or I/O callback runs.',
    );
    const fileRes = (await upload(alice, category.id, md, { filename: 'event-loop.md', topic: '' })).body;
    await prisma.resource.update({ where: { id: fileRes.id }, data: { summary: null, topic: null } });
    const summarized = await alice.post(url(category.id, fileRes.id));
    expect(summarized.status).toBe(200);
    expect(summarized.body.summary).toContain('Summary:');
    expect(summarized.body.topic).toBe('Fake Topic');
  });

  it('404s for other users', async () => {
    const { category } = await mkWorld();
    const r = (await upload(alice, category.id, osPdf())).body;
    expect((await bob.post(url(category.id, r.id))).status).toBe(404);
  });

  it('explains when a PDF has no extractable text (422)', async () => {
    const { category } = await mkWorld();
    const r = (await upload(alice, category.id, makePdf(['hi']))).body;
    const res = await alice.post(url(category.id, r.id));
    expect(res.status).toBe(422);
    expect(res.body.error).toMatch(/little or no extractable text/);
  });

  it('returns 422 when the model answered but produced no summary', async () => {
    const { category } = await mkWorld();
    const pdf = makePdf(['EMPTYSUMMARY content that is definitely long enough to pass the length guard here.']);
    const r = (await upload(alice, category.id, pdf)).body;
    const res = await alice.post(url(category.id, r.id));
    expect(res.status).toBe(422);
    expect(res.body.error).toBe('Could not generate a summary for this file');
  });

  it('returns 503 AI_UNAVAILABLE (not 422) when the AI service itself failed', async () => {
    const { category } = await mkWorld();
    const pdf = makePdf(['AIOUTAGE content that is definitely long enough to pass the length guard here.']);
    const r = (await upload(alice, category.id, pdf)).body;
    expect(r.summary).toBeNull(); // the upload still succeeded without AI
    const res = await alice.post(url(category.id, r.id));
    expect(res.status).toBe(503);
    expect(res.body).toMatchObject({ code: 'AI_UNAVAILABLE' });
  });

  it('returns 502 when the file cannot be read from storage', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { category } = await mkWorld();
    const r = (await upload(alice, category.id, osPdf())).body;
    fakeStorage.failures.download = true;
    expect((await alice.post(url(category.id, r.id))).status).toBe(502);
  });
});

// ------------------------------------------------------------------ spaced repetition

describe('spaced repetition: rating and the revision queue', () => {
  const rate = (user, cid, rid, rating) =>
    user.post(`/api/categories/${cid}/resources/${rid}/rate`).send({ rating });

  it('a brand-new resource is due immediately', async () => {
    const { category } = await mkWorld();
    const r = await mkNote(alice, category.id);
    const queue = await alice.get('/api/revision');
    expect(queue.body.map((x) => x.id)).toEqual([r.id]);
    expect(queue.body[0].category.subject.name).toBe('DSA');
  });

  it('rating "good" schedules it for tomorrow and removes it from today\'s queue', async () => {
    const { category } = await mkWorld();
    const r = await mkNote(alice, category.id);
    const res = await rate(alice, category.id, r.id, 'good');

    expect(res.status).toBe(200);
    expect(res.body.intervalDays).toBe(1);
    expect(res.body.easeFactor).toBe(2.5);
    expect(res.body.dateRevised).toBeTruthy();
    const days = (new Date(res.body.nextReviewDate) - Date.now()) / 86400000;
    expect(days).toBeGreaterThan(0.99);
    expect(days).toBeLessThan(1.01);

    expect((await alice.get('/api/revision')).body).toEqual([]);
  });

  it('intervals grow on repeated success and reset on "again"', async () => {
    const { category } = await mkWorld();
    const r = await mkNote(alice, category.id);
    const seen = [];
    for (let i = 0; i < 4; i++) {
      seen.push((await rate(alice, category.id, r.id, 'good')).body.intervalDays);
    }
    expect(seen).toEqual([1, 3, 8, 20]);

    const lapse = await rate(alice, category.id, r.id, 'again');
    expect(lapse.body.intervalDays).toBe(0);
    expect(lapse.body.easeFactor).toBe(2.3);
    expect((await alice.get('/api/revision')).body.map((x) => x.id)).toContain(r.id);
  });

  it('persists easy / hard adjustments to the ease factor and keeps hard cards in revision queue', async () => {
    const { category } = await mkWorld();
    const a = await mkNote(alice, category.id, { title: 'a' });
    const b = await mkNote(alice, category.id, { title: 'b' });
    expect((await rate(alice, category.id, a.id, 'easy')).body.easeFactor).toBe(2.65);
    const hardRes = await rate(alice, category.id, b.id, 'hard');
    expect(hardRes.body.easeFactor).toBe(2.35);
    expect(hardRes.body.intervalDays).toBe(0);
    const queueIds = (await alice.get('/api/revision')).body.map((x) => x.id);
    expect(queueIds).not.toContain(a.id);
    expect(queueIds).toContain(b.id);
  });

  it('rejects invalid or missing ratings and leaves the resource untouched', async () => {
    const { category } = await mkWorld();
    const r = await mkNote(alice, category.id);
    expect((await rate(alice, category.id, r.id, 'perfect')).status).toBe(400);
    expect((await alice.post(`/api/categories/${category.id}/resources/${r.id}/rate`).send({})).status).toBe(400);
    const fresh = await prisma.resource.findUnique({ where: { id: r.id } });
    expect(fresh.intervalDays).toBe(0);
    expect(fresh.nextReviewDate).toBeNull();
  });

  it("won't let other users rate your resources", async () => {
    const { category } = await mkWorld();
    const r = await mkNote(alice, category.id);
    expect((await rate(bob, category.id, r.id, 'good')).status).toBe(404);
  });

  it('queue holds only due items: never-scheduled first, then oldest overdue; future ones hidden', async () => {
    const { category } = await mkWorld();
    const fresh = await mkNote(alice, category.id, { title: 'fresh' });
    const old = await mkNote(alice, category.id, { title: 'overdue-3d' });
    const recent = await mkNote(alice, category.id, { title: 'overdue-1d' });
    const future = await mkNote(alice, category.id, { title: 'later' });
    const day = 86400000;
    const sched = (id, offsetDays) =>
      prisma.resource.update({
        where: { id },
        data: { dateRevised: new Date(Date.now() - 5 * day), nextReviewDate: new Date(Date.now() + offsetDays * day) },
      });
    await sched(old.id, -3);
    await sched(recent.id, -1);
    await sched(future.id, 2);

    const queue = await alice.get('/api/revision');
    expect(queue.body.map((x) => x.title)).toEqual(['fresh', 'overdue-3d', 'overdue-1d']);
    expect(queue.body[0].id).toBe(fresh.id);
  });

  it('queues are private per user', async () => {
    const a = await mkWorld(alice);
    await mkNote(alice, a.category.id);
    expect((await bob.get('/api/revision')).body).toEqual([]);
  });
});

// ------------------------------------------------------------------ keyword search

describe('keyword search', () => {
  it('matches title or topic, case-insensitively, across subjects', async () => {
    const dsa = await mkWorld(alice, 'DSA', 'notes');
    const os = await mkWorld(alice, 'OS', 'pdf');
    await mkNote(alice, dsa.category.id, { title: 'Sliding window', topic: 'arrays' });
    await mkNote(alice, os.category.id, { title: 'Scheduling', topic: 'Deadlock' });
    await mkNote(alice, os.category.id, { title: 'Unrelated', topic: 'misc' });

    const byTitle = await alice.get('/api/search?q=SLIDING');
    expect(byTitle.body.map((r) => r.title)).toEqual(['Sliding window']);
    expect(byTitle.body[0].category.subject.name).toBe('DSA');
    expect(byTitle.body[0].category.name).toBe('notes');

    const byTopic = await alice.get('/api/search?q=deadlock');
    expect(byTopic.body.map((r) => r.title)).toEqual(['Scheduling']);
  });

  it('returns [] for empty queries and never leaks other users\' data', async () => {
    const a = await mkWorld(alice);
    await mkNote(alice, a.category.id, { title: 'Secret plan' });
    expect((await alice.get('/api/search?q=')).body).toEqual([]);
    expect((await alice.get('/api/search')).body).toEqual([]);
    expect((await bob.get('/api/search?q=secret')).body).toEqual([]);
  });

  it('treats SQL-ish and wildcard input as plain text', async () => {
    const a = await mkWorld(alice);
    await mkNote(alice, a.category.id, { title: "Robert'); DROP TABLE Resource;--" });
    const res = await alice.get(`/api/search?q=${encodeURIComponent("'); DROP TABLE")}`);
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(1);
    expect(await prisma.resource.count()).toBe(1);
  });
});

// ------------------------------------------------------------------ semantic search

describe('indexing and semantic search (real Postgres + pgvector)', () => {
  const chunkCount = (resourceId) => prisma.resourceChunk.count({ where: { resourceId } });

  it('indexes an uploaded PDF into chunks with 768-dim vectors', async () => {
    const { category } = await mkWorld();
    const r = (await upload(alice, category.id, osPdf())).body;
    await waitForBackgroundJobs();
    expect(await chunkCount(r.id)).toBeGreaterThan(0);

    const [{ dims }] = await prisma.$queryRaw`SELECT vector_dims(embedding) AS dims FROM "ResourceChunk" LIMIT 1`;
    expect(Number(dims)).toBe(768);
  });

  it('indexes notes from their own text, and re-indexes when edited', async () => {
    const { category } = await mkWorld();
    const n = await mkNote(alice, category.id, { title: 'Graphs', content: 'Breadth first search explores neighbours level by level.' });
    await waitForBackgroundJobs();
    const before = await prisma.resourceChunk.findMany({ where: { resourceId: n.id } });
    expect(before.length).toBeGreaterThan(0);
    expect(before[0].content).toContain('Breadth first search');

    await alice.patch(`/api/categories/${category.id}/resources/${n.id}`).send({ content: 'Dijkstra finds shortest paths with a priority queue.' });
    await waitForBackgroundJobs();
    const after = await prisma.resourceChunk.findMany({ where: { resourceId: n.id } });
    expect(after.map((c) => c.content).join(' ')).toContain('Dijkstra');
    expect(after.map((c) => c.content).join(' ')).not.toContain('Breadth first');
  });

  it('ranks the conceptually matching resource first and explains the match', async () => {
    const os = await mkWorld(alice, 'OS', 'notes');
    const sql = await mkWorld(alice, 'SQL', 'notes');
    const g = await mkWorld(alice, 'Graphs', 'notes');
    await mkNote(alice, os.category.id, { title: 'Deadlock', content: 'Deadlock needs mutual exclusion, hold and wait, no preemption and circular wait.' });
    await mkNote(alice, sql.category.id, { title: 'Joins', content: 'An inner join returns rows with matching keys in both tables.' });
    await mkNote(alice, g.category.id, { title: 'BFS', content: 'Breadth first search visits vertices level by level using a queue.' });
    await waitForBackgroundJobs();

    const res = await alice.get('/api/search/semantic?q=circular wait and mutual exclusion');
    expect(res.status).toBe(200);
    expect(res.body[0]).toMatchObject({ title: 'Deadlock', subjectName: 'OS', categoryName: 'notes' });
    expect(res.body[0].matchedChunk).toContain('circular wait');
    expect(res.body[0].categoryId).toBe(os.category.id);
    expect(typeof res.body[0].distance).toBe('number');

    const joins = await alice.get('/api/search/semantic?q=inner join matching keys');
    expect(joins.body[0].title).toBe('Joins');

    const distances = res.body.map((r) => r.distance);
    expect(distances).toEqual([...distances].sort((a, b) => a - b));
  });

  it('returns each resource once even when many of its chunks match', async () => {
    const { category } = await mkWorld();
    const lines = Array.from({ length: 80 }, (_, i) => `Fact ${i}: deadlock prevention breaks one of the Coffman conditions.`);
    const r = (await upload(alice, category.id, makePdf(lines))).body;
    await waitForBackgroundJobs();
    expect(await chunkCount(r.id)).toBeGreaterThan(3);

    const res = await alice.get('/api/search/semantic?q=deadlock Coffman conditions');
    expect(res.body.filter((x) => x.id === r.id)).toHaveLength(1);
  });

  it('never returns another user\'s content', async () => {
    const a = await mkWorld(alice);
    await mkNote(alice, a.category.id, { title: 'Alice secret', content: 'Quantum chromodynamics lecture notes.' });
    await waitForBackgroundJobs();
    expect((await bob.get('/api/search/semantic?q=quantum chromodynamics')).body).toEqual([]);
    expect((await alice.get('/api/search/semantic?q=quantum chromodynamics')).body).toHaveLength(1);
  });

  it('handles empty, oversized and unavailable-embedding cases', async () => {
    expect((await alice.get('/api/search/semantic?q=')).body).toEqual([]);
    expect((await alice.get(`/api/search/semantic?q=${'a'.repeat(501)}`)).status).toBe(400);

    vi.spyOn(console, 'error').mockImplementation(() => {});
    fakeAi.state.embeddingsDown = true;
    expect((await alice.get('/api/search/semantic?q=deadlock')).status).toBe(503);
  });

  it('deleting a resource removes its chunks', async () => {
    const { category } = await mkWorld();
    const n = await mkNote(alice, category.id, { title: 'Temp', content: 'Some content worth indexing for search.' });
    await waitForBackgroundJobs();
    expect(await chunkCount(n.id)).toBeGreaterThan(0);
    await alice.delete(`/api/categories/${category.id}/resources/${n.id}`);
    expect(await prisma.resourceChunk.count()).toBe(0);
  });

  it('an embedding outage never blocks uploads, and "summarize" can rebuild the index later', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { category } = await mkWorld();
    fakeAi.state.embeddingsDown = true;
    const r = (await upload(alice, category.id, osPdf())).body;
    await waitForBackgroundJobs();
    expect(r.id).toBeTruthy();
    expect(await chunkCount(r.id)).toBe(0);

    fakeAi.state.embeddingsDown = false;
    const res = await alice.post(`/api/categories/${category.id}/resources/${r.id}/summarize`);
    expect(res.status).toBe(200);
    await waitForBackgroundJobs();
    expect(await chunkCount(r.id)).toBeGreaterThan(0);
  });

  it('a failed re-index keeps the previous chunks (embeddings are computed before deleting)', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { category } = await mkWorld();
    const n = await mkNote(alice, category.id, { title: 'Keep', content: 'Original indexed content for this note.' });
    await waitForBackgroundJobs();
    const before = await chunkCount(n.id);

    fakeAi.state.embeddingsDown = true;
    await alice.patch(`/api/categories/${category.id}/resources/${n.id}`).send({ content: 'Edited while embeddings are down.' });
    await waitForBackgroundJobs();
    expect(await chunkCount(n.id)).toBe(before);
  });
});

// ------------------------------------------------------------------ tasks

describe('tasks', () => {
  it('creates and lists tasks ordered by date', async () => {
    await alice.post('/api/tasks').send({ title: 'later', date: '2026-03-05' });
    await alice.post('/api/tasks').send({ title: 'sooner', date: '2026-03-04' });
    const list = await alice.get('/api/tasks');
    expect(list.body.map((t) => t.title)).toEqual(['sooner', 'later']);
    expect(list.body[0]).toMatchObject({ completed: false, userId: 'user-alice' });
    expect(list.body[0].date).toBe('2026-03-04T00:00:00.000Z');
  });

  it('validates input', async () => {
    expect((await alice.post('/api/tasks').send({ date: '2026-03-04' })).status).toBe(400);
    expect((await alice.post('/api/tasks').send({ title: 'x' })).status).toBe(400);
    expect((await alice.post('/api/tasks').send({ title: 'x', date: 'not-a-date' })).status).toBe(400);
    expect((await alice.post('/api/tasks').send({ title: 'x'.repeat(201), date: '2026-03-04' })).status).toBe(400);
  });

  it('toggles completion both ways', async () => {
    const t = (await alice.post('/api/tasks').send({ title: 'revise graphs', date: '2026-03-04' })).body;
    expect((await alice.patch(`/api/tasks/${t.id}/toggle`)).body.completed).toBe(true);
    expect((await alice.patch(`/api/tasks/${t.id}/toggle`)).body.completed).toBe(false);
  });

  it('edits title and date', async () => {
    const t = (await alice.post('/api/tasks').send({ title: 'old', date: '2026-03-04' })).body;
    const res = await alice.patch(`/api/tasks/${t.id}`).send({ title: 'new', date: '2026-04-01' });
    expect(res.body).toMatchObject({ title: 'new', date: '2026-04-01T00:00:00.000Z' });
    expect((await alice.patch(`/api/tasks/${t.id}`).send({ title: ' ' })).status).toBe(400);
    expect((await alice.patch(`/api/tasks/${t.id}`).send({ date: 'bad' })).status).toBe(400);
  });

  it('deletes tasks', async () => {
    const t = (await alice.post('/api/tasks').send({ title: 'x', date: '2026-03-04' })).body;
    expect((await alice.delete(`/api/tasks/${t.id}`)).status).toBe(204);
    expect((await alice.get('/api/tasks')).body).toEqual([]);
  });

  it('is fully private per user', async () => {
    const t = (await alice.post('/api/tasks').send({ title: 'mine', date: '2026-03-04' })).body;
    expect((await bob.get('/api/tasks')).body).toEqual([]);
    expect((await bob.patch(`/api/tasks/${t.id}/toggle`)).status).toBe(404);
    expect((await bob.patch(`/api/tasks/${t.id}`).send({ title: 'x' })).status).toBe(404);
    expect((await bob.delete(`/api/tasks/${t.id}`)).status).toBe(404);
    expect((await alice.get('/api/tasks')).body[0].completed).toBe(false);
  });
});

// ------------------------------------------------------------------ AI interview prep (Part 2)

describe('AI interview prep: RAG chat, mock quiz, answer critique, and atomic flashcards', () => {
  it('POST /api/ai/chat answers from owned chunks with citations and blocks foreign scopes', async () => {
    const { subject, category } = await mkWorld(alice, 'OS', 'deadlocks');
    await mkNote(alice, category.id, {
      title: 'Coffman Conditions',
      topic: 'Deadlock',
      content: 'Deadlock requires mutual exclusion, hold and wait, no preemption, and circular wait.',
    });
    await waitForBackgroundJobs();

    const chat = await alice.post('/api/ai/chat').send({ question: 'What conditions cause deadlock?' });
    expect(chat.status).toBe(200);
    expect(chat.body.answer).toContain('Coffman Conditions');
    expect(chat.body.sources[0]).toMatchObject({
      title: 'Coffman Conditions',
      subjectName: 'OS',
      categoryName: 'deadlocks',
      categoryId: category.id,
    });
    expect(chat.body.followUps.length).toBeGreaterThan(0);

    // Cross-user isolation: bob cannot query alice's subject or category
    expect((await bob.post('/api/ai/chat').send({ question: 'deadlock', subjectId: subject.id })).status).toBe(404);
    expect((await alice.post('/api/ai/chat').send({ question: '   ' })).status).toBe(400);
  });

  it('POST /api/ai/quiz and /api/ai/quiz/evaluate run a grounded mock interview round', async () => {
    const { category } = await mkWorld(alice, 'DSA', 'graphs');
    expect((await alice.post('/api/ai/quiz').send({ categoryId: category.id })).status).toBe(422);

    await mkNote(alice, category.id, {
      title: 'Dijkstra Shortest Path',
      topic: 'Graphs',
      content: 'Uses a min-heap for non-negative edge weights in O((V+E) log V).',
    });
    await waitForBackgroundJobs();

    const quiz = await alice.post('/api/ai/quiz').send({ categoryId: category.id, count: 3, difficulty: 'deep-dive' });
    expect(quiz.status).toBe(200);
    expect(quiz.body.questions[0]).toMatchObject({
      sourceTitle: 'Dijkstra Shortest Path',
      categoryId: category.id,
    });

    const evalRes = await alice.post('/api/ai/quiz/evaluate').send({
      question: quiz.body.questions[0].question,
      answer: 'Greedy min-heap relaxation fails when negative edges shrink an already popped node.',
      keyPoints: quiz.body.questions[0].keyPoints,
    });
    expect(evalRes.status).toBe(200);
    expect(evalRes.body).toMatchObject({ verdict: 'Strong', score: 8 });
  });

  it('POST /categories/:id/resources/:id/flashcards creates atomic Q&A cards in the category', async () => {
    const { category } = await mkWorld(alice, 'System Design', 'caching');
    const source = await mkNote(alice, category.id, {
      title: 'Caching Strategies',
      topic: 'Caching',
      content: 'Write-through writes to cache and DB synchronously; write-back batches DB writes asynchronously.',
    });
    await waitForBackgroundJobs();

    const res = await alice.post(`/api/categories/${category.id}/resources/${source.id}/flashcards`).send({ count: 3 });
    expect(res.status).toBe(201);
    expect(res.body.count).toBe(3);
    expect(res.body.cards[0].title).toMatch(/^Q: /);
    expect((await bob.post(`/api/categories/${category.id}/resources/${source.id}/flashcards`).send({})).status).toBe(404);
  });

  it('extracts public web links for auto-summary, pgvector semantic search, /summarize, and /flashcards', async () => {
    const { category } = await mkWorld(alice, 'DSA', 'links');
    const articleUrl = 'https://cp-algorithms.com/graph/dijkstra.html';
    fakeWeb.pages.set(articleUrl, {
      ok: true,
      title: 'Dijkstra on Sparse Graphs',
      text: 'Dijkstra algorithm computes single-source shortest paths on graphs with non-negative edge weights using a priority queue in O((V + E) log V).',
    });

    const created = await alice.post(`/api/categories/${category.id}/resources`).send({
      title: 'CP-Algorithms Dijkstra',
      url: articleUrl,
    });
    expect(created.status).toBe(201);
    expect(created.body.topic).toBe('Fake Topic');
    expect(created.body.summary).toContain('Summary:');

    await waitForBackgroundJobs();
    const hits = await alice.get('/api/search/semantic?q=single-source shortest paths non-negative');
    expect(hits.body[0]?.id).toBe(created.body.id);

    // Re-summarize works on link-only cards too
    const resum = await alice.post(`/api/categories/${category.id}/resources/${created.body.id}/summarize`);
    expect(resum.status).toBe(200);
    expect(resum.body.summary).toContain('Summary:');

    // Flashcards generation works on link-only cards
    const fc = await alice.post(`/api/categories/${category.id}/resources/${created.body.id}/flashcards`).send({ count: 2 });
    expect(fc.status).toBe(201);
    expect(fc.body.cards.length).toBeGreaterThan(0);
  });
});

// ------------------------------------------------------------------ coding hub (leetcode 3-day tracker & project ideas)

describe('coding workspace: 3-day practice tracker and project ideas', () => {
  it('logs a coding question with an automatic 3-day review date, reviews it, and isolates per user', async () => {
    const created = await alice.post('/api/coding/problems').send({
      title: 'LC 146 · LRU Cache',
      difficulty: 'medium',
      pattern: 'Hash Map + Doubly Linked List',
      platformUrl: 'leetcode.com/problems/lru-cache',
      notes: 'Keep sentinel head and tail nodes to avoid null checks.',
    });
    expect(created.status).toBe(201);
    expect(created.body.platformUrl).toBe('https://leetcode.com/problems/lru-cache');
    expect(created.body.status).toBe('scheduled');
    const days = (new Date(created.body.nextReviewDate) - Date.now()) / 86400000;
    expect(days).toBeGreaterThan(2.98);
    expect(days).toBeLessThan(3.02);

    expect((await bob.get('/api/coding/problems')).body).toEqual([]);
    expect((await bob.delete(`/api/coding/problems/${created.body.id}`)).status).toBe(404);

    const reviewedAgain = await alice
      .post(`/api/coding/problems/${created.body.id}/review`)
      .send({ action: 'again' });
    expect(reviewedAgain.status).toBe(200);
    expect(reviewedAgain.body.reviewCount).toBe(1);
    expect(reviewedAgain.body.status).toBe('scheduled');

    const mastered = await alice
      .post(`/api/coding/problems/${created.body.id}/review`)
      .send({ action: 'mastered' });
    expect(mastered.body.status).toBe('mastered');
    expect(mastered.body.nextReviewDate).toBeNull();
  });

  it('stores project ideas with tech stack tags and related build resources', async () => {
    const created = await alice.post('/api/coding/projects').send({
      title: 'Realtime Collaborative Codepad',
      status: 'planning',
      techStack: 'React, Yjs, WebSockets, Postgres',
      description: 'CRDT-backed collaborative interview editor.',
      resources: [
        { title: 'Yjs CRDT Docs', url: 'docs.yjs.dev', note: 'Shared types reference' },
      ],
    });
    expect(created.status).toBe(201);
    expect(created.body.techStack).toEqual(['React', 'Yjs', 'WebSockets', 'Postgres']);
    expect(created.body.resources[0]).toMatchObject({
      title: 'Yjs CRDT Docs',
      url: 'https://docs.yjs.dev',
      note: 'Shared types reference',
    });

    expect((await bob.get('/api/coding/projects')).body).toEqual([]);
    expect((await bob.patch(`/api/coding/projects/${created.body.id}`).send({ status: 'shipped' })).status).toBe(404);

    const updated = await alice
      .patch(`/api/coding/projects/${created.body.id}`)
      .send({ status: 'building' });
    expect(updated.body.status).toBe('building');
  });
});

// ------------------------------------------------------------------ universal resource manager (inbox, pins, move, library, batch links)

describe('universal resource manager: quick capture, pins, move, library, and batch links', () => {
  it('quick-captures into auto-created Quick Inbox -> Unsorted, pins, moves folder, and isolates users', async () => {
    const captured = await alice.post('/api/inbox/capture').send({
      content: '# Useful Git Rebase Command\n```bash\ngit rebase -i HEAD~3\n```',
      topic: 'git',
    });
    expect(captured.status).toBe(201);
    expect(captured.body.title).toBe('Useful Git Rebase Command');
    expect(captured.body.category.subject.name).toBe('Quick Inbox');
    expect(captured.body.category.name).toBe('Unsorted');

    // Pinning toggles and isolates per user
    expect((await bob.post(`/api/resources/${captured.body.id}/pin`).send({})).status).toBe(404);
    const pinRes = await alice.post(`/api/resources/${captured.body.id}/pin`).send({ pinned: true });
    expect(pinRes.body).toEqual({ id: captured.body.id, pinned: true });

    const pinnedList = await alice.get('/api/resources?pinned=true');
    expect(pinnedList.body.map((r) => r.id)).toEqual([captured.body.id]);

    // Move to another folder owned by alice
    const dest = await mkWorld(alice, 'Dev Tools', 'Git');
    expect(
      (await bob.post(`/api/resources/${captured.body.id}/move`).send({ targetCategoryId: dest.category.id })).status,
    ).toBe(404);
    const moved = await alice
      .post(`/api/resources/${captured.body.id}/move`)
      .send({ targetCategoryId: dest.category.id });
    expect(moved.status).toBe(200);
    expect(moved.body.categoryId).toBe(dest.category.id);
    expect(moved.body.pinned).toBe(true);
  });

  it('batch-imports multiple tab URLs into a folder', async () => {
    const { category } = await mkWorld(alice, 'Reading List', 'Web');
    const res = await alice.post(`/api/categories/${category.id}/resources/batch-links`).send({
      rawUrls: 'https://example.com/guide-one\nhttps://example.com/guide-two',
    });
    expect(res.status).toBe(201);
    expect(res.body.count).toBe(2);
    expect(res.body.resources).toHaveLength(2);
  });

  it('creates, edits, toggles, filters by weekStart, and isolates weekly goals', async () => {
    const g1 = await alice.post('/api/tasks/weekly-goals').send({
      title: 'Finish distributed caching notes',
      weekStart: '2026-12-28',
    });
    expect(g1.status).toBe(201);
    expect(g1.body).toMatchObject({
      title: 'Finish distributed caching notes',
      weekStart: '2026-12-28',
      completed: false,
    });

    expect((await bob.get('/api/tasks/weekly-goals?weekStart=2026-12-28')).body).toEqual([]);
    expect((await bob.patch(`/api/tasks/weekly-goals/${g1.body.id}/toggle`)).status).toBe(404);

    const toggled = await alice.patch(`/api/tasks/weekly-goals/${g1.body.id}/toggle`);
    expect(toggled.body.completed).toBe(true);

    const renamed = await alice
      .patch(`/api/tasks/weekly-goals/${g1.body.id}`)
      .send({ title: 'Ship caching benchmark' });
    expect(renamed.body.title).toBe('Ship caching benchmark');

    expect((await alice.delete(`/api/tasks/weekly-goals/${g1.body.id}`)).status).toBe(204);
  });

  it('keeps To Read, Reference, and Archived items out of Revise while promoting rated cards back into Revise', async () => {
    const captured = await alice.post('/api/inbox/capture').send({
      content: 'Stripe webhook setup checklist',
    });
    expect(captured.status).toBe(201);
    expect(captured.body.status).toBe('to_read');

    // Quick-captured Read-Later items do NOT clutter the Revise flashcard queue
    expect((await alice.get('/api/revision')).body.map((r) => r.id)).not.toContain(captured.body.id);

    // Explicitly switch to study -> appears in Revise
    await alice.post(`/api/resources/${captured.body.id}/status`).send({ status: 'study' });
    expect((await alice.get('/api/revision')).body.map((r) => r.id)).toContain(captured.body.id);

    // Switch to reference -> excluded from Revise
    expect((await bob.post(`/api/resources/${captured.body.id}/status`).send({ status: 'reference' })).status).toBe(404);
    const refRes = await alice.post(`/api/resources/${captured.body.id}/status`).send({ status: 'reference' });
    expect(refRes.body).toEqual({ id: captured.body.id, status: 'reference' });
    expect((await alice.get('/api/revision')).body.map((r) => r.id)).not.toContain(captured.body.id);

    // Rating recall as Hard opts it back into active study & Revise
    await alice
      .post(`/api/categories/${captured.body.category.id}/resources/${captured.body.id}/rate`)
      .send({ rating: 'hard' });
    expect((await alice.get('/api/revision')).body.map((r) => r.id)).toContain(captured.body.id);
  });

  it('creates public read-only folder share links, lets another user clone the pack, and revokes cleanly', async () => {
    const { category } = await mkWorld(alice, 'DevOps', 'Docker Commands');
    await mkNote(alice, category.id, {
      title: 'Prune unused containers',
      topic: 'Docker',
      content: '```bash\ndocker system prune -f\n```',
    });

    expect((await bob.post(`/api/categories/${category.id}/share`)).status).toBe(404);
    const shared = await alice.post(`/api/categories/${category.id}/share`);
    expect(shared.status).toBe(201);
    expect(shared.body.shared).toBe(true);
    expect(shared.body.token).toBeTruthy();

    // Unauthenticated visitor can read the shared folder
    const pub = await anon.get(`/api/public/shares/${shared.body.token}`);
    expect(pub.status).toBe(200);
    expect(pub.body.categoryName).toBe('Docker Commands');
    expect(pub.body.resources[0].title).toBe('Prune unused containers');

    // Bob can clone the shared folder into his own workspace
    const cloned = await bob.post(`/api/public/shares/${shared.body.token}/clone`);
    expect(cloned.status).toBe(201);
    expect(cloned.body.count).toBe(1);
    const bobResources = await bob.get(`/api/categories/${cloned.body.categoryId}/resources`);
    expect(bobResources.body[0].title).toBe('Prune unused containers');
    expect(bobResources.body[0].status).toBe('reference');

    // Alice revokes sharing -> public link immediately 404s
    expect((await alice.delete(`/api/categories/${category.id}/share`)).status).toBe(204);
    expect((await anon.get(`/api/public/shares/${shared.body.token}`)).status).toBe(404);
  });

  it('schedules, snoozes, completes, deletes, and isolates timed reminders', async () => {
    const dueIso = new Date(Date.now() + 3600000).toISOString();
    const created = await alice.post('/api/reminders').send({
      title: 'Join system design mock call',
      remindAt: dueIso,
    });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({
      title: 'Join system design mock call',
      completed: false,
    });

    expect((await bob.get('/api/reminders')).body).toEqual([]);
    expect((await bob.patch(`/api/reminders/${created.body.id}/complete`).send({ completed: true })).status).toBe(404);

    const snoozed = await alice
      .patch(`/api/reminders/${created.body.id}/snooze`)
      .send({ minutes: 180 });
    expect(snoozed.status).toBe(200);
    expect(new Date(snoozed.body.remindAt).getTime()).toBeGreaterThan(Date.now() + 170 * 60000);

    const done = await alice
      .patch(`/api/reminders/${created.body.id}/complete`)
      .send({ completed: true });
    expect(done.body.completed).toBe(true);

    expect((await alice.delete(`/api/reminders/${created.body.id}`)).status).toBe(204);
  });
});
