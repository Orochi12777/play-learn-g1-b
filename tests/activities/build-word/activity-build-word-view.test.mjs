import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mount } from '../../../docs/activities/build-word/activity-build-word.js';
import { createActivityApi } from '../../../docs/engine/activity-api.js';
import {
  HAPPY_PICTURE,
  PRAISE,
  WRONG_FEEDBACK,
  createBuildWordGame,
} from '../../../docs/activities/build-word/activity-build-word-logic.js';
import { createFakeDom } from '../../support/fake-dom.mjs';
import { activityData, lessonWith } from '../../support/lesson-activities.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../../..');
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

function makeAudio() {
  const events = [];
  return {
    events,
    cancel() {
      events.push({ type: 'cancel' });
    },
    speak(input) {
      events.push({ type: 'speak', input });
      return Promise.resolve({ status: 'done' });
    },
  };
}

function setup({ lesson = makeLesson(), random, activity } = {}) {
  const { document, container } = createFakeDom();
  const audio = makeAudio();
  const calls = [];
  const given = activity ? makeLesson(activity) : lesson;
  const view = mount(
    container,
    activityData(given, 'build-word'),
    createActivityApi({ audio, random, onDone: () => calls.push('done') }),
  );
  const rootElement = container.querySelector('.activity-build-word');
  return { document, container, audio, calls, view, rootElement };
}

function slotButtons(rootElement) {
  return rootElement.querySelectorAll('.activity-build-word-slot');
}

function tileButtons(rootElement) {
  return rootElement.querySelectorAll('.activity-build-word-tile');
}

function visibleTiles(rootElement) {
  return tileButtons(rootElement).filter((button) => !button.hidden);
}

function tileFor(rootElement, letter) {
  return visibleTiles(rootElement).find(
    (button) => button.dataset.letter === letter,
  );
}

function spoken(audio) {
  return audio.events
    .filter((event) => event.type === 'speak')
    .map((event) => event.input);
}

async function flush() {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

test('a mounted activity shows the picture, the spoken word button, the slots, and the tiles', () => {
  const activity = makeActivity();
  const { audio, rootElement } = setup({ activity });

  assert.ok(rootElement, 'the activity root was not mounted');
  const picture = rootElement.querySelector('.activity-build-word-picture');
  assert.equal(picture.getAttribute('src'), activity.picture);

  const speaker = rootElement.querySelector('.activity-build-word-speaker');
  assert.ok(speaker, 'the spoken word button is missing');
  assert.ok(speaker.classList.contains('touch-target'));
  const speakerPicture = speaker.querySelector('img');
  assert.equal(speakerPicture.getAttribute('src'), 'assets/speaker.svg');
  assert.equal(speaker.textContent, '', 'the speaker must be a picture button');

  const slots = slotButtons(rootElement);
  assert.equal(slots.length, 4);
  for (const slot of slots) {
    assert.ok(slot.classList.contains('touch-target'));
    assert.equal(slot.dataset.filled, 'false');
    assert.equal(slot.textContent, '');
  }

  const tiles = tileButtons(rootElement);
  assert.equal(tiles.length, 4);
  assert.deepEqual(
    tiles.map((button) => button.dataset.letter).sort(),
    ['ا', 'ا', 'م', 'م'],
  );
  for (const tile of tiles) {
    assert.ok(tile.classList.contains('touch-target'));
    assert.equal(tile.querySelectorAll('img').length, 0);
  }

  assert.deepEqual(spoken(audio), [activity.word]);
  assert.deepEqual(
    audio.events.map((event) => event.type),
    ['cancel', 'speak'],
    'the word must be spoken after cancelling any earlier sound',
  );
});

test('the view uses the injected random to shuffle the letter tiles', () => {
  const activity = makeActivity();
  const expected = createBuildWordGame(activity, {
    random: mulberry32(11),
  })
    .getState()
    .tiles.map((tile) => String(tile.id));
  const { rootElement } = setup({ activity, random: mulberry32(11) });

  assert.deepEqual(
    tileButtons(rootElement).map((button) => button.dataset.tileId),
    expected,
  );
});

test('a wrong tile in the view leaves the slot empty and gives gentle feedback', () => {
  const { audio, calls, rootElement } = setup();
  const wrong = tileFor(rootElement, 'ا');

  wrong.click();

  assert.deepEqual(calls, []);
  assert.equal(slotButtons(rootElement)[0].dataset.filled, 'false');
  assert.equal(slotButtons(rootElement)[0].textContent, '');
  assert.equal(wrong.hidden, false, 'the wrong tile must stay available');
  assert.equal(wrong.classList.contains('wrong'), true, 'the wrong tile must jiggle');
  assert.equal(rootElement.dataset.feedback, 'wrong');
  assert.equal(spoken(audio).at(-1), WRONG_FEEDBACK);
  assert.deepEqual(audio.events.slice(-2).map((event) => event.type), [
    'cancel',
    'speak',
  ]);
});

test('a correct tile in the view settles, sounds its vowel, and never reports done early', () => {
  const { audio, calls, rootElement } = setup();
  const correct = tileFor(rootElement, 'م');

  correct.click();

  assert.deepEqual(calls, []);
  const first = slotButtons(rootElement)[0];
  assert.equal(first.dataset.filled, 'true');
  assert.equal(first.textContent, 'م');
  assert.equal(first.dataset.tileId, correct.dataset.tileId);
  assert.equal(correct.hidden, true);
  assert.equal(spoken(audio).at(-1), 'مَ');
  assert.notEqual(spoken(audio).at(-1), 'م');
  assert.equal(rootElement.dataset.done, undefined);
  assert.equal(
    rootElement.querySelector('.activity-build-word-picture').getAttribute('src'),
    makeActivity().picture,
  );
});

test('a full correct build shows a happy picture, praises, speaks the word, and reports done once', async () => {
  const activity = makeActivity();
  const { audio, calls, rootElement } = setup({ activity });

  for (const letter of ['م', 'ا', 'م', 'ا']) {
    tileFor(rootElement, letter).click();
  }
  await flush();

  assert.deepEqual(calls, ['done']);
  assert.equal(rootElement.dataset.done, 'true');
  assert.equal(
    rootElement.querySelector('.activity-build-word-picture').getAttribute('src'),
    HAPPY_PICTURE,
  );
  assert.equal(slotButtons(rootElement).every((slot) => slot.dataset.filled === 'true'), true);
  assert.equal(spoken(audio).filter((value) => value === PRAISE).length, 1);
  assert.equal(spoken(audio).at(-1), activity.word);
  assert.equal(spoken(audio).filter((value) => value === activity.word).length >= 2, true);
  assert.equal(rootElement.querySelectorAll('img[src="assets/star.svg"]').length, 0);

  const replay = tileButtons(rootElement)[0];
  replay.click();
  tileFor(rootElement, 'م')?.click();
  await flush();
  assert.deepEqual(calls, ['done']);
});

test('the long-vowel alif is sounded with its syllable in the view, never bare', () => {
  const { audio, calls, rootElement } = setup();
  tileFor(rootElement, 'م').click();
  const alef = tileFor(rootElement, 'ا');
  alef.click();

  assert.deepEqual(calls, []);
  assert.equal(slotButtons(rootElement)[1].dataset.filled, 'true');
  assert.equal(alef.hidden, true);
  assert.equal(spoken(audio).at(-1), 'مَا');
  assert.equal(spoken(audio).includes('ا'), false, 'a bare alif would name the letter');
  assert.equal(spoken(audio).includes('م'), false, 'a bare meem would name the letter');
});

test('tapping a placed tile in the view returns it to the tiles', () => {
  const { calls, rootElement } = setup();
  const tile = tileFor(rootElement, 'م');
  tile.click();

  const slot = slotButtons(rootElement)[0];
  slot.click();

  assert.equal(slot.dataset.filled, 'false');
  assert.equal(slot.textContent, '');
  assert.equal(tile.hidden, false);
  assert.equal(tile.dataset.placed, 'false');
  assert.deepEqual(calls, []);

  tile.click();
  assert.equal(slot.dataset.filled, 'true');
  assert.equal(tile.hidden, true);
});

test('a destroyed view ignores late taps and removes itself without reporting done', () => {
  const lesson = makeLesson();
  const snapshot = JSON.stringify(lesson);
  const { audio, calls, container, view, rootElement } = setup({ lesson });
  const tile = tileFor(rootElement, 'م');
  const slot = slotButtons(rootElement)[0];
  const speaker = rootElement.querySelector('.activity-build-word-speaker');

  view.destroy();

  assert.equal(container.childNodes.length, 0);
  assert.equal(rootElement.parentNode, null);
  const afterDestroy = audio.events.length;
  tile.click();
  slot.click();
  speaker.click();
  assert.deepEqual(calls, []);
  assert.equal(audio.events.length, afterDestroy);
  assert.equal(JSON.stringify(lesson), snapshot);
});

test('a lesson without this activity mounts nothing and speaks nothing', () => {
  const { container, audio, calls, rootElement, view } = setup({
    lesson: lessonWith({ trace: { picture: 'assets/start.svg' } }),
  });

  assert.equal(rootElement, null);
  assert.equal(container.childNodes.length, 0);
  assert.deepEqual(audio.events, []);
  assert.deepEqual(calls, []);
  assert.equal(typeof view.destroy, 'function');
  assert.doesNotThrow(() => view.destroy());
});

test('the activity modules speak only through the injected audio module and use no network', () => {
  const files = [
    resolve(root, 'docs/activities/build-word/activity-build-word.js'),
    resolve(root, 'docs/activities/build-word/activity-build-word-logic.js'),
  ];
  for (const file of files) {
    const source = readFileSync(file, 'utf8');
    assert.doesNotMatch(source, /\bspeechSynthesis\b/);
    assert.doesNotMatch(source, /\bnew\s+Audio\b/);
    assert.doesNotMatch(source, /\bfetch\s*\(/);
    assert.doesNotMatch(source, /XMLHttpRequest|WebSocket|EventSource/);
    assert.doesNotMatch(source, /localStorage|sessionStorage|indexedDB/);
    assert.doesNotMatch(source, /assets\/star\.svg/);
  }
});

test('every build-word button has a 64px touch target', () => {
  const { rootElement } = setup();
  const buttons = [
    rootElement.querySelector('.activity-build-word-speaker'),
    ...slotButtons(rootElement),
    ...tileButtons(rootElement),
  ];
  for (const button of buttons) {
    assert.ok(button.classList.contains('touch-target'));
  }
  const css = readFileSync(resolve(root, 'docs/css/base.css'), 'utf8');
  const rule = css.match(/\.touch-target\s*\{([^}]*)\}/);
  assert.ok(rule, 'the touch-target rule is missing');
  assert.match(rule[1], /min-width\s*:\s*64px/);
  assert.match(rule[1], /min-height\s*:\s*64px/);
});

test('the activity shows no star, score, or count', () => {
  const { audio, rootElement } = setup();
  assert.equal(rootElement.querySelectorAll('img[src="assets/star.svg"]').length, 0);
  assert.doesNotMatch(rootElement.textContent, /star|score|count|نجمة|نقاط/i);
  assert.equal(spoken(audio).some((value) => /نجمة|نقاط/.test(value)), false);
});
