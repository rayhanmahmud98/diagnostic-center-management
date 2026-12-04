import fs from 'node:fs';
import path from 'node:path';

export type PgToolName = 'pg_dump' | 'pg_restore' | 'psql';

export interface ResolvePgExecutableOptions {
  pgBinDir?: string;
  platform?: NodeJS.Platform;
  programFilesDir?: string;
  programFilesX86Dir?: string;
  existsFn?: (targetPath: string) => boolean;
}

function stripOuterQuotes(value: string): string {
  const trimmed = value.trim();
  if (
    trimmed.length >= 2 &&
    ((trimmed.startsWith('"') && trimmed.endsWith('"')) ||
      (trimmed.startsWith("'") && trimmed.endsWith("'")))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

/**
 * Resolves PostgreSQL CLI executables (`pg_dump`, `pg_restore`, `psql`) cleanly across Windows and POSIX.
 * Priority:
 *  1. Explicit `PG_BIN_DIR` (either bin directory or direct path to executable)
 *  2. On Windows when `PG_BIN_DIR` is empty: standard EDB installer locations under Program Files (18..15)
 *  3. System PATH (`pg_dump.exe` on win32, `pg_dump` otherwise)
 */
export function resolvePgExecutable(
  tool: PgToolName,
  options: ResolvePgExecutableOptions = {}
): string {
  const platform = options.platform ?? process.platform;
  const existsFn = options.existsFn ?? fs.existsSync;
  const execName = platform === 'win32' ? `${tool}.exe` : tool;
  const pathApi = platform === 'win32' ? path.win32 : path.posix;

  const configured = stripOuterQuotes(options.pgBinDir ?? '');
  if (configured) {
    const lower = configured.toLowerCase();
    if (lower.endsWith(execName.toLowerCase()) || lower.endsWith(tool.toLowerCase())) {
      return configured;
    }
    return pathApi.join(configured, execName);
  }

  if (platform === 'win32') {
    const roots = [
      options.programFilesDir ?? process.env.ProgramFiles ?? 'C:\\Program Files',
      options.programFilesX86Dir ?? process.env['ProgramFiles(x86)'] ?? '',
    ].filter(Boolean);

    const versions = ['18', '17', '16', '15'];
    for (const root of roots) {
      for (const ver of versions) {
        const candidate = path.win32.join(root, 'PostgreSQL', ver, 'bin', execName);
        if (existsFn(candidate)) {
          return candidate;
        }
      }
    }
  }

  return execName;
}
