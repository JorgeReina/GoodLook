import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import type { AddressInfo } from 'node:net';
import { createPool, type RowDataPacket } from 'mysql2/promise';
import { createApp } from '../../src/app.js';
import { MysqlAuthStore } from '../../src/auth/mysql-store.js';
import { AuthRateLimiter, MysqlRateLimitStore } from '../../src/auth/rate-limit.js';
import { createAppointment, createBooking, listProfessionalAgenda } from '../../src/appointments/service.js';
import { publicCatalogRoutes } from '../../src/catalog/public.js';
import { loadMigrations, verifyServerDialect, migrationDialect } from '../../db/migrate-lib.mjs';

import { verifyProductSchemaUpgrade } from './product-schema.js';
import { concurrentAt, verifyBookingIntegrity } from './booking-integrity.js';
import { verifyManagementRaces } from './management-races.js';
import { verifyAgendaAndInvitations } from './agenda-invitations.js';
import { resetQa, seedQa } from '../../db/qa-seed.mjs';
import { hashPassword, QA_LOGIN_EMAILS, QA_PROTECTED_EMAIL, QA_USERS } from '../../db/qa-seed-lib.mjs';
import { ManagementService } from '../../src/product/management-service.js';
import { MysqlManagementStore } from '../../src/product/management-store.js';

// Hardcoded loopback-only ephemeral database; hostname is checked against the
// container created by the wrapper before any schema or fixture is written.
if (process.env.GOODLOOK_RUN_MYSQL_TESTS !== '1' || !/^[a-f0-9]{64}$/.test(process.env.GOODLOOK_TEST_CONTAINER_ID ?? '')) {
  throw new Error('Use scripts/test-mysql-integration.sh; explicit isolated Docker container required');
}
const expectedContainer = process.env.GOODLOOK_TEST_CONTAINER_ID!;
const pool = createPool({ host:'127.0.0.1', port:33317, user:'goodlook_test', password:'local_test_only_password', database:'goodlook_disposable_test', timezone:'Z', connectionLimit:5, multipleStatements:true });
type R = RowDataPacket & Record<string, unknown>;

test('isolated database: migrations, identity, tenant checks and racing bookings', {timeout:120_000}, async t => {
  let server: ReturnType<ReturnType<typeof createApp>['listen']> | undefined;
  try {
    const [identity] = await pool.query<R[]>('SELECT @@hostname AS host, DATABASE() AS db, VERSION() AS version');
    assert.equal(identity[0].host, expectedContainer.slice(0,12), 'unexpected server; refusing to write');
    assert.equal(identity[0].db, 'goodlook_disposable_test');
    const [existing] = await pool.query<R[]>("SELECT table_name FROM information_schema.tables WHERE table_schema = DATABASE()");
    assert.equal(existing.length, 0, 'database must be empty; refusing to write');
    const dialect = migrationDialect(process.env);
    t.diagnostic(String(identity[0].version));
    const conn = await pool.getConnection();
    try {
      await verifyServerDialect(conn, dialect);
      const dir = dialect === 'mariadb' ? 'migrations-mariadb' : 'migrations';
      const migrations = await loadMigrations(fileURLToPath(new URL(`../../db/${dir}/`, import.meta.url)));
      await verifyProductSchemaUpgrade(conn, migrations);
    } finally { conn.release(); }

    const realLimiter = new AuthRateLimiter(new MysqlRateLimitStore(pool), 'b'.repeat(64));
    const attempts = await Promise.all(Array.from({length:12}, () => realLimiter.check('192.0.2.44', 'ratelimit@example.test')));
    assert.equal(attempts.filter(result => result.allowed).length, 10);
    assert.equal(attempts.filter(result => !result.allowed).length, 2);
    const [beforeBuckets] = await pool.query<R[]>('SELECT COUNT(*) AS n FROM auth_rate_limits');
    for (let index = 0; index < 110; index++) {
      const result = await realLimiter.check('192.0.2.45', `unique${index}@example.test`);
      assert.equal(result.allowed, index < 100);
    }
    const [afterBuckets] = await pool.query<R[]>('SELECT COUNT(*) AS n FROM auth_rate_limits');
    // The blocked socket creates no further identity rows after the IP cap.
    assert.equal(Number(afterBuckets[0].n) - Number(beforeBuckets[0].n), 101);

    const store = new MysqlAuthStore(pool);
    const origin = 'https://app.example.test';
    server = createApp({
      store, allowedOrigin:origin, authLimiter:new AuthRateLimiter(new MysqlRateLimitStore(pool),'a'.repeat(64)),
      publicCatalog:publicCatalogRoutes(pool),
      management:new ManagementService(new MysqlManagementStore(pool,'a'.repeat(64))),
      appointments:{
        book:input=>createBooking(pool,input),
        create:input=>createAppointment(pool,input),
        agenda:input=>listProfessionalAgenda(pool,input),
      },
    }).listen(0, '127.0.0.1');
    await new Promise<void>((resolve, reject) => { server!.once('listening',resolve); server!.once('error',reject); });
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const post = (path:string, body:unknown, cookie?:string) => fetch(base + path, { method:'POST', headers:{'content-type':'application/json',origin,...(cookie?{cookie}:{})}, body:JSON.stringify(body) });
    const registered = await post('/api/auth/register',{email:'one@example.test',password:'test password only',displayName:'Cliente'});
    assert.equal(registered.status,201);
    const registeredData = await registered.json() as {id:string; passwordHash?:string};
    assert.equal(registeredData.passwordHash,undefined);
    const login = await post('/api/auth/login',{email:'one@example.test',password:'test password only'});
    assert.equal(login.status,200);
    const cookie = login.headers.get('set-cookie')?.split(';')[0];
    assert.ok(cookie);
    assert.equal((await fetch(base+'/api/auth/me',{headers:{cookie}})).status,200);
    assert.equal((await post('/api/auth/logout',{},cookie)).status,204);
    assert.equal((await fetch(base+'/api/auth/me',{headers:{cookie}})).status,401);

    const business=randomUUID(), otherBusiness=randomUUID(), professional=randomUUID(), staffUser=randomUUID(), service=randomUUID(), otherService=randomUUID(), owner=randomUUID(), attacker=randomUUID();
    await pool.execute('INSERT INTO users(id,email,password_hash,display_name) VALUES (?,?,?,?),(?,?,?,?)',[owner,'owner@example.test','dummy','Owner',attacker,'attacker@example.test','dummy','Other']);
    await pool.execute('INSERT INTO businesses(id,name,timezone) VALUES (?,?,?),(?,?,?)',[business,'One','UTC',otherBusiness,'Two','UTC']);
    await pool.execute("INSERT INTO memberships(business_id,user_id,role,status) VALUES (?,?,'owner','active'),(?,?,'owner','active')",[business,owner,otherBusiness,attacker]);
    await pool.execute('INSERT INTO users(id,email,password_hash,display_name) VALUES (?,?,?,?)',[staffUser,'staff@example.test','disabled','Pro']);
    await pool.execute("INSERT INTO memberships(business_id,user_id,role) VALUES (?,?,'professional')",[business,staffUser]);
    await pool.execute('INSERT INTO professionals(id,business_id,user_id,display_name) VALUES (?,?,?,?)',[professional,business,staffUser,'Pro']);
    await pool.execute('INSERT INTO services(id,business_id,name,duration_minutes,price_cents,currency) VALUES (?,?,?,30,1500,?),(?,?,?,30,1500,?)',[service,business,'Cut','EUR',otherService,otherBusiness,'Other','EUR']);
    await assert.rejects(pool.execute('INSERT INTO professional_services(business_id,professional_id,service_id) VALUES (?,?,?)',[business,professional,otherService]));
    await pool.execute('INSERT INTO professional_services(business_id,professional_id,service_id) VALUES (?,?,?)',[business,professional,service]);
    for (let day=1; day<=7;day++) await pool.execute('INSERT INTO working_hours(id,business_id,professional_id,weekday,start_time,end_time) VALUES (?,?,?,?,?,?)',[randomUUID(),business,professional,day,'00:00:00','24:00:00']);
    const day = new Date(Date.now()+2*86400000); day.setUTCHours(12,0,0,0);
    const startAt=day.toISOString();
    const booking={actorId:registeredData.id,businessId:business,professionalId:professional,serviceId:service,startAt};
    await assert.rejects(createAppointment(pool,booking), /unavailable/i);
    await pool.execute('UPDATE businesses SET is_public=1 WHERE id=?',[business]);
    const target=concurrentAt(pool,'SELECT id FROM businesses');
    const outcomes=await Promise.allSettled([createAppointment(target,booking),createAppointment(target,booking)]);
    assert.equal(outcomes.filter(x=>x.status==='fulfilled').length,1);
    assert.equal(outcomes.filter(x=>x.status==='rejected').length,1);
    const [count]=await pool.execute<R[]>('SELECT COUNT(*) AS n FROM appointments WHERE professional_id=?',[professional]);
    assert.equal(count[0].n,1);
    const from=new Date(day.getTime()-86400000).toISOString(), to=new Date(day.getTime()+86400000).toISOString();
    assert.equal((await listProfessionalAgenda(target,{actorId:owner,businessId:business,professionalId:professional,from,to})).length,1);
    assert.equal((await listProfessionalAgenda(target,{actorId:staffUser,businessId:business,professionalId:professional,from,to})).length,1);
    await assert.rejects(listProfessionalAgenda(target,{actorId:attacker,businessId:business,professionalId:professional,from,to}), /Forbidden/);

    await t.test('public catalog and authenticated booking HTTP contracts',async()=>{
      const listed = await fetch(base+'/api/catalog/businesses');
      assert.match(listed.headers.get('cache-control')??'',/s-maxage/);
      assert.match(listed.headers.get('cache-control')??'',/stale-while-revalidate/);
      assert.doesNotMatch(listed.headers.get('cache-control')??'',/no-store/);
      assert.equal(listed.headers.get('x-has-more'),'false');
      assert.equal(listed.headers.get('link'),null);
      const publicBusinesses = await listed.json() as {id:string;name:string}[];
      assert.deepEqual(publicBusinesses.find(item=>item.id===business),{id:business,name:'One',sector:null,address:null,timezone:'UTC'});
      assert.ok(publicBusinesses.some(item=>item.name==='Existing public business'));
      assert.ok(publicBusinesses.every(item=>item.id!==otherBusiness));
      const byId = await fetch(base+`/api/catalog/businesses/${business}`);
      assert.equal(byId.status,200);
      assert.match(byId.headers.get('cache-control')??'',/s-maxage/);
      assert.deepEqual(await byId.json(),{id:business,name:'One',sector:null,address:null,timezone:'UTC'});
      const unpublished = await fetch(base+`/api/catalog/businesses/${otherBusiness}`);
      assert.equal(unpublished.status,404);
      assert.deepEqual(await unpublished.json(),{code:'not_found'});
      assert.equal(unpublished.headers.get('cache-control'),'no-store');
      const missing = await fetch(base+'/api/catalog/businesses/ffffffff-ffff-4fff-8fff-ffffffffffff');
      assert.equal(missing.status,404);
      assert.deepEqual(await missing.json(),{code:'not_found'});
      const badId = await fetch(base+'/api/catalog/businesses/not-a-uuid');
      assert.equal(badId.status,400);
      assert.deepEqual(await badId.json(),{code:'invalid_input'});
      assert.equal(badId.headers.get('cache-control'),'no-store');
      const hidden = await fetch(base+`/api/catalog/businesses/${otherBusiness}/services`);
      assert.equal(hidden.status,404);
      assert.deepEqual(await hidden.json(),{code:'not_found'});
      const invalidPage = await fetch(base+'/api/catalog/businesses?limit=0');
      assert.equal(invalidPage.status,400);
      assert.deepEqual(await invalidPage.json(),{code:'invalid_input'});
      const services = await fetch(base+`/api/catalog/businesses/${business}/services`);
      assert.match(services.headers.get('cache-control')??'',/s-maxage/);
      assert.deepEqual(await services.json(),[{id:service,businessId:business,name:'Cut',description:null,durationMinutes:30,priceCents:1500,currency:'EUR',active:true}]);
      const staff = await fetch(base+`/api/catalog/businesses/${business}/professionals?serviceId=${service}`);
      assert.match(staff.headers.get('cache-control')??'',/s-maxage/);
      assert.deepEqual(await staff.json(),[{id:professional,displayName:'Pro',active:true,linked:true,serviceIds:[service]}]);
      const upperCaseServices = await fetch(base+`/api/catalog/businesses/${business.toUpperCase()}/services`);
      assert.equal(upperCaseServices.status,200);
      const upperCaseFilter = await fetch(base+`/api/catalog/businesses/${business.toUpperCase()}/professionals?serviceId=${service.toUpperCase()}`);
      assert.deepEqual(await upperCaseFilter.json(),[{id:professional,displayName:'Pro',active:true,linked:true,serviceIds:[service]}]);

      const loginAgain = await post('/api/auth/login',{email:'one@example.test',password:'test password only'});
      const session = loginAgain.headers.get('set-cookie')?.split(';')[0];
      assert.ok(session);
      const key = randomUUID();
      const request = {
        ...booking, actorId:attacker,
        startAt:new Date(day.getTime()-3600_000).toISOString(),
        quote:{priceCents:1500,currency:'EUR',durationMinutes:30},
      };
      const book = (body:unknown, sessionCookie?:string,requestKey=key) => fetch(base+'/api/bookings',{
        method:'POST', headers:{'content-type':'application/json',origin,'Idempotency-Key':requestKey,...(sessionCookie?{cookie:sessionCookie}:{})},
        body:JSON.stringify(body),
      });
      const anonymous = await book(request);
      assert.equal(anonymous.status,401);
      assert.deepEqual(await anonymous.json(),{code:'unauthenticated'});
      const created = await book(request,session);
      assert.equal(created.status,201);
      assert.equal(created.headers.get('cache-control'),'no-store');
      const appointment = await created.json() as {customerUserId:string};
      assert.equal(appointment.customerUserId,registeredData.id);
      const replayed = await book({
        ...request, businessId:business.toUpperCase(), professionalId:professional.toUpperCase(),
        serviceId:service.toUpperCase(), notes:null,
      },session,key.toUpperCase());
      assert.equal(replayed.status,200);
      assert.deepEqual(await replayed.json(),appointment);
      const conflict = await book({...request,notes:'different'},session);
      assert.equal(conflict.status,409);
      assert.deepEqual(await conflict.json(),{code:'idempotency_conflict'});
      const invalid = await book({...request,startAt:request.startAt.replace('.000Z','Z')},session);
      assert.equal(invalid.status,400);
      assert.deepEqual(await invalid.json(),{code:'invalid_input'});
    });
    await t.test('cross-location, idempotency and concurrent availability changes',()=>verifyBookingIntegrity(pool,booking,otherBusiness,otherService,staffUser));
    await t.test('HTTP management and booking races preserve confirmed appointments',()=>verifyManagementRaces(pool,store,base,origin,booking,owner));
    await t.test('agenda roles and concurrent invitation acceptance',()=>verifyAgendaAndInvitations(pool));
    await t.test('QA seed is idempotent and reset keeps jorge.admin and Negocio Preview', {timeout:60_000}, async () => {
      const previewBusinessId = '81522000-0000-4000-8000-000000000002';
      await pool.execute(
        'INSERT INTO businesses (id, name, timezone, is_public) VALUES (?, ?, ?, 1) ON DUPLICATE KEY UPDATE name = VALUES(name)',
        [previewBusinessId, 'Negocio Preview', 'Europe/Madrid'],
      );
      await pool.execute(
        'INSERT INTO users (id, email, password_hash, display_name) VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE password_hash = VALUES(password_hash), display_name = VALUES(display_name)',
        [QA_USERS[0].id, QA_PROTECTED_EMAIL, 'keep-jorge-hash', 'Jorge locked'],
      );
      const hashes = new Map();
      for (const email of QA_LOGIN_EMAILS) hashes.set(email, await hashPassword('integration-qa-password'));
      const conn = await pool.getConnection();
      const counts = async () => {
        const [rows] = await pool.query<R[]>(`SELECT
          (SELECT COUNT(*) FROM users WHERE email LIKE '%@goodlook.test') AS users,
          (SELECT COUNT(*) FROM businesses WHERE id LIKE '81522aa0%' OR id = ?) AS seeded_businesses,
          (SELECT COUNT(*) FROM memberships WHERE business_id LIKE '81522aa0%') AS memberships`, [previewBusinessId]);
        return { users: Number(rows[0].users), businesses: Number(rows[0].seeded_businesses), memberships: Number(rows[0].memberships) };
      };
      const jorge = async () => {
        const [rows] = await pool.execute<R[]>('SELECT password_hash AS passwordHash, display_name AS displayName FROM users WHERE email = ?', [QA_PROTECTED_EMAIL]);
        return rows[0];
      };
      try {
        await conn.query("SET time_zone = '+00:00'");
        await conn.beginTransaction();
        await seedQa(conn, hashes);
        await conn.commit();
        const first = await counts();
        await conn.beginTransaction();
        await seedQa(conn, hashes);
        await conn.commit();
        assert.deepEqual(await counts(), first);
        assert.equal((await jorge()).passwordHash, 'keep-jorge-hash');
        assert.equal((await jorge()).displayName, 'Jorge locked');
        await pool.execute('UPDATE users SET display_name = ? WHERE email = ?', ['mutated', 'owner.a@goodlook.test']);
        await conn.beginTransaction();
        await resetQa(conn);
        await seedQa(conn, hashes);
        await conn.commit();
        assert.equal((await jorge()).passwordHash, 'keep-jorge-hash');
        assert.equal((await jorge()).displayName, 'Jorge locked');
        const [preview] = await pool.execute<R[]>('SELECT name FROM businesses WHERE id = ?', [previewBusinessId]);
        assert.equal(preview[0].name, 'Negocio Preview');
        const [owner] = await pool.execute<R[]>('SELECT display_name AS displayName FROM users WHERE email = ?', ['owner.a@goodlook.test']);
        assert.equal(owner[0].displayName, 'Responsable QA A');
        assert.deepEqual(await counts(), first);
      } catch (error) {
        await conn.rollback().catch(() => {});
        throw error;
      } finally {
        conn.release();
      }
    });
  } finally {
    if (server) await new Promise<void>((resolve,reject)=>server!.close(e=>e?reject(e):resolve()));
    await pool.end();
  }
});
