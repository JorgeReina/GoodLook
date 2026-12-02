import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AppointmentError, cancelAppointment, createAppointment, listProfessionalAgenda, type AppointmentPool, type SqlConnection } from '../src/appointments/service.js';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
class Connection implements SqlConnection {
  calls: {sql: string; params: readonly unknown[]}[] = [];
  committed = 0; rolledBack = 0; released = 0; begun = 0;
  conflict = false; membership: string | null = 'admin'; professionalUserId = id(3); duration = 30; hours = true; active = true; publicBusiness = true;
  async beginTransaction() { this.begun++; }
  async commit() { this.committed++; }
  async rollback() { this.rolledBack++; }
  release() { this.released++; }
  async query(sql: string, params: readonly unknown[] = []): Promise<[unknown, unknown]> {
    this.calls.push({ sql, params });
    if (sql.includes('FROM professionals p') && sql.includes('FOR UPDATE')) return [[{ user_id: this.professionalUserId, active: this.active }], []];
    if (sql.includes('FROM services s')) return [[...(this.publicBusiness ? [{ duration_minutes: this.duration, price_cents: 1500, currency: 'EUR', timezone: 'Europe/Madrid' }] : [])], []];
    if (sql.includes('FROM professional_closures')) return [[],[]];
    if (sql.includes('FROM working_hours')) return [[...(this.hours ? [{ start_seconds: 9 * 3600, end_seconds: 18 * 3600 }] : [])], []];
    if (sql.includes('FROM appointments') && sql.includes('FOR UPDATE')) return [[...(this.conflict ? [{ id: id(8) }] : [])], []];
    if (sql.includes('FROM memberships')) return [[...(this.membership ? [{ role: this.membership }] : [])], []];
    if (sql.includes('FROM professionals') && !sql.includes('FOR UPDATE')) return [[{ user_id: this.professionalUserId }], []];
    if (sql.includes('FROM appointments')) return [[{ id: id(8), service_id: id(4), customer_user_id: id(3), start_at: '2030-01-07 10:00:00.000', end_at: '2030-01-07 10:30:00.000', status: 'booked', notes: null }], []];
    return [{ affectedRows: 1 }, []];
  }
}
const pool = (db: Connection): AppointmentPool => ({getConnection: async () => db});
const details = { businessId:id(1), professionalId:id(2), serviceId:id(4), actorId:id(3), startAt:'2030-01-07T10:00:00.000Z', notes:'Prueba' };
const clock = () => Date.parse('2030-01-01T00:00:00.000Z');

test('creates own booking using server-side service duration and price inside transaction', async () => {
  const db = new Connection();
  const result = await createAppointment(pool(db), details, { now: clock, createId: () => id(5) });
  assert.equal(result.id, id(5)); assert.equal(result.customerUserId, details.actorId);
  assert.equal(result.endAt, '2030-01-07T10:30:00.000Z'); assert.equal(result.priceCents, 1500);
  assert.equal(db.committed, 1); assert.equal(db.rolledBack, 0); assert.equal(db.released, 1);
  const lock = db.calls.findIndex(c => c.sql.includes('FROM professionals p') && c.sql.includes('FOR UPDATE'));
  const overlaps = db.calls.findIndex(c => c.sql.includes('FROM appointments') && c.sql.includes('FOR UPDATE'));
  const insert = db.calls.findIndex(c => c.sql.includes('INSERT INTO appointments'));
  assert.ok(lock >= 0 && lock < overlaps && overlaps < insert);
  assert.deepEqual(db.calls[overlaps].params.slice(0, 2),[details.professionalId,db.professionalUserId]);
  assert.match(db.calls[overlaps].sql, /status IN \('booked','completed','no_show'\)/);
  assert.equal(db.calls.some(c => /COUNT\s*\(/i.test(c.sql) && c.sql.includes('customer_user_id')), false);
});

test('overlap, unavailable professional or outside hours rolls back without insert', async () => {
  for (const change of [(db:Connection)=>db.conflict=true, (db:Connection)=>db.active=false, (db:Connection)=>db.hours=false]) {
    const db = new Connection(); change(db);
    await assert.rejects(createAppointment(pool(db), details, {now:clock}), /unavailable|conflict/i);
    assert.equal(db.committed, 0); assert.equal(db.rolledBack, 1); assert.equal(db.released, 1);
    assert.equal(db.calls.some(c => c.sql.includes('INSERT INTO appointments')), false);
  }
});

test('rejects invalid dates, past dates, and notes longer than 500 before database access', async () => {
  for (const change of [{startAt:'2030-01-07T10:00:00'}, {startAt:'2020-01-01T00:00:00.000Z'}, {notes:'x'.repeat(501)}]) {
    const db = new Connection();
    await assert.rejects(createAppointment(pool(db), {...details, ...change}, {now:clock}));
    assert.equal(db.calls.length, 0);
  }
});

test('rejects booking starts that are not aligned to the 15-minute UTC grid before database access', async () => {
  const invalid = (error: unknown) => error instanceof AppointmentError && error.code === 'invalid';
  for (const startAt of ['2030-01-07T10:07:00.000Z', '2030-01-07T10:00:01.000Z', '2030-01-07T10:00:00.001Z']) {
    const db = new Connection();
    await assert.rejects(createAppointment(pool(db), {...details, startAt}, {now:clock}), invalid);
    assert.equal(db.calls.length, 0);
    assert.equal(db.calls.some(c => c.sql.includes('INSERT INTO appointments')), false);
  }
});

test('accepts a booking start aligned to a 15-minute UTC boundary', async () => {
  const db = new Connection();
  const result = await createAppointment(pool(db), {...details, startAt:'2030-01-07T10:15:00.000Z'}, {now:clock, createId: () => id(5)});
  assert.equal(result.startAt, '2030-01-07T10:15:00.000Z');
  assert.equal(result.endAt, '2030-01-07T10:45:00.000Z');
  assert.equal(db.committed, 1);
});

test('agenda permits owner, admin, or the assigned professional only within same business', async () => {
  for (const role of ['owner','admin','professional']) {
    const db = new Connection(); db.membership=role;
    await listProfessionalAgenda(pool(db), { actorId: id(3), businessId: id(1), professionalId: id(2), from:'2030-01-07T00:00:00.000Z', to:'2030-01-14T00:00:00.000Z' });
    const membership = db.calls.find(c => c.sql.includes('FROM memberships'))!;
    assert.deepEqual(membership.params, [id(1), id(3)]);
    const agenda = db.calls.find(c => c.sql.includes('FROM appointments'))!;
    assert.deepEqual(agenda.params.slice(0,2), [id(1), id(2)]);
    assert.equal(db.released, 1);
  }
  for (const role of [null,'professional']) {
    const db = new Connection(); db.membership=role; db.professionalUserId=id(9);
    await assert.rejects(listProfessionalAgenda(pool(db), {actorId:id(3), businessId:id(1), professionalId:id(2), from:'2030-01-07T00:00:00.000Z',to:'2030-01-14T00:00:00.000Z'}), /forbidden/i);
    assert.equal(db.calls.some(c => c.sql.includes('FROM appointments')), false);
  }
});

test('database failure during insert rolls back and releases connection', async () => {
  const db = new Connection();
  const query = db.query.bind(db);
  db.query = async (sql, params) => { if (sql.includes('INSERT INTO appointments')) throw new Error('database failed'); return query(sql, params); };
  await assert.rejects(createAppointment(pool(db), details, {now:clock}), /database failed/);
  assert.equal(db.committed, 0); assert.equal(db.rolledBack, 1); assert.equal(db.released, 1);
});

test('refuses a booking spanning a daylight-saving offset change', async () => {
  const db = new Connection(); db.duration = 120;
  await assert.rejects(createAppointment(pool(db), {...details,startAt:'2030-03-31T00:30:00.000Z'}, {now:clock}), /unavailable/i);
  assert.equal(db.committed, 0); assert.equal(db.rolledBack, 1);
  assert.equal(db.calls.some(c => c.sql.includes('INSERT INTO appointments')), false);
});

test('allows a booking ending exactly at midnight when the schedule ends at 24:00', async () => {
  const db = new Connection();
  const query = db.query.bind(db);
  db.query = async (sql, params) => sql.includes('FROM working_hours') ? [[{start_seconds: 21 * 3600, end_seconds: 24 * 3600}], []] : query(sql, params);
  const result = await createAppointment(pool(db), {...details, startAt:'2030-01-07T22:30:00.000Z'}, {now:clock});
  assert.equal(result.endAt, '2030-01-07T23:00:00.000Z');
  assert.equal(db.committed, 1);
});

test('rejects midnight booking if working hours close earlier and rejects crossing midnight', async () => {
  const db = new Connection();
  const query = db.query.bind(db);
  db.query = async (sql, params) => sql.includes('FROM working_hours') ? [[{start_seconds: 21 * 3600, end_seconds: 23 * 3600 + 59 * 60}], []] : query(sql, params);
  await assert.rejects(createAppointment(pool(db), {...details, startAt:'2030-01-07T22:30:00.000Z'}, {now:clock}), /unavailable/i);
  assert.equal(db.rolledBack, 1);
  const cross = new Connection();
  await assert.rejects(createAppointment(pool(cross), {...details, startAt:'2030-01-07T22:45:00.000Z'}, {now:clock}), /unavailable/i);
});

test('customer appointment list scopes query to authenticated actor, interval and bounded output', async () => {
  const {listCustomerAppointments} = await import('../src/appointments/service.js');
  const db = new Connection();
  const from = '2030-01-01T00:00:00.000Z', to = '2030-02-01T00:00:00.000Z';
  const query = db.query.bind(db);
  db.query = async (sql, params) => {
    if (sql.includes('FROM appointments')) {
      db.calls.push({sql,params:params ?? []});
      return [[{id:id(8),business_id:id(1),professional_id:id(2),service_id:id(4),start_at:'2030-01-07 10:00:00.000',end_at:'2030-01-07 10:30:00.000',status:'booked',price_cents:1500,currency:'EUR'}], []];
    }
    return query(sql, params);
  };
  const result = await listCustomerAppointments(pool(db), {actorId:id(3),from,to}, {now: clock});
  const call=db.calls.find(c=>c.sql.includes('FROM appointments'))!;
  assert.match(call.sql,/customer_user_id\s*=\s*\?/i);
  assert.match(call.sql,/status = 'cancelled' OR \(status <> 'completed' AND end_at >= \?\)/);
  assert.match(call.sql,/LIMIT\s+100/i);
  assert.deepEqual(call.params,[id(3),'2030-01-01 00:00:00.000','2030-02-01 00:00:00.000','2030-01-01 00:00:00.000']);
  assert.equal(result[0].startAt,'2030-01-07T10:00:00.000Z');
  assert.equal(result[0].priceCents,1500);
  assert.equal(db.released,1);
});

test('customer appointment list omits past booked rows that read as completed', async () => {
  const {listCustomerAppointments} = await import('../src/appointments/service.js');
  const db = new Connection();
  const from = '2030-01-01T00:00:00.000Z', to = '2030-02-01T00:00:00.000Z';
  const query = db.query.bind(db);
  db.query = async (sql, params) => {
    if (sql.includes('FROM appointments')) {
      db.calls.push({sql,params:params ?? []});
      return [[{id:id(8),business_id:id(1),professional_id:id(2),service_id:id(4),start_at:'2030-01-07 10:00:00.000',end_at:'2030-01-07 10:30:00.000',status:'booked',price_cents:1500,currency:'EUR'}], []];
    }
    return query(sql, params);
  };
  const result = await listCustomerAppointments(pool(db), {actorId:id(3),from,to}, {now: () => Date.parse('2030-01-07T11:00:00.000Z')});
  assert.deepEqual(result, []);
});

test('professional agenda still returns a past booked row as completed', async () => {
  const db = new Connection();
  const query = db.query.bind(db);
  db.query = async (sql, params) => {
    if (sql.includes('FROM appointments')) {
      db.calls.push({sql, params: params ?? []});
      return [[{id:id(8),service_id:id(4),customer_user_id:id(3),start_at:'2030-01-07 10:00:00.000',end_at:'2030-01-07 10:30:00.000',status:'booked',notes:null}], []];
    }
    return query(sql, params);
  };
  const result = await listProfessionalAgenda(pool(db), {
    actorId: id(3), businessId: id(1), professionalId: id(2),
    from:'2030-01-07T00:00:00.000Z', to:'2030-01-14T00:00:00.000Z',
  }, {now: () => Date.parse('2030-01-07T11:00:00.000Z')});
  assert.deepEqual(result, [{
    id: id(8), serviceId: id(4), customerUserId: id(3),
    startAt: '2030-01-07T10:00:00.000Z', endAt: '2030-01-07T10:30:00.000Z',
    status: 'completed', notes: null,
  }]);
  assert.equal('service_id' in result[0], false);
  assert.equal('customer_user_id' in result[0], false);
  assert.equal('start_at' in result[0], false);
  assert.equal('end_at' in result[0], false);
});

test('customer can cancel a future booked appointment and the update uses the occupancy lock order', async () => {
  const db = new Connection();
  const row = {id:id(8),business_id:id(1),professional_id:id(2),service_id:id(4),start_at:'2030-01-07 10:00:00.000',end_at:'2030-01-07 10:30:00.000',status:'booked',price_cents:1500,currency:'EUR'};
  const query = db.query.bind(db);
  db.query = async (sql, params) => {
    db.calls.push({sql, params: params ?? []});
    if (sql.includes('FROM appointments')) return [[row], []];
    if (sql.includes('UPDATE appointments')) return [{affectedRows:1}, []];
    return query(sql, params);
  };
  const result = await cancelAppointment(pool(db), {actorId:id(3), appointmentId:id(8)}, {now: clock});
  assert.equal(result.status, 'cancelled');
  const business = db.calls.findIndex(c => c.sql.includes('FROM businesses') && c.sql.includes('FOR UPDATE'));
  const update = db.calls.findIndex(c => c.sql.includes("UPDATE appointments SET status='cancelled'"));
  assert.ok(business >= 0 && business < update);
  assert.equal(db.committed, 1);
});

test('cancelling a completed or foreign appointment does not update the row', async () => {
  const past = new Connection();
  const pastRow = {id:id(8),business_id:id(1),professional_id:id(2),service_id:id(4),start_at:'2030-01-07 10:00:00.000',end_at:'2030-01-07 10:30:00.000',status:'booked',price_cents:1500,currency:'EUR'};
  const query = past.query.bind(past);
  past.query = async (sql, params) => {
    past.calls.push({sql, params: params ?? []});
    if (sql.includes('FROM appointments')) return [[pastRow], []];
    return query(sql, params);
  };
  await assert.rejects(
    cancelAppointment(pool(past), {actorId:id(3), appointmentId:id(8)}, {now: () => Date.parse('2030-01-07T11:00:00.000Z')}),
    (error: unknown) => error instanceof AppointmentError && error.code === 'not_cancellable',
  );
  assert.equal(past.calls.some(c => c.sql.includes('UPDATE appointments')), false);
  const already = new Connection();
  const cancelledRow = {...pastRow, status: 'cancelled'};
  already.query = async (sql, params = []) => {
    already.calls.push({sql, params});
    if (sql.includes('FROM appointments')) return [[cancelledRow], []];
    return [{affectedRows: 1}, []];
  };
  await assert.rejects(
    cancelAppointment(pool(already), {actorId:id(3), appointmentId:id(8)}, {now: clock}),
    (error: unknown) => error instanceof AppointmentError && error.code === 'not_cancellable',
  );
  const missing = new Connection();
  const original = missing.query.bind(missing);
  missing.query = async (sql, params) => {
    if (sql.includes('FROM appointments')) {
      missing.calls.push({sql, params: params ?? []});
      return [[], []];
    }
    return original(sql, params);
  };
  await assert.rejects(
    cancelAppointment(pool(missing), {actorId:id(3), appointmentId:id(8)}, {now: clock}),
    (error: unknown) => error instanceof AppointmentError && error.code === 'not_found',
  );
  assert.equal(missing.calls.some(c => c.sql.includes('UPDATE appointments')), false);
});

test('customer appointment list rejects invalid or excessive ranges before database access', async () => {
  const {listCustomerAppointments} = await import('../src/appointments/service.js');
  const db=new Connection();
  for (const values of [
    {actorId:'bad',from:'2030-01-01T00:00:00.000Z',to:'2030-01-02T00:00:00.000Z'},
    {actorId:id(3),from:'2030-01-01T00:00:00.000Z',to:'2030-03-01T00:00:00.000Z'},
    {actorId:id(3),from:'2030-01-01T00:00:00',to:'2030-01-02T00:00:00.000Z'},
  ]) await assert.rejects(listCustomerAppointments(pool(db),values),/invalid/i);
  assert.equal(db.calls.length,0);
});

test('appointment service only queries publicly visible businesses',async()=>{const db=new Connection();db.publicBusiness=false;await assert.rejects(createAppointment(pool(db),details,{now:clock}),/unavailable/i);const query=db.calls.find(c=>c.sql.includes('FROM services s'));assert.match(query!.sql,/b\.is_public\s*=\s*(?:TRUE|1)/i);assert.equal(db.calls.some(c=>c.sql.includes('INSERT INTO appointments')),false);});
