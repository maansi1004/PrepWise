import { describe, it, expect } from 'vitest';
import {
  deriveCaptureTitle,
  parseBatchUrls,
  classifyResourceType,
  normalizeResourceStatus,
  MAX_BATCH_URLS,
} from '../src/controllers/libraryController.js';

describe('libraryController helpers (Quick Capture, Type Classifier, Status & Batch URLs)', () => {
  it('validates and normalizes resource workflow statuses with configurable fallbacks', () => {
    expect(normalizeResourceStatus(undefined)).toEqual({ ok: true, status: 'study' });
    expect(normalizeResourceStatus('', 'to_read')).toEqual({ ok: true, status: 'to_read' });
    expect(normalizeResourceStatus('REFERENCE')).toEqual({ ok: true, status: 'reference' });
    expect(normalizeResourceStatus('Archived')).toEqual({ ok: true, status: 'archived' });
    expect(normalizeResourceStatus('bogus').ok).toBe(false);
  });

  it('derives clean titles from explicit title, filename, markdown note, or URL', () => {
    expect(deriveCaptureTitle({ title: '  My Cheat Sheet ', content: 'ignored' })).toBe('My Cheat Sheet');
    expect(deriveCaptureTitle({ fileName: 'system_design-notes.pdf' })).toBe('system design notes');
    expect(deriveCaptureTitle({ content: '# Docker Compose Tips\nUse healthchecks.' })).toBe('Docker Compose Tips');
    expect(deriveCaptureTitle({ url: 'https://developer.mozilla.org/en-US/docs/Web/API/Fetch_API' })).toBe(
      'developer.mozilla.org · Fetch API',
    );
    expect(deriveCaptureTitle({})).toBeNull();
  });

  it('classifies resources into image, file, link, and note', () => {
    expect(classifyResourceType({ mimeType: 'image/png', fileName: 'a.png' })).toBe('image');
    expect(classifyResourceType({ mimeType: 'application/pdf', fileName: 'a.pdf' })).toBe('file');
    expect(classifyResourceType({ url: 'https://example.com' })).toBe('link');
    expect(classifyResourceType({ content: 'Plain snippet' })).toBe('note');
  });

  it('parses, deduplicates, and validates batch tab-dump URLs', () => {
    expect(parseBatchUrls('').ok).toBe(false);
    expect(parseBatchUrls('javascript:alert(1)').ok).toBe(false);
    const tooMany = Array.from({ length: MAX_BATCH_URLS + 1 }, (_, i) => `https://example.com/${i}`);
    expect(parseBatchUrls(tooMany).ok).toBe(false);

    const valid = parseBatchUrls('github.com/facebook/react\nhttps://github.com/facebook/react\n\nnodejs.org/en/docs');
    expect(valid).toEqual({
      ok: true,
      urls: ['https://github.com/facebook/react', 'https://nodejs.org/en/docs'],
    });
  });
});
