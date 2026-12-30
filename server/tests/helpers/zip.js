import zlib from 'node:zlib';

// Builds a spec-compliant PKZIP archive (Deflate method 8 by default, or Stored method 0)
// for testing real .docx, .pptx, and .xlsx extraction without external dependencies.
export function makeZip(files, { method = 8 } = {}) {
  const localParts = [];
  const cdParts = [];
  let localOffset = 0;

  const entries = Object.entries(files);
  for (const [name, content] of entries) {
    const nameBuf = Buffer.from(name, 'utf8');
    const raw = Buffer.isBuffer(content) ? content : Buffer.from(content, 'utf8');
    const comp = method === 8 ? zlib.deflateRawSync(raw) : raw;

    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(20, 4);
    lh.writeUInt16LE(0, 6);
    lh.writeUInt16LE(method, 8);
    lh.writeUInt32LE(comp.length, 18);
    lh.writeUInt32LE(raw.length, 22);
    lh.writeUInt16LE(nameBuf.length, 26);

    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(20, 4);
    cd.writeUInt16LE(20, 6);
    cd.writeUInt16LE(method, 10);
    cd.writeUInt32LE(comp.length, 20);
    cd.writeUInt32LE(raw.length, 24);
    cd.writeUInt16LE(nameBuf.length, 28);
    cd.writeUInt32LE(localOffset, 42);

    localParts.push(lh, nameBuf, comp);
    cdParts.push(cd, nameBuf);
    localOffset += 30 + nameBuf.length + comp.length;
  }

  const cdBuf = Buffer.concat(cdParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(localOffset, 16);

  return Buffer.concat([...localParts, cdBuf, eocd]);
}

export const makeDocx = (paragraphs) =>
  makeZip({
    'word/document.xml': `<?xml version="1.0" encoding="UTF-8"?>
      <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
        <w:body>${paragraphs.map((p) => `<w:p><w:r><w:t>${p}</w:t></w:r></w:p>`).join('')}</w:body>
      </w:document>`,
  });

export const makePptx = (slides, notes = []) => {
  const files = {};
  slides.forEach((lines, idx) => {
    files[`ppt/slides/slide${idx + 1}.xml`] = `<?xml version="1.0" encoding="UTF-8"?>
      <p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
        ${lines.map((l) => `<a:p><a:r><a:t>${l}</a:t></a:r></a:p>`).join('')}
      </p:sld>`;
  });
  notes.forEach((note, idx) => {
    files[`ppt/notesSlides/notesSlide${idx + 1}.xml`] = `<p:notes><a:p><a:r><a:t>${note}</a:t></a:r></a:p></p:notes>`;
  });
  return makeZip(files);
};

export const makeXlsx = (rows) => {
  const shared = [];
  const idxOf = (s) => {
    const i = shared.indexOf(s);
    if (i >= 0) return i;
    shared.push(s);
    return shared.length - 1;
  };
  const sheetRows = rows
    .map(
      (cells, rIdx) =>
        `<row r="${rIdx + 1}">${cells
          .map((c) =>
            typeof c === 'number'
              ? `<c><v>${c}</v></c>`
              : `<c t="s"><v>${idxOf(String(c))}</v></c>`,
          )
          .join('')}</row>`,
    )
    .join('');

  return makeZip({
    'xl/sharedStrings.xml': `<sst>${shared.map((s) => `<si><t>${s}</t></si>`).join('')}</sst>`,
    'xl/worksheets/sheet1.xml': `<worksheet><sheetData>${sheetRows}</sheetData></worksheet>`,
  });
};
