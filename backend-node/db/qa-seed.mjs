import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  AGENDA_51_PROFESSIONAL_ID,
  AGENDA_A_PROFESSIONAL_ID,
  AGENDA_B_PROFESSIONAL_ID,
  BUSINESS_QA_51_ID,
  EMPTY_BUSINESS_ID,
  NUMBERED_BUSINESS_IDS,
  PROFESSIONAL_A2_INVITE_ID,
  PROFESSIONAL_A_INVITE_ID,
  QA_AGENDA_USERS,
  QA_BUSINESS_IDS,
  QA_PROTECTED_EMAIL,
  QA_RESET_EMAILS,
  QA_RESET_USER_IDS,
  QA_USERS,
  SERVICE_51_ID,
  SERVICE_A_ID,
  SERVICE_B_ID,
  STUDIO_A_ID,
  STUDIO_B_ID,
  assertQaSeedAllowed,
  hashPassword,
  maskSecrets,
  maskValue,
  mysqlConfig,
  parseQaSeedPasswords,
  qaId,
  userOnDuplicateUpdate,
  wantsReset,
} from './qa-seed-lib.mjs';

function fail(message) {
  console.error(message);
  process.exitCode = 1;
}

function placeholders(count) {
  return Array(count).fill('?').join(', ');
}

function numberedBusinessName(index) {
  return 'Negocio QA ' + String(index + 1).padStart(2, '0');
}

export async function resetQa(connection) {
  const [found] = await connection.execute(
    `SELECT id FROM users WHERE email IN (${placeholders(QA_RESET_EMAILS.length)}) AND email <> ?`,
    [...QA_RESET_EMAILS, QA_PROTECTED_EMAIL],
  );
  const protectedId = QA_USERS[0].id;
  const userIds = [...new Set([...QA_RESET_USER_IDS, ...found.map(row => row.id)])].filter(id => id !== protectedId);
  if (!userIds.length) return;
  const userPh = placeholders(userIds.length);
  const bizPh = placeholders(QA_BUSINESS_IDS.length);
  const userAndBiz = [...userIds, ...userIds, ...QA_BUSINESS_IDS];
  await connection.execute(
    `DELETE ar FROM appointment_requests ar
      LEFT JOIN appointments a ON a.id = ar.appointment_id
     WHERE ar.customer_user_id IN (${userPh})
        OR a.customer_user_id IN (${userPh})
        OR a.business_id IN (${bizPh})`,
    userAndBiz,
  );
  await connection.execute(
    `DELETE FROM appointments WHERE customer_user_id IN (${userPh}) OR business_id IN (${bizPh})`,
    [...userIds, ...QA_BUSINESS_IDS],
  );
  await connection.execute(
    `DELETE FROM professional_invitations WHERE created_by IN (${userPh}) OR business_id IN (${bizPh})`,
    [...userIds, ...QA_BUSINESS_IDS],
  );
  await connection.execute(
    `DELETE FROM professional_closures WHERE business_id IN (${bizPh})`,
    QA_BUSINESS_IDS,
  );
  await connection.execute(`UPDATE professionals SET user_id = NULL WHERE user_id IN (${userPh})`, userIds);
  await connection.execute(`DELETE FROM memberships WHERE user_id IN (${userPh})`, userIds);
  await connection.execute(`DELETE FROM auth_sessions WHERE user_id IN (${userPh})`, userIds);
  await connection.execute(
    `DELETE FROM users WHERE id IN (${userPh}) AND email <> ?`,
    [...userIds, QA_PROTECTED_EMAIL],
  );
}

async function upsertUser(connection, user, passwordHash) {
  await connection.execute(
    `INSERT INTO users (id, email, password_hash, display_name)
     VALUES (?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE ${userOnDuplicateUpdate(user.email)}`,
    [user.id, user.email, passwordHash, user.displayName],
  );
}

async function upsertBusiness(connection, id, name) {
  await connection.execute(
    `INSERT INTO businesses (id, name, timezone, is_public, sector, first_published_at)
     VALUES (?, ?, ?, 1, ?, ?)
     ON DUPLICATE KEY UPDATE name = VALUES(name), timezone = VALUES(timezone), is_public = 1, sector = VALUES(sector)`,
    [id, name, 'Europe/Madrid', 'QA', '2026-01-15 10:00:00.000'],
  );
}

async function upsertMembership(connection, businessId, userId, role) {
  await connection.execute(
    `INSERT INTO memberships (business_id, user_id, role, status)
     VALUES (?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE role = VALUES(role), status = VALUES(status)`,
    [businessId, userId, role, 'active'],
  );
}

async function upsertProfessional(connection, id, businessId, userId, displayName) {
  await connection.execute(
    `INSERT INTO professionals (id, business_id, user_id, display_name, active)
     VALUES (?, ?, ?, ?, 1)
     ON DUPLICATE KEY UPDATE display_name = VALUES(display_name), active = 1`,
    [id, businessId, userId, displayName],
  );
}

async function upsertService(connection, id, businessId, name) {
  await connection.execute(
    `INSERT INTO services (id, business_id, name, duration_minutes, price_cents, currency, active, description)
     VALUES (?, ?, ?, ?, ?, ?, 1, ?)
     ON DUPLICATE KEY UPDATE name = VALUES(name), duration_minutes = VALUES(duration_minutes),
       price_cents = VALUES(price_cents), active = 1, description = VALUES(description)`,
    [id, businessId, name, 30, 1500, 'EUR', 'Servicio de reserva QA'],
  );
}

async function upsertAssignment(connection, businessId, professionalId, serviceId) {
  await connection.execute(
    `INSERT INTO professional_services (business_id, professional_id, service_id, active)
     VALUES (?, ?, ?, 1)
     ON DUPLICATE KEY UPDATE active = 1`,
    [businessId, professionalId, serviceId],
  );
}

async function upsertHours(connection, professionalIndex, businessId, professionalId) {
  for (const weekday of [1, 2, 3, 4, 5]) {
    await connection.execute(
      `INSERT INTO working_hours (id, business_id, professional_id, weekday, start_time, end_time)
       VALUES (?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE start_time = VALUES(start_time), end_time = VALUES(end_time)`,
      [qaId(600 + professionalIndex * 7 + weekday), businessId, professionalId, weekday, '09:00:00', '18:00:00'],
    );
  }
}

export async function seedQa(connection, passwordHashes) {
  for (const user of QA_USERS) {
    await upsertUser(connection, user, passwordHashes.get(user.email));
  }
  for (const user of QA_AGENDA_USERS) {
    await upsertUser(connection, user, 'disabled');
  }

  await upsertBusiness(connection, STUDIO_A_ID, 'Estudio QA A');
  await upsertBusiness(connection, STUDIO_B_ID, 'Estudio QA B');
  for (const [index, id] of NUMBERED_BUSINESS_IDS.entries()) {
    await upsertBusiness(connection, id, numberedBusinessName(index));
  }
  await upsertBusiness(connection, EMPTY_BUSINESS_ID, 'Negocio QA sin servicios');

  const ownerA = QA_USERS.find(user => user.email === 'owner.a@goodlook.test').id;
  const adminA = QA_USERS.find(user => user.email === 'admin.a@goodlook.test').id;
  const ownerB = QA_USERS.find(user => user.email === 'owner.b@goodlook.test').id;
  const jorge = QA_USERS[0].id;
  const agendaA = QA_AGENDA_USERS[0].id;
  const agendaB = QA_AGENDA_USERS[1].id;
  const agenda51 = QA_AGENDA_USERS[2].id;

  await upsertMembership(connection, STUDIO_A_ID, ownerA, 'owner');
  await upsertMembership(connection, STUDIO_A_ID, adminA, 'admin');
  await upsertMembership(connection, STUDIO_A_ID, jorge, 'admin');
  await upsertMembership(connection, STUDIO_A_ID, agendaA, 'professional');
  await upsertMembership(connection, STUDIO_B_ID, ownerB, 'owner');
  await upsertMembership(connection, STUDIO_B_ID, jorge, 'admin');
  await upsertMembership(connection, STUDIO_B_ID, agendaB, 'professional');
  await upsertMembership(connection, BUSINESS_QA_51_ID, agenda51, 'professional');

  await upsertProfessional(connection, PROFESSIONAL_A_INVITE_ID, STUDIO_A_ID, null, 'Profesional QA A');
  await upsertProfessional(connection, PROFESSIONAL_A2_INVITE_ID, STUDIO_A_ID, null, 'Profesional QA A2');
  await upsertProfessional(connection, AGENDA_A_PROFESSIONAL_ID, STUDIO_A_ID, agendaA, 'Agenda Estudio A');
  await upsertProfessional(connection, AGENDA_B_PROFESSIONAL_ID, STUDIO_B_ID, agendaB, 'Agenda Estudio B');
  await upsertProfessional(connection, AGENDA_51_PROFESSIONAL_ID, BUSINESS_QA_51_ID, agenda51, 'Agenda Negocio QA 51');

  await upsertService(connection, SERVICE_A_ID, STUDIO_A_ID, 'Corte QA A');
  await upsertService(connection, SERVICE_B_ID, STUDIO_B_ID, 'Corte QA B');
  await upsertService(connection, SERVICE_51_ID, BUSINESS_QA_51_ID, 'Corte QA 51');

  await upsertAssignment(connection, STUDIO_A_ID, PROFESSIONAL_A_INVITE_ID, SERVICE_A_ID);
  await upsertAssignment(connection, STUDIO_A_ID, PROFESSIONAL_A2_INVITE_ID, SERVICE_A_ID);
  await upsertAssignment(connection, STUDIO_A_ID, AGENDA_A_PROFESSIONAL_ID, SERVICE_A_ID);
  await upsertAssignment(connection, STUDIO_B_ID, AGENDA_B_PROFESSIONAL_ID, SERVICE_B_ID);
  await upsertAssignment(connection, BUSINESS_QA_51_ID, AGENDA_51_PROFESSIONAL_ID, SERVICE_51_ID);

  await upsertHours(connection, 0, STUDIO_A_ID, PROFESSIONAL_A_INVITE_ID);
  await upsertHours(connection, 1, STUDIO_A_ID, PROFESSIONAL_A2_INVITE_ID);
  await upsertHours(connection, 2, STUDIO_A_ID, AGENDA_A_PROFESSIONAL_ID);
  await upsertHours(connection, 3, STUDIO_B_ID, AGENDA_B_PROFESSIONAL_ID);
  await upsertHours(connection, 4, BUSINESS_QA_51_ID, AGENDA_51_PROFESSIONAL_ID);
}

async function main(env, argv) {
  const parsed = assertQaSeedAllowed(env);
  maskSecrets(parsed, env);
  const passwords = parseQaSeedPasswords(env.QA_SEED_PASSWORDS);
  for (const password of passwords.values()) {
    maskValue(password, env);
  }
  const passwordHashes = new Map();
  for (const [email, password] of passwords) {
    passwordHashes.set(email, await hashPassword(password));
  }
  passwords.clear();
  const { createConnection } = await import('mysql2/promise');
  const connection = await createConnection(mysqlConfig(parsed));
  try {
    const [[identity]] = await connection.query('SELECT DATABASE() AS databaseName');
    const databaseName = identity?.databaseName;
    if (typeof databaseName === 'string' && databaseName.includes('db80496')) {
      throw new Error('Refusing production database identity.');
    }
    if (databaseName !== 'db81522') throw new Error('Preview database identity mismatch.');
    await connection.query("SET time_zone = '+00:00'");
    await connection.beginTransaction();
    try {
      if (wantsReset(argv)) {
        await resetQa(connection);
      }
      await seedQa(connection, passwordHashes);
      await connection.commit();
    } catch (error) {
      await connection.rollback();
      throw error;
    }
    console.log('QA seed completed.');
  } finally {
    await connection.end();
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  try {
    await main(process.env, process.argv.slice(2));
  } catch (error) {
    const message = typeof error?.message === 'string' ? error.message : '';
    if (
      message.startsWith('PREVIEW_DATABASE_URL')
      || message.startsWith('QA_SEED_PASSWORDS')
      || message.startsWith('QA seed refuses')
      || message.startsWith('Refusing production')
      || message.startsWith('Preview database identity')
      || message.startsWith('QA seed can only')
    ) {
      fail(message);
    } else {
      fail(`QA seed failed (${typeof error?.code === 'string' ? error.code : 'check configuration'}).`);
    }
  }
}
