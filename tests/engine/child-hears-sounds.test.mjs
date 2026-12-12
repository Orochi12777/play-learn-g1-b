import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mount as mountVowels } from '../../docs/activities/vowels-madd/activity-vowels-madd.js';
import { createActivityApi } from '../../docs/engine/activity-api.js';
import { createVowelsMaddGame } from '../../docs/activities/vowels-madd/activity-vowels-madd-logic.js';
import { createLessonFlow, REDO_PHRASE } from '../../docs/engine/lesson-flow.js';
import { createQuizEngine } from '../../docs/engine/quiz-engine.js';
import { validateLesson } from '../../docs/engine/lesson-schema.js';
import { choiceSpeech, tileSpeech } from '../../docs/engine/spoken-form.js';
import { FakeDocument, createFakeDom } from '../support/fake-dom.mjs';
import { activityData } from '../support/lesson-activities.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const docs = resolve(root, 'docs');
const indexPath = resolve(docs, 'index.html');
const lesson = JSON.parse(
  readFileSync(resolve(docs, 'data/lessons/u1-meem.json'), 'utf8'),
);

let caseNumber = 0;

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

function makeRecordingAudio() {
  const spoken = [];
  return {
    spoken,
    cancel() {},
    speak(input) {
      spoken.push(input);
      return Promise.resolve({ status: 'done' });
    },
  };
}

function makeInteractiveAudio() {
  const spoken = [];
  let pending = null;
  const audio = {
    spoken,
    cancelled: 0,
    cancel() {
      audio.cancelled += 1;
      if (pending) {
        const item = pending;
        pending = null;
        item.finish('cancelled');
      }
    },
    speak(input) {
      const entry = {
        text: input,
        status: 'playing',
        ended: false,
        startedAfterAllEnded: spoken.every((item) => item.ended),
      };
      spoken.push(entry);
      return new Promise((resolve) => {
        entry.finish = (status = 'done') => {
          if (entry.ended) {
            return;
          }
          entry.ended = true;
          entry.status = status;
          if (pending === entry) {
            pending = null;
          }
          resolve({ status });
        };
        pending = entry;
      });
    },
  };
  return audio;
}

function setGlobal(name, value) {
  Object.defineProperty(globalThis, name, {
    value,
    writable: true,
    configurable: true,
    enumerable: true,
  });
}

function makeStorage() {
  const data = new Map();
  return {
    getItem(key) {
      return data.has(key) ? data.get(key) : null;
    },
    setItem(key, value) {
      data.set(key, String(value));
    },
    removeItem(key) {
      data.delete(key);
    },
  };
}

function makeAppDocument() {
  const document = new FakeDocument();
  const createElementNS = document.createElementNS.bind(document);
  document.createElementNS = (namespace, tagName) => {
    const element = createElementNS(namespace, tagName);
    element.getScreenCTM = () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 });
    element.setPointerCapture = () => {};
    element.releasePointerCapture = () => {};
    return element;
  };

  const html = readFileSync(indexPath, 'utf8');
  for (const match of html.matchAll(/\bid="([^"]+)"/g)) {
    const element = document.createElement('div');
    element.setAttribute('id', match[1]);
    document.body.append(element);
  }
  return document;
}

function dataFilePath(target) {
  const clean = String(target).split('?')[0].split('#')[0];
  const marker = '/docs/';
  const at = clean.indexOf(marker);
  if (at !== -1) {
    return resolve(docs, clean.slice(at + marker.length));
  }
  if (clean.startsWith('data/')) {
    return resolve(docs, clean);
  }
  return null;
}

async function setupApp() {
  const storage = makeStorage();
  const utterances = [];
  const synth = {
    getVoices() {
      return [{ lang: 'ar-SA', localService: true }];
    },
    speak(utterance) {
      utterance.ended = false;
      utterance.allPreviousEnded = utterances.every((entry) => entry.ended);
      utterances.push(utterance);
      setTimeout(() => {
        if (utterance.ended) {
          return;
        }
        utterance.ended = true;
        if (typeof utterance.onend === 'function') {
          utterance.onend();
        }
      }, 0);
    },
    cancel() {},
    addEventListener() {},
    removeEventListener() {},
  };
  class Utterance {
    constructor(text) {
      this.text = String(text);
    }
  }

  setGlobal('window', {
    localStorage: storage,
    addEventListener() {},
    removeEventListener() {},
  });
  setGlobal('localStorage', storage);
  setGlobal('navigator', {});
  setGlobal('speechSynthesis', synth);
  setGlobal('SpeechSynthesisUtterance', Utterance);
  setGlobal('fetch', async (url) => {
    const path = dataFilePath(url);
    if (!path) {
      return { ok: false, json: async () => ({}) };
    }
    try {
      const text = readFileSync(path, 'utf8');
      return { ok: true, json: async () => JSON.parse(text) };
    } catch {
      return { ok: false, json: async () => ({}) };
    }
  });

  Reflect.deleteProperty(globalThis, 'document');
  const app = await import(`../../docs/engine/app.js?hears=${++caseNumber}`);
  const document = makeAppDocument();
  setGlobal('document', document);
  await app.start();
  return { app, document, utterances, seen: [] };
}

function flush() {
  return new Promise((resolveFlush) => setTimeout(resolveFlush, 0));
}

async function waitFor(predicate, label, timeout = 4000) {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    if (predicate()) {
      return;
    }
    await new Promise((resolveWait) => setTimeout(resolveWait, 2));
  }
  assert.ok(predicate(), `timed out waiting for ${label}`);
}

function activityRoot(harness, name) {
  const host = harness.document.getElementById('lesson-activity');
  return host.children.find((child) => child.dataset?.activity === name) || null;
}

async function clickNext(harness, name) {
  const actions = harness.document.getElementById('lesson-actions');
  await waitFor(
    () => actions.querySelector('#next-activity-button'),
    `next button before ${name}`,
  );
  actions.querySelector('#next-activity-button').click();
  await waitFor(() => activityRoot(harness, name), `${name} mounted`);
}

function pointer(type, point) {
  return {
    type,
    clientX: point.x,
    clientY: point.y,
    pointerId: 1,
    isPrimary: true,
    pointerType: 'mouse',
    button: 0,
    preventDefault() {},
  };
}

function addLine(points, from, to) {
  const length = Math.hypot(to.x - from.x, to.y - from.y);
  const count = Math.max(1, Math.ceil(length / 2));
  for (let step = 1; step <= count; step += 1) {
    const t = step / count;
    points.push({
      x: from.x + (to.x - from.x) * t,
      y: from.y + (to.y - from.y) * t,
    });
  }
}

function addCubic(points, p0, p1, p2, p3) {
  const count = 40;
  for (let step = 1; step <= count; step += 1) {
    const t = step / count;
    const mt = 1 - t;
    points.push({
      x:
        mt * mt * mt * p0.x +
        3 * mt * mt * t * p1.x +
        3 * mt * t * t * p2.x +
        t * t * t * p3.x,
      y:
        mt * mt * mt * p0.y +
        3 * mt * mt * t * p1.y +
        3 * mt * t * t * p2.y +
        t * t * t * p3.y,
    });
  }
}

function addQuadratic(points, p0, p1, p2) {
  const count = 30;
  for (let step = 1; step <= count; step += 1) {
    const t = step / count;
    const mt = 1 - t;
    points.push({
      x: mt * mt * p0.x + 2 * mt * t * p1.x + t * t * p2.x,
      y: mt * mt * p0.y + 2 * mt * t * p1.y + t * t * p2.y,
    });
  }
}

function parseStroke(path) {
  const tokens =
    String(path)
      .trim()
      .match(/[a-zA-Z]|-?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/g) || [];
  const points = [];
  let index = 0;
  let command = null;
  let current = { x: 0, y: 0 };
  const read = () => Number(tokens[index++]);

  while (index < tokens.length) {
    if (/^[a-zA-Z]$/.test(tokens[index])) {
      command = tokens[index];
      index += 1;
    }
    if (command === 'M') {
      current = { x: read(), y: read() };
      points.push({ ...current });
      command = 'L';
    } else if (command === 'L') {
      const end = { x: read(), y: read() };
      addLine(points, current, end);
      current = end;
    } else if (command === 'C') {
      const p1 = { x: read(), y: read() };
      const p2 = { x: read(), y: read() };
      const end = { x: read(), y: read() };
      addCubic(points, current, p1, p2, end);
      current = end;
    } else if (command === 'Q') {
      const p1 = { x: read(), y: read() };
      const end = { x: read(), y: read() };
      addQuadratic(points, current, p1, end);
      current = end;
    } else {
      index += 1;
    }
  }
  return points;
}

function drawStroke(surface, points) {
  assert.ok(points.length > 1, 'a stroke needs points');
  surface.dispatchEvent(pointer('pointerdown', points[0]));
  for (let index = 1; index < points.length; index += 1) {
    surface.dispatchEvent(pointer('pointermove', points[index]));
  }
  surface.dispatchEvent(pointer('pointerup', points[points.length - 1]));
}

async function completeListenPick(harness) {
  const rootElement = activityRoot(harness, 'listen-pick');
  const activity = activityData(lesson, 'listen-pick');
  const correctPicture = activity.choices.find((choice) => choice.correct).picture;
  const button = rootElement
    .querySelectorAll('.activity-listen-pick-choice')
    .find((entry) => entry.querySelector('img')?.src === correctPicture);
  assert.ok(button, 'the correct listen-pick picture was not found');
  button.click();
  await waitFor(() => rootElement.dataset.done === 'true', 'listen-pick done');
}

async function completeTrace(harness) {
  const rootElement = activityRoot(harness, 'trace');
  const activity = activityData(lesson, 'trace');
  for (let guard = 0; guard < 12 && rootElement.dataset.done !== 'true'; guard += 1) {
    const surface = rootElement.querySelector('.activity-trace-surface');
    if (!surface) {
      break;
    }
    const form = activity.forms.find((entry) => entry.name === surface.dataset.formName);
    assert.ok(form, `unknown trace form ${surface.dataset.formName}`);
    for (const stroke of form.strokes) {
      drawStroke(surface, parseStroke(stroke));
    }
    await flush();
  }
  await waitFor(() => rootElement.dataset.done === 'true', 'trace done');
}

async function completeBuildWord(harness) {
  const rootElement = activityRoot(harness, 'build-word');
  const activity = activityData(lesson, 'build-word');
  for (const letter of activity.letters) {
    const tile = rootElement
      .querySelectorAll('.activity-build-word-tile')
      .find((entry) => entry.dataset.placed !== 'true' && entry.dataset.letter === letter);
    assert.ok(tile, `no free build-word tile for ${letter}`);
    tile.click();
    await flush();
  }
  await waitFor(() => rootElement.dataset.done === 'true', 'build-word done');
}

function lastUtteranceText(harness) {
  const last = harness.utterances[harness.utterances.length - 1];
  return last ? last.text : '';
}

async function completeVowels(harness) {
  const rootElement = activityRoot(harness, 'vowels-madd');
  const activity = activityData(lesson, 'vowels-madd');
  const soundTexts = activity.pairs.flatMap((pair) => [pair.short.text, pair.long.text]);
  for (let guard = 0; guard < 20 && rootElement.dataset.done !== 'true'; guard += 1) {
    if (!soundTexts.includes(lastUtteranceText(harness))) {
      await waitFor(
        () => soundTexts.includes(lastUtteranceText(harness)),
        'a vowels sound text',
      );
    }
    const last = lastUtteranceText(harness);
    const mark = rootElement
      .querySelectorAll('.activity-vowels-madd-mark')
      .find((entry) => entry.dataset.text === last);
    if (mark) {
      const before = harness.utterances.length;
      mark.click();
      await waitFor(
        () => harness.utterances.length > before,
        `the next sound after mark ${last}`,
      );
      continue;
    }
    let kind = null;
    for (const pair of activity.pairs) {
      if (pair.short.text === last) {
        kind = 'short';
      } else if (pair.long.text === last) {
        kind = 'long';
      }
    }
    assert.ok(kind, `the vowels activity did not speak a sound text, it said ${last}`);
    const button = rootElement
      .querySelectorAll('.activity-vowels-madd-choice')
      .find((entry) => entry.dataset.kind === kind);
    assert.ok(button, `no ${kind} vowels choice`);
    button.click();
    await waitFor(
      () =>
        rootElement.dataset.done === 'true' ||
        (lastUtteranceText(harness) !== last &&
          soundTexts.includes(lastUtteranceText(harness))),
      'the vowels activity to move on',
    );
  }
  await waitFor(() => rootElement.dataset.done === 'true', 'vowels done');
}

function wrongOrder(letters) {
  const order = letters.slice();
  for (let left = 0; left < order.length; left += 1) {
    for (let right = left + 1; right < order.length; right += 1) {
      if (order[left] !== order[right]) {
        const value = order[left];
        order[left] = order[right];
        order[right] = value;
        return order;
      }
    }
  }
  return order;
}

function makeReviewFlow() {
  const audio = makeInteractiveAudio();
  const entry = {
    subject: 'ar1',
    id: 'u1-meem',
    letter: 'م',
    picture: 'assets/lessons/u1-meem.svg',
  };
  const flow = createLessonFlow({
    lessons: [entry],
    audio,
    taughtLetters: ['م'],
    loadLesson: async () => lesson,
  });
  return { flow, audio, entry };
}

function playWrongRun(flow) {
  let guard = 0;
  while (flow.getState().screen === 'quiz') {
    const shown = flow.getQuestion();
    const source = lesson.quiz.questions.find((question) => question.id === shown.id);
    assert.ok(source, `unknown question ${shown.id}`);
    if (shown.choices) {
      const correct = source.choices.find((choice) => choice.correct);
      const index = shown.choices.findIndex((choice) =>
        correct.letter !== undefined
          ? choice.letter !== correct.letter
          : choice.picture !== correct.picture,
      );
      assert.notEqual(index, -1, `no wrong choice for ${shown.id}`);
      flow.answer({
        questionId: shown.id,
        attempt: shown.attempt,
        choice: index,
      });
    } else {
      flow.answer({
        questionId: shown.id,
        attempt: shown.attempt,
        order: wrongOrder(source.letters),
      });
    }
    guard += 1;
    assert.ok(guard <= lesson.quiz.questions.length + 1, 'the wrong run did not end');
  }
  assert.equal(flow.getState().screen, 'review');
}

async function openReviewFlow() {
  const harness = makeReviewFlow();
  const opened = await harness.flow.openLesson(harness.entry);
  assert.equal(opened.quizAvailable, true);
  assert.equal(harness.flow.startQuiz(), true);
  playWrongRun(harness.flow);
  return harness;
}

function tileWithLetter(harness, letter) {
  const choices = harness.document.getElementById('quiz-choices');
  return choices
    .querySelectorAll('.quiz-tile')
    .find(
      (button) =>
        !button.classList.contains('used') &&
        button.querySelector('.quiz-letter')?.textContent === letter,
    );
}

async function answerQuiz(harness) {
  const quizButton = harness.document
    .getElementById('lesson-actions')
    .querySelector('#quiz-button');
  assert.ok(quizButton, 'the quiz button was not shown');
  quizButton.click();

  const questions = lesson.quiz.questions;
  const letterClicks = [];
  for (const question of questions) {
    await waitFor(
      () => harness.document.getElementById('quiz-choices').children.length > 0,
      'quiz choices',
    );
    if (Array.isArray(question.choices)) {
      const buttons = harness.document
        .getElementById('quiz-choices')
        .querySelectorAll('.quiz-choice');
      const isLetter = question.choices.some(
        (choice) => typeof choice.letter === 'string',
      );
      if (isLetter) {
        const correctLetter = question.choices.find((choice) => choice.correct).letter;
        const button =
          buttons.find(
            (entry) =>
              entry.querySelector('.quiz-letter')?.textContent !== correctLetter,
          ) || buttons[0];
        const label = button.querySelector('.quiz-letter').textContent;
        const before = harness.utterances.length;
        button.click();
        await waitFor(
          () => harness.utterances.length > before,
          `speech for tapped letter ${label}`,
        );
        letterClicks.push({
          label,
          spoken: harness.utterances[harness.utterances.length - 1].text,
        });
      } else {
        buttons[0].click();
        await flush();
      }
    } else {
      for (const letter of wrongOrder(question.letters)) {
        const tile = tileWithLetter(harness, letter);
        assert.ok(tile, `no free ordering tile for ${letter}`);
        tile.click();
        await flush();
      }
    }
  }
  await waitFor(
    () => harness.document.getElementById('review-items').children.length > 0,
    'review screen',
  );
  return letterClicks;
}

async function clickReviewAnswers(harness) {
  const reviewClicks = [];
  const buttons = harness.document
    .getElementById('review-items')
    .querySelectorAll('.review-answer');
  for (const button of buttons) {
    const text = button.textContent;
    const before = harness.utterances.length;
    button.click();
    await waitFor(
      () => harness.utterances.length > before,
      `review answer speech for ${text}`,
    );
    reviewClicks.push({
      text,
      spoken: harness.utterances[harness.utterances.length - 1].text,
    });
  }
  return reviewClicks;
}

async function driveWholeLesson({ clickReview = true } = {}) {
  const harness = await setupApp();
  const nextButton = harness.document
    .getElementById('next-lesson')
    .querySelector('button');
  assert.ok(nextButton, 'the first lesson button was not rendered');
  nextButton.click();
  await waitFor(() => activityRoot(harness, 'listen-pick'), 'listen-pick mounted');

  harness.seen.push('listen-pick');
  await completeListenPick(harness);
  await clickNext(harness, 'trace');

  harness.seen.push('trace');
  await completeTrace(harness);
  await clickNext(harness, 'build-word');

  harness.seen.push('build-word');
  await completeBuildWord(harness);
  await clickNext(harness, 'vowels-madd');

  harness.seen.push('vowels-madd');
  await completeVowels(harness);

  harness.letterClicks = await answerQuiz(harness);
  harness.reviewClicks = clickReview ? await clickReviewAnswers(harness) : [];
  return harness;
}

async function reachQuiz() {
  const harness = await setupApp();
  const nextButton = harness.document
    .getElementById('next-lesson')
    .querySelector('button');
  assert.ok(nextButton, 'the first lesson button was not rendered');
  nextButton.click();
  await waitFor(() => activityRoot(harness, 'listen-pick'), 'listen-pick mounted');

  await completeListenPick(harness);
  await clickNext(harness, 'trace');
  await completeTrace(harness);
  await clickNext(harness, 'build-word');
  await completeBuildWord(harness);
  await clickNext(harness, 'vowels-madd');
  await completeVowels(harness);

  const quizButton = harness.document
    .getElementById('lesson-actions')
    .querySelector('#quiz-button');
  assert.ok(quizButton, 'the quiz button was not shown');
  quizButton.click();
  await waitFor(
    () => harness.document.getElementById('quiz-choices').children.length > 0,
    'quiz choices',
  );
  return harness;
}

test('the vowels activity speaks the sound, never its audio key', async () => {
  const activity = activityData(lesson, 'vowels-madd');
  const keys = activity.pairs.flatMap((pair) => [pair.short.audio, pair.long.audio]);
  const texts = activity.pairs.flatMap((pair) => [pair.short.text, pair.long.text]);

  for (let seed = 0; seed < 50; seed += 1) {
    const expected = createVowelsMaddGame(activity, {
      random: mulberry32(seed),
    }).getCurrent();
    const { container } = createFakeDom();
    const audio = makeRecordingAudio();
    const view = mountVowels(
      container,
      activityData(lesson, 'vowels-madd'),
      createActivityApi({ audio, random: mulberry32(seed) }),
    );
    const rootElement = container.querySelector('.activity-vowels-madd');

    assert.ok(texts.includes(audio.spoken[0]), `seed ${seed} did not speak a sound text`);
    assert.equal(keys.includes(audio.spoken[0]), false, `seed ${seed} spoke an audio key`);

    let guard = 0;
    while (rootElement.querySelector('.activity-vowels-madd-marks')) {
      assert.ok(guard < 20, `seed ${seed} part one did not finish`);
      guard += 1;
      const current = audio.spoken.at(-1);
      const button = rootElement
        .querySelectorAll('.activity-vowels-madd-mark')
        .find((entry) => entry.dataset.text === current);
      assert.ok(button, `seed ${seed} has no written mark for ${current}`);
      const before = audio.spoken.length;
      button.click();
      await waitFor(
        () => audio.spoken.length > before,
        `seed ${seed} the sound after ${current}`,
      );
    }

    assert.equal(audio.spoken.at(-1), expected.text, `seed ${seed}`);
    assert.ok(texts.includes(audio.spoken.at(-1)), `seed ${seed} did not speak a sound text`);
    assert.equal(
      keys.includes(audio.spoken.at(-1)),
      false,
      `seed ${seed} spoke an audio key`,
    );
    view.destroy();
  }
});

test('no module ever speaks an audio key or a bare letter', async () => {
  const harness = await driveWholeLesson({ clickReview: true });

  assert.deepEqual([...harness.seen].sort(), [
    'build-word',
    'listen-pick',
    'trace',
    'vowels-madd',
  ]);
  assert.ok(harness.utterances.length > 10, 'the whole lesson recorded too little speech');

  for (const utterance of harness.utterances) {
    const text = utterance.text;
    assert.equal(typeof text, 'string');
    assert.ok(text.length > 0, 'an empty text was spoken');
    assert.doesNotMatch(text, /letters\//, `an audio key was spoken: ${text}`);
    assert.doesNotMatch(text, /words\//, `an audio key was spoken: ${text}`);
    assert.doesNotMatch(text, /\//, `an audio key was spoken: ${text}`);
    assert.equal(/^[\u0621-\u064a]$/.test(text), false, `a bare letter was spoken: ${text}`);
  }

  for (const click of [...harness.letterClicks, ...harness.reviewClicks]) {
    assert.equal(
      /^[\u0621-\u064a]$/.test(click.spoken),
      false,
      `a bare letter was spoken: ${click.spoken}`,
    );
  }
});

test('a tapped quiz letter is spoken with its vowel', () => {
  const questions = lesson.quiz.questions.filter((question) =>
    Array.isArray(question.choices) &&
    question.choices.some((choice) => typeof choice.letter === 'string'),
  );
  assert.ok(questions.length >= 2, 'the lesson has no letter-choice questions');

  const spoken = [];
  for (const question of questions) {
    for (const choice of question.choices) {
      const speech = choiceSpeech(question, choice);
      assert.equal(speech, `${choice.letter}\u064e`, `letter ${choice.letter}`);
      spoken.push(speech);
    }
  }
  assert.ok(spoken.length >= 6);
  assert.equal(tileSpeech({ letter: 'م' }), 'م\u064e');
  assert.equal(tileSpeech({ letter: 'ب' }), 'ب\u064e');
  assert.equal(tileSpeech({ letter: 'ا' }), null, 'a lone alif must not be sounded');
  assert.equal(tileSpeech({ letter: 'و' }), null, 'a lone waw must not be sounded');
  assert.equal(tileSpeech({ letter: 'ي' }), null, 'a lone yaa must not be sounded');
});

test('the review speaks an ordering answer as the whole word', async () => {
  const harness = await driveWholeLesson({ clickReview: true });
  const question = lesson.quiz.questions.find((entry) => entry.type === 'order-letters');
  assert.ok(question, 'the lesson has no ordering question');
  const ordering = harness.reviewClicks.find((click) => click.text.includes(' '));
  assert.ok(ordering, 'the ordering answer was not in the review');

  assert.equal(ordering.spoken, question.word.text);
  assert.notEqual(ordering.spoken, question.letters.join(' '));
});

test('the redo phrase is not cut off by the first question', async () => {
  const harness = await driveWholeLesson({ clickReview: false });
  await waitFor(
    () =>
      harness.utterances.some(
        (entry) => entry.text === REDO_PHRASE && entry.ended,
      ),
    'the review phrase to finish',
  );

  const before = harness.utterances.length;
  harness.document.getElementById('redo-button').click();
  await waitFor(
    () => harness.utterances.length >= before + 2,
    'the redo phrase and the first question',
  );

  const after = harness.utterances.slice(before);
  assert.equal(after[0].text, REDO_PHRASE, 'the redo phrase was replaced by the question');
  assert.equal(after[0].ended, true, 'the redo phrase did not finish');
  const question = after.find(
    (entry, index) => index > 0 && entry.text !== REDO_PHRASE,
  );
  assert.ok(question, 'the first redo question was never spoken');
  assert.equal(
    question.allPreviousEnded,
    true,
    'the first question was spoken before the redo phrase finished',
  );
});

test('the review speaks each right answer after the encouragement', async () => {
  const { flow, audio } = await openReviewFlow();
  assert.equal(audio.spoken.length, 1);
  assert.equal(audio.spoken[0].text, REDO_PHRASE);
  await flush();
  assert.equal(
    audio.spoken.length,
    1,
    'a review answer was spoken before the encouragement finished',
  );

  const expected = flow
    .getReview()
    .map((item) => item.speech)
    .filter((speech) => typeof speech === 'string' && speech.length > 0);
  assert.ok(expected.length > 0, 'the review has no right answer to speak');

  audio.spoken[0].finish();
  for (let index = 0; index < expected.length; index += 1) {
    await waitFor(
      () => audio.spoken.length >= index + 2,
      `review answer ${index + 1}`,
    );
    const entry = audio.spoken[index + 1];
    assert.equal(entry.text, expected[index], `review answer ${index + 1} text`);
    assert.equal(
      entry.startedAfterAllEnded,
      true,
      `review answer ${index + 1} started before the previous sound finished`,
    );
    entry.finish();
  }

  await flush();
  assert.equal(
    audio.spoken.length,
    expected.length + 1,
    'the review spoke more than its right answers',
  );
  assert.equal(
    audio.spoken.every((entry) => entry.ended),
    true,
    'a review answer was left unfinished',
  );
});

test('leaving the review stops its spoken answers', async () => {
  {
    const { flow, audio } = await openReviewFlow();
    audio.spoken[0].finish();
    await waitFor(() => audio.spoken.length >= 2, 'the first review answer');
    const before = audio.spoken.length;
    const current = audio.spoken[before - 1];
    flow.goHome();
    assert.equal(current.ended, true, 'home left the answer playing');
    assert.equal(current.status, 'cancelled', 'home did not stop the answer');
    await flush();
    await flush();
    assert.equal(
      audio.spoken.length,
      before,
      'home kept speaking the rest of the review answers',
    );
  }

  {
    const { flow, audio } = await openReviewFlow();
    audio.spoken[0].finish();
    await waitFor(() => audio.spoken.length >= 2, 'the first review answer');
    const before = audio.spoken.length;
    const expected = flow
      .getReview()
      .map((item) => item.speech)
      .filter((speech) => typeof speech === 'string' && speech.length > 0);
    assert.equal(flow.startAttempt(), true);
    await flush();
    await flush();
    const added = audio.spoken.slice(before);
    assert.equal(added.length, 1, 'redo kept speaking the old review answers');
    assert.equal(added[0].text, REDO_PHRASE);
    assert.equal(
      added.some((entry) => expected.includes(entry.text)),
      false,
      'an old review answer was spoken after redo',
    );
    added[0].finish();
  }
});

test('the letter-order question speaks its word without showing it', async () => {
  const harness = await reachQuiz();
  const orderQuestion = lesson.quiz.questions.find(
    (question) => question.type === 'order-letters',
  );
  assert.ok(orderQuestion, 'the lesson has no ordering question');
  const orderIndex = lesson.quiz.questions.indexOf(orderQuestion);

  for (let index = 0; index < orderIndex; index += 1) {
    const choices = harness.document
      .getElementById('quiz-choices')
      .querySelectorAll('.quiz-choice');
    assert.ok(choices.length > 0, `no choices before question ${index}`);
    const before = harness.utterances.length;
    choices[0].click();
    await waitFor(
      () => harness.utterances.length > before,
      `speech after question ${index}`,
    );
    if (index === orderIndex - 1) {
      const last = harness.utterances[harness.utterances.length - 1];
      assert.equal(
        last.text,
        orderQuestion.word.text,
        'the ordering question did not speak its word',
      );
    }
  }

  const quizScreen = harness.document.getElementById('quiz-screen');
  assert.equal(
    quizScreen.textContent.includes(orderQuestion.word.text),
    false,
    'the ordering question showed its word on screen',
  );
  assert.equal(
    harness.document
      .getElementById('quiz-picture')
      .querySelectorAll('.quiz-word').length,
    0,
    'the ordering question rendered a word label',
  );
});

test('a tapped picture choice speaks its own word', () => {
  const engine = createQuizEngine(lesson);
  const shown = engine.getQuestion();
  const source = lesson.quiz.questions.find((question) => question.id === shown.id);
  const picture = 'assets/words/shajara.svg';
  const choice = shown.choices.find((entry) => entry.picture === picture);
  assert.ok(choice, 'the tapped picture choice was not presented');
  const sourceChoice = source.choices.find((entry) => entry.picture === picture);
  assert.ok(sourceChoice, 'the tapped picture choice has no lesson data');

  assert.equal(typeof sourceChoice.text, 'string');
  assert.equal(choiceSpeech(shown, choice), sourceChoice.text);
  assert.notEqual(choiceSpeech(shown, choice), source.prompt.text);
});

test('every picture choice in a lesson quiz has its vowelled word', () => {
  const expected = new Map([
    ['assets/words/qamar.svg', 'قَمَر'],
    ['assets/words/shajara.svg', 'شَجَرَة'],
    ['assets/words/warda.svg', 'وَرْدَة'],
    ['assets/words/samaka.svg', 'سَمَكَة'],
    ['assets/words/kura.svg', 'كُرَة'],
    ['assets/words/bayt.svg', 'بَيْت'],
  ]);
  let pictureChoices = 0;
  for (const question of lesson.quiz.questions) {
    if (!Array.isArray(question.choices)) {
      continue;
    }
    for (const choice of question.choices) {
      if (typeof choice.picture !== 'string') {
        continue;
      }
      pictureChoices += 1;
      assert.equal(
        typeof choice.text,
        'string',
        `${question.id} ${choice.picture} has no spoken word`,
      );
      assert.match(
        choice.text,
        /[\u064b-\u0652\u0670]/,
        `${question.id} ${choice.picture} is not vowelled`,
      );
      if (expected.has(choice.picture)) {
        assert.equal(
          choice.text,
          expected.get(choice.picture),
          `${choice.picture} has the wrong spoken word`,
        );
      }
    }
  }
  assert.equal(pictureChoices, expected.size, 'unexpected number of picture choices');

  const assetExists = (path) => existsSync(resolve(docs, path));
  assert.deepEqual(
    validateLesson(lesson, { taughtLetters: ['م'], assetExists }),
    [],
  );

  const missing = JSON.parse(JSON.stringify(lesson));
  delete missing.quiz.questions[0].choices[0].text;
  const errors = validateLesson(missing, {
    taughtLetters: ['م'],
    assetExists: () => true,
  });
  assert.ok(
    errors.some((error) =>
      error.includes('lesson.quiz.questions[0].choices[0].text'),
    ),
    'a quiz picture choice without its text was accepted',
  );
});
