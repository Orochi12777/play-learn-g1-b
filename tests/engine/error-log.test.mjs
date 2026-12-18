import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ERROR_LOG_KEY,
  createErrorLog,
  errorLog,
} from '../../docs/engine/error-log.js';
import {
  PROGRESS_STORAGE_KEY,
  createProgressStore,
} from '../../docs/engine/progress-store.js';
import { FakeDocument } from '../support/fake-dom.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const docs = resolve(root, 'docs');
const indexHtml = readFileSync(resolve(docs, 'index.html'), 'utf8');
const lessonsJson = JSON.parse(readFileSync(resolve(docs, 'data/lessons.json'), 'utf8'));
const swSource = readFileSync(resolve(docs, 'sw.js'), 'utf8');
const DAY = 24 * 60 * 60 * 1000;
const FOURTEEN_DAYS = 14 * DAY;

function setGlobal(name, value) {
  Object.defineProperty(globalThis, name, {
    value,
    writable: true,
    configurable: true,
    enumerable: true,
  });
}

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

async function flush(count = 8) {
  for (let index = 0; index < count; index += 1) {
    await Promise.resolve();
  }
}

async function waitMicro(predicate, label, tries = 300) {
  for (let index = 0; index < tries; index += 1) {
    if (predicate()) {
      return;
    }
    await Promise.resolve();
  }
  assert.ok(predicate(), `did not settle: ${label}`);
}

function dataFilePath(target) {
  const clean = String(target).split('?')[0].split('#')[0];
  const marker = '/docs/';
  const at = clean.indexOf(marker);
  if (at !== -1) {
    return resolve(docs, clean.slice(at + marker.length));
  }
  if (clean.startsWith('data/')) {
    return resolve(docs, clean);
  }
  return null;
}

function makeAppDocument() {
  const document = new FakeDocument();
  const createElementNS = document.createElementNS.bind(document);
  document.createElementNS = (namespace, tagName) => {
    const element = createElementNS(namespace, tagName);
    element.getScreenCTM = () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 });
    element.setPointerCapture = () => {};
    element.releasePointerCapture = () => {};
    return element;
  };
  for (const match of indexHtml.matchAll(/\bid="([^"]+)"/g)) {
    const element = document.createElement('div');
    element.setAttribute('id', match[1]);
    if (match[1] === 'no-voice-notice') {
      element.hidden = true;
    }
    document.body.append(element);
  }
  document.visibilityState = 'hidden';
  return document;
}

let appCase = 0;

async function setupApp({
  storage = makeStorage(),
  failLessons = false,
  failLessonId = null,
  speechErrors = false,
  updateFails = false,
} = {}) {
  const session = makeStorage();
  const windowListeners = new Map();
  const fakeWindow = {
    localStorage: storage,
    addEventListener(type, handler) {
      if (!windowListeners.has(type)) {
        windowListeners.set(type, []);
      }
      windowListeners.get(type).push(handler);
    },
    removeEventListener(type, handler) {
      const list = windowListeners.get(type) || [];
      windowListeners.set(
        type,
        list.filter((entry) => entry !== handler),
      );
    },
    dispatch(type, event = {}) {
      for (const handler of [...(windowListeners.get(type) || [])]) {
        handler({ type, ...event });
      }
    },
  };
  const voices = [{ name: 'Arabic', lang: 'ar-SA', localService: true }];
  const synth = {
    spoken: [],
    getVoices() {
      return voices.slice();
    },
    speak(utterance) {
      synth.spoken.push(utterance);
      if (speechErrors) {
        utterance.onerror({ type: 'error', error: 'not-allowed' });
      }
    },
    cancel() {},
    addEventListener() {},
    removeEventListener() {},
  };
  class Utterance {
    constructor(text) {
      this.text = String(text);
      this.lang = '';
      this.voice = null;
      this.onend = null;
      this.onerror = null;
      this.listeners = new Map();
    }

    addEventListener(type, handler) {
      if (!this.listeners.has(type)) {
        this.listeners.set(type, []);
      }
      this.listeners.get(type).push(handler);
    }

    removeEventListener(type, handler) {
      const list = this.listeners.get(type) || [];
      this.listeners.set(
        type,
        list.filter((entry) => entry !== handler),
      );
    }
  }

  let swContainer = null;
  let swRegistration = null;
  if (updateFails) {
    swRegistration = {
      waiting: null,
      installing: null,
      updateCalls: 0,
      addEventListener() {},
      update() {
        swRegistration.updateCalls += 1;
        return Promise.reject(new Error('offline-update'));
      },
    };
    swContainer = {
      controller: null,
      registered: [],
      addEventListener() {},
      removeEventListener() {},
      register(url) {
        swContainer.registered.push(String(url));
        return Promise.resolve(swRegistration);
      },
    };
  }

  setGlobal('window', fakeWindow);
  setGlobal('localStorage', storage);
  setGlobal('sessionStorage', session);
  setGlobal('navigator', {
    userAgent: 'error-log-test',
    userActivation: { hasBeenActive: true },
    serviceWorker: swContainer || undefined,
  });
  setGlobal('speechSynthesis', synth);
  setGlobal('SpeechSynthesisUtterance', Utterance);
  setGlobal('location', { search: '', reload() {} });
  setGlobal('fetch', async (url) => {
    const target = String(url);
    if (failLessons && target.endsWith('/data/lessons.json')) {
      return { ok: false, json: async () => ({}) };
    }
    if (failLessonId && target.endsWith(`/data/lessons/${failLessonId}.json`)) {
      return { ok: false, json: async () => ({}) };
    }
    if (target.endsWith('/audio/manifest.json')) {
      return { ok: false, json: async () => ({}) };
    }
    const path = dataFilePath(target);
    if (!path) {
      return { ok: false, json: async () => ({}) };
    }
    try {
      const text = readFileSync(path, 'utf8');
      return { ok: true, json: async () => JSON.parse(text) };
    } catch {
      return { ok: false, json: async () => ({}) };
    }
  });

  Reflect.deleteProperty(globalThis, 'document');
  const app = await import(`../../docs/engine/app.js?error-log=${++appCase}`);
  const document = makeAppDocument();
  setGlobal('document', document);
  if (updateFails) {
    app.registerServiceWorker();
  }
  await app.start();
  await flush();
  return {
    app,
    document,
    storage,
    session,
    fakeWindow,
    synth,
    swContainer,
    swRegistration,
  };
}

function storedEntries(storage) {
  const raw = storage.getItem(ERROR_LOG_KEY);
  return raw ? JSON.parse(raw) : [];
}

test('error log: a thrown error and a rejected promise are both recorded', async () => {
  assert.ok(
    swSource.includes("'engine/error-log.js'"),
    'error-log.js must be precached in docs/sw.js',
  );

  const setup = await setupApp({ speechErrors: true });
  setup.fakeWindow.dispatch('error', {
    message: 'boom-error',
    error: new Error('boom-error'),
  });
  setup.fakeWindow.dispatch('unhandledrejection', {
    reason: new Error('boom-rejection'),
  });

  let list = storedEntries(setup.storage);
  const thrown = list.find((entry) => entry.kind === 'error');
  const rejected = list.find((entry) => entry.kind === 'rejection');
  assert.ok(thrown, 'the thrown window error was not recorded');
  assert.equal(thrown.message, 'boom-error');
  assert.match(thrown.stack, /boom-error/);
  assert.ok(rejected, 'the rejected promise was not recorded');
  assert.equal(rejected.message, 'boom-rejection');
  assert.equal(rejected.where, 'home');

  // a picture that fails to load is recorded with the file name only
  const picture = setup.document.created.find(
    (element) =>
      element.tagName === 'IMG' && String(element.src).includes('assets/lessons/'),
  );
  assert.ok(picture, 'the home screen picture was not created');
  const pictureName = String(picture.src).split('/').pop();
  picture.dispatchEvent({ type: 'error' });
  const asset = storedEntries(setup.storage).find(
    (entry) => entry.kind === 'asset' && entry.message === pictureName,
  );
  assert.ok(asset, 'the failed picture was not recorded by file name');
  assert.ok(!asset.message.includes('/'), 'the asset message must be a file name only');

  // speech errors collected by audio.js are recorded as kind speech
  const next = setup.document
    .getElementById('next-lesson')
    .querySelector('button');
  assert.ok(next, 'the next lesson button is missing');
  next.click();
  await waitMicro(
    () =>
      storedEntries(setup.storage).some((entry) => entry.kind === 'speech') &&
      setup.document.getElementById('lesson-screen').hidden === false,
    'the speech error report',
  );
  await flush(40);
  const speech = storedEntries(setup.storage).find(
    (entry) => entry.kind === 'speech',
  );
  assert.equal(speech.message, 'not-allowed');

  // a failed lesson load is recorded as kind load (lessons index)
  const failedIndex = await setupApp({ failLessons: true });
  await waitMicro(
    () => storedEntries(failedIndex.storage).some((entry) => entry.kind === 'load'),
    'the lesson index load failure',
  );
  assert.ok(
    storedEntries(failedIndex.storage).some((entry) => entry.kind === 'load'),
    'the failed lesson load was not recorded',
  );

  // and a missing lesson file is also recorded as kind load
  const firstId = lessonsJson.lessons[0].id;
  const failedFile = await setupApp({ failLessonId: firstId, speechErrors: true });
  const nextFileLesson = failedFile.document
    .getElementById('next-lesson')
    .querySelector('button');
  assert.ok(nextFileLesson);
  nextFileLesson.click();
  await waitMicro(
    () =>
      storedEntries(failedFile.storage).some(
        (entry) => entry.kind === 'load' && entry.message.includes(firstId),
      ) && failedFile.document.getElementById('lesson-screen').hidden === false,
    'the lesson file load failure',
  );
  await flush(40);

  // a failed update check is recorded as kind update
  const failedUpdate = await setupApp({ updateFails: true });
  failedUpdate.document.visibilityState = 'visible';
  for (const handler of [
    ...(failedUpdate.document.listeners.get('visibilitychange') || []),
  ]) {
    handler({ type: 'visibilitychange' });
  }
  await waitMicro(
    () => storedEntries(failedUpdate.storage).some((entry) => entry.kind === 'update'),
    'the failed update check',
  );
  assert.ok(failedUpdate.swRegistration.updateCalls >= 1);
  const updateEntry = storedEntries(failedUpdate.storage).find(
    (entry) => entry.kind === 'update',
  );
  assert.match(updateEntry.message, /offline-update/);
  failedUpdate.document.visibilityState = 'hidden';
  for (const handler of [
    ...(failedUpdate.document.listeners.get('visibilitychange') || []),
  ]) {
    handler({ type: 'visibilitychange' });
  }
});

test('error log: keeps at most 200 entries and drops entries older than 14 days', () => {
  const storage = makeStorage();
  const clock = 1_700_000_000_000;
  const log = createErrorLog({
    storage,
    now: () => clock,
    version: () => 'abcdef123456',
  });

  for (let index = 0; index < 250; index += 1) {
    log.report({
      kind: 'error',
      message: `message-${index}`,
      stack: '',
      where: 'home',
    });
  }
  const kept = log.entries();
  assert.equal(kept.length, 200);
  assert.equal(kept[0].message, 'message-50');
  assert.equal(kept[199].message, 'message-249');
  assert.equal(kept[0].v, 'abcdef123456');
  assert.deepEqual(Object.keys(kept[0]).sort(), [
    'kind',
    'message',
    'stack',
    't',
    'v',
    'where',
  ]);
  const lines = log.text().split('\n');
  assert.equal(lines.length, 200);
  assert.ok(lines[0].includes('message-249'), 'text must list newest first');

  log.clear();
  log.report({
    kind: 'error',
    message: 'x'.repeat(400),
    stack: 'y'.repeat(2000),
    where: 'home',
  });
  const [capped] = log.entries();
  assert.equal(capped.message.length, 300);
  assert.equal(capped.stack.length, 1500);

  log.clear();
  let now = 100 * DAY;
  const aged = createErrorLog({
    storage,
    now: () => now,
    version: 'v9',
  });
  aged.report({ kind: 'error', message: 'old-entry', stack: '', where: 'home' });
  now += FOURTEEN_DAYS + 1;
  aged.report({ kind: 'error', message: 'fresh-entry', stack: '', where: 'home' });
  assert.deepEqual(
    aged.entries().map((entry) => entry.message),
    ['fresh-entry'],
  );
  assert.equal(aged.entries()[0].v, 'v9');

  const unknown = createErrorLog({
    storage: makeStorage(),
    now: () => now,
    version: () => {
      throw new Error('no version');
    },
  });
  unknown.report({ kind: 'error', message: 'no-version', stack: '', where: 'home' });
  assert.equal(unknown.entries()[0].v, 'unknown');
});

test('error log: a full or blocked storage never breaks the app', () => {
  const blocked = {
    getItem() {
      throw new Error('blocked');
    },
    setItem() {
      throw new Error('blocked');
    },
    removeItem() {
      throw new Error('blocked');
    },
  };
  const blockedLog = createErrorLog({
    storage: blocked,
    now: () => 1000,
    version: 'v1',
  });
  assert.doesNotThrow(() =>
    blockedLog.report({ kind: 'error', message: 'still works', stack: '', where: 'home' }),
  );
  assert.doesNotThrow(() => blockedLog.entries());
  assert.deepEqual(
    blockedLog.entries().map((entry) => entry.message),
    ['still works'],
  );
  assert.doesNotThrow(() => blockedLog.text());
  assert.doesNotThrow(() => blockedLog.clear());
  assert.deepEqual(blockedLog.entries(), []);

  const inner = makeStorage();
  const full = {
    getItem(key) {
      return inner.getItem(key);
    },
    setItem() {
      throw new Error('quota-full');
    },
    removeItem(key) {
      inner.removeItem(key);
    },
  };
  const fullLog = createErrorLog({
    storage: full,
    now: () => 2000,
    version: 'v1',
  });
  assert.doesNotThrow(() =>
    fullLog.report({ kind: 'error', message: 'full-1', stack: '', where: 'home' }),
  );
  assert.doesNotThrow(() =>
    fullLog.report({ kind: 'error', message: 'full-2', stack: '', where: 'home' }),
  );
  assert.deepEqual(
    fullLog.entries().map((entry) => entry.message),
    ['full-1', 'full-2'],
  );

  const bad = makeStorage();
  bad.setItem(ERROR_LOG_KEY, '{not-json');
  const badLog = createErrorLog({
    storage: bad,
    now: () => 3000,
    version: 'v1',
  });
  assert.deepEqual(badLog.entries(), []);
  assert.doesNotThrow(() =>
    badLog.report({ kind: 'error', message: 'after-bad', stack: '', where: 'home' }),
  );
  assert.deepEqual(
    badLog.entries().map((entry) => entry.message),
    ['after-bad'],
  );

  const noStorage = createErrorLog({ storage: null, now: () => 4000, version: 'v1' });
  assert.doesNotThrow(() =>
    noStorage.report({ kind: 'error', message: 'no-storage', stack: '', where: 'home' }),
  );
  assert.deepEqual(
    noStorage.entries().map((entry) => entry.message),
    ['no-storage'],
  );
});

test('error log: never stores progress, answers or stars', () => {
  const storage = makeStorage();
  const progress = createProgressStore({ storage });
  const updated = progress.update((state) => ({
    ...state,
    starsEarned: 7,
    starsSpent: 2,
    completedLessons: ['ar1/u1-meem'],
    stickers: ['sticker-ar1/u1-meem'],
    unlockedItems: ['red-cap'],
    prepDone: ['prep-one'],
    unitStickers: ['u1-sticker'],
    worn: { accessory: 'red-cap', outfit: null },
  }));
  assert.equal(updated, true);
  const progressRaw = storage.getItem(PROGRESS_STORAGE_KEY);
  assert.ok(progressRaw.includes('ar1/u1-meem'));

  const reads = [];
  const spyStorage = {
    getItem(key) {
      reads.push(key);
      return storage.getItem(key);
    },
    setItem(key, value) {
      storage.setItem(key, value);
    },
    removeItem(key) {
      storage.removeItem(key);
    },
  };
  const log = createErrorLog({
    storage: spyStorage,
    now: () => 5000,
    version: 'v1',
  });
  log.report({
    kind: 'error',
    message: 'lost picture',
    stack: 'Error: lost picture',
    where: 'home',
  });
  log.report({
    kind: 'rejection',
    message: 'offline',
    stack: '',
    where: 'home',
  });
  log.entries();
  log.text();

  const stored = storage.getItem(ERROR_LOG_KEY);
  assert.ok(stored, 'the error log was not stored');
  assert.equal(stored.includes(PROGRESS_STORAGE_KEY), false);
  for (const key of [
    'starsEarned',
    'starsSpent',
    'completedLessons',
    'stickers',
    'unlockedItems',
    'prepDone',
    'unitStickers',
    'worn',
  ]) {
    assert.equal(stored.includes(key), false, `the log stored progress field ${key}`);
  }
  for (const value of [
    'ar1/u1-meem',
    'sticker-ar1/u1-meem',
    'red-cap',
    'prep-one',
    'u1-sticker',
  ]) {
    assert.equal(stored.includes(value), false, `the log stored progress value ${value}`);
  }
  for (const entry of log.entries()) {
    assert.deepEqual(Object.keys(entry).sort(), [
      'kind',
      'message',
      'stack',
      't',
      'v',
      'where',
    ]);
  }
  assert.ok(
    reads.every((key) => key === ERROR_LOG_KEY),
    `the error log read another key: ${reads.join(', ')}`,
  );
  assert.equal(
    errorLog.report({ kind: 'error', message: 'safe', stack: '', where: 'home' }),
    undefined,
  );
});
