import prisma from '../lib/prisma.js';
import { str } from '../lib/http.js';
import { askNotebook, buildQuiz, gradeAnswer, AiQuotaError } from '../services/aiService.js';
import { retrieveRagPassages, gatherQuizPassages } from '../services/indexService.js';

const aiQuota = (res) => res.fail(429, 'Daily AI limit reached. It resets at midnight UTC.', 'AI_QUOTA_EXCEEDED');
const aiDown = (res) => res.fail(503, 'The AI service is unavailable right now. Please try again later.', 'AI_UNAVAILABLE');

const ALLOWED_DIFFICULTIES = new Set(['mixed', 'fundamentals', 'deep-dive']);

async function verifyOwnedScope(userId, { subjectId, categoryId, resourceId }) {
  if (resourceId) {
    const r = await prisma.resource.findFirst({
      where: { id: resourceId, category: { subject: { userId } } },
    });
    if (!r) return false;
  }
  if (categoryId) {
    const c = await prisma.category.findFirst({
      where: { id: categoryId, subject: { userId } },
    });
    if (!c) return false;
  }
  if (subjectId) {
    const s = await prisma.subject.findFirst({
      where: { id: subjectId, userId },
    });
    if (!s) return false;
  }
  return true;
}

// POST /api/ai/chat — Grounded "Ask Your Notebook" RAG Q&A with clickable citations.
export async function chatWithNotebook(req, res) {
  const body = req.body || {};
  const question = str(body.question);
  if (!question) return res.fail(400, 'Question is required');
  if (question.length > 500) return res.fail(400, 'Question must be 500 characters or fewer');

  const subjectId = str(body.subjectId) || null;
  const categoryId = str(body.categoryId) || null;
  const history = Array.isArray(body.history)
    ? body.history
        .filter((h) => h && (h.role === 'user' || h.role === 'assistant') && typeof h.content === 'string')
        .slice(-6)
        .map((h) => ({ role: h.role, content: h.content.slice(0, 800) }))
    : [];

  if (!(await verifyOwnedScope(req.user.id, { subjectId, categoryId }))) {
    return res.fail(404, 'Selected subject or category was not found');
  }

  let passages;
  try {
    passages = await retrieveRagPassages(req.user.id, question, { subjectId, categoryId, limit: 8 });
  } catch (err) {
    if (err instanceof AiQuotaError) return aiQuota(res);
    throw err;
  }
  if (passages === null) return aiDown(res);

  let reply;
  try {
    reply = await askNotebook(req.user.id, { question, passages, history });
  } catch (err) {
    if (err instanceof AiQuotaError) return aiQuota(res);
    throw err;
  }
  if (reply.status === 'unavailable' || !reply.answer) return aiDown(res);

  const chosenPassages = reply.citedIndices.length
    ? reply.citedIndices.map((i) => passages[i - 1]).filter(Boolean)
    : passages.slice(0, 3);

  const uniqueSources = new Map();
  for (const p of chosenPassages) {
    if (!uniqueSources.has(p.id)) {
      uniqueSources.set(p.id, {
        id: p.id,
        title: p.title,
        topic: p.topic,
        categoryId: p.categoryId,
        categoryName: p.categoryName,
        subjectName: p.subjectName,
        snippet: p.snippet.slice(0, 220),
      });
    }
  }

  res.json({
    answer: reply.answer,
    followUps: reply.followUps,
    sources: [...uniqueSources.values()],
  });
}

// POST /api/ai/quiz — Generates technical mock-interview questions from a Subject, Category, Resource, or whole notebook.
export async function createMockQuiz(req, res) {
  const body = req.body || {};
  const subjectId = str(body.subjectId) || null;
  const categoryId = str(body.categoryId) || null;
  const resourceId = str(body.resourceId) || null;
  const difficulty = str(body.difficulty) || 'mixed';

  if (!ALLOWED_DIFFICULTIES.has(difficulty)) {
    return res.fail(400, 'Difficulty must be one of: mixed, fundamentals, deep-dive');
  }

  const rawCount = body.count === undefined ? 4 : Number(body.count);
  if (!Number.isInteger(rawCount) || rawCount < 1 || rawCount > 6) {
    return res.fail(400, 'Question count must be an integer between 1 and 6');
  }

  if (!(await verifyOwnedScope(req.user.id, { subjectId, categoryId, resourceId }))) {
    return res.fail(404, 'Selected study scope was not found');
  }

  const passages = await gatherQuizPassages(req.user.id, {
    subjectId,
    categoryId,
    resourceId,
    limit: 12,
  });

  if (!passages.length) {
    return res.fail(422, 'Add some study notes or files first so the AI interviewer has material to quiz you on.');
  }

  let quiz;
  try {
    quiz = await buildQuiz(req.user.id, { passages, count: rawCount, difficulty });
  } catch (err) {
    if (err instanceof AiQuotaError) return aiQuota(res);
    throw err;
  }
  if (quiz.status === 'unavailable') return aiDown(res);
  if (!quiz.questions.length) return res.fail(422, 'Could not generate interview questions from these notes');

  res.json({ questions: quiz.questions });
}

// POST /api/ai/quiz/evaluate — Grades a candidate's mock-interview answer with rubric feedback.
export async function evaluateQuizAnswer(req, res) {
  const body = req.body || {};
  const question = str(body.question);
  const answer = str(body.answer);
  if (!question) return res.fail(400, 'Question is required');
  if (!answer) return res.fail(400, 'Your answer is required');
  if (answer.length > 4000) return res.fail(400, 'Answer must be 4000 characters or fewer');

  const topic = str(body.topic) || '';
  const keyPoints = Array.isArray(body.keyPoints)
    ? body.keyPoints.filter((x) => typeof x === 'string').map((x) => x.trim().slice(0, 200)).filter(Boolean).slice(0, 6)
    : [];

  let graded;
  try {
    graded = await gradeAnswer(req.user.id, { question, answer, keyPoints, topic });
  } catch (err) {
    if (err instanceof AiQuotaError) return aiQuota(res);
    throw err;
  }
  if (graded.status === 'unavailable' || !graded.evaluation) return aiDown(res);

  res.json(graded.evaluation);
}
