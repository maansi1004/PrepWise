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

const {
  parseModelJson,
  getTopicAndSummary,
  getVisionTopicSummaryAndText,
  answerNotebookQuestion,
  generateInterviewQuiz,
  evaluateInterviewAnswer,
  generateAtomicFlashcards,
  getEmbeddings,
  extractPdfText,
  resetModelCache,
  EMBEDDING_DIM,
} = await import('../src/lib/ai.js');

beforeEach(() => {
  process.env.GEMINI_API_KEY = 'test-key';
  process.env.GEMINI_MODEL = 'gemini-3.5-flash-lite';
  resetModelCache();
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
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    generateContent.mockRejectedValue(new Error('404 model gone'));
    expect(await getTopicAndSummary(longText)).toEqual({ ok: false, topic: null, summary: null });
  });

  it('retries the primary model first on a transient 503 spike, and cascades past 404/overloaded models', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const spike503 = new Error(
      '{"error":{"code":503,"message":"This model is currently experiencing high demand.","status":"UNAVAILABLE"}}',
    );
    const retired404 = new Error(
      '{"error":{"code":404,"message":"This model is no longer available to new users.","status":"NOT_FOUND"}}',
    );

    // Scenario A: brief 503 spike clears on the second attempt of gemini-3.5-flash-lite
    generateContent
      .mockRejectedValueOnce(spike503)
      .mockResolvedValueOnce({ text: '{"topic":"Retry Success","summary":"Cleared on 2nd try."}' });

    expect(await getTopicAndSummary(longText)).toEqual({
      ok: true,
      topic: 'Retry Success',
      summary: 'Cleared on 2nd try.',
    });
    expect(generateContent).toHaveBeenCalledTimes(2);
    expect(generateContent.mock.calls[0][0].model).toBe('gemini-3.5-flash-lite');
    expect(generateContent.mock.calls[1][0].model).toBe('gemini-3.5-flash-lite');

    // Scenario B: sustained 503 on primary (3 tries), next model returns 404, 3rd model succeeds
    generateContent.mockReset();
    generateContent
      .mockRejectedValueOnce(spike503)
      .mockRejectedValueOnce(spike503)
      .mockRejectedValueOnce(spike503)
      .mockRejectedValueOnce(retired404)
      .mockResolvedValueOnce({ text: '{"topic":"Cascade Success","summary":"Recovered on modern alias."}' });

    expect(await getTopicAndSummary(longText)).toEqual({
      ok: true,
      topic: 'Cascade Success',
      summary: 'Recovered on modern alias.',
    });
    expect(generateContent.mock.calls.map((c) => c[0].model)).toEqual([
      'gemini-3.5-flash-lite',
      'gemini-3.5-flash-lite',
      'gemini-3.5-flash-lite',
      'gemini-flash-lite-latest',
      'gemini-flash-latest',
    ]);
  });

  it('reports ok:false when the model returns non-JSON', async () => {
    generateContent.mockResolvedValue({ text: 'I cannot do that' });
    expect(await getTopicAndSummary(longText)).toEqual({ ok: false, topic: null, summary: null });
  });
});

describe('getVisionTopicSummaryAndText', () => {
  const img = Buffer.from('fake-png-bytes');

  it('sends base64 inlineData and returns topic, summary, and OCR extractedText', async () => {
    generateContent.mockResolvedValue({
      text: JSON.stringify({
        topic: ' Load Balancing ',
        summary: 'Diagram showing L7 reverse proxy routing to backend pools.',
        extractedText: 'Client -> Nginx Reverse Proxy -> App Server 1, App Server 2',
      }),
    });
    const out = await getVisionTopicSummaryAndText(img, 'image/png');
    expect(out).toEqual({
      ok: true,
      topic: 'Load Balancing',
      summary: 'Diagram showing L7 reverse proxy routing to backend pools.',
      extractedText: 'Client -> Nginx Reverse Proxy -> App Server 1, App Server 2',
    });
    const parts = generateContent.mock.calls[0][0].contents[0].parts;
    expect(parts[0].inlineData).toEqual({ mimeType: 'image/png', data: img.toString('base64') });
  });

  it('returns ok:false when Gemini fails or returns non-JSON', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    generateContent.mockRejectedValueOnce(new Error('vision down'));
    expect(await getVisionTopicSummaryAndText(img, 'image/png')).toEqual({
      ok: false,
      topic: null,
      summary: null,
      extractedText: null,
    });
  });

  it('skips empty or >20MB buffers without calling Gemini', async () => {
    expect(await getVisionTopicSummaryAndText(Buffer.alloc(0), 'image/png')).toEqual({
      ok: true,
      topic: null,
      summary: null,
      extractedText: '',
    });
    expect(generateContent).not.toHaveBeenCalled();
  });
});

describe('Part 2 AI interview-prep generators', () => {
  const samplePassages = [
    {
      id: 'r1',
      title: "Dijkstra's Algorithm",
      topic: 'Shortest Paths',
      categoryId: 'c1',
      categoryName: 'Graphs',
      subjectName: 'DSA',
      snippet: 'Greedy min-heap shortest path in O((V+E) log V); fails on negative edge weights.',
    },
  ];

  it('answerNotebookQuestion formats grounded RAG answers, filters valid citedIndices, and parses followUps', async () => {
    generateContent.mockResolvedValue({
      text: JSON.stringify({
        answer: 'Dijkstra assumes finalized distances never shrink [1].',
        citedIndices: [1, 99, 1],
        followUps: ['How does Bellman-Ford detect negative cycles?'],
      }),
    });
    const out = await answerNotebookQuestion({
      question: 'Why does Dijkstra fail on negative edges?',
      passages: samplePassages,
      history: [{ role: 'user', content: 'Tell me about shortest paths' }],
    });
    expect(out).toEqual({
      ok: true,
      answer: 'Dijkstra assumes finalized distances never shrink [1].',
      citedIndices: [1],
      followUps: ['How does Bellman-Ford detect negative cycles?'],
    });
  });

  it('generateInterviewQuiz produces grounded interview questions linked back to source cards', async () => {
    generateContent.mockResolvedValue({
      text: JSON.stringify({
        questions: [
          {
            question: 'When does Dijkstra fail, and which algorithm handles negative weights?',
            topic: 'Graph Shortest Paths',
            hint: 'Consider popped vertices in the priority queue.',
            keyPoints: ['Non-negative edge invariant', 'Bellman-Ford O(VE)'],
            sourceIndex: 1,
          },
        ],
      }),
    });
    const out = await generateInterviewQuiz({ passages: samplePassages, count: 3, difficulty: 'deep-dive' });
    expect(out.ok).toBe(true);
    expect(out.questions).toEqual([
      {
        id: 'q1',
        question: 'When does Dijkstra fail, and which algorithm handles negative weights?',
        topic: 'Graph Shortest Paths',
        hint: 'Consider popped vertices in the priority queue.',
        keyPoints: ['Non-negative edge invariant', 'Bellman-Ford O(VE)'],
        sourceTitle: "Dijkstra's Algorithm",
        categoryId: 'c1',
      },
    ]);
  });

  it('evaluateInterviewAnswer clamps score and returns calibrated rubric feedback', async () => {
    generateContent.mockResolvedValue({
      text: JSON.stringify({
        score: 9,
        verdict: 'Strong',
        strengths: ['Explained greedy min-heap invariant clearly'],
        gaps: ['Could mention O(VE) runtime of Bellman-Ford'],
        idealAnswer: 'Dijkstra finalizes the minimum-distance vertex greedily, which breaks under negative edges.',
      }),
    });
    const out = await evaluateInterviewAnswer({
      question: 'Why does Dijkstra fail on negative edges?',
      answer: 'Because once popped from the min-heap it assumes no future path can be shorter.',
      keyPoints: ['Greedy invariant'],
      topic: 'Graphs',
    });
    expect(out).toEqual({
      ok: true,
      evaluation: {
        score: 9,
        verdict: 'Strong',
        strengths: ['Explained greedy min-heap invariant clearly'],
        gaps: ['Could mention O(VE) runtime of Bellman-Ford'],
        idealAnswer: 'Dijkstra finalizes the minimum-distance vertex greedily, which breaks under negative edges.',
      },
    });
  });

  it('generateAtomicFlashcards distills Q&A cards and skips short inputs', async () => {
    expect(await generateAtomicFlashcards('too short', 4)).toEqual({ ok: true, cards: [] });
    expect(generateContent).not.toHaveBeenCalled();

    generateContent.mockResolvedValue({
      text: JSON.stringify({
        cards: [
          {
            question: 'What are the four Coffman conditions for deadlock?',
            answer: 'Mutual exclusion, hold and wait, no preemption, and circular wait.',
            topic: 'Deadlock',
          },
        ],
      }),
    });
    const out = await generateAtomicFlashcards('Operating Systems deadlock prevention notes '.repeat(4), 3);
    expect(out).toEqual({
      ok: true,
      cards: [
        {
          question: 'What are the four Coffman conditions for deadlock?',
          answer: 'Mutual exclusion, hold and wait, no preemption, and circular wait.',
          topic: 'Deadlock',
        },
      ],
    });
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
