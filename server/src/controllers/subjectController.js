import prisma from '../lib/prisma.js';
import { deleteFile } from '../lib/storage.js';
import { str } from '../lib/http.js';

export async function removeStoredFiles(rows) {
  for (const { storageKey } of rows) {
    if (!storageKey) continue;
    await deleteFile(storageKey).catch((err) =>
      console.error('Storage cleanup failed for', storageKey, err.message));
  }
}

export async function getSubjects(req, res) {
  const subjects = await prisma.subject.findMany({
    where: { userId: req.user.id },
    orderBy: { createdAt: 'asc' },
  });
  res.json(subjects);
}

export async function createSubject(req, res) {
  const name = str(req.body?.name);
  if (!name) return res.fail(400, 'Name required');
  if (name.length > 80) return res.fail(400, 'Name must be 80 characters or fewer');

  try {
    const subject = await prisma.subject.create({ data: { name, userId: req.user.id } });
    res.status(201).json(subject);
  } catch (err) {
    if (err.code === 'P2002') return res.fail(409, 'Subject already exists');
    throw err;
  }
}

export async function updateSubject(req, res) {
  const { id } = req.params;
  const name = str(req.body?.name);
  if (!name) return res.fail(400, 'Name required');
  if (name.length > 80) return res.fail(400, 'Name must be 80 characters or fewer');

  const existing = await prisma.subject.findFirst({ where: { id, userId: req.user.id } });
  if (!existing) return res.fail(404, 'Not found');

  try {
    const updated = await prisma.subject.update({ where: { id }, data: { name } });
    res.json(updated);
  } catch (err) {
    if (err.code === 'P2002') return res.fail(409, 'Subject name already exists');
    throw err;
  }
}

export async function deleteSubject(req, res) {
  const { id } = req.params;
  const existing = await prisma.subject.findFirst({ where: { id, userId: req.user.id } });
  if (!existing) return res.fail(404, 'Not found');

  // Postgres cascades Categories -> Resources -> Chunks, but not storage files.
  // Collect the file URLs first, delete rows, then clean storage (DB-first so a
  // storage failure can only leave an orphan file, never a dangling row).
  const withFiles = await prisma.resource.findMany({
    where: { category: { subjectId: id }, storageKey: { not: null } },
    select: { storageKey: true },
  });

  await prisma.subject.delete({ where: { id } });
  await removeStoredFiles(withFiles);
  res.status(204).send();
}
