import { Router, type Request, type Response, type NextFunction } from 'express';
import type { AuthStore } from '../auth/store.js';
import { sessionUser } from '../auth/routes.js';
import { ProfessionalError, type ProfessionalService } from './service.js';
import { sendError } from '../http/api-error.js';

export function professionalRoutes(store: AuthStore, allowedOrigin: string, service: ProfessionalService): Router {
  const router = Router();
  router.use((_req, res, next) => { res.setHeader('Cache-Control', 'no-store'); next(); });
  router.get('/', async (req, res, next) => {
    try {
      const list = await service.listActive(req.query.businessId);
      res.json(list.map(({id, businessId, displayName}) => ({id, businessId, displayName})));
    } catch (error) { next(error); }
  });
  router.post('/', async (req, res, next) => {
    try {
      if (req.headers.origin !== allowedOrigin) { sendError(res, 403, 'forbidden'); return; }
      const user = await sessionUser(req, store);
      if (!user) { sendError(res, 401, 'unauthenticated'); return; }
      const {businessId, displayName} = req.body ?? {};
      const professional = await service.create(user.id, businessId, displayName);
      res.status(201).json({id:professional.id,businessId:professional.businessId,displayName:professional.displayName});
    } catch (error) { next(error); }
  });
  router.use((error: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (!(error instanceof ProfessionalError)) { next(error); return; }
    sendError(res, error.code === 'invalid_input' ? 400 : 403, error.code);
  });
  return router;
}
