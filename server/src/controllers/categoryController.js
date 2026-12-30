import prisma from '../lib/prisma.js';
import { str } from '../lib/http.js';
import { removeStoredFiles } from './subjectController.js';

async function ownedSubject(req) {
  return prisma.subject.findFirst({ where: { id: req.params.subjectId, userId: req.user.id } });
}

export async function getCategories(req, res) {
  if (!(await ownedSubject(req))) return res.fail(404, 'Subject not found');
  const categories = await prisma.category.findMany({
    where: { subjectId: req.params.subjectId },
    orderBy: { createdAt: 'asc' },
  });
  res.json(categories);
}

export async function createCategory(req, res) {
  const name = str(req.body?.name);
  if (!name) return res.fail(400, 'Name required');
  if (name.length > 60) return res.fail(400, 'Name must be 60 characters or fewer');
  if (!(await ownedSubject(req))) return res.fail(404, 'Subject not found');

  try {
    const category = await prisma.category.create({ data: { name, subjectId: req.params.subjectId } });
    res.status(201).json(category);
  } catch (err) {
    if (err.code === 'P2002') return res.fail(409, 'Category already exists');
    throw err;
  }
}

export async function updateCategory(req, res) {
  const { subjectId, id } = req.params;
  const name = str(req.body?.name);
  if (!name) return res.fail(400, 'Name required');
  if (name.length > 60) return res.fail(400, 'Name must be 60 characters or fewer');

  const category = await prisma.category.findFirst({
    where: { id, subjectId, subject: { userId: req.user.id } },
  });
  if (!category) return res.fail(404, 'Not found');

  try {
    const updated = await prisma.category.update({ where: { id }, data: { name } });
    res.json(updated);
  } catch (err) {
    if (err.code === 'P2002') return res.fail(409, 'Category name already exists');
    throw err;
  }
}

export async function deleteCategory(req, res) {
  const { subjectId, id } = req.params;
  const category = await prisma.category.findFirst({
    where: { id, subjectId, subject: { userId: req.user.id } },
  });
  if (!category) return res.fail(404, 'Not found');

  const withFiles = await prisma.resource.findMany({
    where: { categoryId: id, storageKey: { not: null } },
    select: { storageKey: true },
  });

  await prisma.category.delete({ where: { id } });
  await removeStoredFiles(withFiles);
  res.status(204).send();
}
