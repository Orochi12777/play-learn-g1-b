import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mount } from '../../../docs/activities/vowels-madd/activity-vowels-madd.js';
import { createActivityApi } from '../../../docs/engine/activity-api.js';
import {
  HAPPY_PICTURE,
  LONG_KIND,
  PRAISE,
  SHORT_KIND,
  createVowelsMaddGame,
} from '../../../docs/activities/vowels-madd/activity-vowels-madd-logic.js';
import { createFakeDom } from '../../support/fake-dom.mjs';
import { activityData, lessonWith } from '../../support/lesson-activities.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../../..');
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

function opposite(kind) {
  return kind === SHORT_KIND ? LONG_KIND : SHORT_KIND;
}

function expectedCurrent(activity, seed) {
  return createVowelsMaddGame(activity, { random: mulberry32(seed) }).getCurrent();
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
    activityData(given, 'vowels-madd'),
    createActivityApi({ audio, random, onDone: () => calls.push('done') }),
  );
  const rootElement = container.querySelector('.activity-vowels-madd');
  return { document, container, audio, calls, view, rootElement };
}

function barButtons(rootElement) {
  return rootElement.querySelectorAll('.activity-vowels-madd-choice');
}

function barWithKind(rootElement, kind) {
  return barButtons(rootElement).find(
    (button) => button.dataset.kind === kind,
  );
}

function spoken(audio) {
  return audio.events
    .filter((event) => event.type === 'speak')
    .map((event) => event.input);
}

function markButtons(rootElement) {
  return rootElement.querySelectorAll('.activity-vowels-madd-mark');
}

function markByText(rootElement, text) {
  return markButtons(rootElement).find((button) => button.dataset.text === text);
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
      await waitFor(() => spoken(audio).length > before, 'the next mark sound');
    } else {
      await waitFor(
        () =>
          rootElement.querySelector('.activity-vowels-madd-bars') &&
          spoken(audio).length > before,
        'part two to be spoken',
      );
    }
  }
  assert.ok(rootElement.querySelector('.activity-vowels-madd-bars'));
}

test('a mounted activity asks its marks, then shows two bars and speaks the chosen sound', async () => {
  const activity = makeActivity();
  const expected = expectedCurrent(activity, 3);
  const { audio, rootElement } = setup({ activity, random: mulberry32(3) });

  assert.ok(rootElement, 'the activity root was not mounted');
  const picture = rootElement.querySelector('.activity-vowels-madd-picture');
  assert.equal(picture.getAttribute('src'), activity.picture);

  await completeMarks(rootElement, audio);

  const buttons = barButtons(rootElement);
  assert.deepEqual(
    buttons.map((button) => button.dataset.kind),
    [SHORT_KIND, LONG_KIND],
  );
  for (const button of buttons) {
    assert.ok(button.classList.contains('touch-target'));
    assert.equal(button.querySelectorAll('img').length, 0, 'every bar is written');
    assert.equal(button.querySelectorAll('.activity-vowels-madd-bar').length, 1);
    const syllable = button.querySelector('.activity-vowels-madd-syllable');
    assert.ok(syllable, 'every bar has its written syllable');
    assert.equal(
      syllable.textContent,
      activity.pairs[0][button.dataset.kind].text,
    );
  }
  assert.ok(
    barWithKind(rootElement, SHORT_KIND)
      .querySelector('.activity-vowels-madd-bar')
      .classList.contains('activity-vowels-madd-bar-short'),
  );
  assert.ok(
    barWithKind(rootElement, LONG_KIND)
      .querySelector('.activity-vowels-madd-bar')
      .classList.contains('activity-vowels-madd-bar-long'),
  );

  assert.equal(spoken(audio).at(-1), expected.text);
});

test('the view speaks the sound chosen by the injected random', async () => {
  const activity = makeActivity();
  const kinds = new Set();
  for (let seed = 0; seed < 40; seed += 1) {
    const expected = expectedCurrent(activity, seed);
    const { audio, rootElement } = setup({ activity, random: mulberry32(seed) });
    await completeMarks(rootElement, audio);
    assert.equal(spoken(audio).at(-1), expected.text, `seed ${seed}`);
    kinds.add(expected.target);
  }
  assert.deepEqual([...kinds].sort(), [LONG_KIND, SHORT_KIND]);
});

test('a wrong bar replays the same sound and never reports done', async () => {
  const activity = makeActivity();
  const expected = expectedCurrent(activity, 5);
  const { audio, calls, rootElement } = setup({ activity, random: mulberry32(5) });
  await completeMarks(rootElement, audio);
  const heardBefore = spoken(audio).filter((value) => value === expected.text).length;
  const wrong = barWithKind(rootElement, opposite(expected.target));
  const before = audio.events.length;

  wrong.click();
  await waitFor(() => audio.events.length > before, 'the repeated sound');

  assert.deepEqual(calls, []);
  assert.equal(rootElement.dataset.feedback, 'wrong');
  assert.equal(rootElement.dataset.done, undefined);
  assert.equal(barButtons(rootElement).length, 2);
  assert.equal(spoken(audio).at(-1), expected.text);
  assert.equal(
    spoken(audio).filter((value) => value === expected.text).length,
    heardBefore + 1,
    'the sound must be repeated after the wrong pick',
  );
  assert.deepEqual(
    audio.events.slice(before).map((event) => event.type),
    ['cancel', 'speak'],
  );
});

test('a right bar moves to the next pair and speaks its sound', async () => {
  const activity = makeActivity();
  activity.pairs = makePairs(3);
  const seed = 8;
  const expectedGame = createVowelsMaddGame(activity, { random: mulberry32(seed) });
  const current = expectedGame.getCurrent();
  const next = expectedGame.answer(current.target);
  const { audio, calls, rootElement } = setup({ activity, random: mulberry32(seed) });
  await completeMarks(rootElement, audio);
  const before = spoken(audio).length;

  barWithKind(rootElement, current.target).click();
  await waitFor(() => spoken(audio).length > before, 'the next pair sound');

  assert.deepEqual(calls, []);
  assert.equal(rootElement.dataset.done, undefined);
  assert.equal(rootElement.dataset.feedback, undefined);
  assert.equal(spoken(audio).at(-1), next.text);
  assert.equal(
    rootElement.querySelector('.activity-vowels-madd-picture').getAttribute('src'),
    activity.picture,
  );
  assert.equal(barButtons(rootElement).length, 2);
});

test('the last right bar shows a happy picture, praises, and reports done once', async () => {
  const activity = makeActivity();
  const expected = expectedCurrent(activity, 11);
  const { audio, calls, rootElement } = setup({ activity, random: mulberry32(11) });
  await completeMarks(rootElement, audio);
  const correct = barWithKind(rootElement, expected.target);

  correct.click();
  correct.click();
  correct.click();
  await waitFor(() => spoken(audio).at(-1) === PRAISE, 'the praise');

  assert.deepEqual(calls, ['done']);
  assert.equal(rootElement.dataset.done, 'true');
  assert.equal(
    rootElement.querySelector('.activity-vowels-madd-picture').getAttribute('src'),
    HAPPY_PICTURE,
  );
  assert.equal(spoken(audio).at(-1), PRAISE);
  assert.equal(spoken(audio).filter((value) => value === PRAISE).length, 1);
  assert.equal(rootElement.querySelectorAll('img[src="assets/star.svg"]').length, 0);
});

test('a single-pair view mounts and completes for either played sound', async () => {
  const activity = makeActivity();
  const kinds = new Set();
  for (let seed = 0; seed < 40; seed += 1) {
    const expected = expectedCurrent(activity, seed);
    const { audio, calls, rootElement } = setup({ activity, random: mulberry32(seed) });
    assert.ok(rootElement, `seed ${seed} did not mount`);
    await completeMarks(rootElement, audio);
    barWithKind(rootElement, expected.target).click();
    await waitFor(() => calls.length > 0, `seed ${seed} done`);
    assert.deepEqual(calls, ['done'], `seed ${seed}`);
    assert.equal(
      rootElement.querySelector('.activity-vowels-madd-picture').getAttribute('src'),
      HAPPY_PICTURE,
    );
    kinds.add(expected.target);
  }
  assert.deepEqual([...kinds].sort(), [LONG_KIND, SHORT_KIND]);
});

test('an empty pair list mounts nothing and speaks nothing', () => {
  const activity = makeActivity();
  activity.pairs = [];
  const { container, audio, calls, rootElement, view } = setup({ activity });

  assert.equal(rootElement, null);
  assert.equal(container.childNodes.length, 0);
  assert.deepEqual(audio.events, []);
  assert.deepEqual(calls, []);
  assert.equal(typeof view.destroy, 'function');
  assert.doesNotThrow(() => view.destroy());
});

test('a destroyed view ignores late taps and removes itself without reporting done', async () => {
  const activity = makeActivity();
  activity.pairs = makePairs(3);
  const lesson = makeLesson(activity);
  const snapshot = JSON.stringify(lesson);
  const { audio, calls, container, view, rootElement } = setup({
    lesson,
    random: mulberry32(13),
  });
  await completeMarks(rootElement, audio);
  const expectedGame = createVowelsMaddGame(activity, { random: mulberry32(13) });
  const targets = [];
  while (expectedGame.getState().status !== 'done') {
    const state = expectedGame.getState();
    targets.push(state.target);
    expectedGame.answer(state.target);
  }

  view.destroy();

  assert.equal(container.childNodes.length, 0);
  assert.equal(rootElement.parentNode, null);
  const afterDestroy = audio.events.length;
  for (const kind of targets) {
    barWithKind(rootElement, kind).click();
  }
  assert.deepEqual(calls, []);
  assert.equal(audio.events.length, afterDestroy);
  assert.equal(JSON.stringify(lesson), snapshot);
});

test('the activity modules speak only through the injected audio module and use no network', () => {
  const files = [
    resolve(root, 'docs/activities/vowels-madd/activity-vowels-madd.js'),
    resolve(root, 'docs/activities/vowels-madd/activity-vowels-madd-logic.js'),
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

test('every vowels-madd button has a 64px touch target', () => {
  const { rootElement } = setup();
  const speaker = rootElement.querySelector('.activity-vowels-madd-speaker');
  assert.ok(speaker, 'the speaker button is missing');
  assert.ok(speaker.classList.contains('touch-target'));
  assert.ok(markButtons(rootElement).length > 0);
  for (const button of markButtons(rootElement)) {
    assert.ok(button.classList.contains('touch-target'));
  }
  const css = readFileSync(resolve(root, 'docs/css/base.css'), 'utf8');
  const rule = css.match(/\.touch-target\s*\{([^}]*)\}/);
  assert.ok(rule, 'the touch-target rule is missing');
  assert.match(rule[1], /min-width\s*:\s*64px/);
  assert.match(rule[1], /min-height\s*:\s*64px/);
  assert.match(css, /\.activity-vowels-madd-bar-short\s*\{/);
  assert.match(css, /\.activity-vowels-madd-bar-long\s*\{/);
});

test('the activity shows no star, score, or count', async () => {
  const { audio, rootElement } = setup();
  await completeMarks(rootElement, audio);
  assert.equal(rootElement.querySelectorAll('img[src="assets/star.svg"]').length, 0);
  assert.doesNotMatch(rootElement.textContent, /star|score|count|نجمة|نقاط/i);
  for (const button of barButtons(rootElement)) {
    assert.equal(
      button.textContent,
      button.querySelector('.activity-vowels-madd-syllable').textContent,
    );
  }
  assert.equal(spoken(audio).some((value) => /نجمة|نقاط/.test(value)), false);
});
