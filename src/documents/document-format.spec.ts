import {
  documentMime,
  safeFilename,
  DOCUMENT_MAX_BYTES,
} from './document-format.js';
import { customerZip, TEST_PNG } from '../../test/fixtures/document.fixture.js';

describe('document format policy', () => {
  it('accepts actual permitted signatures and preserves the original filename', () => {
    expect(documentMime(TEST_PNG, 'consent', 'подпись.png')).toBe('image/png');
    expect(
      documentMime(Buffer.from('%PDF-1.4\n%%EOF'), 'identity', 'document.pdf'),
    ).toBe('application/pdf');
    expect(
      documentMime(
        Buffer.from([255, 216, 255, 0, 255, 217]),
        'identity',
        'document.jpg',
      ),
    ).toBe('image/jpeg');
    const original = 'company-e\u0301.zip';
    expect(safeFilename(original)).toBe(original);
    expect(documentMime(customerZip(), 'charter', original)).toBe(
      'application/zip',
    );
  });
  it('does not treat a ZIP as signed consent or trust the browser extension', () => {
    expect(() =>
      documentMime(customerZip(), 'consent', 'signed.zip'),
    ).toThrow();
    expect(() =>
      documentMime(Buffer.from('<svg>bad</svg>'), 'other', 'image.png'),
    ).toThrow();
    expect(() => documentMime(TEST_PNG, 'consent', 'signed.pdf')).toThrow();
    expect(() =>
      documentMime(Buffer.from('%PDF-1.4'), 'other', 'incomplete.pdf'),
    ).toThrow();
  });
  it('rejects empty and oversized files and unsafe filenames', () => {
    expect(() => documentMime(Buffer.alloc(0), 'other', 'empty.pdf')).toThrow();
    expect(() =>
      documentMime(Buffer.alloc(DOCUMENT_MAX_BYTES + 1), 'other', 'large.pdf'),
    ).toThrow();
    for (const name of [
      '../file.pdf',
      'a\\file.pdf',
      'x\r\nInjected: 1.pdf',
      '.',
      '..',
      '',
      'x'.repeat(256),
    ])
      expect(() => safeFilename(name)).toThrow();
  });
  it('rejects encrypted, traversal, malformed and expansion-bomb archives', () => {
    expect(() =>
      documentMime(customerZip('../unsafe.txt'), 'charter', 'unsafe.zip'),
    ).toThrow();
    const encrypted = customerZip();
    encrypted.writeUInt16LE(1, 6);
    const central = encrypted.indexOf(Buffer.from([80, 75, 1, 2]));
    encrypted.writeUInt16LE(1, central + 8);
    expect(() => documentMime(encrypted, 'charter', 'encrypted.zip')).toThrow();
    const bomb = customerZip();
    const start = bomb.indexOf(Buffer.from([80, 75, 1, 2]));
    bomb.writeUInt32LE(101 * 1024 * 1024, start + 24);
    expect(() => documentMime(bomb, 'charter', 'bomb.zip')).toThrow();
    for (const bytes of [
      Buffer.from('not a zip'),
      customerZip().subarray(0, 40),
    ])
      expect(() => documentMime(bytes, 'charter', 'broken.zip')).toThrow();
  });
});
