import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { lessonKey } from '../../docs/engine/lesson-key.js';
import {
  createProgressStore,
  PROGRESS_STORAGE_KEY,
  PROGRESS_VERSION,
} from '../../docs/engine/progress-store.js';
import { createRewardLedger } from '../../docs/engine/reward-ledger.js';

const KEY = PROGRESS_STORAGE_KEY;
const key = (id, subject = 'ar1') => lessonKey(subject, id);
const sticker = (id, subject = 'ar1') => `sticker-${key(id, subject)}`;
const catalogue = JSON.parse(
  readFileSync(new URL('../../docs/data/items.json', import.meta.url), 'utf8'),
);

const accessoryItems = catalogue.accessories.map((item) => ({ ...item, slot: 'accessory' }));
const outfitItems = catalogue.outfits.map((item) => ({ ...item, slot: 'outfit' }));
const allItems = [...accessoryItems, ...outfitItems];
const allIds = allItems.map((item) => item.id);

function makeStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  const calls = { get: [], set: [], remove: [] };
  return {
    calls,
    failWrites: false,
    getItem(key) {
      calls.get.push(key);
      return data.has(key) ? data.get(key) : null;
    },
    setItem(key, value) {
      const text = String(value);
      calls.set.push([key, text]);
      if (this.failWrites && key === KEY) {
        throw new Error('full');
      }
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

function validState(overrides = {}) {
  return {
    version: PROGRESS_VERSION,
    starsEarned: 0,
    starsSpent: 0,
    completedLessons: [],
    stickers: [],
    unlockedItems: [],
    unitStickers: [],
    worn: { accessory: null, outfit: null, ...(overrides.worn ?? {}) },
    ...overrides,
  };
}

function makeLedger({ initial, items = catalogue, random } = {}) {
  const storage = makeStorage(
    initial ? { [KEY]: JSON.stringify(validState(initial)) } : {},
  );
  const store = createProgressStore({ storage });
  const ledger = createRewardLedger({ store, items, random });
  return { storage, store, ledger };
}

function savedState(storage) {
  return JSON.parse(storage.raw(KEY));
}

test('fresh ledger starts empty', () => {
  const { storage, ledger } = makeLedger();

  assert.equal(ledger.balance(), 0);
  assert.deepEqual(ledger.ownedItems(), []);
  assert.equal(storage.calls.set.length, 0);
});

test('exactly one star and one sticker on the first all-correct quiz', () => {
  const { storage, store, ledger } = makeLedger();

  assert.deepEqual(ledger.completeQuiz(key('l1'), { allCorrect: true }), { starAwarded: true });

  const state = store.getState();
  assert.equal(state.starsEarned, 1);
  assert.equal(state.starsSpent, 0);
  assert.deepEqual(state.completedLessons, [key('l1')]);
  assert.deepEqual(state.stickers, [sticker('l1')]);
  assert.equal(ledger.balance(), 1);

  assert.equal(storage.calls.set.length, 1);
  assert.equal(storage.calls.set[0][0], KEY);
  const saved = savedState(storage);
  assert.equal(saved.starsEarned, 1);
  assert.deepEqual(saved.completedLessons, [key('l1')]);
  assert.deepEqual(saved.stickers, [sticker('l1')]);
});

test('repeating a completed quiz never awards a second star', () => {
  const { storage, store, ledger } = makeLedger();
  ledger.completeQuiz(key('l1'), { allCorrect: true });
  const writes = storage.calls.set.length;

  assert.deepEqual(ledger.completeQuiz(key('l1'), { allCorrect: true }), { starAwarded: false });
  assert.deepEqual(ledger.completeQuiz(key('l1'), { allCorrect: true }), { starAwarded: false });

  assert.equal(storage.calls.set.length, writes);
  assert.equal(ledger.balance(), 1);
  assert.deepEqual(store.getState().completedLessons, [key('l1')]);
  assert.deepEqual(store.getState().stickers, [sticker('l1')]);
});

test('reloading does not re-award a star', () => {
  const { storage, ledger } = makeLedger();
  assert.deepEqual(ledger.completeQuiz(key('l1'), { allCorrect: true }), { starAwarded: true });
  const writes = storage.calls.set.length;

  const reloadedStore = createProgressStore({ storage });
  const reloaded = createRewardLedger({ store: reloadedStore, items: catalogue });

  assert.deepEqual(reloaded.completeQuiz(key('l1'), { allCorrect: true }), { starAwarded: false });
  assert.equal(reloaded.balance(), 1);
  assert.equal(storage.calls.set.length, writes);
  assert.deepEqual(reloadedStore.getState().stickers, [sticker('l1')]);
});

test('completion is remembered across ledgers', () => {
  const { storage, ledger } = makeLedger({
    initial: {
      starsEarned: 1,
      completedLessons: [key('l1')],
      stickers: [sticker('l1')],
    },
  });
  const writes = storage.calls.set.length;

  const reloaded = createRewardLedger({
    store: createProgressStore({ storage }),
    items: catalogue,
  });

  assert.deepEqual(reloaded.completeQuiz(key('l1'), { allCorrect: true }), { starAwarded: false });
  assert.equal(reloaded.balance(), 1);
  assert.equal(storage.calls.set.length, writes);
});

test('two ledgers sharing storage cannot spend the same last star', () => {
  const storage = makeStorage({
    [KEY]: JSON.stringify(validState({ starsEarned: 1 })),
  });
  const first = createRewardLedger({
    store: createProgressStore({ storage }),
    items: catalogue,
    random: () => 0,
  });
  const second = createRewardLedger({
    store: createProgressStore({ storage }),
    items: catalogue,
    random: () => 0,
  });

  assert.equal(first.spendStar().ok, true);
  assert.equal(second.spendStar().ok, false);

  const saved = savedState(storage);
  assert.equal(saved.starsEarned, 1);
  assert.equal(saved.starsSpent, 1);
  assert.deepEqual(saved.unlockedItems, [allIds[0]]);
  assert.equal(first.balance(), 0);
  assert.equal(second.balance(), 0);
});

test('two ledgers sharing storage award a completed lesson only once', () => {
  const storage = makeStorage();
  const first = createRewardLedger({
    store: createProgressStore({ storage }),
    items: catalogue,
  });
  const second = createRewardLedger({
    store: createProgressStore({ storage }),
    items: catalogue,
  });

  assert.deepEqual(first.completeQuiz(key('l1'), { allCorrect: true }), { starAwarded: true });
  assert.deepEqual(second.completeQuiz(key('l1'), { allCorrect: true }), { starAwarded: false });

  const saved = savedState(storage);
  assert.equal(saved.starsEarned, 1);
  assert.deepEqual(saved.completedLessons, [key('l1')]);
  assert.deepEqual(saved.stickers, [sticker('l1')]);
  assert.equal(first.balance(), 1);
  assert.equal(second.balance(), 1);
});

test('wrong answers award nothing and complete nothing', () => {
  const { storage, store, ledger } = makeLedger();

  assert.deepEqual(ledger.completeQuiz(key('l2'), { allCorrect: false }), { starAwarded: false });

  assert.equal(ledger.balance(), 0);
  assert.deepEqual(store.getState().completedLessons, []);
  assert.deepEqual(store.getState().stickers, []);
  assert.equal(storage.calls.set.length, 0);
});

test('invalid quiz results and ids are ignored', () => {
  const { storage, store, ledger } = makeLedger();

  for (const id of [
    '',
    '   ',
    null,
    undefined,
    7,
    {},
    [],
    'l1',
    'AR1/l1',
    'ar1/',
    'ar1/l 1',
    'ar1/l1/x',
    '/l1',
  ]) {
    assert.deepEqual(ledger.completeQuiz(id, { allCorrect: true }), { starAwarded: false });
  }
  for (const result of [undefined, null, {}, { allCorrect: false }, { allCorrect: 'true' }, { allCorrect: 1 }]) {
    assert.deepEqual(ledger.completeQuiz(key('l2'), result), { starAwarded: false });
  }

  assert.equal(ledger.balance(), 0);
  assert.deepEqual(store.getState().completedLessons, []);
  assert.equal(storage.calls.set.length, 0);
});

test('each lesson earns exactly one star', () => {
  const { store, ledger } = makeLedger();

  for (const id of [key('l1'), key('l2'), key('l3')]) {
    assert.deepEqual(ledger.completeQuiz(id, { allCorrect: true }), { starAwarded: true });
  }

  const state = store.getState();
  assert.equal(state.starsEarned, 3);
  assert.deepEqual(state.completedLessons, [key('l1'), key('l2'), key('l3')]);
  assert.deepEqual(state.stickers, [sticker('l1'), sticker('l2'), sticker('l3')]);
  assert.equal(ledger.balance(), 3);
});

test('spending costs one star and unlocks one item in one write', () => {
  const { storage, store, ledger } = makeLedger({
    initial: { starsEarned: 3 },
    random: () => 0,
  });

  assert.deepEqual(ledger.spendStar(), { ok: true, item: allItems[0] });

  const state = store.getState();
  assert.equal(state.starsEarned, 3);
  assert.equal(state.starsSpent, 1);
  assert.deepEqual(state.unlockedItems, [allIds[0]]);
  assert.equal(ledger.balance(), 2);
  assert.equal(storage.calls.set.length, 1);

  const saved = savedState(storage);
  assert.equal(saved.starsEarned, 3);
  assert.equal(saved.starsSpent, 1);
  assert.deepEqual(saved.unlockedItems, [allIds[0]]);
});

test('unspent stars stay for later spends', () => {
  const { store, ledger } = makeLedger({ random: () => 0 });

  for (const id of [key('l1'), key('l2'), key('l3')]) {
    ledger.completeQuiz(id, { allCorrect: true });
  }

  assert.equal(ledger.spendStar().ok, true);
  assert.equal(ledger.balance(), 2);
  assert.equal(ledger.spendStar().ok, true);
  assert.equal(ledger.balance(), 1);

  const state = store.getState();
  assert.equal(state.starsEarned, 3);
  assert.equal(state.starsSpent, 2);
  assert.equal(state.unlockedItems.length, 2);
});

test('spending is refused with no balance', () => {
  const { storage, store, ledger } = makeLedger({ random: () => 0 });
  const before = store.getState();

  assert.deepEqual(ledger.spendStar(), { ok: false, reason: 'no-balance' });
  assert.deepEqual(store.getState(), before);
  assert.equal(storage.calls.set.length, 0);
});

test('injected random picks the first and last unowned items', () => {
  const first = makeLedger({ initial: { starsEarned: 1 }, random: () => 0 });
  const last = makeLedger({ initial: { starsEarned: 1 }, random: () => 0.999999 });

  const firstResult = first.ledger.spendStar();
  const lastResult = last.ledger.spendStar();

  assert.equal(firstResult.ok, true);
  assert.deepEqual(firstResult.item, allItems[0]);
  assert.equal(lastResult.ok, true);
  assert.deepEqual(lastResult.item, allItems[allItems.length - 1]);
});

test('random never causes a duplicate item', () => {
  const { store, ledger } = makeLedger({
    initial: { starsEarned: 2, unlockedItems: [allIds[0]] },
    random: () => 0,
  });

  const result = ledger.spendStar();

  assert.equal(result.ok, true);
  assert.equal(result.item.id, allIds[1]);
  assert.deepEqual(store.getState().unlockedItems, [allIds[0], allIds[1]]);
  assert.equal(new Set(store.getState().unlockedItems).size, 2);
});

test('spending until all 15 are owned yields 15 different items, then stars are kept', () => {
  const { storage, store, ledger } = makeLedger({
    initial: { starsEarned: 16 },
    random: () => 0,
  });
  const won = [];

  for (let i = 0; i < 15; i += 1) {
    const result = ledger.spendStar();
    assert.equal(result.ok, true, `spend ${i + 1}`);
    won.push(result.item.id);
    assert.equal(ledger.balance(), 16 - (i + 1));
  }

  assert.equal(won.length, 15);
  assert.equal(new Set(won).size, 15);
  assert.deepEqual(won, allIds);

  const afterAll = store.getState();
  assert.equal(afterAll.starsEarned, 16);
  assert.equal(afterAll.starsSpent, 15);
  assert.equal(afterAll.unlockedItems.length, 15);
  assert.equal(ledger.balance(), 1);
  assert.deepEqual(ledger.ownedItems(), allItems);
  assert.equal(storage.calls.set.length, 15);

  assert.deepEqual(ledger.spendStar(), { ok: false, reason: 'all-owned' });
  assert.deepEqual(store.getState(), afterAll);
  assert.equal(storage.calls.set.length, 15);
});

test('a failed save on spend loses no star and unlocks nothing', () => {
  const { storage, store, ledger } = makeLedger({ initial: { starsEarned: 1 } });
  const before = store.getState();
  const savedBefore = storage.raw(KEY);
  storage.failWrites = true;

  assert.deepEqual(ledger.spendStar(), { ok: false, reason: 'save-failed' });

  assert.deepEqual(store.getState(), before);
  assert.equal(store.getState().starsEarned, 1);
  assert.equal(store.getState().starsSpent, 0);
  assert.deepEqual(store.getState().unlockedItems, []);
  assert.equal(ledger.balance(), 1);
  assert.equal(storage.raw(KEY), savedBefore);
});

test('a failed save on completion gives no reward', () => {
  const { storage, store, ledger } = makeLedger();
  storage.failWrites = true;

  assert.deepEqual(ledger.completeQuiz(key('l3'), { allCorrect: true }), { starAwarded: false });

  assert.equal(ledger.balance(), 0);
  assert.deepEqual(store.getState().completedLessons, []);
  assert.deepEqual(store.getState().stickers, []);
  assert.equal(storage.raw(KEY), null);
});

test('ownedItems exposes only owned items and returns a copy', () => {
  const { ledger } = makeLedger({
    initial: { starsEarned: 2, unlockedItems: [allIds[0], allIds[10]] },
  });

  const owned = ledger.ownedItems();
  assert.deepEqual(owned, [allItems[0], allItems[10]]);
  assert.equal(owned.length, 2);

  owned.push({ id: 'hacked', name: 'hacked', slot: 'accessory' });
  owned[0].name = 'changed';

  assert.deepEqual(ledger.ownedItems(), [allItems[0], allItems[10]]);
});

test('ownedItems returns all items when everything is owned', () => {
  const { ledger } = makeLedger({
    initial: { starsEarned: 15, starsSpent: 15, unlockedItems: allIds },
  });

  assert.deepEqual(ledger.ownedItems(), allItems);
});

test('an owned accessory can be worn in its own slot', () => {
  const { storage, store, ledger } = makeLedger({
    initial: { starsEarned: 1, unlockedItems: [allIds[0]] },
  });

  assert.equal(ledger.wear('accessory', allIds[0]), true);
  assert.equal(store.getState().worn.accessory, allIds[0]);
  assert.equal(store.getState().worn.outfit, null);
  assert.equal(storage.calls.set.length, 1);
  assert.equal(savedState(storage).worn.accessory, allIds[0]);
});

test('an owned outfit can be worn in its own slot', () => {
  const outfit = allIds[9];
  const { store, ledger } = makeLedger({
    initial: { starsEarned: 1, unlockedItems: [outfit] },
  });

  assert.equal(ledger.wear('outfit', outfit), true);
  assert.equal(store.getState().worn.outfit, outfit);
  assert.equal(store.getState().worn.accessory, null);
});

test('locked items cannot be worn', () => {
  const { storage, store, ledger } = makeLedger();
  const before = store.getState();

  assert.equal(ledger.wear('accessory', allIds[0]), false);
  assert.deepEqual(store.getState(), before);
  assert.equal(storage.calls.set.length, 0);
});

test('an item cannot be worn in the wrong slot', () => {
  const outfit = allIds[9];
  const { storage, store, ledger } = makeLedger({
    initial: { starsEarned: 1, unlockedItems: [outfit] },
  });
  const before = store.getState();

  assert.equal(ledger.wear('accessory', outfit), false);
  assert.deepEqual(store.getState(), before);
  assert.equal(storage.calls.set.length, 0);
});

test('null removes the item from its slot', () => {
  const accessory = allIds[0];
  const { storage, store, ledger } = makeLedger({
    initial: {
      starsEarned: 1,
      unlockedItems: [accessory],
      worn: { accessory, outfit: null },
    },
  });

  assert.equal(ledger.wear('accessory', null), true);
  assert.equal(store.getState().worn.accessory, null);
  assert.equal(storage.calls.set.length, 1);
});

test('invalid slots and unknown ids are refused', () => {
  const accessory = allIds[0];
  const { storage, store, ledger } = makeLedger({
    initial: { starsEarned: 1, unlockedItems: [accessory] },
  });
  const before = store.getState();

  assert.equal(ledger.wear('hat', accessory), false);
  assert.equal(ledger.wear('accessory', 'missing'), false);
  assert.equal(ledger.wear('accessory', ''), false);
  assert.equal(ledger.wear(null, accessory), false);

  assert.deepEqual(store.getState(), before);
  assert.equal(storage.calls.set.length, 0);
});

test('a failed save on wear changes nothing', () => {
  const accessory = allIds[0];
  const { storage, store, ledger } = makeLedger({
    initial: { starsEarned: 1, unlockedItems: [accessory] },
  });
  const before = store.getState();
  storage.failWrites = true;

  assert.equal(ledger.wear('accessory', accessory), false);
  assert.deepEqual(store.getState(), before);
  assert.equal(store.getState().worn.accessory, null);
});

test('the catalogue has the required 15 items', () => {
  assert.deepEqual(Object.keys(catalogue), ['accessories', 'outfits']);
  assert.deepEqual(catalogue.accessories, [
    { id: 'white-cap', name: 'طاقية بيضاء' },
    { id: 'red-ghutra', name: 'غترة حمراء بعقال' },
    { id: 'blue-cap', name: 'كاب أزرق' },
    { id: 'gold-crown', name: 'تاج ذهبي' },
    { id: 'glasses', name: 'نظارة' },
    { id: 'red-scarf', name: 'وشاح أحمر' },
    { id: 'medal', name: 'ميدالية' },
    { id: 'red-cape', name: 'رداء أحمر' },
    { id: 'backpack', name: 'حقيبة ظهر' },
  ]);
  assert.deepEqual(catalogue.outfits, [
    { id: 'shirt-blue', name: 'قميص أزرق' },
    { id: 'shirt-red', name: 'قميص أحمر' },
    { id: 'shirt-yellow', name: 'قميص أصفر' },
    { id: 'shirt-purple', name: 'قميص بنفسجي' },
    { id: 'thobe-white', name: 'ثوب أبيض' },
    { id: 'school-uniform', name: 'زي مدرسي' },
  ]);
  assert.equal(allIds.length, 15);
  assert.equal(new Set(allIds).size, 15);
  assert.equal(allIds.includes('green-shirt'), false);
});
