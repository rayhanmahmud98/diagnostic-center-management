import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import { createApp } from './server/app';
import { ensureDataDirectories, env } from './server/config/env';
import { checkDatabaseReadiness, pool } from './server/database/pool';
import { isBackupRunning, runPgBackup } from './server/utils/backupRunner';

async function startServer() {
  ensureDataDirectories();
  const app = createApp();

  if (!env.isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  const db = await checkDatabaseReadiness();
  if (!db.available) {
    console.warn(`[dcms] PostgreSQL unavailable at ${env.pg.host}:${env.pg.port}/${env.pg.database} (${db.error}). Server starting in degraded mode.`);
  } else {
    console.log(`[dcms] Connected to PostgreSQL ${env.pg.host}:${env.pg.port}/${env.pg.database}`);
  }

  const server = app.listen(env.port, env.bindHost, () => {
    console.log(`[dcms] Server listening on http://${env.bindHost}:${env.port} (${env.nodeEnv})`);
  });

  let backupTimer: NodeJS.Timeout | null = null;
  if (env.autoBackupEnabled) {
    let lastAttemptDay = '';
    const checkScheduledBackup = async () => {
      const now = new Date();
      const dayKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
      if (now.getHours() < env.autoBackupHour || lastAttemptDay === dayKey || isBackupRunning()) {
        return;
      }
      const readiness = await checkDatabaseReadiness();
      if (!readiness.available) {
        return;
      }
      lastAttemptDay = dayKey;
      try {
        const result = await runPgBackup({
          triggerType: 'scheduled',
          actorUsername: 'scheduler',
          retentionDays: env.backupRetentionDays,
        });
        console.log(`[dcms] Scheduled backup succeeded: ${result.run.filename}`);
      } catch (err) {
        console.error('[dcms] Scheduled backup failed:', err instanceof Error ? err.message : err);
      }
    };

    console.log(
      `[dcms] In-process daily backup scheduler enabled (hour=${String(env.autoBackupHour).padStart(2, '0')}:00 local time, retention=${env.backupRetentionDays}d)`
    );
    backupTimer = setInterval(() => {
      void checkScheduledBackup();
    }, 15 * 60 * 1000);
    backupTimer.unref();
  }

  const shutdown = (signal: string) => {
    console.log(`[dcms] Received ${signal}. Closing HTTP server and database pool...`);
    if (backupTimer) {
      clearInterval(backupTimer);
      backupTimer = null;
    }
    server.close(async () => {
      try {
        await pool.end();
      } finally {
        process.exit(0);
      }
    });
    setTimeout(() => process.exit(1), 10000).unref();
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

startServer().catch((err) => {
  console.error('[dcms] Fatal startup error:', err);
  process.exit(1);
});
