import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mount } from '../../../docs/activities/vowels-madd/activity-vowels-madd.js';
import { createActivityApi } from '../../../docs/engine/activity-api.js';
import {
  PRAISE,
  WRONG_FEEDBACK,
} from '../../../docs/activities/vowels-madd/activity-vowels-madd-logic.js';
import { createFakeDom } from '../../support/fake-dom.mjs';
import { activityData } from '../../support/lesson-activities.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const lesson = JSON.parse(
  readFileSync(resolve(here, '../../..', 'docs', 'data', 'lessons', 'u1-meem.json'), 'utf8'),
);
const PAIRS = activityData(lesson, 'vowels-madd').pairs;
const SHORT_TEXTS = PAIRS.map((pair) => pair.short.text);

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

function setup(seed = 21) {
  const { container } = createFakeDom();
  const audio = makeAudio();
  const calls = [];
  const view = mount(
    container,
    activityData(lesson, 'vowels-madd'),
    createActivityApi({
      audio,
      random: mulberry32(seed),
      onDone: () => calls.push('done'),
    }),
  );
  const rootElement = container.querySelector('.activity-vowels-madd');
  return { audio, calls, view, rootElement };
}

function spoken(audio) {
  return audio.events
    .filter((event) => event.type === 'speak')
    .map((event) => event.input);
}

function marks(rootElement) {
  return rootElement.querySelectorAll('.activity-vowels-madd-mark');
}

function markByText(rootElement, text) {
  return marks(rootElement).find((button) => button.dataset.text === text);
}

function waitFor(predicate, label, timeout = 2000) {
  return new Promise((resolveWait, rejectWait) => {
    const started = Date.now();
    const tick = () => {
      if (predicate()) {
        resolveWait();
        return;
      }
      if (Date.now() - started > timeout) {
        rejectWait(new Error(`timed out waiting for ${label}`));
        return;
      }
      setTimeout(tick, 2);
    };
    tick();
  });
}

async function completeMarks(rootElement, audio) {
  let guard = 0;
  while (rootElement.querySelector('.activity-vowels-madd-marks')) {
    assert.ok(guard < 20, 'part one did not finish');
    guard += 1;
    const current = spoken(audio).at(-1);
    const button = markByText(rootElement, current);
    assert.ok(button, `no written mark for the heard sound ${current}`);
    const before = spoken(audio).length;
    button.click();
    if (rootElement.querySelector('.activity-vowels-madd-marks')) {
      await waitFor(() => spoken(audio).length > before, `the next mark sound`);
    } else {
      await waitFor(
        () =>
          rootElement.querySelector('.activity-vowels-madd-bars') &&
          spoken(audio).length > before,
        'part two to be spoken',
      );
    }
  }
  assert.ok(
    rootElement.querySelector('.activity-vowels-madd-bars'),
    'part two did not follow part one',
  );
}

function choiceWithKind(rootElement, kind) {
  return rootElement
    .querySelectorAll('.activity-vowels-madd-choice')
    .find((button) => button.dataset.kind === kind);
}

test('the vowels activity first asks fatha, damma and kasra by sound', async () => {
  const { audio, rootElement } = setup();
  assert.ok(
    rootElement.querySelector('.activity-vowels-madd-marks'),
    'the activity did not start with the written marks',
  );
  assert.equal(
    rootElement.querySelector('.activity-vowels-madd-bars'),
    null,
    'the short/long bars appeared before the mark part',
  );

  const asked = [];
  for (let step = 0; step < SHORT_TEXTS.length; step += 1) {
    const current = spoken(audio).at(-1);
    asked.push(current);
    assert.ok(SHORT_TEXTS.includes(current), `the sound was not a short mark: ${current}`);
    assert.equal(
      /^[\u0621-\u064a]$/.test(current),
      false,
      `a bare letter was spoken: ${current}`,
    );
    assert.doesNotMatch(current, /letters\//, `an audio key was spoken: ${current}`);
    const button = markByText(rootElement, current);
    assert.ok(button, `no written mark matched the heard sound ${current}`);
    const before = spoken(audio).length;
    button.click();
    await waitFor(
      () => spoken(audio).length > before || !rootElement.querySelector('.activity-vowels-madd-marks'),
      `the sound after ${current}`,
    );
  }

  assert.deepEqual(
    [...asked].sort(),
    [...SHORT_TEXTS].sort(),
    'the first part did not ask each short mark once',
  );
  assert.equal(new Set(asked).size, SHORT_TEXTS.length);
});

test('each mark choice shows its written syllable', () => {
  const { rootElement } = setup();
  const container = rootElement.querySelector('.activity-vowels-madd-marks');
  assert.ok(container, 'the marks container is missing');
  const buttons = marks(rootElement);
  assert.equal(buttons.length, SHORT_TEXTS.length);
  assert.deepEqual(
    buttons.map((button) => button.dataset.text).sort(),
    [...SHORT_TEXTS].sort(),
  );
  for (const button of buttons) {
    assert.equal(button.textContent, button.dataset.text);
    assert.ok(SHORT_TEXTS.includes(button.dataset.text));
    assert.ok(button.classList.contains('activity-vowels-madd-mark'));
    assert.ok(button.classList.contains('touch-target'));
  }
});

test('a wrong mark choice repeats the same sound, gently', async () => {
  const { audio, calls, rootElement } = setup();
  const current = spoken(audio).at(-1);
  const wrong = marks(rootElement).find(
    (button) => button.dataset.text !== current,
  );
  assert.ok(wrong, 'there was no wrong mark to tap');

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const before = spoken(audio).length;
    wrong.click();
    await waitFor(() => spoken(audio).length > before, 'the repeated sound');
    assert.equal(
      spoken(audio).at(-1),
      current,
      'the same sound was not spoken again',
    );
    assert.equal(rootElement.dataset.feedback, 'wrong');
    assert.notEqual(rootElement.dataset.done, 'true');
  }

  assert.deepEqual(calls, []);
  assert.equal(spoken(audio).includes(WRONG_FEEDBACK), false, 'a wrong sound was played');
  assert.equal(spoken(audio).includes(PRAISE), false, 'the wrong tap was praised');
  assert.ok(rootElement.querySelector('.activity-vowels-madd-marks'));
  assert.ok(markByText(rootElement, current));
});

test('the short and long choices show their written syllables', async () => {
  const { audio, rootElement } = setup();
  await completeMarks(rootElement, audio);

  for (let index = 0; index < PAIRS.length; index += 1) {
    const pair = PAIRS[index];
    const shortButton = choiceWithKind(rootElement, 'short');
    const longButton = choiceWithKind(rootElement, 'long');
    assert.ok(shortButton && longButton);
    assert.equal(
      shortButton.querySelector('.activity-vowels-madd-syllable').textContent,
      pair.short.text,
      `the short choice of pair ${index}`,
    );
    assert.equal(
      longButton.querySelector('.activity-vowels-madd-syllable').textContent,
      pair.long.text,
      `the long choice of pair ${index}`,
    );

    const current = spoken(audio).at(-1);
    const button = current === pair.long.text ? longButton : shortButton;
    const before = spoken(audio).length;
    button.click();
    if (index < PAIRS.length - 1) {
      await waitFor(() => spoken(audio).length > before, `the sound after pair ${index}`);
    }
  }
});
