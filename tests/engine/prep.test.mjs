import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FakeDocument } from '../support/fake-dom.mjs';
import { createPrepScreen } from '../../docs/engine/prep-screen.js';
import { validatePrep } from '../../docs/engine/prep-data.js';
import {
  createProgressStore,
  PROGRESS_BACKUP_KEY,
  PROGRESS_STORAGE_KEY,
  PROGRESS_VERSION,
} from '../../docs/engine/progress-store.js';
import { createLessonSequence } from '../../docs/engine/lesson-sequence.js';
import { lessonKey } from '../../docs/engine/lesson-key.js';

const here = dirname(fileURLToPath(import.meta.url));
const docs = resolve(here, '../..', 'docs');
const readDocs = (relativePath) => readFileSync(resolve(docs, relativePath), 'utf8');
const prep = JSON.parse(readDocs('data/prep.json'));
const lessons = JSON.parse(readDocs('data/lessons.json')).lessons;
const KEY = PROGRESS_STORAGE_KEY;
const BACKUP = PROGRESS_BACKUP_KEY;
const SAMPLE_ID = 'g1-hear-pick';

function makeStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  const calls = { set: [] };
  return {
    calls,
    getItem(key) {
      return data.has(key) ? data.get(key) : null;
    },
    setItem(key, value) {
      const text = String(value);
      calls.set.push([key, text]);
      data.set(key, text);
    },
    removeItem(key) {
      data.delete(key);
    },
    raw(key) {
      return data.has(key) ? data.get(key) : null;
    },
  };
}

function progressState(overrides = {}) {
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

function makePrepHarness(initial = progressState()) {
  const document = new FakeDocument();
  const screen = document.createElement('section');
  screen.id = 'prep-screen';
  screen.className = 'screen prep-screen';
  screen.hidden = true;
  const groups = document.createElement('div');
  groups.className = 'prep-groups';
  const groupPlay = document.createElement('button');
  groupPlay.id = 'prep-group-play';
  groupPlay.className = 'prep-group-button touch-target';
  const groupStories = document.createElement('button');
  groupStories.id = 'prep-group-stories';
  groupStories.className = 'prep-group-button touch-target';
  groups.append(groupPlay, groupStories);
  const gamesHost = document.createElement('div');
  gamesHost.id = 'prep-games';
  gamesHost.className = 'prep-games';
  const homeButton = document.createElement('button');
  homeButton.id = 'prep-home-button';
  homeButton.className = 'home-button touch-target';
  screen.append(groups, gamesHost, homeButton);
  document.body.append(screen);

  const gameScreen = document.createElement('section');
  gameScreen.id = 'prep-game-screen';
  gameScreen.className = 'screen prep-game-screen';
  gameScreen.hidden = true;
  const activityHost = document.createElement('div');
  activityHost.id = 'prep-game-activity';
  activityHost.className = 'prep-game-activity';
  const nextButton = document.createElement('button');
  nextButton.id = 'prep-next-button';
  nextButton.className = 'prep-next-button touch-target';
  nextButton.hidden = true;
  gameScreen.append(activityHost, nextButton);
  document.body.append(gameScreen);

  const audio = {
    spoken: [],
    speak(input) {
      audio.spoken.push(input);
      return Promise.resolve();
    },
    cancel() {},
  };
  const storage = makeStorage({ [KEY]: JSON.stringify(initial) });
  const store = createProgressStore({ storage });
  const showScreen = (name) => {
    screen.hidden = name !== 'prep';
    gameScreen.hidden = name !== 'prepGame';
  };
  const prepScreen = createPrepScreen({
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
    data: prep,
    showScreen,
  });
  return {
    document,
    screen,
    gameScreen,
    groupPlay,
    groupStories,
    gamesHost,
    activityHost,
    nextButton,
    storage,
    store,
    audio,
    prep: prepScreen,
  };
}

function playGame() {
  return prep.groups.find((group) => group.id === 'play').games[0];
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

function playAllRounds(harness) {
  for (const activity of playGame().activities) {
    clickCorrect(harness, activity.data);
    assert.equal(harness.nextButton.hidden, false, 'the next button did not appear');
    harness.nextButton.click();
  }
}

function imageSources(root) {
  const sources = [];
  const visit = (node) => {
    for (const child of node.childNodes) {
      if (child.nodeType !== 1) {
        continue;
      }
      if (child.tagName === 'IMG' && child.src) {
        sources.push(child.src);
      }
      visit(child);
    }
  };
  visit(root);
  return sources;
}

test('prep: the prep section is always open and never locks or unlocks a lesson', () => {
  const html = readDocs('index.html');
  const prepAt = html.indexOf('id="prep-button"');
  const nextAt = html.indexOf('id="next-lesson"');
  assert.ok(prepAt >= 0, 'the prep button is missing');
  assert.ok(nextAt >= 0, 'the first lesson host is missing');
  assert.ok(prepAt < nextAt, 'the prep button must come before the first lesson button');
  assert.match(
    html.slice(prepAt, nextAt),
    /id="prep-button"[^>]*class="[^"]*\btouch-target\b/,
  );
  assert.match(html, /<section id="prep-screen" class="screen prep-screen"[^>]*hidden/);
  assert.match(html, /<section id="prep-game-screen" class="screen prep-game-screen"[^>]*hidden/);
  for (const id of [
    'prep-group-play',
    'prep-group-stories',
    'prep-games',
    'prep-home-button',
    'prep-game-activity',
  ]) {
    assert.match(html, new RegExp(`id="${id}"`), `missing #${id}`);
  }

  const appSource = readDocs('engine/app.js');
  const prepSource = readDocs('engine/prep-screen.js');
  assert.match(appSource, /getElementById\('prep-button'\)/);
  assert.match(appSource, /prep\.open\(\)/);
  assert.doesNotMatch(
    prepSource,
    /completedLessons|starsEarned|starsSpent|stickers|unlockedItems|reward-ledger|lesson-flow/,
    'the prep path must not touch lesson or reward state',
  );

  const bare = createLessonSequence(lessons, []);
  const withPrepStore = createProgressStore({
    storage: makeStorage({
      [KEY]: JSON.stringify(progressState({ prepDone: [SAMPLE_ID] })),
    }),
  });
  const withPrep = createLessonSequence(lessons, withPrepStore.getState().completedLessons);
  assert.equal(withPrep.nextLesson.id, bare.nextLesson.id);
  assert.equal(withPrep.nextLesson.id, 'u1-meem');
  assert.deepEqual(withPrep.completed, []);
  assert.equal(withPrep.locked.length, bare.locked.length);
  assert.equal(withPrepStore.getState().prepDone.includes(SAMPLE_ID), true);

  const harness = makePrepHarness(progressState({ prepDone: [] }));
  harness.prep.open();
  assert.equal(harness.screen.hidden, false, 'prep did not open with no prep done');
  assert.equal(harness.gameScreen.hidden, true);
  const buttons = harness.gamesHost.querySelectorAll('.prep-game-button');
  assert.deepEqual(
    buttons.map((button) => button.dataset.gameId),
    [
      SAMPLE_ID,
      'g3-odd-one',
      'g4-match',
      'g5-order',
      'g6-trace',
      'g7-colours',
    ],
  );
});

test('prep: finishing a prep game saves its tick and changes no star, sticker or gift', () => {
  const firstKey = lessonKey('ar1', 'u1-meem');
  const initial = progressState({
    starsEarned: 5,
    starsSpent: 2,
    completedLessons: [firstKey],
    stickers: [`sticker-${firstKey}`],
    unlockedItems: ['white-cap'],
    worn: { accessory: 'white-cap', outfit: null },
    prepDone: [],
  });
  const harness = makePrepHarness(initial);
  harness.prep.open();
  harness.gamesHost.querySelector('.prep-game-button').click();
  assert.equal(harness.gameScreen.hidden, false, 'the prep game did not open');
  assert.equal(harness.screen.hidden, true);

  playAllRounds(harness);

  assert.equal(harness.screen.hidden, false, 'did not return to the prep screen');
  assert.equal(harness.gameScreen.hidden, true);
  const praiseCount = harness.audio.spoken.filter((phrase) => phrase === 'أحسنت!').length;
  assert.equal(
    praiseCount,
    playGame().activities.length + 1,
    'the completed game did not end with the praise «أحسنت!»',
  );
  const state = harness.store.getState();
  assert.deepEqual(state.prepDone, [SAMPLE_ID]);
  assert.equal(state.starsEarned, 5);
  assert.equal(state.starsSpent, 2);
  assert.deepEqual(state.completedLessons, [firstKey]);
  assert.deepEqual(state.stickers, [`sticker-${firstKey}`]);
  assert.deepEqual(state.unlockedItems, ['white-cap']);
  assert.deepEqual(state.worn, { accessory: 'white-cap', outfit: null });
  assert.deepEqual(JSON.parse(harness.storage.raw(KEY)), state);

  const button = harness.gamesHost
    .querySelectorAll('.prep-game-button')
    .find((entry) => entry.dataset.gameId === SAMPLE_ID);
  assert.ok(button, 'the finished game button is missing');
  assert.equal(button.dataset.done, 'true');
  assert.equal(button.getAttribute('data-done'), 'true');
  assert.ok(button.querySelector('.prep-tick'), 'the tick is missing');

  const reloaded = createProgressStore({ storage: harness.storage });
  assert.deepEqual(reloaded.getState().prepDone, [SAMPLE_ID]);
});

test('prep: the progress migration from version 3 keeps every field and a backup', () => {
  const firstKey = lessonKey('ar1', 'u1-meem');
  const secondKey = lessonKey('ar1', 'u1-baa');
  const saved = {
    version: 3,
    starsEarned: 9,
    starsSpent: 4,
    completedLessons: [firstKey, secondKey],
    stickers: [`sticker-${firstKey}`],
    unlockedItems: ['white-cap', 'blue-cap'],
    worn: { accessory: 'white-cap', outfit: 'shirt-blue' },
  };
  const original = JSON.stringify(saved);
  const storage = makeStorage({ [KEY]: original });
  const store = createProgressStore({ storage });
  const expected = { ...saved, version: PROGRESS_VERSION, prepDone: [], unitStickers: [] };

  assert.equal(PROGRESS_VERSION, 5);
  assert.deepEqual(store.getState(), expected);
  assert.equal(storage.raw(BACKUP), original);
  assert.deepEqual(JSON.parse(storage.raw(KEY)), expected);

  const writes = storage.calls.set.length;
  const second = createProgressStore({ storage });
  assert.deepEqual(second.getState(), expected);
  assert.equal(storage.calls.set.length, writes, 'a second load must not rewrite');
});

test('prep: prep.json is valid (unique ids, one right choice per round, pictures and clips exist)', () => {
  const manifest = JSON.parse(readDocs('audio/manifest.json'));
  const clips = new Set(manifest.clips.map((clip) => clip.text));
  const pictureExists = (path) =>
    typeof path === 'string' &&
    !/^(?:[a-z][a-z0-9+.-]*:|\/\/|\/)/i.test(path) &&
    existsSync(resolve(docs, path));
  const clipExists = (text) => clips.has(text);
  const validate = (data) => validatePrep(data, { pictureExists, clipExists });

  const result = validate(prep);
  assert.equal(result.ok, true, result.errors.join('\n'));

  const sample = prep.groups.find((group) => group.id === 'play').games[0];
  assert.equal(sample.id, SAMPLE_ID);
  assert.equal(sample.activities.length, 5);
  for (const activity of sample.activities) {
    assert.equal(activity.type, 'listen-pick');
    assert.equal(activity.data.choices.filter((choice) => choice.correct).length, 1);
    assert.match(
      activity.data.picture,
      /^assets\/words\/[^/]+\.svg$/,
      `sample round picture is outside assets/words/: ${activity.data.picture}`,
    );
    for (const choice of activity.data.choices) {
      assert.match(
        choice.picture,
        /^assets\/words\/[^/]+\.svg$/,
        `sample choice picture is outside assets/words/: ${choice.picture}`,
      );
    }
  }

  const clone = () => JSON.parse(JSON.stringify(prep));

  const duplicateGroup = clone();
  duplicateGroup.groups[1].id = 'play';
  assert.equal(validate(duplicateGroup).ok, false, 'duplicate group id accepted');

  const duplicateGame = clone();
  duplicateGame.groups[1].games.push(duplicateGame.groups[0].games[0]);
  assert.equal(validate(duplicateGame).ok, false, 'duplicate game id accepted');

  const unknownType = clone();
  unknownType.groups[0].games[0].activities[0].type = 'spell-word';
  assert.equal(validate(unknownType).ok, false, 'unknown activity type accepted');

  const twoRight = clone();
  twoRight.groups[0].games[0].activities[0].data.choices[0].correct = true;
  twoRight.groups[0].games[0].activities[0].data.choices[1].correct = true;
  assert.equal(validate(twoRight).ok, false, 'a round with two right choices accepted');

  const noRight = clone();
  for (const choice of noRight.groups[0].games[0].activities[0].data.choices) {
    choice.correct = false;
  }
  assert.equal(validate(noRight).ok, false, 'a round with no right choice accepted');

  const missingPicture = clone();
  missingPicture.groups[0].games[0].activities[0].data.picture =
    'assets/words/not-a-real-picture.svg';
  assert.equal(validate(missingPicture).ok, false, 'a missing picture accepted');

  const missingClip = clone();
  missingClip.groups[0].games[0].activities[0].data.prompt.text = 'كَلِمَة';
  assert.equal(validate(missingClip).ok, false, 'a prompt without a clip accepted');
});

test('prep: no star or gift picture appears on any prep screen', () => {
  const html = readDocs('index.html');
  const start = html.indexOf('<section id="prep-screen"');
  const end = html.indexOf('<section id="lesson-screen"');
  assert.ok(start >= 0 && end > start);
  const prepSections = html.slice(start, end);
  assert.doesNotMatch(prepSections, /assets\/(?:star|gift)\.svg/);
  assert.doesNotMatch(readDocs('engine/prep-screen.js'), /assets\/(?:star|gift)\.svg/);

  const forbidden = /assets\/(?:star|gift)\.svg/;
  const harness = makePrepHarness();
  harness.prep.open();
  assert.deepEqual(
    imageSources(harness.screen).filter((src) => forbidden.test(src)),
    [],
    'a star or gift picture is on the prep screen',
  );

  harness.gamesHost.querySelector('.prep-game-button').click();
  assert.deepEqual(
    imageSources(harness.gameScreen).filter((src) => forbidden.test(src)),
    [],
    'a star or gift picture is on the prep game screen',
  );

  playAllRounds(harness);
  assert.deepEqual(
    imageSources(harness.screen).filter((src) => forbidden.test(src)),
    [],
    'a star or gift picture is on the finished prep screen',
  );
});
