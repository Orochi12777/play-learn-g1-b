import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { lessonKey } from '../../docs/engine/lesson-key.js';
import {
  createProgressStore,
  PROGRESS_STORAGE_KEY,
  PROGRESS_VERSION,
} from '../../docs/engine/progress-store.js';
import { createRewardLedger } from '../../docs/engine/reward-ledger.js';
import {
  createLessonFlow,
  REDO_PHRASE,
} from '../../docs/engine/lesson-flow.js';
import { lessonDataPath, loadLessonData } from '../../docs/engine/lesson-data.js';
import { createQuizEngine } from '../../docs/engine/quiz-engine.js';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const docs = resolve(root, 'docs');
const fixture = JSON.parse(
  readFileSync(resolve(here, '../fixtures/lesson-meem.json'), 'utf8'),
);
const questions = fixture.quiz.questions;
const catalogue = JSON.parse(readFileSync(resolve(docs, 'data/items.json'), 'utf8'));
const KEY = PROGRESS_STORAGE_KEY;

const LESSONS = [
  {
    subject: 'ar1',
    id: 'u1-meem',
    letter: 'م',
    sound: 'مَ',
    picture: 'assets/lessons/u1-meem.svg',
  },
  {
    subject: 'ar1',
    id: 'u1-baa',
    letter: 'ب',
    sound: 'بَ',
    picture: 'assets/lessons/u1-baa.svg',
  },
  {
    subject: 'ar1',
    id: 'u1-laam',
    letter: 'ل',
    sound: 'لَ',
    picture: 'assets/lessons/u1-laam.svg',
  },
];

const itemIds = [
  ...catalogue.accessories.map((item) => item.id),
  ...catalogue.outfits.map((item) => item.id),
];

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
    failWrites: false,
    getItem(key) {
      return data.has(key) ? data.get(key) : null;
    },
    setItem(key, value) {
      if (this.failWrites && key === KEY) {
        throw new Error('full');
      }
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

function makeAudio() {
  const calls = [];
  return {
    calls,
    cancel() {
      calls.push(['cancel']);
    },
    speak(input) {
      calls.push(['speak', input]);
      return Promise.resolve();
    },
  };
}

function makeHarness({
  initial,
  loader,
  items = catalogue,
  failWrites = false,
  random,
  lessons = LESSONS,
} = {}) {
  const storage = makeStorage(
    initial ? { [KEY]: JSON.stringify(validState(initial)) } : {},
  );
  storage.failWrites = failWrites;
  const store = createProgressStore({ storage });
  const ledger = createRewardLedger({ store, items, random });
  const audio = makeAudio();
  const flow = createLessonFlow({
    lessons,
    store,
    ledger,
    audio,
    loadLesson: loader || (async () => fixture),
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

async function startFirstLesson(flow) {
  const opened = await flow.openLesson(LESSONS[0]);
  assert.equal(opened.quizAvailable, true);
  assert.equal(flow.startQuiz(), true);
  assert.equal(flow.getState().screen, 'quiz');
}

function playRun(flow, wrongIds = new Set()) {
  const results = [];
  let guard = 0;
  while (flow.getState().screen === 'quiz') {
    const shown = flow.getQuestion();
    assert.ok(shown, 'an active run must have a question');
    const source = questions.find((question) => question.id === shown.id);
    assert.ok(source, `unknown question ${shown.id}`);
    results.push(flow.answer(answerFor(shown, source, !wrongIds.has(shown.id))));
    guard += 1;
    assert.ok(guard <= questions.length + 1, 'the run did not end');
  }
  return results;
}

test('a lesson without valid data has no quiz button and no broken screen', async () => {
  for (const loader of [
    async () => null,
    async () => {
      throw new Error('offline');
    },
    async () => ({ quiz: { questions: [] } }),
  ]) {
    const { flow } = makeHarness({ loader });
    const opened = await flow.openLesson(LESSONS[1]);
    assert.equal(opened.quizAvailable, false);
    assert.equal(flow.quizAvailable(), false);
    assert.equal(flow.startQuiz(), false);
    assert.equal(flow.getQuestion(), null);
    assert.equal(flow.getState().screen, 'lesson');
  }
});

test('a valid lesson data file gives the lesson a quiz button', async () => {
  const { flow } = makeHarness();
  await startFirstLesson(flow);
  const shown = flow.getQuestion();
  assert.equal(shown.id, questions[0].id);
  assert.equal(shown.attempt, 1);
});

test('lesson data comes from docs/data/lessons/<id>.json and invalid data is refused', async () => {
  assert.equal(lessonDataPath('u1-meem'), '../data/lessons/u1-meem.json');
  assert.equal(lessonDataPath('../secret'), null);
  assert.equal(lessonDataPath('UPPER'), null);

  const urls = [];
  const data = await loadLessonData(
    { id: 'fixture-u1-meem' },
    {
      taughtLetters: ['م'],
      fetchImpl: async (url) => {
        urls.push(String(url));
        return { ok: true, json: async () => fixture };
      },
    },
  );
  assert.equal(urls.length, 1);
  assert.match(urls[0], /\/data\/lessons\/fixture-u1-meem\.json$/);
  assert.equal(data.id, fixture.id);

  for (const fetchImpl of [
    async () => ({ ok: false, json: async () => fixture }),
    async () => ({ ok: true, json: async () => ({ nope: true }) }),
    async () => {
      throw new Error('network');
    },
  ]) {
    assert.equal(
      await loadLessonData({ id: 'fixture-u1-meem' }, { fetchImpl, taughtLetters: ['م'] }),
      null,
    );
  }
});

test('flow keeps the right answers hidden until the last question', async () => {
  const { flow } = makeHarness();
  await startFirstLesson(flow);
  const wrongId = questions[0].id;

  for (let position = 0; position < questions.length; position += 1) {
    assert.equal(flow.getReview(), null, `review appeared before question ${position}`);
    const shown = flow.getQuestion();
    const source = questions.find((question) => question.id === shown.id);
    const result = flow.answer(answerFor(shown, source, shown.id !== wrongId));
    if (position < questions.length - 1) {
      assert.equal(result.accepted, true);
      assert.equal(flow.getReview(), null);
      assert.equal(flow.getState().screen, 'quiz');
    }
  }

  assert.equal(flow.getState().screen, 'review');
  assert.deepEqual(flow.getReview().map((item) => item.id), [wrongId]);
});

test('review shows each right answer, speaks it again, and uses the one approved phrase', async () => {
  const { flow, audio } = makeHarness();
  await startFirstLesson(flow);
  playRun(flow, new Set([questions[2].id]));

  assert.equal(flow.getState().screen, 'review');
  assert.equal(REDO_PHRASE, 'هيا نحاول مرة أخرى');
  assert.equal(flow.getReviewPhrase(), REDO_PHRASE);
  assert.ok(audio.calls.some((call) => call[0] === 'speak' && call[1] === REDO_PHRASE));

  const [item] = flow.getReview();
  assert.equal(item.id, questions[2].id);
  assert.equal(item.answer.letter, 'م');
  assert.ok(item.answerPicture);
  assert.ok(item.speech.length > 0);

  const before = audio.calls.length;
  assert.equal(flow.speakReview(item.id), true);
  assert.deepEqual(audio.calls.slice(before), [
    ['cancel'],
    ['speak', item.speech],
  ]);
});

test('starting the redo keeps the same engine and ignores a late tap from the old run', async () => {
  const { flow } = makeHarness();
  await startFirstLesson(flow);
  const first = flow.getQuestion();
  const stale = answerFor(first, questions[0], true);
  playRun(flow, new Set([questions[1].id]));

  const oldState = flow.getState();
  assert.equal(oldState.screen, 'review');
  assert.equal(flow.startAttempt(), true);
  assert.equal(flow.getState().screen, 'quiz');
  assert.equal(flow.getQuestion().attempt, first.attempt + 1);
  assert.equal(flow.getQuestion().id, questions[0].id);

  const beforeLate = flow.getState().question;
  const late = { ...stale, questionId: flow.getQuestion().id };
  assert.deepEqual(flow.answer(late), { accepted: false, reason: 'wrong-attempt' });
  assert.equal(flow.getState().question.id, beforeLate.id);
  assert.equal(flow.getState().question.index, 0);
  assert.equal(flow.startAttempt(), false);
});

test('the default whole-quiz redo replays every question from the engine setting', async () => {
  const { flow } = makeHarness();
  await startFirstLesson(flow);
  playRun(flow, new Set([questions[0].id]));
  assert.equal(flow.getState().screen, 'review');
  assert.equal(questions.length, 5);

  assert.equal(flow.startAttempt(), true);
  assert.equal(flow.getQuestion().count, 5);
  assert.equal(flow.getQuestion().id, questions[0].id);
});

test('no star is awarded on a 99% run', async () => {
  const { flow, ledger, store } = makeHarness();
  await startFirstLesson(flow);
  const results = playRun(flow, new Set([questions[3].id]));

  assert.equal(results.at(-1).allCorrect, false);
  assert.equal(flow.getState().screen, 'review');
  assert.equal(ledger.balance(), 0);
  assert.deepEqual(store.getState().completedLessons, []);
  assert.deepEqual(store.getState().stickers, []);
  assert.equal(flow.getReward(), null);
});

test('a first pass shows the reward, advances home, and keeps locked lessons absent', async () => {
  const { flow, ledger } = makeHarness();
  await startFirstLesson(flow);
  const results = playRun(flow);

  assert.deepEqual(results.at(-1), { allCorrect: true });
  assert.equal(flow.getState().screen, 'reward');
  const reward = flow.getReward();
  assert.equal(reward.kind, 'quiz');
  assert.equal(reward.star, 1);
  assert.equal(reward.sticker, 'sticker-ar1/u1-meem');
  assert.equal(reward.happyPicture, 'assets/happy.svg');
  assert.equal(ledger.balance(), 1);

  const home = flow.goHome();
  assert.equal(home.nextLesson.id, 'u1-baa');
  assert.deepEqual(home.completed.map((lesson) => lesson.id), ['u1-meem']);
  const shownIds = [home.nextLesson, ...home.completed].map((lesson) => lesson.id);
  for (const locked of home.locked) {
    assert.equal(shownIds.includes(locked.id), false, `locked lesson was shown: ${locked.id}`);
  }
  assert.equal(shownIds.includes('u1-laam'), false);
});

test('home screen next lesson advances and locked lessons stay absent', async () => {
  const { flow, ledger } = makeHarness();
  const key = lessonKey('ar1', 'u1-meem');
  assert.deepEqual(ledger.completeQuiz(key, { allCorrect: true }), { starAwarded: true });

  const home = flow.getHome();
  assert.equal(home.nextLesson.id, 'u1-baa');
  assert.deepEqual(home.completed.map((lesson) => lesson.id), ['u1-meem']);
  const shown = [home.nextLesson, ...home.completed];
  assert.equal(shown.some((lesson) => lesson.id === 'u1-laam'), false);
  assert.equal(shown.some((lesson) => lesson.id === 'u1-daal'), false);
});

test('saved state after a completed quiz contains only subject keys, never a bare lesson id', async () => {
  const { flow, storage } = makeHarness();
  await startFirstLesson(flow);
  playRun(flow);

  const saved = JSON.parse(storage.raw(KEY));
  const key = lessonKey('ar1', 'u1-meem');
  assert.deepEqual(saved.completedLessons, [key]);
  assert.deepEqual(saved.stickers, [`sticker-${key}`]);
  for (const entry of saved.completedLessons) {
    assert.ok(entry.includes('/'), `bare completed id was stored: ${entry}`);
    assert.notEqual(entry, 'u1-meem');
  }
  for (const entry of saved.stickers) {
    assert.ok(entry.startsWith('sticker-ar1/'));
    assert.notEqual(entry, 'sticker-u1-meem');
  }
});

test('passing again gives nothing', async () => {
  const { flow, ledger, audio } = makeHarness();
  await startFirstLesson(flow);
  playRun(flow);
  assert.equal(flow.getState().screen, 'reward');
  flow.goHome();

  await startFirstLesson(flow);
  const results = playRun(flow);
  assert.deepEqual(results.at(-1), { allCorrect: true });
  assert.equal(flow.getState().screen, 'home');
  assert.equal(flow.getReward(), null);
  assert.equal(ledger.balance(), 1);
  assert.equal(audio.calls.some((call) => call[0] === 'speak' && call[1] === 'assets/happy.svg'), false);
});

test('a failed save shows no reward at all', async () => {
  const { flow, ledger, store, storage } = makeHarness({ failWrites: true });
  await startFirstLesson(flow);
  const results = playRun(flow);

  assert.deepEqual(results.at(-1), { allCorrect: true });
  assert.equal(flow.getState().screen, 'home');
  assert.equal(flow.getReward(), null);
  assert.equal(ledger.balance(), 0);
  assert.deepEqual(store.getState().completedLessons, []);
  assert.deepEqual(store.getState().stickers, []);
  assert.equal(storage.raw(KEY), null);
});

test('leaving the quiz half way saves nothing and loses no existing progress', async () => {
  const initial = {
    starsEarned: 1,
    completedLessons: [lessonKey('ar1', 'u1-baa')],
    stickers: ['sticker-ar1/u1-baa'],
  };
  const { flow, store, storage } = makeHarness({ initial });
  const before = storage.raw(KEY);
  await startFirstLesson(flow);
  const shown = flow.getQuestion();
  const source = questions.find((question) => question.id === shown.id);
  flow.answer(answerFor(shown, source, true));
  assert.equal(flow.getState().screen, 'quiz');

  flow.goHome();
  assert.equal(storage.raw(KEY), before);
  assert.deepEqual(store.getState().completedLessons, [lessonKey('ar1', 'u1-baa')]);
  assert.equal(store.getState().starsEarned, 1);
});

test('leaving review saves nothing and loses no existing progress', async () => {
  const initial = {
    starsEarned: 2,
    completedLessons: [lessonKey('ar1', 'u1-meem')],
    stickers: ['sticker-ar1/u1-meem'],
  };
  const { flow, store, storage } = makeHarness({ initial });
  const before = storage.raw(KEY);
  await startFirstLesson(flow);
  playRun(flow, new Set([questions[1].id]));
  assert.equal(flow.getState().screen, 'review');

  flow.goHome();
  assert.equal(storage.raw(KEY), before);
  assert.deepEqual(store.getState().completedLessons, [lessonKey('ar1', 'u1-meem')]);
  assert.equal(store.getState().starsEarned, 2);
});

test('gift button appears only while the balance is above zero', () => {
  const empty = makeHarness();
  assert.equal(empty.flow.canGift(), false);
  assert.deepEqual(empty.flow.gift(), { ok: false, reason: 'no-balance' });

  const rich = makeHarness({ initial: { starsEarned: 1 } });
  assert.equal(rich.flow.canGift(), true);
});

test('one gift tap spends one star and shows exactly one owned item', () => {
  const { flow, store, ledger } = makeHarness({
    initial: { starsEarned: 1 },
    random: () => 0,
  });
  assert.equal(flow.getReward(), null);

  const result = flow.gift();
  assert.equal(result.ok, true);
  assert.equal(result.item.id, itemIds[0]);

  const reward = flow.getReward();
  assert.equal(reward.kind, 'gift');
  assert.equal(reward.item.id, itemIds[0]);
  assert.equal(reward.picture, `assets/items/${itemIds[0]}.svg`);
  assert.equal(ledger.balance(), 0);
  assert.equal(store.getState().starsSpent, 1);
  assert.deepEqual(store.getState().unlockedItems, [itemIds[0]]);
  assert.equal(flow.canGift(), false);
  assert.equal(flow.gift().ok, false);
});

test('rapid gift taps spend only one star', () => {
  const { flow, store } = makeHarness({
    initial: { starsEarned: 2 },
    random: () => 0,
  });

  const first = flow.gift();
  const second = flow.gift();
  assert.equal(first.ok, true);
  assert.equal(second.ok, false);
  assert.equal(second.reason, 'busy');
  assert.equal(store.getState().starsSpent, 1);
  assert.equal(store.getState().unlockedItems.length, 1);

  flow.goHome();
  assert.equal(flow.canGift(), true);
  assert.equal(flow.gift().ok, true);
  assert.equal(store.getState().starsSpent, 2);
  assert.equal(store.getState().unlockedItems.length, 2);
});

test('unspent stars stay and locked items are never put in the page', () => {
  const { flow, store } = makeHarness({
    initial: { starsEarned: 3 },
    random: () => 0,
  });
  const html = readFileSync(resolve(docs, 'index.html'), 'utf8');
  assert.doesNotMatch(html, /assets\/items\//);

  assert.equal(flow.gift().ok, true);
  flow.goHome();
  assert.equal(flow.getReward(), null);
  assert.equal(flow.canGift(), true);
  assert.equal(store.getState().starsEarned, 3);
  assert.equal(store.getState().starsSpent, 1);
  assert.equal(store.getState().unlockedItems.length, 1);
});

test('every catalogued item has its own square SVG picture', () => {
  // Real art (owner's pack) replaced the 120x120 placeholders; the art interface allows any SQUARE viewBox.
  assert.equal(new Set(itemIds).size, 15);
  for (const id of itemIds) {
    const path = resolve(docs, 'assets/items', `${id}.svg`);
    assert.ok(existsSync(path), `missing item picture: ${id}`);
    const svg = readFileSync(path, 'utf8');
    assert.match(svg, /<svg\b/);
    const box = svg.match(/<svg\b[^>]*\bviewBox="([^"]+)"/);
    assert.ok(box, `no viewBox: ${id}`);
    const [, , w, h] = box[1].trim().split(/[\s,]+/).map(Number);
    assert.ok(w > 0 && w === h, `viewBox not square: ${id} (${box[1]})`);
  }
});

test('a letter card is never a question picture', async () => {
  const bad = { ...questions[0], id: 'bad-letter-card', picture: 'assets/lessons/u1-meem.svg' };
  const badEngine = createQuizEngine({ quiz: { questions: [bad] } });
  assert.equal(badEngine.getState().status, 'invalid');
  assert.equal(badEngine.getQuestion(), null);

  const badFlow = makeHarness({ loader: async () => ({ quiz: { questions: [bad] } }) });
  const opened = await badFlow.flow.openLesson(LESSONS[0]);
  assert.equal(opened.quizAvailable, false);
  assert.equal(badFlow.flow.startQuiz(), false);

  const { flow } = makeHarness();
  await startFirstLesson(flow);
  for (const source of questions) {
    const shown = flow.getQuestion();
    assert.ok(shown);
    if (shown.picture) {
      assert.equal(
        shown.picture.startsWith('assets/lessons/'),
        false,
        `${source.type} used a letter card as its question picture`,
      );
    }
    flow.answer(answerFor(shown, source, true));
  }
});
