import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LOAD_FAILURE_SPEECH } from '../../docs/engine/load-failure.js';
import {
  PROGRESS_STORAGE_KEY,
  PROGRESS_VERSION,
} from '../../docs/engine/progress-store.js';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const docs = resolve(root, 'docs');
const indexPath = resolve(docs, 'index.html');
const lessonsPath = resolve(docs, 'data/lessons.json');
const itemsPath = resolve(docs, 'data/items.json');

const INITIAL_STATE = {
  version: PROGRESS_VERSION,
  starsEarned: 2,
  starsSpent: 1,
  completedLessons: ['ar1/u1-meem'],
  stickers: ['sticker-ar1/u1-meem'],
  unlockedItems: ['white-cap'],
  unitStickers: [],
  worn: { accessory: 'white-cap', outfit: null },
};

let caseNumber = 0;

function setGlobal(name, value) {
  Object.defineProperty(globalThis, name, {
    value,
    writable: true,
    configurable: true,
    enumerable: true,
  });
}

function matches(node, selector) {
  if (selector.startsWith('#')) {
    return node.id === selector.slice(1);
  }
  if (selector.startsWith('.')) {
    return node.classList.contains(selector.slice(1));
  }
  return node.tagName === selector.toUpperCase();
}

class FakeElement {
  constructor(tagName, ownerDocument) {
    this.tagName = String(tagName).toUpperCase();
    this.ownerDocument = ownerDocument;
    this.children = [];
    this.parentNode = null;
    this.attributes = new Map();
    this.listeners = new Map();
    this.dataset = Object.create(null);
    this.hidden = false;
    this.id = '';
    this.className = '';
    this.type = '';
    this.src = '';
    this.alt = '';
    this.draggable = false;
    this._text = '';
    const element = this;
    this.classList = {
      add(...names) {
        const values = new Set(element.className.split(/\s+/).filter(Boolean));
        for (const name of names) {
          values.add(name);
        }
        element.className = [...values].join(' ');
      },
      remove(...names) {
        const values = new Set(element.className.split(/\s+/).filter(Boolean));
        for (const name of names) {
          values.delete(name);
        }
        element.className = [...values].join(' ');
      },
      contains(name) {
        return element.className.split(/\s+/).filter(Boolean).includes(name);
      },
    };
  }

  get textContent() {
    if (this.children.length > 0) {
      return this.children.map((child) => child.textContent).join('');
    }
    return this._text;
  }

  set textContent(value) {
    for (const child of this.children) {
      child.parentNode = null;
    }
    this.children = [];
    this._text = value === null || value === undefined ? '' : String(value);
  }

  append(...values) {
    for (let value of values) {
      if (typeof value === 'string') {
        const textNode = new FakeElement('#text', this.ownerDocument);
        textNode._text = value;
        value = textNode;
      }
      if (value.parentNode) {
        value.parentNode.removeChild(value);
      }
      value.parentNode = this;
      this.children.push(value);
    }
    return this;
  }

  replaceChildren(...values) {
    for (const child of this.children) {
      child.parentNode = null;
    }
    this.children = [];
    this._text = '';
    this.append(...values);
  }

  removeChild(child) {
    const index = this.children.indexOf(child);
    if (index === -1) {
      return null;
    }
    this.children.splice(index, 1);
    child.parentNode = null;
    return child;
  }

  remove() {
    if (this.parentNode) {
      this.parentNode.removeChild(this);
    }
  }

  setAttribute(name, value) {
    const text = String(value);
    this.attributes.set(String(name), text);
    if (name === 'id') {
      this.id = text;
    } else if (name === 'class') {
      this.className = text;
    }
  }

  getAttribute(name) {
    return this.attributes.has(String(name)) ? this.attributes.get(String(name)) : null;
  }

  addEventListener(type, handler) {
    if (!this.listeners.has(type)) {
      this.listeners.set(type, []);
    }
    this.listeners.get(type).push(handler);
  }

  removeEventListener(type, handler) {
    const list = this.listeners.get(type) || [];
    const index = list.indexOf(handler);
    if (index !== -1) {
      list.splice(index, 1);
    }
  }

  dispatchEvent(event) {
    for (const handler of this.listeners.get(event.type) || []) {
      handler.call(this, event);
    }
  }

  click() {
    this.dispatchEvent({ type: 'click', target: this, currentTarget: this });
  }

  focus() {
    this.ownerDocument.activeElement = this;
  }

  querySelector(selector) {
    for (const child of this.children) {
      if (matches(child, selector)) {
        return child;
      }
      const found = child.querySelector(selector);
      if (found) {
        return found;
      }
    }
    return null;
  }
}

function makeDocument() {
  const elements = new Map();
  const document = {
    readyState: 'complete',
    activeElement: null,
    createElement(tagName) {
      return new FakeElement(tagName, document);
    },
    getElementById(id) {
      return elements.get(id) || null;
    },
    addEventListener() {},
    removeEventListener() {},
  };

  const html = readFileSync(indexPath, 'utf8');
  for (const match of html.matchAll(/\bid="([^"]+)"/g)) {
    const element = new FakeElement('div', document);
    element.id = match[1];
    elements.set(match[1], element);
  }
  return { document, elements };
}

function makeStorage(initial) {
  const data = new Map();
  if (initial) {
    data.set(PROGRESS_STORAGE_KEY, JSON.stringify(initial));
  }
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
    raw(key) {
      return data.has(key) ? data.get(key) : null;
    },
  };
}

async function setupApp({ lessonFailures = 0, initialState = INITIAL_STATE } = {}) {
  const storage = makeStorage(initialState);
  const spoken = [];
  const requests = { lessons: 0, items: 0 };
  let failuresLeft = lessonFailures;

  const voices = [{ lang: 'ar-SA', localService: true }];
  const synth = {
    getVoices() {
      return voices;
    },
    speak(utterance) {
      spoken.push(utterance.text);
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

  const lessonsJson = JSON.parse(readFileSync(lessonsPath, 'utf8'));
  const itemsJson = JSON.parse(readFileSync(itemsPath, 'utf8'));

  setGlobal('window', { localStorage: storage, addEventListener() {} });
  setGlobal('localStorage', storage);
  setGlobal('speechSynthesis', synth);
  setGlobal('SpeechSynthesisUtterance', class {
    constructor(text) {
      this.text = text;
    }
  });
  setGlobal('fetch', async (url) => {
    const target = String(url);
    if (target.endsWith('/data/lessons.json')) {
      requests.lessons += 1;
      if (failuresLeft > 0) {
        failuresLeft -= 1;
        return { ok: false, json: async () => ({}) };
      }
      return { ok: true, json: async () => lessonsJson };
    }
    if (target.endsWith('/data/items.json')) {
      requests.items += 1;
      return { ok: true, json: async () => itemsJson };
    }
    return { ok: false, json: async () => ({}) };
  });

  Reflect.deleteProperty(globalThis, 'document');
  const app = await import(`../../docs/engine/app.js?case=${++caseNumber}`);
  const { document, elements } = makeDocument();
  setGlobal('document', document);

  const before = storage.raw(PROGRESS_STORAGE_KEY);
  await app.start();

  return { app, document, elements, storage, spoken, requests, before };
}

async function flush() {
  await new Promise((resolveFlush) => setTimeout(resolveFlush, 0));
}

async function waitFor(predicate, timeout = 1000) {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    if (predicate()) {
      return;
    }
    await new Promise((resolveWait) => setTimeout(resolveWait, 5));
  }
  assert.ok(predicate(), 'timed out waiting for the app');
}

test('a failed lesson load shows a picture retry button that survives re-rendering and keeps progress', async () => {
  const app = await setupApp({ lessonFailures: 1 });
  const container = app.elements.get('load-failure');
  const button = container.querySelector('#load-failure-button');

  assert.ok(button, 'the failed load did not show a retry button');
  assert.equal(button.tagName, 'BUTTON');
  const picture = button.querySelector('img');
  assert.ok(picture, 'the retry control must be a picture button');
  assert.equal(picture.src, 'assets/retry.svg');
  assert.equal(button.getAttribute('aria-label'), LOAD_FAILURE_SPEECH);
  assert.equal(app.elements.get('next-lesson').querySelector('button'), null);

  assert.equal(app.storage.raw(PROGRESS_STORAGE_KEY), app.before);

  app.elements.get('home-button').click();
  await flush();

  const again = app.elements.get('load-failure').querySelector('#load-failure-button');
  assert.equal(again, button, 'later rendering removed the retry button');
  assert.equal(app.elements.get('load-failure').children.length, 1);
  assert.equal(app.storage.raw(PROGRESS_STORAGE_KEY), app.before);
});

test('pressing retry speaks Arabic, loads again, and a success removes the button without touching progress', async () => {
  const app = await setupApp({ lessonFailures: 1 });
  const before = app.storage.raw(PROGRESS_STORAGE_KEY);
  const requestsBefore = app.requests.lessons;
  const button = app.elements.get('load-failure').querySelector('#load-failure-button');

  assert.ok(button);
  button.click();

  await waitFor(
    () => app.elements.get('load-failure').querySelector('#load-failure-button') === null,
  );
  await waitFor(() => app.spoken.includes(LOAD_FAILURE_SPEECH));

  assert.ok(app.requests.lessons > requestsBefore, 'pressing retry did not load lessons again');
  assert.ok(app.spoken.includes(LOAD_FAILURE_SPEECH), 'retry did not speak through the audio module');
  assert.match(LOAD_FAILURE_SPEECH, /[\u0600-\u06FF]/, 'the retry speech must be Arabic');
  assert.ok(LOAD_FAILURE_SPEECH.length <= 40, 'the retry speech should be short');
  assert.equal(app.elements.get('load-failure').children.length, 0);
  assert.ok(
    app.elements.get('next-lesson').querySelector('button'),
    'a successful retry did not render the lessons',
  );
  assert.equal(app.storage.raw(PROGRESS_STORAGE_KEY), before);
});

test('a retry that fails again keeps the same picture button and saves nothing', async () => {
  const app = await setupApp({ lessonFailures: 2 });
  const before = app.storage.raw(PROGRESS_STORAGE_KEY);
  const container = app.elements.get('load-failure');
  const button = container.querySelector('#load-failure-button');

  assert.ok(button);
  button.click();

  await waitFor(() => app.requests.lessons >= 2);
  await flush();

  assert.equal(container.querySelector('#load-failure-button'), button);
  assert.equal(container.children.length, 1);
  assert.equal(app.elements.get('next-lesson').querySelector('button'), null);
  assert.equal(app.storage.raw(PROGRESS_STORAGE_KEY), before);
});
