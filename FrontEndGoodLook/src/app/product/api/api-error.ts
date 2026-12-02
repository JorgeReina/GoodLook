import { HttpErrorResponse } from '@angular/common/http';

export interface ApiError {
  code: string;
  message?: string;
  details?: unknown;
}

const STATUS_CODE: Record<number, string> = {
  400: 'invalid_input',
  401: 'unauthenticated',
  403: 'forbidden',
  404: 'not_found',
  409: 'conflict',
  413: 'request_too_large',
  422: 'unavailable',
  429: 'rate_limited',
  500: 'internal_error',
  503: 'unavailable',
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function apiError(error: unknown): ApiError | null {
  if (!(error instanceof HttpErrorResponse) || !isRecord(error.error)) return null;
  const code = error.error['code'];
  if (typeof code !== 'string' || !code) return null;
  const parsed: ApiError = { code };
  const message = error.error['message'];
  if (typeof message === 'string') parsed.message = message;
  if ('details' in error.error) parsed.details = error.error['details'];
  return parsed;
}

export function apiErrorCode(error: unknown): string {
  const fromBody = apiError(error)?.code;
  if (fromBody) return fromBody;
  const status = error instanceof HttpErrorResponse ? error.status : 0;
  return STATUS_CODE[status] ?? 'unknown';
}

export function apiErrorProperty(error: unknown, name: string): unknown {
  if (!(error instanceof HttpErrorResponse) || !isRecord(error.error)) return undefined;
  return error.error[name];
}
