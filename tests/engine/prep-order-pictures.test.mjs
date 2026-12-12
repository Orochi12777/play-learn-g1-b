import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FakeDocument } from '../support/fake-dom.mjs';
import { mount } from '../../docs/activities/order-pictures/activity-order-pictures.js';
import {
  PRAISE,
  createOrderPicturesGame,
} from '../../docs/activities/order-pictures/activity-order-pictures-logic.js';
import { validatePrep } from '../../docs/engine/prep-data.js';

const here = dirname(fileURLToPath(import.meta.url));
const docs = resolve(here, '../..', 'docs');
const readDocs = (relativePath) => readFileSync(resolve(docs, relativePath), 'utf8');
const prep = JSON.parse(readDocs('data/prep.json'));
const PROMPT = { kind: 'question', text: 'رَتِّبِ الصُّوَرَ' };
const THREE = [
  'assets/words/seq-sprout.svg',
  'assets/words/seq-plant.svg',
  'assets/words/seq-flower.svg',
];
const FOUR = [
  'assets/words/seq-egg.svg',
  'assets/words/seq-hatch.svg',
  'assets/words/seq-chick.svg',
  'assets/words/seq-flower.svg',
];

function mountRound(pictures, randomValue = 1) {
  const document = new FakeDocument();
  const container = document.createElement('div');
  document.body.append(container);
  const spoken = [];
  const api = {
    speak(input) {
      spoken.push(input);
      return Promise.resolve();
    },
    cancelSpeech() {},
    onDone: null,
    random() {
      return randomValue;
    },
    asset(path) {
      return path;
    },
    direction: 'rtl',
  };
  let done = 0;
  api.onDone = () => {
    done += 1;
  };
  const view = mount(container, { prompt: PROMPT, pictures }, api);
  const root = container.querySelector('.activity-order-pictures');
  assert.ok(root, 'the order-pictures activity is not mounted');
  return {
    container,
    root,
    spoken,
    done: () => done,
    view,
    tiles: () => root.querySelectorAll('.activity-order-pictures-tile'),
    slots: () => root.querySelectorAll('.activity-order-pictures-slot'),
  };
}

function tileFor(harness, picture) {
  return harness
    .tiles()
    .find((button) => {
      const image = button.querySelector('img');
      return image && image.src === picture;
    });
}

function tileSources(harness) {
  return harness.tiles().map((button) => {
    const image = button.querySelector('img');
    return image ? image.src : null;
  });
}

test('order-pictures: tapping the tiles in order finishes the round once', () => {
  const harness = mountRound(THREE);
  assert.equal(harness.tiles().length, 3);
  assert.equal(harness.slots().length, 3);
  assert.equal(harness.root.dataset.done, undefined);
  assert.deepEqual(harness.spoken, [], 'nothing is spoken before a tap');

  for (const picture of THREE) {
    const tile = tileFor(harness, picture);
    assert.ok(tile, `no tile for ${picture}`);
    tile.click();
  }

  assert.equal(harness.root.dataset.done, 'true', 'the round did not finish');
  assert.equal(harness.done(), 1, 'onDone was not called exactly once');
  assert.ok(harness.spoken.includes(PRAISE), 'the praise was not spoken');
  for (const slot of harness.slots()) {
    assert.equal(slot.dataset.filled, 'true', 'a slot stayed empty');
  }
  for (const tile of harness.tiles()) {
    assert.equal(tile.dataset.placed, 'true', 'a tile was not marked placed');
  }

  for (const tile of harness.tiles()) {
    tile.click();
  }
  assert.equal(harness.done(), 1, 'a placed tile finished the round again');
});

test('order-pictures: a wrong tile places nothing, shows the gentle hint and never ends the round', () => {
  const harness = mountRound(FOUR);
  const wrong = harness
    .tiles()
    .find((button) => button.querySelector('img').src !== FOUR[0]);
  assert.ok(wrong, 'there is no possibly-wrong tile');

  wrong.click();

  assert.equal(harness.root.dataset.done, undefined, 'a wrong tile ended the round');
  assert.equal(harness.done(), 0, 'a wrong tile called onDone');
  for (const slot of harness.slots()) {
    assert.equal(slot.dataset.filled, 'false', 'a wrong tile was placed in a slot');
  }
  assert.equal(harness.root.dataset.feedback, 'wrong', 'the gentle hint is not shown');
  assert.ok(wrong.classList.contains('wrong'), 'the wrong tile is not marked for the hint');
  assert.equal(wrong.dataset.placed, 'false', 'a wrong tile was marked placed');
  assert.ok(harness.spoken.includes(PROMPT.text), 'the prompt was not spoken after the tap');
  assert.equal(
    harness.spoken.some((phrase) => phrase.includes('حاول')),
    false,
    'a failure sound was spoken after a wrong tile',
  );

  for (const picture of FOUR) {
    const tile = tileFor(harness, picture);
    assert.ok(tile, `no tile for ${picture}`);
    tile.click();
  }
  assert.equal(harness.root.dataset.done, 'true', 'the round did not go on after a wrong tile');
  assert.equal(harness.done(), 1, 'onDone was not called exactly once');
});

test('order-pictures: the tiles never start in the right order', () => {
  for (const pictures of [THREE, FOUR]) {
    for (const randomValue of [0, 0.25, 0.5, 0.75, 1]) {
      const game = createOrderPicturesGame(
        { prompt: PROMPT, pictures },
        { random: () => randomValue },
      );
      assert.ok(game, `the game did not mount at random ${randomValue}`);
      assert.notDeepEqual(
        game.getState().tiles.map((tile) => tile.picture),
        pictures,
        `the tiles started solved at random ${randomValue}`,
      );
    }

    const harness = mountRound(pictures, 1);
    assert.notDeepEqual(
      tileSources(harness),
      pictures,
      'the mounted tiles started in the right order',
    );
    harness.view.destroy();
  }
});

function orderRound(pictures) {
  return {
    type: 'order-pictures',
    data: { prompt: { ...PROMPT }, pictures: pictures.slice() },
  };
}

function prepWith(rounds) {
  return {
    version: 1,
    groups: [
      {
        id: 'play',
        games: [
          {
            id: 'g5-sample',
            picture: 'assets/words/seq-sprout.svg',
            activities: rounds,
          },
        ],
      },
      { id: 'stories', games: [] },
    ],
  };
}

test('prep: the validator accepts order-pictures with 3 or 4 existing pictures and a clip for its prompt', () => {
  const pictures = new Set([...THREE, ...FOUR]);
  const validate = (data) =>
    validatePrep(data, {
      pictureExists: (path) => pictures.has(path),
      clipExists: (text) => text === PROMPT.text,
    });

  assert.equal(validate(prepWith([orderRound(THREE), orderRound(FOUR)])).ok, true);

  const two = validate(prepWith([orderRound(THREE.slice(0, 2))]));
  assert.equal(two.ok, false, 'two pictures were accepted');

  const five = validate(prepWith([orderRound([...THREE, FOUR[0], FOUR[1]])]));
  assert.equal(five.ok, false, 'five pictures were accepted');

  const repeated = validate(prepWith([orderRound([THREE[0], THREE[1], THREE[0]])]));
  assert.equal(repeated.ok, false, 'a repeated picture was accepted');

  const missing = validate(
    prepWith([orderRound([THREE[0], THREE[1], 'assets/words/not-real.svg'])]),
  );
  assert.equal(missing.ok, false, 'a missing picture was accepted');

  const noClip = validatePrep(prepWith([orderRound(THREE)]), {
    pictureExists: (path) => pictures.has(path),
    clipExists: () => false,
  });
  assert.equal(noClip.ok, false, 'a prompt with no clip was accepted');

  const manifest = JSON.parse(readDocs('audio/manifest.json'));
  const clips = new Set(manifest.clips.map((clip) => clip.text));
  const real = validatePrep(prep, {
    pictureExists: (path) =>
      typeof path === 'string' &&
      !/^(?:[a-z][a-z0-9+.-]*:|\/\/|\/)/i.test(path) &&
      existsSync(resolve(docs, path)),
    clipExists: (text) => clips.has(text),
  });
  assert.equal(real.ok, true, real.errors.join('\n'));

  const playGames = prep.groups.find((group) => group.id === 'play').games;
  assert.deepEqual(
    playGames.map((game) => game.id),
    ['g1-hear-pick', 'g3-odd-one', 'g4-match', 'g5-order', 'g6-trace', 'g7-colours'],
  );
  const sample = playGames.find((game) => game.id === 'g5-order');
  assert.equal(sample.picture, 'assets/words/seq-sprout.svg');
  assert.equal(sample.activities.length, 4);
  for (const activity of sample.activities) {
    assert.equal(activity.type, 'order-pictures');
    assert.equal(activity.data.pictures.length, 3);
  }
});
