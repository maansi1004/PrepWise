import express from 'express';
import { getTasks, createTask, updateTask, toggleTask, deleteTask } from '../controllers/taskController.js';

export default function taskRoutes(auth) {
  const router = express.Router();
  router.use(auth);
  router.get('/', getTasks);
  router.post('/', createTask);
  router.patch('/:id', updateTask);
  router.patch('/:id/toggle', toggleTask);
  router.delete('/:id', deleteTask);
  return router;
}
