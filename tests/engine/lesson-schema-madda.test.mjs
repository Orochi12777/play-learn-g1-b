import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateLesson } from '../../docs/engine/lesson-schema.js';
import { activityData } from '../support/lesson-activities.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const docs = resolve(root, 'docs');
const meem = JSON.parse(
  readFileSync(resolve(here, '../fixtures/lesson-meem.json'), 'utf8'),
);
const alif = JSON.parse(
  readFileSync(resolve(here, '../fixtures/lesson-u3-alif.json'), 'utf8'),
);

const assetExists = (path) => existsSync(resolve(docs, path));
const meemOptions = { taughtLetters: ['م'], assetExists };

function validMeem() {
  return JSON.parse(JSON.stringify(meem));
}

function validAlif() {
  return JSON.parse(JSON.stringify(alif));
}

function hasError(errors, fragment) {
  return errors.some((error) => error.includes(fragment));
}

test('lesson schema: «آ» counts as a sounded long vowel', () => {
  const exact = validMeem();
  exact.sounds.short.fatha = 'آ';
  assert.deepEqual(validateLesson(exact, meemOptions), []);

  const prefixed = validMeem();
  prefixed.sounds.long.alef = 'آم';
  assert.deepEqual(validateLesson(prefixed, meemOptions), []);

  const pair = validMeem();
  const vowelsMadd = activityData(pair, 'vowels-madd');
  vowelsMadd.pairs[0].short.text = 'آ';
  vowelsMadd.pairs[0].long.text = 'آم';
  assert.deepEqual(validateLesson(pair, meemOptions), []);
});

test('lesson schema: a bare letter such as أ or إ is still rejected', () => {
  for (const bare of ['ب', 'أ', 'إ', 'ا']) {
    const lesson = validMeem();
    lesson.sounds.short.damma = bare;

    const errors = validateLesson(lesson, meemOptions);
    assert.ok(
      hasError(
        errors,
        `lesson.sounds.short.damma: must be sounded with a vowel, not a bare letter: ${bare}`,
      ),
      `a bare spoken form was accepted: ${bare}`,
    );
  }

  const pair = validMeem();
  const vowelsMadd = activityData(pair, 'vowels-madd');
  vowelsMadd.pairs[0].long.text = 'إ';

  const errors = validateLesson(pair, meemOptions);
  assert.ok(
    hasError(
      errors,
      'lesson.activities[3].data.pairs[0].long.text: must be sounded with a vowel, not a bare letter: إ',
    ),
  );
});

test('lesson schema: the أ lesson fixture passes the validator', () => {
  assert.deepEqual(
    validateLesson(validAlif(), {
      taughtLetters: ['أ', 'س', 'د'],
      assetExists,
    }),
    [],
  );
});
