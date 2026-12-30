// Builds a valid text PDF so tests can exercise real PDF extraction.
// pdf-parse's bundled pdf.js (v1.10) fails to read files smaller than roughly 4KB
// ("bad XRef entry"), so the output is padded with PDF comments to at least MIN_SIZE bytes.
// Real-world PDFs are virtually never that small.
const MIN_SIZE = 8192;
const esc = (s) => s.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');

export function makePdf(lines, linesPerPage = 45) {
  const pages = [];
  for (let i = 0; i < lines.length; i += linesPerPage) pages.push(lines.slice(i, i + linesPerPage));
  if (!pages.length) pages.push(['']);

  const objects = [];
  const pageObjIds = pages.map((_, i) => 4 + i * 2);

  objects[1] = '<< /Type /Catalog /Pages 2 0 R >>';
  objects[2] = `<< /Type /Pages /Kids [${pageObjIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pages.length} >>`;
  objects[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>';

  pages.forEach((pageLines, i) => {
    const pageId = 4 + i * 2;
    const contentId = pageId + 1;
    const stream = ['BT', '/F1 11 Tf', '14 TL', '50 760 Td', ...pageLines.map((l) => `(${esc(l)}) Tj T*`), 'ET'].join('\n');
    objects[pageId] =
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents ${contentId} 0 R /Resources << /Font << /F1 3 0 R >> >> >>`;
    objects[contentId] = `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`;
  });

  let out = '%PDF-1.4\n';
  const bodyEstimate = objects.reduce((n, o) => n + (o ? Buffer.byteLength(o) + 24 : 0), 0) + objects.length * 20 + 120;
  for (let pad = out.length + bodyEstimate; pad < MIN_SIZE; pad += 72) out += `%${'-'.repeat(70)}\n`;
  const offsets = [];
  for (let id = 1; id < objects.length; id++) {
    offsets[id] = Buffer.byteLength(out);
    out += `${id} 0 obj\n${objects[id]}\nendobj\n`;
  }
  const xrefStart = Buffer.byteLength(out);
  out += `xref\n0 ${objects.length}\n0000000000 65535 f \n`;
  for (let id = 1; id < objects.length; id++) out += `${String(offsets[id]).padStart(10, '0')} 00000 n \n`;
  out += `trailer\n<< /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF`;
  return Buffer.from(out);
}
