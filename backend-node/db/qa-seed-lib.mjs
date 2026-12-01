import { randomBytes, scrypt as scryptCallback } from 'node:crypto';
import { promisify } from 'node:util';
import {
  matchesDatabaseIdentity,
  matchesProductionDatabase,
  readPreviewDatabase,
  readProductionDatabase,
} from './production-identity.mjs';

const scrypt = promisify(scryptCallback);
const ALLOWED_HOST = 'db81522.public.databaseasp.net';
const ALLOWED_DATABASE = 'db81522';
const FORBIDDEN_IDENTITY = 'db80496';

export const QA_PROTECTED_EMAIL = 'jorge.admin@goodlook.test';

export function qaId(n) {
  return '81522aa0-0000-4000-8000-' + String(n).padStart(12, '0');
}

export const QA_USERS = [
  { id: qaId(1), email: 'jorge.admin@goodlook.test', displayName: 'Jorge (admin)', reset: false },
  { id: qaId(2), email: 'owner.a@goodlook.test', displayName: 'Responsable QA A', reset: true },
  { id: qaId(3), email: 'admin.a@goodlook.test', displayName: 'Admin QA A', reset: true },
  { id: qaId(4), email: 'pro.a@goodlook.test', displayName: 'Profesional QA A', reset: true },
  { id: qaId(5), email: 'pro.a2@goodlook.test', displayName: 'Profesional QA A2', reset: true },
  { id: qaId(6), email: 'cliente.1@goodlook.test', displayName: 'Cliente QA 1', reset: true },
  { id: qaId(7), email: 'cliente.2@goodlook.test', displayName: 'Cliente QA 2', reset: true },
  { id: qaId(8), email: 'owner.b@goodlook.test', displayName: 'Responsable QA B', reset: true },
  { id: qaId(9), email: 'ajeno@goodlook.test', displayName: 'Usuario ajeno', reset: true },
  { id: qaId(10), email: 'pwa@goodlook.test', displayName: 'Cliente PWA', reset: true },
  { id: qaId(11), email: 'teclado@goodlook.test', displayName: 'Cliente Teclado', reset: true },
];

export const QA_LOGIN_EMAILS = QA_USERS.map(user => user.email);
export const QA_RESET_EMAILS = QA_USERS.filter(user => user.reset).map(user => user.email);
export const QA_RESET_USER_IDS = QA_USERS.filter(user => user.reset).map(user => user.id);

export const QA_AGENDA_USERS = [
  { id: qaId(21), email: 'agenda.a@goodlook.test', displayName: 'Agenda Estudio A' },
  { id: qaId(22), email: 'agenda.b@goodlook.test', displayName: 'Agenda Estudio B' },
  { id: qaId(23), email: 'agenda.51@goodlook.test', displayName: 'Agenda Negocio QA 51' },
];

export const STUDIO_A_ID = qaId(101);
export const STUDIO_B_ID = qaId(102);
export const EMPTY_BUSINESS_ID = qaId(300);
export const NUMBERED_BUSINESS_IDS = Array.from({ length: 55 }, (_, index) => qaId(201 + index));
export const BUSINESS_QA_51_ID = NUMBERED_BUSINESS_IDS[50];

export const QA_BUSINESS_IDS = [STUDIO_A_ID, STUDIO_B_ID, ...NUMBERED_BUSINESS_IDS, EMPTY_BUSINESS_ID];

export const PROFESSIONAL_A_INVITE_ID = qaId(401);
export const PROFESSIONAL_A2_INVITE_ID = qaId(402);
export const AGENDA_A_PROFESSIONAL_ID = qaId(411);
export const AGENDA_B_PROFESSIONAL_ID = qaId(412);
export const AGENDA_51_PROFESSIONAL_ID = qaId(413);

export const SERVICE_A_ID = qaId(501);
export const SERVICE_B_ID = qaId(502);
export const SERVICE_51_ID = qaId(551);

function parsePreviewDatabaseUrl(raw) {
  if (!raw) throw new Error('missing');
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new Error('invalid');
  }
  if (url.protocol !== 'mysql:' || url.search || url.hash) throw new Error('invalid');
  let host, database, user, password;
  try {
    host = url.hostname;
    database = decodeURIComponent(url.pathname.replace(/^\//, ''));
    user = decodeURIComponent(url.username);
    password = decodeURIComponent(url.password);
  } catch {
    throw new Error('invalid');
  }
  const port = url.port ? Number(url.port) : 3306;
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('invalid');
  if (!host || !database || !user || database.includes('/') || database.includes('\0')) throw new Error('invalid');
  const identity = `${host}/${database}/${user}`;
  if (identity.includes(FORBIDDEN_IDENTITY)) throw new Error('production');
  if (host !== ALLOWED_HOST || database !== ALLOWED_DATABASE) throw new Error('mismatch');
  return { host, port, user, password, database };
}

export function mysqlConfig(parsed) {
  return {
    host: parsed.host,
    port: parsed.port,
    user: parsed.user,
    password: parsed.password,
    database: parsed.database,
    timezone: 'Z',
    ssl: { rejectUnauthorized: true },
    connectTimeout: 15000,
  };
}

export function shouldMaskSecrets(env = process.env) {
  return env.GITHUB_ACTIONS === 'true';
}

export function maskValue(value, env = process.env) {
  if (!shouldMaskSecrets(env) || !value) return;
  console.log(`::add-mask::${value}`);
}

export function maskSecrets(parsed, env = process.env) {
  for (const value of [parsed.password, parsed.user, parsed.host, parsed.database]) {
    maskValue(value, env);
  }
}

export function userOnDuplicateUpdate(email) {
  return email === QA_PROTECTED_EMAIL
    ? 'id = id'
    : 'display_name = VALUES(display_name), password_hash = VALUES(password_hash)';
}

export function assertQaSeedAllowed(env) {
  if (Object.prototype.hasOwnProperty.call(env, 'GOODLOOK_ALLOW_PRODUCTION_MIGRATIONS')) {
    throw new Error('QA seed refuses GOODLOOK_ALLOW_PRODUCTION_MIGRATIONS.');
  }
  const raw = env.PREVIEW_DATABASE_URL ?? env.DATABASE_URL;
  let parsed;
  try {
    parsed = parsePreviewDatabaseUrl(raw);
  } catch (error) {
    const reason = error?.message;
    if (reason === 'missing') throw new Error('PREVIEW_DATABASE_URL is required.');
    if (reason === 'invalid') throw new Error('PREVIEW_DATABASE_URL is invalid.');
    if (reason === 'production') throw new Error('Refusing production database identity.');
    if (reason === 'mismatch') throw new Error('Preview database identity mismatch.');
    throw error;
  }
  const production = readProductionDatabase();
  const preview = readPreviewDatabase();
  const identity = { host: parsed.host, database: parsed.database, user: parsed.user };
  if (matchesProductionDatabase(identity, production)) {
    throw new Error('Refusing production database identity.');
  }
  if (!preview || !matchesDatabaseIdentity(identity, preview)) {
    throw new Error('QA seed can only use the preview database identity.');
  }
  return parsed;
}

export function parseQaSeedPasswords(raw) {
  if (typeof raw !== 'string' || !raw.trim()) throw new Error('QA_SEED_PASSWORDS is required.');
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error('QA_SEED_PASSWORDS is invalid.');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('QA_SEED_PASSWORDS is invalid.');
  }
  const passwords = new Map();
  for (const email of QA_LOGIN_EMAILS) {
    const password = parsed[email];
    if (typeof password !== 'string' || password.length === 0) {
      throw new Error(`QA_SEED_PASSWORDS missing password for ${email}`);
    }
    passwords.set(email, password);
  }
  return passwords;
}

/** Same scrypt format as backend-node/src/auth/password.ts (login/register). */
export async function hashPassword(password) {
  const salt = randomBytes(16).toString('hex');
  const key = await scrypt(password, salt, 64);
  return `scrypt$${salt}$${key.toString('hex')}`;
}

export function wantsReset(argv) {
  return argv.includes('--reset-qa');
}
