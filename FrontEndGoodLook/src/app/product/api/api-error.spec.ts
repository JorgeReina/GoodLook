import { HttpErrorResponse } from '@angular/common/http';
import { apiError, apiErrorCode, apiErrorProperty } from './api-error';

function httpError(status: number, body: unknown = { code: 'not_found' }) {
  return new HttpErrorResponse({ status, statusText: 'Error', error: body });
}

describe('apiError', () => {
  it('lee code, message y details del cuerpo OpenAPI', () => {
    const error = httpError(400, { code: 'invalid_input', message: 'server', details: { field: 'email' } });
    expect(apiError(error)).toEqual({
      code: 'invalid_input',
      message: 'server',
      details: { field: 'email' },
    });
  });

  it('ignora el campo legado error y exige code', () => {
    expect(apiError(httpError(401, { error: 'Unauthorized' }))).toBeNull();
    expect(apiError(httpError(401, { code: '' }))).toBeNull();
    expect(apiError(httpError(401, 'unauthenticated'))).toBeNull();
    expect(apiError(new Error('boom'))).toBeNull();
  });
});

describe('apiErrorCode', () => {
  it('prioriza el code del cuerpo sobre el estado HTTP', () => {
    expect(apiErrorCode(httpError(401, { code: 'invalid_credentials' }))).toBe('invalid_credentials');
    expect(apiErrorCode(httpError(409, { code: 'account_already_exists' }))).toBe('account_already_exists');
    expect(apiErrorCode(httpError(429, { code: 'rate_limited' }))).toBe('rate_limited');
    expect(apiErrorCode(httpError(413, { code: 'request_too_large' }))).toBe('request_too_large');
  });

  it('deduce el code por estado si el cuerpo no trae code', () => {
    expect(apiErrorCode(httpError(400, {}))).toBe('invalid_input');
    expect(apiErrorCode(httpError(401, null))).toBe('unauthenticated');
    expect(apiErrorCode(httpError(403, { error: 'Forbidden origin' }))).toBe('forbidden');
    expect(apiErrorCode(httpError(404, {}))).toBe('not_found');
    expect(apiErrorCode(httpError(409, {}))).toBe('conflict');
    expect(apiErrorCode(httpError(413, {}))).toBe('request_too_large');
    expect(apiErrorCode(httpError(422, {}))).toBe('unavailable');
    expect(apiErrorCode(httpError(429, {}))).toBe('rate_limited');
    expect(apiErrorCode(httpError(500, {}))).toBe('internal_error');
    expect(apiErrorCode(httpError(503, {}))).toBe('unavailable');
    expect(apiErrorCode(httpError(418, {}))).toBe('unknown');
    expect(apiErrorCode({ message: 'offline' })).toBe('unknown');
  });
});

describe('apiErrorProperty', () => {
  it('expone campos extra del cuerpo sin usar el contrato legado', () => {
    const quote = { priceCents: 100, currency: 'EUR', durationMinutes: 30 };
    const error = httpError(409, { code: 'offer_changed', quote, impactToken: 'tok' });
    expect(apiErrorProperty(error, 'quote')).toEqual(quote);
    expect(apiErrorProperty(error, 'impactToken')).toBe('tok');
    expect(apiErrorProperty(error, 'error')).toBeUndefined();
    expect(apiErrorProperty(new Error('no'), 'quote')).toBeUndefined();
  });
});
