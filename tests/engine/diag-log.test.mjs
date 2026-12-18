import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ERROR_LOG_KEY,
  createErrorLog,
  errorLog,
} from '../../docs/engine/error-log.js';
import { mountDiag } from '../../docs/engine/diag.js';
import { createFakeDom } from '../support/fake-dom.mjs';

function makeStorage() {
  const data = new Map();
  return {
    data,
    getItem(key) {
      return data.has(key) ? data.get(key) : null;
    },
    setItem(key, value) {
      data.set(key, String(value));
    },
    removeItem(key) {
      data.delete(key);
    },
  };
}

function setGlobal(name, value) {
  Object.defineProperty(globalThis, name, {
    value,
    writable: true,
    configurable: true,
    enumerable: true,
  });
}

async function flush() {
  await Promise.resolve();
  await Promise.resolve();
}

test('diag: the errors list and Copy log show the stored entries', async () => {
  const storage = makeStorage();
  const log = createErrorLog({
    storage,
    now: () => 1_700_000_000_000,
    version: 'abcdef123456',
  });
  log.report({
    kind: 'error',
    message: 'first-failure',
    stack: '',
    where: 'home',
  });
  log.report({
    kind: 'rejection',
    message: 'second-failure',
    stack: '',
    where: 'lesson u1-meem',
  });

  const copies = [];
  let copyRejects = false;
  const nav = {
    userAgent: 'diag-log-test',
    clipboard: {
      writeText(text) {
        if (copyRejects) {
          return Promise.reject(new Error('denied'));
        }
        copies.push(text);
        return Promise.resolve();
      },
    },
  };
  const { document } = createFakeDom();
  const diag = mountDiag({
    document,
    synth: null,
    navigator: nav,
    errorLog: log,
  });
  assert.ok(diag, 'the diagnostics panel was not mounted');
  assert.equal(diag.getAttribute('dir'), 'ltr');

  const errors = document.getElementById('diag-errors');
  assert.ok(errors, 'the errors list is missing');
  const shown = errors.textContent;
  assert.ok(shown.includes('first-failure'), 'the first stored entry is not listed');
  assert.ok(shown.includes('second-failure'), 'the second stored entry is not listed');
  assert.ok(
    shown.indexOf('second-failure') < shown.indexOf('first-failure'),
    'the errors list must show newest first',
  );

  const copyButton = document.getElementById('diag-copy-log');
  assert.ok(copyButton, 'the Copy log button is missing');
  assert.equal(copyButton.textContent, 'Copy log');
  copyButton.click();
  await flush();
  assert.deepEqual(copies, [log.text()]);
  assert.notEqual(
    document.getElementById('diag-copy-status').textContent,
    'copy failed',
  );

  copyRejects = true;
  copyButton.click();
  await flush();
  assert.equal(
    document.getElementById('diag-copy-status').textContent,
    'copy failed',
  );

  const clearButton = document.getElementById('diag-clear-log');
  assert.ok(clearButton, 'the Clear button is missing');
  assert.equal(clearButton.textContent, 'Clear');
  clearButton.click();
  assert.deepEqual(log.entries(), []);
  assert.equal(errors.textContent, 'errors: none');
  assert.equal(storage.getItem(ERROR_LOG_KEY), null);

  // the shared default instance is the one the panel reads when none is passed
  const defaultStorage = makeStorage();
  setGlobal('localStorage', defaultStorage);
  setGlobal('window', { localStorage: defaultStorage });
  errorLog.clear();
  errorLog.report({
    kind: 'error',
    message: 'shared-entry',
    stack: '',
    where: 'home',
  });
  const second = createFakeDom();
  mountDiag({ document: second.document, synth: null, navigator: nav });
  assert.ok(
    second.document.getElementById('diag-errors').textContent.includes('shared-entry'),
    'the panel did not show the shared stored entries',
  );
  errorLog.clear();
  diag.__diagCleanup();
});
