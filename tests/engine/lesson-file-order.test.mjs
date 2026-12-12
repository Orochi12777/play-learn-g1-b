// P1 step 2 (30b): a lesson file LISTS its activities in play order as
// [{type, data}], and the lesson screen mounts each one from the activity
// registry in that order. u1-meem is the same lesson as before, only listed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createFakeDom } from '../support/fake-dom.mjs';
import { createLessonScreen } from '../../docs/engine/lesson-screen.js';
import {
  DEFAULT_ACTIVITY_REGISTRY,
  createActivityRegistry,
} from '../../docs/engine/activity-registry.js';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const LESSON_PATH = resolve(root, 'docs/data/lessons/u1-meem.json');
const BEFORE_PATH = resolve(here, '../fixtures/u1-meem-before-30b.json');

function readLesson() {
  return JSON.parse(readFileSync(LESSON_PATH, 'utf8'));
}

// Written out on purpose: today's order, and a different one for the test.
const TODAY = ['listen-pick', 'trace', 'build-word', 'vowels-madd'];
const SHUFFLED = ['vowels-madd', 'build-word', 'listen-pick', 'trace'];

function makeAudio() {
  const events = [];
  return {
    events,
    cancel() {
      events.push('(cancel)');
    },
    speak(input) {
      events.push(input);
      return Promise.resolve({ status: 'done' });
    },
  };
}

// The real lesson screen on the fake DOM, with a registry whose mounts are the
// real activity mounts, recorded on the way in.
function makeHarness() {
  const { document } = createFakeDom();
  const screenEl = document.createElement('section');
  screenEl.id = 'lesson-screen';
  const activityHost = document.createElement('div');
  activityHost.id = 'lesson-activity';
  const pictureHost = document.createElement('div');
  pictureHost.id = 'lesson-picture';
  const actionsHost = document.createElement('div');
  actionsHost.id = 'lesson-actions';
  screenEl.append(activityHost, pictureHost, actionsHost);
  document.body.append(screenEl);

  const log = [];
  const registry = createActivityRegistry(
    DEFAULT_ACTIVITY_REGISTRY.types().map((type) => ({
      type,
      mount(container, data, api) {
        log.push({ type, container, data, api });
        return DEFAULT_ACTIVITY_REGISTRY.get(type).mount(container, data, api);
      },
    })),
  );
  const quiz = { count: 0 };
  const screenView = createLessonScreen({
    document,
    screen: screenEl,
    activityHost,
    actionsHost,
    pictureHost,
    audio: makeAudio(),
    registry,
    random: () => 0,
    onQuiz: () => {
      quiz.count += 1;
    },
  });
  return { screenEl, activityHost, actionsHost, pictureHost, screenView, log, quiz };
}

function reorder(lesson, order) {
  const byType = new Map(lesson.activities.map((entry) => [entry.type, entry]));
  return { ...lesson, activities: order.map((type) => byType.get(type)) };
}

function runInOrder(t, order) {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const harness = makeHarness();
  const lesson = reorder(readLesson(), order);
  assert.deepEqual(lesson.activities.map((entry) => entry.type), order);

  assert.equal(harness.screenView.open(lesson), true, 'the reordered lesson did not open');
  assert.equal(harness.pictureHost.hidden, true);

  const mounted = [];
  for (let index = 0; index < order.length; index += 1) {
    const type = order[index];
    assert.equal(harness.log.length, index + 1, `${type}: one mount per step`);
    const entry = harness.log.at(-1);
    mounted.push(entry.type);
    assert.equal(entry.type, type, `step ${index + 1} mounted ${entry.type}, the file lists ${type}`);
    assert.equal(harness.screenEl.dataset.step, type);
    assert.equal(entry.container, harness.activityHost);
    assert.equal(
      entry.data,
      lesson.activities[index].data,
      `${type} did not get the data of its own list entry`,
    );
    assert.ok(
      harness.activityHost.querySelector(`.activity-${type}`),
      `the real ${type} view is not on the screen at step ${index + 1}`,
    );
    for (const other of order.filter((name) => name !== type)) {
      assert.equal(
        harness.activityHost.querySelector(`.activity-${other}`),
        null,
        `${other} is still on the screen at step ${index + 1}`,
      );
    }
    assert.equal(harness.actionsHost.querySelector('#next-activity-button'), null);
    assert.equal(harness.actionsHost.querySelector('#quiz-button'), null);

    entry.api.onDone();

    if (index < order.length - 1) {
      assert.equal(harness.actionsHost.querySelector('#quiz-button'), null);
      const next = harness.actionsHost.querySelector('#next-activity-button');
      assert.ok(next, `next button missing after ${type}`);
      next.click();
    }
  }
  assert.deepEqual(mounted, order);
  assert.equal(harness.screenEl.dataset.step, 'quiz-ready');
  const quiz = harness.actionsHost.querySelector('#quiz-button');
  assert.ok(quiz, 'the quiz button must come after the last listed activity');
  quiz.click();
  assert.equal(harness.quiz.count, 1);
  assert.equal(harness.log.length, order.length, 'an activity was mounted twice');
  harness.screenView.close();
}

test('lesson: activities run in the order the lesson file lists', (t) => {
  runInOrder(t, SHUFFLED);
});

test('lesson: the shipped order is still the order the lesson file lists', (t) => {
  assert.deepEqual(readLesson().activities.map((entry) => entry.type), TODAY);
  runInOrder(t, TODAY);
});

test('lesson: u1-meem has the same rounds, words and quiz as before', () => {
  const before = JSON.parse(readFileSync(BEFORE_PATH, 'utf8'));
  const after = readLesson();

  // the copy is the old keyed shape; the file is the new list
  assert.ok(
    before.activities && typeof before.activities === 'object' && !Array.isArray(before.activities),
    'tests/fixtures/u1-meem-before-30b.json is not the old keyed lesson',
  );
  assert.ok(Array.isArray(after.activities), 'u1-meem.json activities must be a list');

  // nothing but activities changed, in the same key order
  assert.deepEqual(Object.keys(after), Object.keys(before));
  for (const key of Object.keys(before)) {
    if (key === 'activities') {
      continue;
    }
    assert.deepEqual(after[key], before[key], `lesson.${key} changed`);
    assert.equal(JSON.stringify(after[key]), JSON.stringify(before[key]), `lesson.${key} changed`);
  }
  assert.deepEqual(after.words, before.words);
  assert.deepEqual(after.quiz, before.quiz);

  // the same four activities, in the order of the old keys, each exactly {type, data}
  assert.deepEqual(
    after.activities.map((entry) => entry.type),
    Object.keys(before.activities),
  );
  assert.deepEqual(Object.keys(before.activities), TODAY);
  after.activities.forEach((entry, index) => {
    assert.deepEqual(Object.keys(entry), ['type', 'data'], `activities[${index}] is not {type, data}`);
    const old = before.activities[entry.type];
    assert.deepEqual(entry.data, old, `${entry.type}: data changed`);
    assert.equal(
      JSON.stringify(entry.data),
      JSON.stringify(old),
      `${entry.type}: data is not the same, key for key`,
    );
  });

  // and turned back into the keyed shape it is the old file, key for key
  const keyed = {
    ...after,
    activities: Object.fromEntries(after.activities.map((entry) => [entry.type, entry.data])),
  };
  assert.equal(JSON.stringify(keyed), JSON.stringify(before));
});
