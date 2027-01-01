import express from 'express';
import cors from 'cors';
import { attachFail } from './lib/errors.js';
import { createAuthMiddleware } from './middleware/auth.js';
import { createLimiters } from './middleware/rateLimit.js';
import { errorHandler, notFound } from './middleware/errorHandler.js';
import subjectRoutes from './routes/subjectRoutes.js';
import categoryRoutes from './routes/categoryRoutes.js';
import resourceRoutes from './routes/resourceRoutes.js';
import searchRoutes from './routes/searchRoutes.js';
import taskRoutes from './routes/taskRoutes.js';
import codingRoutes from './routes/codingRoutes.js';
import reminderRoutes from './routes/reminderRoutes.js';
import {
  getCategoryShare,
  createCategoryShare,
  revokeCategoryShare,
  getPublicSharedFolder,
  clonePublicSharedFolder,
} from './controllers/shareController.js';

// `auth` and `limits` are injectable so tests can run the real app without Supabase
// and with their own rate limits.
export function createApp({ auth = createAuthMiddleware(), limits: limitOverrides } = {}) {
  const app = express();
  const limits = createLimiters(limitOverrides);

  // Behind a reverse proxy (Render, Railway, Nginx...) set TRUST_PROXY=1 so rate limits see real client IPs.
  if (process.env.TRUST_PROXY) {
    const v = process.env.TRUST_PROXY;
    app.set('trust proxy', /^\d+$/.test(v) ? Number(v) : v);
  }

  app.use(attachFail);

  const origins = (process.env.CLIENT_ORIGIN || 'http://localhost:5173,http://localhost:5174')
    .split(',')
    .map((o) => o.trim());
  app.use(cors({ origin: origins }));
  app.use(express.json({ limit: '1mb' }));
  app.use('/api', limits.api);

  app.get('/api/health', (req, res) => res.json({ status: 'ok' }));
  app.get('/api/me', auth, (req, res) => res.json({ id: req.user.id, email: req.user.email }));

  // Public read-only shared folder view + authenticated 1-click "Copy Folder to My PrepAll"
  app.get('/api/public/shares/:token', getPublicSharedFolder);
  app.post('/api/public/shares/:token/clone', auth, clonePublicSharedFolder);

  app.get('/api/categories/:categoryId/share', auth, getCategoryShare);
  app.post('/api/categories/:categoryId/share', auth, createCategoryShare);
  app.delete('/api/categories/:categoryId/share', auth, revokeCategoryShare);

  app.use('/api/subjects/:subjectId/categories', categoryRoutes(auth));
  app.use('/api/subjects', subjectRoutes(auth));
  app.use('/api/categories/:categoryId/resources', resourceRoutes(auth, limits));
  app.use('/api/tasks', taskRoutes(auth));
  app.use('/api/reminders', reminderRoutes(auth));
  app.use('/api/coding', codingRoutes(auth));
  app.use('/api', searchRoutes(auth, limits));

  app.use(notFound);
  app.use(errorHandler);
  return app;
}
