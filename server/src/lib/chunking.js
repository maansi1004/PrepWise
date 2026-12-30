// Paragraph-aware chunking for embeddings.
// Goals: never cut a sentence in half when avoidable, keep every chunk <= targetSize,
// and cope with PDF text that has single newlines instead of blank lines.

const MIN_PARAGRAPH = 20;

function splitLongParagraph(paragraph, size) {
  const sentences = paragraph.split(/(?<=[.!?])\s+|\n+/).map((s) => s.trim()).filter(Boolean);
  const pieces = [];
  let current = '';

  for (const sentence of sentences) {
    if (sentence.length > size) {
      if (current) { pieces.push(current); current = ''; }
      for (let i = 0; i < sentence.length; i += size) pieces.push(sentence.slice(i, i + size));
      continue;
    }
    if (current && current.length + 1 + sentence.length > size) {
      pieces.push(current);
      current = sentence;
    } else {
      current = current ? `${current} ${sentence}` : sentence;
    }
  }
  if (current) pieces.push(current);
  return pieces;
}

export function chunkText(text, targetSize = 800) {
  if (!text || typeof text !== 'string') return [];

  const units = text
    .replace(/\r\n/g, '\n')
    .split(/\n\s*\n/)
    .map((p) => p.replace(/[ \t]+/g, ' ').trim())
    .filter((p) => p.length >= MIN_PARAGRAPH)
    .flatMap((p) => (p.length > targetSize ? splitLongParagraph(p, targetSize) : [p]));

  const chunks = [];
  let current = '';

  for (const unit of units) {
    if (current && current.length + 2 + unit.length > targetSize) {
      chunks.push(current);
      current = unit;
    } else {
      current = current ? `${current}\n\n${unit}` : unit;
    }
  }
  if (current) chunks.push(current);

  return chunks;
}
