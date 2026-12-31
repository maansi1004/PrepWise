import express from 'express';
import {
  getProblems,
  createProblem,
  updateProblem,
  reviewProblem,
  deleteProblem,
  getProjects,
  createProject,
  updateProject,
  deleteProject,
} from '../controllers/codingController.js';

export default function codingRoutes(auth) {
  const router = express.Router();
  router.use(auth);

  // Part 1: LeetCode & DSA practice tracking with automatic 3-day review cycles
  router.get('/problems', getProblems);
  router.post('/problems', createProblem);
  router.patch('/problems/:id', updateProblem);
  router.post('/problems/:id/review', reviewProblem);
  router.delete('/problems/:id', deleteProblem);

  // Part 2: Project Ideas backlog & attached reference resources
  router.get('/projects', getProjects);
  router.post('/projects', createProject);
  router.patch('/projects/:id', updateProject);
  router.delete('/projects/:id', deleteProject);

  return router;
}
