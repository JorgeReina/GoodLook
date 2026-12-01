import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  QA_LOGIN_EMAILS,
  QA_PROTECTED_EMAIL,
  QA_RESET_EMAILS,
  assertQaSeedAllowed,
  maskSecrets,
  maskValue,
  parseQaSeedPasswords,
  userOnDuplicateUpdate,
} from '../qa-seed-lib.mjs';

const previewUrl = 'mysql://db81522:preview-secret@db81522.public.databaseasp.net/db81522';
const productionUrl = 'mysql://db80496:super-secret-qa@db80496.public.databaseasp.net/db80496';

function passwordsJson() {
  return JSON.stringify(Object.fromEntries(QA_LOGIN_EMAILS.map(email => [email, `password-for-${email}`])));
}

test('protected admin is never in the reset list', () => {
  assert.equal(QA_PROTECTED_EMAIL, 'jorge.admin@goodlook.test');
  assert.equal(QA_RESET_EMAILS.includes(QA_PROTECTED_EMAIL), false);
  assert.equal(QA_LOGIN_EMAILS[0], QA_PROTECTED_EMAIL);
  assert.equal(QA_LOGIN_EMAILS.length, 11);
  assert.equal(QA_RESET_EMAILS.length, 10);
});

test('accepts the preview identity and does not echo the URL password', () => {
  const parsed = assertQaSeedAllowed({ PREVIEW_DATABASE_URL: previewUrl });
  assert.equal(parsed.host, 'db81522.public.databaseasp.net');
  assert.equal(parsed.database, 'db81522');
  assert.equal(parsed.user, 'db81522');
});

test('refuses the production identity even with the production-migration override', () => {
  for (const env of [
    { PREVIEW_DATABASE_URL: productionUrl },
    { PREVIEW_DATABASE_URL: productionUrl, GOODLOOK_ALLOW_PRODUCTION_MIGRATIONS: 'YES' },
    { DATABASE_URL: productionUrl },
  ]) {
    assert.throws(
      () => assertQaSeedAllowed(env),
      error => error instanceof Error
        && /production/i.test(error.message)
        && !error.message.includes('super-secret-qa'),
    );
  }
});

test('refuses when GOODLOOK_ALLOW_PRODUCTION_MIGRATIONS is defined even for preview', () => {
  assert.throws(
    () => assertQaSeedAllowed({
      PREVIEW_DATABASE_URL: previewUrl,
      GOODLOOK_ALLOW_PRODUCTION_MIGRATIONS: 'YES',
    }),
    /GOODLOOK_ALLOW_PRODUCTION_MIGRATIONS/,
  );
  assert.throws(
    () => assertQaSeedAllowed({
      PREVIEW_DATABASE_URL: previewUrl,
      GOODLOOK_ALLOW_PRODUCTION_MIGRATIONS: '',
    }),
    /GOODLOOK_ALLOW_PRODUCTION_MIGRATIONS/,
  );
});

test('refuses any identity that is not the preview database', () => {
  const other = 'mysql://db81522:preview-secret@db99999.public.databaseasp.net/db99999';
  const wrongUser = 'mysql://other:preview-secret@db81522.public.databaseasp.net/db81522';
  assert.throws(() => assertQaSeedAllowed({ PREVIEW_DATABASE_URL: other }), /preview database identity|mismatch/i);
  assert.throws(() => assertQaSeedAllowed({ PREVIEW_DATABASE_URL: wrongUser }), /preview database identity|mismatch/i);
  assert.throws(() => assertQaSeedAllowed({}), /PREVIEW_DATABASE_URL/);
});

test('parses QA_SEED_PASSWORDS for every login email without echoing secrets', () => {
  const parsed = parseQaSeedPasswords(passwordsJson());
  assert.equal(parsed.get('jorge.admin@goodlook.test'), 'password-for-jorge.admin@goodlook.test');
  assert.equal(parsed.size, 11);
});

test('fails with the missing email when a password is absent, never the password value', () => {
  const secret = 'never-print-this-password';
  const body = Object.fromEntries(QA_LOGIN_EMAILS.map(email => [email, secret]));
  delete body['pro.a@goodlook.test'];
  assert.throws(
    () => parseQaSeedPasswords(JSON.stringify(body)),
    error => error instanceof Error
      && error.message.includes('pro.a@goodlook.test')
      && !error.message.includes(secret),
  );
});

test('rejects invalid JSON and non-object maps without echoing the raw payload', () => {
  assert.throws(
    () => parseQaSeedPasswords('{"jorge.admin@goodlook.test":'),
    error => error instanceof Error && !error.message.includes('jorge.admin'),
  );
  assert.throws(() => parseQaSeedPasswords('[]'), /QA_SEED_PASSWORDS/);
  assert.throws(() => parseQaSeedPasswords(undefined), /QA_SEED_PASSWORDS/);
});

test('does not print connection or QA secrets unless GITHUB_ACTIONS is true', () => {
  const lines = [];
  const original = console.log;
  console.log = (...args) => { lines.push(args.map(String).join(' ')); };
  const parsed = { password: 'db-pass-secret', user: 'db81522', host: 'db81522.public.databaseasp.net', database: 'db81522' };
  try {
    maskSecrets(parsed, {});
    maskSecrets(parsed, { GITHUB_ACTIONS: '1' });
    maskValue('qa-password-secret', {});
    assert.equal(lines.some(line => line.includes('db-pass-secret') || line.includes('qa-password-secret')), false);
    maskSecrets(parsed, { GITHUB_ACTIONS: 'true' });
    maskValue('qa-password-secret', { GITHUB_ACTIONS: 'true' });
  } finally {
    console.log = original;
  }
  assert.ok(lines.includes('::add-mask::db-pass-secret'));
  assert.ok(lines.includes('::add-mask::qa-password-secret'));
  assert.equal(lines.filter(line => line.includes('db-pass-secret') || line.includes('qa-password-secret')).every(line => line.startsWith('::add-mask::')), true);
});

test('protected admin upsert keeps password_hash and display_name', () => {
  assert.equal(userOnDuplicateUpdate(QA_PROTECTED_EMAIL), 'id = id');
  assert.match(userOnDuplicateUpdate('owner.a@goodlook.test'), /password_hash/);
  assert.match(userOnDuplicateUpdate('owner.a@goodlook.test'), /display_name/);
  assert.equal(userOnDuplicateUpdate('owner.a@goodlook.test').includes('id = id'), false);
});
