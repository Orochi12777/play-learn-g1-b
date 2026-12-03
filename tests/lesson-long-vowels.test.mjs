import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ALWAYS_ALLOWED_LONG_VOWELS,
  reportLongVowelReliance,
  validateLesson,
} from '../docs/js/lesson-schema.js';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');
const docs = resolve(root, 'docs');
const fixture = JSON.parse(
  readFileSync(resolve(here, 'fixtures/lesson-meem.json'), 'utf8'),
);

const assetExists = (path) => existsSync(resolve(docs, path));
const baseOptions = { taughtLetters: ['م'], assetExists };

function validLesson() {
  return JSON.parse(JSON.stringify(fixture));
}

test('the always-allowed long vowels are one exported, clearly named constant', () => {
  assert.deepEqual([...ALWAYS_ALLOWED_LONG_VOWELS], ['ا', 'و', 'ي']);
});

test('untaught long vowels in build-word are still accepted', () => {
  const lesson = validLesson();
  lesson.activities['build-word'].word = 'مَامُومِي';
  lesson.activities['build-word'].letters = ['م', 'ا', 'م', 'و', 'م', 'ي'];

  assert.deepEqual(validateLesson(lesson, baseOptions), []);
});

test('untaught long vowels in order-letters are still accepted', () => {
  const lesson = validLesson();
  lesson.quiz.questions[3].word.text = 'مَامُومِي';
  lesson.quiz.questions[3].letters = ['م', 'ا', 'م', 'و', 'م', 'ي'];

  assert.deepEqual(validateLesson(lesson, baseOptions), []);
});

test('the report names every word that relies on the allowance', () => {
  const lesson = validLesson();

  assert.deepEqual(reportLongVowelReliance(lesson, ['م']), [
    {
      id: null,
      text: 'مَامَا',
      where: 'lesson.activities.build-word.word',
      letters: ['ا'],
    },
    {
      id: 'fixture-q-order-letters',
      text: 'مَامَا',
      where: 'lesson.quiz.questions[3].word',
      letters: ['ا'],
    },
  ]);
});

test('words that use only taught letters are not listed', () => {
  const lesson = validLesson();
  lesson.activities['build-word'].word = 'مَمَ';
  lesson.activities['build-word'].letters = ['م', 'م'];
  lesson.quiz.questions[3].word.text = 'مَمَ';
  lesson.quiz.questions[3].letters = ['م', 'م'];

  assert.deepEqual(reportLongVowelReliance(lesson, ['م']), []);
});

test('only the untaught long-vowel letters are reported', () => {
  const lesson = validLesson();
  lesson.activities['build-word'].word = 'مَامُومِي';
  lesson.activities['build-word'].letters = ['م', 'ا', 'م', 'و', 'م', 'ي'];
  lesson.quiz.questions[3].word.text = 'مَامُومِي';
  lesson.quiz.questions[3].letters = ['م', 'ا', 'م', 'و', 'م', 'ي'];

  const report = reportLongVowelReliance(lesson, ['م', 'ا']);
  assert.equal(report.length, 2);
  for (const entry of report) {
    assert.deepEqual(entry.letters, ['و', 'ي']);
  }
});

test('a word is reported when only its letters list relies on the allowance', () => {
  const lesson = validLesson();
  lesson.activities['build-word'].word = 'مَمَ';
  lesson.activities['build-word'].letters = ['م', 'ا', 'م', 'و'];
  lesson.quiz.questions[3].word.text = 'مَمَ';
  lesson.quiz.questions[3].letters = ['م', 'م'];

  assert.deepEqual(reportLongVowelReliance(lesson, ['م']), [
    {
      id: null,
      text: 'مَمَ',
      where: 'lesson.activities.build-word.word',
      letters: ['ا', 'و'],
    },
  ]);
});

test('bad input gives an empty report instead of an exception', () => {
  for (const badLesson of [null, undefined, 'lesson', 42, [], true]) {
    assert.deepEqual(reportLongVowelReliance(badLesson, ['م']), []);
  }

  const lesson = validLesson();
  for (const badTaught of [undefined, null, 'م', 42, {}, true]) {
    assert.deepEqual(reportLongVowelReliance(lesson, badTaught), []);
  }

  const broken = {
    activities: { 'build-word': null },
    quiz: { questions: [null, 'question', { type: 'order-letters', word: null }] },
  };
  assert.deepEqual(reportLongVowelReliance(broken, ['م']), []);
});
