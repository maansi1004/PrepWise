import prisma from '../lib/prisma.js';
import { uploadFile, deleteFile, downloadFile, signUrl, SIGNED_URL_TTL_SECONDS } from '../lib/storage.js';
import { buildStorageKey, decodeFileName } from '../lib/storageKey.js';
import { validateUpload } from '../lib/fileValidation.js';
import { extractDocumentText } from '../lib/extractText.js';
import { fetchUrlText } from '../lib/webExtract.js';
import { presentResources } from '../lib/presenter.js';
import {
  attachPinnedState,
  normalizeResourceStatus,
  setStoredResourceStatus,
  getNonStudyResourceIds,
} from './libraryController.js';
import { computeNextSchedule, RATINGS } from '../lib/scheduler.js';
import { str, normalizeUrl } from '../lib/http.js';
import { summarize, analyzeVision, createFlashcards, AiQuotaError } from '../services/aiService.js';
import {
  indexResource,
  runInBackground,
  semanticSearch as runSemanticSearch,
  textForResource,
} from '../services/indexService.js';

const ownedCategory = (req) =>
  prisma.category.findFirst({
    where: { id: req.params.categoryId, subject: { userId: req.user.id } },
  });

const ownedResource = (req) =>
  prisma.resource.findFirst({
    where: { id: req.params.id, category: { subject: { userId: req.user.id } } },
  });

const aiQuota = (res) => res.fail(429, 'Daily AI limit reached. It resets at midnight UTC.', 'AI_QUOTA_EXCEEDED');
const aiDown = (res) => res.fail(503, 'The AI service is unavailable right now. Please try again later.', 'AI_UNAVAILABLE');

function buildIndexText(resource, extractedText) {
  const meta = textForResource(resource);
  const body = extractedText?.trim() || '';
  if (body && meta) return `${meta}\n\n${body}`;
  return body || meta;
}

// ---------------------------------------------------------------- list / create

export async function getResources(req, res) {
  if (!(await ownedCategory(req))) return res.fail(404, 'Category not found');

  const resources = await prisma.resource.findMany({
    where: { categoryId: req.params.categoryId },
    orderBy: { createdAt: 'desc' },
  });
  const presented = await presentResources(resources);
  res.json(await attachPinnedState(req.user.id, presented));
}

export async function createResource(req, res) {
  const body = req.body || {};
  const title = str(body.title);
  if (!title) return res.fail(400, 'Title required');
  if (title.length > 200) return res.fail(400, 'Title must be 200 characters or fewer');

  const url = normalizeUrl(body.url);
  if (url.error) return res.fail(400, url.error);

  const statusCheck = normalizeResourceStatus(body.status, 'study');
  if (!statusCheck.ok) return res.fail(400, statusCheck.error);

  if (!(await ownedCategory(req))) return res.fail(404, 'Category not found');

  let topic = str(body.topic) || null;
  const content = str(body.content) || null;
  const fileData = {};
  let storageKey = null;
  let extractedText = '';

  if (req.file) {
    // Validate BEFORE anything is stored: allowlisted extension + matching magic bytes.
    const check = validateUpload(req.file);
    if (!check.ok) return res.fail(415, check.error);

    storageKey = buildStorageKey(req.file.originalname);
    try {
      await uploadFile(req.file.buffer, storageKey, check.mime);
    } catch (err) {
      console.error('Storage upload failed:', err.message);
      return res.fail(500, 'File upload failed');
    }
    fileData.storageKey = storageKey;
    fileData.fileName = decodeFileName(req.file.originalname);
    fileData.fileSize = req.file.size;
    fileData.mimeType = check.mime; // from our table, never from the client

    // Extract text from PDFs, DOCX, PPTX, XLSX, TXT, MD, CSV — or fall back to
    // Gemini Multimodal Vision OCR for images and scanned/image-based PDFs.
    const extracted = await extractDocumentText(req.file.buffer, check.mime);
    extractedText = extracted.text || '';

    try {
      if (extracted.needsVision) {
        const vision = await analyzeVision(req.user.id, req.file.buffer, check.mime);
        if (vision.summary) fileData.summary = vision.summary;
        if (vision.topic && !topic) topic = vision.topic;
        if (vision.extractedText) extractedText = vision.extractedText;
      } else if (extractedText.trim().length >= 50) {
        const ai = await summarize(req.user.id, extractedText);
        if (ai.summary) fileData.summary = ai.summary;
        if (ai.topic && !topic) topic = ai.topic; // never override what the user typed
      }
    } catch (err) {
      if (!(err instanceof AiQuotaError)) throw err;
      console.warn(`AI quota reached for ${req.user.id}; saving without a summary`);
    }
  } else if (url.value) {
    // SSRF-safe web article extraction: saving the link ALWAYS succeeds even if the site blocks bots.
    const web = await fetchUrlText(url.value);
    if (web.ok && web.text) {
      extractedText = web.text;
      const combined = [content, extractedText].filter(Boolean).join('\n\n');
      if (combined.trim().length >= 50) {
        try {
          const ai = await summarize(req.user.id, combined);
          if (ai.summary) fileData.summary = ai.summary;
          if (ai.topic && !topic) topic = ai.topic;
        } catch (err) {
          if (!(err instanceof AiQuotaError)) throw err;
          console.warn(`AI quota reached for ${req.user.id}; saving link without a summary`);
        }
      }
    }
  }

  let resource;
  try {
    resource = await prisma.resource.create({
      data: { title, topic, content, url: url.value, categoryId: req.params.categoryId, ...fileData },
    });
  } catch (err) {
    if (storageKey) await deleteFile(storageKey).catch(() => {}); // don't leave an orphan file
    console.error('Resource creation failed:', err.message);
    return res.fail(500, 'Failed to create resource');
  }

  if (statusCheck.status !== 'study') {
    await setStoredResourceStatus(req.user.id, resource.id, statusCheck.status).catch(() => {});
  }

  const presented = await presentResources(resource);
  res.status(201).json({ ...presented, pinned: false, status: statusCheck.status });

  // Semantic indexing runs after the response so uploads & link saves stay fast.
  const indexText = buildIndexText(resource, extractedText);
  if (indexText.trim()) runInBackground(indexResource(resource.id, indexText, req.user.id), 'Indexing');
}

// ---------------------------------------------------------------- update / delete

export async function updateResource(req, res) {
  const existing = await ownedResource(req);
  if (!existing) return res.fail(404, 'Not found');

  const body = req.body || {};
  if (body.dateRevised !== undefined || body.nextReviewDate !== undefined) {
    return res.fail(400, 'Revision dates are managed by spaced repetition. Rate the resource instead.');
  }

  const data = {};
  if (body.title !== undefined) {
    const title = str(body.title);
    if (!title) return res.fail(400, 'Title cannot be empty');
    data.title = title;
  }
  if (body.topic !== undefined) data.topic = str(body.topic) || null;
  if (body.content !== undefined) data.content = str(body.content) || null;
  if (body.url !== undefined) {
    const url = normalizeUrl(body.url);
    if (url.error) return res.fail(400, url.error);
    data.url = url.value;
  }

  const updated = await prisma.resource.update({ where: { id: existing.id }, data });
  res.json(await presentResources(updated));

  // Re-index non-file resources when text or URL changes (fetching updated webpage text in the background).
  const textChanged = ['title', 'topic', 'content', 'url'].some((k) => data[k] !== undefined);
  if (!existing.storageKey && textChanged) {
    const reindexJob = (async () => {
      let webText = '';
      if (updated.url) {
        const web = await fetchUrlText(updated.url);
        if (web.ok && web.text) webText = web.text;
      }
      await indexResource(updated.id, buildIndexText(updated, webText), req.user.id);
    })();
    runInBackground(reindexJob, 'Re-indexing');
  }
}

export async function deleteResource(req, res) {
  const resource = await ownedResource(req);
  if (!resource) return res.fail(404, 'Not found');

  await prisma.resource.delete({ where: { id: resource.id } });
  if (resource.storageKey) {
    await deleteFile(resource.storageKey).catch((err) => console.error('Storage cleanup failed:', err.message));
  }
  res.status(204).send();
}

// ---------------------------------------------------------------- file access

// Ownership is verified first; only then is a short-lived signed URL issued.
export async function getFileUrl(req, res) {
  const resource = await ownedResource(req);
  if (!resource) return res.fail(404, 'Not found');
  if (!resource.storageKey) return res.fail(404, 'This resource has no file');

  try {
    const url = await signUrl(resource.storageKey);
    if (!url) throw new Error('no URL returned');
    res.json({ url, expiresIn: SIGNED_URL_TTL_SECONDS });
  } catch (err) {
    console.error('Signing failed:', err.message);
    res.fail(502, 'Could not create a download link for this file');
  }
}

// ---------------------------------------------------------------- AI summary

export async function summarizeResource(req, res) {
  const resource = await ownedResource(req);
  if (!resource) return res.fail(404, 'Not found');

  if (!resource.storageKey && !resource.url) {
    return res.fail(400, 'Only file or link resources can be summarized');
  }

  let extractedText = '';
  let ai;

  if (resource.storageKey) {
    let buffer;
    try {
      buffer = await downloadFile(resource.storageKey);
    } catch (err) {
      console.error('Download failed:', err.message);
      return res.fail(502, 'Could not read the file from storage');
    }

    const extracted = await extractDocumentText(buffer, resource.mimeType);
    extractedText = extracted.text || '';

    if (extracted.needsVision) {
      try {
        ai = await analyzeVision(req.user.id, buffer, resource.mimeType);
      } catch (err) {
        if (err instanceof AiQuotaError) return aiQuota(res);
        throw err;
      }
      if (ai.status === 'unavailable') return aiDown(res);
      if (!ai.summary) {
        return res.fail(422, 'This file has little or no extractable text or visual content to summarize.');
      }
      if (ai.extractedText) extractedText = ai.extractedText;
    } else {
      if (!extractedText || extractedText.trim().length < 50) {
        return res.fail(422, 'This file has little or no extractable text to summarize.');
      }
      try {
        ai = await summarize(req.user.id, extractedText);
      } catch (err) {
        if (err instanceof AiQuotaError) return aiQuota(res);
        throw err;
      }
      if (ai.status === 'unavailable') return aiDown(res);
      if (!ai.summary) return res.fail(422, 'Could not generate a summary for this file');
    }
  } else {
    // Link-only resource: fetch public webpage via SSRF-safe extractor.
    const web = await fetchUrlText(resource.url);
    if (!web.ok && !resource.content) {
      return res.fail(
        422,
        web.error || 'Could not extract readable article text from this link.',
      );
    }
    extractedText = web.ok ? web.text : '';
    const combined = [resource.content, extractedText].filter(Boolean).join('\n\n');
    if (combined.trim().length < 50) {
      return res.fail(422, 'This link has little or no extractable text to summarize.');
    }

    try {
      ai = await summarize(req.user.id, combined);
    } catch (err) {
      if (err instanceof AiQuotaError) return aiQuota(res);
      throw err;
    }
    if (ai.status === 'unavailable') return aiDown(res);
    if (!ai.summary) return res.fail(422, 'Could not generate a summary for this link');
  }

  const data = { summary: ai.summary };
  if (ai.topic && !resource.topic) data.topic = ai.topic;
  const updated = await prisma.resource.update({ where: { id: resource.id }, data });
  res.json(await presentResources(updated));

  // Also (re)build the semantic index for this file or link resource.
  const indexText = buildIndexText(updated, extractedText);
  if (indexText.trim()) runInBackground(indexResource(resource.id, indexText, req.user.id), 'Indexing');
}

// POST /api/categories/:categoryId/resources/:id/flashcards
// Distills a note, summary, PDF, Office doc, OCR'd image, or public web link into atomic Q&A flashcards.
export async function generateResourceFlashcards(req, res) {
  const resource = await ownedResource(req);
  if (!resource || resource.categoryId !== req.params.categoryId) {
    return res.fail(404, 'Not found');
  }

  const rawCount = req.body?.count === undefined ? 4 : Number(req.body.count);
  if (!Number.isInteger(rawCount) || rawCount < 2 || rawCount > 8) {
    return res.fail(400, 'Flashcard count must be an integer between 2 and 8');
  }

  const chunks = await prisma.resourceChunk.findMany({
    where: { resourceId: resource.id },
    orderBy: { chunkIndex: 'asc' },
    take: 20,
  });

  let sourceBody = chunks.map((c) => c.content).join('\n\n');
  if (!sourceBody.trim() && resource.storageKey) {
    try {
      const buffer = await downloadFile(resource.storageKey);
      const extracted = await extractDocumentText(buffer, resource.mimeType);
      sourceBody = extracted.text || '';
    } catch (err) {
      console.error('Download for flashcards failed:', err.message);
      return res.fail(502, 'Could not read the file from storage');
    }
  } else if (!sourceBody.trim() && resource.url) {
    const web = await fetchUrlText(resource.url);
    if (web.ok && web.text) sourceBody = web.text;
  }

  const material = [resource.title, resource.topic, resource.summary, resource.content, sourceBody]
    .filter((s) => s && s.trim())
    .join('\n\n');

  if (material.trim().length < 40) {
    return res.fail(422, 'This card needs more study text or a readable link/file before generating flashcards.');
  }

  let generated;
  try {
    generated = await createFlashcards(req.user.id, material, rawCount);
  } catch (err) {
    if (err instanceof AiQuotaError) return aiQuota(res);
    throw err;
  }
  if (generated.status === 'unavailable') return aiDown(res);
  if (!generated.cards.length) {
    return res.fail(422, 'Could not generate flashcards from this card');
  }

  const created = await prisma.$transaction(
    generated.cards.map((card) =>
      prisma.resource.create({
        data: {
          title: `Q: ${card.question}`.slice(0, 200),
          topic: card.topic || resource.topic || null,
          content: `${card.answer}\n\n— Source: ${resource.title}`,
          categoryId: resource.categoryId,
        },
      }),
    ),
  );

  res.status(201).json({
    count: created.length,
    cards: await presentResources(created),
  });

  for (const card of created) {
    runInBackground(indexResource(card.id, textForResource(card), req.user.id), 'Indexing flashcard');
  }
}

// ---------------------------------------------------------------- spaced repetition

export async function rateResource(req, res) {
  const { rating } = req.body || {};
  if (!RATINGS.includes(rating)) {
    return res.fail(400, `Rating must be one of: ${RATINGS.join(', ')}`);
  }

  const resource = await ownedResource(req);
  if (!resource) return res.fail(404, 'Not found');

  const now = new Date();
  const next = computeNextSchedule({
    rating,
    easeFactor: resource.easeFactor,
    intervalDays: resource.intervalDays,
    now,
  });

  // Rating recall explicitly opts this card into active study ('study' mode) if it was Reference / To Read.
  await setStoredResourceStatus(req.user.id, resource.id, 'study').catch(() => {});

  const updated = await prisma.resource.update({
    where: { id: resource.id },
    data: { ...next, dateRevised: now },
  });
  const presented = await presentResources(updated);
  res.json(await attachPinnedState(req.user.id, presented));
}

export async function getRevisionQueue(req, res) {
  const [resources, nonStudyIds] = await Promise.all([
    prisma.resource.findMany({
      where: {
        category: { subject: { userId: req.user.id } },
        OR: [{ nextReviewDate: null }, { nextReviewDate: { lte: new Date() } }],
      },
      include: { category: { include: { subject: true } } },
      orderBy: [{ nextReviewDate: { sort: 'asc', nulls: 'first' } }, { createdAt: 'asc' }],
    }),
    getNonStudyResourceIds(req.user.id),
  ]);
  const studyOnly = nonStudyIds.size
    ? resources.filter((r) => !nonStudyIds.has(r.id))
    : resources;
  const presented = await presentResources(studyOnly);
  res.json(await attachPinnedState(req.user.id, presented));
}

// ---------------------------------------------------------------- search

export async function searchResources(req, res) {
  const q = str(req.query.q);
  if (!q) return res.json([]);

  const resources = await prisma.resource.findMany({
    where: {
      category: { subject: { userId: req.user.id } },
      OR: [
        { title: { contains: q, mode: 'insensitive' } },
        { topic: { contains: q, mode: 'insensitive' } },
      ],
    },
    include: { category: { include: { subject: true } } },
    orderBy: { createdAt: 'desc' },
    take: 50,
  });
  res.json(await presentResources(resources));
}

export async function semanticSearch(req, res) {
  const q = str(req.query.q);
  if (!q) return res.json([]);
  if (q.length > 500) return res.fail(400, 'Query must be 500 characters or fewer');

  let results;
  try {
    results = await runSemanticSearch(req.user.id, q);
  } catch (err) {
    if (err instanceof AiQuotaError) return aiQuota(res);
    throw err;
  }
  if (results === null) return aiDown(res);
  res.json(results);
}
