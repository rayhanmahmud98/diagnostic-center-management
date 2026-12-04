import express from 'express';
import cookieParser from 'cookie-parser';
import { env } from './config/env';
import { checkDatabaseReadiness } from './database/pool';
import { attachSessionIfPresent, isOriginAllowed, verifyCsrf } from './middleware/auth';
import { errorHandler } from './middleware/errorHandler';
import { adminRouter } from './modules/admin/admin.routes';
import { analyticsRouter } from './modules/analytics/analytics.routes';
import { appointmentsRouter } from './modules/appointments/appointments.routes';
import { authRouter } from './modules/auth/auth.routes';
import { billingRouter } from './modules/billing/billing.routes';
import { catalogRouter } from './modules/catalog/catalog.routes';
import { doctorsRouter } from './modules/doctors/doctors.routes';
import { expensesRouter } from './modules/expenses/expenses.routes';
import { inventoryRouter } from './modules/inventory/inventory.routes';
import { ordersRouter } from './modules/orders/orders.routes';
import { patientsRouter } from './modules/patients/patients.routes';
import { resultsRouter } from './modules/results/results.routes';
import { samplesRouter } from './modules/samples/samples.routes';
import { staffRouter } from './modules/staff/staff.routes';
import { ForbiddenError, NotFoundError } from './utils/errors';

export function createApp() {
  const app = express();

  if (env.trustProxy) {
    app.set('trust proxy', 1);
  }

  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    next();
  });

  app.use('/api', (req, res, next) => {
    const origin = req.headers.origin;
    if (origin) {
      if (!isOriginAllowed(origin, req)) {
        return next(new ForbiddenError('Cross-origin request rejected by CORS policy.'));
      }
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-CSRF-Token');
      if (req.method === 'OPTIONS') {
        return res.status(204).end();
      }
    } else if (req.method === 'OPTIONS') {
      return res.status(204).end();
    }
    return next();
  });

  app.use(express.json({ limit: '2mb' }));
  app.use(express.urlencoded({ extended: false }));
  app.use(cookieParser());

  // Health & readiness probes (public, non-sensitive)
  app.get('/api/v1/health', async (_req, res) => {
    const db = await checkDatabaseReadiness();
    res.status(200).json({
      ok: true,
      data: {
        status: db.available ? 'healthy' : 'degraded',
        database: db.available ? 'connected' : 'unavailable',
        timestamp: new Date().toISOString(),
      },
    });
  });

  app.get('/api/v1/ready', async (_req, res) => {
    const db = await checkDatabaseReadiness();
    if (!db.available) {
      return res.status(503).json({
        ok: false,
        error: {
          code: 'DATABASE_UNAVAILABLE',
          message: 'PostgreSQL database is not reachable.',
        },
      });
    }
    return res.status(200).json({ ok: true, data: { ready: true } });
  });

  // Attach authenticated session context and enforce CSRF on state-changing routes
  app.use('/api/v1', attachSessionIfPresent);
  app.use('/api/v1', verifyCsrf);

  // Module routes
  app.use('/api/v1/auth', authRouter);
  app.use('/api/v1/staff', staffRouter);
  app.use('/api/v1/patients', patientsRouter);
  app.use('/api/v1/doctors', doctorsRouter);
  app.use('/api/v1/catalog', catalogRouter);
  app.use('/api/v1/appointments', appointmentsRouter);
  app.use('/api/v1/orders', ordersRouter);
  app.use('/api/v1/billing', billingRouter);
  app.use('/api/v1/samples', samplesRouter);
  app.use('/api/v1/results', resultsRouter);
  app.use('/api/v1/inventory', inventoryRouter);
  app.use('/api/v1/expenses', expensesRouter);
  app.use('/api/v1/analytics', analyticsRouter);
  app.use('/api/v1/admin', adminRouter);

  // Unknown API routes return structured JSON 404
  app.use('/api', (_req, _res, next) => {
    next(new NotFoundError('API endpoint not found.'));
  });

  app.use(errorHandler);

  return app;
}
