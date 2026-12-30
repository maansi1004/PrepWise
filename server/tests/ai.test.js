import { describe, it, expect, vi, beforeEach } from 'vitest';
import { makePdf } from './helpers/pdf.js';

const generateContent = vi.fn();
const embedContent = vi.fn();

vi.mock('@google/genai', () => ({
  GoogleGenAI: class {
    constructor() {
      this.models = { generateContent, embedContent };
    }
  },
}));

const { parseModelJson, getTopicAndSummary, getEmbeddings, extractPdfText, EMBEDDING_DIM } = await import('../src/lib/ai.js');

beforeEach(() => {
  generateContent.mockReset();
  embedContent.mockReset();
});

describe('parseModelJson', () => {
  it('parses clean JSON', () => {
    expect(parseModelJson('{"a":1}')).toEqual({ a: 1 });
  });
  it('strips markdown fences', () => {
    expect(parseModelJson('```json\n{"a":1}\n```')).toEqual({ a: 1 });
  });
  it('extracts JSON surrounded by chatter', () => {
    expect(parseModelJson('Sure! Here you go: {"a":1} Hope that helps')).toEqual({ a: 1 });
  });
  it('returns null for garbage / empty', () => {
    expect(parseModelJson('no json here')).toBeNull();
    expect(parseModelJson('')).toBeNull();
    expect(parseModelJson(null)).toBeNull();
  });
});

describe('getTopicAndSummary', () => {
  const longText = 'Deadlock occurs when processes hold resources while waiting for others. '.repeat(5);

  it('returns topic and summary from a valid model reply', async () => {
    generateContent.mockResolvedValue({ text: '{"topic":" Deadlock Basics ","summary":"About deadlock."}' });
    const out = await getTopicAndSummary(longText);
    expect(out).toEqual({ ok: true, topic: 'Deadlock Basics', summary: 'About deadlock.' });
    expect(generateContent.mock.calls[0][0].config.responseMimeType).toBe('application/json');
  });

  it('skips the API entirely for text that is too short (ok, nothing to summarise)', async () => {
    expect(await getTopicAndSummary('too short')).toEqual({ ok: true, topic: null, summary: null });
    expect(await getTopicAndSummary(null)).toEqual({ ok: true, topic: null, summary: null });
    expect(generateContent).not.toHaveBeenCalled();
  });

  it('caps what is sent to the model at 6000 characters', async () => {
    generateContent.mockResolvedValue({ text: '{"topic":"t","summary":"s"}' });
    await getTopicAndSummary('x'.repeat(20000));
    expect(generateContent.mock.calls[0][0].contents.length).toBeLessThan(6400);
  });

  it('reports ok:false (never throws) when the API fails, so callers can say "AI unavailable"', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    generateContent.mockRejectedValue(new Error('404 model gone'));
    expect(await getTopicAndSummary(longText)).toEqual({ ok: false, topic: null, summary: null });
  });

  it('reports ok:false when the model returns non-JSON', async () => {
    generateContent.mockResolvedValue({ text: 'I cannot do that' });
    expect(await getTopicAndSummary(longText)).toEqual({ ok: false, topic: null, summary: null });
  });
});

describe('getEmbeddings', () => {
  const vec = () => ({ values: new Array(EMBEDDING_DIM).fill(0.1) });

  it('returns one vector per input and requests 768 dimensions', async () => {
    embedContent.mockResolvedValue({ embeddings: [vec(), vec()] });
    const out = await getEmbeddings(['a', 'b']);
    expect(out).toHaveLength(2);
    expect(out[0]).toHaveLength(EMBEDDING_DIM);
    expect(embedContent.mock.calls[0][0].config.outputDimensionality).toBe(768);
  });

  it('batches large inputs (50 per request)', async () => {
    embedContent.mockImplementation(async ({ contents }) => ({ embeddings: contents.map(vec) }));
    const out = await getEmbeddings(Array.from({ length: 120 }, (_, i) => `text ${i}`));
    expect(out).toHaveLength(120);
    expect(embedContent).toHaveBeenCalledTimes(3);
  });

  it('returns null if the API errors or returns the wrong dimension', async () => {
    embedContent.mockRejectedValue(new Error('boom'));
    expect(await getEmbeddings(['a'])).toBeNull();
    embedContent.mockResolvedValue({ embeddings: [{ values: [1, 2, 3] }] });
    expect(await getEmbeddings(['a'])).toBeNull();
  });
});

describe('extractPdfText (real pdf-parse on a generated PDF)', () => {
  it('extracts text from a text PDF', async () => {
    const pdf = makePdf(['Operating Systems Notes', 'Deadlock needs four conditions.', 'Mutual exclusion and hold and wait.']);
    const text = await extractPdfText(pdf);
    expect(text).toContain('Operating Systems Notes');
    expect(text).toContain('Deadlock needs four conditions.');
  });

  it('extracts across multiple pages', async () => {
    const lines = Array.from({ length: 100 }, (_, i) => `Line number ${i} of the document`);
    const text = await extractPdfText(makePdf(lines));
    expect(text).toContain('Line number 0 of');
    expect(text).toContain('Line number 99 of');
  });

  it('returns null (does not throw) for a corrupt file', async () => {
    expect(await extractPdfText(Buffer.from('this is not a pdf'))).toBeNull();
  });
});
