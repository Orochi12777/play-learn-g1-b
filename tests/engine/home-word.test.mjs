// 18y: every home button must go home FIRST and speak «الرئيسية» SECOND.
// Going home closes the lesson screen/flow, and that calls audio.cancel(): a word
// asked for before that is dropped. The fake speech synthesis below behaves like
// that audio module: cancel() drops everything queued before it. No real waiting.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FakeDocument } from '../support/fake-dom.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const docs = resolve(root, 'docs');
const indexPath = resolve(docs, 'index.html');
const HOME_WORD = 'الرئيسية';
const appSource = readFileSync(resolve(docs, 'engine/app.js'), 'utf8');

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

function makeDroppingSynth() {
  const queue = [];
  const spoken = [];
  let cancelled = 0;
  const synth = {
    queue,
    spoken,
    get cancelled() {
      return cancelled;
    },
    getVoices() {
      return [{ lang: 'ar-SA', localService: true }];
    },
    speak(utterance) {
      // Still waiting to be heard: a later cancel() drops it.
      queue.push(utterance);
      spoken.push(utterance);
    },
    cancel() {
      cancelled += 1;
      queue.length = 0;
    },
    addEventListener() {},
    removeEventListener() {},
  };
  return synth;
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

  const html = readFileSync(indexPath, 'utf8');
  for (const match of html.matchAll(/\bid="([^"]+)"/g)) {
    const element = document.createElement('div');
    element.setAttribute('id', match[1]);
    document.body.append(element);
  }
  return document;
}

async function setupApp() {
  const storage = makeStorage();
  const synth = makeDroppingSynth();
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
  setGlobal('sessionStorage', makeStorage());
  setGlobal('navigator', {});
  setGlobal('speechSynthesis', synth);
  setGlobal('SpeechSynthesisUtterance', Utterance);
  setGlobal('fetch', async (url) => {
    // No recorded clips: every phrase goes to the fake device voice.
    if (String(url).includes('/audio/manifest.json')) {
      return { ok: false, json: async () => ({}) };
    }
    const path = dataFilePath(url);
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
  const app = await import(`../../docs/engine/app.js?home-word=${Date.now()}`);
  const document = makeAppDocument();
  setGlobal('document', document);
  await app.start();
  return { app, document, synth };
}

function flush() {
  return new Promise((resolveFlush) => setImmediate(resolveFlush));
}

async function until(predicate, label) {
  for (let attempt = 0; attempt < 1000; attempt += 1) {
    if (predicate()) {
      return;
    }
    await flush();
  }
  assert.ok(predicate(), label);
}

function finishQueued(synth) {
  for (const utterance of synth.queue.slice()) {
    if (utterance && typeof utterance.onend === 'function') {
      utterance.onend();
    }
  }
  synth.queue.length = 0;
}

async function openLesson(document) {
  const nextLesson = document.getElementById('next-lesson');
  await until(() => nextLesson.querySelector('button'), 'the first lesson button was not rendered');
  nextLesson.querySelector('button').click();
  await until(
    () =>
      document.getElementById('lesson-screen').hidden === false &&
      document.getElementById('lesson-activity').children.length > 0,
    'the lesson screen with an unfinished activity did not open',
  );
}

test('home: every home button goes home first, then says «الرئيسية», and the word is not cancelled', async () => {
  const { app, document, synth } = await setupApp();

  const buttons = [
    ['lesson home button', () => document.getElementById('home-button')],
    ['quiz home button', () => document.getElementById('quiz-home-button')],
    ['review home button', () => document.getElementById('review-home-button')],
    ['reward home button', () => document.getElementById('reward-home-button')],
    ['makeHomeButton button', () => app.makeHomeButton()],
  ];

  for (const [name, makeButton] of buttons) {
    // An unfinished activity is mounted, so going home really cancels its audio.
    await openLesson(document);
    synth.queue.length = 0;

    const button = makeButton();
    assert.ok(button, `${name} is missing`);
    button.click();
    await until(
      () => synth.queue.some((utterance) => utterance.text === HOME_WORD),
      `${name}: «الرئيسية» was cancelled by going home`,
    );
    assert.ok(
      synth.queue.some((utterance) => utterance.text === HOME_WORD),
      `${name}: «الرئيسية» was not still queued after the tap`,
    );

    finishQueued(synth);
    await flush();
  }

  // The behaviour above only stays right if every handler uses ONE shared
  // function: makeHomeButton and all four screen handlers, going home first.
  const shared = appSource.match(/function goHomeAndSay\(\) \{[\s\S]*?\n\}/);
  assert.ok(shared, 'app.js has no goHomeAndSay()');
  assert.match(
    shared[0],
    /goHome\(\);\s*speak\('الرئيسية'\);/,
    'goHomeAndSay() must go home before it speaks',
  );
  assert.equal(
    (appSource.match(/speak\('الرئيسية'\)/g) || []).length,
    1,
    '«الرئيسية» is spoken in one shared place only',
  );

  const makeBlock = appSource.match(/export function makeHomeButton\(\) \{[\s\S]*?\n\}/);
  assert.ok(makeBlock, 'app.js has no makeHomeButton()');
  assert.match(makeBlock[0], /goHomeAndSay\(\);/, 'makeHomeButton does not use the shared function');
  for (const name of ['homeButton', 'quizHomeButton', 'reviewHomeButton', 'rewardHomeButton']) {
    const block = appSource.match(
      new RegExp(`if \\(dom\\.${name}\\) \\{[\\s\\S]*?\\n  \\}`),
    );
    assert.ok(block, `no ${name} handler`);
    assert.match(block[0], /goHomeAndSay\(\);/, `${name} does not use the shared function`);
    assert.doesNotMatch(block[0], /speak\(/, `${name} speaks on its own`);
  }
});
