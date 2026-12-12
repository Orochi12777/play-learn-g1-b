import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  HAPPY_PICTURE,
  LONG_KIND,
  PRAISE,
  SHORT_KIND,
  WRONG_FEEDBACK,
  createVowelsMaddGame,
  getVowelsMaddActivity,
} from '../../../docs/activities/vowels-madd/activity-vowels-madd-logic.js';
import { activityData, lessonWith } from '../../support/lesson-activities.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const fixture = JSON.parse(
  readFileSync(resolve(here, '../../fixtures/lesson-meem.json'), 'utf8'),
);

function makeActivity() {
  return JSON.parse(JSON.stringify(activityData(fixture, 'vowels-madd')));
}

function makeLesson(activity = makeActivity()) {
  return lessonWith({ 'vowels-madd': activity });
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

function opposite(kind) {
  return kind === SHORT_KIND ? LONG_KIND : SHORT_KIND;
}

function makePairs(count) {
  const pairs = [];
  for (let index = 0; index < count; index += 1) {
    pairs.push({
      short: { text: 'مَ', audio: `fixture/short-${index}` },
      long: { text: 'مَا', audio: `fixture/long-${index}` },
    });
  }
  return pairs;
}

test('a lesson without the vowels-madd activity has no game', () => {
  assert.equal(getVowelsMaddActivity({}), null);
  assert.equal(getVowelsMaddActivity({ activities: [] }), null);
  assert.equal(getVowelsMaddActivity(lessonWith({ trace: {} })), null);
  assert.equal(createVowelsMaddGame({ activities: [] }), null);
  assert.equal(createVowelsMaddGame(null), null);
});

test('a valid activity keeps the picture and exposes a target sound from a pair', () => {
  const activity = makeActivity();
  const game = createVowelsMaddGame(makeLesson(activity), {
    random: mulberry32(1),
  });
  const state = game.getState();

  assert.equal(state.picture, activity.picture);
  assert.equal(state.status, 'active');
  assert.equal(state.feedback, null);
  assert.equal(state.pairIndex, 0);
  assert.equal(state.pairCount, activity.pairs.length);
  assert.ok(state.target === SHORT_KIND || state.target === LONG_KIND);
  assert.equal(state.audio, activity.pairs[0][state.target].audio);
  assert.equal(state.text, activity.pairs[0][state.target].text);
});

test('a malformed activity is rejected instead of throwing', () => {
  const noPicture = makeActivity();
  delete noPicture.picture;
  const blankPicture = makeActivity();
  blankPicture.picture = '   ';
  const noPairs = makeActivity();
  delete noPairs.pairs;
  const nullPairs = makeActivity();
  nullPairs.pairs = null;
  const emptyPairs = makeActivity();
  emptyPairs.pairs = [];
  const noShort = makeActivity();
  delete noShort.pairs[0].short;
  const noLong = makeActivity();
  delete noLong.pairs[0].long;
  const blankAudio = makeActivity();
  blankAudio.pairs[0].short.audio = '   ';
  const missingAudio = makeActivity();
  delete missingAudio.pairs[0].long.audio;
  const nonObjectPair = makeActivity();
  nonObjectPair.pairs[0] = 'short';
  const nonObjectActivity = 'vowels-madd';

  const cases = [
    null,
    {},
    nonObjectActivity,
    noPicture,
    blankPicture,
    noPairs,
    nullPairs,
    emptyPairs,
    noShort,
    noLong,
    blankAudio,
    missingAudio,
    nonObjectPair,
  ];
  for (const activity of cases) {
    assert.doesNotThrow(() => createVowelsMaddGame(activity));
    assert.equal(createVowelsMaddGame(activity), null);
  }
});

test('an activity object can be passed directly', () => {
  const game = createVowelsMaddGame(makeActivity(), { random: mulberry32(9) });
  assert.ok(game);
  assert.equal(game.getState().pairCount, 1);
});

test('both short and long sounds are chosen across seeds', () => {
  const seen = new Set();
  for (let seed = 0; seed < 80; seed += 1) {
    const game = createVowelsMaddGame(makeLesson(), { random: mulberry32(seed) });
    seen.add(game.getState().target);
  }
  assert.deepEqual([...seen].sort(), [LONG_KIND, SHORT_KIND]);
});

test('an answer always matches the sound that was played', () => {
  for (let seed = 0; seed < 80; seed += 1) {
    const game = createVowelsMaddGame(makeLesson(), { random: mulberry32(seed) });
    const state = game.getState();
    const wrong = game.answer(opposite(state.target));
    assert.equal(wrong.status, 'wrong', `seed ${seed} accepted the wrong bar`);
    assert.equal(wrong.audio, state.audio);
    assert.equal(wrong.target, state.target);

    const right = game.answer(state.target);
    assert.equal(right.status, 'complete', `seed ${seed} rejected the played sound`);
    assert.equal(right.audio, state.audio);
    assert.equal(right.praise, PRAISE);
    assert.equal(right.happyPicture, HAPPY_PICTURE);
    assert.equal(game.getState().status, 'done');
  }
});

test('a wrong pick stays on the same pair and keeps the same sound', () => {
  const activity = { picture: makeActivity().picture, pairs: makePairs(3) };
  const game = createVowelsMaddGame(activity, { random: mulberry32(4) });
  const before = game.getState();

  const result = game.answer(opposite(before.target));
  const after = game.getState();

  assert.equal(result.status, 'wrong');
  assert.equal(result.encouragement, WRONG_FEEDBACK);
  assert.equal(result.audio, before.audio);
  assert.equal(result.target, before.target);
  assert.equal(after.status, 'active');
  assert.equal(after.feedback, 'wrong');
  assert.equal(after.pairIndex, before.pairIndex);
  assert.equal(after.target, before.target);
  assert.equal(after.audio, before.audio);
  assert.equal(game.getCurrent().audio, before.audio);
});

test('after a wrong pick the matching answer still advances', () => {
  const activity = { picture: makeActivity().picture, pairs: makePairs(3) };
  const game = createVowelsMaddGame(activity, { random: mulberry32(6) });
  const before = game.getState();

  game.answer(opposite(before.target));
  const result = game.answer(before.target);
  const after = game.getState();

  assert.equal(result.status, 'next');
  assert.equal(after.status, 'active');
  assert.equal(after.pairIndex, 1);
  assert.equal(after.target, result.target);
  assert.equal(after.audio, result.audio);
});

test('a single pair finishes once and later answers are ignored', () => {
  const game = createVowelsMaddGame(makeLesson(), { random: mulberry32(12) });
  const state = game.getState();

  const last = game.answer(state.target);
  assert.equal(last.status, 'complete');
  assert.equal(last.praise, PRAISE);
  assert.equal(last.happyPicture, HAPPY_PICTURE);
  assert.equal(game.getState().status, 'done');
  assert.equal(game.getState().feedback, 'correct');

  assert.equal(game.answer(SHORT_KIND).status, 'ignored');
  assert.equal(game.answer(LONG_KIND).status, 'ignored');
  assert.equal(game.answer('anything').status, 'ignored');
  assert.equal(game.getState().status, 'done');
});

test('several pairs advance in order and each plays its own sound', () => {
  const activity = { picture: makeActivity().picture, pairs: makePairs(4) };
  const game = createVowelsMaddGame(activity, { random: mulberry32(15) });
  const heard = [];

  for (let index = 0; index < activity.pairs.length; index += 1) {
    const state = game.getState();
    assert.equal(state.pairIndex, index);
    assert.equal(state.audio, activity.pairs[index][state.target].audio);
    heard.push(state.audio);

    const result = game.answer(state.target);
    if (index === activity.pairs.length - 1) {
      assert.equal(result.status, 'complete');
    } else {
      assert.equal(result.status, 'next');
      assert.equal(result.pairIndex, index + 1);
      assert.equal(result.audio, activity.pairs[index + 1][result.target].audio);
    }
  }

  assert.equal(heard.length, activity.pairs.length);
  assert.equal(new Set(heard).size, activity.pairs.length);
  assert.equal(game.getState().status, 'done');
});
