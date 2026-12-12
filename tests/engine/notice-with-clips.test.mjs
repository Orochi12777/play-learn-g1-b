import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FakeDocument } from '../support/fake-dom.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const docs = resolve(root, 'docs');
const indexHtml = readFileSync(resolve(docs, 'index.html'), 'utf8');

const flush = () => new Promise((resolveFlush) => setImmediate(resolveFlush));
const sleep = (ms) => new Promise((resolveSleep) => setTimeout(resolveSleep, ms));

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

  const arabicLine = indexHtml.match(
    /<p class="no-voice-notice-arabic"[^>]*>([\s\S]*?)<\/p>/,
  );
  const englishLine = indexHtml.match(
    /<p class="no-voice-notice-english"[^>]*>([\s\S]*?)<\/p>/,
  );
  for (const match of indexHtml.matchAll(/\bid="([^"]+)"/g)) {
    const element = document.createElement('div');
    element.setAttribute('id', match[1]);
    if (match[1] === 'no-voice-notice') {
      element.hidden = true;
      const arabic = arabicLine ? arabicLine[1] : '';
      const english = englishLine ? englishLine[1].replace(/&gt;/g, '>') : '';
      element.textContent = `${arabic}${english}`;
    }
    document.body.append(element);
  }
  return document;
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

function makeFailingAudio() {
  const state = { created: [], errors: [], plays: 0 };
  class FailingAudio {
    constructor(src) {
      this.src = String(src);
      this.currentTime = 0;
      this.onended = null;
      this.onerror = null;
      this.listeners = { ended: [], error: [] };
      state.created.push(this);
    }

    addEventListener(type, handler) {
      if (!this.listeners[type]) {
        this.listeners[type] = [];
      }
      this.listeners[type].push(handler);
    }

    removeEventListener(type, handler) {
      const list = this.listeners[type];
      if (!list) {
        return;
      }
      this.listeners[type] = list.filter((entry) => entry !== handler);
    }

    play() {
      state.plays += 1;
      setTimeout(() => {
        state.errors.push(this.src);
        const event = { type: 'error' };
        if (typeof this.onerror === 'function') {
          this.onerror(event);
        }
        for (const handler of [...(this.listeners.error || [])]) {
          handler(event);
        }
      }, 0);
      return Promise.resolve();
    }

    pause() {}
  }
  return { Audio: FailingAudio, state };
}

let appCase = 0;

async function setupApp({ voices = [], manifestFails = false, AudioClass = null } = {}) {
  const storage = makeStorage();
  const synth = {
    getVoices() {
      return voices.slice();
    },
    speak(utterance) {
      setTimeout(() => {
        if (typeof utterance.onend === 'function') {
          utterance.onend();
        }
      }, 0);
    },
    cancel() {},
    addEventListener() {},
    removeEventListener() {},
  };
  class Utterance {
    constructor(text) {
      this.text = String(text);
    }
  }

  setGlobal('window', {
    localStorage: storage,
    addEventListener() {},
    removeEventListener() {},
  });
  setGlobal('localStorage', storage);
  setGlobal('navigator', { userActivation: { hasBeenActive: false } });
  setGlobal('speechSynthesis', synth);
  setGlobal('SpeechSynthesisUtterance', Utterance);
  setGlobal('location', { search: '' });
  if (AudioClass) {
    setGlobal('Audio', AudioClass);
  } else {
    Reflect.deleteProperty(globalThis, 'Audio');
  }
  setGlobal('fetch', async (url) => {
    const path = dataFilePath(url);
    if (!path || (manifestFails && path.endsWith('/audio/manifest.json'))) {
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
  const app = await import(`../../docs/engine/app.js?notice-clips=${++appCase}`);
  const document = makeAppDocument();
  setGlobal('document', document);
  await app.start();
  return { document, storage };
}

async function waitFor(predicate, label, timeout = 5000) {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    if (predicate()) {
      return;
    }
    await sleep(5);
  }
  assert.ok(predicate(), `timed out waiting for ${label}`);
}

async function openFirstLesson(document) {
  const next = document.getElementById('next-lesson').querySelector('button');
  assert.ok(next, 'the next lesson button is missing');
  next.click();
  await waitFor(
    () => document.getElementById('lesson-screen').hidden === false,
    'the lesson screen to open',
  );
}

async function returnHome(document) {
  document.getElementById('home-button').click();
  await waitFor(
    () => document.getElementById('home-screen').hidden === false,
    'the home screen to return',
  );
}

test('notice: hidden when the clips are ready even without an Arabic voice', async () => {
  const { document } = await setupApp({ voices: [] });
  const notice = document.getElementById('no-voice-notice');
  assert.ok(notice, 'the no-voice notice is missing');
  await sleep(3200);
  assert.equal(
    notice.hidden,
    true,
    'the notice appeared even though the recorded clips are ready',
  );
  await flush();
  assert.equal(notice.hidden, true, 'the notice appeared later');
});

test('notice: shown when the manifest cannot load and there is no Arabic voice', async () => {
  const { document } = await setupApp({ voices: [], manifestFails: true });
  const notice = document.getElementById('no-voice-notice');
  assert.ok(notice, 'the no-voice notice is missing');
  await waitFor(
    () => notice.hidden === false,
    'the no-voice notice after the manifest failed',
  );
});

test('notice: shown after a clip fails and there is no Arabic voice', async () => {
  const { Audio, state } = makeFailingAudio();
  const { document } = await setupApp({ voices: [], AudioClass: Audio });
  const notice = document.getElementById('no-voice-notice');
  assert.ok(notice, 'the no-voice notice is missing');
  await sleep(3200);
  assert.equal(notice.hidden, true, 'the notice appeared before any clip failed');

  await openFirstLesson(document);
  await waitFor(() => state.errors.length > 0, 'a clip to fail');
  await returnHome(document);
  assert.equal(
    notice.hidden,
    false,
    'the notice stayed hidden after a clip failed with no Arabic voice',
  );
});

test('notice: is outside the home screen so a clip failure shows during a lesson', () => {
  const homeStart = indexHtml.indexOf('<section id="home-screen"');
  const homeEnd = indexHtml.indexOf('</section>', homeStart);
  assert.ok(homeStart >= 0 && homeEnd > homeStart, 'the home screen is missing');
  assert.doesNotMatch(
    indexHtml.slice(homeStart, homeEnd),
    /id="no-voice-notice"/,
    'the notice sits inside the home screen, so it is invisible while a lesson is open',
  );
  assert.equal(
    (indexHtml.match(/id="no-voice-notice"/g) || []).length,
    1,
    'the notice must exist exactly once',
  );
});

test('notice: hidden when there is an Arabic voice even if a clip failed', async () => {
  const { Audio, state } = makeFailingAudio();
  const { document } = await setupApp({
    voices: [{ name: 'Arabic', lang: 'ar-SA', localService: true }],
    AudioClass: Audio,
  });
  const notice = document.getElementById('no-voice-notice');
  assert.ok(notice, 'the no-voice notice is missing');
  await flush();
  assert.equal(notice.hidden, true, 'the notice appeared despite an Arabic voice');

  await openFirstLesson(document);
  await waitFor(() => state.errors.length > 0, 'a clip to fail');
  await returnHome(document);
  assert.equal(
    notice.hidden,
    true,
    'the notice appeared after a clip failed even though an Arabic voice exists',
  );
});
