import { describe, it, expect } from 'vitest';
import { sanitizeFileName, buildStorageKey, decodeFileName } from '../src/lib/storageKey.js';
import { normalizeUrl, parseDate, str } from '../src/lib/http.js';
import { isValidWeekStart, validateWeeklyGoalInput } from '../src/controllers/taskController.js';

describe('storage keys', () => {
  it('replaces spaces, brackets and ampersands (the exact filename that broke Supabase)', () => {
    const name = '26TS13_[SRIB-PRISM] Methods and System for AI Driven Consent & Privacy (3) (1).pdf';
    const clean = sanitizeFileName(name);
    expect(clean).toMatch(/^[a-zA-Z0-9._-]+$/);
    expect(clean.endsWith('.pdf')).toBe(true);
  });

  it('keeps the extension and truncates very long names', () => {
    const clean = sanitizeFileName(`${'a'.repeat(300)}.pdf`);
    expect(clean.length).toBeLessThanOrEqual(95);
    expect(clean.endsWith('.pdf')).toBe(true);
  });

  it('handles names with no usable characters', () => {
    expect(sanitizeFileName('???.png')).toMatch(/\.png$/);
    expect(sanitizeFileName('')).toBe('file');
  });

  it('buildStorageKey is unique per call and always under resources/', () => {
    const a = buildStorageKey('notes.pdf');
    const b = buildStorageKey('notes.pdf');
    expect(a).not.toBe(b);
    expect(a.startsWith('resources/')).toBe(true);
  });

  it('decodeFileName repairs UTF-8 names read as latin1 and leaves ASCII alone', () => {
    const mangled = Buffer.from('résumé.pdf', 'utf8').toString('latin1');
    expect(decodeFileName(mangled)).toBe('résumé.pdf');
    expect(decodeFileName('plain.pdf')).toBe('plain.pdf');
  });
});

describe('http helpers', () => {
  it('normalizeUrl adds https:// to bare domains', () => {
    expect(normalizeUrl('github.com/maansi').value).toBe('https://github.com/maansi');
  });
  it('normalizeUrl keeps valid http(s) URLs', () => {
    expect(normalizeUrl('http://example.com/a?b=1').value).toBe('http://example.com/a?b=1');
  });
  it('normalizeUrl rejects dangerous schemes', () => {
    expect(normalizeUrl('javascript:alert(1)').error).toBeTruthy();
    expect(normalizeUrl('ftp://example.com').error).toBeTruthy();
  });
  it('normalizeUrl treats empty as "no url"', () => {
    expect(normalizeUrl('   ').value).toBeNull();
    expect(normalizeUrl(undefined).value).toBeNull();
  });
  it('parseDate and str behave on bad input', () => {
    expect(parseDate('nope')).toBeNull();
    expect(parseDate('2026-03-04').toISOString()).toBe('2026-03-04T00:00:00.000Z');
    expect(str(5)).toBe('');
    expect(str('  hi  ')).toBe('hi');
  });
});

describe('weekly goals validation helpers', () => {
  it('validates YYYY-MM-DD weekStart strings and goal titles', () => {
    expect(isValidWeekStart('2026-12-28')).toBe(true);
    expect(isValidWeekStart('2026/12/28')).toBe(false);
    expect(isValidWeekStart('')).toBe(false);

    expect(validateWeeklyGoalInput({}).ok).toBe(false);
    expect(validateWeeklyGoalInput({ title: 'Ship MVP', weekStart: 'bad' }).ok).toBe(false);
    expect(
      validateWeeklyGoalInput({ title: '  Ship project MVP  ', weekStart: '2026-12-28' }),
    ).toEqual({
      ok: true,
      data: { title: 'Ship project MVP', weekStart: '2026-12-28' },
    });
  });
});
