import path from 'node:path';
import crypto from 'node:crypto';
import { BadRequestError } from './errors';

export const ALLOWED_RECEIPT_MIME_TYPES = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
]);

export const MAX_RECEIPT_BYTES = 5 * 1024 * 1024; // 5 MB

export function resolveConfinedPath(baseDir: string, relativeOrFileName: string): string {
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(resolvedBase, relativeOrFileName);
  const basePrefix = resolvedBase.endsWith(path.sep) ? resolvedBase : resolvedBase + path.sep;
  if (resolvedTarget !== resolvedBase && !resolvedTarget.startsWith(basePrefix)) {
    throw new BadRequestError('Invalid file path outside permitted storage directory.');
  }
  return resolvedTarget;
}

export function generateSafeStorageFilename(originalName: string, mimeType: string): string {
  const extMap: Record<string, string> = {
    'application/pdf': '.pdf',
    'image/png': '.png',
    'image/jpeg': '.jpg',
    'image/webp': '.webp',
  };
  const ext = extMap[mimeType] || path.extname(originalName).replace(/[^a-zA-Z0-9.]/g, '').slice(0, 8) || '.bin';
  return `${Date.now()}-${crypto.randomBytes(12).toString('hex')}${ext}`;
}

export function verifyUploadMagicBytes(buffer: Buffer, mimeType: string): boolean {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) return false;

  switch (mimeType) {
    case 'application/pdf':
      return (
        buffer.length >= 5 &&
        buffer[0] === 0x25 && // %
        buffer[1] === 0x50 && // P
        buffer[2] === 0x44 && // D
        buffer[3] === 0x46 && // F
        buffer[4] === 0x2d // -
      );
    case 'image/png':
      return (
        buffer.length >= 8 &&
        buffer[0] === 0x89 &&
        buffer[1] === 0x50 &&
        buffer[2] === 0x4e &&
        buffer[3] === 0x47 &&
        buffer[4] === 0x0d &&
        buffer[5] === 0x0a &&
        buffer[6] === 0x1a &&
        buffer[7] === 0x0a
      );
    case 'image/jpeg':
      return buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
    case 'image/webp':
      return (
        buffer.length >= 12 &&
        buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
        buffer.subarray(8, 12).toString('ascii') === 'WEBP'
      );
    default:
      return false;
  }
}

export function assertSafeUploadContent(buffer: Buffer, mimeType: string): void {
  if (!ALLOWED_RECEIPT_MIME_TYPES.has(mimeType) || !verifyUploadMagicBytes(buffer, mimeType)) {
    throw new BadRequestError('Uploaded file content does not match the declared PDF or image format.');
  }
}
