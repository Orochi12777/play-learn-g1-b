import test from 'node:test';
import assert from 'node:assert/strict';
import { lessonKey } from '../../docs/engine/lesson-key.js';
import { createProgressStore, PROGRESS_STORAGE_KEY } from '../../docs/engine/progress-store.js';
import { createRewardLedger } from '../../docs/engine/reward-ledger.js';
import { createLessonSequence, LESSON_STATUS } from '../../docs/engine/lesson-sequence.js';

const KEY = PROGRESS_STORAGE_KEY;
const sticker = (key) => `sticker-${key}`;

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

test('two lessons with the same short id in different subjects do not collide', () => {
  const lessons = [
    { subject: 'ar1', id: 'u1-meem', letter: 'م' },
    { subject: 'ar1', id: 'u1-baa', letter: 'ب' },
    { subject: 'math1', id: 'u1-meem', letter: '1' },
  ];
  const firstKey = lessonKey('ar1', 'u1-meem');
  const otherKey = lessonKey('math1', 'u1-meem');
  const storage = makeStorage();
  const store = createProgressStore({ storage });
  const ledger = createRewardLedger({ store, items: [] });

  assert.deepEqual(ledger.completeQuiz(firstKey, { allCorrect: true }), { starAwarded: true });

  const model = createLessonSequence(lessons, store.getState().completedLessons);
  assert.deepEqual(model.entries.map((entry) => entry.status), [
    LESSON_STATUS.COMPLETED,
    LESSON_STATUS.NEXT,
    LESSON_STATUS.LOCKED,
  ]);
  assert.equal(model.entries[2].key, otherKey);
  assert.equal(store.getState().completedLessons.includes(otherKey), false);
  assert.deepEqual(store.getState().completedLessons, [firstKey]);
  assert.deepEqual(store.getState().stickers, [sticker(firstKey)]);

  assert.deepEqual(ledger.completeQuiz(otherKey, { allCorrect: true }), { starAwarded: true });
  assert.equal(store.getState().starsEarned, 2);
  assert.deepEqual(store.getState().completedLessons, [firstKey, otherKey]);
  assert.deepEqual(store.getState().stickers, [sticker(firstKey), sticker(otherKey)]);
  assert.notEqual(sticker(firstKey), sticker(otherKey));

  assert.deepEqual(ledger.completeQuiz(firstKey, { allCorrect: true }), { starAwarded: false });
  assert.equal(store.getState().starsEarned, 2);
});

test('stored keys are never bare lesson ids', () => {
  const storage = makeStorage();
  const store = createProgressStore({ storage });
  const ledger = createRewardLedger({ store, items: [] });
  const firstKey = lessonKey('ar1', 'u1-meem');
  const otherKey = lessonKey('math1', 'u1-meem');

  ledger.completeQuiz(firstKey, { allCorrect: true });
  ledger.completeQuiz(otherKey, { allCorrect: true });

  const saved = JSON.parse(storage.raw(KEY));
  assert.deepEqual(saved.completedLessons, [firstKey, otherKey]);
  assert.deepEqual(saved.stickers, [sticker(firstKey), sticker(otherKey)]);
  for (const key of saved.completedLessons) {
    assert.ok(key.includes('/'), `bare completed id was stored: ${key}`);
    assert.notEqual(key, 'u1-meem');
  }
  for (const id of saved.stickers) {
    assert.ok(id.startsWith('sticker-ar1/') || id.startsWith('sticker-math1/'));
    assert.notEqual(id, 'sticker-u1-meem');
  }

  assert.equal(store.update((state) => ({ ...state, completedLessons: ['u1-meem'] })), false);
  assert.equal(
    store.update((state) => ({ ...state, stickers: ['sticker-u1-meem'] })),
    false,
  );
});
