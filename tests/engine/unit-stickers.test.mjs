import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { lessonKey } from '../../docs/engine/lesson-key.js';
import {
  createProgressStore,
  PROGRESS_VERSION,
  PROGRESS_STORAGE_KEY,
  PROGRESS_BACKUP_KEY,
} from '../../docs/engine/progress-store.js';
import { createRewardLedger } from '../../docs/engine/reward-ledger.js';

const KEY = PROGRESS_STORAGE_KEY;
const BACKUP = PROGRESS_BACKUP_KEY;
const key = (id, subject = 'ar1') => lessonKey(subject, id);
const sticker = (id, subject = 'ar1') => `sticker-${key(id, subject)}`;

const units = JSON.parse(
  readFileSync(new URL('../../docs/data/units.json', import.meta.url), 'utf8'),
).units;
const UNIT_ID = units[0].id;
const OTHER_UNIT_ID = units[1].id;
const KNOWN_UNIT_IDS = new Set(units.map((unit) => unit.id));
const UNKNOWN_UNIT_ID = ['u0', 'u4', 'u99', 'unit-x'].find((id) => !KNOWN_UNIT_IDS.has(id));

function defaultState() {
  return {
    version: PROGRESS_VERSION,
    starsEarned: 0,
    starsSpent: 0,
    completedLessons: [],
    stickers: [],
    unlockedItems: [],
    prepDone: [],
    unitStickers: [],
    worn: { accessory: null, outfit: null },
  };
}

function validState(overrides = {}) {
  return {
    ...defaultState(),
    ...overrides,
    worn: { accessory: null, outfit: null, ...(overrides.worn ?? {}) },
  };
}

function makeStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  const calls = { get: [], set: [], remove: [] };
  return {
    calls,
    getItem(key) {
      calls.get.push(key);
      return data.has(key) ? data.get(key) : null;
    },
    setItem(key, value) {
      const text = String(value);
      calls.set.push([key, text]);
      data.set(key, text);
    },
    removeItem(key) {
      calls.remove.push(key);
      data.delete(key);
    },
    raw(key) {
      return data.has(key) ? data.get(key) : null;
    },
    dump() {
      return Object.fromEntries(data);
    },
  };
}

function makeLedger(initial = {}) {
  const storage = makeStorage(
    Object.keys(initial).length ? { [KEY]: JSON.stringify(validState(initial)) } : {},
  );
  const store = createProgressStore({ storage });
  const ledger = createRewardLedger({ store, items: [] });
  return { storage, store, ledger };
}

test('unit stickers: a version 4 record migrates to version 5 with no unit stickers and nothing else changed', () => {
  const saved = {
    version: 4,
    starsEarned: 9,
    starsSpent: 4,
    completedLessons: [key('u1-meem'), key('u1-baa')],
    stickers: [sticker('u1-meem')],
    unlockedItems: ['white-cap', 'blue-cap'],
    prepDone: ['g1-hear-pick'],
    worn: { accessory: 'white-cap', outfit: 'shirt-blue' },
  };
  const original = JSON.stringify(saved);
  const storage = makeStorage({ [KEY]: original });
  const store = createProgressStore({ storage });

  const expected = validState({
    starsEarned: 9,
    starsSpent: 4,
    completedLessons: [key('u1-meem'), key('u1-baa')],
    stickers: [sticker('u1-meem')],
    unlockedItems: ['white-cap', 'blue-cap'],
    prepDone: ['g1-hear-pick'],
    worn: { accessory: 'white-cap', outfit: 'shirt-blue' },
  });

  const state = store.getState();
  assert.equal(state.version, 5);
  assert.deepEqual(state.unitStickers, []);
  assert.deepEqual(state, expected);
  assert.equal(storage.raw(BACKUP), original, 'the version 4 record was not backed up');
  assert.equal(JSON.parse(storage.raw(KEY)).version, 5);
  assert.deepEqual(JSON.parse(storage.raw(KEY)), expected);
});

test('unit stickers: the first review of a unit adds its sticker once', () => {
  const { storage, store, ledger } = makeLedger();

  assert.equal(ledger.grantUnitSticker(UNIT_ID), true);
  assert.deepEqual(store.getState().unitStickers, [UNIT_ID]);
  const writes = storage.calls.set.length;

  assert.equal(ledger.grantUnitSticker(UNIT_ID), false);
  assert.equal(ledger.grantUnitSticker(UNIT_ID), false);
  assert.deepEqual(store.getState().unitStickers, [UNIT_ID]);
  assert.equal(storage.calls.set.length, writes, 'a repeat grant wrote to storage');

  assert.equal(ledger.grantUnitSticker(OTHER_UNIT_ID), true);
  assert.deepEqual(store.getState().unitStickers, [UNIT_ID, OTHER_UNIT_ID]);

  const writesAfterKnown = storage.calls.set.length;
  assert.equal(ledger.grantUnitSticker(UNKNOWN_UNIT_ID), false, 'an unknown unit id was granted');
  assert.equal(ledger.grantUnitSticker(''), false);
  assert.equal(ledger.grantUnitSticker('   '), false);
  assert.deepEqual(store.getState().unitStickers, [UNIT_ID, OTHER_UNIT_ID]);
  assert.equal(storage.calls.set.length, writesAfterKnown);
});

test('unit stickers: a unit sticker never changes stars, lessons, lesson stickers or items', () => {
  const initial = validState({
    starsEarned: 7,
    starsSpent: 2,
    completedLessons: [key('u1-meem')],
    stickers: [sticker('u1-meem')],
    unlockedItems: ['white-cap'],
    prepDone: ['g1-hear-pick'],
    worn: { accessory: 'white-cap', outfit: 'shirt-blue' },
  });
  const before = structuredClone(initial);
  const { store, ledger } = makeLedger(initial);

  assert.equal(ledger.grantUnitSticker(UNIT_ID), true);
  const after = store.getState();

  assert.deepEqual(after.unitStickers, [UNIT_ID]);
  for (const field of [
    'version',
    'starsEarned',
    'starsSpent',
    'completedLessons',
    'stickers',
    'unlockedItems',
    'prepDone',
    'worn',
  ]) {
    assert.deepEqual(after[field], before[field], `${field} changed when a unit sticker was granted`);
  }
  assert.equal(ledger.balance(), 5);
});

test('unit stickers: a damaged unit sticker list is repaired without losing progress', () => {
  const saved = validState({
    starsEarned: 8,
    starsSpent: 3,
    completedLessons: [key('u1-meem'), key('u1-baa')],
    stickers: [sticker('u1-meem')],
    unlockedItems: ['white-cap'],
    prepDone: ['g1-hear-pick'],
    worn: { accessory: 'white-cap', outfit: 'shirt-blue' },
    unitStickers: [UNIT_ID, 7, '', UNIT_ID],
  });
  const storage = makeStorage({ [KEY]: JSON.stringify(saved) });
  const store = createProgressStore({ storage });

  const state = store.getState();
  assert.deepEqual(state.unitStickers, []);
  assert.equal(state.starsEarned, 8);
  assert.equal(state.starsSpent, 3);
  assert.deepEqual(state.completedLessons, [key('u1-meem'), key('u1-baa')]);
  assert.deepEqual(state.stickers, [sticker('u1-meem')]);
  assert.deepEqual(state.unlockedItems, ['white-cap']);
  assert.deepEqual(state.prepDone, ['g1-hear-pick']);
  assert.deepEqual(state.worn, { accessory: 'white-cap', outfit: 'shirt-blue' });

  const reloaded = createProgressStore({ storage });
  assert.deepEqual(reloaded.getState(), state);
});

test('unit stickers: reset forgets the unit stickers', () => {
  const { storage, store, ledger } = makeLedger();
  assert.equal(ledger.grantUnitSticker(UNIT_ID), true);
  assert.deepEqual(store.getState().unitStickers, [UNIT_ID]);

  assert.equal(store.reset(), true);
  assert.deepEqual(store.getState().unitStickers, []);
  assert.deepEqual(store.getState(), defaultState());
  assert.equal(storage.raw(KEY), null);

  const reloaded = createProgressStore({ storage });
  assert.deepEqual(reloaded.getState(), defaultState());
});
