import { describe, it, expect } from 'vitest';
import { validateUpload, ALLOWED_EXTENSIONS } from '../src/lib/fileValidation.js';
import { makePdf } from './helpers/pdf.js';

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(20)]);
const GIF = Buffer.from('GIF89a' + 'x'.repeat(20), 'latin1');
const WEBP = Buffer.from('RIFF\u0000\u0000\u0000\u0000WEBPVP8 ', 'latin1');
const AVIF = Buffer.from('\u0000\u0000\u0000\u0018ftypavif\u0000\u0000\u0000\u0000mif1avif', 'latin1');
const BMP = (() => {
  const b = Buffer.alloc(30);
  b.write('BM', 0, 'latin1');
  b.writeUInt32LE(30, 2);
  b.writeUInt32LE(26, 10);
  return b;
})();
const UTF16LE = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('Hello notes', 'utf16le')]);
const zip = (marker) => Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from(`....${marker}document.xml....`)]);

const check = (originalname, buffer) => validateUpload({ originalname, buffer });

describe('validateUpload: accepts real files and reports the canonical MIME type', () => {
  it.each([
    ['notes.pdf', makePdf(['hello']), 'application/pdf'],
    ['pic.png', PNG, 'image/png'],
    ['pic.JPG', JPG, 'image/jpeg'],
    ['pic.jpeg', JPG, 'image/jpeg'],
    ['anim.gif', GIF, 'image/gif'],
    ['photo.webp', WEBP, 'image/webp'],
    ['shot.avif', AVIF, 'image/avif'],
    ['diagram.bmp', BMP, 'image/bmp'],
    ['readme.md', Buffer.from('# Héllo wörld — ünïcode\n'), 'text/markdown'],
    ['data.csv', Buffer.from('a,b\n1,2\n'), 'text/csv'],
    ['todo.txt', Buffer.from('plain text'), 'text/plain'],
    ['utf16-notes.txt', UTF16LE, 'text/plain'],
    ['essay.docx', zip('word/'), 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
    ['deck.pptx', zip('ppt/'), 'application/vnd.openxmlformats-officedocument.presentationml.presentation'],
    ['sheet.xlsx', zip('xl/'), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
  ])('%s', (name, buf, mime) => {
    expect(check(name, buf)).toMatchObject({ ok: true, mime });
  });

  it('allows a PDF with a few junk bytes before the header (valid per the PDF spec)', () => {
    expect(check('x.pdf', Buffer.concat([Buffer.from('\n\n  '), makePdf(['hi'])])).ok).toBe(true);
  });
});

describe('validateUpload: rejects anything that is not what it claims to be', () => {
  it.each([
    ['malware.exe', Buffer.from('MZ\u0090\u0000')],
    ['page.html', Buffer.from('<script>alert(1)</script>')],
    ['image.svg', Buffer.from('<svg onload="alert(1)"/>')],
    ['run.sh', Buffer.from('#!/bin/sh\nrm -rf /')],
    ['archive.zip', zip('word/')],
    ['noextension', makePdf(['hi'])],
    ['trailingdot.', makePdf(['hi'])],
  ])('%s is not on the allowlist', (name, buf) => {
    const r = check(name, buf);
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/not supported/);
  });

  it.each([
    ['fake.pdf', Buffer.from('MZ this is really an executable')],
    ['fake.png', makePdf(['a pdf pretending to be a png'])],
    ['fake.jpg', PNG],
    ['fake.gif', JPG],
    ['fake.avif', PNG],
    ['fake.bmp', Buffer.from('BM not actually a valid bitmap header at all')],
    ['fake.docx', makePdf(['not a zip'])],
    ['wrongoffice.docx', zip('xl/')],
    ['binary.txt', Buffer.from([0x00, 0x01, 0x02, 0xff, 0xfe])],
    ['bad-utf16.txt', Buffer.from([0xff, 0xfe, 0x41])],
    ['bad-utf8.md', Buffer.from([0xc3, 0x28, 0xa0, 0xa1])],
  ])('%s: content does not match its extension', (name, buf) => {
    const r = check(name, buf);
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/do not match/);
  });

  it('rejects empty files and tolerates a missing buffer', () => {
    expect(check('empty.pdf', Buffer.alloc(0)).error).toMatch(/empty/);
    expect(check('x.pdf', undefined).ok).toBe(false);
  });

  it('only the last extension counts (double-extension tricks)', () => {
    expect(check('invoice.pdf.exe', makePdf(['hi'])).ok).toBe(false);
    expect(check('invoice.exe.pdf', makePdf(['hi'])).ok).toBe(true); // real PDF content, so fine
  });

  it('lists the allowed extensions in the error message', () => {
    expect(check('x.exe', Buffer.from('x')).error).toContain(ALLOWED_EXTENSIONS.join(', '));
  });
});
