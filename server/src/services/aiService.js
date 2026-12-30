import prisma from '../lib/prisma.js';
import * as ai from '../lib/ai.js';

// Every Gemini request is counted per user per UTC day (and globally) in the database,
// so limits survive restarts and work across multiple server instances.
const userLimit = () => Number(process.env.AI_DAILY_LIMIT_PER_USER ?? 200);
const globalLimit = () => Number(process.env.AI_DAILY_LIMIT_GLOBAL ?? 1000);
const today = () => new Date().toISOString().slice(0, 10);

export class AiQuotaError extends Error {
  constructor(message = 'Daily AI limit reached. It resets at midnight UTC.') {
    super(message);
    this.name = 'AiQuotaError';
  }
}

// Atomically adds `units` to both the global and the user counter, or to neither.
export async function reserve(userId, units = 1) {
  const day = today();
  await prisma.$transaction(async (tx) => {
    for (const [id, limit] of [['*', globalLimit()], [userId, userLimit()]]) {
      if (units > limit) throw new AiQuotaError();
      const rows = await tx.$queryRaw`
        INSERT INTO "AiUsage" ("userId", "day", "calls")
        VALUES (${id}, ${day}, ${units}::int)
        ON CONFLICT ("userId", "day")
        DO UPDATE SET "calls" = "AiUsage"."calls" + ${units}::int
        WHERE "AiUsage"."calls" + ${units}::int <= ${limit}::int
        RETURNING "calls"
      `;
      if (!rows.length) throw new AiQuotaError();
    }
  });
}

export async function getUsage(userId) {
  const day = today();
  const row = await prisma.aiUsage.findUnique({ where: { userId_day: { userId, day } } });
  const tomorrow = new Date(`${day}T00:00:00.000Z`);
  tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
  return { day, used: row?.calls ?? 0, limit: userLimit(), resetsAt: tomorrow.toISOString() };
}

// -> { status: 'ok' | 'no_text' | 'unavailable', topic, summary }   (throws AiQuotaError)
export async function summarize(userId, text) {
  if (!text || text.trim().length < 50) return { status: 'no_text', topic: null, summary: null };
  await reserve(userId, 1);
  const result = await ai.getTopicAndSummary(text);
  if (!result.ok) return { status: 'unavailable', topic: null, summary: null };
  return { status: 'ok', topic: result.topic, summary: result.summary };
}

// Multimodal Vision analysis for images & scanned PDFs (1 quota unit).
// -> { status: 'ok' | 'no_text' | 'unavailable', topic, summary, extractedText }   (throws AiQuotaError)
export async function analyzeVision(userId, buffer, mimeType) {
  if (!buffer || buffer.length === 0 || buffer.length > ai.MAX_VISION_BYTES || !mimeType) {
    return { status: 'no_text', topic: null, summary: null, extractedText: '' };
  }
  await reserve(userId, 1);
  const result = await ai.getVisionTopicSummaryAndText(buffer, mimeType);
  if (!result.ok) return { status: 'unavailable', topic: null, summary: null, extractedText: '' };
  if (!result.summary && !result.extractedText) {
    return { status: 'no_text', topic: null, summary: null, extractedText: '' };
  }
  return {
    status: 'ok',
    topic: result.topic,
    summary: result.summary,
    extractedText: result.extractedText || '',
  };
}

// Returns vectors or throws (AiQuotaError, or Error when the embedding service is down).
export async function embedDocuments(userId, texts) {
  await reserve(userId, Math.max(1, Math.ceil(texts.length / 50)));
  const vectors = await ai.getEmbeddings(texts, 'RETRIEVAL_DOCUMENT');
  if (!vectors) throw new Error('Embedding service unavailable');
  return vectors;
}

// Returns a vector or null when the embedding service is down (throws AiQuotaError).
export async function embedQuery(userId, text) {
  await reserve(userId, 1);
  return ai.getEmbedding(text, 'RETRIEVAL_QUERY');
}
