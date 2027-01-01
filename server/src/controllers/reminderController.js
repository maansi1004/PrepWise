import { v4 as uuidv4 } from 'uuid';
import prisma from '../lib/prisma.js';
import { str, parseDate } from '../lib/http.js';

export const MAX_SNOOZE_MINUTES = 30 * 24 * 60; // up to 30 days

const REMINDER_DDL = [
  `CREATE TABLE IF NOT EXISTS "Reminder" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "remindAt" TIMESTAMP(3) NOT NULL,
    "completed" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Reminder_pkey" PRIMARY KEY ("id")
  )`,
  `CREATE INDEX IF NOT EXISTS "Reminder_userId_completed_remindAt_idx" ON "Reminder"("userId", "completed", "remindAt")`,
];

let remindersTableReady = null;

export async function ensureRemindersTable() {
  if (!remindersTableReady) {
    remindersTableReady = (async () => {
      for (const sql of REMINDER_DDL) {
        await prisma.$executeRawUnsafe(sql);
      }
    })().catch((err) => {
      remindersTableReady = null;
      throw err;
    });
  }
  return remindersTableReady;
}

export function validateReminderInput(body = {}) {
  const title = str(body.title);
  if (!title) return { ok: false, error: 'Reminder text is required' };
  if (title.length > 200) return { ok: false, error: 'Reminder text must be 200 characters or fewer' };

  const remindAt = parseDate(body.remindAt);
  if (!remindAt) return { ok: false, error: 'A valid reminder date and time is required' };

  return { ok: true, data: { title, remindAt } };
}

export function validateSnoozeInput(body = {}, now = new Date()) {
  if (body.remindAt !== undefined) {
    const remindAt = parseDate(body.remindAt);
    if (!remindAt) return { ok: false, error: 'A valid snooze date and time is required' };
    return { ok: true, remindAt };
  }

  const mins = Number(body.minutes);
  if (!Number.isFinite(mins) || mins < 1 || mins > MAX_SNOOZE_MINUTES) {
    return { ok: false, error: `Snooze minutes must be between 1 and ${MAX_SNOOZE_MINUTES}` };
  }
  return { ok: true, remindAt: new Date(now.getTime() + Math.round(mins * 60000)) };
}

// GET /api/reminders — List all reminders for the signed-in user (active soonest first, then completed).
export async function getReminders(req, res) {
  await ensureRemindersTable();
  const rows = await prisma.$queryRaw`
    SELECT *
    FROM "Reminder"
    WHERE "userId" = ${req.user.id}
    ORDER BY "completed" ASC, "remindAt" ASC, "createdAt" DESC
  `;
  res.json(rows);
}

// POST /api/reminders — Schedule a new timed reminder.
export async function createReminder(req, res) {
  const check = validateReminderInput(req.body || {});
  if (!check.ok) return res.fail(400, check.error);

  await ensureRemindersTable();
  const id = uuidv4();
  const now = new Date();
  const { title, remindAt } = check.data;

  const rows = await prisma.$queryRaw`
    INSERT INTO "Reminder" ("id", "userId", "title", "remindAt", "completed", "createdAt", "updatedAt")
    VALUES (${id}, ${req.user.id}, ${title}, ${remindAt}, false, ${now}, ${now})
    RETURNING *
  `;
  res.status(201).json(rows[0]);
}

// PATCH /api/reminders/:id/complete — Toggle or explicitly mark a reminder done.
export async function completeReminder(req, res) {
  const explicit = req.body?.completed;
  if (explicit !== undefined && typeof explicit !== 'boolean') {
    return res.fail(400, 'completed must be a boolean when provided');
  }

  await ensureRemindersTable();
  const existingRows = await prisma.$queryRaw`
    SELECT * FROM "Reminder"
    WHERE "id" = ${req.params.id} AND "userId" = ${req.user.id}
  `;
  const existing = existingRows[0];
  if (!existing) return res.fail(404, 'Reminder not found');

  const nextCompleted = explicit !== undefined ? explicit : !existing.completed;
  const now = new Date();
  const rows = await prisma.$queryRaw`
    UPDATE "Reminder"
    SET "completed" = ${nextCompleted}, "updatedAt" = ${now}
    WHERE "id" = ${existing.id} AND "userId" = ${req.user.id}
    RETURNING *
  `;
  res.json(rows[0]);
}

// PATCH /api/reminders/:id/snooze — Push a due/upcoming reminder forward by N minutes (or to a new timestamp).
export async function snoozeReminder(req, res) {
  const check = validateSnoozeInput(req.body || {});
  if (!check.ok) return res.fail(400, check.error);

  await ensureRemindersTable();
  const existingRows = await prisma.$queryRaw`
    SELECT * FROM "Reminder"
    WHERE "id" = ${req.params.id} AND "userId" = ${req.user.id}
  `;
  const existing = existingRows[0];
  if (!existing) return res.fail(404, 'Reminder not found');

  const now = new Date();
  const rows = await prisma.$queryRaw`
    UPDATE "Reminder"
    SET "remindAt" = ${check.remindAt}, "completed" = false, "updatedAt" = ${now}
    WHERE "id" = ${existing.id} AND "userId" = ${req.user.id}
    RETURNING *
  `;
  res.json(rows[0]);
}

// DELETE /api/reminders/:id — Delete a reminder.
export async function deleteReminder(req, res) {
  await ensureRemindersTable();
  const rows = await prisma.$queryRaw`
    DELETE FROM "Reminder"
    WHERE "id" = ${req.params.id} AND "userId" = ${req.user.id}
    RETURNING "id"
  `;
  if (!rows.length) return res.fail(404, 'Reminder not found');
  res.status(204).send();
}
