import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { createApp } from '../src/app.js';
import { AppointmentError } from '../src/appointments/service.js';
import type { AuthStore, User } from '../src/auth/store.js';

const user: User = { id:'4c95e891-d8b5-40cb-93c9-b1429db9a71d', email:'a@example.com',displayName:'A',passwordHash:'unused' };
let recorded: Record<string,unknown> | undefined;
const store: AuthStore = {
  async createUser() {return false;}, async findUserByEmail(){return null;}, async createSession(){},
  async findUserBySession(hash) {return hash === 'ffe054fe7ae0cb6dc65c3af9b61d5209f439851db43d0ba5997337df154668eb' ? user : null;}, async deleteSession() {},
};
let rateMode: 'allow'|'deny'|'error' = 'allow';
let seenIp='';
const availabilityLimiter={async check(ip:string){seenIp=ip;if(rateMode==='error') throw new Error('db');return {allowed:rateMode==='allow',retryAfter:23};}};
const appointments = {
  async availability(input:any) { recorded = input; return {timezone:"Europe/Madrid",slots:[]}; },
  async create(input: any) { recorded = input; return {id:'booking-id'}; },
  async cancel(input: any) {
    recorded = input;
    if (input.appointmentId === '00000000-0000-4000-8000-000000000404') throw new AppointmentError('not_found', 'Appointment not found');
    if (input.appointmentId === '00000000-0000-4000-8000-000000000409') throw new AppointmentError('not_cancellable', 'Appointment is not cancellable');
    return {id:input.appointmentId,status:'cancelled'};
  },
  async mine(input: any) { recorded = input; return []; },
  async agenda(input: any) {
    recorded = input;
    if (input.professionalId === 'forbidden') throw new AppointmentError('forbidden','Forbidden');
    return [{
      id: '00000000-0000-4000-8000-000000000008',
      serviceId: '00000000-0000-4000-8000-000000000004',
      customerUserId: user.id,
      startAt: '2030-01-07T10:00:00.000Z',
      endAt: '2030-01-07T10:30:00.000Z',
      status: 'completed',
      notes: null,
    }];
  },
};
const origin='https://app.example.test';
const server = createApp({store, allowedOrigin: origin, appointments, availabilityLimiter}).listen(0,'127.0.0.1');
let base = '';
before(async()=>{ await new Promise<void>((resolve,reject)=>{server.once('listening',resolve);server.once('error',reject);});base=`http://127.0.0.1:${(server.address() as AddressInfo).port}`;});
after(()=>new Promise<void>((resolve,reject)=>server.close(e=>e?reject(e):resolve())));
const cookie=`goodlook_session=${'a'.repeat(64)}`;
const path='/api/appointments';
const payload={businessId:'b',professionalId:'p',serviceId:'s',startAt:'2030-01-01T12:00:00.000Z',actorId:'attacker'};
const post=(session?:string,from?:string)=>fetch(base+path,{method:'POST',headers:{'content-type':'application/json',...(from?{origin:from}:{}),...(session?{cookie:session}:{})},body:JSON.stringify(payload)});

test('booking requires a valid session and correct origin',async()=>{
  const unauthenticated=await post(undefined,origin);
  assert.equal(unauthenticated.status,401);
  assert.deepEqual(await unauthenticated.json(),{code:'unauthenticated'});
  const forbidden=await post(cookie,'https://evil.example');
  assert.equal(forbidden.status,403);
  assert.deepEqual(await forbidden.json(),{code:'forbidden'});
  assert.equal((await post(cookie)).status,403);
});
test('booking derives actor from session, ignores untrusted actorId',async()=>{
  const response=await post(cookie,origin);
  assert.equal(response.status,201);
  assert.equal(recorded?.actorId,user.id);
});
test('agenda requires session and preserves service authorization',async()=>{
  const url='/api/appointments/agenda?businessId=b&professionalId=forbidden&from=a&to=b';
  const unauthenticated=await fetch(base+url);
  assert.equal(unauthenticated.status,401);
  assert.deepEqual(await unauthenticated.json(),{code:'unauthenticated'});
  const forbidden = await fetch(base+url,{headers:{cookie}});
  assert.equal(forbidden.status,403);
  assert.deepEqual(await forbidden.json(),{code:'forbidden'});
  assert.equal(forbidden.headers.get('cache-control'),'no-store');
  assert.equal(recorded?.actorId,user.id);
});

test('agenda JSON uses camelCase appointment fields including completed',async()=>{
  const url='/api/appointments/agenda?businessId=b&professionalId=p&from=2030-01-07T00:00:00.000Z&to=2030-01-14T00:00:00.000Z';
  const response=await fetch(base+url,{headers:{cookie}});
  assert.equal(response.status,200);
  const body=await response.json();
  assert.deepEqual(body,[{
    id:'00000000-0000-4000-8000-000000000008',
    serviceId:'00000000-0000-4000-8000-000000000004',
    customerUserId:user.id,
    startAt:'2030-01-07T10:00:00.000Z',
    endAt:'2030-01-07T10:30:00.000Z',
    status:'completed',
    notes:null,
  }]);
  assert.equal(Object.keys(body[0]).some(key=>key.includes('_')),false);
});

test('customer appointments require a session and derive identity from that session', async () => {
  const range='?from=2030-01-01T00%3A00%3A00.000Z&to=2030-02-01T00%3A00%3A00.000Z&actorId=attacker';
  const unauthenticated=await fetch(base+path+'/me'+range);
  assert.equal(unauthenticated.status,401);
  assert.deepEqual(await unauthenticated.json(),{code:'unauthenticated'});
  const response=await fetch(base+path+'/me'+range,{headers:{cookie}});
  assert.equal(response.status,200);
  assert.equal(response.headers.get('cache-control'),'no-store');
  assert.equal(recorded?.actorId,user.id);
  assert.equal(recorded?.from,'2030-01-01T00:00:00.000Z');
});

test('availability is readable without authentication, validates input and forbids caching', async()=>{
  const ids=['00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000003'];
  const range=new URLSearchParams({businessId:ids[0],professionalId:ids[1],serviceId:ids[2],from:'2030-01-07T09:00:00.000Z',to:'2030-01-07T11:00:00.000Z'});
  const response=await fetch(base+path+'/availability?'+range);
  assert.equal(response.status,200);assert.equal(response.headers.get('cache-control'),'no-store');
  assert.deepEqual(await response.json(),{timezone:'Europe/Madrid',slots:[]});
  assert.equal(recorded?.businessId,ids[0]);assert.equal(recorded?.actorId,undefined);
});


test('availability rate limit is shared and uses socket IP, fails closed on storage errors', async()=>{
  rateMode='deny';
  let response=await fetch(base+path+'/availability?foo=bar',{headers:{'x-forwarded-for':'192.0.2.5'}});
  assert.equal(response.status,429);assert.equal(response.headers.get('retry-after'),'23');
  assert.deepEqual(await response.json(),{code:'rate_limited'});
  assert.notEqual(seenIp,'192.0.2.5');assert.ok(seenIp);
  rateMode='error';response=await fetch(base+path+'/availability');assert.equal(response.status,503);
  assert.deepEqual(await response.json(),{code:'unavailable'});
  rateMode='allow';
});

test('pilot cancel derives the customer from the session', async()=>{
  const id='00000000-0000-4000-8000-000000000009';
  const unauthorized=await fetch(base+path+'/'+id+'/cancel',{method:'POST',headers:{'content-type':'application/json',origin}});
  assert.equal(unauthorized.status,401);
  assert.deepEqual(await unauthorized.json(),{code:'unauthenticated'});
  const response=await fetch(base+path+'/'+id+'/cancel',{method:'POST',headers:{'content-type':'application/json',origin,cookie},body:JSON.stringify({actorId:'attacker'})});
  assert.equal(response.status,200);
  assert.equal(recorded?.actorId,user.id);
  assert.equal(recorded?.appointmentId,id);
});

test('pilot cancel returns not_found and not_cancellable with code and message', async()=>{
  const headers={'content-type':'application/json',origin,cookie};
  const missing=await fetch(base+path+'/00000000-0000-4000-8000-000000000404/cancel',{method:'POST',headers});
  assert.equal(missing.status,404);
  assert.deepEqual(await missing.json(),{code:'not_found',message:'Appointment not found'});
  const blocked=await fetch(base+path+'/00000000-0000-4000-8000-000000000409/cancel',{method:'POST',headers});
  assert.equal(blocked.status,409);
  assert.deepEqual(await blocked.json(),{code:'not_cancellable',message:'Appointment is not cancellable'});
});

test('pilot booking maps AppointmentError invalid to invalid_input',async()=>{
  const original=appointments.create;
  appointments.create=async()=>{throw new AppointmentError('invalid','bad start');};
  try {
    const response=await post(cookie,origin);
    assert.equal(response.status,400);
    assert.deepEqual(await response.json(),{code:'invalid_input'});
  } finally { appointments.create=original; }
});

test('unclassified appointment failures return internal_error without leaking details',async()=>{
  const original=appointments.create;
  appointments.create=async()=>{throw new Error('private db secret');};
  try {
    const response=await post(cookie,origin);
    assert.equal(response.status,500);
    const text=await response.text();
    assert.doesNotMatch(text,/private db secret|stack/i);
    assert.deepEqual(JSON.parse(text),{code:'internal_error'});
  } finally { appointments.create=original; }
});

test('availability is unavailable if a shared limiter is not configured',async()=>{
 const srv=createApp({store,allowedOrigin:origin,appointments}).listen(0,'127.0.0.1');
 await new Promise<void>((resolve,reject)=>{srv.once('listening',resolve);srv.once('error',reject)});
 try { const response=await fetch(`http://127.0.0.1:${(srv.address() as AddressInfo).port}${path}/availability`);assert.equal(response.status,503);assert.deepEqual(await response.json(),{code:'unavailable'}); }
 finally {await new Promise<void>((resolve,reject)=>srv.close(e=>e?reject(e):resolve()));}
});
