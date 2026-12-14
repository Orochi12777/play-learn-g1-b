// P1 step 2 (30b): the activity registry, and the lesson screen opening only a
// lesson whose activity list it can play.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createFakeDom } from '../support/fake-dom.mjs';
import {
  DEFAULT_ACTIVITY_REGISTRY,
  createActivityRegistry,
} from '../../docs/engine/activity-registry.js';
import {
  DEFAULT_ACTIVITY_MODULES,
  createLessonScreen,
} from '../../docs/engine/lesson-screen.js';
import { mount as mountListenPick } from '../../docs/activities/listen-pick/activity-listen-pick.js';
import { mount as mountTrace } from '../../docs/activities/trace/activity-trace.js';
import { mount as mountBuildWord } from '../../docs/activities/build-word/activity-build-word.js';
import { mount as mountVowelsMadd } from '../../docs/activities/vowels-madd/activity-vowels-madd.js';
import { mount as mountOrderPictures } from '../../docs/activities/order-pictures/activity-order-pictures.js';
import { mount as mountStory } from '../../docs/activities/story/activity-story.js';
import { mount as mountChant } from '../../docs/activities/chant/activity-chant.js';

const here = dirname(fileURLToPath(import.meta.url));
const DATA = JSON.parse(
  readFileSync(resolve(here, '../../docs/data/lessons/u1-meem.json'), 'utf8'),
);

// Written out on purpose: today's seven types and their mounts.
const EXPECTED = [
  ['listen-pick', mountListenPick],
  ['trace', mountTrace],
  ['build-word', mountBuildWord],
  ['vowels-madd', mountVowelsMadd],
  ['order-pictures', mountOrderPictures],
  ['story', mountStory],
  ['chant', mountChant],
];

function copy(value) {
  return JSON.parse(JSON.stringify(value));
}

test('registry: the default registry holds today\'s seven types and their mounts', () => {
  assert.deepEqual(
    DEFAULT_ACTIVITY_REGISTRY.types(),
    EXPECTED.map(([type]) => type),
  );
  for (const [type, mount] of EXPECTED) {
    assert.equal(DEFAULT_ACTIVITY_REGISTRY.has(type), true, `${type} is not registered`);
    const entry = DEFAULT_ACTIVITY_REGISTRY.get(type);
    assert.ok(entry, `${type} has no entry`);
    assert.equal(entry.mount, mount, `${type} is registered with another mount`);
    assert.equal(entry.mount.length, 3, `${type}.mount must take (container, data, api)`);
  }
});

test('registry: an unknown type is not there', () => {
  for (const type of ['spell-word', '', 'Trace', 'constructor', '__proto__', 'toString', undefined, null, 7, {}]) {
    assert.equal(DEFAULT_ACTIVITY_REGISTRY.get(type), null, `get(${String(type)}) is not null`);
    assert.equal(DEFAULT_ACTIVITY_REGISTRY.has(type), false, `has(${String(type)}) is true`);
  }
});

test('registry: it is frozen and types() is a copy', () => {
  const registry = DEFAULT_ACTIVITY_REGISTRY;
  assert.equal(Object.isFrozen(registry), true, 'the registry is not frozen');
  assert.throws(() => {
    registry.get = () => null;
  }, TypeError);
  assert.throws(() => {
    registry.extra = 1;
  }, TypeError);
  const entry = registry.get('trace');
  assert.equal(Object.isFrozen(entry), true, 'a registry entry is not frozen');
  assert.throws(() => {
    entry.mount = () => null;
  }, TypeError);
  assert.equal(registry.get('trace').mount, mountTrace);

  const types = registry.types();
  types.push('spell-word');
  types.length = 0;
  assert.deepEqual(registry.types(), EXPECTED.map(([type]) => type));
  assert.equal(registry.has('spell-word'), false);
});

test('registry: createActivityRegistry takes a list or a table and refuses a broken one', () => {
  const mountA = (container, data, api) => ({ destroy() {} });
  const mountB = (container, data, api) => ({ destroy() {} });

  const fromList = createActivityRegistry([
    { type: 'b', mount: mountB },
    { type: 'a', mount: mountA },
  ]);
  assert.deepEqual(fromList.types(), ['b', 'a']);
  assert.equal(fromList.get('a').mount, mountA);
  assert.equal(fromList.get('trace'), null);
  assert.equal(Object.isFrozen(fromList), true);

  const fromTable = createActivityRegistry({ a: { mount: mountA }, b: { mount: mountB } });
  assert.deepEqual(fromTable.types(), ['a', 'b']);
  assert.equal(fromTable.get('b').mount, mountB);

  assert.throws(() => createActivityRegistry([{ type: 'a', mount: mountA }, { type: 'a', mount: mountB }]), TypeError);
  assert.throws(() => createActivityRegistry([{ type: '', mount: mountA }]), TypeError);
  assert.throws(() => createActivityRegistry([{ mount: mountA }]), TypeError);
  assert.throws(() => createActivityRegistry([{ type: 'a' }]), TypeError);
  assert.throws(() => createActivityRegistry([null]), TypeError);
  assert.throws(() => createActivityRegistry(null), TypeError);
});

test('registry: DEFAULT_ACTIVITY_MODULES is built from the registry', () => {
  assert.deepEqual(Object.keys(DEFAULT_ACTIVITY_MODULES), DEFAULT_ACTIVITY_REGISTRY.types());
  assert.equal(Object.isFrozen(DEFAULT_ACTIVITY_MODULES), true);
  for (const [type, mount] of EXPECTED) {
    assert.equal(DEFAULT_ACTIVITY_MODULES[type].mount, mount);
  }
});

function makeScreen(options = {}) {
  const { document } = createFakeDom();
  const screenEl = document.createElement('section');
  const activityHost = document.createElement('div');
  const pictureHost = document.createElement('div');
  const actionsHost = document.createElement('div');
  screenEl.append(activityHost, pictureHost, actionsHost);
  document.body.append(screenEl);
  const log = [];
  const modules = {};
  for (const [type] of EXPECTED) {
    modules[type] = {
      mount(container, data, api) {
        log.push({ type, data, api });
        return { destroy() {} };
      },
    };
  }
  const screenView = createLessonScreen({
    document,
    screen: screenEl,
    activityHost,
    actionsHost,
    pictureHost,
    audio: { speak: () => Promise.resolve({ status: 'done' }), cancel() {} },
    modules,
    random: () => 0,
    onQuiz: () => {},
    ...options,
  });
  return { screenEl, activityHost, actionsHost, pictureHost, screenView, log };
}

function assertNotOpened(harness, lesson, label) {
  assert.equal(harness.screenView.open(lesson), false, `${label} was opened`);
  assert.equal(harness.log.length, 0, `${label}: an activity was mounted`);
  assert.equal(harness.activityHost.children.length, 0, `${label}: something is on the screen`);
  assert.equal(harness.actionsHost.children.length, 0, `${label}: a button is on the screen`);
  assert.equal(harness.screenEl.dataset.step, undefined, `${label}: a step is shown`);
  assert.equal(harness.pictureHost.hidden, false, `${label}: the lesson picture was hidden`);
  assert.equal(harness.screenView.getStep(), null);
}

test('lesson: a lesson whose list is missing, empty or names an unknown type is not opened', () => {
  const missing = copy(DATA);
  delete missing.activities;
  assertNotOpened(makeScreen(), missing, 'a lesson without activities');

  const empty = copy(DATA);
  empty.activities = [];
  assertNotOpened(makeScreen(), empty, 'a lesson with an empty list');

  const unknown = copy(DATA);
  unknown.activities.splice(2, 0, { type: 'spell-word', data: { picture: 'assets/home.svg' } });
  assertNotOpened(makeScreen(), unknown, 'a lesson naming an unknown type');

  const keyed = copy(DATA);
  keyed.activities = Object.fromEntries(keyed.activities.map((entry) => [entry.type, entry.data]));
  assertNotOpened(makeScreen(), keyed, 'a lesson in the old keyed shape');

  const noData = copy(DATA);
  delete noData.activities[3].data;
  assertNotOpened(makeScreen(), noData, 'a lesson with an entry without data');

  const badEntry = copy(DATA);
  badEntry.activities[1] = 'trace';
  assertNotOpened(makeScreen(), badEntry, 'a lesson with an entry that is not an object');

  for (const value of [null, undefined, 'lesson', 42, []]) {
    assertNotOpened(makeScreen(), value, `the lesson ${JSON.stringify(value)}`);
  }

  // a type the screen's registry lacks: the default four, without trace
  const withoutTrace = createActivityRegistry(
    EXPECTED.filter(([type]) => type !== 'trace').map(([type]) => ({
      type,
      mount: () => ({ destroy() {} }),
    })),
  );
  assertNotOpened(makeScreen({ registry: withoutTrace }), copy(DATA), 'a lesson with a type this registry lacks');

  // the same screen still opens the real lesson
  const harness = makeScreen();
  assert.equal(harness.screenView.open(copy(DATA)), true);
  assert.equal(harness.log.length, 1);
  assert.equal(harness.log[0].type, 'listen-pick');
});

test('lesson: a lesson missing a required activity or repeating one is not opened', () => {
  // Before 30b the screen refused a lesson missing any of the four types.
  const missingType = copy(DATA);
  missingType.activities = missingType.activities.filter(
    (entry) => entry.type !== 'trace',
  );
  assertNotOpened(makeScreen(), missingType, 'a lesson missing trace');

  // A repeated type is refused, not mounted twice.
  const repeated = copy(DATA);
  repeated.activities.push({
    type: 'listen-pick',
    data: copy(DATA.activities[0].data),
  });
  assertNotOpened(makeScreen(), repeated, 'a lesson with listen-pick twice');

  // The same screen still opens the real lesson.
  const harness = makeScreen();
  assert.equal(harness.screenView.open(copy(DATA)), true);
  assert.equal(harness.log.length, 1);
  assert.equal(harness.log[0].type, 'listen-pick');
});

test('lesson: an open lesson that is replaced by a refused one is closed', () => {
  const harness = makeScreen();
  assert.equal(harness.screenView.open(copy(DATA)), true);
  assert.equal(harness.screenEl.dataset.step, 'listen-pick');
  const empty = copy(DATA);
  empty.activities = [];
  assert.equal(harness.screenView.open(empty), false);
  assert.equal(harness.screenEl.dataset.step, undefined);
  assert.equal(harness.activityHost.children.length, 0);
  assert.equal(harness.actionsHost.children.length, 0);
  assert.equal(harness.pictureHost.hidden, false);
});
