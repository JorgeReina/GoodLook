import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hashPassword as seedHashPassword } from '../db/qa-seed-lib.mjs';
import { checkPassword, hashPassword as authHashPassword } from '../src/auth/password.js';

test('QA seed hashes are accepted by the same login password check', async () => {
  const password = 'long enough secret';
  const seeded = await seedHashPassword(password);
  const registered = await authHashPassword(password);
  assert.match(seeded, /^scrypt\$[a-f0-9]{32}\$[a-f0-9]{128}$/);
  assert.equal(await checkPassword(password, seeded), true);
  assert.equal(await checkPassword(password, registered), true);
  assert.equal(await checkPassword('wrong password', seeded), false);
  assert.equal(seeded.includes(password), false);
  assert.equal(registered.includes(password), false);
});
