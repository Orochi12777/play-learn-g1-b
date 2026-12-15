import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createFakeDom } from '../support/fake-dom.mjs';
import { createLessonScreen } from '../../docs/engine/lesson-screen.js';
import { createLessonFlow } from '../../docs/engine/lesson-flow.js';
import {
  createProgressStore,
  PROGRESS_STORAGE_KEY,
  PROGRESS_VERSION,
} from '../../docs/engine/progress-store.js';
import { createRewardLedger } from '../../docs/engine/reward-ledger.js';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const docs = resolve(root, 'docs');
const DATA = JSON.parse(
  readFileSync(resolve(docs, 'data/lessons/u1-meem.json'), 'utf8'),
);
const CATALOGUE = JSON.parse(readFileSync(resolve(docs, 'data/items.json'), 'utf8'));
const QUESTIONS = DATA.quiz.questions;
const KEY = PROGRESS_STORAGE_KEY;
const LESSON = {
  subject: 'ar1',
  id: 'u1-meem',
  letter: 'م',
  sound: 'مَ',
  picture: 'assets/lessons/u1-meem.svg',
};
const STORED_KEY = 'ar1/u1-meem';

// Deliberately written out here, not imported: a changed activity order in the
// app must make this test fail rather than quietly move the expectation too.
const EXPECTED = ['listen-pick', 'trace', 'build-word', 'vowels-madd'];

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

function makeModules(log) {
  const modules = {};
  for (const name of EXPECTED) {
    modules[name] = {
      mount(container, data, api) {
        const document = container.ownerDocument;
        const element = document.createElement('div');
        element.className = `fake-${name}`;
        element.dataset.activity = name;
        element.setAttribute('data-activity', name);
        container.append(element);
        const entry = { name, data, api, root: element, destroyed: 0 };
        log.push(entry);
        return {
          destroy() {
            entry.destroyed += 1;
            if (element.parentNode) {
              element.remove();
            }
          },
        };
      },
    };
  }
  return modules;
}

function setupScreen({ onQuiz } = {}) {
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

  const audio = makeAudio();
  const log = [];
  const quiz = { count: 0 };
  const screenView = createLessonScreen({
    document,
    screen: screenEl,
    activityHost,
    actionsHost,
    pictureHost,
    audio,
    modules: makeModules(log),
    random: () => 0,
    onQuiz: () => {
      quiz.count += 1;
      if (typeof onQuiz === 'function') {
        onQuiz();
      }
    },
  });
  return {
    document,
    screenEl,
    activityHost,
    pictureHost,
    actionsHost,
    audio,
    log,
    quiz,
    screenView,
  };
}

function latest(log, name) {
  return log.filter((entry) => entry.name === name).at(-1) || null;
}

function runActivities(harness) {
  for (let index = 0; index < EXPECTED.length; index += 1) {
    const name = EXPECTED[index];
    const entry = latest(harness.log, name);
    assert.ok(entry, `activity ${name} was never mounted`);
    assert.equal(harness.screenEl.dataset.step, name);
    entry.api.onDone();
    if (index < EXPECTED.length - 1) {
      const next = harness.actionsHost.querySelector('#next-activity-button');
      assert.ok(next, `next button missing after ${name}`);
      next.click();
    }
  }
  assert.equal(harness.screenEl.dataset.step, 'quiz-ready');
}

function validState(overrides = {}) {
  return {
    version: PROGRESS_VERSION,
    starsEarned: 0,
    starsSpent: 0,
    completedLessons: [],
    stickers: [],
    unlockedItems: [],
    unitStickers: [],
    worn: { accessory: null, outfit: null },
    ...overrides,
  };
}

function makeStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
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
    raw(key) {
      return data.has(key) ? data.get(key) : null;
    },
  };
}

function makeFlowHarness(initial = {}) {
  const storage = makeStorage(
    initial && Object.keys(initial).length
      ? { [KEY]: JSON.stringify(validState(initial)) }
      : {},
  );
  const store = createProgressStore({ storage });
  const ledger = createRewardLedger({ store, items: CATALOGUE });
  const audio = makeAudio();
  const flow = createLessonFlow({
    lessons: [LESSON],
    store,
    ledger,
    audio,
    loadLesson: async () => DATA,
  });
  return { storage, store, ledger, audio, flow };
}

function answerFor(shown, source, correct = true) {
  if (shown.choices) {
    const wanted = source.choices.find((choice) => choice.correct === correct);
    assert.ok(wanted, `source ${source.id} has no ${correct ? 'correct' : 'wrong'} choice`);
    const index = shown.choices.findIndex((choice) =>
      wanted.letter !== undefined
        ? choice.letter === wanted.letter
        : choice.picture === wanted.picture,
    );
    assert.notEqual(index, -1, `choice for ${source.id} was not presented`);
    return { questionId: shown.id, attempt: shown.attempt, choice: index };
  }
  const labels = source.letters
    ? source.letters.slice()
    : source.words.map((word) => word.text);
  let order = labels;
  if (!correct) {
    order = labels.slice().reverse();
    if (JSON.stringify(order) === JSON.stringify(labels)) {
      order = labels.slice(1).concat(labels[0]);
    }
  }
  return { questionId: shown.id, attempt: shown.attempt, order };
}

function playRun(flow, wrongId = null) {
  let guard = 0;
  while (flow.getState().screen === 'quiz') {
    const shown = flow.getQuestion();
    assert.ok(shown, 'an active run must have a question');
    const source = QUESTIONS.find((question) => question.id === shown.id);
    assert.ok(source, `unknown question ${shown.id}`);
    flow.answer(answerFor(shown, source, shown.id !== wrongId));
    guard += 1;
    assert.ok(guard <= QUESTIONS.length + 1, 'the run did not end');
  }
}

test('the four activities run in order and the quiz button appears only after the fourth', () => {
  const harness = setupScreen();
  assert.equal(harness.screenView.open(DATA), true);
  assert.equal(harness.pictureHost.hidden, true);

  for (let index = 0; index < EXPECTED.length; index += 1) {
    const name = EXPECTED[index];
    assert.equal(harness.screenEl.dataset.step, name);
    assert.equal(harness.activityHost.children.length, 1);
    assert.equal(harness.activityHost.children[0].dataset.activity, name);
    assert.equal(harness.actionsHost.querySelector('#next-activity-button'), null);
    assert.equal(harness.actionsHost.querySelector('#quiz-button'), null);

    latest(harness.log, name).api.onDone();

    if (index < EXPECTED.length - 1) {
      const next = harness.actionsHost.querySelector('#next-activity-button');
      assert.ok(next, `next button missing after ${name}`);
      assert.equal(harness.actionsHost.querySelector('#quiz-button'), null);
      next.click();
    } else {
      assert.equal(harness.screenEl.dataset.step, 'quiz-ready');
      assert.equal(harness.actionsHost.querySelector('#next-activity-button'), null);
      const quiz = harness.actionsHost.querySelector('#quiz-button');
      assert.ok(quiz, 'the quiz button must appear after the fourth activity');
      quiz.click();
      assert.equal(harness.quiz.count, 1);
    }
  }
});

test('the next-activity button appears only after the activity is done', () => {
  const harness = setupScreen();
  harness.screenView.open(DATA);

  assert.equal(harness.actionsHost.querySelector('#next-activity-button'), null);
  assert.equal(harness.actionsHost.children.length, 0);

  latest(harness.log, 'listen-pick').api.onDone();
  const next = harness.actionsHost.querySelector('#next-activity-button');
  assert.ok(next, 'the next button must appear once the activity reports done');
  assert.equal(harness.actionsHost.querySelectorAll('#next-activity-button').length, 1);
  assert.ok(next.classList.contains('touch-target'));
  assert.ok(next.querySelector('img'), 'the next button must be a picture button');
  assert.equal(harness.activityHost.children[0].dataset.activity, 'listen-pick');

  const before = harness.audio.events.length;
  next.click();
  assert.ok(
    harness.audio.events
      .slice(before)
      .some((event) => event.type === 'speak'),
    'the next button must speak through the audio module',
  );
  assert.equal(harness.screenEl.dataset.step, 'trace');
  assert.equal(harness.activityHost.children[0].dataset.activity, 'trace');
  assert.equal(harness.actionsHost.querySelector('#next-activity-button'), null);
});

test('leaving a lesson destroys the shown activity', () => {
  const harness = setupScreen();
  harness.screenView.open(DATA);
  const first = latest(harness.log, 'listen-pick');
  const rootElement = first.root;
  assert.equal(harness.activityHost.children.length, 1);

  harness.screenView.close();

  assert.equal(first.destroyed, 1, 'the mounted activity must be destroyed');
  assert.equal(rootElement.parentNode, null);
  assert.equal(harness.activityHost.children.length, 0);
  assert.equal(harness.actionsHost.children.length, 0);
  assert.equal(harness.screenEl.dataset.step, undefined);
  assert.equal(harness.pictureHost.hidden, false);

  first.api.onDone();
  assert.equal(harness.activityHost.children.length, 0);
  assert.equal(harness.actionsHost.children.length, 0);
  assert.equal(harness.quiz.count, 0);
});

test('a completed lesson runs its activities again and gives no second star', async () => {
  const { flow, store, ledger } = makeFlowHarness();
  let harness;
  harness = setupScreen({
    onQuiz: () => {
      if (flow.startQuiz()) {
        harness.screenView.close();
      }
    },
  });

  await flow.openLesson(LESSON);
  assert.equal(flow.getState().screen, 'lesson');
  assert.equal(harness.screenView.open(DATA), true);
  runActivities(harness);
  harness.actionsHost.querySelector('#quiz-button').click();
  assert.equal(flow.getState().screen, 'quiz');
  playRun(flow);
  assert.equal(flow.getState().screen, 'reward');
  assert.equal(ledger.balance(), 1);

  flow.goHome();
  const reopenedFrom = harness.log.length;
  await flow.openLesson(LESSON);
  assert.equal(harness.screenView.open(DATA), true);
  assert.ok(harness.log.length > reopenedFrom, 'the activities must mount again');
  assert.equal(harness.activityHost.children.length, 1);
  assert.equal(harness.activityHost.children[0].dataset.activity, 'listen-pick');
  assert.equal(harness.screenEl.dataset.step, 'listen-pick');
  runActivities(harness);
  harness.actionsHost.querySelector('#quiz-button').click();
  playRun(flow);

  assert.equal(flow.getState().screen, 'home');
  assert.equal(flow.getReward(), null);
  assert.equal(ledger.balance(), 1, 'passing again must not earn a second star');
  assert.deepEqual(store.getState().completedLessons, [STORED_KEY]);
  assert.deepEqual(store.getState().stickers, [`sticker-${STORED_KEY}`]);
});

test('the review after a mistake leads to the whole quiz again', async () => {
  const { flow, store, ledger } = makeFlowHarness();
  let harness;
  harness = setupScreen({
    onQuiz: () => {
      if (flow.startQuiz()) {
        harness.screenView.close();
      }
    },
  });

  await flow.openLesson(LESSON);
  harness.screenView.open(DATA);
  runActivities(harness);
  harness.actionsHost.querySelector('#quiz-button').click();
  assert.equal(flow.getState().screen, 'quiz');

  playRun(flow, QUESTIONS[0].id);
  assert.equal(flow.getState().screen, 'review');
  const review = flow.getReview();
  assert.equal(review.length, 1);
  assert.equal(review[0].id, QUESTIONS[0].id);
  assert.equal(ledger.balance(), 0);
  assert.deepEqual(store.getState().completedLessons, []);

  assert.equal(flow.startAttempt(), true);
  const again = flow.getQuestion();
  assert.equal(flow.getState().screen, 'quiz');
  assert.equal(again.id, QUESTIONS[0].id);
  assert.equal(again.count, QUESTIONS.length, 'the whole quiz must start again');
});
