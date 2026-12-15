import test from 'node:test';
import assert from 'node:assert/strict';
import { lessonKey } from '../../docs/engine/lesson-key.js';
import {
  createProgressStore,
  PROGRESS_VERSION,
  PROGRESS_STORAGE_KEY,
  PROGRESS_BACKUP_KEY,
} from '../../docs/engine/progress-store.js';

const KEY = PROGRESS_STORAGE_KEY;
const BACKUP = PROGRESS_BACKUP_KEY;

const key = (id, subject = 'ar1') => lessonKey(subject, id);
const sticker = (id, subject = 'ar1') => `sticker-${key(id, subject)}`;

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
    keys() {
      return [...data.keys()];
    },
    dump() {
      return Object.fromEntries(data);
    },
  };
}

function validState(overrides = {}) {
  return {
    ...defaultState(),
    ...overrides,
    worn: { accessory: null, outfit: null, ...(overrides.worn ?? {}) },
  };
}

function completeLessonViaUpdate(store, lessonId) {
  return store.update((state) => {
    if (typeof lessonId !== 'string' || lessonId.trim().length === 0) {
      return null;
    }
    if (state.completedLessons.includes(lessonId)) {
      return state;
    }
    return {
      ...state,
      completedLessons: [...state.completedLessons, lessonId],
    };
  });
}

test('fresh store returns the default state', () => {
  const storage = makeStorage();
  const store = createProgressStore({ storage });
  assert.deepEqual(store.getState(), defaultState());
  assert.equal(storage.calls.set.length, 0);
});

test('loads a valid current version state with subject keys', () => {
  const saved = validState({
    starsEarned: 8,
    starsSpent: 2,
    completedLessons: [key('l1'), key('l2')],
    stickers: [sticker('l1')],
    unlockedItems: ['u1'],
    worn: { accessory: 'hat', outfit: 'cape' },
  });
  const storage = makeStorage({ [KEY]: JSON.stringify(saved) });
  const store = createProgressStore({ storage });
  assert.deepEqual(store.getState(), saved);
  assert.equal(storage.calls.set.length, 0);
});

test('duplicate saved ids are de-duplicated', () => {
  const saved = validState({
    completedLessons: [key('a'), key('a'), key('b')],
    stickers: [sticker('a'), sticker('a')],
    unlockedItems: ['u', 'u', 'u'],
  });
  const storage = makeStorage({ [KEY]: JSON.stringify(saved) });
  const store = createProgressStore({ storage });
  assert.deepEqual(store.getState().completedLessons, [key('a'), key('b')]);
  assert.deepEqual(store.getState().stickers, [sticker('a')]);
  assert.deepEqual(store.getState().unlockedItems, ['u']);
  assert.equal(storage.calls.set.length, 0);
});

test('missing optional fields load safely', () => {
  const storage = makeStorage({ [KEY]: JSON.stringify({ version: PROGRESS_VERSION, starsEarned: 1, starsSpent: 0 }) });
  const store = createProgressStore({ storage });
  assert.deepEqual(store.getState(), validState({ starsEarned: 1 }));
});

test('getState returns a copy that cannot change the store', () => {
  const saved = validState({
    starsEarned: 3,
    starsSpent: 1,
    completedLessons: [key('l1')],
    stickers: [sticker('l1')],
    unlockedItems: ['u1'],
    worn: { accessory: 'hat', outfit: null },
  });
  const storage = makeStorage({ [KEY]: JSON.stringify(saved) });
  const store = createProgressStore({ storage });

  const copy = store.getState();
  copy.starsEarned = 99;
  copy.completedLessons.push('hacked');
  copy.stickers.length = 0;
  copy.unlockedItems.push('hacked');
  copy.worn.accessory = 'hacked';

  assert.deepEqual(store.getState(), saved);
  assert.deepEqual(JSON.parse(storage.raw(KEY)), saved);
  assert.deepEqual(createProgressStore({ storage }).getState(), saved);
});

test('a second store sees writes made by the first store', () => {
  const storage = makeStorage();
  const first = createProgressStore({ storage });
  const second = createProgressStore({ storage });

  assert.equal(first.update((state) => ({
    ...state,
    starsEarned: 1,
    completedLessons: [key('l1')],
  })), true);

  assert.equal(second.getState().starsEarned, 1);
  assert.deepEqual(second.getState().completedLessons, [key('l1')]);
});

test('a stale store update keeps newer data from another store', () => {
  const storage = makeStorage();
  const first = createProgressStore({ storage });
  const second = createProgressStore({ storage });

  assert.equal(first.update((state) => ({
    ...state,
    starsEarned: 2,
    completedLessons: [key('l1')],
  })), true);

  assert.equal(second.update((state) => ({
    ...state,
    stickers: [...state.stickers, sticker('l1')],
  })), true);

  const saved = JSON.parse(storage.raw(KEY));
  assert.equal(saved.starsEarned, 2);
  assert.deepEqual(saved.completedLessons, [key('l1')]);
  assert.deepEqual(saved.stickers, [sticker('l1')]);
});

test('getState re-reads storage written by another store', () => {
  const storage = makeStorage();
  const first = createProgressStore({ storage });
  const second = createProgressStore({ storage });

  assert.equal(first.update((state) => ({ ...state, starsEarned: 4 })), true);
  assert.equal(second.getState().starsEarned, 4);
});

test('corrupt data that appears after startup is backed up before an update', () => {
  const storage = makeStorage();
  const store = createProgressStore({ storage });

  storage.setItem(KEY, 'broken-later');
  assert.deepEqual(store.getState(), defaultState());
  assert.equal(storage.raw(KEY), 'broken-later');

  assert.equal(store.update((state) => ({ ...state, starsEarned: 1 })), true);
  assert.equal(storage.raw(BACKUP), 'broken-later');
  assert.equal(JSON.parse(storage.raw(KEY)).starsEarned, 1);
});

test('a newer version that appears later is never overwritten', () => {
  const storage = makeStorage();
  const store = createProgressStore({ storage });
  const newer = JSON.stringify({
    version: 99,
    starsEarned: 50,
    starsSpent: 1,
    completedLessons: [key('future')],
    stickers: [],
    unlockedItems: [],
    worn: { accessory: null, outfit: null },
  });
  storage.setItem(KEY, newer);

  assert.deepEqual(store.getState(), defaultState());
  assert.equal(store.update((state) => ({ ...state, starsEarned: 1 })), false);
  assert.equal(store.reset(), false);
  assert.equal(storage.raw(KEY), newer);
  assert.equal(storage.raw(BACKUP), null);
});

test('storage that becomes unreadable blocks writes', () => {
  const storage = makeStorage();
  const store = createProgressStore({ storage });
  const writes = storage.calls.set.length;
  storage.getItem = () => {
    throw new Error('denied');
  };

  assert.deepEqual(store.getState(), defaultState());
  assert.equal(store.update((state) => ({ ...state, starsEarned: 1 })), false);
  assert.equal(store.reset(), false);
  assert.equal(storage.calls.set.length, writes);
});

test('update completes a lesson once and survives reload', () => {
  const storage = makeStorage();
  const store = createProgressStore({ storage });

  assert.equal(completeLessonViaUpdate(store, key('l1')), true);
  assert.equal(storage.calls.set.length, 1);
  assert.equal(completeLessonViaUpdate(store, key('l1')), true);
  assert.equal(storage.calls.set.length, 1);
  assert.deepEqual(store.getState().completedLessons, [key('l1')]);
  assert.equal(store.getState().starsEarned, 0);
  assert.equal(store.getState().starsSpent, 0);

  const reloaded = createProgressStore({ storage });
  assert.deepEqual(reloaded.getState().completedLessons, [key('l1')]);
});

test('update rejects invalid completion ids and bare lesson ids', () => {
  const storage = makeStorage();
  const store = createProgressStore({ storage });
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
    assert.equal(completeLessonViaUpdate(store, id), false, String(id));
  }
  assert.deepEqual(store.getState().completedLessons, []);
  assert.equal(storage.calls.set.length, 0);
});

test('store no longer exposes completeLesson', () => {
  const store = createProgressStore({ storage: makeStorage() });
  assert.equal(typeof store.completeLesson, 'undefined');
});

test('update saves a valid state in one write', () => {
  const storage = makeStorage();
  const store = createProgressStore({ storage });
  const next = validState({
    starsEarned: 3,
    starsSpent: 1,
    completedLessons: [key('l1')],
    stickers: [sticker('l1')],
    unlockedItems: ['u1'],
    worn: { accessory: 'hat', outfit: 'cape' },
  });

  assert.equal(store.update(() => next), true);
  assert.deepEqual(store.getState(), next);
  assert.equal(storage.calls.set.length, 1);
  assert.equal(storage.calls.set[0][0], KEY);
  assert.equal(storage.raw(BACKUP), null);
  assert.deepEqual(JSON.parse(storage.raw(KEY)), next);
});

test('update rejects a throwing callback', () => {
  const storage = makeStorage();
  const store = createProgressStore({ storage });
  const before = store.getState();

  assert.equal(store.update(() => {
    throw new Error('nope');
  }), false);
  assert.deepEqual(store.getState(), before);
  assert.equal(storage.calls.set.length, 0);
});

test('update rejects an invalid state', () => {
  const invalidUpdates = [
    () => null,
    (state) => ({ ...state, version: 1 }),
    (state) => ({ ...state, starsEarned: -1 }),
    (state) => ({ ...state, starsSpent: 1.5 }),
    (state) => ({ ...state, starsEarned: '3' }),
    (state) => ({ ...state, starsEarned: 2, starsSpent: 3 }),
    (state) => ({ ...state, completedLessons: 'l1' }),
    (state) => ({ ...state, completedLessons: [key('l1'), key('l1')] }),
    (state) => ({ ...state, completedLessons: ['l1'] }),
    (state) => ({ ...state, stickers: [3] }),
    (state) => ({ ...state, stickers: ['sticker-l1'] }),
    (state) => ({ ...state, unlockedItems: [''] }),
    (state) => ({ ...state, worn: null }),
    (state) => ({ ...state, worn: { accessory: '', outfit: null } }),
    (state) => ({ ...state, worn: { accessory: null } }),
  ];

  for (const fn of invalidUpdates) {
    const storage = makeStorage();
    const store = createProgressStore({ storage });
    assert.equal(store.update(fn), false);
    assert.deepEqual(store.getState(), defaultState());
    assert.equal(storage.calls.set.length, 0);
  }
});

test('stars stay separate and the derived balance never goes negative', () => {
  const storage = makeStorage();
  const store = createProgressStore({ storage });

  assert.equal(store.update((state) => ({ ...state, starsEarned: 5, starsSpent: 3 })), true);
  let state = store.getState();
  assert.equal(state.starsEarned, 5);
  assert.equal(state.starsSpent, 3);
  assert.equal(Math.max(0, state.starsEarned - state.starsSpent), 2);

  assert.equal(store.update((s) => ({ ...s, starsSpent: 9 })), false);
  state = store.getState();
  assert.equal(state.starsEarned, 5);
  assert.equal(state.starsSpent, 3);
  assert.equal(Math.max(0, state.starsEarned - state.starsSpent), 2);

  assert.equal(store.update((s) => ({ ...s, starsSpent: 5 })), true);
  state = store.getState();
  assert.equal(state.starsEarned, 5);
  assert.equal(state.starsSpent, 5);
  assert.equal(Math.max(0, state.starsEarned - state.starsSpent), 0);
});

test('reset clears this app\'s data', () => {
  const storage = makeStorage();
  const store = createProgressStore({ storage });
  assert.equal(completeLessonViaUpdate(store, key('l1')), true);
  storage.setItem(BACKUP, 'old-backup');

  assert.equal(store.reset(), true);
  assert.deepEqual(store.getState(), defaultState());
  assert.equal(storage.raw(KEY), null);
  assert.equal(storage.raw(BACKUP), null);
});

test('reset reports a failed clear', () => {
  const storage = makeStorage();
  const store = createProgressStore({ storage });
  assert.equal(completeLessonViaUpdate(store, key('l1')), true);
  const before = store.getState();

  storage.removeItem = () => {
    throw new Error('blocked');
  };

  assert.equal(store.reset(), false);
  assert.deepEqual(store.getState(), before);
  assert.notEqual(storage.raw(KEY), null);
});

test('reset refuses while a corrupt value still needs a backup', () => {
  const original = 'broken';
  const storage = makeStorage({ [KEY]: original });
  const realSet = storage.setItem.bind(storage);
  storage.setItem = (key, value) => {
    if (key === BACKUP) {
      throw new Error('full');
    }
    realSet(key, value);
  };

  const store = createProgressStore({ storage });
  assert.deepEqual(store.getState(), defaultState());
  assert.equal(storage.raw(BACKUP), null);

  assert.equal(store.reset(), false);
  assert.equal(storage.raw(KEY), original);
  assert.equal(storage.raw(BACKUP), null);
  assert.deepEqual(store.getState(), defaultState());
});

test('migrates a version 0 shape through the chain', () => {
  const original = JSON.stringify({
    version: 0,
    stars: 4,
    completed: ['a', 'b', 'a'],
    stickers: ['sticker-a'],
    unlocked: ['u'],
    worn: { accessory: 'hat', outfit: null },
  });
  const storage = makeStorage({ [KEY]: original });
  const store = createProgressStore({ storage });

  const expected = validState({
    starsEarned: 4,
    completedLessons: [key('a'), key('b')],
    stickers: [sticker('a')],
    unlockedItems: ['u'],
    worn: { accessory: 'hat', outfit: null },
  });
  assert.deepEqual(store.getState(), expected);
  assert.equal(storage.raw(BACKUP), original);
  assert.deepEqual(JSON.parse(storage.raw(KEY)), expected);
});

test('migrates a version 1 shape', () => {
  const original = JSON.stringify({
    version: 1,
    stars: 7,
    completedLessons: ['l1'],
    stickers: ['sticker-l1'],
    unlockedItems: ['u1'],
    worn: { accessory: null, outfit: 'cape' },
  });
  const storage = makeStorage({ [KEY]: original });
  const store = createProgressStore({ storage });

  const expected = validState({
    starsEarned: 7,
    completedLessons: [key('l1')],
    stickers: [sticker('l1')],
    unlockedItems: ['u1'],
    worn: { accessory: null, outfit: 'cape' },
  });
  assert.deepEqual(store.getState(), expected);
  assert.equal(storage.raw(BACKUP), original);
  assert.deepEqual(JSON.parse(storage.raw(KEY)), expected);
});

test('migrates a pre-versioned version 0 shape', () => {
  const original = JSON.stringify({
    stars: 2,
    completed: ['x'],
    stickers: [],
    unlocked: [],
    worn: { accessory: null, outfit: null },
  });
  const storage = makeStorage({ [KEY]: original });
  const store = createProgressStore({ storage });

  assert.deepEqual(store.getState(), validState({ starsEarned: 2, completedLessons: [key('x')] }));
  assert.equal(storage.raw(BACKUP), original);
  assert.equal(JSON.parse(storage.raw(KEY)).version, PROGRESS_VERSION);
});

test('a version 2 save migrates bare lesson ids to subject keys and keeps stars, lessons and stickers', () => {
  const original = JSON.stringify({
    version: 2,
    starsEarned: 5,
    starsSpent: 1,
    completedLessons: ['l1', 'l2'],
    stickers: ['sticker-l1', 'sticker-l2'],
    unlockedItems: ['u1'],
    worn: { accessory: 'hat', outfit: null },
  });
  const storage = makeStorage({ [KEY]: original });
  const store = createProgressStore({ storage });

  const expected = validState({
    starsEarned: 5,
    starsSpent: 1,
    completedLessons: [key('l1'), key('l2')],
    stickers: [sticker('l1'), sticker('l2')],
    unlockedItems: ['u1'],
    worn: { accessory: 'hat', outfit: null },
  });
  assert.deepEqual(store.getState(), expected);
  assert.equal(storage.raw(BACKUP), original);
  assert.deepEqual(JSON.parse(storage.raw(KEY)), expected);
});

test('running the version 2 migration twice changes nothing', () => {
  const original = JSON.stringify({
    version: 2,
    starsEarned: 6,
    starsSpent: 2,
    completedLessons: ['l1', 'l2'],
    stickers: ['sticker-l1', 'sticker-l2'],
    unlockedItems: [],
    worn: { accessory: null, outfit: null },
  });
  const storage = makeStorage({ [KEY]: original });
  const first = createProgressStore({ storage });
  const firstState = first.getState();
  const firstRaw = storage.raw(KEY);
  const writes = storage.calls.set.length;

  const second = createProgressStore({ storage });

  assert.deepEqual(second.getState(), firstState);
  assert.equal(storage.raw(KEY), firstRaw);
  assert.equal(storage.calls.set.length, writes);
  assert.deepEqual(second.getState().completedLessons, [key('l1'), key('l2')]);
  assert.deepEqual(second.getState().stickers, [sticker('l1'), sticker('l2')]);
});

test('a version 2 save that already holds keys is not prefixed again', () => {
  const original = JSON.stringify({
    version: 2,
    starsEarned: 3,
    starsSpent: 0,
    completedLessons: [key('l1')],
    stickers: [sticker('l1')],
    unlockedItems: [],
    worn: { accessory: null, outfit: null },
  });
  const storage = makeStorage({ [KEY]: original });
  const store = createProgressStore({ storage });

  assert.deepEqual(store.getState().completedLessons, [key('l1')]);
  assert.deepEqual(store.getState().stickers, [sticker('l1')]);
  assert.deepEqual(JSON.parse(storage.raw(KEY)).completedLessons, [key('l1')]);
});

test('a corrupt version 2 entry is dropped without losing the other entries', () => {
  const original = JSON.stringify({
    version: 2,
    starsEarned: 4,
    starsSpent: 1,
    completedLessons: ['l1', 'Bad Id', 7, 'l2'],
    stickers: ['sticker-l1', 'not-a-sticker', 'sticker-l2'],
    unlockedItems: ['u1'],
    worn: { accessory: null, outfit: null },
  });
  const storage = makeStorage({ [KEY]: original });
  let store;

  assert.doesNotThrow(() => {
    store = createProgressStore({ storage });
  });

  const state = store.getState();
  assert.equal(state.starsEarned, 4);
  assert.equal(state.starsSpent, 1);
  assert.deepEqual(state.completedLessons, [key('l1'), key('l2')]);
  assert.deepEqual(state.stickers, [sticker('l1'), sticker('l2')]);
  assert.deepEqual(state.unlockedItems, ['u1']);
});

test('a failed migration write keeps the old value', () => {
  const original = JSON.stringify({
    version: 1,
    stars: 2,
    completedLessons: ['l1'],
    stickers: [],
    unlockedItems: [],
    worn: { accessory: null, outfit: null },
  });
  const storage = makeStorage({ [KEY]: original });
  const realSet = storage.setItem.bind(storage);
  let failNextMainWrite = true;
  storage.setItem = (key, value) => {
    if (key === KEY && failNextMainWrite) {
      failNextMainWrite = false;
      throw new Error('full');
    }
    realSet(key, value);
  };

  const store = createProgressStore({ storage });
  assert.equal(store.getState().version, PROGRESS_VERSION);
  assert.equal(JSON.parse(storage.raw(KEY)).version, 1);
  assert.equal(storage.raw(BACKUP), original);

  assert.equal(completeLessonViaUpdate(store, key('l2')), true);
  const saved = JSON.parse(storage.raw(KEY));
  assert.equal(saved.version, PROGRESS_VERSION);
  assert.deepEqual(saved.completedLessons, [key('l1'), key('l2')]);
});

test('corrupt JSON is backed up and starts safely', () => {
  const original = '{not valid json';
  const storage = makeStorage({ [KEY]: original });
  const store = createProgressStore({ storage });

  assert.deepEqual(store.getState(), defaultState());
  assert.equal(storage.raw(BACKUP), original);
  assert.equal(storage.raw(KEY), original);
  assert.equal(storage.calls.set[0][0], BACKUP);

  assert.equal(completeLessonViaUpdate(store, key('l1')), true);
  assert.equal(storage.raw(BACKUP), original);
  const saved = JSON.parse(storage.raw(KEY));
  assert.equal(saved.version, PROGRESS_VERSION);
  assert.deepEqual(saved.completedLessons, [key('l1')]);
});

test('an invalid saved shape is backed up', () => {
  const original = JSON.stringify({
    version: PROGRESS_VERSION,
    starsEarned: -1,
    starsSpent: 0,
    completedLessons: [],
    stickers: [],
    unlockedItems: [],
    worn: { accessory: null, outfit: null },
  });
  const storage = makeStorage({ [KEY]: original });
  const store = createProgressStore({ storage });

  assert.deepEqual(store.getState(), defaultState());
  assert.equal(storage.raw(BACKUP), original);
  assert.equal(storage.raw(KEY), original);
});

test('a saved state that spent more stars than it earned is corrupt', () => {
  const original = JSON.stringify(validState({
    starsEarned: 2,
    starsSpent: 5,
    completedLessons: [key('l1')],
  }));
  const storage = makeStorage({ [KEY]: original });
  const store = createProgressStore({ storage });

  assert.deepEqual(store.getState(), defaultState());
  assert.equal(storage.raw(BACKUP), original);
  assert.equal(storage.raw(KEY), original);
});

test('corrupt data is backed up before the first save', () => {
  const original = 'broken';
  const storage = makeStorage({ [KEY]: original });
  const store = createProgressStore({ storage });

  assert.equal(completeLessonViaUpdate(store, key('l1')), true);
  assert.equal(storage.raw(BACKUP), original);
  assert.equal(storage.calls.set.filter(([key]) => key === BACKUP).length, 1);
  const saved = JSON.parse(storage.raw(KEY));
  assert.deepEqual(saved.completedLessons, [key('l1')]);
});

test('a corrupt value is not overwritten without a backup', () => {
  const original = 'broken';
  const storage = makeStorage({ [KEY]: original });
  const realSet = storage.setItem.bind(storage);
  storage.setItem = (key, value) => {
    if (key === BACKUP) {
      throw new Error('full');
    }
    realSet(key, value);
  };

  const store = createProgressStore({ storage });
  assert.deepEqual(store.getState(), defaultState());
  assert.equal(storage.raw(KEY), original);
  assert.equal(storage.raw(BACKUP), null);
  assert.equal(completeLessonViaUpdate(store, key('l1')), false);
  assert.equal(storage.raw(KEY), original);
  assert.equal(storage.raw(BACKUP), null);
});

const V1_SAVE = JSON.stringify({
  version: 1,
  stars: 7,
  completedLessons: ['l1'],
  stickers: ['sticker-l1'],
  unlockedItems: ['u1'],
  worn: { accessory: null, outfit: null },
});

test('corruption after a migration keeps the pre-migration backup', () => {
  const storage = makeStorage({ [KEY]: V1_SAVE });
  createProgressStore({ storage });
  assert.equal(storage.raw(BACKUP), V1_SAVE);

  storage.setItem(KEY, '{broken');
  const store = createProgressStore({ storage });
  assert.deepEqual(store.getState(), defaultState());
  assert.equal(storage.raw(BACKUP), V1_SAVE);
  assert.equal(storage.raw(`${BACKUP}.1`), '{broken');

  assert.equal(completeLessonViaUpdate(store, key('l2')), true);
  assert.equal(storage.raw(BACKUP), V1_SAVE);
  assert.equal(storage.raw(`${BACKUP}.1`), '{broken');
});

test('every different corrupt value gets its own backup', () => {
  const storage = makeStorage({ [KEY]: 'broken-1' });
  createProgressStore({ storage });
  storage.setItem(KEY, 'broken-2');
  createProgressStore({ storage });
  storage.setItem(KEY, 'broken-3');
  createProgressStore({ storage });

  assert.equal(storage.raw(BACKUP), 'broken-1');
  assert.equal(storage.raw(`${BACKUP}.1`), 'broken-2');
  assert.equal(storage.raw(`${BACKUP}.2`), 'broken-3');
});

test('reloading the same corrupt value does not add backups', () => {
  const storage = makeStorage({ [BACKUP]: V1_SAVE, [KEY]: 'broken' });
  createProgressStore({ storage });
  createProgressStore({ storage });
  const store = createProgressStore({ storage });

  assert.equal(storage.calls.set.length, 1);
  assert.equal(storage.raw(`${BACKUP}.1`), 'broken');
  assert.equal(storage.raw(`${BACKUP}.2`), null);
  assert.equal(completeLessonViaUpdate(store, key('l1')), true);
  assert.equal(storage.raw(BACKUP), V1_SAVE);
});

test('a migration does not replace an existing backup', () => {
  const storage = makeStorage({ [BACKUP]: 'older-copy', [KEY]: V1_SAVE });
  const store = createProgressStore({ storage });

  assert.equal(store.getState().starsEarned, 7);
  assert.equal(storage.raw(BACKUP), 'older-copy');
  assert.equal(storage.raw(`${BACKUP}.1`), V1_SAVE);
  assert.equal(JSON.parse(storage.raw(KEY)).version, PROGRESS_VERSION);
});

test('a failed write to a later backup slot blocks saving', () => {
  const storage = makeStorage({ [BACKUP]: V1_SAVE, [KEY]: 'broken' });
  const realSet = storage.setItem.bind(storage);
  storage.setItem = (key, value) => {
    if (key === `${BACKUP}.1`) {
      throw new Error('full');
    }
    realSet(key, value);
  };
  const store = createProgressStore({ storage });

  assert.equal(completeLessonViaUpdate(store, key('l1')), false);
  assert.equal(store.update((state) => ({ ...state, starsEarned: 1 })), false);
  assert.deepEqual(store.getState(), defaultState());
  assert.equal(storage.raw(KEY), 'broken');
  assert.equal(storage.raw(BACKUP), V1_SAVE);
  assert.equal(storage.raw(`${BACKUP}.1`), null);
});

test('an unreadable backup slot is never written over', () => {
  const storage = makeStorage({ [BACKUP]: V1_SAVE, [KEY]: 'broken' });
  const realGet = storage.getItem.bind(storage);
  storage.getItem = (key) => {
    if (key === BACKUP) {
      throw new Error('denied');
    }
    return realGet(key);
  };
  const store = createProgressStore({ storage });

  assert.equal(completeLessonViaUpdate(store, key('l1')), false);
  assert.equal(storage.calls.set.length, 0);
  assert.equal(storage.raw(KEY), 'broken');
  assert.equal(storage.raw(BACKUP), V1_SAVE);
});

test('when every backup slot is used nothing is overwritten', () => {
  const initial = { [KEY]: 'broken', [BACKUP]: 'old-0' };
  for (let slot = 1; slot < 100; slot += 1) {
    initial[`${BACKUP}.${slot}`] = `old-${slot}`;
  }
  const storage = makeStorage(initial);
  const store = createProgressStore({ storage });

  assert.equal(completeLessonViaUpdate(store, key('l1')), false);
  assert.equal(storage.calls.set.length, 0);
  assert.deepEqual(storage.dump(), initial);
});

test('reset also clears numbered backup slots', () => {
  const storage = makeStorage({ [BACKUP]: V1_SAVE, [KEY]: 'broken' });
  const store = createProgressStore({ storage });
  assert.equal(storage.raw(`${BACKUP}.1`), 'broken');

  assert.equal(store.reset(), true);
  assert.deepEqual(storage.keys(), []);
});

test('a newer version is never overwritten or downgraded', () => {
  const original = JSON.stringify({
    version: 99,
    starsEarned: 50,
    starsSpent: 1,
    completedLessons: [key('future')],
    stickers: [],
    unlockedItems: [],
    worn: { accessory: null, outfit: null },
  });
  const storage = makeStorage({ [KEY]: original });
  const store = createProgressStore({ storage });

  assert.deepEqual(store.getState(), defaultState());
  assert.equal(completeLessonViaUpdate(store, key('l1')), false);
  assert.equal(store.update((state) => ({ ...state, starsEarned: 1 })), false);
  assert.equal(store.reset(), false);
  assert.equal(storage.raw(KEY), original);
  assert.equal(storage.raw(BACKUP), null);
  assert.equal(storage.calls.set.length, 0);
});

test('missing storage never throws', () => {
  const store = createProgressStore({ storage: null });
  assert.deepEqual(store.getState(), defaultState());
  assert.equal(completeLessonViaUpdate(store, key('l1')), false);
  assert.equal(store.update((state) => state), false);
  assert.equal(store.reset(), false);
  assert.doesNotThrow(() => createProgressStore());
});

test('unreadable storage never throws or overwrites', () => {
  const storage = makeStorage();
  storage.getItem = () => {
    throw new Error('denied');
  };
  const store = createProgressStore({ storage });

  assert.deepEqual(store.getState(), defaultState());
  assert.equal(completeLessonViaUpdate(store, key('l1')), false);
  assert.equal(store.update((state) => ({ ...state, starsEarned: 1 })), false);
  assert.equal(store.reset(), false);
  assert.equal(storage.calls.set.length, 0);
});

test('a failed save changes nothing', () => {
  const storage = makeStorage();
  storage.setItem = () => {
    throw new Error('full');
  };
  const store = createProgressStore({ storage });
  const before = store.getState();

  assert.equal(completeLessonViaUpdate(store, key('l1')), false);
  assert.deepEqual(store.getState(), before);
  assert.equal(store.update((state) => ({ ...state, starsEarned: 2 })), false);
  assert.deepEqual(store.getState(), before);
  assert.equal(storage.raw(KEY), null);
});
