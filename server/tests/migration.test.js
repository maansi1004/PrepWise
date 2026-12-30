import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import pg from 'pg';
import { applyMigrations } from './globalSetup.js';

// Applies migration 0 to a scratch database, inserts data shaped like a real pre-upgrade
// database, applies migration 1, and checks the data survived correctly.
const base = process.env.TEST_DATABASE_URL || 'postgresql://postgres:postgres@localhost:5432/prepall_test';
const adminUrl = base;
const scratchName = 'prepall_migration_test';
const scratchUrl = (() => { const u = new URL(base); u.pathname = `/${scratchName}`; return u.toString(); })();

let admin;
let db;

beforeAll(async () => {
  admin = new pg.Client({ connectionString: adminUrl });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${scratchName}`);
  await admin.query(`CREATE DATABASE ${scratchName}`);
  db = new pg.Client({ connectionString: scratchUrl });
  await db.connect();
  await applyMigrations(db, 0, 1); // only 0_init
});

afterAll(async () => {
  await db?.end();
  await admin.query(`DROP DATABASE IF EXISTS ${scratchName}`);
  await admin.end();
});

describe('migration 1_security_hardening upgrades existing data', () => {
  const insertResource = (id, fields) => {
    const cols = ['id', 'title', 'categoryId', 'updatedAt', ...Object.keys(fields)];
    const vals = [id, `res-${id}`, 'cat', new Date(), ...Object.values(fields)];
    return db.query(
      `INSERT INTO "Resource" (${cols.map((c) => `"${c}"`).join(',')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(',')})`,
      vals,
    );
  };

  it('seeds a pre-upgrade database', async () => {
    await db.query(`INSERT INTO "Subject"(id,name,"userId") VALUES ('sub','DSA','u1')`);
    await db.query(`INSERT INTO "Category"(id,name,"subjectId") VALUES ('cat','pdf','sub')`);
    const url = 'https://abc.supabase.co/storage/v1/object/public/resources/resources/1234-my_notes.pdf';
    await insertResource('with-file', { filePath: url, fileName: 'my notes.pdf', mimeType: 'application/pdf' });
    await insertResource('plain', {});
    // old "Mark revised" button: dateRevised set, nothing scheduled
    await insertResource('marked', { dateRevised: new Date('2026-01-10T00:00:00Z') });
    // already scheduled by the rating flow
    await insertResource('rated', { dateRevised: new Date('2026-01-10T00:00:00Z'), nextReviewDate: new Date('2026-01-20T00:00:00Z'), intervalDays: 10 });
    await applyMigrations(db, 1, 2); // now upgrade with 1_security_hardening
  });

  it('turns public URLs into storage keys and drops filePath', async () => {
    const { rows } = await db.query(`SELECT "storageKey", "fileName" FROM "Resource" WHERE id='with-file'`);
    expect(rows[0]).toEqual({ storageKey: 'resources/1234-my_notes.pdf', fileName: 'my notes.pdf' });
    const cols = (await db.query(`SELECT column_name FROM information_schema.columns WHERE table_name='Resource'`)).rows.map((r) => r.column_name);
    expect(cols).not.toContain('filePath');
    expect(cols).toEqual(expect.arrayContaining(['storageKey', 'indexVersion']));
  });

  it('gives resources that were only "marked revised" a real schedule', async () => {
    const { rows } = await db.query(`SELECT "intervalDays", "dateRevised", "nextReviewDate" FROM "Resource" WHERE id='marked'`);
    expect(rows[0].intervalDays).toBe(1);
    expect(rows[0].nextReviewDate.toISOString()).toBe('2026-01-11T00:00:00.000Z');
  });

  it('leaves already-scheduled and never-revised rows alone', async () => {
    const rated = (await db.query(`SELECT "intervalDays","nextReviewDate" FROM "Resource" WHERE id='rated'`)).rows[0];
    expect(rated.intervalDays).toBe(10);
    expect(rated.nextReviewDate.toISOString()).toBe('2026-01-20T00:00:00.000Z');
    const plain = (await db.query(`SELECT "dateRevised","nextReviewDate","indexVersion" FROM "Resource" WHERE id='plain'`)).rows[0];
    expect(plain).toEqual({ dateRevised: null, nextReviewDate: null, indexVersion: 0 });
  });

  it('now refuses any row where only one of the two revision dates is set', async () => {
    await expect(db.query(`UPDATE "Resource" SET "dateRevised" = now() WHERE id='plain'`)).rejects.toThrow(/Resource_revision_in_sync/);
    await expect(db.query(`UPDATE "Resource" SET "nextReviewDate" = now() WHERE id='plain'`)).rejects.toThrow(/Resource_revision_in_sync/);
    await db.query(`UPDATE "Resource" SET "dateRevised" = now(), "nextReviewDate" = now() WHERE id='plain'`); // together is fine
  });

  it('creates the new indexes and usage table', async () => {
    const idx = (await db.query(`SELECT indexname FROM pg_indexes WHERE tablename IN ('Resource','ResourceChunk')`)).rows.map((r) => r.indexname);
    expect(idx).toEqual(expect.arrayContaining(['Resource_categoryId_idx', 'Resource_nextReviewDate_idx', 'ResourceChunk_resourceId_idx']));
    await db.query(`INSERT INTO "AiUsage"("userId","day","calls") VALUES ('u','2026-01-01',1)`);
    await expect(db.query(`INSERT INTO "AiUsage"("userId","day","calls") VALUES ('u','2026-01-01',1)`)).rejects.toThrow();
  });
});
