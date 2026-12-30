import { describe, it, expect, vi } from 'vitest';

const getSession = vi.hoisted(() => vi.fn());
vi.mock('../src/lib/supabase.js', () => ({
  supabase: { auth: { getSession } },
  supabaseConfigured: true,
}));

const { default: api } = await import('../src/api/axios.js');
const { errorMessage, todayLocalISO, formatDay, reviewLabel } = await import('../src/lib/format.js');

describe('axios instance', () => {
  const run = async () => {
    const handler = api.interceptors.request.handlers[0].fulfilled;
    return handler({ headers: {} });
  };

  it('attaches the Supabase access token as a Bearer header', async () => {
    getSession.mockResolvedValue({ data: { session: { access_token: 'abc123' } } });
    expect((await run()).headers.Authorization).toBe('Bearer abc123');
  });

  it('sends no Authorization header when signed out', async () => {
    getSession.mockResolvedValue({ data: { session: null } });
    expect((await run()).headers.Authorization).toBeUndefined();
  });

  it('points at the backend /api by default', () => {
    expect(api.defaults.baseURL).toBe('http://localhost:5000/api');
  });
});

describe('format helpers', () => {
  it('errorMessage prefers the API error, then the JS error, then the fallback', () => {
    expect(errorMessage({ response: { data: { error: 'API says no' } }, message: 'x' })).toBe('API says no');
    expect(errorMessage(new Error('network down'))).toBe('network down');
    expect(errorMessage({}, 'fallback')).toBe('fallback');
  });

  it('todayLocalISO is a YYYY-MM-DD string in the local timezone', () => {
    expect(todayLocalISO()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 2, 4, 23, 30)); // 4 Mar, late evening local time
    expect(todayLocalISO()).toBe('2026-03-04');
    vi.useRealTimers();
  });

  it('formatDay does not shift the day', () => {
    expect(formatDay('2026-03-04')).toContain('4');
  });
});

describe('reviewLabel', () => {
  const now = new Date('2026-03-10T12:00:00Z');
  it('describes never-reviewed, due and upcoming resources', () => {
    expect(reviewLabel({ nextReviewDate: null }, now)).toBe('not reviewed yet');
    expect(reviewLabel({ nextReviewDate: '2026-03-10T11:00:00Z' }, now)).toBe('due now');
    expect(reviewLabel({ nextReviewDate: '2026-03-11T12:00:00Z' }, now)).toBe('next review in 1 day');
    expect(reviewLabel({ nextReviewDate: '2026-03-14T01:00:00Z' }, now)).toBe('next review in 4 days');
  });
});
