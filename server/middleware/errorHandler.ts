import { NextFunction, Request, Response } from 'express';
import multer from 'multer';
import { ZodError } from 'zod';
import { AppError } from '../utils/errors';

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction) {
  if (err instanceof AppError) {
    return res.status(err.statusCode).json({
      ok: false,
      error: {
        code: err.code,
        message: err.message,
        ...(err.details !== undefined ? { details: err.details } : {}),
      },
    });
  }

  if (err instanceof ZodError) {
    return res.status(422).json({
      ok: false,
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Input validation failed.',
        details: err.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        })),
      },
    });
  }

  if (err instanceof multer.MulterError) {
    return res.status(400).json({
      ok: false,
      error: {
        code: 'UPLOAD_ERROR',
        message: err.code === 'LIMIT_FILE_SIZE' ? 'Uploaded file exceeds the 5 MB limit.' : err.message,
      },
    });
  }

  const pgErr = err as { code?: string; detail?: string; message?: string };
  if (pgErr && typeof pgErr.code === 'string') {
    if (pgErr.code === '22P02') {
      return res.status(400).json({
        ok: false,
        error: {
          code: 'INVALID_IDENTIFIER',
          message: 'Invalid identifier or parameter format.',
        },
      });
    }
    if (pgErr.code === '23502') {
      return res.status(422).json({
        ok: false,
        error: {
          code: 'MISSING_REQUIRED_FIELD',
          message: 'A required database field was missing.',
        },
      });
    }
    if (pgErr.code === '22001') {
      return res.status(422).json({
        ok: false,
        error: {
          code: 'VALUE_TOO_LONG',
          message: 'One or more submitted text values exceed the maximum allowed length.',
        },
      });
    }
    if (pgErr.code === '23505') {
      return res.status(409).json({
        ok: false,
        error: {
          code: 'DUPLICATE_RECORD',
          message: 'A record with the same unique identifier already exists.',
        },
      });
    }
    if (pgErr.code === '23503') {
      return res.status(409).json({
        ok: false,
        error: {
          code: 'REFERENCE_CONSTRAINT',
          message: 'This record is referenced by other clinical or financial records or references a missing parent record.',
        },
      });
    }
    if (pgErr.code === '23514') {
      return res.status(422).json({
        ok: false,
        error: {
          code: 'CHECK_CONSTRAINT',
          message: 'Submitted values violate database integrity rules.',
        },
      });
    }
    if (pgErr.code === 'ECONNREFUSED' || pgErr.code === 'ENOTFOUND' || pgErr.code === '28P01') {
      return res.status(503).json({
        ok: false,
        error: {
          code: 'DATABASE_UNAVAILABLE',
          message: 'PostgreSQL database is currently unreachable.',
        },
      });
    }
  }

  console.error('[api-error]', err);
  return res.status(500).json({
    ok: false,
    error: {
      code: 'INTERNAL_ERROR',
      message: 'An unexpected internal error occurred.',
    },
  });
}
