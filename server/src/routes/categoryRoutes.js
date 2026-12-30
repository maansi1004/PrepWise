import express from 'express';
import { getCategories, createCategory, updateCategory, deleteCategory } from '../controllers/categoryController.js';

// Mounted at /api/subjects/:subjectId/categories
export default function categoryRoutes(auth) {
  const router = express.Router({ mergeParams: true });
  router.use(auth);
  router.get('/', getCategories);
  router.post('/', createCategory);
  router.patch('/:id', updateCategory);
  router.delete('/:id', deleteCategory);
  return router;
}
