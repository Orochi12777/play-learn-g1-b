import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  HAPPY_PICTURE,
  LISTEN_PICK_CHOICE_COUNT,
  PRAISE,
  WRONG_FEEDBACK,
  createListenPickGame,
  getListenPickActivity,
  shuffleChoices,
} from '../../../docs/activities/listen-pick/activity-listen-pick-logic.js';
import { activityData, lessonWith } from '../../support/lesson-activities.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const fixture = JSON.parse(
  readFileSync(resolve(here, '../../fixtures/lesson-meem.json'), 'utf8'),
);

function makeActivity() {
  return JSON.parse(JSON.stringify(activityData(fixture, 'listen-pick')));
}

function makeLesson(activity = makeActivity()) {
  return lessonWith({ 'listen-pick': activity });
}

function mulberry32(seed) {
  let value = seed >>> 0;
  return function random() {
    value = (value + 0x6d2b79f5) >>> 0;
    let t = value;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test('a lesson without the listen-pick activity has no game', () => {
  assert.equal(getListenPickActivity({}), null);
  assert.equal(getListenPickActivity({ activities: [] }), null);
  assert.equal(getListenPickActivity(lessonWith({ trace: {} })), null);
  assert.equal(createListenPickGame({ activities: [] }), null);
  assert.equal(createListenPickGame(null), null);
});

test('the game presents exactly three picture choices', () => {
  const activity = makeActivity();
  const game = createListenPickGame(makeLesson(activity), { random: mulberry32(1) });
  const choices = game.getChoices();

  assert.equal(LISTEN_PICK_CHOICE_COUNT, 3);
  assert.equal(choices.length, 3);
  assert.deepEqual(
    choices.map((choice) => choice.picture).sort(),
    activity.choices.map((choice) => choice.picture).sort(),
  );
  assert.deepEqual(
    choices.map((choice) => choice.id).sort(),
    [0, 1, 2],
  );
  for (const choice of choices) {
    assert.deepEqual(Object.keys(choice).sort(), ['id', 'picture']);
  }
});

test('shuffling by the injected random never changes which choice is correct', () => {
  for (let seed = 0; seed < 120; seed += 1) {
    const correctGame = createListenPickGame(makeLesson(), {
      random: mulberry32(seed),
    });
    const correct = correctGame.choose(0);
    assert.equal(correct.status, 'correct', `seed ${seed} lost the correct choice`);
    assert.equal(correct.praise, PRAISE);
    assert.equal(correct.happyPicture, HAPPY_PICTURE);

    const wrongGame = createListenPickGame(makeLesson(), {
      random: mulberry32(seed),
    });
    assert.equal(wrongGame.choose(1).status, 'wrong', `seed ${seed} changed choice 1`);
    assert.equal(wrongGame.choose(2).status, 'wrong', `seed ${seed} changed choice 2`);
  }
});

test('every one of the six shuffle orders is reachable with a seeded random', () => {
  const seen = new Set();
  for (let seed = 0; seed < 600; seed += 1) {
    const game = createListenPickGame(makeLesson(), {
      random: mulberry32(seed),
    });
    seen.add(game.getChoices().map((choice) => choice.id).join(''));
  }
  assert.deepEqual([...seen].sort(), ['012', '021', '102', '120', '201', '210']);
});

test('shuffleChoices keeps the same choices and does not change the source array', () => {
  const source = ['a', 'b', 'c'];
  const shuffled = shuffleChoices(source, mulberry32(7));
  assert.deepEqual(source, ['a', 'b', 'c']);
  assert.deepEqual([...shuffled].sort(), ['a', 'b', 'c']);
  assert.notEqual(shuffled, source);
});

test('a wrong choice gives gentle feedback, stays available, and does not finish', () => {
  const game = createListenPickGame(makeLesson(), { random: mulberry32(3) });
  const before = game.getState();

  const first = game.choose(1);
  assert.equal(first.status, 'wrong');
  assert.equal(first.encouragement, WRONG_FEEDBACK);

  const afterWrong = game.getState();
  assert.equal(afterWrong.status, 'active');
  assert.equal(afterWrong.feedback, 'wrong');
  assert.deepEqual(afterWrong.choices, before.choices);
  assert.equal(afterWrong.choices.length, 3);

  const second = game.choose(1);
  assert.equal(second.status, 'wrong');
  assert.equal(game.getState().status, 'active');
  assert.equal(game.choose(2).status, 'wrong');
  assert.equal(game.getState().status, 'active');
  assert.equal(game.choose(0).status, 'correct');
  assert.equal(game.getState().status, 'done');
});

test('a correct choice finishes once and later taps are ignored', () => {
  const game = createListenPickGame(makeLesson(), { random: mulberry32(5) });

  const first = game.choose(0);
  assert.equal(first.status, 'correct');
  assert.equal(first.praise, PRAISE);
  assert.equal(game.getState().status, 'done');

  assert.equal(game.choose(0).status, 'ignored');
  assert.equal(game.choose(0).status, 'ignored');
  assert.equal(game.choose(1).status, 'ignored');
  assert.equal(game.choose(2).status, 'ignored');
  assert.equal(game.getState().status, 'done');
  assert.equal(game.getState().feedback, 'correct');
});

test('a malformed activity is rejected instead of throwing', () => {
  const cases = [null, {}, { choices: null }, { choices: [] }];
  const two = makeActivity();
  two.choices.pop();
  cases.push(two);
  const twoCorrect = makeActivity();
  twoCorrect.choices[1].correct = true;
  cases.push(twoCorrect);
  const noCorrect = makeActivity();
  noCorrect.choices[0].correct = false;
  cases.push(noCorrect);
  const noPicture = makeActivity();
  noPicture.choices[0].picture = '';
  cases.push(noPicture);
  const nonBoolean = makeActivity();
  nonBoolean.choices[0].correct = 'yes';
  cases.push(nonBoolean);

  for (const activity of cases) {
    assert.doesNotThrow(() => createListenPickGame(activity));
    assert.equal(createListenPickGame(activity), null);
  }
});

test('an activity object can be passed directly', () => {
  const game = createListenPickGame(makeActivity(), { random: mulberry32(9) });
  assert.ok(game);
  assert.equal(game.getChoices().length, 3);
});
