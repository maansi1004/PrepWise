import { describe, it, expect } from 'vitest';
import { computeNextSchedule, MIN_EASE } from '../src/lib/scheduler.js';

const NOW = new Date('2026-01-10T10:00:00Z');
const run = (rating, easeFactor = 2.5, intervalDays = 6) =>
  computeNextSchedule({ rating, easeFactor, intervalDays, now: NOW });

describe('computeNextSchedule', () => {
  it('again resets interval to 0 (due immediately for revision) and lowers ease by 0.2', () => {
    const r = run('again');
    expect(r.intervalDays).toBe(0);
    expect(r.easeFactor).toBe(2.3);
    expect(r.nextReviewDate.toISOString()).toBe(NOW.toISOString());
  });

  it('good multiplies the interval by the ease factor and keeps ease unchanged', () => {
    const r = run('good', 2.5, 6);
    expect(r.intervalDays).toBe(15);
    expect(r.easeFactor).toBe(2.5);
  });

  it('hard flags the card for immediate revision (interval 0) and lowers ease by 0.15', () => {
    const r = run('hard', 2.5, 6);
    expect(r.intervalDays).toBe(0);
    expect(r.easeFactor).toBe(2.35);
    expect(r.nextReviewDate.toISOString()).toBe(NOW.toISOString());
  });

  it('easy grows the interval and raises ease by 0.15', () => {
    const r = run('easy', 2.5, 6);
    expect(r.intervalDays).toBe(15);
    expect(r.easeFactor).toBe(2.65);
  });

  it('a never-reviewed resource (interval 0) gets 1 day for good/easy and stays due (0) for hard/again', () => {
    for (const rating of ['good', 'easy']) expect(run(rating, 2.5, 0).intervalDays).toBe(1);
    for (const rating of ['again', 'hard']) expect(run(rating, 2.5, 0).intervalDays).toBe(0);
  });

  it('never drops ease below the 1.3 floor', () => {
    expect(run('again', 1.3, 4).easeFactor).toBe(MIN_EASE);
    expect(run('hard', 1.35, 4).easeFactor).toBe(MIN_EASE);
  });

  it('interval never becomes 0 even with tiny ease', () => {
    expect(run('good', 1.3, 1).intervalDays).toBeGreaterThanOrEqual(1);
  });

  it('schedules nextReviewDate exactly intervalDays after now', () => {
    const r = run('good', 2.5, 6);
    expect(r.nextReviewDate.toISOString()).toBe('2026-01-25T10:00:00.000Z');
  });

  it('does not mutate the `now` argument', () => {
    run('good');
    expect(NOW.toISOString()).toBe('2026-01-10T10:00:00.000Z');
  });

  it('rejects unknown ratings', () => {
    expect(() => run('perfect')).toThrow(/Invalid rating/);
  });

  it('repeated "good" ratings produce growing intervals', () => {
    let state = { easeFactor: 2.5, intervalDays: 0 };
    const seen = [];
    for (let i = 0; i < 5; i++) {
      state = computeNextSchedule({ rating: 'good', ...state, now: NOW });
      seen.push(state.intervalDays);
    }
    expect(seen).toEqual([1, 3, 8, 20, 50]);
  });

  it('struggling after success flags the card immediately (interval 0) and slows later growth', () => {
    const grown = computeNextSchedule({ rating: 'good', easeFactor: 2.5, intervalDays: 20, now: NOW });
    const lapsed = computeNextSchedule({ rating: 'again', ...grown, now: NOW });
    expect(lapsed.intervalDays).toBe(0);
    expect(lapsed.easeFactor).toBeLessThan(grown.easeFactor);
  });
});
