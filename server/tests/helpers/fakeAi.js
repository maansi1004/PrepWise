const EMBEDDING_DIM = 768; // must match src/lib/ai.js (not imported: that module is mocked with this file)

export const state = { summaryCalls: 0, visionCalls: 0, embedCalls: 0, embeddingsDown: false, hold: null, held: 0 };

export function resetAi() {
  state.summaryCalls = 0;
  state.visionCalls = 0;
  state.embedCalls = 0;
  state.embeddingsDown = false;
  state.hold = null;
  state.held = 0;
}

// Bag-of-words hashing embedding: texts sharing words get high cosine similarity.
// This tests our SQL / ranking / isolation plumbing, not Gemini's semantic quality.
export function fakeVector(text) {
  const v = new Array(EMBEDDING_DIM).fill(0);
  for (const word of text.toLowerCase().match(/[a-z]{3,}/g) || []) {
    let h = 5381;
    for (const c of word) h = ((h << 5) + h + c.charCodeAt(0)) >>> 0;
    v[h % EMBEDDING_DIM] += 1;
  }
  const norm = Math.sqrt(v.reduce((s, x) => s + x * x, 0)) || 1;
  if (norm === 1 && v.every((x) => x === 0)) v[0] = 1;
  return v.map((x) => x / norm);
}

// To simulate a slow embedding request: set state.hold to a promise; the NEXT call waits for it.
export async function getEmbeddings(texts) {
  state.embedCalls += 1;
  const gate = state.hold;
  if (gate) {
    state.hold = null;
    state.held += 1;
    await gate;
  }
  if (state.embeddingsDown) return null;
  return texts.map(fakeVector);
}

export async function getEmbedding(text) {
  const out = await getEmbeddings([text]);
  return out?.[0] ?? null;
}

export async function getTopicAndSummary(text) {
  state.summaryCalls += 1;
  if (!text || text.trim().length < 50) return { ok: true, topic: null, summary: null };
  if (text.includes('AIOUTAGE')) return { ok: false, topic: null, summary: null }; // service failed
  if (text.includes('EMPTYSUMMARY')) return { ok: true, topic: null, summary: null }; // model returned nothing
  return { ok: true, topic: 'Fake Topic', summary: `Summary: ${text.trim().slice(0, 40)}` };
}

export async function getVisionTopicSummaryAndText(buffer) {
  state.visionCalls += 1;
  if (!buffer || buffer.length === 0) return { ok: true, topic: null, summary: null, extractedText: '' };
  const raw = buffer.toString('latin1');
  if (raw.includes('AIOUTAGE')) return { ok: false, topic: null, summary: null, extractedText: null };
  const match = raw.match(/VISION:([^\u0000]+)/);
  if (!match) return { ok: true, topic: null, summary: null, extractedText: '' };
  const text = match[1].trim();
  return {
    ok: true,
    topic: 'Visual Topic',
    summary: `Vision summary: ${text.slice(0, 40)}`,
    extractedText: text,
  };
}

export async function answerNotebookQuestion({ question, passages = [] }) {
  if (question.includes('AIOUTAGE')) return { ok: false, answer: null, citedIndices: [], followUps: [] };
  const top = passages[0];
  return {
    ok: true,
    answer: top
      ? `Grounded answer to "${question}" using ${top.title} [1].`
      : `Your notebook does not cover "${question}" yet.`,
    citedIndices: top ? [1] : [],
    followUps: ['What are the complexity trade-offs?'],
  };
}

export async function generateInterviewQuiz({ passages = [], count = 4 }) {
  if (!passages.length) return { ok: true, questions: [] };
  return {
    ok: true,
    questions: Array.from({ length: Math.min(count, passages.length) }, (_, idx) => ({
      id: `q${idx + 1}`,
      question: `Explain the core trade-offs of ${passages[idx].title}?`,
      topic: passages[idx].topic || 'Interview Concept',
      hint: `Focus on ${passages[idx].title} invariants.`,
      keyPoints: ['Core invariant', 'Time and space complexity'],
      sourceTitle: passages[idx].title,
      categoryId: passages[idx].categoryId,
    })),
  };
}

export async function evaluateInterviewAnswer({ question, answer }) {
  if (answer.includes('AIOUTAGE')) return { ok: false, evaluation: null };
  return {
    ok: true,
    evaluation: {
      score: 8,
      verdict: 'Strong',
      strengths: [`Addressed "${question.slice(0, 30)}" clearly`],
      gaps: ['Mention worst-case space complexity'],
      idealAnswer: 'Ideal concise answer covering invariants, runtime, and edge cases.',
    },
  };
}

export async function generateAtomicFlashcards(text, count = 4) {
  if (!text || text.trim().length < 40) return { ok: true, cards: [] };
  if (text.includes('AIOUTAGE')) return { ok: false, cards: [] };
  return {
    ok: true,
    cards: Array.from({ length: Math.min(count, 3) }, (_, i) => ({
      question: `Concept check #${i + 1} from notes?`,
      answer: `Key takeaway #${i + 1} derived from ${text.trim().slice(0, 30)}.`,
      topic: 'Flashcard Topic',
    })),
  };
}
