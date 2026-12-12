// A new version takes over without closing Chrome: the page side (docs/engine/sw-update.js, wired in
// docs/engine/app.js) and the diag lines. The worker side is in tests/sw.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { createAudio } from '../../docs/engine/audio.js';
import { mountDiag } from '../../docs/engine/diag.js';
import { PROGRESS_STORAGE_KEY, createProgressStore } from '../../docs/engine/progress-store.js';
import {
  RELOAD_FLAG_KEY,
  UPDATE_CHECK_INTERVAL_MS,
  UPDATE_CHECK_MIN_GAP_MS,
  VERSION_MESSAGE,
  askWorkerVersion,
  createSwUpdate,
  createUpdateCheck,
  versionFromCacheName,
} from '../../docs/engine/sw-update.js';
import { FakeDocument, createFakeDom } from '../support/fake-dom.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const docs = resolve(here, '../..', 'docs');
const swSource = readFileSync(resolve(docs, 'sw.js'), 'utf8');
const indexHtml = readFileSync(resolve(docs, 'index.html'), 'utf8');

const REV = { v1: 'a1'.repeat(32), v2: 'b2'.repeat(32), v3: 'c3'.repeat(32) };
const cacheOf = (revision) => `lughati-g1-v1-${revision}`;
const short = (revision) => revision.slice(0, 12);

const settle = (ms = 30) => new Promise((resolveSettle) => setTimeout(resolveSettle, ms));

async function waitFor(predicate, label, timeout = 4000) {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    if (predicate()) {
      return;
    }
    await new Promise((resolveWait) => setTimeout(resolveWait, 5));
  }
  assert.ok(predicate(), `timed out waiting for ${label}`);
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

// A service worker that answers the version question over a real MessageChannel port.
function makeWorker(cacheName, { answers = true } = {}) {
  return {
    cacheName,
    messages: [],
    postMessage(data, transfer) {
      this.messages.push(data);
      const port = transfer && transfer[0];
      if (answers && port && data && data.type === VERSION_MESSAGE) {
        port.postMessage({ type: VERSION_MESSAGE, cacheName });
      }
    },
  };
}

// The REAL docs/sw.js message listener, as stamped (its CACHE_NAME is whatever sw.js holds).
function makeRealWorker() {
  const handlers = [];
  const context = vm.createContext({
    self: {
      addEventListener(type, handler) {
        if (type === 'message') {
          handlers.push(handler);
        }
      },
      location: { origin: 'https://example.test' },
    },
    caches: {},
    URL,
    console,
    fetch: async () => {
      throw new Error('offline');
    },
  });
  vm.runInContext(swSource, context, { filename: 'docs/sw.js' });
  const revision = vm.runInContext('CACHE_REVISION', context);
  return {
    revision,
    messages: [],
    postMessage(data, transfer) {
      this.messages.push(data);
      for (const handler of handlers) {
        handler({ data, ports: transfer || [] });
      }
    },
  };
}

// The new worker was asked its version and the answer had time to arrive.
async function answered(worker) {
  await waitFor(() => worker.messages.length > 0, 'the worker to be asked its version');
  await settle();
}

function makeContainer(controller = null) {
  const listeners = [];
  const registration = {
    waiting: null,
    installing: null,
    updateCalls: 0,
    update() {
      this.updateCalls += 1;
      return Promise.resolve();
    },
    addEventListener() {},
  };
  return {
    controller,
    registration,
    registered: [],
    addEventListener(type, handler) {
      if (type === 'controllerchange') {
        listeners.push(handler);
      }
    },
    removeEventListener() {},
    register(url) {
      this.registered.push(String(url));
      return Promise.resolve(registration);
    },
    // what clients.claim() of a newly activated worker does to an open page
    takeOver(worker) {
      this.controller = worker;
      for (const handler of [...listeners]) {
        handler({ type: 'controllerchange' });
      }
    },
  };
}

function makePage({ controller = null, storage = makeStorage(), home = true, askVersion } = {}) {
  const container = makeContainer(controller);
  const state = { home, reloads: 0 };
  const updates = createSwUpdate({
    container,
    storage,
    reload: () => {
      state.reloads += 1;
    },
    isHome: () => state.home,
    ...(askVersion ? { askVersion } : {}),
  });
  return { container, storage, state, updates };
}

function deferredAsk() {
  const asks = [];
  const askVersion = (worker) =>
    new Promise((resolveAsk) => {
      asks.push({ worker, resolve: resolveAsk });
    });
  return { asks, askVersion };
}

// ---- the real app on the fake DOM ----

function setGlobal(name, value) {
  Object.defineProperty(globalThis, name, {
    value,
    writable: true,
    configurable: true,
    enumerable: true,
  });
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
  return document;
}

function dataFilePath(target) {
  const clean = String(target).split('?')[0].split('#')[0];
  const at = clean.indexOf('/docs/');
  return at === -1 ? null : resolve(docs, clean.slice(at + '/docs/'.length));
}

let appCase = 0;

async function setupApp({
  controller = null,
  session = makeStorage(),
  search = '',
  seedProgress = false,
  heldSpeech = null,
} = {}) {
  const storage = makeStorage();
  if (seedProgress) {
    const seeded = createProgressStore({ storage }).update((state) => ({
      ...state,
      starsEarned: state.starsEarned + 2,
      completedLessons: [...new Set([...state.completedLessons, 'ar1/u1-meem'])],
    }));
    assert.equal(seeded, true, 'the progress could not be seeded');
  }
  const container = makeContainer(controller);
  const reloads = [];
  setGlobal('window', { localStorage: storage, addEventListener() {}, removeEventListener() {} });
  setGlobal('localStorage', storage);
  setGlobal('sessionStorage', session);
  setGlobal('navigator', { userActivation: { hasBeenActive: false }, serviceWorker: container });
  setGlobal('speechSynthesis', {
    getVoices: () => [{ name: 'Arabic', lang: 'ar-SA', localService: true }],
    speak(utterance) {
      // heldSpeech: the test decides when each utterance ends
      if (heldSpeech) {
        heldSpeech.push(utterance);
        return;
      }
      setTimeout(() => {
        if (typeof utterance.onend === 'function') {
          utterance.onend();
        }
      }, 0);
    },
    cancel() {},
    addEventListener() {},
    removeEventListener() {},
  });
  setGlobal('SpeechSynthesisUtterance', class {
    constructor(text) {
      this.text = String(text);
    }
  });
  setGlobal('location', {
    search,
    reload() {
      reloads.push(true);
    },
  });
  setGlobal('fetch', async (url) => {
    const path = dataFilePath(url);
    // no recorded clips here: every phrase goes to the fake device voice
    if (!path || path.endsWith('/audio/manifest.json')) {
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
  const app = await import(`../../docs/engine/app.js?sw-update=${++appCase}`);
  const document = makeAppDocument();
  setGlobal('document', document);
  app.registerServiceWorker();
  await app.start();
  await waitFor(() => container.registered.length === 1, 'sw.js to be registered');
  return { document, storage, session, container, reloads };
}

function snapshot(storage) {
  return JSON.stringify([...storage.data.entries()].sort());
}

async function openFirstLesson(document) {
  const next = document.getElementById('next-lesson').querySelector('button');
  assert.ok(next, 'the next lesson button is missing');
  next.click();
  await waitFor(
    () => document.getElementById('lesson-screen').hidden === false,
    'the lesson screen to open',
  );
  assert.equal(document.getElementById('home-screen').hidden, true);
}

// ---- the required tests ----

test('sw update: the page reloads once on controllerchange, only on the home screen', async () => {
  const page = makePage({ controller: makeWorker(cacheOf(REV.v1)) });
  const v2 = makeWorker(cacheOf(REV.v2));
  page.container.takeOver(v2);
  await answered(v2);
  assert.equal(page.state.reloads, 1, 'on home the new version must be loaded once');
  assert.equal(page.storage.getItem(RELOAD_FLAG_KEY), short(REV.v2), 'the guard names the new version');

  const v3 = makeWorker(cacheOf(REV.v3));
  page.container.takeOver(v3);
  await answered(v3);
  page.updates.homeShown();
  page.updates.homeShown();
  assert.equal(page.state.reloads, 1, 'a page that already reloaded must not reload again');

  const away = makePage({ controller: makeWorker(cacheOf(REV.v1)), home: false });
  const away2 = makeWorker(cacheOf(REV.v2));
  away.container.takeOver(away2);
  await answered(away2);
  away.updates.homeShown();
  assert.equal(away.state.reloads, 0, 'not on home: no reload');
  assert.equal(away.storage.getItem(RELOAD_FLAG_KEY), null, 'no reload, so no guard flag');

  // the real app: on home, a takeover reloads once and the child's progress is untouched
  const app = await setupApp({ controller: makeWorker(cacheOf(REV.v1)), seedProgress: true });
  assert.equal(app.document.getElementById('home-screen').hidden, false);
  const progressBefore = snapshot(app.storage);
  const saved = JSON.parse(app.storage.getItem(PROGRESS_STORAGE_KEY));
  assert.equal(saved.starsEarned, 2);
  assert.ok(saved.completedLessons.includes('ar1/u1-meem'));

  const appV2 = makeWorker(cacheOf(REV.v2));
  app.container.takeOver(appV2);
  await waitFor(() => app.reloads.length === 1, 'the app to reload on home');
  await settle();
  assert.equal(app.reloads.length, 1, 'the app reloaded more than once');
  assert.equal(app.session.getItem(RELOAD_FLAG_KEY), short(REV.v2));
  assert.equal(snapshot(app.storage), progressBefore, 'the update changed the saved progress');
  assert.equal(app.storage.data.has(RELOAD_FLAG_KEY), false, 'the guard belongs in sessionStorage');
});

test('sw update: no reload during a lesson; it waits until home', async () => {
  // the real app: a takeover during a lesson waits, then home reloads once
  const app = await setupApp({ controller: makeWorker(cacheOf(REV.v1)) });
  await openFirstLesson(app.document);
  const v2 = makeWorker(cacheOf(REV.v2));
  app.container.takeOver(v2);
  await answered(v2);
  await settle(60);
  assert.equal(app.reloads.length, 0, 'reloaded in the middle of a lesson');
  assert.equal(app.document.getElementById('lesson-screen').hidden, false);

  app.document.getElementById('home-button').click();
  await waitFor(() => app.reloads.length === 1, 'the waiting reload once home is shown');
  assert.equal(app.session.getItem(RELOAD_FLAG_KEY), short(REV.v2));

  // lesson -> quiz -> review -> reward: never home, never a reload; then home: one reload
  const page = makePage({ controller: makeWorker(cacheOf(REV.v1)), home: false });
  const pageV2 = makeWorker(cacheOf(REV.v2));
  page.container.takeOver(pageV2);
  await answered(pageV2);
  for (let screen = 0; screen < 4; screen += 1) {
    page.updates.homeShown();
  }
  assert.equal(page.state.reloads, 0, 'reloaded away from home');
  assert.equal(page.updates.getStatus().waiting, true, 'the waiting update was forgotten');
  page.state.home = true;
  assert.equal(page.updates.homeShown(), true);
  assert.equal(page.state.reloads, 1);

  // the version answer comes late, after the child left home: the screen is checked again then
  const { asks, askVersion } = deferredAsk();
  const late = makePage({ controller: { id: 'v1' }, askVersion });
  const lateV2 = { id: 'v2' };
  late.container.takeOver(lateV2);
  const changeAsk = asks.find((ask) => ask.worker === lateV2);
  assert.ok(changeAsk, 'the new worker was not asked its version');
  late.updates.homeShown();
  assert.equal(late.state.reloads, 0, 'reloaded before the new version was known');
  late.state.home = false;
  changeAsk.resolve(short(REV.v2));
  await settle();
  assert.equal(late.state.reloads, 0, 'the late answer reloaded away from home');
  late.state.home = true;
  late.updates.homeShown();
  assert.equal(late.state.reloads, 1);
});

test('sw update: the first install does not reload the page', async () => {
  const page = makePage({ controller: null });
  const first = makeWorker(cacheOf(REV.v1));
  page.container.takeOver(first);
  await answered(first);
  page.updates.homeShown();
  assert.equal(page.state.reloads, 0, 'the first install reloaded the page');
  assert.equal(page.storage.getItem(RELOAD_FLAG_KEY), null);
  assert.deepEqual(page.updates.getStatus(), { running: short(REV.v1), waiting: false });

  // a real update later in the same page is still loaded
  const v2 = makeWorker(cacheOf(REV.v2));
  page.container.takeOver(v2);
  await answered(v2);
  assert.equal(page.state.reloads, 1, 'a real update after the first install was ignored');

  // a change to no controller at all is ignored
  const empty = makePage({ controller: makeWorker(cacheOf(REV.v1)) });
  await answered(empty.container.controller);
  empty.container.takeOver(null);
  empty.updates.homeShown();
  await settle();
  assert.equal(empty.state.reloads, 0);
  assert.equal(empty.updates.getStatus().waiting, false);

  // the real app, never controlled before: the first install's claim does not reload it
  const app = await setupApp({ controller: null });
  const appFirst = makeWorker(cacheOf(REV.v1));
  app.container.takeOver(appFirst);
  await answered(appFirst);
  await settle(60);
  assert.equal(app.reloads.length, 0, 'the app reloaded on its first install');
  assert.equal(app.session.getItem(RELOAD_FLAG_KEY), null);
});

test('sw update: the reload guard stops a second reload in the same session', async () => {
  const session = makeStorage();
  const page1 = makePage({ controller: makeWorker(cacheOf(REV.v1)), storage: session });
  const v2 = makeWorker(cacheOf(REV.v2));
  page1.container.takeOver(v2);
  await answered(v2);
  assert.equal(page1.state.reloads, 1);

  // the next page in the same tab session sees the same change again: the flag stops it
  const page2 = makePage({ controller: makeWorker(cacheOf(REV.v1)), storage: session });
  const v2again = makeWorker(cacheOf(REV.v2));
  page2.container.takeOver(v2again);
  await answered(v2again);
  page2.updates.homeShown();
  assert.equal(page2.state.reloads, 0, 'the same change reloaded twice in one session');

  // a later, different change is not blocked by the old flag
  const page3 = makePage({ controller: makeWorker(cacheOf(REV.v2)), storage: session });
  const v3 = makeWorker(cacheOf(REV.v3));
  page3.container.takeOver(v3);
  await answered(v3);
  assert.equal(page3.state.reloads, 1, 'a new version after the first was never loaded');
  assert.equal(session.getItem(RELOAD_FLAG_KEY), short(REV.v3));

  // two events for one change in one page: one reload
  const twice = makePage({ controller: makeWorker(cacheOf(REV.v1)) });
  const twiceA = makeWorker(cacheOf(REV.v2));
  const twiceB = makeWorker(cacheOf(REV.v2));
  twice.container.takeOver(twiceA);
  twice.container.takeOver(twiceB);
  await answered(twiceA);
  await answered(twiceB);
  twice.updates.homeShown();
  assert.equal(twice.state.reloads, 1);

  // a flag that cannot be kept means no reload at all (an unguarded reload could loop)
  const throwing = {
    getItem() {
      return null;
    },
    setItem() {
      throw new Error('quota');
    },
  };
  const forgetting = {
    getItem() {
      return null;
    },
    setItem() {},
  };
  for (const [label, storage] of [['throws', throwing], ['forgets', forgetting], ['missing', null]]) {
    const page = makePage({ controller: makeWorker(cacheOf(REV.v1)), storage });
    const worker = makeWorker(cacheOf(REV.v2));
    page.container.takeOver(worker);
    await answered(worker);
    page.updates.homeShown();
    assert.equal(page.state.reloads, 0, `sessionStorage ${label}: reloaded without a guard`);
  }

  // the real app reads the flag from sessionStorage
  const preset = makeStorage();
  preset.setItem(RELOAD_FLAG_KEY, short(REV.v2));
  const app = await setupApp({ controller: makeWorker(cacheOf(REV.v1)), session: preset });
  const appV2 = makeWorker(cacheOf(REV.v2));
  app.container.takeOver(appV2);
  await answered(appV2);
  await settle(60);
  assert.equal(app.reloads.length, 0, 'the app ignored the sessionStorage guard');
});

test('diag: shows the running version and whether a new version is waiting', async () => {
  assert.equal(versionFromCacheName(cacheOf(REV.v1)), short(REV.v1));
  assert.equal(versionFromCacheName(`${cacheOf(REV.v1)}--staging`), null);
  assert.equal(versionFromCacheName(`other-app-v1-${REV.v1}`), null);
  assert.equal(versionFromCacheName(null), null);

  // the panel lines
  const { document } = createFakeDom();
  let status = { running: 'abcdef123456', waiting: false };
  let listener = null;
  const fakeUpdates = {
    getStatus: () => status,
    subscribe(fn) {
      listener = fn;
      return () => {
        listener = null;
      };
    },
  };
  const diag = mountDiag({ document, synth: null, updates: fakeUpdates });
  const versionLine = document.getElementById('diag-version');
  const waitingLine = document.getElementById('diag-update-waiting');
  assert.equal(versionLine.textContent, 'version: abcdef123456');
  assert.equal(waitingLine.textContent, 'new version waiting: no');
  status = { running: 'abcdef123456', waiting: true };
  listener(status);
  assert.equal(waitingLine.textContent, 'new version waiting: yes');
  diag.__diagCleanup();
  assert.equal(listener, null, 'diag kept listening after cleanup');

  const { document: bare } = createFakeDom();
  mountDiag({ document: bare, synth: null });
  assert.equal(bare.getElementById('diag-version').textContent, 'version: unknown');
  assert.equal(bare.getElementById('diag-update-waiting').textContent, 'new version waiting: no');

  // the status: the version RUNNING in the page stays until the page reloads
  const page = makePage({ controller: makeWorker(cacheOf(REV.v1)), home: false });
  await waitFor(() => page.updates.getStatus().running === short(REV.v1), 'the running version');
  assert.deepEqual(page.updates.getStatus(), { running: short(REV.v1), waiting: false });
  const v2 = makeWorker(cacheOf(REV.v2));
  page.container.takeOver(v2);
  await answered(v2);
  assert.deepEqual(page.updates.getStatus(), { running: short(REV.v1), waiting: true });

  const idle = makePage({ controller: makeWorker(cacheOf(REV.v1)) });
  await waitFor(() => idle.updates.getStatus().running === short(REV.v1), 'the running version');
  idle.updates.attach({ waiting: { state: 'installed' }, addEventListener() {} });
  assert.equal(idle.updates.getStatus().waiting, true, 'a waiting worker was not reported');
  idle.updates.attach({ waiting: null, addEventListener() {} });
  assert.equal(idle.updates.getStatus().waiting, false);

  // end to end: ?diag=1 on the real app, controlled by the real sw.js
  const realWorker = makeRealWorker();
  const expected = `version: ${String(realWorker.revision).slice(0, 12)}`;
  assert.match(expected, /^version: [0-9a-f]{12}$/);
  const app = await setupApp({ controller: realWorker, search: '?diag=1' });
  await waitFor(() => Boolean(app.document.getElementById('diag-version')), 'the diag panel');
  const appVersion = app.document.getElementById('diag-version');
  const appWaiting = app.document.getElementById('diag-update-waiting');
  await waitFor(() => appVersion.textContent === expected, `"${expected}"`);
  assert.equal(appWaiting.textContent, 'new version waiting: no');

  await openFirstLesson(app.document);
  const appV2 = makeWorker(cacheOf(REV.v2));
  app.container.takeOver(appV2);
  await waitFor(() => appWaiting.textContent === 'new version waiting: yes', 'the waiting line');
  assert.equal(appVersion.textContent, expected, 'diag showed the new version before it runs');
  assert.equal(app.reloads.length, 0);
});

// ---- extra: a worker that never answers ----

test('sw update: a worker that does not answer still reloads once, under the "unknown" guard', async () => {
  assert.equal(await askWorkerVersion(makeWorker(cacheOf(REV.v1), { answers: false }), { timeoutMs: 20 }), null);
  assert.equal(await askWorkerVersion({ postMessage() { throw new Error('gone'); } }, { timeoutMs: 20 }), null);

  const session = makeStorage();
  const askVersion = (worker) => askWorkerVersion(worker, { timeoutMs: 20 });
  const page = makePage({ controller: makeWorker(cacheOf(REV.v1), { answers: false }), storage: session, askVersion });
  const silent = makeWorker(cacheOf(REV.v2), { answers: false });
  page.container.takeOver(silent);
  await waitFor(() => page.state.reloads === 1, 'the reload after the timeout');
  assert.equal(session.getItem(RELOAD_FLAG_KEY), 'unknown');

  const next = makePage({ controller: makeWorker(cacheOf(REV.v1), { answers: false }), storage: session, askVersion });
  next.container.takeOver(makeWorker(cacheOf(REV.v2), { answers: false }));
  await settle(80);
  next.updates.homeShown();
  assert.equal(next.state.reloads, 0, 'an unknown version reloaded twice in one session');
});

// ---- 18x: the home reload waits until the audio is idle (at most 4 s) ----

function createFakeTimers() {
  let now = 0;
  let nextId = 0;
  const timers = new Map();
  return {
    now: () => now,
    pending: () => timers.size,
    setTimeout(handler, delay) {
      const id = ++nextId;
      timers.set(id, { handler, at: now + Math.max(0, Number(delay) || 0) });
      return id;
    },
    clearTimeout(id) {
      timers.delete(id);
    },
    advance(ms) {
      now += Math.max(0, Number(ms) || 0);
      let ran = true;
      while (ran) {
        ran = false;
        const due = [...timers.entries()]
          .filter(([, timer]) => timer.at <= now)
          .sort((a, b) => a[1].at - b[1].at || a[0] - b[0]);
        for (const [id, timer] of due) {
          if (!timers.has(id)) {
            continue;
          }
          timers.delete(id);
          timer.handler();
          ran = true;
        }
      }
    },
  };
}

// The injected audio dependency: busy (the word is being spoken) until finish().
function makeWordAudio() {
  const state = { busy: true, handlers: [] };
  return {
    state,
    isIdle: () => !state.busy,
    whenIdle(handler) {
      const entry = { handler };
      state.handlers.push(entry);
      return () => {
        state.handlers = state.handlers.filter((other) => other !== entry);
      };
    },
    finish() {
      state.busy = false;
      const handlers = state.handlers;
      state.handlers = [];
      for (const entry of handlers) {
        entry.handler();
      }
    },
    speakAgain() {
      state.busy = true;
    },
  };
}

function makeWaitingPage({ audioIdle, timers, home = true, storage = makeStorage() }) {
  const container = makeContainer({ version: short(REV.v1) });
  const state = { home, reloads: 0 };
  const updates = createSwUpdate({
    container,
    storage,
    reload: () => {
      state.reloads += 1;
    },
    isHome: () => state.home,
    askVersion: (worker) => Promise.resolve(worker.version),
    audioIdle,
    setTimer: timers.setTimeout,
    clearTimer: timers.clearTimeout,
  });
  return { container, storage, state, updates };
}

const newWorker = () => ({ version: short(REV.v2) });

function makeClipPlayer(src) {
  const listeners = {};
  const player = {
    src,
    currentTime: 0,
    pauseCalls: 0,
    onended: null,
    onerror: null,
    onplaying: null,
    addEventListener(type, handler) {
      (listeners[type] ||= []).push(handler);
    },
    removeEventListener(type, handler) {
      listeners[type] = (listeners[type] || []).filter((entry) => entry !== handler);
    },
    play() {
      return Promise.resolve();
    },
    pause() {
      player.pauseCalls += 1;
    },
    fire(type) {
      const handler = player[`on${type}`];
      if (typeof handler === 'function') {
        handler({ type });
      }
      for (const entry of [...(listeners[type] || [])]) {
        entry({ type });
      }
    },
    finish() {
      player.fire('ended');
    },
  };
  return player;
}

test('sw update: the home reload waits until the spoken word has finished', async () => {
  // «الرئيسية» is still being spoken when the new version is known: no reload until it ends
  {
    const timers = createFakeTimers();
    const word = makeWordAudio();
    const page = makeWaitingPage({ audioIdle: word, timers });
    page.container.takeOver(newWorker());
    await settle();
    assert.equal(page.state.reloads, 0, 'reloaded over the spoken word');
    assert.equal(page.updates.homeShown(), true, 'the reload was not decided');
    page.updates.homeShown();
    assert.equal(word.state.handlers.length, 1, 'a second wait was started for the same change');
    timers.advance(1500);
    assert.equal(page.state.reloads, 0, 'reloaded while the word was still spoken');
    assert.equal(page.storage.getItem(RELOAD_FLAG_KEY), null, 'the guard was set long before the reload');
    word.finish();
    assert.equal(page.state.reloads, 1, 'no reload once the word had finished');
    assert.equal(page.storage.getItem(RELOAD_FLAG_KEY), short(REV.v2));
    timers.advance(10000);
    page.updates.homeShown();
    assert.equal(page.state.reloads, 1, 'reloaded twice for one change');
  }

  // the child leaves home before the word ends: no reload then; the next home waits again
  {
    const timers = createFakeTimers();
    const word = makeWordAudio();
    const page = makeWaitingPage({ audioIdle: word, timers });
    page.container.takeOver(newWorker());
    await settle();
    page.state.home = false;
    word.finish();
    timers.advance(5000);
    assert.equal(page.state.reloads, 0, 'reloaded away from home');
    assert.equal(page.updates.getStatus().waiting, true, 'the waiting update was forgotten');
    page.state.home = true;
    word.speakAgain();
    page.updates.homeShown();
    assert.equal(page.state.reloads, 0, 'did not wait for the word the second time');
    word.finish();
    assert.equal(page.state.reloads, 1);
  }

  // with the REAL audio module: the home clip plays to its end, then the page reloads
  {
    const timers = createFakeTimers();
    const players = [];
    const audio = createAudio({
      synth: null,
      Utterance: null,
      createPlayer: (src) => {
        const player = makeClipPlayer(src);
        players.push(player);
        return player;
      },
      setTimer: timers.setTimeout,
      clearTimer: timers.clearTimeout,
    });
    audio.setSource((text) => (text === 'الرئيسية' ? { file: 'audio/stella/ui/home.mp3', seconds: 0.735 } : null));
    const page = makeWaitingPage({ audioIdle: audio, timers });
    page.container.takeOver(newWorker());
    // the home button (docs/engine/app.js): the word starts, then home is shown
    const spoken = audio.speak('الرئيسية');
    page.updates.homeShown();
    await settle();
    timers.advance(0);
    assert.equal(players.length, 1);
    assert.equal(page.state.reloads, 0, 'reloaded before the word could play');
    players[0].fire('playing');
    timers.advance(700);
    assert.equal(page.state.reloads, 0, 'reloaded while the word was playing');
    players[0].finish();
    assert.deepEqual(await spoken, { status: 'done' });
    timers.advance(0);
    assert.equal(page.state.reloads, 1, 'no reload after the word ended');
    assert.equal(players[0].pauseCalls, 0, 'the word was cut off');
  }

  // the real app (docs/engine/app.js gives sw-update its audio module): a home button press while the
  // new version arrives reloads only after «الرئيسية» has ended
  {
    const held = [];
    const app = await setupApp({ controller: makeWorker(cacheOf(REV.v1)), heldSpeech: held });
    await settle();
    for (const utterance of held.splice(0)) {
      if (typeof utterance.onend === 'function') {
        utterance.onend();
      }
    }
    await settle();
    assert.equal(app.document.getElementById('home-screen').hidden, false);
    const v2 = makeWorker(cacheOf(REV.v2));
    app.container.takeOver(v2);
    app.document.getElementById('quiz-home-button').click();
    await answered(v2);
    await waitFor(() => held.some((utterance) => utterance.text === 'الرئيسية'), '«الرئيسية» to be spoken');
    await settle(100);
    assert.equal(app.reloads.length, 0, 'the app reloaded over «الرئيسية»');
    const word = held.find((utterance) => utterance.text === 'الرئيسية');
    word.onend();
    await waitFor(() => app.reloads.length === 1, 'the reload once «الرئيسية» ended', 2000);
    assert.equal(app.session.getItem(RELOAD_FLAG_KEY), short(REV.v2));
  }
});

test('sw update: the home reload happens anyway after 4 s if the audio never goes idle', async () => {
  {
    const timers = createFakeTimers();
    const word = makeWordAudio();
    const page = makeWaitingPage({ audioIdle: word, timers });
    page.container.takeOver(newWorker());
    await settle();
    timers.advance(3999);
    assert.equal(page.state.reloads, 0, 'did not wait for the audio');
    timers.advance(1);
    assert.equal(page.state.reloads, 1, 'no reload 4 s later');
    assert.equal(page.storage.getItem(RELOAD_FLAG_KEY), short(REV.v2));
    assert.equal(word.state.handlers.length, 0, 'still listening for idle after the reload');
    word.finish();
    timers.advance(10000);
    assert.equal(page.state.reloads, 1, 'reloaded twice for one change');
  }

  // away from home at 4 s: home only; the next home waits again, at most 4 s
  {
    const timers = createFakeTimers();
    const word = makeWordAudio();
    const page = makeWaitingPage({ audioIdle: word, timers });
    page.container.takeOver(newWorker());
    await settle();
    page.state.home = false;
    timers.advance(4000);
    assert.equal(page.state.reloads, 0, 'reloaded away from home');
    page.state.home = true;
    page.updates.homeShown();
    timers.advance(3999);
    assert.equal(page.state.reloads, 0);
    timers.advance(1);
    assert.equal(page.state.reloads, 1);
  }

  // an audio dependency that throws cannot block the reload
  {
    const timers = createFakeTimers();
    const broken = {
      whenIdle() {
        throw new Error('broken');
      },
    };
    const page = makeWaitingPage({ audioIdle: broken, timers });
    page.container.takeOver(newWorker());
    await settle();
    assert.equal(page.state.reloads, 0);
    timers.advance(4000);
    assert.equal(page.state.reloads, 1);
  }
});

// ---- 20i: the page asks the registration for an update when it comes back to the front ----

function makeUpdateCheck(timers) {
  return createUpdateCheck({
    now: () => timers.now(),
    setTimer: timers.setTimeout,
    clearTimer: timers.clearTimeout,
  });
}

function makeRegistration() {
  const calls = { update: 0 };
  return {
    calls,
    update() {
      calls.update += 1;
      return Promise.resolve();
    },
  };
}

test('update check: coming back to the front asks the registration for an update', async () => {
  assert.equal(UPDATE_CHECK_MIN_GAP_MS, 10000);
  const timers = createFakeTimers();
  const registration = makeRegistration();
  const check = makeUpdateCheck(timers);

  // no registration yet: a visible page must never call update()
  check.setVisible(true);
  assert.equal(registration.calls.update, 0, 'asked before the registration existed');
  check.setRegistration(registration);
  assert.equal(registration.calls.update, 0, 'attaching a registration must not ask by itself');

  // the page was visible; it goes away and comes back to the front
  check.setVisible(false);
  check.setVisible(true);
  assert.equal(registration.calls.update, 1, 'coming back to the front did not ask for an update');
  assert.equal(check.isVisible(), true);

  // a hidden page is not asking on its own
  const hiddenTimers = createFakeTimers();
  const hiddenReg = makeRegistration();
  const hidden = makeUpdateCheck(hiddenTimers);
  hidden.setRegistration(hiddenReg);
  hiddenTimers.advance(UPDATE_CHECK_INTERVAL_MS * 3);
  assert.equal(hiddenReg.calls.update, 0, 'asked while hidden');

  // the real app wires document.visibilitychange to the checker
  const app = await setupApp({ controller: makeWorker(cacheOf(REV.v1)) });
  const reg = app.container.registration;
  const before = reg.updateCalls;
  const setVisibility = (state) => {
    app.document.visibilityState = state;
    for (const handler of [...(app.document.listeners.get('visibilitychange') || [])]) {
      handler({ type: 'visibilitychange' });
    }
  };
  setVisibility('hidden');
  setVisibility('visible');
  assert.equal(reg.updateCalls, before + 1, 'the real app did not ask on coming back to the front');
  setVisibility('hidden');
});

test('update check: no second ask within 10 s, and asks again after', () => {
  const timers = createFakeTimers();
  const registration = makeRegistration();
  const check = makeUpdateCheck(timers);

  check.setRegistration(registration);
  check.setVisible(false);
  check.setVisible(true);
  assert.equal(registration.calls.update, 1);

  const comeBack = () => {
    check.setVisible(false);
    check.setVisible(true);
  };

  timers.advance(UPDATE_CHECK_MIN_GAP_MS - 1);
  comeBack();
  assert.equal(registration.calls.update, 1, 'asked again within 10 s');

  timers.advance(1);
  comeBack();
  assert.equal(registration.calls.update, 2, 'did not ask again 10 s after the last ask');

  timers.advance(UPDATE_CHECK_MIN_GAP_MS - 1);
  comeBack();
  assert.equal(registration.calls.update, 2, 'asked again less than 10 s after the second ask');
});

test('update check: asks once an hour while visible and never while hidden', () => {
  const timers = createFakeTimers();
  const registration = makeRegistration();
  const check = makeUpdateCheck(timers);

  check.setRegistration(registration);
  check.setVisible(true);
  assert.equal(registration.calls.update, 1, 'the first visible ask');

  timers.advance(UPDATE_CHECK_INTERVAL_MS);
  assert.equal(registration.calls.update, 2, 'no ask after one visible hour');

  timers.advance(UPDATE_CHECK_INTERVAL_MS);
  assert.equal(registration.calls.update, 3, 'not one ask per visible hour');

  timers.advance(UPDATE_CHECK_INTERVAL_MS - 1);
  assert.equal(registration.calls.update, 3, 'asked before another hour had passed');

  // hide: the hourly timer must not run, however long the page stays away
  check.setVisible(false);
  const beforeHidden = registration.calls.update;
  timers.advance(UPDATE_CHECK_INTERVAL_MS * 3);
  assert.equal(registration.calls.update, beforeHidden, 'asked while hidden');
  assert.equal(timers.pending(), 0, 'a timer survived while the page was hidden');

  // coming back asks at once and restarts the hourly timer
  check.setVisible(true);
  assert.equal(registration.calls.update, beforeHidden + 1, 'coming back did not ask');
  timers.advance(UPDATE_CHECK_INTERVAL_MS);
  assert.equal(registration.calls.update, beforeHidden + 2, 'the hourly timer did not restart');
});

test('update check: a failed or offline update stays silent', async () => {
  const errors = [];
  const originalError = console.error;
  const originalWarn = console.warn;
  console.error = (...args) => errors.push(['error', ...args]);
  console.warn = (...args) => errors.push(['warn', ...args]);
  try {
    // update() throws synchronously (offline): setVisible must not throw
    const throwTimers = createFakeTimers();
    const throwing = {
      update() {
        throw new Error('offline');
      },
    };
    const throwCheck = makeUpdateCheck(throwTimers);
    throwCheck.setRegistration(throwing);
    assert.doesNotThrow(() => throwCheck.setVisible(true), 'an offline update escaped');
    assert.equal(throwTimers.pending(), 1, 'the hourly timer was not kept after a failed ask');

    // update() rejects (offline): the rejection is handled, not reported
    const rejectTimers = createFakeTimers();
    const rejecting = {
      update() {
        return Promise.reject(new Error('offline'));
      },
    };
    const rejectCheck = makeUpdateCheck(rejectTimers);
    rejectCheck.setRegistration(rejecting);
    assert.doesNotThrow(() => rejectCheck.setVisible(true), 'an offline update escaped');
    await settle(30);

    assert.deepEqual(errors, [], 'a failed update was not silent');
  } finally {
    console.error = originalError;
    console.warn = originalWarn;
  }
});
