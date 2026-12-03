import { DocumentError } from './documents.errors.js';
import {} from '@nestjs/common';
import type { DocumentKind } from '../customers/customer.types.js';

export const DOCUMENT_MAX_BYTES = 15 * 1024 * 1024;
const invalid = () => new DocumentError('document_format_invalid');

export function safeFilename(name: string): string {
  const normalized = name.normalize('NFC');
  if (
    !normalized.trim() ||
    normalized.length > 255 ||
    /[/\\]/u.test(normalized) ||
    Array.from(normalized).some(
      (letter) => letter.charCodeAt(0) < 32 || letter.charCodeAt(0) === 127,
    ) ||
    normalized === '.' ||
    normalized === '..'
  )
    throw invalid();
  return name;
}

function validateZip(bytes: Buffer): void {
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--)
    if (
      bytes.readUInt32LE(i) === 0x06054b50 &&
      i + 22 + bytes.readUInt16LE(i + 20) === bytes.length
    ) {
      end = i;
      break;
    }
  if (
    end < 0 ||
    bytes.readUInt16LE(end + 4) !== 0 ||
    bytes.readUInt16LE(end + 6) !== 0
  )
    throw invalid();
  const count = bytes.readUInt16LE(end + 10),
    directorySize = bytes.readUInt32LE(end + 12),
    start = bytes.readUInt32LE(end + 16);
  if (
    !count ||
    count > 1000 ||
    bytes.readUInt16LE(end + 8) !== count ||
    start + directorySize !== end
  )
    throw invalid();
  let offset = start,
    total = 0;
  for (let i = 0; i < count; i++) {
    if (offset + 46 > end || bytes.readUInt32LE(offset) !== 0x02014b50)
      throw invalid();
    const flags = bytes.readUInt16LE(offset + 8),
      method = bytes.readUInt16LE(offset + 10),
      compressed = bytes.readUInt32LE(offset + 20),
      uncompressed = bytes.readUInt32LE(offset + 24),
      nameLength = bytes.readUInt16LE(offset + 28),
      extraLength = bytes.readUInt16LE(offset + 30),
      commentLength = bytes.readUInt16LE(offset + 32),
      local = bytes.readUInt32LE(offset + 42);
    if (
      (flags & 1) !== 0 ||
      ![0, 8].includes(method) ||
      offset + 46 + nameLength + extraLength + commentLength > end ||
      local + 30 > start ||
      bytes.readUInt32LE(local) !== 0x04034b50
    )
      throw invalid();
    if (
      bytes.readUInt16LE(local + 6) !== flags ||
      bytes.readUInt16LE(local + 8) !== method
    )
      throw invalid();
    const localName = bytes.readUInt16LE(local + 26),
      localExtra = bytes.readUInt16LE(local + 28);
    if (local + 30 + localName + localExtra + compressed > start)
      throw invalid();
    const name = bytes
      .subarray(offset + 46, offset + 46 + nameLength)
      .toString('utf8');
    if (
      name.startsWith('/') ||
      name.includes('\\') ||
      name.split('/').includes('..') ||
      name.includes('\0')
    )
      throw invalid();
    total += uncompressed;
    if (
      total > 100 * 1024 * 1024 ||
      uncompressed > Math.max(1024 * 1024, compressed * 100)
    )
      throw invalid();
    offset += 46 + nameLength + extraLength + commentLength;
  }
  if (offset !== end) throw invalid();
}

export function documentMime(
  bytes: Buffer,
  kind: DocumentKind,
  name: string,
): string {
  safeFilename(name);
  if (!bytes.length || bytes.length > DOCUMENT_MAX_BYTES)
    throw new DocumentError('document_size_invalid');
  const lower = name.toLowerCase();
  if (
    bytes.subarray(0, 5).toString() === '%PDF-' &&
    bytes
      .subarray(Math.max(0, bytes.length - 1024))
      .includes(Buffer.from('%%EOF')) &&
    lower.endsWith('.pdf')
  )
    return 'application/pdf';
  if (
    bytes.length > 12 &&
    bytes
      .subarray(0, 8)
      .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) &&
    bytes.subarray(-8, -4).toString() === 'IEND' &&
    lower.endsWith('.png')
  )
    return 'image/png';
  if (
    bytes.length > 4 &&
    bytes[0] === 255 &&
    bytes[1] === 216 &&
    bytes[2] === 255 &&
    bytes.at(-2) === 255 &&
    bytes.at(-1) === 217 &&
    /\.jpe?g$/u.test(lower)
  )
    return 'image/jpeg';
  if (
    ['charter', 'authority', 'other'].includes(kind) &&
    lower.endsWith('.zip')
  ) {
    validateZip(bytes);
    return 'application/zip';
  }
  throw invalid();
}
