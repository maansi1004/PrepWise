import express from 'express';
import upload from '../middleware/upload.js';
import {
  getResources, createResource, updateResource, deleteResource,
  summarizeResource, generateResourceFlashcards, rateResource, getFileUrl,
} from '../controllers/resourceController.js';
import { batchImportLinks } from '../controllers/libraryController.js';

// Mounted at /api/categories/:categoryId/resources
export default function resourceRoutes(auth, limits) {
  const router = express.Router({ mergeParams: true });
  router.use(auth);
  router.get('/', getResources);
  router.post('/', limits.upload, upload.single('file'), createResource);
  router.post('/batch-links', limits.upload, batchImportLinks);
  router.patch('/:id', updateResource);
  router.delete('/:id', deleteResource);
  router.get('/:id/file-url', getFileUrl);
  router.post('/:id/summarize', limits.ai, summarizeResource);
  router.post('/:id/flashcards', limits.ai, generateResourceFlashcards);
  router.post('/:id/rate', rateResource);
  return router;
}
