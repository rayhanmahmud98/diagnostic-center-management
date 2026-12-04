import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

function normalizeForCompare(
  targetPath: string,
  platform: NodeJS.Platform,
  existsFn: (p: string) => boolean,
  realpathFn: (p: string) => string
): string {
  const pathApi = platform === 'win32' ? path.win32 : path.posix;
  const resolved = pathApi.resolve(targetPath);
  let canonical = resolved;
  if (existsFn(resolved)) {
    try {
      canonical = realpathFn(resolved);
    } catch {
      canonical = resolved;
    }
  }
  return platform === 'win32' ? canonical.toLowerCase() : canonical;
}

/**
 * Reliable cross-platform check for whether an ESM module is the direct CLI entry point.
 * Handles Windows drive-letter casing differences (e.g. c:\ vs C:\) and relative argv[1] paths.
 */
export function isMainModule(
  importMetaUrl: string,
  argv1: string | undefined = process.argv[1],
  platform: NodeJS.Platform = process.platform,
  existsFn: (p: string) => boolean = fs.existsSync,
  realpathFn: (p: string) => string = fs.realpathSync
): boolean {
  if (!argv1 || !importMetaUrl) return false;
  try {
    const modulePath = fileURLToPath(importMetaUrl, { windows: platform === 'win32' });
    const left = normalizeForCompare(modulePath, platform, existsFn, realpathFn);
    const right = normalizeForCompare(argv1, platform, existsFn, realpathFn);
    return left === right;
  } catch {
    return false;
  }
}
