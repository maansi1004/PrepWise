import prisma from '../lib/prisma.js';
import { str, parseDate } from '../lib/http.js';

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
