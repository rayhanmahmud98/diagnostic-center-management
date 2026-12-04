import { parseArgs } from 'node:util';
import { env } from '../config/env';
import { pool } from './pool';
import { runPgBackup } from '../utils/backupRunner';
import { isMainModule } from '../utils/cliEntry';

async function main() {
  const { values } = parseArgs({
    options: {
      trigger: { type: 'string', default: 'scheduled' },
      'retain-days': { type: 'string' },
    },
    strict: false,
  });

  const triggerArg = values.trigger === 'manual' ? 'manual' : 'scheduled';
  const rawRetain = typeof values['retain-days'] === 'string' ? values['retain-days'] : '';
  const retentionDays = rawRetain ? Number.parseInt(rawRetain, 10) : env.backupRetentionDays;

  if (!Number.isFinite(retentionDays) || retentionDays < 0) {
    throw new Error(`Invalid retention days value: "${rawRetain}"`);
  }

  const result = await runPgBackup({
    triggerType: triggerArg,
    actorUsername: triggerArg === 'scheduled' ? 'task-scheduler' : 'cli',
    retentionDays,
  });

  console.log(
    JSON.stringify({
      ok: true,
      id: result.run.id,
      filename: result.run.filename,
      filePath: result.run.file_path,
      sizeBytes: result.run.size_bytes,
      triggerType: result.run.trigger_type,
      prunedCount: result.pruned.deleted.length,
    })
  );
}

if (isMainModule(import.meta.url)) {
  main()
    .then(() => pool.end())
    .catch(async (err) => {
      console.error('[dcms-backup] Failed:', err instanceof Error ? err.message : err);
      try {
        await pool.end();
      } catch {
        // Ignore pool teardown errors on exit
      }
      process.exit(1);
    });
}
