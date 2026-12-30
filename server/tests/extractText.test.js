import { describe, it, expect } from 'vitest';
import {
  extractDocumentText,
  extractDocxText,
  extractPptxText,
  extractXlsxText,
  decodeTextBuffer,
  decodeXmlEntities,
} from '../src/lib/extractText.js';
import { ALLOWED_TYPES } from '../src/lib/fileValidation.js';
import { makePdf } from './helpers/pdf.js';
import { makeZip, makeDocx, makePptx, makeXlsx } from './helpers/zip.js';

function utf16LeWithBom(str) {
  const body = Buffer.from(str, 'utf16le');
  return Buffer.concat([Buffer.from([0xff, 0xfe]), body]);
}

function utf16BeWithBom(str) {
  const le = Buffer.from(str, 'utf16le');
  const be = Buffer.alloc(le.length);
  for (let i = 0; i < le.length; i += 2) {
    be[i] = le[i + 1];
    be[i + 1] = le[i];
  }
  return Buffer.concat([Buffer.from([0xfe, 0xff]), be]);
}

describe('decodeXmlEntities', () => {
  it('decodes named, decimal, and hex XML entities without double-unescaping &amp;', () => {
    expect(decodeXmlEntities('O(V + E) &amp; A &lt; B &gt; C &quot;x&quot; &#65; &#x42;')).toBe(
      'O(V + E) & A < B > C "x" A B',
    );
    expect(decodeXmlEntities('&amp;lt;tag&amp;gt;')).toBe('&lt;tag&gt;');
  });
});

describe('decodeTextBuffer', () => {
  it('decodes UTF-8, UTF-8 with BOM, UTF-16 LE, and UTF-16 BE', () => {
    expect(decodeTextBuffer(Buffer.from('Hello\r\nWorld'))).toBe('Hello\nWorld');
    expect(decodeTextBuffer(Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('BOM UTF-8')]))).toBe('BOM UTF-8');
    expect(decodeTextBuffer(utf16LeWithBom('System Design Notes'))).toBe('System Design Notes');
    expect(decodeTextBuffer(utf16BeWithBom('Graph Algorithms'))).toBe('Graph Algorithms');
  });
});

describe('OOXML extractors (.docx, .pptx, .xlsx)', () => {
  it('extracts paragraphs and XML entities from .docx', () => {
    const buf = makeDocx([
      'Consistent Hashing &amp; Virtual Nodes',
      'Minimizes key remapping when servers join or leave &lt;O(K/N)&gt;.',
    ]);
    const text = extractDocxText(buf);
    expect(text).toContain('Consistent Hashing & Virtual Nodes');
    expect(text).toContain('Minimizes key remapping when servers join or leave <O(K/N)>.');
  });

  it('extracts slides in numeric order plus speaker notes from .pptx, skipping media blobs', () => {
    const buf = makeZip({
      'ppt/slides/slide10.xml': '<p:sld><a:p><a:r><a:t>Slide Ten Conclusion</a:t></a:r></a:p></p:sld>',
      'ppt/slides/slide2.xml': '<p:sld><a:p><a:r><a:t>Slide Two CAP Theorem</a:t></a:r></a:p></p:sld>',
      'ppt/slides/slide1.xml': '<p:sld><a:p><a:r><a:t>Slide One Intro</a:t></a:r></a:p></p:sld>',
      'ppt/notesSlides/notesSlide1.xml': '<p:notes><a:p><a:r><a:t>Speaker note on availability</a:t></a:r></a:p></p:notes>',
      'ppt/media/huge.png': Buffer.alloc(4096, 0xff),
    });
    const text = extractPptxText(buf);
    expect(text.indexOf('Slide One Intro')).toBeLessThan(text.indexOf('Slide Two CAP Theorem'));
    expect(text.indexOf('Slide Two CAP Theorem')).toBeLessThan(text.indexOf('Slide Ten Conclusion'));
    expect(text).toContain('Speaker note on availability');
  });

  it('extracts shared strings, inline strings, and numbers from .xlsx', () => {
    const buf = makeXlsx([
      ['Algorithm', 'Time Complexity', 'Space'],
      ['Merge Sort', 'O(n log n)', 100],
      ['Quick Sort', 'O(n log n) avg', 50],
    ]);
    const text = extractXlsxText(buf);
    expect(text).toContain('Algorithm\tTime Complexity\tSpace');
    expect(text).toContain('Merge Sort\tO(n log n)\t100');
  });
});

describe('extractDocumentText routing', () => {
  it('routes images and scanned/low-text PDFs to Vision OCR (needsVision: true)', async () => {
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
    expect(await extractDocumentText(png, 'image/png')).toEqual({ text: '', needsVision: true });

    const tinyPdf = makePdf(['hi']);
    const scanned = await extractDocumentText(tinyPdf, 'application/pdf');
    expect(scanned.needsVision).toBe(true);
  });

  it('extracts selectable PDFs, Office docs, and text files locally (needsVision: false)', async () => {
    const richPdf = makePdf([
      'Database Indexing Deep Dive',
      'B-Tree indexes keep data sorted and allow logarithmic searches, sequential access, insertions, and deletions.',
    ]);
    const pdfOut = await extractDocumentText(richPdf, ALLOWED_TYPES.pdf.mime);
    expect(pdfOut.needsVision).toBe(false);
    expect(pdfOut.text).toContain('Database Indexing Deep Dive');

    const pptxOut = await extractDocumentText(
      makePptx([[' Raft Consensus ', 'Leader election and log replication across quorum nodes.']]),
      ALLOWED_TYPES.pptx.mime,
    );
    expect(pptxOut).toEqual({
      text: 'Raft Consensus\nLeader election and log replication across quorum nodes.',
      needsVision: false,
    });

    const mdOut = await extractDocumentText(Buffer.from('# Dynamic Programming\nMemoization vs Tabulation'), 'text/markdown');
    expect(mdOut).toEqual({ text: '# Dynamic Programming\nMemoization vs Tabulation', needsVision: false });
  });
});
