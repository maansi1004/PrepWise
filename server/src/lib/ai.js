import { createRequire } from 'module';
import { GoogleGenAI } from '@google/genai';

const require = createRequire(import.meta.url);

export const EMBEDDING_DIM = 768;
export const MAX_VISION_BYTES = 20 * 1024 * 1024; // Gemini inline payload ceiling
const TEXT_MODEL = () => process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
const EMBED_MODEL = () => process.env.GEMINI_EMBEDDING_MODEL || 'gemini-embedding-001';

let client;
function ai() {
  if (!client) {
    if (!process.env.GEMINI_API_KEY) throw new Error('GEMINI_API_KEY is not set in server/.env');
    client = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
  }
  return client;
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

// ok=false means the AI service failed or returned junk (callers may report "AI unavailable").
// ok=true with null fields means there was simply nothing to summarise.
export async function getTopicAndSummary(text) {
  if (!text || text.trim().length < 50) return { ok: true, topic: null, summary: null };

  const prompt = `Read the following content and respond with ONLY valid JSON, no other text:
{"topic": "a short 2-4 word topic tag", "summary": "a 2-3 sentence summary"}

Content:
${text.slice(0, 6000)}`;

  try {
    const response = await ai().models.generateContent({
      model: TEXT_MODEL(),
      contents: prompt,
      config: { responseMimeType: 'application/json' },
    });
    const parsed = parseModelJson(response.text);
    if (!parsed) return { ok: false, topic: null, summary: null };
    const topic = typeof parsed.topic === 'string' ? parsed.topic.trim().slice(0, 60) : '';
    const summary = typeof parsed.summary === 'string' ? parsed.summary.trim().slice(0, 600) : '';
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
    const response = await ai().models.generateContent({
      model: TEXT_MODEL(),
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

    const topic = typeof parsed.topic === 'string' ? parsed.topic.trim().slice(0, 60) : '';
    const summary = typeof parsed.summary === 'string' ? parsed.summary.trim().slice(0, 600) : '';
    const extractedText =
      typeof parsed.extractedText === 'string' ? parsed.extractedText.trim().slice(0, 20000) : '';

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

// Embeds many texts, 50 per request. Returns number[][] (same order) or null on failure.
export async function getEmbeddings(texts, taskType = 'RETRIEVAL_DOCUMENT') {
  if (!texts.length) return [];
  const out = [];
  try {
    for (let i = 0; i < texts.length; i += 50) {
      const batch = texts.slice(i, i + 50);
      const response = await ai().models.embedContent({
        model: EMBED_MODEL(),
        contents: batch,
        config: { outputDimensionality: EMBEDDING_DIM, taskType },
      });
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
