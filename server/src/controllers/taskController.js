import { v4 as uuidv4 } from 'uuid';
import prisma from '../lib/prisma.js';
import { str, parseDate } from '../lib/http.js';

const WEEKLY_GOALS_DDL = [
  `CREATE TABLE IF NOT EXISTS "WeeklyGoal" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "weekStart" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "completed" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "WeeklyGoal_pkey" PRIMARY KEY ("id")
  )`,
  `CREATE INDEX IF NOT EXISTS "WeeklyGoal_userId_weekStart_idx" ON "WeeklyGoal"("userId", "weekStart")`,
];

let weeklyGoalsReady = null;

export async function ensureWeeklyGoalsTable() {
  if (!weeklyGoalsReady) {
    weeklyGoalsReady = (async () => {
      for (const sql of WEEKLY_GOALS_DDL) {
        await prisma.$executeRawUnsafe(sql);
      }
    })().catch((err) => {
      weeklyGoalsReady = null;
      throw err;
    });
  }
  return weeklyGoalsReady;
}

export function isValidWeekStart(val) {
  if (typeof val !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(val)) return false;
  const d = new Date(`${val}T12:00:00Z`);
  return !Number.isNaN(d.getTime());
}

export function validateWeeklyGoalInput(body = {}, { partial = false } = {}) {
  const data = {};
  if (!partial || body.title !== undefined) {
    const title = str(body.title);
    if (!title) return { ok: false, error: 'Goal title is required' };
    if (title.length > 200) return { ok: false, error: 'Goal title must be 200 characters or fewer' };
    data.title = title;
  }
  if (!partial || body.weekStart !== undefined) {
    const weekStart = str(body.weekStart);
    if (!isValidWeekStart(weekStart)) {
      return { ok: false, error: 'A valid weekStart (YYYY-MM-DD) is required' };
    }
    data.weekStart = weekStart;
  }
  return { ok: true, data };
}

// ------------------------------------------------------------------ Daily Tasks

export async function getTasks(req, res) {
  const tasks = await prisma.task.findMany({
    where: { userId: req.user.id },
    orderBy: [{ date: 'asc' }, { createdAt: 'asc' }],
  });
  res.json(tasks);
}

export async function createTask(req, res) {
  const title = str(req.body?.title);
  const date = parseDate(req.body?.date);
  if (!title) return res.fail(400, 'Title required');
  if (!date) return res.fail(400, 'A valid date is required');
  if (title.length > 200) return res.fail(400, 'Title must be 200 characters or fewer');

  const task = await prisma.task.create({ data: { title, date, userId: req.user.id } });
  res.status(201).json(task);
}

export async function updateTask(req, res) {
  const { id } = req.params;
  const task = await prisma.task.findFirst({ where: { id, userId: req.user.id } });
  if (!task) return res.fail(404, 'Not found');

  const data = {};
  if (req.body?.title !== undefined) {
    const title = str(req.body.title);
    if (!title) return res.fail(400, 'Title cannot be empty');
    data.title = title;
  }
  if (req.body?.date !== undefined) {
    const date = parseDate(req.body.date);
    if (!date) return res.fail(400, 'A valid date is required');
    data.date = date;
  }

  res.json(await prisma.task.update({ where: { id }, data }));
}

export async function toggleTask(req, res) {
  const { id } = req.params;
  const task = await prisma.task.findFirst({ where: { id, userId: req.user.id } });
  if (!task) return res.fail(404, 'Not found');

  res.json(await prisma.task.update({ where: { id }, data: { completed: !task.completed } }));
}

export async function deleteTask(req, res) {
  const { id } = req.params;
  const task = await prisma.task.findFirst({ where: { id, userId: req.user.id } });
  if (!task) return res.fail(404, 'Not found');

  await prisma.task.delete({ where: { id } });
  res.status(204).send();
}

// ------------------------------------------------------------------ Weekly Goals

export async function getWeeklyGoals(req, res) {
  const weekStart = str(req.query.weekStart);
  if (weekStart && !isValidWeekStart(weekStart)) {
    return res.fail(400, 'Invalid weekStart format (expected YYYY-MM-DD)');
  }

  await ensureWeeklyGoalsTable();
  const rows = weekStart
    ? await prisma.$queryRaw`
        SELECT * FROM "WeeklyGoal"
        WHERE "userId" = ${req.user.id} AND "weekStart" = ${weekStart}
        ORDER BY "createdAt" ASC
      `
    : await prisma.$queryRaw`
        SELECT * FROM "WeeklyGoal"
        WHERE "userId" = ${req.user.id}
        ORDER BY "weekStart" DESC, "createdAt" ASC
      `;
  res.json(rows);
}

export async function createWeeklyGoal(req, res) {
  const check = validateWeeklyGoalInput(req.body || {}, { partial: false });
  if (!check.ok) return res.fail(400, check.error);

  await ensureWeeklyGoalsTable();
  const id = uuidv4();
  const now = new Date();
  const { title, weekStart } = check.data;

  const rows = await prisma.$queryRaw`
    INSERT INTO "WeeklyGoal" ("id", "userId", "weekStart", "title", "completed", "createdAt", "updatedAt")
    VALUES (${id}, ${req.user.id}, ${weekStart}, ${title}, false, ${now}, ${now})
    RETURNING *
  `;
  res.status(201).json(rows[0]);
}

export async function updateWeeklyGoal(req, res) {
  const check = validateWeeklyGoalInput(req.body || {}, { partial: true });
  if (!check.ok) return res.fail(400, check.error);
  if (!check.data.title && !check.data.weekStart) {
    return res.fail(400, 'Provide a title or weekStart to update');
  }

  await ensureWeeklyGoalsTable();
  const existingRows = await prisma.$queryRaw`
    SELECT * FROM "WeeklyGoal"
    WHERE "id" = ${req.params.id} AND "userId" = ${req.user.id}
  `;
  const existing = existingRows[0];
  if (!existing) return res.fail(404, 'Weekly goal not found');

  const nextTitle = check.data.title ?? existing.title;
  const nextWeekStart = check.data.weekStart ?? existing.weekStart;
  const now = new Date();

  const rows = await prisma.$queryRaw`
    UPDATE "WeeklyGoal"
    SET "title" = ${nextTitle}, "weekStart" = ${nextWeekStart}, "updatedAt" = ${now}
    WHERE "id" = ${existing.id} AND "userId" = ${req.user.id}
    RETURNING *
  `;
  res.json(rows[0]);
}

export async function toggleWeeklyGoal(req, res) {
  await ensureWeeklyGoalsTable();
  const existingRows = await prisma.$queryRaw`
    SELECT * FROM "WeeklyGoal"
    WHERE "id" = ${req.params.id} AND "userId" = ${req.user.id}
  `;
  const existing = existingRows[0];
  if (!existing) return res.fail(404, 'Weekly goal not found');

  const nextCompleted = !existing.completed;
  const now = new Date();
  const rows = await prisma.$queryRaw`
    UPDATE "WeeklyGoal"
    SET "completed" = ${nextCompleted}, "updatedAt" = ${now}
    WHERE "id" = ${existing.id} AND "userId" = ${req.user.id}
    RETURNING *
  `;
  res.json(rows[0]);
}

export async function deleteWeeklyGoal(req, res) {
  await ensureWeeklyGoalsTable();
  const rows = await prisma.$queryRaw`
    DELETE FROM "WeeklyGoal"
    WHERE "id" = ${req.params.id} AND "userId" = ${req.user.id}
    RETURNING "id"
  `;
  if (!rows.length) return res.fail(404, 'Weekly goal not found');
  res.status(204).send();
}
