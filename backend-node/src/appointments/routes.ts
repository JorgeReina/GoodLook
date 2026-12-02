import { Router } from 'express';
import type { AuthStore } from '../auth/store.js';
import { sessionUser } from '../auth/routes.js';
import { AppointmentError, type BookingInput, cancelAppointment, createAppointment, listProfessionalAgenda } from './service.js';
import type { AvailabilityQuery } from './public-availability.js';
import type { AvailabilityLimiter } from './rate-limit.js';
import { clientAddress } from '../client-address.js';
import { sendError } from '../http/api-error.js';

type CreateInput = Parameters<typeof createAppointment>[1];
type AgendaInput = Parameters<typeof listProfessionalAgenda>[1];
type CancelInput = Parameters<typeof cancelAppointment>[1];
export interface AppointmentHandlers {
  book?(input:BookingInput):Promise<{replayed:boolean;appointment:unknown}>;
  create(input: CreateInput): Promise<unknown>;
  cancel?(input: CancelInput): Promise<unknown>;
  agenda(input: AgendaInput): Promise<unknown>;
  mine?(input: { actorId: string; from: string; to: string }): Promise<unknown>;
  availability?(input: AvailabilityQuery): Promise<unknown>;
}
function queryString(value: unknown): string { return typeof value === 'string' ? value : ''; }
export function appointmentCancelHttpError(error: AppointmentError): { status: number; body: { code: string; message?: string } } {
  if (error.code === 'invalid') return { status: 400, body: { code: 'invalid_input', message: error.message } };
  if (error.code === 'not_found') return { status: 404, body: { code: 'not_found', message: error.message } };
  if (error.code === 'not_cancellable') return { status: 409, body: { code: 'not_cancellable', message: error.message } };
  if (error.code === 'forbidden') return { status: 403, body: { code: 'forbidden', message: error.message } };
  return { status: 409, body: { code: error.code, message: error.message } };
}
export function appointmentRoutes(store: AuthStore, allowedOrigin: string, handlers: AppointmentHandlers, availabilityLimiter?: AvailabilityLimiter): Router {
  const router = Router();
  router.use((_req, res, next) => { res.setHeader('Cache-Control', 'no-store'); next(); });
  router.get('/availability', async (req, res, next) => {
    try {
      if (!handlers.availability) { sendError(res, 503, 'unavailable'); return; }
      const address = clientAddress(req);
      if (!availabilityLimiter || !address) { sendError(res, 503, 'unavailable'); return; }
      let rate;
      try { rate=await availabilityLimiter.check(address); }
      catch { sendError(res, 503, 'unavailable'); return; }
      if (!rate || typeof rate.allowed !== 'boolean' || (!rate.allowed && (!Number.isSafeInteger(rate.retryAfter) || rate.retryAfter < 1))) { sendError(res, 503, 'unavailable'); return; }
      if (!rate.allowed) { res.setHeader('Retry-After',String(rate.retryAfter)); sendError(res, 429, 'rate_limited'); return; }
      const result = await handlers.availability({businessId:queryString(req.query.businessId), professionalId:queryString(req.query.professionalId), serviceId:queryString(req.query.serviceId), from:queryString(req.query.from), to:queryString(req.query.to)});
      res.json(result);
    } catch (error) { next(error); }
  });
  router.post('/:id/cancel', async (req, res, next) => {
    try {
      if (req.headers.origin !== allowedOrigin) { sendError(res, 403, 'forbidden', { message: 'Forbidden origin' }); return; }
      const user = await sessionUser(req, store);
      if (!user) { sendError(res, 401, 'unauthenticated'); return; }
      if (!handlers.cancel) { sendError(res, 503, 'unavailable'); return; }
      const result = await handlers.cancel({actorId:user.id, appointmentId:queryString(req.params.id)});
      res.json(result);
    } catch (error) {
      if (!(error instanceof AppointmentError)) { next(error); return; }
      const mapped = appointmentCancelHttpError(error);
      res.status(mapped.status).json(mapped.body);
    }
  });
  router.post('/', async (req, res, next) => {
    try {
      if (req.headers.origin !== allowedOrigin) { sendError(res, 403, 'forbidden'); return; }
      const user = await sessionUser(req, store);
      if (!user) { sendError(res, 401, 'unauthenticated'); return; }
      const { businessId, professionalId, serviceId, startAt, notes } = req.body ?? {};
      const result = await handlers.create({actorId:user.id, businessId, professionalId, serviceId, startAt, notes});
      res.status(201).json(result);
    } catch (error) { next(error); }
  });
  router.get('/me', async (req, res, next) => {
    try {
      const user = await sessionUser(req, store);
      if (!user) { sendError(res, 401, 'unauthenticated'); return; }
      if (!handlers.mine) { sendError(res, 503, 'unavailable'); return; }
      const result = await handlers.mine({actorId:user.id, from:queryString(req.query.from), to:queryString(req.query.to)});
      res.json(result);
    } catch (error) { next(error); }
  });
  router.get('/agenda', async (req, res, next) => {
    try {
      const user = await sessionUser(req, store);
      if (!user) { sendError(res, 401, 'unauthenticated'); return; }
      const result = await handlers.agenda({actorId:user.id, businessId:queryString(req.query.businessId), professionalId:queryString(req.query.professionalId), from:queryString(req.query.from), to:queryString(req.query.to)});
      res.json(result);
    } catch (error) { next(error); }
  });
  router.use((error: unknown, _req: import('express').Request, res: import('express').Response, next: import('express').NextFunction) => {
    if (!(error instanceof AppointmentError)) { next(error); return; }
    const status = {invalid:400, unavailable:422, conflict:409, forbidden:403, offer_changed:409, slot_unavailable:409,idempotency_conflict:409,not_found:404,not_cancellable:409}[error.code];
    sendError(res, status, error.code === 'invalid' ? 'invalid_input' : error.code);
  });
  return router;
}
