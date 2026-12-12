import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mount } from '../../../docs/activities/listen-pick/activity-listen-pick.js';
import { createActivityApi } from '../../../docs/engine/activity-api.js';
import {
  HAPPY_PICTURE,
  PRAISE,
  WRONG_FEEDBACK,
  createListenPickGame,
} from '../../../docs/activities/listen-pick/activity-listen-pick-logic.js';
import { createFakeDom } from '../../support/fake-dom.mjs';
import { activityData, lessonWith } from '../../support/lesson-activities.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../../..');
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
    activityData(given, 'listen-pick'),
    createActivityApi({ audio, random, onDone: () => calls.push('done') }),
  );
  const rootElement = container.querySelector('.activity-listen-pick');
  return { document, container, audio, calls, view, rootElement };
}

function choiceButtons(rootElement) {
  return rootElement.querySelectorAll('.activity-listen-pick-choice');
}

function choiceWithId(rootElement, id) {
  return choiceButtons(rootElement).find(
    (button) => button.dataset.choiceId === String(id),
  );
}

function spoken(audio) {
  return audio.events
    .filter((event) => event.type === 'speak')
    .map((event) => event.input);
}

test('a mounted activity shows the picture, the speaker, and three picture choices', () => {
  const activity = makeActivity();
  const { audio, rootElement } = setup({ activity });

  assert.ok(rootElement, 'the activity root was not mounted');
  const picture = rootElement.querySelector('.activity-listen-pick-picture');
  assert.equal(picture.getAttribute('src'), activity.picture);

  const speaker = rootElement.querySelector('.activity-listen-pick-speaker');
  assert.ok(speaker, 'the speaker button is missing');
  assert.ok(speaker.classList.contains('touch-target'));
  const speakerPicture = speaker.querySelector('img');
  assert.equal(speakerPicture.getAttribute('src'), 'assets/speaker.svg');
  assert.equal(speaker.textContent, '', 'the speaker must be a picture button');

  const buttons = choiceButtons(rootElement);
  assert.equal(buttons.length, 3);
  for (const button of buttons) {
    assert.ok(button.classList.contains('touch-target'));
    assert.equal(button.querySelectorAll('img').length, 1);
    assert.equal(button.textContent, '', 'every choice must be a picture button');
  }
  assert.deepEqual(
    buttons.map((button) => button.querySelector('img').getAttribute('src')).sort(),
    activity.choices.map((choice) => choice.picture).sort(),
  );
  assert.deepEqual(spoken(audio), [activity.prompt.text]);
  assert.deepEqual(
    audio.events.map((event) => event.type),
    ['cancel', 'speak'],
    'the prompt must be spoken after cancelling any earlier sound',
  );
});

test('the view uses the injected random to shuffle the picture choices', () => {
  const activity = makeActivity();
  const expected = createListenPickGame(activity, {
    random: mulberry32(11),
  })
    .getChoices()
    .map((choice) => String(choice.id));
  const { rootElement } = setup({ activity, random: mulberry32(11) });

  assert.deepEqual(
    choiceButtons(rootElement).map((button) => button.dataset.choiceId),
    expected,
  );
});

test('tapping the speaker replays the prompt and cancels the earlier sound first', () => {
  const activity = makeActivity();
  const { audio, rootElement } = setup({ activity });
  const speaker = rootElement.querySelector('.activity-listen-pick-speaker');

  speaker.click();
  speaker.click();

  assert.deepEqual(
    audio.events.map((event) => event.type),
    ['cancel', 'speak', 'cancel', 'speak', 'cancel', 'speak'],
  );
  assert.deepEqual(spoken(audio), [
    activity.prompt.text,
    activity.prompt.text,
    activity.prompt.text,
  ]);
});

test('the prompt can fall back to its audio key when it has no text', () => {
  const activity = makeActivity();
  activity.prompt = { kind: 'letter', text: '', audio: 'letters/meem-fatha' };
  const { audio } = setup({ activity });
  assert.deepEqual(spoken(audio), ['letters/meem-fatha']);
});

test('a wrong choice is gentle, stays available, and never reports done', () => {
  const { audio, calls, rootElement } = setup();
  const before = choiceButtons(rootElement).length;
  const wrong = choiceWithId(rootElement, 1);

  wrong.click();

  assert.deepEqual(calls, []);
  assert.equal(rootElement.dataset.feedback, 'wrong');
  assert.equal(choiceButtons(rootElement).length, before);
  assert.equal(wrong.parentNode === rootElement.querySelector('.activity-listen-pick-choices'), true);
  assert.equal(wrong.getAttribute('aria-disabled'), null);
  assert.equal(wrong.classList.contains('done'), false);
  assert.equal(spoken(audio).at(-1), WRONG_FEEDBACK);
  assert.deepEqual(audio.events.slice(-2).map((event) => event.type), [
    'cancel',
    'speak',
  ]);

  wrong.click();
  assert.deepEqual(calls, []);
  assert.equal(spoken(audio).at(-1), WRONG_FEEDBACK);
  assert.equal(choiceWithId(rootElement, 2).classList.contains('done'), false);

  choiceWithId(rootElement, 0).click();
  assert.deepEqual(calls, ['done']);
});

test('a right choice shows a happy picture, praises, and reports done once', () => {
  const { audio, calls, rootElement } = setup();
  const correct = choiceWithId(rootElement, 0);

  correct.click();
  correct.click();
  correct.click();

  assert.deepEqual(calls, ['done']);
  assert.equal(rootElement.dataset.done, 'true');
  assert.equal(
    rootElement.querySelector('.activity-listen-pick-picture').getAttribute('src'),
    HAPPY_PICTURE,
  );
  assert.equal(spoken(audio).at(-1), PRAISE);
  assert.equal(spoken(audio).filter((value) => value === PRAISE).length, 1);
  assert.equal(rootElement.querySelectorAll('img[src="assets/star.svg"]').length, 0);
});

test('a destroyed view ignores late taps and removes itself without reporting done', () => {
  const lesson = makeLesson();
  const snapshot = JSON.stringify(lesson);
  const { audio, calls, container, view, rootElement } = setup({ lesson });
  const correct = choiceWithId(rootElement, 0);
  const wrong = choiceWithId(rootElement, 1);

  view.destroy();

  assert.equal(container.childNodes.length, 0);
  assert.equal(rootElement.parentNode, null);
  const afterDestroy = audio.events.length;
  wrong.click();
  correct.click();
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
    resolve(root, 'docs/activities/listen-pick/activity-listen-pick.js'),
    resolve(root, 'docs/activities/listen-pick/activity-listen-pick-logic.js'),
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

test('every activity button has a 64px touch target', () => {
  const { rootElement } = setup();
  const buttons = [
    rootElement.querySelector('.activity-listen-pick-speaker'),
    ...choiceButtons(rootElement),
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
