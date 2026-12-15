import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FakeDocument } from '../support/fake-dom.mjs';
import { createUnitScreen, prepareUnits } from '../../docs/engine/unit-screen.js';
import { createRewardLedger } from '../../docs/engine/reward-ledger.js';
import {
  createProgressStore,
  PROGRESS_STORAGE_KEY,
  PROGRESS_VERSION,
} from '../../docs/engine/progress-store.js';
import {
  createResumeStore,
  RESUME_STORAGE_KEY,
} from '../../docs/engine/resume-store.js';
import { lessonKey } from '../../docs/engine/lesson-key.js';

const here = dirname(fileURLToPath(import.meta.url));
const docs = resolve(here, '../..', 'docs');
const readDocs = (relativePath) => readFileSync(resolve(docs, relativePath), 'utf8');
const UNITS = JSON.parse(readDocs('data/units.json'));
const LESSONS = JSON.parse(readDocs('data/lessons.json')).lessons;
const ITEMS = JSON.parse(readDocs('data/items.json'));
const UNIT1 = UNITS.units[0];
const UNIT2 = UNITS.units[1];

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

function unit1Keys() {
  return UNIT1.lessons.map((id) => lessonKey('ar1', id));
}

function makeAudio() {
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

function createHarness({ state = validState(), storage = null, units = UNITS } = {}) {
  const document = new FakeDocument();

  const homeScreen = document.createElement('section');
  homeScreen.id = 'home-screen';
  homeScreen.className = 'screen home-screen';
  const nextLesson = document.createElement('div');
  nextLesson.id = 'next-lesson';
  const unitArea = document.createElement('div');
  unitArea.id = 'unit-area';
  unitArea.className = 'unit-area';
  homeScreen.append(nextLesson, unitArea);
  document.body.append(homeScreen);

  const unitScreen = document.createElement('section');
  unitScreen.id = 'unit-screen';
  unitScreen.className = 'screen unit-screen';
  unitScreen.hidden = true;
  const activityHost = document.createElement('div');
  activityHost.id = 'unit-activity';
  activityHost.className = 'unit-activity';
  const nextButton = document.createElement('button');
  nextButton.id = 'unit-next-button';
  nextButton.className = 'unit-next-button touch-target';
  nextButton.hidden = true;
  const homeButton = document.createElement('button');
  homeButton.id = 'unit-home-button';
  homeButton.className = 'home-button touch-target';
  unitScreen.append(activityHost, nextButton, homeButton);
  document.body.append(unitScreen);

  const rewardScreen = document.createElement('section');
  rewardScreen.id = 'reward-screen';
  rewardScreen.className = 'screen reward-screen';
  rewardScreen.hidden = true;
  const rewardPicture = document.createElement('div');
  rewardPicture.id = 'reward-picture';
  const rewardItem = document.createElement('div');
  rewardItem.id = 'reward-item';
  const rewardCompanion = document.createElement('div');
  rewardCompanion.id = 'reward-companion';
  const rewardHomeButton = document.createElement('button');
  rewardHomeButton.id = 'reward-home-button';
  rewardHomeButton.className = 'home-button touch-target';
  rewardScreen.append(rewardPicture, rewardItem, rewardCompanion, rewardHomeButton);
  document.body.append(rewardScreen);

  const backend =
    storage || makeStorage({ [PROGRESS_STORAGE_KEY]: JSON.stringify(state) });
  if (!storage && !backend.raw(PROGRESS_STORAGE_KEY)) {
    backend.setItem(PROGRESS_STORAGE_KEY, JSON.stringify(state));
  }
  const store = createProgressStore({ storage: backend });
  const ledger = createRewardLedger({ store, items: ITEMS });
  const resumeStore = createResumeStore({ storage: backend });
  const audio = makeAudio();

  const screens = { home: homeScreen, unit: unitScreen, reward: rewardScreen };
  const showScreen = (name) => {
    for (const [key, element] of Object.entries(screens)) {
      element.hidden = key !== name;
    }
  };
  showScreen('home');

  let companionCalls = 0;
  let companionOptions = null;
  let unitView = null;
  const goHome = () => {
    if (unitView) {
      unitView.close();
    }
    showScreen('home');
    if (unitView) {
      unitView.renderHome();
    }
  };

  unitView = createUnitScreen({
    document,
    homeHost: unitArea,
    screen: unitScreen,
    activityHost,
    nextButton,
    homeButton,
    rewardScreen,
    rewardPicture,
    rewardItem,
    rewardCompanion,
    rewardHomeButton,
    renderCompanion: (host, options) => {
      companionCalls += 1;
      companionOptions = options;
      host.dataset.pose = options && options.pose ? options.pose : '';
    },
    store,
    ledger,
    audio,
    resumeStore,
    showScreen,
    onHome: goHome,
  });
  rewardHomeButton.addEventListener('click', goHome);
  unitView.setData(units);

  return {
    document,
    homeScreen,
    nextLesson,
    unitArea,
    unitScreen,
    activityHost,
    nextButton,
    homeButton,
    rewardScreen,
    rewardPicture,
    rewardItem,
    rewardCompanion,
    rewardHomeButton,
    storage: backend,
    store,
    ledger,
    resumeStore,
    audio,
    unitView,
    goHome,
    companion: () => ({ calls: companionCalls, options: companionOptions }),
  };
}

function unitButtons(harness, className) {
  return harness.unitArea.querySelectorAll(className);
}

function findUnitButton(harness, className, unitId) {
  return unitButtons(harness, className).find(
    (button) => button.dataset.unitId === unitId,
  );
}

function clickOpening(harness, unitId = 'u1') {
  const button = findUnitButton(harness, '.unit-opening-button', unitId);
  assert.ok(button, `the ${unitId} opening button is missing`);
  button.click();
  assert.equal(harness.unitScreen.hidden, false, 'the unit screen did not open');
  return button;
}

function clickReview(harness, unitId = 'u1') {
  const button = findUnitButton(harness, '.unit-review-button', unitId);
  assert.ok(button, `the ${unitId} review button is missing`);
  button.click();
  assert.equal(harness.unitScreen.hidden, false, 'the unit screen did not open');
  return button;
}

function playChant(harness, round) {
  const root = harness.activityHost.querySelector('.activity-chant');
  assert.ok(root, 'the chant round is not mounted');
  for (let index = 0; index < round.lines.length; index += 1) {
    const line = root.querySelector('.activity-chant-line');
    assert.ok(line, `chant line ${index} is missing`);
    assert.equal(line.dataset.index, String(index));
    assert.equal(line.querySelector('img').src, round.lines[index].picture);
    assert.equal(
      line.querySelector('.activity-chant-text').textContent,
      round.lines[index].text,
    );
    assert.ok(
      harness.audio.spoken.includes(round.lines[index].text),
      `chant line ${index} was not heard`,
    );
    root.querySelector('.activity-chant-next').click();
  }
  assert.equal(harness.nextButton.hidden, false, 'the unit next button did not appear');
}

function playStory(harness, round) {
  const root = harness.activityHost.querySelector('.activity-story');
  assert.ok(root, 'the story round is not mounted');
  for (let index = 0; index < round.panels.length; index += 1) {
    const panel = root.querySelector('.activity-story-panel');
    assert.ok(panel, `story panel ${index} is missing`);
    assert.equal(panel.dataset.panelIndex, String(index));
    assert.equal(panel.querySelector('img').src, round.panels[index].picture);
    assert.equal(
      panel.querySelector('.activity-story-text').textContent,
      round.panels[index].text,
    );
    assert.ok(
      harness.audio.spoken.includes(round.panels[index].text),
      `story panel ${index} was not heard`,
    );
    root.querySelector('.activity-story-next').click();
  }
  for (const question of round.questions) {
    assert.ok(
      harness.audio.spoken.includes(question.prompt.text),
      'the story question was not heard',
    );
    const correct = question.choices.find((choice) => choice.correct).picture;
    const choice = root
      .querySelectorAll('.activity-listen-pick-choice')
      .find((button) => button.querySelector('img').src === correct);
    assert.ok(choice, `no story choice for ${correct}`);
    choice.click();
  }
  assert.equal(harness.nextButton.hidden, false, 'the unit next button did not appear');
}

function playListenPick(harness, round) {
  const root = harness.activityHost.querySelector('.activity-listen-pick');
  assert.ok(root, 'the listen-pick round is not mounted');
  assert.ok(
    harness.audio.spoken.includes(round.prompt.text),
    'the listen-pick prompt was not heard',
  );
  const correct = round.choices.find((choice) => choice.correct).picture;
  const choice = root
    .querySelectorAll('.activity-listen-pick-choice')
    .find((button) => button.querySelector('img').src === correct);
  assert.ok(choice, `no listen-pick choice for ${correct}`);
  choice.click();
  assert.equal(harness.nextButton.hidden, false, 'the unit next button did not appear');
}

async function settle() {
  for (let index = 0; index < 10; index += 1) {
    await Promise.resolve();
  }
  await new Promise((resolve) => setTimeout(resolve, 0));
}

async function playBuildWord(harness, round) {
  const root = harness.activityHost.querySelector('.activity-build-word');
  assert.ok(root, 'the build-word round is not mounted');
  assert.ok(harness.audio.spoken.includes(round.word), 'the word was not heard');
  for (const letter of round.letters) {
    const tile = root
      .querySelectorAll('.activity-build-word-tile')
      .find(
        (button) =>
          button.dataset.letter === letter && button.dataset.placed !== 'true',
      );
    assert.ok(tile, `no build-word tile for ${letter}`);
    tile.click();
  }
  await settle();
  assert.equal(harness.nextButton.hidden, false, 'the unit next button did not appear');
}

async function playPart(harness, part) {
  for (const activity of part.activities) {
    if (activity.type === 'chant') {
      playChant(harness, activity.data);
    } else if (activity.type === 'story') {
      playStory(harness, activity.data);
    } else if (activity.type === 'listen-pick') {
      playListenPick(harness, activity.data);
    } else if (activity.type === 'build-word') {
      await playBuildWord(harness, activity.data);
    } else {
      assert.fail(`unexpected activity type ${activity.type}`);
    }
    harness.nextButton.click();
  }
}

test("units home: unit 1's opening button shows from the start, a later unit's only once it is reached", () => {
  const fresh = createHarness();
  const unit1Opening = findUnitButton(fresh, '.unit-opening-button', 'u1');
  assert.ok(unit1Opening, "unit 1's opening button did not show from the start");
  assert.equal(fresh.unitArea.hidden, false);
  assert.equal(unit1Opening.dataset.unitId, 'u1');
  assert.equal(unit1Opening.querySelector('img').src, UNIT1.opening.picture);
  assert.equal(
    findUnitButton(fresh, '.unit-opening-button', 'u2'),
    undefined,
    'unit 2 opened before unit 1 was finished',
  );

  const partial = createHarness({
    state: validState({ completedLessons: unit1Keys().slice(0, -1) }),
  });
  assert.ok(findUnitButton(partial, '.unit-opening-button', 'u1'));
  assert.equal(
    findUnitButton(partial, '.unit-opening-button', 'u2'),
    undefined,
    'unit 2 opened while unit 1 still had a lesson left',
  );

  const reached = createHarness({
    state: validState({ completedLessons: unit1Keys() }),
  });
  const unit2Opening = findUnitButton(reached, '.unit-opening-button', 'u2');
  assert.ok(unit2Opening, 'unit 2 did not open after every unit 1 lesson');
  assert.equal(unit2Opening.querySelector('img').src, UNIT2.opening.picture);
});

test('units home: a review button shows only when every lesson of its unit is completed', () => {
  const fresh = createHarness();
  assert.deepEqual(unitButtons(fresh, '.unit-review-button'), []);

  const partial = createHarness({
    state: validState({ completedLessons: unit1Keys().slice(0, -1) }),
  });
  assert.deepEqual(
    unitButtons(partial, '.unit-review-button'),
    [],
    'a review opened with one lesson left',
  );

  const complete = createHarness({
    state: validState({ completedLessons: unit1Keys() }),
  });
  const unit1Review = findUnitButton(complete, '.unit-review-button', 'u1');
  assert.ok(unit1Review, 'the unit 1 review did not open');
  assert.equal(unit1Review.dataset.sticker, undefined);
  assert.equal(unit1Review.querySelector('img').src, UNIT1.review.picture);
  assert.equal(
    findUnitButton(complete, '.unit-review-button', 'u2'),
    undefined,
    'the unit 2 review opened too early',
  );
});

test('units home: an opening plays its rounds in order and ends at home with progress unchanged', async () => {
  const firstKey = lessonKey('ar1', UNIT1.lessons[0]);
  const state = validState({
    starsEarned: 3,
    starsSpent: 1,
    completedLessons: [firstKey],
    stickers: [`sticker-${firstKey}`],
    unitStickers: ['u3'],
    prepDone: ['g1-hear-pick'],
  });
  const harness = createHarness({ state });
  const before = harness.store.getState();
  clickOpening(harness);

  const chant = harness.activityHost.querySelector('.activity-chant');
  assert.ok(chant, 'the opening did not start with its chant');
  playChant(harness, UNIT1.opening.activities[0].data);
  harness.nextButton.click();
  const story = harness.activityHost.querySelector('.activity-story');
  assert.ok(story, 'the opening did not go on to its story');
  playStory(harness, UNIT1.opening.activities[1].data);
  harness.nextButton.click();

  assert.equal(harness.homeScreen.hidden, false, 'the opening did not end at home');
  assert.equal(harness.unitScreen.hidden, true);
  assert.equal(harness.rewardScreen.hidden, true, 'an opening showed a reward screen');
  assert.deepEqual(harness.store.getState(), before, 'an opening changed progress');
  assert.equal(harness.resumeStore.getPrep(UNIT1.opening.id), null);
});

test('units home: the first review gives the unit sticker on the reward screen, never a star', async () => {
  const state = validState({
    starsEarned: 4,
    starsSpent: 2,
    completedLessons: unit1Keys(),
  });
  const harness = createHarness({ state });
  const before = harness.store.getState();
  clickReview(harness);
  await playPart(harness, UNIT1.review);

  assert.equal(harness.rewardScreen.hidden, false, 'the review did not show its reward');
  const sticker = harness.rewardItem.querySelector('.reward-sticker');
  assert.ok(sticker, 'the unit sticker is missing from the reward screen');
  assert.equal(sticker.src, UNIT1.review.picture);
  assert.equal(
    harness.rewardScreen.querySelector('.reward-star'),
    null,
    'a review reward showed a star',
  );
  assert.equal(
    harness.rewardItem.querySelectorAll('img').length,
    1,
    'the review reward showed more than the sticker',
  );
  assert.deepEqual(harness.store.getState().unitStickers, ['u1']);
  assert.equal(harness.store.getState().starsEarned, before.starsEarned);
  assert.equal(harness.store.getState().starsSpent, before.starsSpent);
  assert.deepEqual(harness.store.getState().completedLessons, before.completedLessons);
  assert.deepEqual(harness.store.getState().stickers, before.stickers);
  assert.ok(harness.companion().calls > 0, 'the companion did not cheer');
  assert.equal(harness.companion().options.pose, 'joy');

  harness.rewardHomeButton.click();
  const review = findUnitButton(harness, '.unit-review-button', 'u1');
  assert.ok(review, 'the review button disappeared after earning its sticker');
  assert.equal(review.dataset.sticker, 'earned');
});

test('units home: a second review gives no second sticker', async () => {
  const state = validState({
    starsEarned: 6,
    starsSpent: 1,
    completedLessons: unit1Keys(),
  });
  const harness = createHarness({ state });
  clickReview(harness);
  await playPart(harness, UNIT1.review);
  assert.deepEqual(harness.store.getState().unitStickers, ['u1']);
  const stars = [
    harness.store.getState().starsEarned,
    harness.store.getState().starsSpent,
  ];
  harness.rewardHomeButton.click();
  assert.equal(harness.rewardScreen.hidden, true, 'the reward screen did not close');

  clickReview(harness);
  await playPart(harness, UNIT1.review);
  assert.deepEqual(
    harness.store.getState().unitStickers,
    ['u1'],
    'the second review added another sticker',
  );
  assert.deepEqual(
    [harness.store.getState().starsEarned, harness.store.getState().starsSpent],
    stars,
    'a review changed the stars',
  );
  assert.equal(harness.rewardScreen.hidden, true, 'the second review showed a reward');
  assert.equal(harness.homeScreen.hidden, false, 'the second review did not end at home');
});

test('units home: a restart continues an unfinished opening or review at its round', async () => {
  const openingStorage = makeStorage({
    [PROGRESS_STORAGE_KEY]: JSON.stringify(validState()),
  });
  const first = createHarness({ storage: openingStorage });
  clickOpening(first);
  playChant(first, UNIT1.opening.activities[0].data);
  first.nextButton.click();
  assert.ok(first.activityHost.querySelector('.activity-story'));
  assert.deepEqual(first.resumeStore.getPrep(UNIT1.opening.id), { activityIndex: 1 });

  const second = createHarness({ storage: openingStorage });
  clickOpening(second);
  const story = second.activityHost.querySelector('.activity-story');
  assert.ok(story, 'the reopened opening did not continue at its story round');
  assert.equal(
    story.querySelector('.activity-story-text').textContent,
    UNIT1.opening.activities[1].data.panels[0].text,
  );
  playStory(second, UNIT1.opening.activities[1].data);
  second.nextButton.click();
  assert.equal(second.homeScreen.hidden, false, 'the resumed opening did not end at home');
  assert.equal(second.resumeStore.getPrep(UNIT1.opening.id), null);

  const third = createHarness({ storage: openingStorage });
  clickOpening(third);
  assert.ok(
    third.activityHost.querySelector('.activity-chant'),
    'a finished opening did not start from its first round',
  );

  const reviewStorage = makeStorage({
    [PROGRESS_STORAGE_KEY]: JSON.stringify(
      validState({ completedLessons: unit1Keys() }),
    ),
  });
  const reviewFirst = createHarness({ storage: reviewStorage });
  clickReview(reviewFirst);
  playListenPick(reviewFirst, UNIT1.review.activities[0].data);
  reviewFirst.nextButton.click();
  assert.deepEqual(reviewFirst.resumeStore.getPrep(UNIT1.review.id), {
    activityIndex: 1,
  });

  const reviewSecond = createHarness({ storage: reviewStorage });
  clickReview(reviewSecond);
  const round = UNIT1.review.activities[1].data;
  assert.ok(
    reviewSecond.audio.spoken.includes(round.prompt.text),
    'the reopened review did not continue at its second round',
  );
  const shown = reviewSecond.activityHost
    .querySelectorAll('.activity-listen-pick-choice')
    .map((button) => button.querySelector('img').src)
    .sort();
  assert.deepEqual(
    shown,
    round.choices.map((choice) => choice.picture).sort(),
  );
});

test('units home: a missing or broken units file leaves the home screen as before', () => {
  const options = {
    lessonIds: LESSONS,
    pictureExists: () => true,
    clipExists: () => true,
  };
  assert.equal(prepareUnits(null, options), null);
  assert.equal(prepareUnits({ version: 2, units: UNITS.units }, options), null);
  const broken = JSON.parse(JSON.stringify(UNITS));
  broken.units[0].opening.activities[0].type = 'trace';
  assert.equal(prepareUnits(broken, options), null);
  const valid = prepareUnits(UNITS, options);
  assert.equal(valid.length, UNITS.units.length);

  const harness = createHarness({ units: null });
  assert.equal(harness.unitArea.hidden, true);
  assert.deepEqual(harness.unitArea.querySelectorAll('button'), []);
  assert.equal(harness.homeScreen.hidden, false);
  assert.equal(harness.unitScreen.hidden, true);
  assert.equal(harness.unitView.getState().unitCount, 0);
  assert.deepEqual(harness.store.getState(), validState());
  assert.equal(RESUME_STORAGE_KEY.startsWith('lughati-g1.'), true);

  const appSource = readDocs('engine/app.js');
  assert.match(appSource, /prepareUnits\(/);
  assert.match(appSource, /data\/units\.json/);
});
