import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createAudio } from '../../docs/engine/audio.js';
import { mountDiag } from '../../docs/engine/diag.js';
import { FakeDocument, createFakeDom } from '../support/fake-dom.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const docs = resolve(root, 'docs');
const indexHtml = readFileSync(resolve(docs, 'index.html'), 'utf8');
const appSource = readFileSync(resolve(docs, 'engine/app.js'), 'utf8');

const flush = () => new Promise((resolveFlush) => setImmediate(resolveFlush));

function setGlobal(name, value) {
  Object.defineProperty(globalThis, name, {
    value,
    writable: true,
    configurable: true,
    enumerable: true,
  });
}

class FakeUtterance {
  constructor(text) {
    this.text = String(text);
    this.lang = '';
    this.voice = null;
    this.onstart = null;
    this.onend = null;
    this.onerror = null;
    this.listeners = { start: [], end: [], error: [] };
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

  fire(type, event = {}) {
    const value = { type, ...event };
    const handler = this[`on${type}`];
    if (typeof handler === 'function') {
      handler(value);
    }
    for (const entry of [...(this.listeners[type] || [])]) {
      entry(value);
    }
  }
}

function makeSynth({ voices = [], onSpeak = null } = {}) {
  let voiceList = voices.slice();
  const listeners = new Map();
  const synth = {
    spoken: [],
    getVoices() {
      return voiceList.slice();
    },
    addEventListener(type, handler) {
      if (!listeners.has(type)) {
        listeners.set(type, []);
      }
      listeners.get(type).push(handler);
    },
    removeEventListener(type, handler) {
      const list = listeners.get(type);
      if (!list) {
        return;
      }
      listeners.set(type, list.filter((entry) => entry !== handler));
    },
    setVoices(next) {
      voiceList = next.slice();
      for (const handler of [...(listeners.get('voiceschanged') || [])]) {
        handler({ type: 'voiceschanged' });
      }
    },
    speak(utterance) {
      synth.spoken.push(utterance);
      if (typeof onSpeak === 'function') {
        onSpeak(utterance, synth.spoken.length);
      }
    },
    cancel() {},
  };
  return synth;
}

function speechLogTexts(document) {
  const log = document.getElementById('diag-speech-log');
  assert.ok(log, 'the diagnostics speech log is missing');
  return log.children.map((entry) => entry.textContent);
}

test('diag: nothing loads without ?diag=1', () => {
  assert.doesNotMatch(indexHtml, /diag\.js/);
  assert.doesNotMatch(indexHtml, /id="diag"/);

  assert.doesNotMatch(
    appSource,
    /^\s*import\b[^;]*diag\.js/m,
    'engine/diag.js must never be a static import',
  );
  const guard = appSource.indexOf(".get('diag') === '1'");
  const dynamicImport = appSource.indexOf("import('./diag.js')");
  assert.notEqual(guard, -1, 'the diag=1 guard is missing');
  assert.notEqual(dynamicImport, -1, 'the diagnostics module is never imported');
  assert.ok(
    dynamicImport > guard,
    'the diagnostics module must only be imported after the diag=1 check',
  );
  assert.match(
    appSource,
    /if\s*\(!diagRequested\(\)\)\s*\{\s*return;/,
    'the dynamic import has no early return without diag=1',
  );
});

test('diag: lists the voices and says whether an Arabic voice exists', () => {
  const { document } = createFakeDom();
  const synth = makeSynth({
    voices: [
      { name: 'test-ar', lang: 'ar-SA', localService: true },
      { name: 'English', lang: 'en-US', localService: false },
    ],
  });
  const diag = mountDiag({ document, synth });
  assert.ok(diag, 'the diagnostics page was not mounted');
  assert.equal(diag.id, 'diag');
  assert.equal(diag.hidden, false);
  assert.equal(diag.getAttribute('data-arabic-voice'), 'yes');

  const text = diag.textContent;
  for (const expected of ['test-ar', 'ar-SA', 'local', 'English', 'en-US', 'remote']) {
    assert.ok(text.includes(expected), `the voice list is missing ${expected}`);
  }

  const { document: englishOnly } = createFakeDom();
  const noArabic = mountDiag({
    document: englishOnly,
    synth: makeSynth({ voices: [{ name: 'English', lang: 'en-GB', localService: true }] }),
  });
  assert.equal(noArabic.getAttribute('data-arabic-voice'), 'no');
});

test('diag: the speak test shows start, end and error kinds', () => {
  const { document } = createFakeDom();
  setGlobal('navigator', {
    userAgent: 'diag-test',
    userActivation: { hasBeenActive: true },
  });
  const synth = makeSynth({
    voices: [{ name: 'test-ar', lang: 'ar-SA', localService: true }],
    onSpeak(utterance, count) {
      if (count === 1) {
        utterance.fire('start');
        utterance.fire('end');
      } else if (count === 2) {
        utterance.fire('start');
        utterance.fire('error', { error: 'not-allowed' });
      } else {
        utterance.fire('start');
        utterance.fire('error', {});
      }
    },
  });
  const diag = mountDiag({
    document,
    synth,
    Utterance: FakeUtterance,
    navigator: globalThis.navigator,
  });
  const button = document.getElementById('diag-speak-test');
  assert.ok(button, 'the speak test button is missing');
  const firstSpeech = document.getElementById('diag-first-speech');
  assert.equal(firstSpeech.textContent, 'first speech: not yet');

  button.click();
  assert.ok(firstSpeech.textContent.includes('after a tap'), 'the first speech did not change');

  button.click();
  button.click();

  assert.equal(synth.spoken[0].text, 'مَرْحَبًا');
  assert.equal(synth.spoken[0].lang, 'ar-SA');
  assert.ok(synth.spoken[0].voice, 'the Arabic voice was not used');
  assert.equal(synth.spoken[0].voice.name, 'test-ar');
  assert.deepEqual(speechLogTexts(document), [
    'start',
    'end',
    'start',
    'error:not-allowed',
    'start',
    'error:unknown',
  ]);
  assert.match(diag.textContent, /data-arabic-voice|test-ar/);
});

test('diag: the pointer pad counts pointer events by type', () => {
  const { document } = createFakeDom();
  const synth = makeSynth({ voices: [] });
  mountDiag({ document, synth });
  const pad = document.getElementById('diag-pad');
  const log = document.getElementById('diag-pointer-log');
  const ink = document.getElementById('diag-ink');
  assert.ok(pad, 'the pointer pad is missing');
  assert.ok(ink, 'the pointer ink layer is missing');
  pad.getBoundingClientRect = () => ({ left: 10, top: 20, width: 200, height: 200 });

  pad.dispatchEvent({ type: 'pointerdown', pointerType: 'touch', pointerId: 1, clientX: 20, clientY: 30 });
  for (let index = 1; index <= 6; index += 1) {
    pad.dispatchEvent({
      type: 'pointermove',
      pointerType: 'touch',
      pointerId: 1,
      clientX: 20 + index * 5,
      clientY: 30 + index * 4,
    });
  }
  pad.dispatchEvent({ type: 'pointerup', pointerType: 'touch', pointerId: 1, clientX: 50, clientY: 54 });

  assert.equal(
    log.textContent,
    'touch pointerdown 1 pointermove 6 pointerup 1 pointercancel 0',
  );
  assert.ok(ink.getAttribute('points').split(' ').length >= 7, 'the finger line was not drawn');

  pad.dispatchEvent({ type: 'pointercancel', pointerType: 'touch', pointerId: 1, clientX: 50, clientY: 54 });
  assert.equal(
    log.textContent,
    'touch pointerdown 1 pointermove 6 pointerup 1 pointercancel 1',
  );
});

test('audio: speech error kinds and the first speech after a tap are recorded', async () => {
  const synth = makeSynth({
    voices: [{ name: 'Arabic', lang: 'ar-SA', localService: true }],
  });
  setGlobal('navigator', { userActivation: { hasBeenActive: true } });
  const audio = createAudio({ synth, Utterance: FakeUtterance });
  assert.deepEqual(audio.getSpeechReport(), { errors: [], firstSpeechAfterTap: null });

  const seen = [];
  const unsubscribe = audio.subscribeSpeechReport((report) => seen.push(report));
  const first = audio.speak('one');
  await flush();
  synth.spoken[0].fire('error', { error: 'not-allowed' });
  assert.deepEqual(await first, { status: 'error' });
  assert.deepEqual(audio.getSpeechReport(), {
    errors: ['not-allowed'],
    firstSpeechAfterTap: true,
  });
  assert.ok(seen.some((report) => report.errors.includes('not-allowed')));
  unsubscribe();

  const second = audio.speak('two');
  await flush();
  synth.spoken[1].fire('error', {});
  assert.deepEqual(await second, { status: 'error' });
  assert.deepEqual(audio.getSpeechReport(), {
    errors: ['not-allowed', 'unknown'],
    firstSpeechAfterTap: true,
  });

  setGlobal('navigator', { userActivation: { hasBeenActive: false } });
  const synth2 = makeSynth({ voices: [{ name: 'Arabic', lang: 'ar-SA', localService: true }] });
  const audio2 = createAudio({ synth: synth2, Utterance: FakeUtterance });
  const third = audio2.speak('three');
  await flush();
  synth2.spoken[0].fire('error', { error: 'synthesis-failed' });
  assert.deepEqual(await third, { status: 'error' });
  assert.deepEqual(audio2.getSpeechReport(), {
    errors: ['synthesis-failed'],
    firstSpeechAfterTap: false,
  });
});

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

let appCase = 0;

async function setupApp(voices, { manifestFails = false } = {}) {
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
  const app = await import(`../../docs/engine/app.js?diag-notice=${++appCase}`);
  const document = makeAppDocument();
  setGlobal('document', document);
  await app.start();
  return { document, storage };
}

async function waitFor(predicate, label, timeout = 4500) {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    if (predicate()) {
      return;
    }
    await new Promise((resolveWait) => setTimeout(resolveWait, 5));
  }
  assert.ok(predicate(), `timed out waiting for ${label}`);
}

test('notice: shown with no Arabic voice, absent with one, closable', async () => {
  const noVoice = await setupApp([], { manifestFails: true });
  const notice = noVoice.document.getElementById('no-voice-notice');
  const close = noVoice.document.getElementById('no-voice-notice-close');
  assert.ok(notice, 'the no-voice notice is missing');
  assert.equal(notice.hidden, true);

  await waitFor(() => notice.hidden === false, 'the no-voice notice to appear');
  const text = notice.textContent;
  const arabic = text.indexOf('لا يوجد صوت عربي على هذا الجهاز');
  const english = text.indexOf(
    'No Arabic voice on this device. Settings > Text-to-speech > Google > Install voice data > Arabic.',
  );
  assert.ok(arabic !== -1, 'the Arabic notice line is missing');
  assert.ok(english !== -1, 'the English notice line is missing');
  assert.ok(arabic < english, 'the Arabic line must come before the English line');

  const storedBeforeClose = noVoice.storage.data.size;
  close.click();
  assert.equal(notice.hidden, true, 'the close button did not hide the notice');
  assert.equal(noVoice.storage.data.size, storedBeforeClose, 'closing the notice stored something');

  const next = noVoice.document.getElementById('next-lesson').querySelector('button');
  assert.ok(next, 'the next lesson button is missing');
  next.click();
  await waitFor(
    () => noVoice.document.getElementById('lesson-screen').hidden === false,
    'the lesson screen to open',
  );
  noVoice.document.getElementById('home-button').click();
  await waitFor(
    () => noVoice.document.getElementById('home-screen').hidden === false,
    'the home screen to return',
  );
  assert.equal(notice.hidden, true, 'the closed notice came back after a lesson');

  const withVoice = await setupApp([{ name: 'Arabic', lang: 'ar-SA', localService: true }]);
  const hiddenNotice = withVoice.document.getElementById('no-voice-notice');
  await flush();
  assert.equal(hiddenNotice.hidden, true, 'the notice appeared even with an Arabic voice');
  await new Promise((resolveWait) => setTimeout(resolveWait, 3200));
  assert.equal(hiddenNotice.hidden, true, 'the notice appeared later despite an Arabic voice');
});
