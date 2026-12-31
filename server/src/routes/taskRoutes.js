import express from 'express';
import {
  getTasks,
  createTask,
  updateTask,
  toggleTask,
  deleteTask,
  getWeeklyGoals,
  createWeeklyGoal,
  updateWeeklyGoal,
  toggleWeeklyGoal,
  deleteWeeklyGoal,
} from '../controllers/taskController.js';

export default function taskRoutes(auth) {
  const router = express.Router();
  router.use(auth);

  // Weekly Goals routes MUST come before /:id wildcard routes
  router.get('/weekly-goals', getWeeklyGoals);
  router.post('/weekly-goals', createWeeklyGoal);
  router.patch('/weekly-goals/:id', updateWeeklyGoal);
  router.patch('/weekly-goals/:id/toggle', toggleWeeklyGoal);
  router.delete('/weekly-goals/:id', deleteWeeklyGoal);

  // Daily Tasks routes
  router.get('/', getTasks);
  router.post('/', createTask);
  router.patch('/:id', updateTask);
  router.patch('/:id/toggle', toggleTask);
  router.delete('/:id', deleteTask);
  return router;
}
