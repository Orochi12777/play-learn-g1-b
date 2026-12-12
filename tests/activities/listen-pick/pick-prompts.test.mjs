import test from 'node:test';
import assert from 'node:assert/strict';
import { mount } from '../../../docs/activities/listen-pick/activity-listen-pick.js';
import {
  PRAISE,
  WRONG_FEEDBACK,
  createListenPickGame,
} from '../../../docs/activities/listen-pick/activity-listen-pick-logic.js';
import { createActivityApi } from '../../../docs/engine/activity-api.js';
import { validatePrep } from '../../../docs/engine/prep-data.js';
import { createPrepScreen } from '../../../docs/engine/prep-screen.js';
import { createFakeDom } from '../../support/fake-dom.mjs';

const QUESTION = 'أَيُّهَا الْمُخْتَلِفُ؟';
const PICTURES = [
  'assets/words/mawz.svg',
  'assets/words/inab.svg',
  'assets/words/laymoon.svg',
  'assets/words/sayyaara.svg',
  'assets/words/qitt.svg',
];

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

function spoken(audio) {
  return audio.events
    .filter((event) => event.type === 'speak')
    .map((event) => event.input);
}

function mountActivity(activity) {
  const { document, container } = createFakeDom();
  const audio = makeAudio();
  const calls = [];
  const view = mount(
    container,
    activity,
    createActivityApi({ audio, onDone: () => calls.push('done') }),
  );
  const root = container.querySelector('.activity-listen-pick');
  return { document, container, audio, calls, view, root };
}

function choice(root, id) {
  return root
    .querySelectorAll('.activity-listen-pick-choice')
    .find((button) => button.dataset.choiceId === String(id));
}

function makeRound({
  kind = 'word',
  text = 'مَوْز',
  picture = 'assets/words/mawz.svg',
  count = 3,
  correct = 0,
} = {}) {
  const prompt = { kind };
  if (text !== null) {
    prompt.text = text;
  }
  const data = {
    prompt,
    choices: PICTURES.slice(0, count).map((choicePicture, index) => ({
      picture: choicePicture,
      correct: index === correct,
    })),
  };
  if (picture !== null) {
    data.picture = picture;
  }
  return data;
}

function prepWith(rounds) {
  return {
    version: 1,
    groups: [
      {
        id: 'play',
        games: [
          {
            id: 'round-test',
            activities: rounds.map((data) => ({ type: 'listen-pick', data })),
          },
        ],
      },
    ],
  };
}

const ANY = { pictureExists: () => true, clipExists: () => true };

test('prep: a question prompt is spoken and needs no main picture', () => {
  const activity = makeRound({
    kind: 'question',
    text: QUESTION,
    picture: null,
    count: 4,
    correct: 2,
  });
  const { audio, root, view } = mountActivity(activity);

  assert.ok(root, 'a question round must mount without a main picture');
  assert.equal(
    root.querySelector('.activity-listen-pick-picture'),
    null,
    'a question with no picture must not show a main picture',
  );
  const speaker = root.querySelector('.activity-listen-pick-speaker');
  assert.ok(speaker, 'a question round must show the speaker button');
  assert.equal(root.querySelectorAll('.activity-listen-pick-choice').length, 4);
  assert.deepEqual(spoken(audio), [QUESTION], 'the question must be spoken');

  speaker.click();
  assert.deepEqual(spoken(audio), [QUESTION, QUESTION]);

  view.destroy();
});

test('prep: a picture prompt says nothing and shows no speaker button', () => {
  const activity = makeRound({
    kind: 'picture',
    text: null,
    picture: 'assets/words/usfoor.svg',
    count: 3,
    correct: 0,
  });
  const { audio, calls, root, view } = mountActivity(activity);

  assert.ok(root, 'a picture round did not mount');
  assert.equal(
    root.querySelector('.activity-listen-pick-picture').getAttribute('src'),
    'assets/words/usfoor.svg',
  );
  assert.equal(
    root.querySelector('.activity-listen-pick-speaker'),
    null,
    'a picture round must not show a speaker before a choice is tapped',
  );
  assert.deepEqual(audio.events, [], 'a picture round must be silent before a tap');

  choice(root, 1).click();
  assert.deepEqual(calls, [], 'a wrong tap must not finish the round');
  assert.deepEqual(spoken(audio), [WRONG_FEEDBACK]);
  assert.equal(root.querySelector('.activity-listen-pick-speaker'), null);

  choice(root, 0).click();
  assert.deepEqual(calls, ['done']);
  assert.equal(spoken(audio).at(-1), PRAISE);
  assert.equal(spoken(audio).includes(QUESTION), false);

  view.destroy();
});

test('prep: a round may have 3 or 4 choices, exactly one right', () => {
  const three = makeRound({ count: 3 });
  const four = makeRound({ count: 4 });

  const valid = validatePrep(prepWith([three, four]), ANY);
  assert.equal(valid.ok, true, valid.errors.join('\n'));
  assert.equal(createListenPickGame(three).getChoices().length, 3);
  assert.equal(createListenPickGame(four).getChoices().length, 4);

  for (const count of [2, 5]) {
    const bad = makeRound({ count });
    assert.equal(validatePrep(prepWith([bad]), ANY).ok, false);
    assert.equal(createListenPickGame(bad), null);
  }

  const twoRight = makeRound({ count: 4 });
  twoRight.choices[1].correct = true;
  assert.equal(validatePrep(prepWith([twoRight]), ANY).ok, false);
  assert.equal(createListenPickGame(twoRight), null);

  const noRight = makeRound({ count: 4 });
  for (const entry of noRight.choices) {
    entry.correct = false;
  }
  assert.equal(validatePrep(prepWith([noRight]), ANY).ok, false);
  assert.equal(createListenPickGame(noRight), null);
});

test('prep: the validator refuses an unknown prompt kind and a picture prompt with text', () => {
  const validPicture = makeRound({ kind: 'picture', text: null, count: 3 });
  const validQuestion = makeRound({
    kind: 'question',
    text: QUESTION,
    picture: null,
    count: 4,
  });
  assert.equal(
    validatePrep(prepWith([validPicture, validQuestion]), ANY).ok,
    true,
    'the valid question/picture rounds were refused',
  );

  const unknown = makeRound({ kind: 'riddle', count: 3 });
  assert.equal(validatePrep(prepWith([unknown]), ANY).ok, false);

  const pictureWithText = makeRound({
    kind: 'picture',
    text: 'سِرّ',
    count: 3,
  });
  assert.equal(validatePrep(prepWith([pictureWithText]), ANY).ok, false);

  const wordWithoutText = makeRound({ kind: 'word', text: '', count: 3 });
  assert.equal(validatePrep(prepWith([wordWithoutText]), ANY).ok, false);

  const questionWithoutText = makeRound({
    kind: 'question',
    text: '',
    picture: null,
    count: 4,
  });
  assert.equal(validatePrep(prepWith([questionWithoutText]), ANY).ok, false);
});

test('prep: a game button shows the game\'s own picture', () => {
  const { document } = createFakeDom();
  const screen = document.createElement('section');
  screen.hidden = true;
  const gamesHost = document.createElement('div');
  screen.append(gamesHost);
  const gameScreen = document.createElement('section');
  gameScreen.hidden = true;
  const activityHost = document.createElement('div');
  const nextButton = document.createElement('button');
  nextButton.hidden = true;
  gameScreen.append(activityHost, nextButton);
  document.body.append(screen, gameScreen);

  const data = {
    version: 1,
    groups: [
      {
        id: 'play',
        games: [
          {
            id: 'game-picture',
            picture: 'assets/words/inab.svg',
            activities: [
              {
                type: 'listen-pick',
                data: makeRound({ picture: 'assets/words/mawz.svg' }),
              },
            ],
          },
        ],
      },
    ],
  };
  const store = {
    state: { prepDone: [] },
    getState() {
      return this.state;
    },
    update(change) {
      this.state = change(this.state);
    },
  };
  const prep = createPrepScreen({
    document,
    screen,
    gamesHost,
    gameScreen,
    activityHost,
    nextButton,
    store,
    audio: makeAudio(),
    data,
    showScreen(name) {
      screen.hidden = name !== 'prep';
      gameScreen.hidden = name !== 'prepGame';
    },
  });

  prep.open();
  const button = gamesHost.querySelector('.prep-game-button');
  assert.ok(button, 'the prep game button is missing');
  assert.equal(
    button.querySelector('img').getAttribute('src'),
    'assets/words/inab.svg',
    'the game button must use game.picture instead of the first round picture',
  );

  const missing = JSON.parse(JSON.stringify(data));
  missing.groups[0].games[0].picture = 'assets/words/not-there.svg';
  assert.equal(
    validatePrep(missing, {
      pictureExists: (path) => path !== 'assets/words/not-there.svg',
      clipExists: () => true,
    }).ok,
    false,
    'a missing game picture must be refused by the validator',
  );
});
