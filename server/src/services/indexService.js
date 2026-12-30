import prisma from '../lib/prisma.js';
import { chunkText } from '../lib/chunking.js';
import { EMBEDDING_DIM } from '../lib/ai.js';
import { embedDocuments, embedQuery } from './aiService.js';

const MAX_CHUNKS_PER_RESOURCE = 150; // protects free-tier embedding quota

// ---- background job tracking (also lets tests and shutdown wait for indexing) ----
const inflight = new Set();

export function runInBackground(promise, label = 'background job') {
  const tracked = promise
    .catch((err) => console.error(`${label} failed:`, err.message))
    .finally(() => inflight.delete(tracked));
  inflight.add(tracked);
  return tracked;
}

export async function waitForBackgroundJobs() {
  while (inflight.size) await Promise.all([...inflight]);
}

// ---- vectors ----
export function toVectorLiteral(values) {
  if (!Array.isArray(values) || values.length !== EMBEDDING_DIM || !values.every(Number.isFinite)) {
    throw new Error(`Embedding must be ${EMBEDDING_DIM} finite numbers`);
  }
  return `[${values.join(',')}]`;
}

// Text we index for resources that have no PDF text (notes, links with content)
export function textForResource({ title, topic, content }) {
  return [title, topic, content].filter(Boolean).join('\n\n');
}

// Replaces all chunks of a resource, safely under concurrency:
//  1. take a version number (UPDATE ... RETURNING makes versions strictly increasing)
//  2. do the slow embedding work OUTSIDE any transaction (a failure keeps the old index)
//  3. write inside a transaction that locks the resource row and checks the version is still
//     the newest. An older job that finishes late therefore can never overwrite newer chunks.
// Returns the number of chunks written, or 0 when the job was stale / the resource is gone.
export async function indexResource(resourceId, text, userId) {
  const bumped = await prisma.$queryRaw`
    UPDATE "Resource" SET "indexVersion" = "indexVersion" + 1
    WHERE id = ${resourceId} RETURNING "indexVersion"
  `;
  if (!bumped.length) return 0; // resource was deleted
  const version = bumped[0].indexVersion;

  const chunks = text ? chunkText(text).slice(0, MAX_CHUNKS_PER_RESOURCE) : [];
  const embeddings = chunks.length ? await embedDocuments(userId, chunks) : [];

  return prisma.$transaction(async (tx) => {
    const locked = await tx.$queryRaw`
      SELECT "indexVersion" FROM "Resource" WHERE id = ${resourceId} FOR UPDATE
    `;
    if (!locked.length || locked[0].indexVersion !== version) return 0;

    await tx.resourceChunk.deleteMany({ where: { resourceId } });
    for (let i = 0; i < chunks.length; i++) {
      const vec = toVectorLiteral(embeddings[i]);
      await tx.$executeRaw`
        INSERT INTO "ResourceChunk" (id, "resourceId", "chunkIndex", content, embedding)
        VALUES (gen_random_uuid(), ${resourceId}, ${i}, ${chunks[i]}, ${vec}::vector)
      `;
    }
    return chunks.length;
  });
}

// Cosine-distance search over this user's chunks; one best chunk per resource.
// Returns null when the embedding service is unavailable (throws AiQuotaError over quota).
export async function semanticSearch(userId, query, limit = 10) {
  const queryEmbedding = await embedQuery(userId, query);
  if (!queryEmbedding) return null;
  const vec = toVectorLiteral(queryEmbedding);

  const rows = await prisma.$queryRaw`
    SELECT rc."resourceId"          AS "resourceId",
           rc.content               AS "matchedChunk",
           r.title                  AS title,
           r.topic                  AS topic,
           r."categoryId"           AS "categoryId",
           c.name                   AS "categoryName",
           s.name                   AS "subjectName",
           (rc.embedding <=> ${vec}::vector) AS distance
    FROM "ResourceChunk" rc
    JOIN "Resource" r ON r.id = rc."resourceId"
    JOIN "Category" c ON c.id = r."categoryId"
    JOIN "Subject"  s ON s.id = c."subjectId"
    WHERE s."userId" = ${userId} AND rc.embedding IS NOT NULL
    ORDER BY rc.embedding <=> ${vec}::vector
    LIMIT 60
  `;

  const best = new Map();
  for (const row of rows) {
    if (!best.has(row.resourceId)) best.set(row.resourceId, row); // already sorted by distance
  }

  return [...best.values()].slice(0, limit).map((r) => ({
    id: r.resourceId,
    resourceId: r.resourceId,
    title: r.title,
    topic: r.topic,
    categoryId: r.categoryId,
    categoryName: r.categoryName,
    subjectName: r.subjectName,
    matchedChunk: r.matchedChunk,
    distance: Number(r.distance),
  }));
}
