import test from 'node:test';
import assert from 'node:assert/strict';
import { lessonKey } from '../../docs/engine/lesson-key.js';
import {
  LESSON_STATUS,
  createLessonSequence,
} from '../../docs/engine/lesson-sequence.js';

const lessons = [
  { subject: 'ar1', id: 'u1-meem', letter: 'م', sound: 'مَ' },
  { subject: 'ar1', id: 'u1-baa', letter: 'ب', sound: 'بَ' },
  { subject: 'ar1', id: 'u1-laam', letter: 'ل', sound: 'لَ' },
  { subject: 'ar1', id: 'u1-daal', letter: 'د', sound: 'دَ' },
];

const ids = (items) => items.map((item) => item.id);
const statuses = (model) => model.entries.map((entry) => entry.status);
const keys = (...lessonIds) => lessonIds.map((id) => lessonKey('ar1', id));

test('nothing done: only the first lesson is next and open', () => {
  const model = createLessonSequence(lessons, []);

  assert.equal(model.nextLesson.id, 'u1-meem');
  assert.deepEqual(statuses(model), [
    LESSON_STATUS.NEXT,
    LESSON_STATUS.LOCKED,
    LESSON_STATUS.LOCKED,
    LESSON_STATUS.LOCKED,
  ]);
  assert.deepEqual(ids(model.open), ['u1-meem']);
  assert.deepEqual(model.completed, []);
  assert.deepEqual(ids(model.locked), ['u1-baa', 'u1-laam', 'u1-daal']);
});

test('some done: the first unfinished lesson is next and finished ones reopen', () => {
  const model = createLessonSequence(lessons, keys('u1-meem', 'u1-baa'));

  assert.equal(model.nextLesson.id, 'u1-laam');
  assert.deepEqual(ids(model.completed), ['u1-meem', 'u1-baa']);
  assert.deepEqual(ids(model.open), ['u1-meem', 'u1-baa', 'u1-laam']);
  assert.deepEqual(ids(model.locked), ['u1-daal']);
});

test('a gap in saved data: later lessons stay locked until the gap is filled', () => {
  const model = createLessonSequence(lessons, keys('u1-meem', 'u1-laam'));

  assert.equal(model.nextLesson.id, 'u1-baa');
  assert.deepEqual(statuses(model), [
    LESSON_STATUS.COMPLETED,
    LESSON_STATUS.NEXT,
    LESSON_STATUS.COMPLETED,
    LESSON_STATUS.LOCKED,
  ]);
  assert.deepEqual(ids(model.open), ['u1-meem', 'u1-baa', 'u1-laam']);
  assert.deepEqual(ids(model.locked), ['u1-daal']);
});

test('all done: no lesson is next and every lesson can be reopened', () => {
  const model = createLessonSequence(lessons, keys(...ids(lessons)));

  assert.equal(model.nextLesson, null);
  assert.deepEqual(statuses(model), [
    LESSON_STATUS.COMPLETED,
    LESSON_STATUS.COMPLETED,
    LESSON_STATUS.COMPLETED,
    LESSON_STATUS.COMPLETED,
  ]);
  assert.deepEqual(ids(model.open), ids(lessons));
  assert.deepEqual(model.locked, []);
});

test('unknown saved ids are ignored and never unlock a lesson', () => {
  const model = createLessonSequence(lessons, [
    lessonKey('ar1', 'u0-ghost'),
    lessonKey('ar1', 'u1-meem'),
    lessonKey('ar1', 'u9-fake'),
  ]);

  assert.equal(model.nextLesson.id, 'u1-baa');
  assert.deepEqual(ids(model.completed), ['u1-meem']);
  assert.deepEqual(ids(model.open), ['u1-meem', 'u1-baa']);
});

test('only unknown saved ids leaves the sequence at the start', () => {
  const model = createLessonSequence(lessons, [
    lessonKey('ar1', 'u0-ghost'),
    lessonKey('ar1', 'u9-fake'),
  ]);

  assert.equal(model.nextLesson.id, 'u1-meem');
  assert.deepEqual(model.completed, []);
  assert.deepEqual(ids(model.open), ['u1-meem']);
});

test('duplicate and non-string saved ids do not change the completed set', () => {
  const model = createLessonSequence(lessons, [
    lessonKey('ar1', 'u1-meem'),
    lessonKey('ar1', 'u1-meem'),
    ` ${lessonKey('ar1', 'u1-baa')} `,
    null,
    42,
    { key: lessonKey('ar1', 'u1-laam') },
  ]);

  assert.equal(model.nextLesson.id, 'u1-laam');
  assert.deepEqual(ids(model.completed), ['u1-meem', 'u1-baa']);
});

test('bare lesson ids in saved data never complete a keyed lesson', () => {
  const model = createLessonSequence(lessons, ['u1-meem', 'u1-baa']);

  assert.equal(model.nextLesson.id, 'u1-meem');
  assert.deepEqual(model.completed, []);
  assert.deepEqual(ids(model.open), ['u1-meem']);
});

test('the sequence compares subject keys, not bare lesson ids', () => {
  const mixed = [
    { subject: 'ar1', id: 'u1-meem' },
    { subject: 'math1', id: 'u1-meem' },
  ];
  const model = createLessonSequence(mixed, [lessonKey('ar1', 'u1-meem')]);

  assert.deepEqual(model.entries.map((entry) => entry.key), [
    lessonKey('ar1', 'u1-meem'),
    lessonKey('math1', 'u1-meem'),
  ]);
  assert.deepEqual(model.entries.map((entry) => entry.status), [
    LESSON_STATUS.COMPLETED,
    LESSON_STATUS.NEXT,
  ]);
  assert.equal(model.nextLesson.subject, 'math1');
});

test('out-of-order saved data honours finished lessons but keeps the hole next', () => {
  const model = createLessonSequence(lessons, keys('u1-daal'));

  assert.equal(model.nextLesson.id, 'u1-meem');
  assert.deepEqual(statuses(model), [
    LESSON_STATUS.NEXT,
    LESSON_STATUS.LOCKED,
    LESSON_STATUS.LOCKED,
    LESSON_STATUS.COMPLETED,
  ]);
  assert.deepEqual(ids(model.completed), ['u1-daal']);
  assert.deepEqual(ids(model.open), ['u1-meem', 'u1-daal']);
  assert.deepEqual(ids(model.locked), ['u1-baa', 'u1-laam']);
});

test('a completed lesson after the next lesson stays reopenable', () => {
  const model = createLessonSequence(lessons, keys('u1-meem', 'u1-daal'));

  assert.equal(model.nextLesson.id, 'u1-baa');
  assert.deepEqual(statuses(model), [
    LESSON_STATUS.COMPLETED,
    LESSON_STATUS.NEXT,
    LESSON_STATUS.LOCKED,
    LESSON_STATUS.COMPLETED,
  ]);
  assert.deepEqual(ids(model.open), ['u1-meem', 'u1-baa', 'u1-daal']);
});

test('all done with extra unknown ids still reports no next lesson', () => {
  const model = createLessonSequence(lessons, [
    ...keys(...ids(lessons)),
    lessonKey('ar1', 'u0-ghost'),
  ]);

  assert.equal(model.nextLesson, null);
  assert.deepEqual(ids(model.completed), ids(lessons));
  assert.deepEqual(model.locked, []);
});

test('invalid and duplicate lesson entries are skipped without moving the order', () => {
  const messy = [
    { subject: 'ar1', id: 'u1-meem' },
    null,
    { subject: 'ar1', id: '   ' },
    { subject: 'ar1', letter: 'ب' },
    { id: 'u1-baa' },
    { subject: 'AR1', id: 'u1-baa' },
    { subject: 'ar1', id: 'u1-baa' },
    { subject: 'ar1', id: 'u1-meem' },
    { subject: 'ar1', id: 'u1-laam' },
  ];
  const model = createLessonSequence(messy, keys('u1-meem'));

  assert.deepEqual(model.entries.map((entry) => entry.lesson.id), ['u1-meem', 'u1-baa', 'u1-laam']);
  assert.equal(model.nextLesson.id, 'u1-baa');
  assert.deepEqual(ids(model.completed), ['u1-meem']);
});

test('empty or invalid lesson lists produce an empty model', () => {
  for (const value of [[], null, undefined, {}, 'not-a-list']) {
    const model = createLessonSequence(value, keys('u1-meem'));
    assert.equal(model.nextLesson, null);
    assert.deepEqual(model.entries, []);
    assert.deepEqual(model.completed, []);
    assert.deepEqual(model.open, []);
    assert.deepEqual(model.locked, []);
  }
});

test('the sequence does not mutate the lesson or saved arrays', () => {
  const lessonList = lessons.map((lesson) => ({ ...lesson }));
  const saved = keys('u1-meem');
  const lessonSnapshot = JSON.parse(JSON.stringify(lessonList));
  const savedSnapshot = saved.slice();

  createLessonSequence(lessonList, saved);

  assert.deepEqual(lessonList, lessonSnapshot);
  assert.deepEqual(saved, savedSnapshot);
});
