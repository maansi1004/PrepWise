import express from 'express';
import {
  getReminders,
  createReminder,
  completeReminder,
  snoozeReminder,
  deleteReminder,
} from '../controllers/reminderController.js';

export default function reminderRoutes(auth) {
  const router = express.Router();
  router.use(auth);
  router.get('/', getReminders);
  router.post('/', createReminder);
  router.patch('/:id/complete', completeReminder);
  router.patch('/:id/snooze', snoozeReminder);
  router.delete('/:id', deleteReminder);
  return router;
}
