import express from 'express';
import { searchResources, semanticSearch, getRevisionQueue } from '../controllers/resourceController.js';
import { chatWithNotebook, createMockQuiz, evaluateQuizAnswer } from '../controllers/aiController.js';
import { getUsage } from '../services/aiService.js';

// Cross-cutting routes that span every category: mounted at /api
export default function searchRoutes(auth, limits) {
  const router = express.Router();
  router.use(auth);
  router.get('/search', searchResources);
  router.get('/search/semantic', limits.ai, semanticSearch);
  router.get('/revision', getRevisionQueue);
  router.get('/ai/usage', async (req, res) => res.json(await getUsage(req.user.id)));
  router.post('/ai/chat', limits.ai, chatWithNotebook);
  router.post('/ai/quiz', limits.ai, createMockQuiz);
  router.post('/ai/quiz/evaluate', limits.ai, evaluateQuizAnswer);
  return router;
}
