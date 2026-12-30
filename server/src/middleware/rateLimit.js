import { rateLimit } from 'express-rate-limit';

// api:    every request, per IP (blunts scraping and password-style hammering)
// upload: file uploads, per signed-in user
// ai:     routes that spend Gemini quota (summarize, semantic search), per signed-in user
export const DEFAULT_LIMITS = {
  api: { windowMs: 15 * 60 * 1000, limit: 600 },
  upload: { windowMs: 60 * 60 * 1000, limit: 30 },
  ai: { windowMs: 15 * 60 * 1000, limit: 60 },
};

const handler = (req, res) =>
  res.fail(429, 'Too many requests. Please slow down and try again shortly.', 'RATE_LIMITED');

const make = (opts, perUser) =>
  rateLimit({
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    handler,
    ...opts,
    // Per-user limiters run after auth, so req.user is set.
    ...(perUser ? { keyGenerator: (req) => req.user?.id ?? 'anonymous' } : {}),
  });

export function createLimiters(overrides = {}) {
  const cfg = {
    api: { ...DEFAULT_LIMITS.api, ...overrides.api },
    upload: { ...DEFAULT_LIMITS.upload, ...overrides.upload },
    ai: { ...DEFAULT_LIMITS.ai, ...overrides.ai },
  };
  return { api: make(cfg.api, false), upload: make(cfg.upload, true), ai: make(cfg.ai, true) };
}
