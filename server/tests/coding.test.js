import { describe, it, expect } from 'vitest';
import {
  computeThreeDayReview,
  parseTechStack,
  validateProblemInput,
  validateProjectInput,
  validateProjectResources,
  REVIEW_INTERVAL_DAYS,
} from '../src/controllers/codingController.js';

describe('codingController validation & 3-day review helpers', () => {
  it('schedules nextReviewDate exactly 3 days ahead without mutating input date', () => {
    const start = new Date('2026-12-31T10:00:00.000Z');
    const next = computeThreeDayReview(start);
    expect(REVIEW_INTERVAL_DAYS).toBe(3);
    expect(start.toISOString()).toBe('2026-12-31T10:00:00.000Z');
    expect(next.toISOString()).toBe('2027-01-03T10:00:00.000Z');
  });

  it('validates coding problem fields, normalizes URLs, and rejects unsafe links', () => {
    expect(validateProblemInput({}).ok).toBe(false);
    expect(validateProblemInput({ title: '   ' }).ok).toBe(false);
    expect(validateProblemInput({ title: 'x'.repeat(201) }).ok).toBe(false);
    expect(validateProblemInput({ title: 'Two Sum', difficulty: 'impossible' }).ok).toBe(false);
    expect(
      validateProblemInput({ title: 'Two Sum', platformUrl: 'javascript:alert(1)' }).ok,
    ).toBe(false);

    const valid = validateProblemInput({
      title: '  LC 146 · LRU Cache ',
      difficulty: 'HARD',
      pattern: ' Hash Map + DLL ',
      platformUrl: 'leetcode.com/problems/lru-cache',
      notes: '  Use dummy head/tail nodes for O(1) eviction. ',
    });
    expect(valid).toEqual({
      ok: true,
      data: {
        title: 'LC 146 · LRU Cache',
        difficulty: 'hard',
        pattern: 'Hash Map + DLL',
        platformUrl: 'https://leetcode.com/problems/lru-cache',
        notes: 'Use dummy head/tail nodes for O(1) eviction.',
      },
    });
  });

  it('supports partial problem updates', () => {
    const patch = validateProblemInput({ notes: 'Updated invariant' }, { partial: true });
    expect(patch).toEqual({ ok: true, data: { notes: 'Updated invariant' } });
  });

  it('deduplicates and trims comma-separated or array tech stacks', () => {
    expect(parseTechStack(' React, Node.js, react , PostgreSQL , ')).toEqual([
      'React',
      'Node.js',
      'PostgreSQL',
    ]);
    expect(parseTechStack(['Go', 'Redis', 'go'])).toEqual(['Go', 'Redis']);
  });

  it('validates project ideas and attached reference resources', () => {
    expect(validateProjectInput({}).ok).toBe(false);
    expect(validateProjectInput({ title: 'App', status: 'archived' }).ok).toBe(false);
    expect(
      validateProjectResources([{ title: 'Bad link', url: 'javascript:evil()' }]).ok,
    ).toBe(false);
    expect(validateProjectResources([{ title: '' }]).ok).toBe(false);

    const okProj = validateProjectInput({
      title: ' Distributed Rate Limiter ',
      status: 'BUILDING',
      techStack: 'Go, Redis, Docker',
      description: 'Token bucket + sliding window counter proxy.',
      resources: [
        { title: 'Redis Lua Docs', url: 'redis.io/docs/interact/programmability', note: 'Atomic scripts' },
        { title: 'Architecture sketch', url: '', note: 'Local whiteboard notes' },
      ],
    });
    expect(okProj.ok).toBe(true);
    expect(okProj.data.title).toBe('Distributed Rate Limiter');
    expect(okProj.data.status).toBe('building');
    expect(okProj.data.techStack).toEqual(['Go', 'Redis', 'Docker']);
    expect(okProj.data.resources).toHaveLength(2);
    expect(okProj.data.resources[0]).toMatchObject({
      title: 'Redis Lua Docs',
      url: 'https://redis.io/docs/interact/programmability',
      note: 'Atomic scripts',
    });
    expect(okProj.data.resources[1]).toMatchObject({
      title: 'Architecture sketch',
      url: null,
      note: 'Local whiteboard notes',
    });
  });
});
