import crypto from 'node:crypto';
import prisma from '../lib/prisma.js';
import { presentResources } from '../lib/presenter.js';
import { str } from '../lib/http.js';
import { setStoredResourceStatus } from './libraryController.js';
import { indexResource, runInBackground, textForResource } from '../services/indexService.js';

const SHARE_DDL = [
  `CREATE TABLE IF NOT EXISTS "SharedFolder" (
    "token" TEXT NOT NULL,
    "categoryId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SharedFolder_pkey" PRIMARY KEY ("token"),
    CONSTRAINT "SharedFolder_categoryId_key" UNIQUE ("categoryId"),
    CONSTRAINT "SharedFolder_categoryId_fkey"
      FOREIGN KEY ("categoryId") REFERENCES "Category"("id") ON DELETE CASCADE ON UPDATE CASCADE
  )`,
  `CREATE INDEX IF NOT EXISTS "SharedFolder_userId_idx" ON "SharedFolder"("userId")`,
];

let shareTableReady = null;

export async function ensureSharedFolderTable() {
  if (!shareTableReady) {
    shareTableReady = (async () => {
      for (const sql of SHARE_DDL) {
        await prisma.$executeRawUnsafe(sql);
      }
    })().catch((err) => {
      shareTableReady = null;
      throw err;
    });
  }
  return shareTableReady;
}

export function generateShareToken() {
  return crypto.randomBytes(18).toString('base64url');
}

export function isValidShareToken(token) {
  return typeof token === 'string' && /^[A-Za-z0-9_-]{12,64}$/.test(token);
}

// Sanitize public card fields so internal user IDs and revision Ease/Schedule metadata aren't exposed.
export function sanitizePublicResource(r) {
  return {
    id: r.id,
    title: r.title,
    topic: r.topic || null,
    content: r.content || null,
    summary: r.summary || null,
    url: r.url || null,
    fileName: r.fileName || null,
    fileSize: r.fileSize || null,
    mimeType: r.mimeType || null,
    fileUrl: r.fileUrl || null,
    createdAt: r.createdAt || null,
  };
}

async function ownedCategoryWithSubject(userId, categoryId) {
  return prisma.category.findFirst({
    where: { id: categoryId, subject: { userId } },
    include: { subject: true },
  });
}

// GET /api/categories/:categoryId/share — Check whether this folder currently has an active public share link.
export async function getCategoryShare(req, res) {
  const category = await ownedCategoryWithSubject(req.user.id, req.params.categoryId);
  if (!category) return res.fail(404, 'Category not found');

  await ensureSharedFolderTable();
  const rows = await prisma.$queryRaw`
    SELECT "token", "createdAt" FROM "SharedFolder"
    WHERE "categoryId" = ${category.id} AND "userId" = ${req.user.id}
  `;

  if (!rows.length) {
    return res.json({ shared: false, token: null });
  }
  res.json({
    shared: true,
    token: rows[0].token,
    createdAt: rows[0].createdAt,
  });
}

// POST /api/categories/:categoryId/share — Create (or return existing) public share token for this folder.
export async function createCategoryShare(req, res) {
  const category = await ownedCategoryWithSubject(req.user.id, req.params.categoryId);
  if (!category) return res.fail(404, 'Category not found');

  await ensureSharedFolderTable();
  const existing = await prisma.$queryRaw`
    SELECT "token", "createdAt" FROM "SharedFolder"
    WHERE "categoryId" = ${category.id} AND "userId" = ${req.user.id}
  `;
  if (existing.length) {
    return res.json({
      shared: true,
      token: existing[0].token,
      createdAt: existing[0].createdAt,
    });
  }

  const token = generateShareToken();
  const now = new Date();
  const rows = await prisma.$queryRaw`
    INSERT INTO "SharedFolder" ("token", "categoryId", "userId", "createdAt")
    VALUES (${token}, ${category.id}, ${req.user.id}, ${now})
    RETURNING "token", "createdAt"
  `;

  res.status(201).json({
    shared: true,
    token: rows[0].token,
    createdAt: rows[0].createdAt,
  });
}

// DELETE /api/categories/:categoryId/share — Revoke public access immediately.
export async function revokeCategoryShare(req, res) {
  const category = await ownedCategoryWithSubject(req.user.id, req.params.categoryId);
  if (!category) return res.fail(404, 'Category not found');

  await ensureSharedFolderTable();
  await prisma.$executeRaw`
    DELETE FROM "SharedFolder"
    WHERE "categoryId" = ${category.id} AND "userId" = ${req.user.id}
  `;
  res.status(204).send();
}

// GET /api/public/shares/:token — Public read-only collection view (NO auth required).
export async function getPublicSharedFolder(req, res) {
  const token = str(req.params.token);
  if (!isValidShareToken(token)) {
    return res.fail(404, 'Shared folder link was not found or has been revoked');
  }

  await ensureSharedFolderTable();
  const shareRows = await prisma.$queryRaw`
    SELECT "token", "categoryId", "createdAt"
    FROM "SharedFolder"
    WHERE "token" = ${token}
  `;
  if (!shareRows.length) {
    return res.fail(404, 'Shared folder link was not found or has been revoked');
  }

  const category = await prisma.category.findUnique({
    where: { id: shareRows[0].categoryId },
    include: { subject: true },
  });
  if (!category) {
    return res.fail(404, 'Shared folder link was not found or has been revoked');
  }

  const resources = await prisma.resource.findMany({
    where: { categoryId: category.id },
    orderBy: { createdAt: 'desc' },
    take: 200,
  });

  const presented = await presentResources(resources);
  res.json({
    token,
    sharedAt: shareRows[0].createdAt,
    subjectName: category.subject.name,
    categoryName: category.name,
    count: presented.length,
    resources: presented.map(sanitizePublicResource),
  });
}

// POST /api/public/shares/:token/clone — Copy a shared folder into the signed-in user's PrepAll workspace.
export async function clonePublicSharedFolder(req, res) {
  const token = str(req.params.token);
  if (!isValidShareToken(token)) {
    return res.fail(404, 'Shared folder link was not found or has been revoked');
  }

  await ensureSharedFolderTable();
  const shareRows = await prisma.$queryRaw`
    SELECT "categoryId" FROM "SharedFolder"
    WHERE "token" = ${token}
  `;
  if (!shareRows.length) {
    return res.fail(404, 'Shared folder link was not found or has been revoked');
  }

  const sourceCategory = await prisma.category.findUnique({
    where: { id: shareRows[0].categoryId },
    include: { subject: true },
  });
  if (!sourceCategory) {
    return res.fail(404, 'Shared folder link was not found or has been revoked');
  }

  const sourceResources = await prisma.resource.findMany({
    where: { categoryId: sourceCategory.id },
    orderBy: { createdAt: 'asc' },
    take: 200,
  });

  // Upsert target subject under the recipient's account
  const subjectName = sourceCategory.subject.name.slice(0, 80);
  const targetSubject = await prisma.subject.upsert({
    where: { userId_name: { userId: req.user.id, name: subjectName } },
    update: {},
    create: { userId: req.user.id, name: subjectName },
  });

  // Pick a unique category name so cloning never collides with an existing folder
  const baseName = sourceCategory.name.slice(0, 48);
  const existingCats = await prisma.category.findMany({
    where: { subjectId: targetSubject.id },
    select: { name: true },
  });
  const taken = new Set(existingCats.map((c) => c.name.toLowerCase()));
  let finalCatName = baseName;
  if (taken.has(finalCatName.toLowerCase())) {
    let suffix = 1;
    while (taken.has(`${baseName} (Shared${suffix > 1 ? ` ${suffix}` : ''})`.toLowerCase())) {
      suffix += 1;
    }
    finalCatName = `${baseName} (Shared${suffix > 1 ? ` ${suffix}` : ''})`;
  }

  const createdCategory = await prisma.category.create({
    data: { name: finalCatName, subjectId: targetSubject.id },
  });

  // Clone text, links, summaries, and topics (never share raw private storageKey across tenants).
  const cloned = sourceResources.length
    ? await prisma.$transaction(
        sourceResources.map((r) =>
          prisma.resource.create({
            data: {
              title: r.title,
              topic: r.topic,
              content: r.content,
              summary: r.summary,
              url: r.url,
              categoryId: createdCategory.id,
            },
          }),
        ),
      )
    : [];

  // Default cloned pack cards to 'reference' so importing 20 cheat sheets doesn't flood Revise.
  for (const card of cloned) {
    await setStoredResourceStatus(req.user.id, card.id, 'reference').catch(() => {});
  }

  res.status(201).json({
    subjectId: targetSubject.id,
    subjectName: targetSubject.name,
    categoryId: createdCategory.id,
    categoryName: createdCategory.name,
    count: cloned.length,
  });

  for (const card of cloned) {
    const idxText = textForResource(card);
    if (idxText.trim()) runInBackground(indexResource(card.id, idxText, req.user.id), 'Indexing cloned card');
  }
}
