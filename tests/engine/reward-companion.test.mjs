import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createFakeDom } from '../support/fake-dom.mjs';
import { createProgressStore, PROGRESS_STORAGE_KEY, PROGRESS_VERSION } from '../../docs/engine/progress-store.js';
import { createRewardLedger } from '../../docs/engine/reward-ledger.js';
import { createLessonFlow } from '../../docs/engine/lesson-flow.js';
import {
  companionOptions,
  createCompanionPresenter,
  wearGift,
} from '../../docs/engine/reward-companion.js';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const docs = resolve(root, 'docs');
const KEY = PROGRESS_STORAGE_KEY;
const catalogue = JSON.parse(readFileSync(resolve(docs, 'data/items.json'), 'utf8'));

function makeStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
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

function validState(overrides = {}) {
  return {
    version: PROGRESS_VERSION,
    starsEarned: 0,
    starsSpent: 0,
    completedLessons: [],
    stickers: [],
    unlockedItems: [],
    worn: { accessory: null, outfit: null },
    ...overrides,
  };
}

function makeStore(initial = {}) {
  const storage = makeStorage(
    Object.keys(initial).length ? { [KEY]: JSON.stringify(validState(initial)) } : {},
  );
  return { storage, store: createProgressStore({ storage }) };
}

function makeAudio() {
  return {
    cancel() {},
    speak() {
      return Promise.resolve({ status: 'done' });
    },
  };
}

function makeFlow(store, ledger) {
  return createLessonFlow({
    lessons: [],
    store,
    ledger,
    audio: makeAudio(),
    loadLesson: async () => null,
  });
}

function mountPresenter(store) {
  const { document, container } = createFakeDom();
  const presenter = createCompanionPresenter({ getState: () => store.getState() });
  return { document, container, presenter };
}

function layerSources(container) {
  return container
    .querySelectorAll('.companion-layer')
    .map((image) => image.getAttribute('src'));
}

test('the home companion wears what is saved', () => {
  const worn = { outfit: 'shirt-red', accessory: 'glasses' };
  const unlockedItems = ['shirt-red', 'glasses'];
  const { storage, store } = makeStore({
    starsEarned: 2,
    starsSpent: 2,
    unlockedItems,
    worn,
  });

  const first = mountPresenter(store);
  first.presenter.render(first.container, { pose: 'idle' });
  assert.deepEqual(layerSources(first.container), [
    'assets/character/idle/body-shirt-red.svg',
    'assets/character/idle/head-smile.svg',
    'assets/character/idle/item-glasses.svg',
  ]);

  const reloaded = createProgressStore({ storage });
  const second = mountPresenter(reloaded);
  second.presenter.render(second.container, { pose: 'idle' });
  assert.deepEqual(layerSources(second.container), [
    'assets/character/idle/body-shirt-red.svg',
    'assets/character/idle/head-smile.svg',
    'assets/character/idle/item-glasses.svg',
  ]);
});

test('a received gift is worn at once and saved', () => {
  const { storage, store } = makeStore({ starsEarned: 1 });
  const ledger = createRewardLedger({ store, items: catalogue, random: () => 0 });
  const flow = makeFlow(store, ledger);

  const result = flow.gift();
  assert.equal(result.ok, true);
  assert.equal(result.item.id, 'white-cap');

  assert.equal(wearGift(ledger, result.item), true);
  const saved = JSON.parse(storage.raw(KEY));
  assert.equal(saved.worn.accessory, 'white-cap');
  assert.deepEqual(saved.unlockedItems, ['white-cap']);

  const { container, presenter } = mountPresenter(store);
  presenter.render(container, { pose: 'joy', expression: 'joy' });
  assert.ok(layerSources(container).includes('assets/character/joy/item-white-cap.svg'));

  presenter.render(container, { pose: 'idle' });
  assert.ok(layerSources(container).includes('assets/character/idle/item-white-cap.svg'));

  const reloaded = createProgressStore({ storage });
  const second = mountPresenter(reloaded);
  second.presenter.render(second.container, { pose: 'idle' });
  assert.ok(layerSources(second.container).includes('assets/character/idle/item-white-cap.svg'));
});

test('an outfit replaces the outfit and an accessory replaces the accessory', () => {
  const { store } = makeStore({
    starsEarned: 2,
    unlockedItems: ['shirt-red', 'glasses', 'shirt-blue', 'medal'],
    worn: { outfit: 'shirt-red', accessory: 'glasses' },
  });
  const ledger = createRewardLedger({ store, items: catalogue });

  assert.equal(wearGift(ledger, { id: 'shirt-blue', slot: 'outfit' }), true);
  assert.deepEqual(store.getState().worn, {
    outfit: 'shirt-blue',
    accessory: 'glasses',
  });

  assert.equal(wearGift(ledger, { id: 'medal', slot: 'accessory' }), true);
  assert.deepEqual(store.getState().worn, {
    outfit: 'shirt-blue',
    accessory: 'medal',
  });
});

test('no picture of a locked item is ever put in the page', () => {
  const { store } = makeStore({
    starsEarned: 1,
    unlockedItems: ['glasses'],
    worn: { outfit: 'shirt-red', accessory: 'red-cape' },
  });
  const { document, container, presenter } = mountPresenter(store);

  presenter.render(container, { pose: 'idle' });

  assert.deepEqual(layerSources(container), [
    'assets/character/idle/body-default.svg',
    'assets/character/idle/head-smile.svg',
  ]);
  const createdSources = document.created
    .filter((node) => node.tagName === 'IMG')
    .map((node) => node.getAttribute('src'));
  assert.equal(
    createdSources.some((src) => src && (src.includes('shirt-red') || src.includes('red-cape'))),
    false,
    'a locked item must never even be created',
  );

  const html = readFileSync(resolve(docs, 'index.html'), 'utf8');
  const css = readFileSync(resolve(docs, 'css/base.css'), 'utf8');
  assert.doesNotMatch(html, /assets\/items\//);
  assert.doesNotMatch(css, /assets\/items\//);
});

test('two quick gift taps spend one star', () => {
  const { store } = makeStore({ starsEarned: 2 });
  const ledger = createRewardLedger({ store, items: catalogue, random: () => 0 });
  const flow = makeFlow(store, ledger);

  const first = flow.gift();
  assert.equal(first.ok, true);
  assert.equal(wearGift(ledger, first.item), true);

  const second = flow.gift();
  assert.equal(second.ok, false);
  assert.equal(second.reason, 'busy');

  const state = store.getState();
  assert.equal(state.starsEarned, 2);
  assert.equal(state.starsSpent, 1);
  assert.equal(state.unlockedItems.length, 1);
});

test('companion options only carry the saved owned ids and worn slots', () => {
  const options = companionOptions(
    {
      unlockedItems: ['glasses', 'shirt-red'],
      worn: { outfit: 'shirt-red', accessory: 'red-cape', extra: 'nope' },
    },
    'idle',
  );

  assert.deepEqual(options, {
    owned: ['glasses', 'shirt-red'],
    worn: { accessory: 'red-cape', outfit: 'shirt-red' },
    pose: 'idle',
  });
});
