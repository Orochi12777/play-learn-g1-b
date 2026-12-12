import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { requestPersistentStorage } from '../../docs/engine/app.js';

const here = resolve(fileURLToPath(import.meta.url), '..');
const appSource = readFileSync(resolve(here, '../../docs/engine/app.js'), 'utf8');

test('app asks for persistent storage exactly once at startup', () => {
  const calls = appSource.match(/requestPersistentStorage\s*\(\s*\)/g) ?? [];
  assert.equal(calls.length, 1);
  assert.match(appSource, /storage\.persist/);
  assert.doesNotMatch(appSource, /\b(?:alert|confirm|prompt)\s*\(/);
});

test('persistent storage asks once through the storage manager', async () => {
  let calls = 0;
  const granted = await requestPersistentStorage({
    storage: {
      persist() {
        calls += 1;
        return Promise.resolve(true);
      },
    },
  });

  assert.equal(granted, true);
  assert.equal(calls, 1);
});

test('missing storage API changes nothing', async () => {
  assert.equal(await requestPersistentStorage(null), false);
  assert.equal(await requestPersistentStorage({}), false);
  assert.equal(await requestPersistentStorage({ storage: {} }), false);
  assert.equal(await requestPersistentStorage({ storage: { persist: 1 } }), false);
});

test('a rejected persist promise changes nothing', async () => {
  assert.equal(
    await requestPersistentStorage({
      storage: {
        persist() {
          return Promise.reject(new Error('denied'));
        },
      },
    }),
    false,
  );
  assert.equal(
    await requestPersistentStorage({
      storage: {
        persist() {
          throw new Error('sync-denied');
        },
      },
    }),
    false,
  );
  assert.equal(
    await requestPersistentStorage({
      storage: {
        persist() {
          return Promise.resolve(false);
        },
      },
    }),
    false,
  );
});
