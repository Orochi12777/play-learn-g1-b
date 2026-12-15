import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FakeDocument } from '../support/fake-dom.mjs';
import { createLessonScreen } from '../../docs/engine/lesson-screen.js';
import { createLessonFlow } from '../../docs/engine/lesson-flow.js';
import { createPrepScreen } from '../../docs/engine/prep-screen.js';
import { createRewardLedger } from '../../docs/engine/reward-ledger.js';
import { lessonKey } from '../../docs/engine/lesson-key.js';
import {
  createProgressStore,
  PROGRESS_STORAGE_KEY,
  PROGRESS_VERSION,
} from '../../docs/engine/progress-store.js';
import {
  createResumeStore,
  RESUME_STORAGE_KEY,
  RESUME_VERSION,
} from '../../docs/engine/resume-store.js';

const here = dirname(fileURLToPath(import.meta.url));
const docs = resolve(here, '../..', 'docs');
const readDocs = (relativePath) => readFileSync(resolve(docs, relativePath), 'utf8');
const DATA = JSON.parse(readDocs('data/lessons/u1-meem.json'));
const QUESTIONS = DATA.quiz.questions;
const CATALOGUE = JSON.parse(readDocs('data/items.json'));
const PREP = JSON.parse(readDocs('data/prep.json'));
const LESSON = {
  subject: 'ar1',
  id: 'u1-meem',
  letter: 'م',
  sound: 'مَ',
  picture: 'assets/lessons/u1-meem.svg',
};
const KEY = lessonKey('ar1', 'u1-meem');
const ORDER = ['listen-pick', 'trace', 'build-word', 'vowels-madd'];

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

function validState(overrides = {}) {
  return {
    version: PROGRESS_VERSION,
    starsEarned: 0,
    starsSpent: 0,
    completedLessons: [],
    stickers: [],
    unlockedItems: [],
    prepDone: [],
    unitStickers: [],
    worn: { accessory: null, outfit: null },
    ...overrides,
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

function makeModules(log) {
  const modules = {};
  for (const name of ORDER) {
    modules[name] = {
      mount(container, data, api) {
        const document = container.ownerDocument;
        const element = document.createElement('div');
        element.className = `fake-${name}`;
        element.dataset.activity = name;
        container.append(element);
        const entry = { name, data, api, root: element, destroyed: 0 };
        log.push(entry);
        return {
          destroy() {
            entry.destroyed += 1;
            element.remove();
          },
        };
      },
    };
  }
  return modules;
}

function setupLessonScreen() {
  const document = new FakeDocument();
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
  const log = [];
  const view = createLessonScreen({
    document,
    screen: screenEl,
    activityHost,
    actionsHost,
    pictureHost,
    audio: makeAudio(),
    modules: makeModules(log),
    random: () => 0,
  });
  return { document, screenEl, activityHost, actionsHost, log, view };
}

function latest(log, name) {
  return log.filter((entry) => entry.name === name).at(-1) || null;
}

function rememberProgress(resumeStore) {
  return (progress) => {
    resumeStore.setLesson(KEY, {
      activityIndex: progress.completed,
      quiz: null,
    });
  };
}

function makeFlow(storage, resumeStore) {
  const store = createProgressStore({ storage });
  const ledger = createRewardLedger({ store, items: CATALOGUE });
  const audio = makeAudio();
  const flow = createLessonFlow({
    lessons: [LESSON],
    store,
    ledger,
    audio,
    resumeStore,
    loadLesson: async () => DATA,
  });
  return { store, ledger, audio, flow };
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

function playFrom(flow, wrongIds = new Set()) {
  let guard = 0;
  while (flow.getState().screen === 'quiz') {
    const shown = flow.getQuestion();
    assert.ok(shown, 'an active run must have a question');
    const source = QUESTIONS.find((question) => question.id === shown.id);
    assert.ok(source, `unknown question ${shown.id}`);
    flow.answer(answerFor(shown, source, !wrongIds.has(shown.id)));
    guard += 1;
    assert.ok(guard <= QUESTIONS.length + 1, 'the run did not end');
  }
}

function playGame() {
  return PREP.groups.find((group) => group.id === 'play').games[0];
}

function clickCorrect(harness, round) {
  const root = harness.activityHost.querySelector('.activity-listen-pick');
  assert.ok(root, 'the listen-pick activity is not mounted');
  const correctPicture = round.choices.find((choice) => choice.correct).picture;
  const choice = root
    .querySelectorAll('.activity-listen-pick-choice')
    .find((button) => {
      const image = button.querySelector('img');
      return image && image.src === correctPicture;
    });
  assert.ok(choice, `no choice button for ${correctPicture}`);
  choice.click();
}

function choicePictures(harness) {
  const root = harness.activityHost.querySelector('.activity-listen-pick');
  assert.ok(root, 'the listen-pick activity is not mounted');
  return root
    .querySelectorAll('.activity-listen-pick-choice')
    .map((button) => button.querySelector('img').src)
    .sort();
}

function roundPictures(round) {
  return round.choices.map((choice) => choice.picture).sort();
}

function makePrepHarness(storage, data = PREP) {
  const document = new FakeDocument();
  const screen = document.createElement('section');
  screen.id = 'prep-screen';
  screen.hidden = true;
  const groups = document.createElement('div');
  const groupPlay = document.createElement('button');
  groupPlay.id = 'prep-group-play';
  const groupStories = document.createElement('button');
  groupStories.id = 'prep-group-stories';
  groups.append(groupPlay, groupStories);
  const gamesHost = document.createElement('div');
  gamesHost.id = 'prep-games';
  const homeButton = document.createElement('button');
  homeButton.id = 'prep-home-button';
  screen.append(groups, gamesHost, homeButton);
  document.body.append(screen);

  const gameScreen = document.createElement('section');
  gameScreen.id = 'prep-game-screen';
  gameScreen.hidden = true;
  const activityHost = document.createElement('div');
  activityHost.id = 'prep-game-activity';
  const nextButton = document.createElement('button');
  nextButton.id = 'prep-next-button';
  nextButton.hidden = true;
  gameScreen.append(activityHost, nextButton);
  document.body.append(gameScreen);

  const store = createProgressStore({ storage });
  const resumeStore = createResumeStore({ storage });
  const audio = makeAudio();
  const showScreen = (name) => {
    screen.hidden = name !== 'prep';
    gameScreen.hidden = name !== 'prepGame';
  };
  const prep = createPrepScreen({
    document,
    screen,
    groupButtons: { play: groupPlay, stories: groupStories },
    gamesHost,
    homeButton,
    gameScreen,
    activityHost,
    nextButton,
    store,
    audio,
    data,
    resumeStore,
    showScreen,
  });
  return {
    document,
    screen,
    gameScreen,
    gamesHost,
    activityHost,
    nextButton,
    store,
    resumeStore,
    audio,
    prep,
  };
}

function openFirstGame(harness) {
  harness.prep.open();
  const button = harness.gamesHost
    .querySelectorAll('.prep-game-button')
    .find((entry) => entry.dataset.gameId === playGame().id);
  assert.ok(button, 'the first play game button is missing');
  button.click();
}

test('resume: a restarted lesson continues at the activity where the child stopped', async () => {
  const storage = makeStorage();
  const resumeStore = createResumeStore({ storage });
  const first = setupLessonScreen();
  assert.equal(first.view.open(DATA, { startIndex: 0, onProgress: rememberProgress(resumeStore) }), true);
  assert.equal(first.screenEl.dataset.step, 'listen-pick');

  latest(first.log, 'listen-pick').api.onDone();
  assert.equal(first.screenEl.dataset.step, 'listen-pick');
  assert.equal(latest(first.log, 'listen-pick') !== null, true);
  assert.deepEqual(resumeStore.getLesson(KEY), { activityIndex: 1, quiz: null });

  const second = setupLessonScreen();
  const point = createResumeStore({ storage }).getLesson(KEY);
  assert.equal(second.view.open(DATA, {
    startIndex: point.activityIndex,
    onProgress: rememberProgress(resumeStore),
  }), true);
  assert.equal(second.screenEl.dataset.step, 'trace');
  assert.ok(latest(second.log, 'trace'), 'the trace activity was not mounted');
  assert.equal(latest(second.log, 'listen-pick'), null, 'a finished activity was shown again');

  // Every activity done but the quiz not tapped: reopen at quiz-ready, no repeat.
  resumeStore.setLesson(KEY, { activityIndex: DATA.activities.length, quiz: null });
  const quizReady = makeFlow(storage, createResumeStore({ storage }));
  const quizReadyOpened = await quizReady.flow.openLesson(LESSON);
  assert.equal(quizReadyOpened.activityIndex, DATA.activities.length);
  assert.equal(quizReadyOpened.quizResumed, false);
  const readyScreen = setupLessonScreen();
  assert.equal(readyScreen.view.open(DATA, {
    startIndex: quizReadyOpened.activityIndex,
    onProgress: rememberProgress(resumeStore),
  }), true);
  assert.equal(readyScreen.screenEl.dataset.step, 'quiz-ready');
  assert.equal(readyScreen.log.length, 0, 'an activity was shown again before the quiz');
});

test('resume: the quiz continues at the question where the child stopped, keeping answers and mistakes', async () => {
  const storage = makeStorage();
  const resumeStore = createResumeStore({ storage });
  const first = makeFlow(storage, resumeStore);
  await first.flow.openLesson(LESSON);
  assert.equal(first.flow.startQuiz(), true);

  const q0 = first.flow.getQuestion();
  assert.equal(q0.id, QUESTIONS[0].id);
  first.flow.answer(answerFor(q0, QUESTIONS[0], false));
  const q1 = first.flow.getQuestion();
  first.flow.answer(answerFor(q1, QUESTIONS[1], true));
  const beforeRestart = first.flow.getQuestion();
  assert.equal(beforeRestart.id, QUESTIONS[2].id);
  assert.equal(beforeRestart.index, 2);

  const second = makeFlow(storage, createResumeStore({ storage }));
  const opened = await second.flow.openLesson(LESSON);
  assert.equal(opened.quizResumed, true);
  assert.equal(second.flow.resumeQuiz(), true);
  assert.equal(second.flow.getState().screen, 'quiz');
  const resumed = second.flow.getQuestion();
  assert.equal(resumed.id, QUESTIONS[2].id, 'an answered question was asked again');
  assert.equal(resumed.index, 2, 'the quiz did not continue at the next question');

  playFrom(second.flow);
  assert.equal(second.flow.getState().screen, 'review');
  assert.deepEqual(
    second.flow.getReview().map((item) => item.id),
    [QUESTIONS[0].id],
    'the earlier mistake was not kept for the review',
  );

  // A runner that stopped on the review screen reopens on the same review.
  const third = makeFlow(storage, createResumeStore({ storage }));
  const reopened = await third.flow.openLesson(LESSON);
  assert.equal(reopened.quizResumed, true, 'the review snapshot was not restored');
  assert.equal(third.flow.resumeQuiz(), true);
  assert.equal(third.flow.getState().screen, 'review');
  assert.deepEqual(
    third.flow.getReview().map((item) => item.id),
    [QUESTIONS[0].id],
    'the restored review lost the earlier mistake',
  );
});

test('resume: a prep game continues at the round where the child stopped', () => {
  const storage = makeStorage({ [PROGRESS_STORAGE_KEY]: JSON.stringify(validState()) });
  const game = playGame();
  const first = makePrepHarness(storage);
  openFirstGame(first);
  assert.equal(first.gameScreen.hidden, false);

  clickCorrect(first, game.activities[0].data);
  assert.deepEqual(
    first.resumeStore.getPrep(game.id),
    { activityIndex: 1 },
    'the finished round was not remembered before the next round showed',
  );

  const second = makePrepHarness(storage);
  openFirstGame(second);
  assert.deepEqual(
    choicePictures(second),
    roundPictures(game.activities[1].data),
    'the prep game did not continue at round 2',
  );

  // The last round reported done but the game was never ticked: reopening
  // shows the last «next» and must not tick (or praise) by itself.
  const pendingStorage = makeStorage({
    [PROGRESS_STORAGE_KEY]: JSON.stringify(validState()),
  });
  const pendingResume = createResumeStore({ storage: pendingStorage });
  pendingResume.setPrep(game.id, { activityIndex: game.activities.length });
  const pending = makePrepHarness(pendingStorage);
  openFirstGame(pending);
  assert.equal(
    pending.store.getState().prepDone.includes(game.id),
    false,
    'reopening auto-ticked a game whose last round was only reported',
  );
  assert.equal(pending.nextButton.hidden, false, 'the last round next button was hidden');
  pending.nextButton.click();
  assert.equal(pending.store.getState().prepDone.includes(game.id), true);
  assert.equal(pendingResume.getPrep(game.id), null);

  // A story resumes at the start of the story round where the child stopped.
  const storyGame = PREP.groups
    .find((group) => group.id === 'stories')
    .games[0];
  const roundOne = JSON.parse(JSON.stringify(storyGame.activities[0]));
  const roundTwo = JSON.parse(JSON.stringify(storyGame.activities[0]));
  roundTwo.data.panels[0].text = 'ROUND-TWO';
  const storyData = {
    version: 1,
    groups: [
      {
        id: 'stories',
        games: [
          {
            id: 's-resume',
            activities: [roundOne, roundTwo],
          },
        ],
      },
    ],
  };
  const storyStorage = makeStorage({
    [PROGRESS_STORAGE_KEY]: JSON.stringify(validState()),
  });
  createResumeStore({ storage: storyStorage }).setPrep('s-resume', {
    activityIndex: 1,
  });
  const story = makePrepHarness(storyStorage, storyData);
  story.prep.open();
  const storyButton = story.gamesHost
    .querySelectorAll('.prep-game-button')
    .find((entry) => entry.dataset.gameId === 's-resume');
  assert.ok(storyButton, 'the story game button is missing');
  storyButton.click();
  const panel = story.activityHost.querySelector('.activity-story-text');
  assert.ok(panel, 'the story round was not mounted');
  assert.equal(
    panel.textContent,
    'ROUND-TWO',
    'the story did not continue at the round where the child stopped',
  );
});

test('resume: a finished lesson or game starts from the beginning next time', async () => {
  const storage = makeStorage();
  const resumeStore = createResumeStore({ storage });
  const first = makeFlow(storage, resumeStore);
  await first.flow.openLesson(LESSON);
  first.flow.startQuiz();
  playFrom(first.flow);
  assert.equal(first.flow.getState().screen, 'reward');
  assert.equal(first.ledger.balance(), 1);
  assert.equal(resumeStore.getLesson(KEY), null, 'the finished lesson kept its resume point');

  const second = makeFlow(storage, createResumeStore({ storage }));
  const opened = await second.flow.openLesson(LESSON);
  assert.equal(opened.activityIndex, 0, 'a finished lesson did not start from the beginning');
  assert.equal(opened.quizResumed, false);
  const lessonScreen = setupLessonScreen();
  lessonScreen.view.open(DATA, { startIndex: opened.activityIndex });
  assert.equal(lessonScreen.screenEl.dataset.step, 'listen-pick');

  const prepStorage = makeStorage({ [PROGRESS_STORAGE_KEY]: JSON.stringify(validState()) });
  const game = playGame();
  const prepFirst = makePrepHarness(prepStorage);
  openFirstGame(prepFirst);
  for (const activity of game.activities) {
    clickCorrect(prepFirst, activity.data);
    assert.equal(prepFirst.nextButton.hidden, false);
    prepFirst.nextButton.click();
  }
  assert.equal(prepFirst.store.getState().prepDone.includes(game.id), true);
  assert.equal(prepFirst.resumeStore.getPrep(game.id), null, 'the ticked game kept its resume point');

  const prepSecond = makePrepHarness(prepStorage);
  openFirstGame(prepSecond);
  assert.deepEqual(
    choicePictures(prepSecond),
    roundPictures(game.activities[0].data),
    'a finished prep game did not start from round 1',
  );
});

test('resume: a broken or outdated resume point is ignored', async () => {
  const game = playGame();

  const outdated = JSON.stringify({
    version: RESUME_VERSION + 1,
    lessons: { [KEY]: { activityIndex: 1, quiz: null } },
    prep: { [game.id]: { activityIndex: 1 } },
  });
  const outdatedStore = createResumeStore({
    storage: makeStorage({ [RESUME_STORAGE_KEY]: outdated }),
  });
  assert.equal(outdatedStore.getLesson(KEY), null, 'an unknown version was accepted');
  assert.equal(outdatedStore.getPrep(game.id), null, 'an unknown version was accepted');

  const brokenStore = createResumeStore({
    storage: makeStorage({ [RESUME_STORAGE_KEY]: '{not json' }),
  });
  assert.equal(brokenStore.getLesson(KEY), null, 'broken JSON was accepted');
  assert.equal(brokenStore.getPrep(game.id), null, 'broken JSON was accepted');

  const lessonStorage = makeStorage();
  const lessonResume = createResumeStore({ storage: lessonStorage });
  lessonResume.setLesson(KEY, { activityIndex: 99, quiz: null });
  const far = makeFlow(lessonStorage, lessonResume);
  const farOpened = await far.flow.openLesson(LESSON);
  assert.equal(farOpened.activityIndex, 0, 'a resume beyond the activity list was used');
  assert.equal(lessonResume.getLesson(KEY), null, 'the outdated activity point was not cleared');

  lessonResume.setLesson(KEY, {
    activityIndex: DATA.activities.length,
    quiz: {
      status: 'active',
      attempt: 1,
      index: 1,
      questionIds: ['question-that-is-gone', QUESTIONS[1].id],
      verdicts: [true, false],
    },
  });
  const quizOutdated = makeFlow(lessonStorage, lessonResume);
  const quizOpened = await quizOutdated.flow.openLesson(LESSON);
  assert.equal(quizOpened.activityIndex, 0, 'an outdated quiz snapshot was used');
  assert.equal(quizOpened.quizResumed, false);
  assert.equal(lessonResume.getLesson(KEY), null, 'the outdated quiz point was not cleared');

  // A review snapshot with no mistake cannot have come from a real run.
  lessonResume.setLesson(KEY, {
    activityIndex: DATA.activities.length,
    quiz: {
      status: 'review',
      attempt: 1,
      index: QUESTIONS.length - 1,
      questionIds: QUESTIONS.map((question) => question.id),
      verdicts: QUESTIONS.map(() => true),
    },
  });
  const fakeReview = makeFlow(lessonStorage, lessonResume);
  const fakeReviewOpened = await fakeReview.flow.openLesson(LESSON);
  assert.equal(fakeReviewOpened.quizResumed, false, 'an all-correct review was restored');
  assert.equal(lessonResume.getLesson(KEY), null, 'the fake review point was not cleared');

  // A snapshot that names only some current questions would finish the
  // lesson while skipping the rest, so it must be ignored.
  lessonResume.setLesson(KEY, {
    activityIndex: DATA.activities.length,
    quiz: {
      status: 'active',
      attempt: 1,
      index: 2,
      questionIds: QUESTIONS.slice(0, 3).map((question) => question.id),
      verdicts: [true, true, false],
    },
  });
  const subset = makeFlow(lessonStorage, lessonResume);
  const subsetOpened = await subset.flow.openLesson(LESSON);
  assert.equal(subsetOpened.quizResumed, false, 'a subset quiz snapshot was restored');
  assert.equal(subsetOpened.activityIndex, 0, 'a subset snapshot did not restart the lesson');
  assert.equal(lessonResume.getLesson(KEY), null, 'the subset snapshot was not cleared');

  // An active snapshot may not claim a question after the current one is answered.
  lessonResume.setLesson(KEY, {
    activityIndex: DATA.activities.length,
    quiz: {
      status: 'active',
      attempt: 1,
      index: 1,
      questionIds: QUESTIONS.map((question) => question.id),
      verdicts: [true, false, true, false, false],
    },
  });
  const futureVerdict = makeFlow(lessonStorage, lessonResume);
  const futureVerdictOpened = await futureVerdict.flow.openLesson(LESSON);
  assert.equal(futureVerdictOpened.quizResumed, false, 'a future verdict was restored');
  assert.equal(lessonResume.getLesson(KEY), null, 'the future-verdict point was not cleared');

  // A transient load failure leaves the saved point alone; the next open resumes.
  lessonResume.setLesson(KEY, { activityIndex: 1, quiz: null });
  const failing = createLessonFlow({
    lessons: [LESSON],
    store: createProgressStore({ storage: lessonStorage }),
    ledger: createRewardLedger({
      store: createProgressStore({ storage: lessonStorage }),
      items: CATALOGUE,
    }),
    audio: makeAudio(),
    resumeStore: lessonResume,
    loadLesson: async () => {
      throw new Error('offline');
    },
  });
  const failedOpen = await failing.openLesson(LESSON);
  assert.equal(failedOpen.activityIndex, 0, 'a failed load resumed mid-lesson');
  assert.deepEqual(
    lessonResume.getLesson(KEY),
    { activityIndex: 1, quiz: null },
    'a failed load erased the saved point',
  );
  const retried = makeFlow(lessonStorage, lessonResume);
  const retriedOpen = await retried.flow.openLesson(LESSON);
  assert.equal(retriedOpen.activityIndex, 1, 'the next successful open did not resume');

  const prepStorage = makeStorage({ [PROGRESS_STORAGE_KEY]: JSON.stringify(validState()) });
  const prepResume = createResumeStore({ storage: prepStorage });
  prepResume.setPrep(game.id, { activityIndex: 99 });
  const prepHarness = makePrepHarness(prepStorage);
  openFirstGame(prepHarness);
  assert.deepEqual(
    choicePictures(prepHarness),
    roundPictures(game.activities[0].data),
    'a prep point beyond the round list was used',
  );
  assert.equal(prepHarness.resumeStore.getPrep(game.id), null);
});

test('resume: resuming never awards a star or a sticker twice', async () => {
  const storage = makeStorage();
  const resumeStore = createResumeStore({ storage });
  const first = makeFlow(storage, resumeStore);
  await first.flow.openLesson(LESSON);
  first.flow.startQuiz();
  const q0 = first.flow.getQuestion();
  first.flow.answer(answerFor(q0, QUESTIONS[0], true));
  assert.equal(first.ledger.balance(), 0);
  assert.deepEqual(first.store.getState().completedLessons, []);

  const second = makeFlow(storage, createResumeStore({ storage }));
  const opened = await second.flow.openLesson(LESSON);
  assert.equal(opened.quizResumed, true);
  assert.equal(second.flow.resumeQuiz(), true);
  assert.equal(second.ledger.balance(), 0, 'resuming itself awarded a star');
  assert.deepEqual(second.store.getState().completedLessons, [], 'resuming marked work done');
  assert.equal(second.flow.getQuestion().index, 1, 'resuming skipped work the child had not done');

  playFrom(second.flow);
  assert.equal(second.flow.getState().screen, 'reward');
  assert.equal(second.ledger.balance(), 1, 'passing the resumed quiz did not award exactly one star');
  assert.deepEqual(second.store.getState().completedLessons, [KEY]);
  assert.deepEqual(second.store.getState().stickers, [`sticker-${KEY}`]);
});

test('resume: the progress store\'s reset forgets every resume point', () => {
  const storage = makeStorage({
    [PROGRESS_STORAGE_KEY]: JSON.stringify(validState()),
  });
  const resumeStore = createResumeStore({ storage });
  const game = playGame();
  assert.equal(resumeStore.setLesson(KEY, { activityIndex: 2, quiz: null }), true);
  assert.equal(resumeStore.setPrep(game.id, { activityIndex: 1 }), true);
  assert.notEqual(storage.raw(RESUME_STORAGE_KEY), null);

  const store = createProgressStore({ storage });
  assert.equal(store.reset(), true);
  assert.equal(storage.raw(PROGRESS_STORAGE_KEY), null);
  assert.equal(storage.raw(RESUME_STORAGE_KEY), null, 'reset left the resume key behind');
  assert.equal(createResumeStore({ storage }).getLesson(KEY), null);
  assert.equal(createResumeStore({ storage }).getPrep(game.id), null);
  assert.equal(resumeStore.getLesson(KEY), null);
  assert.equal(resumeStore.getPrep(game.id), null);
});
