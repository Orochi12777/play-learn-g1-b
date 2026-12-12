import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  HAPPY_PICTURE,
  PRAISE,
  WRONG_FEEDBACK,
  createBuildWordGame,
  getBuildWordActivity,
  shuffleTiles,
} from '../../../docs/activities/build-word/activity-build-word-logic.js';
import { activityData, lessonWith } from '../../support/lesson-activities.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const fixture = JSON.parse(
  readFileSync(resolve(here, '../../fixtures/lesson-meem.json'), 'utf8'),
);

function makeActivity() {
  return JSON.parse(JSON.stringify(activityData(fixture, 'build-word')));
}

function makeLesson(activity = makeActivity()) {
  return lessonWith({ 'build-word': activity });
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

function availableTile(game, letter) {
  return game.getTiles().find((tile) => !tile.placed && tile.letter === letter);
}

function fillCorrectly(game) {
  const letters = game.getState().slots.map((slot) => slot.letter);
  const results = [];
  for (const letter of letters) {
    results.push(game.place(availableTile(game, letter).id));
  }
  return results;
}

test('a lesson without the build-word activity has no game', () => {
  assert.equal(getBuildWordActivity({}), null);
  assert.equal(getBuildWordActivity({ activities: [] }), null);
  assert.equal(getBuildWordActivity(lessonWith({ trace: {} })), null);
  assert.equal(createBuildWordGame({ activities: [] }), null);
  assert.equal(createBuildWordGame(null), null);
});

test('a valid activity exposes one slot per letter and matching tiles', () => {
  const activity = makeActivity();
  const game = createBuildWordGame(makeLesson(activity), {
    random: mulberry32(1),
  });
  const state = game.getState();

  assert.equal(state.picture, activity.picture);
  assert.equal(state.word, activity.word);
  assert.equal(state.status, 'active');
  assert.equal(state.feedback, null);
  assert.deepEqual(
    state.slots.map((slot) => slot.letter),
    ['م', 'ا', 'م', 'ا'],
  );
  assert.deepEqual(
    state.tiles.map((tile) => tile.letter).sort(),
    ['ا', 'ا', 'م', 'م'],
  );
  assert.deepEqual(
    state.tiles.map((tile) => tile.id).sort((a, b) => a - b),
    [0, 1, 2, 3],
  );
  assert.equal(state.slots[0].spoken, 'مَ');
  assert.equal(state.slots[1].spoken, 'مَا');
});

test('a letter without its own vowel is sounded as the syllable it closes, never bare', () => {
  const meem = createBuildWordGame(makeLesson(), { random: mulberry32(5) });
  assert.deepEqual(
    meem.getState().slots.map((slot) => slot.spoken),
    ['مَ', 'مَا', 'مَ', 'مَا'],
  );

  // A small sukun word built here, not lesson content.
  const sukun = createBuildWordGame(
    { picture: 'assets/lessons/u1-meem.svg', word: 'بَيْت', letters: ['ب', 'ي', 'ت'] },
    { random: mulberry32(5) },
  );
  assert.deepEqual(
    sukun.getState().slots.map((slot) => slot.spoken),
    ['بَ', 'بَيْ', 'بَيْت'],
  );

  // No earlier vowelled letter: the whole word is spoken, never the bare letter.
  const leading = createBuildWordGame(
    { picture: 'assets/lessons/u1-meem.svg', word: 'امَ', letters: ['ا', 'م'] },
    { random: mulberry32(5) },
  );
  assert.deepEqual(
    leading.getState().slots.map((slot) => slot.spoken),
    ['امَ', 'مَ'],
  );

  const vowel = /[ً-ِ]/;
  for (const game of [meem, sukun, leading]) {
    for (const slot of game.getState().slots) {
      assert.notEqual(slot.spoken, slot.letter, `${slot.letter} would be sounded bare`);
      assert.match(slot.spoken, vowel, `${slot.spoken} carries no vowel`);
    }
  }
});

test('placing the long-vowel alif reports the syllable it closes', () => {
  const game = createBuildWordGame(makeLesson(), { random: mulberry32(6) });
  game.place(availableTile(game, 'م').id);
  const result = game.place(availableTile(game, 'ا').id);
  assert.equal(result.status, 'placed');
  assert.equal(result.slotIndex, 1);
  assert.equal(result.spoken, 'مَا');
  assert.notEqual(result.spoken, 'ا');
});

test('a malformed activity is rejected instead of throwing', () => {
  const noPicture = makeActivity();
  delete noPicture.picture;
  const blankPicture = makeActivity();
  blankPicture.picture = '   ';
  const noWord = makeActivity();
  delete noWord.word;
  const blankWord = makeActivity();
  blankWord.word = '';
  const noLetters = makeActivity();
  delete noLetters.letters;
  const emptyLetters = makeActivity();
  emptyLetters.letters = [];
  const shortLetters = makeActivity();
  shortLetters.letters = ['م', 'ا'];
  const wrongLetters = makeActivity();
  wrongLetters.letters = ['م', 'ا', 'م', 'ب'];
  const nonLetter = makeActivity();
  nonLetter.letters[1] = '!';
  const noArabicWord = makeActivity();
  noArabicWord.word = '!!!';
  noArabicWord.letters = ['!'];

  const cases = [
    null,
    {},
    { picture: 'a', word: 'a' },
    noPicture,
    blankPicture,
    noWord,
    blankWord,
    noLetters,
    emptyLetters,
    shortLetters,
    wrongLetters,
    nonLetter,
    noArabicWord,
  ];
  for (const activity of cases) {
    assert.doesNotThrow(() => createBuildWordGame(activity));
    assert.equal(createBuildWordGame(activity), null);
  }
});

test('an activity object can be passed directly', () => {
  const game = createBuildWordGame(makeActivity(), { random: mulberry32(9) });
  assert.ok(game);
  assert.equal(game.getState().slots.length, 4);
});

test('shuffleTiles keeps every tile and does not change the source array', () => {
  const source = [
    { id: 0, letter: 'م' },
    { id: 1, letter: 'ا' },
    { id: 2, letter: 'م' },
    { id: 3, letter: 'ا' },
  ];
  const snapshot = JSON.stringify(source);
  const shuffled = shuffleTiles(source, mulberry32(7));

  assert.equal(JSON.stringify(source), snapshot);
  assert.notEqual(shuffled, source);
  assert.deepEqual(
    shuffled.map((tile) => tile.id).sort((a, b) => a - b),
    [0, 1, 2, 3],
  );
});

test('shuffleTiles uses the injected random to reorder the tiles', () => {
  const tiles = [
    { id: 0, letter: 'م' },
    { id: 1, letter: 'ا' },
    { id: 2, letter: 'م' },
    { id: 3, letter: 'ا' },
  ];
  const orders = new Set();
  for (let seed = 0; seed < 40; seed += 1) {
    orders.add(shuffleTiles(tiles, mulberry32(seed)).map((tile) => tile.id).join(''));
  }
  assert.ok(orders.size > 1, 'the injected random never changed the order');
  assert.deepEqual(
    shuffleTiles(tiles, mulberry32(12)).map((tile) => tile.id),
    shuffleTiles(tiles, mulberry32(12)).map((tile) => tile.id),
  );
});

test('shuffled tiles are never already in solved order when another order exists', () => {
  const solved = ['م', 'ا', 'م', 'ا'];
  for (let seed = 0; seed < 300; seed += 1) {
    const game = createBuildWordGame(makeLesson(), {
      random: mulberry32(seed),
    });
    const order = game.getState().tiles.map((tile) => tile.letter);
    assert.notDeepEqual(order, solved, `seed ${seed} handed out the solved order`);
  }
});

test('all-identical letters may keep the only possible order', () => {
  const activity = {
    picture: 'assets/lessons/u1-meem.svg',
    word: 'مَمَ',
    letters: ['م', 'م'],
  };
  const game = createBuildWordGame(activity, { random: mulberry32(3) });
  assert.deepEqual(
    game.getState().tiles.map((tile) => tile.letter),
    ['م', 'م'],
  );
});

test('a correct tile fills the next slot and returns the vowel sound from the word', () => {
  const game = createBuildWordGame(makeLesson(), { random: mulberry32(2) });
  const tile = availableTile(game, 'م');
  const result = game.place(tile.id);
  const state = game.getState();

  assert.equal(result.status, 'placed');
  assert.equal(result.slotIndex, 0);
  assert.equal(result.letter, 'م');
  assert.equal(result.spoken, 'مَ');
  assert.equal(state.slots[0].tileId, tile.id);
  assert.equal(state.nextSlot, 1);
  assert.equal(state.status, 'active');
});

test('a wrong tile never fills a slot and gives gentle feedback', () => {
  const game = createBuildWordGame(makeLesson(), { random: mulberry32(4) });
  const before = game.getState();
  const wrong = availableTile(game, 'ا');

  const result = game.place(wrong.id);
  const afterWrong = game.getState();

  assert.equal(result.status, 'wrong');
  assert.equal(result.encouragement, WRONG_FEEDBACK);
  assert.equal(afterWrong.status, 'active');
  assert.equal(afterWrong.feedback, 'wrong');
  assert.deepEqual(
    afterWrong.slots.map((slot) => slot.tileId),
    [null, null, null, null],
  );
  assert.equal(
    afterWrong.tiles.find((tile) => tile.id === wrong.id).placed,
    false,
  );
  assert.deepEqual(afterWrong.slots, before.slots);
});

test('repeated letters are interchangeable across their matching slots', () => {
  const game = createBuildWordGame(makeLesson(), { random: mulberry32(8) });
  const meems = game.getTiles().filter((tile) => tile.letter === 'م');
  const alefs = game.getTiles().filter((tile) => tile.letter === 'ا');
  assert.equal(meems.length, 2);
  assert.equal(alefs.length, 2);

  // Use the copy whose id does not match the target slot: the identical
  // letter must still fit, because only the letter shape matters.
  const firstMeem = meems.find((tile) => tile.id !== 0);
  const firstAlef = alefs.find((tile) => tile.id !== 1);
  const secondMeem = meems.find((tile) => tile.id !== firstMeem.id);
  const secondAlef = alefs.find((tile) => tile.id !== firstAlef.id);

  assert.equal(game.place(firstMeem.id).status, 'placed');
  assert.equal(game.getState().slots[0].tileId, firstMeem.id);
  assert.equal(game.place(firstAlef.id).status, 'placed');
  assert.equal(game.getState().slots[1].tileId, firstAlef.id);
  assert.equal(game.place(secondMeem.id).status, 'placed');
  assert.equal(game.getState().slots[2].tileId, secondMeem.id);
  const last = game.place(secondAlef.id);
  assert.equal(last.status, 'complete');
});

test('a placed tile can be returned and used again', () => {
  const game = createBuildWordGame(makeLesson(), { random: mulberry32(10) });
  const tile = availableTile(game, 'م');
  game.place(tile.id);

  const removed = game.remove(0);
  assert.equal(removed.status, 'removed');
  assert.equal(removed.slotIndex, 0);
  assert.equal(removed.tileId, tile.id);
  assert.equal(game.getState().slots[0].tileId, null);
  assert.equal(
    game.getTiles().find((entry) => entry.id === tile.id).placed,
    false,
  );
  assert.equal(game.place(tile.id).status, 'placed');
});

test('returning an empty or unknown slot is ignored', () => {
  const game = createBuildWordGame(makeLesson(), { random: mulberry32(11) });
  assert.deepEqual(game.remove(0), { status: 'ignored', feedback: null });
  assert.equal(game.remove(-1).status, 'ignored');
  assert.equal(game.remove(99).status, 'ignored');
  assert.equal(game.remove('0').status, 'ignored');
  assert.equal(game.undo().status, 'ignored');
  assert.doesNotThrow(() => game.remove(undefined));
});

test('a full correct build finishes once and later taps are ignored', () => {
  const game = createBuildWordGame(makeLesson(), { random: mulberry32(12) });
  const results = fillCorrectly(game);
  const last = results.at(-1);
  const state = game.getState();

  assert.equal(last.status, 'complete');
  assert.equal(last.praise, PRAISE);
  assert.equal(last.happyPicture, HAPPY_PICTURE);
  assert.equal(last.word, makeActivity().word);
  assert.equal(state.status, 'done');
  assert.equal(state.feedback, 'correct');
  assert.equal(state.nextSlot, -1);
  assert.equal(state.slots.every((slot) => slot.tileId !== null), true);

  const placedTile = state.tiles[0];
  assert.equal(game.place(placedTile.id).status, 'ignored');
  assert.equal(game.place(999).status, 'ignored');
  assert.equal(game.remove(0).status, 'ignored');
  assert.equal(game.undo().status, 'ignored');
  assert.equal(game.getState().status, 'done');
});

test('after a return the next empty slot is the first gap', () => {
  const game = createBuildWordGame(makeLesson(), { random: mulberry32(13) });
  game.place(availableTile(game, 'م').id);
  const second = availableTile(game, 'ا');
  game.place(second.id);
  game.remove(0);

  assert.equal(game.getState().nextSlot, 0);
  const refill = availableTile(game, 'م');
  const result = game.place(refill.id);
  assert.equal(result.status, 'placed');
  assert.equal(result.slotIndex, 0);
  assert.equal(game.getState().slots[0].tileId, refill.id);
  assert.equal(game.getState().slots[1].tileId, second.id);
});
