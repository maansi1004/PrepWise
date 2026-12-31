import { describe, it, expect } from 'vitest';
import {
  generateShareToken,
  isValidShareToken,
  sanitizePublicResource,
} from '../src/controllers/shareController.js';

describe('shareController token & sanitization helpers', () => {
  it('generates URL-safe high-entropy share tokens that pass validation', () => {
    const a = generateShareToken();
    const b = generateShareToken();
    expect(a).not.toBe(b);
    expect(isValidShareToken(a)).toBe(true);
    expect(isValidShareToken(b)).toBe(true);
    expect(isValidShareToken('short')).toBe(false);
    expect(isValidShareToken('bad/token!')).toBe(false);
  });

  it('strips internal userId, storageKey, and spaced-repetition fields from public resources', () => {
    const sanitized = sanitizePublicResource({
      id: 'r1',
      title: 'Docker Cheat Sheet',
      topic: 'Containers',
      content: '```bash\ndocker ps\n```',
      summary: 'Quick commands.',
      url: 'https://docs.docker.com',
      fileName: 'docker.pdf',
      fileSize: 2048,
      mimeType: 'application/pdf',
      fileUrl: 'https://signed.example.com/docker.pdf',
      storageKey: 'resources/secret-key.pdf',
      userId: 'user-secret',
      easeFactor: 2.35,
      intervalDays: 8,
      nextReviewDate: '2027-01-05T00:00:00.000Z',
    });

    expect(sanitized).toEqual({
      id: 'r1',
      title: 'Docker Cheat Sheet',
      topic: 'Containers',
      content: '```bash\ndocker ps\n```',
      summary: 'Quick commands.',
      url: 'https://docs.docker.com',
      fileName: 'docker.pdf',
      fileSize: 2048,
      mimeType: 'application/pdf',
      fileUrl: 'https://signed.example.com/docker.pdf',
      createdAt: null,
    });
    expect(sanitized).not.toHaveProperty('storageKey');
    expect(sanitized).not.toHaveProperty('userId');
    expect(sanitized).not.toHaveProperty('easeFactor');
  });
});
