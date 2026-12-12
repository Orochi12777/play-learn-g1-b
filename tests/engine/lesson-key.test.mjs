import test from 'node:test';
import assert from 'node:assert/strict';
import { lessonKey } from '../../docs/engine/lesson-key.js';

test('lessonKey joins a valid subject and id', () => {
  assert.equal(lessonKey('ar1', 'u1-meem'), 'ar1/u1-meem');
  assert.equal(lessonKey('math1', 'u1-meem'), 'math1/u1-meem');
  assert.equal(lessonKey('ar-2', 'u1-baa'), 'ar-2/u1-baa');
  assert.notEqual(lessonKey('ar1', 'u1-meem'), lessonKey('math1', 'u1-meem'));
});

test('lessonKey rejects an invalid subject', () => {
  for (const subject of ['', '   ', 'AR1', 'ar 1', 'ar_1', '../ar1', 'ar/1', 7, null, undefined]) {
    assert.throws(
      () => lessonKey(subject, 'u1-meem'),
      TypeError,
      `invalid subject was accepted: ${String(subject)}`,
    );
  }
});

test('lessonKey rejects an invalid id', () => {
  for (const id of ['', '   ', 'U1-MEEM', 'u1 meem', 'u1_meem', '../u1-meem', 'u1/meem', 7, null, undefined]) {
    assert.throws(
      () => lessonKey('ar1', id),
      TypeError,
      `invalid id was accepted: ${String(id)}`,
    );
  }
});
