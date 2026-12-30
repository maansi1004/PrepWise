import { createRequire } from 'module';
import { GoogleGenAI } from '@google/genai';

const require = createRequire(import.meta.url);

export const EMBEDDING_DIM = 768;
export const MAX_VISION_BYTES = 20 * 1024 * 1024; // Gemini inline payload ceiling
const TEXT_MODEL = () => process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
const EMBED_MODEL = () => process.env.GEMINI_EMBEDDING_MODEL || 'gemini-embedding-001';

// Modern Gemini 3.5+ & official dynamic aliases active for new AI Studio keys
// (older 2.0 / 2.5 IDs return 404 NOT_FOUND for newer accounts).
const FALLBACK_TEXT_MODELS = [
  'gemini-3.5-flash-lite',
  'gemini-flash-lite-latest',
  'gemini-flash-latest',
  'gemini-3.5-flash',
];

// Caches any model ID that returned 404 NOT_FOUND so we never probe it twice.
const retiredModels = new Set();
export function resetModelCache() {
  retiredModels.clear();
}

let client;
function ai() {
  if (!client) {
    if (!process.env.GEMINI_API_KEY) throw new Error('GEMINI_API_KEY is not set in server/.env');
    client = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
  }
  return client;
}

const sleep = (ms) =>
  process.env.VITEST ? Promise.resolve() : new Promise((resolve) => setTimeout(resolve, ms));

export function isModelNotFoundError(err) {
  const status = Number(err?.status || err?.code);
  if (status === 404) return true;
  const msg = String(err?.message || '');
  return /"code"\s*:\s*404|NOT_FOUND|no longer available|is not found/i.test(msg);
}

export function isTransientOverloadError(err) {
  const status = Number(err?.status || err?.code);
  if ([408, 429, 500, 502, 503, 504].includes(status)) return true;
  const msg = String(err?.message || '');
  return /"code"\s*:\s*(408|429|500|502|503|504)|UNAVAILABLE|RESOURCE_EXHAUSTED|high demand|overloaded|try again later|ECONNRESET|ETIMEDOUT|fetch failed/i.test(
    msg,
  );
}

// Retries a live model with exponential backoff on transient 503 demand spikes,
// skips and blacklists any 404 retired models immediately, and cascades across
// modern Gemini Flash models if sustained overload persists.
async function generateWithFallback({ contents, config }) {
  const candidates = [...new Set([TEXT_MODEL(), ...FALLBACK_TEXT_MODELS].filter(Boolean))].filter(
    (m) => !retiredModels.has(m),
  );
  // If every candidate was previously marked 404 (e.g. env changed), give TEXT_MODEL() a fresh try.
  const models = candidates.length ? candidates : [TEXT_MODEL()];
  let lastErr;

  for (let mIdx = 0; mIdx < models.length; mIdx++) {
    const model = models[mIdx];
    // Retry the primary model up to 3 attempts on 503 spikes; 2 attempts on each backup model.
    const maxAttempts = mIdx === 0 ? 3 : 2;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        return await ai().models.generateContent({ model, contents, config });
      } catch (err) {
        lastErr = err;

        if (isModelNotFoundError(err)) {
          retiredModels.add(model);
          console.warn(`Gemini model "${model}" returned 404 (retired/unavailable for key); skipping...`);
          break; // move immediately to the next candidate model
        }

        if (isTransientOverloadError(err)) {
          if (attempt < maxAttempts) {
            const delayMs = 600 * attempt;
            console.warn(
              `Gemini model "${model}" busy (503/high demand); retrying "${model}" in ${delayMs}ms (${attempt + 1}/${maxAttempts})...`,
            );
            await sleep(delayMs);
            continue;
          }
          if (mIdx < models.length - 1) {
            console.warn(
              `Gemini model "${model}" still overloaded; falling back to "${models[mIdx + 1]}"...`,
            );
            await sleep(300);
            break;
          }
        }

        // Non-retryable error (e.g. 400 invalid argument / bad API key) or all models exhausted
        throw err;
      }
    }
  }

  throw lastErr;
}

// pdf-parse is CommonJS. Importing the inner file avoids its debug-mode
// side effect (it tries to read a test PDF when imported as the package root).
export async function extractPdfText(buffer) {
  try {
    const pdfParse = require('pdf-parse/lib/pdf-parse.js');
    const data = await pdfParse(buffer);
    return data.text || '';
  } catch (err) {
    console.error('PDF extraction failed:', err.message);
    return null;
  }
}

// Models sometimes wrap JSON in markdown fences or add a sentence around it.
export function parseModelJson(raw) {
  if (!raw || typeof raw !== 'string') return null;
  const cleaned = raw.replace(/```json|```/gi, '').trim();
  try {
    return JSON.parse(cleaned);
  } catch { /* fall through */ }
  const match = cleaned.match(/\{[\s\S]*\}/);
  if (match) {
    try { return JSON.parse(match[0]); } catch { /* fall through */ }
  }
  return null;
}

const cleanStr = (val, maxLen) =>
  typeof val === 'string' ? val.trim().slice(0, maxLen) : '';

const cleanStrList = (val, maxItems, maxLen) =>
  Array.isArray(val)
    ? val
        .map((x) => cleanStr(x, maxLen))
        .filter(Boolean)
        .slice(0, maxItems)
    : [];

// ok=false means the AI service failed or returned junk (callers may report "AI unavailable").
// ok=true with null fields means there was simply nothing to summarise.
export async function getTopicAndSummary(text) {
  if (!text || text.trim().length < 50) return { ok: true, topic: null, summary: null };

  const prompt = `Read the following content and respond with ONLY valid JSON, no other text:
{"topic": "a short 2-4 word topic tag", "summary": "a 2-3 sentence summary"}

Content:
${text.slice(0, 6000)}`;

  try {
    const response = await generateWithFallback({
      contents: prompt,
      config: { responseMimeType: 'application/json' },
    });
    const parsed = parseModelJson(response.text);
    if (!parsed) return { ok: false, topic: null, summary: null };
    const topic = cleanStr(parsed.topic, 60);
    const summary = cleanStr(parsed.summary, 600);
    return { ok: true, topic: topic || null, summary: summary || null };
  } catch (err) {
    console.error('AI enrichment failed:', err.message);
    return { ok: false, topic: null, summary: null };
  }
}

// Multimodal Vision OCR + summarization for images (diagrams, screenshots, handwritten notes)
// and scanned/image-based PDFs that lacked a selectable text layer.
export async function getVisionTopicSummaryAndText(buffer, mimeType) {
  if (!buffer || buffer.length === 0 || buffer.length > MAX_VISION_BYTES || !mimeType) {
    return { ok: true, topic: null, summary: null, extractedText: '' };
  }

  const prompt = `Examine this study file (diagram, screenshot, handwritten notes, or scanned document).
Respond with ONLY valid JSON, no other text:
{
  "topic": "a short 2-4 word topic tag, or null if the file has no meaningful study content",
  "summary": "a concise 2-3 sentence summary of the concepts, diagram architecture, or notes shown, or null if blank/unreadable",
  "extractedText": "plain-text transcription of visible text, headings, code, formulas, and diagram labels for search indexing (up to 4000 chars), or empty string if none"
}`;

  try {
    const response = await generateWithFallback({
      contents: [
        {
          role: 'user',
          parts: [
            { inlineData: { mimeType, data: buffer.toString('base64') } },
            { text: prompt },
          ],
        },
      ],
      config: { responseMimeType: 'application/json' },
    });
    const parsed = parseModelJson(response.text);
    if (!parsed) return { ok: false, topic: null, summary: null, extractedText: null };

    const topic = cleanStr(parsed.topic, 60);
    const summary = cleanStr(parsed.summary, 600);
    const extractedText = cleanStr(parsed.extractedText, 20000);

    return {
      ok: true,
      topic: topic || null,
      summary: summary || null,
      extractedText,
    };
  } catch (err) {
    console.error('Vision AI enrichment failed:', err.message);
    return { ok: false, topic: null, summary: null, extractedText: null };
  }
}

// Grounded "Ask Your Notebook" RAG Q&A over retrieved user chunks.
export async function answerNotebookQuestion({ question, passages = [], history = [] }) {
  if (!question || !question.trim()) return { ok: true, answer: null, citedIndices: [], followUps: [] };

  const formattedContext = passages.length
    ? passages
        .map(
          (p, idx) =>
            `[${idx + 1}] (${p.subjectName} -> ${p.categoryName} -> ${p.title}${p.topic ? ` | ${p.topic}` : ''}):\n${String(p.snippet || '').slice(0, 1200)}`,
        )
        .join('\n\n')
    : 'No matching study passages were found in the selected notebook scope.';

  const formattedHistory = history
    .slice(-6)
    .map((h) => `${h.role === 'assistant' ? 'Tutor' : 'Student'}: ${String(h.content || '').slice(0, 500)}`)
    .join('\n');

  const prompt = `You are an expert technical interview tutor helping a student study from their own notebook.
Answer the student's question grounded strictly in the numbered Notebook Passages below.
- Cite passages inline using bracket numbers like [1] or [2] whenever you use them.
- If the notebook passages do not cover the question (or only partially cover it), explicitly state what is missing from their notes before giving a brief general interview pointer.
- Keep the explanation clear, structured, and interview-ready.

Respond with ONLY valid JSON:
{
  "answer": "your clear, cited explanation (use \\n\\n between paragraphs)",
  "citedIndices": [1, 2],
  "followUps": ["short follow-up question 1", "short follow-up question 2"]
}

Notebook Passages:
${formattedContext.slice(0, 10000)}
${formattedHistory ? `\nRecent Conversation:\n${formattedHistory}\n` : ''}
Student Question:
${question.trim().slice(0, 500)}`;

  try {
    const response = await generateWithFallback({
      contents: prompt,
      config: { responseMimeType: 'application/json' },
    });
    const parsed = parseModelJson(response.text);
    if (!parsed || typeof parsed.answer !== 'string' || !parsed.answer.trim()) {
      return { ok: false, answer: null, citedIndices: [], followUps: [] };
    }
    const citedIndices = Array.isArray(parsed.citedIndices)
      ? [...new Set(parsed.citedIndices.map(Number).filter((n) => Number.isInteger(n) && n >= 1 && n <= passages.length))]
      : [];
    return {
      ok: true,
      answer: cleanStr(parsed.answer, 4000),
      citedIndices,
      followUps: cleanStrList(parsed.followUps, 3, 140),
    };
  } catch (err) {
    console.error('RAG chat generation failed:', err.message);
    return { ok: false, answer: null, citedIndices: [], followUps: [] };
  }
}

// Generates grounded technical interview questions from the user's study passages.
export async function generateInterviewQuiz({ passages = [], count = 4, difficulty = 'mixed' }) {
  if (!passages.length) return { ok: true, questions: [] };
  const clampedCount = Math.min(6, Math.max(1, Number(count) || 4));

  const context = passages
    .map(
      (p, idx) =>
        `[${idx + 1}] (${p.subjectName} -> ${p.categoryName} -> ${p.title}${p.topic ? ` | ${p.topic}` : ''}):\n${String(p.snippet || '').slice(0, 1000)}`,
    )
    .join('\n\n')
    .slice(0, 10000);

  const styleGuide =
    difficulty === 'fundamentals'
      ? 'Focus on core definitions, invariants, and foundational mechanics.'
      : difficulty === 'deep-dive'
        ? 'Focus on subtle edge cases, failure modes, scaling bottlenecks, and complexity trade-offs.'
        : 'Mix core conceptual questions with practical trade-offs, complexity analysis, and edge cases.';

  const prompt = `You are a technical interviewer crafting a mock interview quiz strictly from the candidate's study notes below.
Generate ${clampedCount} distinct, high-signal technical interview questions. ${styleGuide}

Respond with ONLY valid JSON:
{
  "questions": [
    {
      "question": "clear technical interview question",
      "topic": "2-4 word topic tag",
      "hint": "one-sentence nudge without giving away the full answer",
      "keyPoints": ["rubric point 1", "rubric point 2", "rubric point 3"],
      "sourceIndex": 1
    }
  ]
}

Study Notes:
${context}`;

  try {
    const response = await generateWithFallback({
      contents: prompt,
      config: { responseMimeType: 'application/json' },
    });
    const parsed = parseModelJson(response.text);
    if (!parsed || !Array.isArray(parsed.questions)) return { ok: false, questions: [] };

    const questions = parsed.questions
      .map((q, idx) => {
        const question = cleanStr(q?.question, 500);
        if (!question) return null;
        const srcIdx = Number(q?.sourceIndex);
        const src = Number.isInteger(srcIdx) && srcIdx >= 1 && srcIdx <= passages.length ? passages[srcIdx - 1] : passages[0];
        return {
          id: `q${idx + 1}`,
          question,
          topic: cleanStr(q?.topic, 60) || src?.topic || src?.title || 'Interview Concept',
          hint: cleanStr(q?.hint, 260) || null,
          keyPoints: cleanStrList(q?.keyPoints, 5, 160),
          sourceTitle: src?.title || null,
          categoryId: src?.categoryId || null,
        };
      })
      .filter(Boolean)
      .slice(0, clampedCount);

    if (!questions.length) return { ok: false, questions: [] };
    return { ok: true, questions };
  } catch (err) {
    console.error('Interview quiz generation failed:', err.message);
    return { ok: false, questions: [] };
  }
}

// Evaluates a candidate's typed mock-interview answer against the question & rubric points.
export async function evaluateInterviewAnswer({ question, answer, keyPoints = [], topic = '' }) {
  if (!question || !answer) return { ok: false, evaluation: null };

  const rubric = keyPoints.length ? `\nExpected Key Points:\n- ${keyPoints.join('\n- ')}` : '';
  const prompt = `You are a fair, constructive senior technical interviewer evaluating a candidate's answer.
Topic: ${String(topic || 'Technical Interview').slice(0, 80)}
Question: ${String(question).slice(0, 600)}${rubric}

Candidate's Answer:
${String(answer).slice(0, 4000)}

Respond with ONLY valid JSON:
{
  "score": 8,
  "verdict": "Strong" | "Solid" | "Needs Polish",
  "strengths": ["what the candidate explained accurately (1-3 bullets)"],
  "gaps": ["missed edge cases, complexities, or inaccuracies (0-3 bullets)"],
  "idealAnswer": "concise 3-4 sentence gold-standard interview answer"
}`;

  try {
    const response = await generateWithFallback({
      contents: prompt,
      config: { responseMimeType: 'application/json' },
    });
    const parsed = parseModelJson(response.text);
    if (!parsed || typeof parsed.idealAnswer !== 'string') return { ok: false, evaluation: null };

    const rawScore = Number(parsed.score);
    const score = Number.isFinite(rawScore) ? Math.min(10, Math.max(1, Math.round(rawScore))) : 5;
    const verdict =
      ['Strong', 'Solid', 'Needs Polish'].includes(parsed.verdict)
        ? parsed.verdict
        : score >= 8
          ? 'Strong'
          : score >= 5
            ? 'Solid'
            : 'Needs Polish';

    return {
      ok: true,
      evaluation: {
        score,
        verdict,
        strengths: cleanStrList(parsed.strengths, 4, 240),
        gaps: cleanStrList(parsed.gaps, 4, 240),
        idealAnswer: cleanStr(parsed.idealAnswer, 1200),
      },
    };
  } catch (err) {
    console.error('Answer evaluation failed:', err.message);
    return { ok: false, evaluation: null };
  }
}

// Distills a long study document or resource into atomic Q&A flashcards.
export async function generateAtomicFlashcards(text, count = 5) {
  if (!text || text.trim().length < 40) return { ok: true, cards: [] };
  const clampedCount = Math.min(10, Math.max(2, Number(count) || 5));

  const prompt = `Distill the following interview-prep material into ${clampedCount} atomic, high-recall Q&A flashcards.
Each card must test ONE concrete concept, complexity, invariant, or trade-off with a crisp 1-3 sentence answer.

Respond with ONLY valid JSON:
{
  "cards": [
    {
      "question": "Focused question testing active recall?",
      "answer": "Concise, self-contained 1-3 sentence answer.",
      "topic": "short 2-4 word topic tag"
    }
  ]
}

Study Material:
${text.slice(0, 8000)}`;

  try {
    const response = await generateWithFallback({
      contents: prompt,
      config: { responseMimeType: 'application/json' },
    });
    const parsed = parseModelJson(response.text);
    if (!parsed || !Array.isArray(parsed.cards)) return { ok: false, cards: [] };

    const cards = parsed.cards
      .map((c) => {
        const question = cleanStr(c?.question, 180);
        const answer = cleanStr(c?.answer, 1000);
        if (!question || !answer) return null;
        return {
          question,
          answer,
          topic: cleanStr(c?.topic, 60) || null,
        };
      })
      .filter(Boolean)
      .slice(0, clampedCount);

    return { ok: true, cards };
  } catch (err) {
    console.error('Flashcard generation failed:', err.message);
    return { ok: false, cards: [] };
  }
}

// Embeds many texts, 50 per request, with retry on transient 503 demand spikes.
export async function getEmbeddings(texts, taskType = 'RETRIEVAL_DOCUMENT') {
  if (!texts.length) return [];
  const out = [];
  try {
    for (let i = 0; i < texts.length; i += 50) {
      const batch = texts.slice(i, i + 50);
      let response;
      try {
        response = await ai().models.embedContent({
          model: EMBED_MODEL(),
          contents: batch,
          config: { outputDimensionality: EMBEDDING_DIM, taskType },
        });
      } catch (err) {
        if (!isTransientOverloadError(err)) throw err;
        await sleep(500);
        response = await ai().models.embedContent({
          model: EMBED_MODEL(),
          contents: batch,
          config: { outputDimensionality: EMBEDDING_DIM, taskType },
        });
      }
      for (const e of response.embeddings) {
        if (!e.values || e.values.length !== EMBEDDING_DIM) {
          throw new Error(`Expected ${EMBEDDING_DIM}-dim embedding, got ${e.values?.length}`);
        }
        out.push(e.values);
      }
    }
    return out;
  } catch (err) {
    console.error('Embedding failed:', err.message);
    return null;
  }
}

export async function getEmbedding(text, taskType = 'RETRIEVAL_QUERY') {
  const result = await getEmbeddings([text], taskType);
  return result?.[0] ?? null;
}
