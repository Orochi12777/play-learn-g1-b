import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ACTIVITY_ORDER,
  QUIZ_READY,
  createLessonSteps,
} from '../../docs/engine/lesson-steps.js';

const EXPECTED = ['listen-pick', 'trace', 'build-word', 'vowels-madd'];

test('the fixed activity order is the one the lesson screen uses', () => {
  assert.deepEqual(ACTIVITY_ORDER, EXPECTED);
  assert.equal(QUIZ_READY, 'quiz-ready');
});

test('steps start at the first activity and cannot advance before it is done', () => {
  const steps = createLessonSteps();
  assert.equal(steps.getStep(), 'listen-pick');
  assert.equal(steps.current(), 'listen-pick');
  assert.equal(steps.canShowNext(), false);
  assert.equal(steps.quizReady(), false);
  assert.equal(steps.advance(), null, 'an unfinished activity must not advance');
  assert.equal(steps.getStep(), 'listen-pick');

  steps.reportDone();
  assert.equal(steps.canShowNext(), true);
  assert.equal(steps.getStep(), 'listen-pick', 'done does not advance by itself');
  assert.equal(steps.advance(), 'trace');
  assert.equal(steps.getStep(), 'trace');
  assert.equal(steps.canShowNext(), false);
});

test('reporting done twice does not skip or duplicate a step', () => {
  const steps = createLessonSteps();
  assert.equal(steps.reportDone(), true);
  assert.equal(steps.reportDone(), false);
  assert.equal(steps.advance(), 'trace');
  assert.equal(steps.reportDone(), true);
  assert.equal(steps.reportDone(), false);
  assert.equal(steps.advance(), 'build-word');
});

test('the fourth activity finishes the sequence and exposes quiz-ready', () => {
  const steps = createLessonSteps();
  for (let index = 0; index < EXPECTED.length - 1; index += 1) {
    steps.reportDone();
    assert.equal(steps.advance(), EXPECTED[index + 1]);
  }
  assert.equal(steps.getStep(), 'vowels-madd');
  assert.equal(steps.reportDone(), true);
  assert.equal(steps.getStep(), QUIZ_READY);
  assert.equal(steps.quizReady(), true);
  assert.equal(steps.canShowNext(), false);
  assert.equal(steps.current(), null);
  assert.equal(steps.advance(), null);
  assert.deepEqual(steps.getState(), {
    step: QUIZ_READY,
    current: null,
    index: EXPECTED.length,
    total: EXPECTED.length,
    done: true,
    completed: EXPECTED.length,
    canShowNext: false,
    quizReady: true,
    activities: EXPECTED,
  });
});

test('reset runs the same four activities again from the first', () => {
  const steps = createLessonSteps();
  steps.reportDone();
  steps.advance();
  steps.reportDone();
  steps.advance();
  assert.equal(steps.getStep(), 'build-word');
  assert.equal(steps.reset(), 'listen-pick');
  assert.equal(steps.getStep(), 'listen-pick');
  assert.equal(steps.canShowNext(), false);
  assert.equal(steps.quizReady(), false);
  assert.equal(steps.getState().completed, 0);
});

test('a custom order is copied so later changes cannot alter the running sequence', () => {
  const order = ['one', 'two'];
  const steps = createLessonSteps({ order });
  order.push('three');
  assert.deepEqual(steps.getState().activities, ['one', 'two']);
  assert.equal(steps.getStep(), 'one');
  steps.reportDone();
  assert.equal(steps.advance(), 'two');
  steps.reportDone();
  assert.equal(steps.getStep(), QUIZ_READY);
});
