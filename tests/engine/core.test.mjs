import test from 'node:test';
import assert from 'node:assert/strict';
import {
  APP_NAME,
  greetingForHour,
  startGreeting,
  isReadyLesson,
  countReadyLessons,
  isRelativeUrl,
} from '../../docs/engine/core.js';

test('APP_NAME is the Arabic app title', () => {
  assert.equal(APP_NAME, 'ألعب وأتعلم');
});

test('greetingForHour handles valid and invalid hours', () => {
  assert.equal(greetingForHour(0), 'صباح الخير');
  assert.equal(greetingForHour(11), 'صباح الخير');
  assert.equal(greetingForHour(12), 'مساء الخير');
  assert.equal(greetingForHour(23), 'مساء الخير');
  assert.equal(greetingForHour(-1), 'مرحباً');
  assert.equal(greetingForHour(24), 'مرحباً');
  assert.equal(greetingForHour(1.5), 'مرحباً');
  assert.equal(greetingForHour('9'), 'مرحباً');
});

test('startGreeting uses the supplied date', () => {
  assert.equal(startGreeting(new Date(2026, 0, 1, 8, 30)), 'صباح الخير!');
  assert.equal(startGreeting(new Date(2026, 0, 1, 18, 30)), 'مساء الخير!');
});

test('isReadyLesson accepts only usable lesson objects', () => {
  assert.equal(isReadyLesson({ id: 'l1', title: 'درس' }), true);
  assert.equal(isReadyLesson({ id: 'l1', title: 'درس', available: false }), false);
  assert.equal(isReadyLesson({ id: '', title: 'درس' }), false);
  assert.equal(isReadyLesson({ id: 'l1', title: '   ' }), false);
  assert.equal(isReadyLesson({ title: 'درس' }), false);
  assert.equal(isReadyLesson(null), false);
});

test('countReadyLessons ignores unavailable and invalid entries', () => {
  assert.equal(countReadyLessons([{ id: 'a', title: 'أ' }, { id: 'b', title: 'ب', available: false }]), 1);
  assert.equal(countReadyLessons([]), 0);
  assert.equal(countReadyLessons(null), 0);
});

test('isRelativeUrl rejects outside and absolute locations', () => {
  for (const value of ['./index.html', 'assets/icon.svg', 'data/lessons.json', '?x=1']) {
    assert.equal(isRelativeUrl(value), true, value);
  }
  for (const value of ['/index.html', 'https://example.com/x', '//example.com/x', 'mailto:a@b.c', '']) {
    assert.equal(isRelativeUrl(value), false, value);
  }
});
