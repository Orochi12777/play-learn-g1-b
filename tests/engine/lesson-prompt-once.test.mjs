import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createAudio } from '../../docs/engine/audio.js';
import { mount as mountListenPick } from '../../docs/activities/listen-pick/activity-listen-pick.js';
import { createActivityApi } from '../../docs/engine/activity-api.js';
import { FakeDocument, createFakeDom } from '../support/fake-dom.mjs';
import { activityData } from '../support/lesson-activities.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const docs = resolve(root, 'docs');
const lesson = JSON.parse(
  readFileSync(resolve(docs, 'data/lessons/u1-meem.json'), 'utf8'),
);
const PROMPT = activityData(lesson, 'listen-pick').prompt.text;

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

function makeAppDocument() {
  const document = new FakeDocument();
  const html = readFileSync(resolve(docs, 'index.html'), 'utf8');
  for (const match of html.matchAll(/\bid="([^"]+)"/g)) {
    const element = document.createElement('div');
    element.setAttribute('id', match[1]);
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

async function setupApp() {
  const storage = makeStorage();
  const utterances = [];
  const synth = {
    getVoices() {
      return [{ lang: 'ar-SA', localService: true }];
    },
    speak(utterance) {
      utterances.push(utterance);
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
  setGlobal('navigator', {});
  setGlobal('speechSynthesis', synth);
  setGlobal('SpeechSynthesisUtterance', Utterance);
  setGlobal('fetch', async (url) => {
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
  const appCase = `${Date.now()}-${Math.random()}`;
  const app = await import(`../../docs/engine/app.js?prompt-once=${appCase}`);
  const document = makeAppDocument();
  setGlobal('document', document);
  await app.start();
  return { document, utterances };
}

function activityRoot(document, name) {
  const host = document.getElementById('lesson-activity');
  return host.children.find((child) => child.dataset?.activity === name) || null;
}

async function waitFor(predicate, label, timeout = 4000) {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    if (predicate()) {
      return;
    }
    await new Promise((resolveWait) => setTimeout(resolveWait, 2));
  }
  assert.ok(predicate(), `timed out waiting for ${label}`);
}

function mulberry32(seed) {
  let value = seed >>> 0;
  return function random() {
    value = (value + 0x6d2b79f5) >>> 0;
    let t = value;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test('lesson: opening a lesson speaks its prompt once', async () => {
  const harness = await setupApp();
  const next = harness.document
    .getElementById('next-lesson')
    .querySelector('button');
  assert.ok(next, 'the first lesson button was not rendered');

  const started = Date.now();
  next.click();
  await waitFor(
    () => activityRoot(harness.document, 'listen-pick'),
    'listen-pick mounted',
  );
  const remaining = Math.max(0, 1500 - (Date.now() - started));
  await new Promise((resolveWait) => setTimeout(resolveWait, remaining));

  const heard = harness.utterances.map((utterance) => utterance.text);
  assert.deepEqual(
    heard,
    [PROMPT],
    `the child heard ${JSON.stringify(heard)} instead of only the listen-pick prompt once`,
  );
});

test('listen-pick: tapping the speaker twice speaks the prompt twice', () => {
  const { container } = createFakeDom();
  const events = [];
  const audio = {
    cancel() {
      events.push('cancel');
    },
    speak(input) {
      events.push(input);
      return Promise.resolve({ status: 'done' });
    },
  };
  const view = mountListenPick(
    container,
    activityData(lesson, 'listen-pick'),
    createActivityApi({ audio, random: mulberry32(1) }),
  );
  const speaker = container.querySelector('.activity-listen-pick-speaker');
  assert.ok(speaker, 'the speaker button is missing');
  assert.deepEqual(events, ['cancel', PROMPT]);

  events.length = 0;
  speaker.click();
  speaker.click();

  assert.deepEqual(
    events,
    ['cancel', PROMPT, 'cancel', PROMPT],
    'each tap must repeat the prompt exactly once',
  );
  view.destroy();
});

function within(promise, ms = 1000) {
  let id;
  const timeout = new Promise((_, reject) => {
    id = setTimeout(() => reject(new Error('timed out waiting for speech')), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(id));
}

class FakeUtterance {
  constructor(text) {
    this.text = String(text);
    this.lang = '';
    this.voice = null;
    this.onend = null;
    this.onerror = null;
  }

  addEventListener() {}

  removeEventListener() {}
}

function makeRapidSynth() {
  const spoken = [];
  const synth = {
    getVoices() {
      return [{ lang: 'ar-SA', localService: true }];
    },
    speak(utterance) {
      spoken.push(utterance.text);
      setTimeout(() => {
        if (typeof utterance.onend === 'function') {
          utterance.onend({ type: 'end' });
        }
      }, 0);
    },
    cancel() {},
    addEventListener() {},
    removeEventListener() {},
  };
  return { synth, spoken };
}

test('audio: different phrases are never dropped', async () => {
  const { synth, spoken } = makeRapidSynth();
  const audio = createAudio({ synth, Utterance: FakeUtterance });
  const first = audio.speak('البيت');
  const second = audio.speak('القمر');
  const results = await Promise.all([within(first), within(second)]);

  assert.deepEqual(results, [{ status: 'done' }, { status: 'done' }]);
  assert.deepEqual(
    spoken,
    ['البيت', 'القمر'],
    'a second, different phrase was dropped',
  );
});
