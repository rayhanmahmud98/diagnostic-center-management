import { NextFunction, Request, RequestHandler, Response } from 'express';

export function ok<T>(
  res: Response,
  data: T,
  meta?: { page?: number; pageSize?: number; total?: number; totalPages?: number },
  status = 200
) {
  return res.status(status).json(meta ? { ok: true, data, meta } : { ok: true, data });
}

export function asyncHandler(
  fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>
): RequestHandler {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

export function parsePagination(query: Request['query']) {
  const pageRaw = Number.parseInt(String(query.page ?? '1'), 10);
  const pageSizeRaw = Number.parseInt(String(query.pageSize ?? '20'), 10);
  const page = Number.isFinite(pageRaw) && pageRaw >= 1 ? pageRaw : 1;
  const pageSize = Number.isFinite(pageSizeRaw) && pageSizeRaw >= 1 ? Math.min(pageSizeRaw, 100) : 20;
  const offset = (page - 1) * pageSize;
  const search = typeof query.search === 'string' ? query.search.trim() : '';
  return { page, pageSize, offset, search };
}

export function buildPaginationMeta(page: number, pageSize: number, total: number) {
  return {
    page,
    pageSize,
    total,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
  };
}
