import type { Response } from 'express';

export type ApiErrorBody = {
  code: string;
  message?: string;
  details?: unknown;
};

export function apiError(code: string, extra?: Omit<ApiErrorBody, 'code'> & Record<string, unknown>): ApiErrorBody {
  return extra ? { code, ...extra } : { code };
}

export function sendError(res: Response, status: number, code: string, extra?: Omit<ApiErrorBody, 'code'> & Record<string, unknown>): void {
  res.status(status).json(apiError(code, extra));
}
