import { Router, type Request, type Response, type NextFunction, type RequestHandler } from 'express';
import type { AuthStore } from '../auth/store.js';
import { sessionUser } from '../auth/routes.js';
import { InvitationError, type InvitationService } from './service.js';
import { sendError } from '../http/api-error.js';
export function invitationRoutes(store:AuthStore,origin:string,service:InvitationService):Router {
 const r=Router();
 r.use((_req,res,next)=>{res.setHeader('Cache-Control','no-store'); next();});
 r.use((req,res,next)=>{if(req.headers.origin!==origin){sendError(res,403,'forbidden');return;}next();});
 r.post('/',async (req,res,next)=>{try {const user=await sessionUser(req,store); if(!user){sendError(res,401,'unauthenticated');return;} const {businessId,professionalId}=req.body??{}; const invite=await service.issue(user.id,businessId,professionalId); res.status(201).json(invite);}catch(e){next(e);}});
 r.post('/accept',async (req,res,next)=>{try {const user=await sessionUser(req,store); if(!user){sendError(res,401,'unauthenticated');return;} await service.accept(user.id,req.body?.token);res.status(204).end();}catch(e){next(e);}});
 r.use((e:unknown,_req:Request,res:Response,next:NextFunction)=>{if(!(e instanceof InvitationError)){next(e);return;}sendError(res,e.code==='invalid_input'?400:403,e.code);});
 return r;
}

export function invitationRevocationRoute(store:AuthStore,origin:string,service:InvitationService):RequestHandler {
  return async (req,res,next) => {
    res.setHeader('Cache-Control','no-store');
    if (req.headers.origin!==origin) {
      res.status(403).json({code:'forbidden'});
      return;
    }
    try {
      const user=await sessionUser(req,store);
      if (!user) {
        res.status(401).json({code:'unauthenticated'});
        return;
      }
      await service.revoke(user.id,req.params.id,req.params.professionalId);
      res.status(204).end();
    } catch (error) {
      if (!(error instanceof InvitationError)) {
        next(error);
        return;
      }
      if (error.code==='invalid_input') res.status(400).json({code:error.code});
      else res.status(403).json({code:'forbidden'});
    }
  };
}
