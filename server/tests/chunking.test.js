import { describe, it, expect } from 'vitest';
import { chunkText } from '../src/lib/chunking.js';

describe('chunkText', () => {
  it('returns [] for empty / non-string input', () => {
    expect(chunkText('')).toEqual([]);
    expect(chunkText(null)).toEqual([]);
    expect(chunkText(undefined)).toEqual([]);
    expect(chunkText(42)).toEqual([]);
  });

  it('drops fragments that are too short to mean anything', () => {
    expect(chunkText('Hi\n\nok\n\n1')).toEqual([]);
  });

  it('keeps a short document as a single chunk', () => {
    const text = 'Deadlock happens when processes wait on each other forever.';
    expect(chunkText(text)).toEqual([text]);
  });

  it('groups whole paragraphs and never splits one that fits', () => {
    const p = (n) => `Paragraph ${n} `.padEnd(300, 'x');
    const chunks = chunkText([p(1), p(2), p(3), p(4)].join('\n\n'), 700);
    expect(chunks.length).toBe(2);
    expect(chunks[0]).toContain('Paragraph 1');
    expect(chunks[0]).toContain('Paragraph 2');
    expect(chunks[1]).toContain('Paragraph 3');
  });

  it('never produces a chunk larger than the target size', () => {
    const sentence = 'The scheduler picks the next process to run based on priority. ';
    const longParagraph = sentence.repeat(60);
    for (const size of [200, 500, 800]) {
      const chunks = chunkText(`${longParagraph}\n\n${longParagraph}`, size);
      expect(chunks.length).toBeGreaterThan(1);
      for (const c of chunks) expect(c.length).toBeLessThanOrEqual(size);
    }
  });

  it('splits oversized paragraphs on sentence boundaries when possible', () => {
    const text = Array.from({ length: 20 }, (_, i) => `Sentence number ${i} is complete.`).join(' ');
    const chunks = chunkText(text, 150);
    for (const c of chunks) expect(c.endsWith('.')).toBe(true);
  });

  it('hard-splits a single sentence longer than the limit', () => {
    const chunks = chunkText('a'.repeat(1000), 300);
    expect(chunks.length).toBe(4);
    for (const c of chunks) expect(c.length).toBeLessThanOrEqual(300);
  });

  it('handles PDF-style text that uses single newlines and no blank lines', () => {
    const lines = Array.from({ length: 80 }, (_, i) => `Line ${i}: processes communicate using pipes and sockets.`);
    const chunks = chunkText(lines.join('\n'), 400);
    expect(chunks.length).toBeGreaterThan(5);
    for (const c of chunks) expect(c.length).toBeLessThanOrEqual(400);
  });

  it('normalizes Windows line endings and repeated spaces', () => {
    const chunks = chunkText('First   paragraph   here, long enough.\r\n\r\nSecond paragraph here, also long enough.');
    expect(chunks).toHaveLength(1);
    expect(chunks[0]).toBe('First paragraph here, long enough.\n\nSecond paragraph here, also long enough.');
  });

  it('does not lose content (every sentence survives chunking)', () => {
    const sentences = Array.from({ length: 40 }, (_, i) => `Fact ${i} about operating systems matters.`);
    const joined = chunkText(sentences.join(' '), 200).join(' ');
    for (const s of sentences) expect(joined).toContain(s);
  });
});
