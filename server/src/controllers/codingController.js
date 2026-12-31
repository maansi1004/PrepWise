import { v4 as uuidv4 } from 'uuid';
import prisma from '../lib/prisma.js';
import { str, normalizeUrl } from '../lib/http.js';

export const REVIEW_INTERVAL_DAYS = 3;
export const DIFFICULTIES = ['easy', 'medium', 'hard'];
export const PROBLEM_STATUSES = ['scheduled', 'mastered'];
export const REVIEW_ACTIONS = ['again', 'mastered'];
export const PROJECT_STATUSES = ['idea', 'planning', 'building', 'shipped'];

const DDL_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS "CodingProblem" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "platformUrl" TEXT,
    "difficulty" TEXT NOT NULL DEFAULT 'medium',
    "pattern" TEXT,
    "notes" TEXT,
    "status" TEXT NOT NULL DEFAULT 'scheduled',
    "reviewCount" INTEGER NOT NULL DEFAULT 0,
    "solvedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastReviewedAt" TIMESTAMP(3),
    "nextReviewDate" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CodingProblem_pkey" PRIMARY KEY ("id")
  )`,
  `CREATE INDEX IF NOT EXISTS "CodingProblem_userId_nextReviewDate_idx" ON "CodingProblem"("userId", "nextReviewDate")`,
  `CREATE TABLE IF NOT EXISTS "ProjectIdea" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "techStack" JSONB NOT NULL DEFAULT '[]'::jsonb,
    "status" TEXT NOT NULL DEFAULT 'idea',
    "resources" JSONB NOT NULL DEFAULT '[]'::jsonb,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ProjectIdea_pkey" PRIMARY KEY ("id")
  )`,
  `CREATE INDEX IF NOT EXISTS "ProjectIdea_userId_updatedAt_idx" ON "ProjectIdea"("userId", "updatedAt")`,
];

let tablesReady = null;

// Self-initializes the two tables idempotently so live Supabase deployments work on first click
// without requiring a separate manual migration run.
export async function ensureCodingTables() {
  if (!tablesReady) {
    tablesReady = (async () => {
      for (const sql of DDL_STATEMENTS) {
        await prisma.$executeRawUnsafe(sql);
      }
    })().catch((err) => {
      tablesReady = null;
      throw err;
    });
  }
  return tablesReady;
}

export function computeThreeDayReview(now = new Date()) {
  const next = new Date(now);
  next.setDate(next.getDate() + REVIEW_INTERVAL_DAYS);
  return next;
}

export function parseTechStack(raw) {
  if (raw === undefined || raw === null) return [];
  const items = Array.isArray(raw)
    ? raw
    : typeof raw === 'string'
      ? raw.split(',')
      : [];
  const seen = new Set();
  const out = [];
  for (const item of items) {
    const clean = str(item);
    if (!clean) continue;
    const clipped = clean.slice(0, 40);
    const lower = clipped.toLowerCase();
    if (seen.has(lower)) continue;
    seen.add(lower);
    out.push(clipped);
    if (out.length >= 12) break;
  }
  return out;
}

export function validateProjectResources(rawList) {
  if (rawList === undefined || rawList === null) return { ok: true, value: [] };
  if (!Array.isArray(rawList)) return { ok: false, error: 'Resources must be an array' };
  if (rawList.length > 25) return { ok: false, error: 'A project can store at most 25 related resources' };

  const out = [];
  for (const item of rawList) {
    if (!item || typeof item !== 'object') {
      return { ok: false, error: 'Each resource must be an object' };
    }
    const title = str(item.title);
    if (!title) return { ok: false, error: 'Each project resource needs a title' };
    if (title.length > 160) return { ok: false, error: 'Resource title must be 160 characters or fewer' };

    const urlCheck = normalizeUrl(item.url);
    if (urlCheck.error) return { ok: false, error: urlCheck.error };

    const note = str(item.note) || null;
    if (note && note.length > 300) return { ok: false, error: 'Resource note must be 300 characters or fewer' };

    out.push({
      id: str(item.id) || uuidv4(),
      title,
      url: urlCheck.value,
      note,
    });
  }
  return { ok: true, value: out };
}

export function validateProblemInput(body = {}, { partial = false } = {}) {
  const data = {};

  if (!partial || body.title !== undefined) {
    const title = str(body.title);
    if (!title) return { ok: false, error: 'Problem title is required' };
    if (title.length > 200) return { ok: false, error: 'Problem title must be 200 characters or fewer' };
    data.title = title;
  }

  if (!partial || body.platformUrl !== undefined) {
    const url = normalizeUrl(body.platformUrl);
    if (url.error) return { ok: false, error: url.error };
    data.platformUrl = url.value;
  }

  if (!partial || body.difficulty !== undefined) {
    const diff = str(body.difficulty)?.toLowerCase() || 'medium';
    if (!DIFFICULTIES.includes(diff)) {
      return { ok: false, error: `Difficulty must be one of: ${DIFFICULTIES.join(', ')}` };
    }
    data.difficulty = diff;
  }

  if (!partial || body.pattern !== undefined) {
    const pattern = str(body.pattern) || null;
    if (pattern && pattern.length > 80) {
      return { ok: false, error: 'Pattern tag must be 80 characters or fewer' };
    }
    data.pattern = pattern;
  }

  if (!partial || body.notes !== undefined) {
    const notes = str(body.notes) || null;
    if (notes && notes.length > 4000) {
      return { ok: false, error: 'Notes must be 4000 characters or fewer' };
    }
    data.notes = notes;
  }

  return { ok: true, data };
}

export function validateProjectInput(body = {}, { partial = false } = {}) {
  const data = {};

  if (!partial || body.title !== undefined) {
    const title = str(body.title);
    if (!title) return { ok: false, error: 'Project title is required' };
    if (title.length > 200) return { ok: false, error: 'Project title must be 200 characters or fewer' };
    data.title = title;
  }

  if (!partial || body.description !== undefined) {
    const description = str(body.description) || null;
    if (description && description.length > 4000) {
      return { ok: false, error: 'Project description must be 4000 characters or fewer' };
    }
    data.description = description;
  }

  if (!partial || body.status !== undefined) {
    const status = str(body.status)?.toLowerCase() || 'idea';
    if (!PROJECT_STATUSES.includes(status)) {
      return { ok: false, error: `Status must be one of: ${PROJECT_STATUSES.join(', ')}` };
    }
    data.status = status;
  }

  if (!partial || body.techStack !== undefined) {
    data.techStack = parseTechStack(body.techStack);
  }

  if (!partial || body.resources !== undefined) {
    const resCheck = validateProjectResources(body.resources);
    if (!resCheck.ok) return { ok: false, error: resCheck.error };
    data.resources = resCheck.value;
  }

  return { ok: true, data };
}

function presentProblem(row) {
  if (!row) return null;
  return {
    ...row,
    reviewCount: Number(row.reviewCount ?? 0),
  };
}

function presentProject(row) {
  if (!row) return null;
  return {
    ...row,
    techStack: Array.isArray(row.techStack) ? row.techStack : [],
    resources: Array.isArray(row.resources) ? row.resources : [],
  };
}

// ------------------------------------------------------------------ LeetCode Practice Tracker (3-Day Review)

export async function getProblems(req, res) {
  await ensureCodingTables();
  const rows = await prisma.$queryRaw`
    SELECT *
    FROM "CodingProblem"
    WHERE "userId" = ${req.user.id}
    ORDER BY
      CASE WHEN "status" = 'scheduled' THEN 0 ELSE 1 END ASC,
      "nextReviewDate" ASC NULLS LAST,
      "createdAt" DESC
  `;
  res.json(rows.map(presentProblem));
}

export async function createProblem(req, res) {
  const check = validateProblemInput(req.body || {}, { partial: false });
  if (!check.ok) return res.fail(400, check.error);

  await ensureCodingTables();
  const id = uuidv4();
  const now = new Date();
  const nextReviewDate = computeThreeDayReview(now);
  const { title, platformUrl, difficulty, pattern, notes } = check.data;

  const rows = await prisma.$queryRaw`
    INSERT INTO "CodingProblem" (
      "id", "userId", "title", "platformUrl", "difficulty", "pattern", "notes",
      "status", "reviewCount", "solvedAt", "nextReviewDate", "createdAt", "updatedAt"
    )
    VALUES (
      ${id}, ${req.user.id}, ${title}, ${platformUrl}, ${difficulty}, ${pattern}, ${notes},
      'scheduled', 0, ${now}, ${nextReviewDate}, ${now}, ${now}
    )
    RETURNING *
  `;
  res.status(201).json(presentProblem(rows[0]));
}

export async function updateProblem(req, res) {
  const check = validateProblemInput(req.body || {}, { partial: true });
  if (!check.ok) return res.fail(400, check.error);

  await ensureCodingTables();
  const existingRows = await prisma.$queryRaw`
    SELECT * FROM "CodingProblem"
    WHERE "id" = ${req.params.id} AND "userId" = ${req.user.id}
  `;
  const existing = existingRows[0];
  if (!existing) return res.fail(404, 'Coding problem not found');

  const merged = { ...existing, ...check.data };
  const now = new Date();
  const rows = await prisma.$queryRaw`
    UPDATE "CodingProblem"
    SET
      "title" = ${merged.title},
      "platformUrl" = ${merged.platformUrl},
      "difficulty" = ${merged.difficulty},
      "pattern" = ${merged.pattern},
      "notes" = ${merged.notes},
      "updatedAt" = ${now}
    WHERE "id" = ${existing.id} AND "userId" = ${req.user.id}
    RETURNING *
  `;
  res.json(presentProblem(rows[0]));
}

export async function reviewProblem(req, res) {
  const action = str(req.body?.action)?.toLowerCase() || 'again';
  if (!REVIEW_ACTIONS.includes(action)) {
    return res.fail(400, `Review action must be one of: ${REVIEW_ACTIONS.join(', ')}`);
  }

  await ensureCodingTables();
  const existingRows = await prisma.$queryRaw`
    SELECT * FROM "CodingProblem"
    WHERE "id" = ${req.params.id} AND "userId" = ${req.user.id}
  `;
  const existing = existingRows[0];
  if (!existing) return res.fail(404, 'Coding problem not found');

  const now = new Date();
  const status = action === 'mastered' ? 'mastered' : 'scheduled';
  const nextReviewDate = action === 'mastered' ? null : computeThreeDayReview(now);
  const reviewCount = Number(existing.reviewCount ?? 0) + 1;

  const rows = await prisma.$queryRaw`
    UPDATE "CodingProblem"
    SET
      "status" = ${status},
      "reviewCount" = ${reviewCount},
      "lastReviewedAt" = ${now},
      "nextReviewDate" = ${nextReviewDate},
      "updatedAt" = ${now}
    WHERE "id" = ${existing.id} AND "userId" = ${req.user.id}
    RETURNING *
  `;
  res.json(presentProblem(rows[0]));
}

export async function deleteProblem(req, res) {
  await ensureCodingTables();
  const rows = await prisma.$queryRaw`
    DELETE FROM "CodingProblem"
    WHERE "id" = ${req.params.id} AND "userId" = ${req.user.id}
    RETURNING "id"
  `;
  if (!rows.length) return res.fail(404, 'Coding problem not found');
  res.status(204).send();
}

// ------------------------------------------------------------------ Project Ideas Space

export async function getProjects(req, res) {
  await ensureCodingTables();
  const rows = await prisma.$queryRaw`
    SELECT *
    FROM "ProjectIdea"
    WHERE "userId" = ${req.user.id}
    ORDER BY "updatedAt" DESC, "createdAt" DESC
  `;
  res.json(rows.map(presentProject));
}

export async function createProject(req, res) {
  const check = validateProjectInput(req.body || {}, { partial: false });
  if (!check.ok) return res.fail(400, check.error);

  await ensureCodingTables();
  const id = uuidv4();
  const now = new Date();
  const { title, description, status, techStack, resources } = check.data;
  const stackJson = JSON.stringify(techStack);
  const resourcesJson = JSON.stringify(resources);

  const rows = await prisma.$queryRaw`
    INSERT INTO "ProjectIdea" (
      "id", "userId", "title", "description", "techStack", "status", "resources", "createdAt", "updatedAt"
    )
    VALUES (
      ${id}, ${req.user.id}, ${title}, ${description}, ${stackJson}::jsonb, ${status}, ${resourcesJson}::jsonb, ${now}, ${now}
    )
    RETURNING *
  `;
  res.status(201).json(presentProject(rows[0]));
}

export async function updateProject(req, res) {
  const check = validateProjectInput(req.body || {}, { partial: true });
  if (!check.ok) return res.fail(400, check.error);

  await ensureCodingTables();
  const existingRows = await prisma.$queryRaw`
    SELECT * FROM "ProjectIdea"
    WHERE "id" = ${req.params.id} AND "userId" = ${req.user.id}
  `;
  const existing = existingRows[0];
  if (!existing) return res.fail(404, 'Project idea not found');

  const current = presentProject(existing);
  const merged = { ...current, ...check.data };
  const now = new Date();
  const stackJson = JSON.stringify(merged.techStack);
  const resourcesJson = JSON.stringify(merged.resources);

  const rows = await prisma.$queryRaw`
    UPDATE "ProjectIdea"
    SET
      "title" = ${merged.title},
      "description" = ${merged.description},
      "techStack" = ${stackJson}::jsonb,
      "status" = ${merged.status},
      "resources" = ${resourcesJson}::jsonb,
      "updatedAt" = ${now}
    WHERE "id" = ${existing.id} AND "userId" = ${req.user.id}
    RETURNING *
  `;
  res.json(presentProject(rows[0]));
}

export async function deleteProject(req, res) {
  await ensureCodingTables();
  const rows = await prisma.$queryRaw`
    DELETE FROM "ProjectIdea"
    WHERE "id" = ${req.params.id} AND "userId" = ${req.user.id}
    RETURNING "id"
  `;
  if (!rows.length) return res.fail(404, 'Project idea not found');
  res.status(204).send();
}
