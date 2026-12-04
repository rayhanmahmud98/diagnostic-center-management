import type { ApiErrorResponse, ApiResponse } from '../../shared/types';

export class ApiRequestError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'ApiRequestError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

let activeCsrfToken: string | null = null;

export function setCsrfToken(token: string | null) {
  activeCsrfToken = token;
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit & { rawBody?: boolean } = {}
): Promise<ApiResponse<T>> {
  const method = (options.method || 'GET').toUpperCase();
  const headers = new Headers(options.headers || {});

  if (!options.rawBody && options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  if (method !== 'GET' && method !== 'HEAD' && activeCsrfToken) {
    headers.set('X-CSRF-Token', activeCsrfToken);
  }

  const response = await fetch(path, {
    ...options,
    method,
    headers,
    credentials: 'include',
  });

  let payload: ApiResponse<T> | ApiErrorResponse | null = null;
  const contentType = response.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    payload = await response.json();
  }

  if (!response.ok || (payload && !payload.ok)) {
    const errPayload = payload as ApiErrorResponse | null;
    throw new ApiRequestError(
      response.status,
      errPayload?.error?.code || 'REQUEST_FAILED',
      errPayload?.error?.message || `Request failed with status ${response.status}`,
      errPayload?.error?.details
    );
  }

  return payload as ApiResponse<T>;
}
