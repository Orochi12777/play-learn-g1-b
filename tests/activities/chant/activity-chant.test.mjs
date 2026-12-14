import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createFakeDom } from '../../support/fake-dom.mjs';
import {
  DEFAULT_ACTIVITY_REGISTRY,
  createActivityRegistry,
} from '../../../docs/engine/activity-registry.js';
import { mount as mountChant } from '../../../docs/activities/chant/activity-chant.js';
import {
  CHANT_MAX_LINES,
  CHANT_MIN_LINES,
  createChantGame,
  normaliseChant,
} from '../../../docs/activities/chant/activity-chant-logic.js';

const here = dirname(fileURLToPath(import.meta.url));
const UNITS = JSON.parse(
  readFileSync(resolve(here, '../../fixtures/units.json'), 'utf8'),
);
const CHANT = UNITS.units[0].opening.activities[0].data;

function chantData() {
  return JSON.parse(JSON.stringify(CHANT));
}

function setup(data = chantData()) {
  const { document, container } = createFakeDom();
  const spoken = [];
  const assetCalls = [];
  const events = [];
  let doneCount = 0;
  const api = {
    speak(input) {
      spoken.push(input);
      events.push({ type: 'speak', input });
      return Promise.resolve({ status: 'done' });
    },
    cancelSpeech() {
      events.push({ type: 'cancel' });
    },
    onDone() {
      doneCount += 1;
      events.push({ type: 'done' });
    },
    random() {
      return 0.5;
    },
    asset(path) {
      assetCalls.push(path);
      return `resolved/${path}`;
    },
    direction: 'rtl',
  };
  const view = mountChant(container, data, api);
  return {
    document,
    container,
    spoken,
    assetCalls,
    events,
    api,
    view,
    doneCount: () => doneCount,
    root: () => container.querySelector('.activity-chant'),
  };
}

test('chant: lines show one at a time, each with its picture, in order', () => {
  const harness = setup();
  const root = harness.root();
  assert.ok(root, 'the chant root was not mounted');
  assert.equal(root.getAttribute('data-activity'), 'chant');
  const lines = CHANT.lines;

  for (let index = 0; index < lines.length; index += 1) {
    const lineElements = root.querySelectorAll('.activity-chant-line');
    assert.equal(lineElements.length, 1, 'the chant showed more than one line at a time');
    const lineElement = lineElements[0];
    assert.equal(lineElement.dataset.index, String(index));
    assert.equal(lineElement.getAttribute('data-index'), String(index));
    const images = lineElement.querySelectorAll('img');
    assert.equal(images.length, 1, 'the line must hold one picture');
    assert.equal(images[0].getAttribute('src'), `resolved/${lines[index].picture}`);
    assert.ok(harness.assetCalls.includes(lines[index].picture));
    assert.ok(
      lineElement.textContent.includes(lines[index].text),
      `line ${index} does not hold its text`,
    );

    const again = root.querySelector('.activity-chant-again');
    const next = root.querySelector('.activity-chant-next');
    assert.ok(again, 'the replay button is missing');
    assert.ok(next, 'the next button is missing');
    assert.ok(again.classList.contains('touch-target'));
    assert.ok(next.classList.contains('touch-target'));
    assert.equal(again.querySelectorAll('img').length, 1);
    assert.equal(next.querySelectorAll('img').length, 1);
    assert.equal(next.textContent, '', 'the next button must be a picture, not words');

    if (index < lines.length - 1) {
      next.click();
    }
  }

  const cancelsBeforeDestroy = harness.events.filter((event) => event.type === 'cancel').length;
  harness.view.destroy();
  assert.equal(harness.container.querySelector('.activity-chant'), null);
  assert.equal(harness.container.children.length, 0, 'destroy left an element behind');
  const cancelsAfterDestroy = harness.events.filter((event) => event.type === 'cancel').length;
  assert.ok(cancelsAfterDestroy > cancelsBeforeDestroy, 'destroy did not cancel speech');
});

test('chant: each line is spoken once when it shows and again on the replay button', () => {
  const harness = setup();
  const root = harness.root();
  const lines = CHANT.lines;

  assert.deepEqual(harness.spoken, [lines[0].text], 'the first line must be spoken once on show');

  for (let index = 0; index < lines.length; index += 1) {
    assert.equal(harness.spoken.at(-1), lines[index].text);
    const countBeforeReplay = harness.spoken.length;
    const replay = root.querySelector('.activity-chant-again');
    replay.click();
    assert.equal(harness.spoken.length, countBeforeReplay + 1, 'replay must speak exactly once');
    assert.equal(harness.spoken.at(-1), lines[index].text, 'replay spoke the wrong line');
    assert.equal(
      harness.spoken.slice(-1)[0],
      lines[index].text,
      'the spoken input must be the line text, not an audio key',
    );

    if (index < lines.length - 1) {
      const countBeforeNext = harness.spoken.length;
      root.querySelector('.activity-chant-next').click();
      assert.equal(
        harness.spoken.length,
        countBeforeNext + 1,
        'showing the next line must speak it exactly once',
      );
      assert.equal(harness.spoken.at(-1), lines[index + 1].text);
    }
  }

  assert.ok(
    harness.spoken.every((text) => lines.some((line) => line.text === text)),
    'only line texts may be spoken',
  );
  harness.view.destroy();
});

test('chant: next after the last line ends the chant once', () => {
  const harness = setup();
  const root = harness.root();
  const lines = CHANT.lines;

  for (let index = 0; index < lines.length - 1; index += 1) {
    assert.equal(root.dataset.done, undefined);
    assert.equal(harness.doneCount(), 0);
    root.querySelector('.activity-chant-next').click();
  }

  assert.equal(root.querySelector('.activity-chant-line').dataset.index, String(lines.length - 1));
  assert.equal(root.dataset.done, undefined, 'the chant ended before the last next');
  assert.equal(harness.doneCount(), 0, 'onDone ran before the last next');

  const spokenBeforeEnd = harness.spoken.length;
  root.querySelector('.activity-chant-next').click();
  assert.equal(root.dataset.done, 'true');
  assert.equal(root.getAttribute('data-done'), 'true');
  assert.equal(harness.doneCount(), 1, 'onDone must be called exactly once');
  assert.equal(harness.spoken.length, spokenBeforeEnd, 'nothing else may be spoken at the end');

  root.querySelector('.activity-chant-next').click();
  assert.equal(harness.doneCount(), 1, 'onDone was called twice');
  assert.equal(harness.spoken.length, spokenBeforeEnd, 'a repeated next must stay silent');
  harness.view.destroy();
});

test('chant: bad data mounts nothing and never throws', () => {
  const goodLine = { text: 'سَطْرٌ', picture: 'assets/words/maama.svg' };
  const badInputs = [
    null,
    undefined,
    'chant',
    42,
    {},
    { picture: 'x' },
    { picture: 'x', lines: [] },
    { picture: 'x', lines: 'nope' },
    { picture: 'x', lines: [goodLine, goodLine] },
    {
      picture: 'x',
      lines: Array.from({ length: CHANT_MAX_LINES + 1 }, () => ({ ...goodLine })),
    },
    { picture: 'x', lines: [goodLine, { picture: 'p' }, goodLine] },
    { picture: 'x', lines: [goodLine, { text: 't' }, goodLine] },
    { picture: 'x', lines: [goodLine, null, goodLine] },
  ];

  for (const data of badInputs) {
    const { container } = createFakeDom();
    let spoke = 0;
    const api = {
      speak() {
        spoke += 1;
        return Promise.resolve();
      },
      cancelSpeech() {},
      onDone() {},
      asset(path) {
        return path;
      },
      direction: 'rtl',
    };
    let view;
    assert.doesNotThrow(() => {
      view = mountChant(container, data, api);
    }, `mount threw for ${JSON.stringify(data)}`);
    assert.equal(container.children.length, 0, 'bad data mounted something');
    assert.equal(container.querySelector('.activity-chant'), null);
    assert.equal(spoke, 0, 'bad data spoke');
    assert.doesNotThrow(() => view.destroy());
  }

  const min = {
    picture: 'cover.svg',
    lines: Array.from({ length: CHANT_MIN_LINES }, () => ({ ...goodLine })),
  };
  assert.ok(normaliseChant(min), 'a three-line chant must be accepted');
  const max = {
    picture: 'cover.svg',
    lines: Array.from({ length: CHANT_MAX_LINES }, () => ({ ...goodLine })),
  };
  assert.ok(normaliseChant(max), 'a six-line chant must be accepted');
  assert.equal(normaliseChant(chantData()) !== null, true);
  const game = createChantGame(chantData());
  assert.ok(game, 'the fixture chant must make a game');
  assert.equal(game.getCurrent().text, CHANT.lines[0].text);
  const last = game.next();
  assert.equal(last.status, 'shown');
  assert.equal(game.getCurrent().text, CHANT.lines[1].text);
  assert.equal(createChantGame({ picture: 'x', lines: [] }), null);
});

test('chant: the registry knows the chant activity', () => {
  assert.equal(DEFAULT_ACTIVITY_REGISTRY.has('chant'), true);
  assert.ok(DEFAULT_ACTIVITY_REGISTRY.types().includes('chant'));
  const entry = DEFAULT_ACTIVITY_REGISTRY.get('chant');
  assert.ok(entry, 'chant has no registry entry');
  assert.equal(entry.type, 'chant');
  assert.equal(entry.mount, mountChant);
  assert.equal(entry.mount.length, 3);
  assert.equal(Object.isFrozen(entry), true);

  const custom = createActivityRegistry([{ type: 'chant', mount: mountChant }]);
  assert.equal(custom.get('chant').mount, mountChant);
});
