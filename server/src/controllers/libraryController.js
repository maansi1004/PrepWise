import prisma from '../lib/prisma.js';
import { uploadFile, deleteFile } from '../lib/storage.js';
import { buildStorageKey, decodeFileName } from '../lib/storageKey.js';
import { validateUpload } from '../lib/fileValidation.js';
import { extractDocumentText } from '../lib/extractText.js';
import { fetchUrlText } from '../lib/webExtract.js';
import { presentResources } from '../lib/presenter.js';
import { str, normalizeUrl } from '../lib/http.js';
import { summarize, analyzeVision, AiQuotaError } from '../services/aiService.js';
import { indexResource, runInBackground, textForResource } from '../services/indexService.js';

export const MAX_BATCH_URLS = 15;
export const INBOX_SUBJECT_NAME = 'Quick Inbox';
export const INBOX_CATEGORY_NAME = 'Unsorted';
export const RESOURCE_STATUSES = ['study', 'to_read', 'reference', 'archived'];

const PIN_DDL = [
  `CREATE TABLE IF NOT EXISTS "PinnedResource" (
    "resourceId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "pinnedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PinnedResource_pkey" PRIMARY KEY ("resourceId"),
    CONSTRAINT "PinnedResource_resourceId_fkey"
      FOREIGN KEY ("resourceId") REFERENCES "Resource"("id") ON DELETE CASCADE ON UPDATE CASCADE
  )`,
  `CREATE INDEX IF NOT EXISTS "PinnedResource_userId_pinnedAt_idx" ON "PinnedResource"("userId", "pinnedAt")`,
  `CREATE TABLE IF NOT EXISTS "ResourceStatus" (
    "resourceId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'study',
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ResourceStatus_pkey" PRIMARY KEY ("resourceId"),
    CONSTRAINT "ResourceStatus_resourceId_fkey"
      FOREIGN KEY ("resourceId") REFERENCES "Resource"("id") ON DELETE CASCADE ON UPDATE CASCADE
  )`,
  `CREATE INDEX IF NOT EXISTS "ResourceStatus_userId_status_idx" ON "ResourceStatus"("userId", "status")`,
];

let pinTableReady = null;

export async function ensurePinnedTable() {
  if (!pinTableReady) {
    pinTableReady = (async () => {
      for (const sql of PIN_DDL) {
        await prisma.$executeRawUnsafe(sql);
      }
    })().catch((err) => {
      pinTableReady = null;
      throw err;
    });
  }
  return pinTableReady;
}

export function normalizeResourceStatus(raw, fallback = 'study') {
  if (raw === undefined || raw === null || str(raw) === '') {
    return { ok: true, status: fallback };
  }
  const clean = str(raw).toLowerCase();
  if (!RESOURCE_STATUSES.includes(clean)) {
    return { ok: false, error: `Status must be one of: ${RESOURCE_STATUSES.join(', ')}` };
  }
  return { ok: true, status: clean };
}

export async function setStoredResourceStatus(userId, resourceId, status) {
  await ensurePinnedTable();
  if (!status || status === 'study') {
    await prisma.$executeRaw`
      DELETE FROM "ResourceStatus"
      WHERE "resourceId" = ${resourceId} AND "userId" = ${userId}
    `;
    return 'study';
  }
  const now = new Date();
  await prisma.$executeRaw`
    INSERT INTO "ResourceStatus" ("resourceId", "userId", "status", "updatedAt")
    VALUES (${resourceId}, ${userId}, ${status}, ${now})
    ON CONFLICT ("resourceId")
    DO UPDATE SET "status" = ${status}, "updatedAt" = ${now}
  `;
  return status;
}

export async function getNonStudyResourceIds(userId) {
  try {
    await ensurePinnedTable();
    const rows = await prisma.$queryRaw`
      SELECT "resourceId" FROM "ResourceStatus"
      WHERE "userId" = ${userId} AND "status" <> 'study'
    `;
    return new Set(rows.map((r) => r.resourceId));
  } catch {
    return new Set();
  }
}

export async function attachPinnedState(userId, rows) {
  const isArray = Array.isArray(rows);
  const list = isArray ? rows : rows ? [rows] : [];
  if (!list.length) return isArray ? [] : rows;

  let pinnedSet = new Set();
  let statusMap = new Map();
  try {
    await ensurePinnedTable();
    const [pinnedRows, statusRows] = await Promise.all([
      prisma.$queryRaw`
        SELECT "resourceId" FROM "PinnedResource"
        WHERE "userId" = ${userId}
      `,
      prisma.$queryRaw`
        SELECT "resourceId", "status" FROM "ResourceStatus"
        WHERE "userId" = ${userId}
      `,
    ]);
    pinnedSet = new Set(pinnedRows.map((r) => r.resourceId));
    statusMap = new Map(statusRows.map((r) => [r.resourceId, r.status]));
  } catch {
    // Non-fatal fallback so basic resource listing never breaks.
  }

  const enriched = list.map((item) => ({
    ...item,
    pinned: Boolean(item.pinned || pinnedSet.has(item.id)),
    status: statusMap.get(item.id) || item.status || 'study',
  }));
  return isArray ? enriched : enriched[0];
}

export function classifyResourceType(r) {
  if (r?.mimeType?.startsWith('image/')) return 'image';
  if (r?.fileName || r?.mimeType) return 'file';
  if (r?.url) return 'link';
  return 'note';
}

function readableTitleFromUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    const host = parsed.hostname.replace(/^www\./i, '');
    const segments = parsed.pathname
      .split('/')
      .map((s) => decodeURIComponent(s).trim())
      .filter(Boolean);
    const last = segments.at(-1)?.replace(/[-_]+/g, ' ').replace(/\.[a-z0-9]{2,5}$/i, '').trim();
    const combined = last ? `${host} · ${last}` : host;
    return combined.slice(0, 200);
  } catch {
    return rawUrl.slice(0, 200);
  }
}

export function deriveCaptureTitle({ title, content, url, fileName }) {
  const explicit = str(title);
  if (explicit) return explicit.slice(0, 200);

  if (fileName) {
    const base = decodeFileName(fileName)
      .replace(/\.[a-z0-9]{1,6}$/i, '')
      .replace(/[-_]+/g, ' ')
      .trim();
    if (base) return base.slice(0, 200);
  }

  const note = str(content);
  if (note) {
    const firstLine = note
      .split(/\r?\n/)
      .map((line) => line.replace(/^[#>*\-\d.\s`[\]xX]+/, '').trim())
      .find(Boolean);
    if (firstLine) return firstLine.slice(0, 80);
  }

  if (url) return readableTitleFromUrl(url);
  return null;
}

export function parseBatchUrls(rawInput) {
  const lines = Array.isArray(rawInput)
    ? rawInput
    : typeof rawInput === 'string'
      ? rawInput.split(/[\r\n]+/)
      : [];

  const cleaned = lines.map((s) => str(s)).filter(Boolean);
  if (!cleaned.length) {
    return { ok: false, error: 'Paste at least one URL to import' };
  }
  if (cleaned.length > MAX_BATCH_URLS) {
    return { ok: false, error: `Batch import accepts up to ${MAX_BATCH_URLS} URLs at once` };
  }

  const seen = new Set();
  const urls = [];
  for (const line of cleaned) {
    const normalized = normalizeUrl(line);
    if (normalized.error || !normalized.value) {
      return { ok: false, error: `Invalid URL "${line.slice(0, 60)}": ${normalized.error || 'must be http(s)'}` };
    }
    if (!seen.has(normalized.value)) {
      seen.add(normalized.value);
      urls.push(normalized.value);
    }
  }
  return { ok: true, urls };
}

function buildIndexText(resource, extractedText) {
  const meta = textForResource(resource);
  const body = extractedText?.trim() || '';
  if (body && meta) return `${meta}\n\n${body}`;
  return body || meta;
}

export async function ensureInboxCategory(userId) {
  const subject = await prisma.subject.upsert({
    where: { userId_name: { userId, name: INBOX_SUBJECT_NAME } },
    update: {},
    create: { userId, name: INBOX_SUBJECT_NAME },
  });
  const category = await prisma.category.upsert({
    where: { subjectId_name: { subjectId: subject.id, name: INBOX_CATEGORY_NAME } },
    update: {},
    create: { subjectId: subject.id, name: INBOX_CATEGORY_NAME },
  });
  return { subject, category };
}

// POST /api/inbox/capture — 2-second Global Quick Capture (unsorted Inbox or chosen folder).
export async function quickCapture(req, res) {
  const body = req.body || {};
  const rawTitle = str(body.title);
  if (rawTitle && rawTitle.length > 200) {
    return res.fail(400, 'Title must be 200 characters or fewer');
  }

  const url = normalizeUrl(body.url);
  if (url.error) return res.fail(400, url.error);

  // Quick Capture defaults to 'to_read' (Read Later) so hasty bookmarks/snippets don't flood Revise.
  const statusCheck = normalizeResourceStatus(body.status, 'to_read');
  if (!statusCheck.ok) return res.fail(400, statusCheck.error);

  const content = str(body.content) || null;
  let topic = str(body.topic) || null;

  const derivedTitle = deriveCaptureTitle({
    title: rawTitle,
    content,
    url: url.value,
    fileName: req.file?.originalname,
  });

  if (!derivedTitle) {
    return res.fail(400, 'Provide a note, link, file, or title to capture');
  }

  let fileCheck = null;
  if (req.file) {
    fileCheck = validateUpload(req.file);
    if (!fileCheck.ok) return res.fail(415, fileCheck.error);
  }

  let targetCategory;
  let targetSubject;
  const requestedCategoryId = str(body.categoryId);
  if (requestedCategoryId) {
    targetCategory = await prisma.category.findFirst({
      where: { id: requestedCategoryId, subject: { userId: req.user.id } },
      include: { subject: true },
    });
    if (!targetCategory) return res.fail(404, 'Target folder not found');
    targetSubject = targetCategory.subject;
  } else {
    const inbox = await ensureInboxCategory(req.user.id);
    targetCategory = inbox.category;
    targetSubject = inbox.subject;
  }

  let finalTitle = derivedTitle;
  const fileData = {};
  let storageKey = null;
  let extractedText = '';

  if (req.file && fileCheck) {
    storageKey = buildStorageKey(req.file.originalname);
    try {
      await uploadFile(req.file.buffer, storageKey, fileCheck.mime);
    } catch (err) {
      console.error('Quick capture upload failed:', err.message);
      return res.fail(500, 'File upload failed');
    }
    fileData.storageKey = storageKey;
    fileData.fileName = decodeFileName(req.file.originalname);
    fileData.fileSize = req.file.size;
    fileData.mimeType = fileCheck.mime;

    const extracted = await extractDocumentText(req.file.buffer, fileCheck.mime);
    extractedText = extracted.text || '';

    try {
      if (extracted.needsVision) {
        const vision = await analyzeVision(req.user.id, req.file.buffer, fileCheck.mime);
        if (vision.summary) fileData.summary = vision.summary;
        if (vision.topic && !topic) topic = vision.topic;
        if (vision.extractedText) extractedText = vision.extractedText;
      } else if (extractedText.trim().length >= 50) {
        const ai = await summarize(req.user.id, extractedText);
        if (ai.summary) fileData.summary = ai.summary;
        if (ai.topic && !topic) topic = ai.topic;
      }
    } catch (err) {
      if (!(err instanceof AiQuotaError)) throw err;
    }
  } else if (url.value) {
    const web = await fetchUrlText(url.value);
    if (web.ok) {
      if (!rawTitle && !content && web.title) {
        finalTitle = web.title.slice(0, 200);
      }
      if (web.text) {
        extractedText = web.text;
        const combined = [content, extractedText].filter(Boolean).join('\n\n');
        if (combined.trim().length >= 50) {
          try {
            const ai = await summarize(req.user.id, combined);
            if (ai.summary) fileData.summary = ai.summary;
            if (ai.topic && !topic) topic = ai.topic;
          } catch (err) {
            if (!(err instanceof AiQuotaError)) throw err;
          }
        }
      }
    }
  }

  let resource;
  try {
    resource = await prisma.resource.create({
      data: {
        title: finalTitle,
        topic,
        content,
        url: url.value,
        categoryId: targetCategory.id,
        ...fileData,
      },
    });
  } catch (err) {
    if (storageKey) await deleteFile(storageKey).catch(() => {});
    console.error('Quick capture creation failed:', err.message);
    return res.fail(500, 'Failed to save captured resource');
  }

  if (statusCheck.status !== 'study') {
    await setStoredResourceStatus(req.user.id, resource.id, statusCheck.status).catch(() => {});
  }

  const presented = await presentResources(resource);
  res.status(201).json({
    ...presented,
    pinned: false,
    status: statusCheck.status,
    category: {
      id: targetCategory.id,
      name: targetCategory.name,
      subjectId: targetSubject.id,
      subject: { id: targetSubject.id, name: targetSubject.name },
    },
  });

  const indexText = buildIndexText(resource, extractedText);
  if (indexText.trim()) runInBackground(indexResource(resource.id, indexText, req.user.id), 'Indexing capture');
}

// GET /api/resources — Cross-workspace "All Resources" explorer with type, pin, tag, and text filters.
export async function getAllUserResources(req, res) {
  const typeFilter = str(req.query.type)?.toLowerCase() || '';
  const statusFilter = str(req.query.status)?.toLowerCase() || '';
  const onlyPinned = req.query.pinned === 'true' || req.query.pinned === '1';
  const tagFilter = str(req.query.tag)?.toLowerCase() || '';
  const q = str(req.query.q)?.toLowerCase() || '';

  const rows = await prisma.resource.findMany({
    where: { category: { subject: { userId: req.user.id } } },
    include: { category: { include: { subject: true } } },
    orderBy: { createdAt: 'desc' },
    take: 300,
  });

  const presented = await presentResources(rows);
  const withPins = await attachPinnedState(req.user.id, presented);

  const filtered = withPins.filter((r) => {
    if (onlyPinned && !r.pinned) return false;
    if (statusFilter && statusFilter !== 'all' && (r.status || 'study') !== statusFilter) return false;
    if (typeFilter && typeFilter !== 'all' && classifyResourceType(r) !== typeFilter) return false;
    if (tagFilter && (r.topic || '').toLowerCase() !== tagFilter) return false;
    if (q) {
      const hay = [
        r.title,
        r.topic,
        r.content,
        r.summary,
        r.url,
        r.fileName,
        r.category?.name,
        r.category?.subject?.name,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  // Pinned items float to the top while preserving newest-first order within each group.
  filtered.sort((a, b) => Number(b.pinned) - Number(a.pinned));
  res.json(filtered);
}

// POST /api/resources/:id/pin — Star / unstar a resource card across Folders, Library, and Dashboard.
export async function togglePinResource(req, res) {
  const explicit = req.body?.pinned;
  if (explicit !== undefined && typeof explicit !== 'boolean') {
    return res.fail(400, 'pinned must be a boolean when provided');
  }

  const resource = await prisma.resource.findFirst({
    where: { id: req.params.id, category: { subject: { userId: req.user.id } } },
  });
  if (!resource) return res.fail(404, 'Resource not found');

  await ensurePinnedTable();
  const existing = await prisma.$queryRaw`
    SELECT "resourceId" FROM "PinnedResource"
    WHERE "resourceId" = ${resource.id} AND "userId" = ${req.user.id}
  `;
  const currentlyPinned = existing.length > 0;
  const nextPinned = explicit !== undefined ? explicit : !currentlyPinned;

  if (nextPinned && !currentlyPinned) {
    const now = new Date();
    await prisma.$executeRaw`
      INSERT INTO "PinnedResource" ("resourceId", "userId", "pinnedAt")
      VALUES (${resource.id}, ${req.user.id}, ${now})
      ON CONFLICT ("resourceId") DO NOTHING
    `;
  } else if (!nextPinned && currentlyPinned) {
    await prisma.$executeRaw`
      DELETE FROM "PinnedResource"
      WHERE "resourceId" = ${resource.id} AND "userId" = ${req.user.id}
    `;
  }

  res.json({ id: resource.id, pinned: nextPinned });
}

// POST /api/resources/:id/status — Set card workflow mode: 'study' | 'to_read' | 'reference' | 'archived'.
export async function updateResourceStatus(req, res) {
  const rawStatus = req.body?.status;
  if (rawStatus === undefined || str(rawStatus) === '') {
    return res.fail(400, `Status is required (${RESOURCE_STATUSES.join(', ')})`);
  }
  const check = normalizeResourceStatus(rawStatus);
  if (!check.ok) return res.fail(400, check.error);

  const resource = await prisma.resource.findFirst({
    where: { id: req.params.id, category: { subject: { userId: req.user.id } } },
  });
  if (!resource) return res.fail(404, 'Resource not found');

  const savedStatus = await setStoredResourceStatus(req.user.id, resource.id, check.status);
  res.json({ id: resource.id, status: savedStatus });
}

// POST /api/resources/:id/move — Move any resource card (and its files, chunks, and pins) to another folder.
export async function moveResource(req, res) {
  const targetCategoryId = str(req.body?.targetCategoryId);
  if (!targetCategoryId) return res.fail(400, 'Target folder is required');

  const [resource, targetCategory] = await Promise.all([
    prisma.resource.findFirst({
      where: { id: req.params.id, category: { subject: { userId: req.user.id } } },
    }),
    prisma.category.findFirst({
      where: { id: targetCategoryId, subject: { userId: req.user.id } },
      include: { subject: true },
    }),
  ]);

  if (!resource) return res.fail(404, 'Resource not found');
  if (!targetCategory) return res.fail(404, 'Target folder not found');

  const updated = await prisma.resource.update({
    where: { id: resource.id },
    data: { categoryId: targetCategory.id },
    include: { category: { include: { subject: true } } },
  });

  const presented = await presentResources(updated);
  res.json(await attachPinnedState(req.user.id, presented));
}

// POST /api/categories/:categoryId/resources/batch-links — Paste multiple browser tab URLs to save & AI-summarize.
export async function batchImportLinks(req, res) {
  const parsed = parseBatchUrls(req.body?.urls ?? req.body?.rawUrls);
  if (!parsed.ok) return res.fail(400, parsed.error);

  // Batch tab-dump links default to 'to_read' (Read Later) so 15 bookmarks don't flood Revise.
  const statusCheck = normalizeResourceStatus(req.body?.status, 'to_read');
  if (!statusCheck.ok) return res.fail(400, statusCheck.error);

  const category = await prisma.category.findFirst({
    where: { id: req.params.categoryId, subject: { userId: req.user.id } },
  });
  if (!category) return res.fail(404, 'Category not found');

  const createdRows = [];
  const indexJobs = [];

  for (const linkUrl of parsed.urls) {
    let title = readableTitleFromUrl(linkUrl);
    let topic = null;
    let summary = null;
    let extractedText = '';

    const web = await fetchUrlText(linkUrl);
    if (web.ok) {
      if (web.title) title = web.title.slice(0, 200);
      if (web.text) {
        extractedText = web.text;
        if (extractedText.trim().length >= 50) {
          try {
            const ai = await summarize(req.user.id, extractedText);
            if (ai.summary) summary = ai.summary;
            if (ai.topic) topic = ai.topic;
          } catch (err) {
            if (!(err instanceof AiQuotaError)) throw err;
          }
        }
      }
    }

    const row = await prisma.resource.create({
      data: {
        title,
        topic,
        summary,
        url: linkUrl,
        categoryId: category.id,
      },
    });
    createdRows.push(row);
    const idxText = buildIndexText(row, extractedText);
    if (idxText.trim()) indexJobs.push([row.id, idxText]);
  }

  if (statusCheck.status !== 'study') {
    for (const row of createdRows) {
      await setStoredResourceStatus(req.user.id, row.id, statusCheck.status).catch(() => {});
    }
  }

  const presented = await presentResources(createdRows);
  res.status(201).json({
    count: presented.length,
    resources: presented.map((r) => ({ ...r, pinned: false, status: statusCheck.status })),
  });

  for (const [resId, idxText] of indexJobs) {
    runInBackground(indexResource(resId, idxText, req.user.id), 'Indexing batch link');
  }
}
