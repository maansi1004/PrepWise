import express from 'express';
import { getSubjects, createSubject, updateSubject, deleteSubject } from '../controllers/subjectController.js';

export default function subjectRoutes(auth) {
  const router = express.Router();
  router.use(auth);
  router.get('/', getSubjects);
  router.post('/', createSubject);
  router.patch('/:id', updateSubject);
  router.delete('/:id', deleteSubject);
  return router;
}
