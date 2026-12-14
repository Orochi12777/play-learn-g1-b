// P1 step 1 (30a): the activity contract. An activity is mounted with only
// (container, its own data, api); the api is frozen and has exactly six
// members; an activity imports nothing but its own logic; a closed api does
// nothing; and the child hears exactly what they heard before this step.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createFakeDom } from '../support/fake-dom.mjs';
import { activityData } from '../support/lesson-activities.mjs';
import {
  DEFAULT_ACTIVITY_MODULES,
  createLessonScreen,
} from '../../docs/engine/lesson-screen.js';
import {
  ACTIVITY_API_KEYS,
  closeActivityApi,
  createActivityApi,
} from '../../docs/engine/activity-api.js';
import { mount as mountListenPick } from '../../docs/activities/listen-pick/activity-listen-pick.js';
import { mount as mountTrace } from '../../docs/activities/trace/activity-trace.js';
import { mount as mountBuildWord } from '../../docs/activities/build-word/activity-build-word.js';
import { mount as mountVowelsMadd } from '../../docs/activities/vowels-madd/activity-vowels-madd.js';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const docs = resolve(root, 'docs');
const DATA = JSON.parse(
  readFileSync(resolve(docs, 'data/lessons/u1-meem.json'), 'utf8'),
);
const SPEECH = JSON.parse(
  readFileSync(resolve(here, '../fixtures/u1-meem-activity-speech.json'), 'utf8'),
);

// Written out on purpose: a change to the order or to the api must fail here.
const ORDER = ['listen-pick', 'trace', 'build-word', 'vowels-madd'];
const REGISTRY_ORDER = [...ORDER, 'order-pictures', 'story', 'chant'];
const API_KEYS = ['speak', 'cancelSpeech', 'onDone', 'random', 'asset', 'direction'];
const CANCEL = '(cancel)';

function settle() {
  return new Promise((resolveSettle) => setImmediate(resolveSettle));
}

function makeAudio() {
  const events = [];
  return {
    events,
    cancel() {
      events.push(CANCEL);
    },
    speak(input) {
      events.push(input);
      return Promise.resolve({ status: 'done' });
    },
  };
}

// speak() stays pending until the test finishes it, like a real clip playing.
function makeHeldAudio() {
  const events = [];
  const pending = [];
  return {
    events,
    cancel() {
      events.push(CANCEL);
    },
    speak(input) {
      events.push(input);
      return new Promise((resolveSpeech) => pending.push(resolveSpeech));
    },
    async finishAll() {
      for (let round = 0; round < 10; round += 1) {
        for (const finish of pending.splice(0)) {
          finish({ status: 'done' });
        }
        await settle();
      }
    },
  };
}

function makeRecordingModules(log) {
  const modules = {};
  for (const name of ORDER) {
    modules[name] = {
      mount(...args) {
        const [container] = args;
        const element = container.ownerDocument.createElement('div');
        element.dataset.activity = name;
        container.append(element);
        const entry = { name, args, api: args[2], destroyed: 0 };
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

function makeScreen({ modules, audio, random = () => 0, drawable = false }) {
  const { document } = createFakeDom();
  if (drawable) {
    // A laid-out surface: viewBox units are screen pixels (1 px per unit).
    const createElementNS = document.createElementNS.bind(document);
    document.createElementNS = (namespace, tagName) => {
      const element = createElementNS(namespace, tagName);
      element.getScreenCTM = () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 });
      element.setPointerCapture = () => {};
      element.releasePointerCapture = () => {};
      return element;
    };
  }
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
  const screenView = createLessonScreen({
    document,
    screen: screenEl,
    activityHost,
    actionsHost,
    pictureHost,
    audio,
    modules,
    random,
    onQuiz: () => {},
  });
  return { document, screenEl, activityHost, actionsHost, pictureHost, screenView };
}

function nextButton(harness) {
  return harness.actionsHost.querySelector('#next-activity-button');
}

function clickNext(harness) {
  const button = nextButton(harness);
  assert.ok(button, 'the next button is missing');
  button.click();
}

function assertApiShape(api, label = 'the api') {
  assert.ok(api && typeof api === 'object', `${label} is not an object`);
  assert.equal(Object.isFrozen(api), true, `${label} is not frozen`);
  assert.deepEqual(
    Reflect.ownKeys(api).map(String).sort(),
    [...API_KEYS].sort(),
    `${label} must have exactly ${API_KEYS.join(', ')}`,
  );
  for (const key of API_KEYS.filter((name) => name !== 'direction')) {
    assert.equal(typeof api[key], 'function', `${label}.${key} is not a function`);
  }
  assert.equal(api.direction, 'rtl');
}

test('contract: an activity is mounted with only (container, its own data, api)', () => {
  const log = [];
  const audio = makeAudio();
  const harness = makeScreen({ modules: makeRecordingModules(log), audio });
  assert.equal(harness.screenView.open(DATA), true);

  const apis = [];
  for (let index = 0; index < ORDER.length; index += 1) {
    const name = ORDER[index];
    const entry = log.at(-1);
    assert.equal(entry.name, name);
    assert.equal(entry.args.length, 3, `${name} was mounted with ${entry.args.length} arguments`);
    const [container, data, api] = entry.args;
    assert.equal(container, harness.activityHost, `${name} got another container`);
    assert.equal(data, activityData(DATA, name), `${name} did not get its own entry's data itself`);
    assert.notEqual(data, DATA, `${name} got the whole lesson`);
    assert.equal('activities' in data, false, `${name} got the whole lesson`);
    assertApiShape(api, `the ${name} api`);
    for (const key of Reflect.ownKeys(api)) {
      assert.notEqual(api[key], audio, `the ${name} api hands out the audio module`);
      assert.notEqual(api[key], DATA, `the ${name} api hands out the lesson`);
    }
    apis.push(api);
    api.onDone();
    if (index < ORDER.length - 1) {
      clickNext(harness);
    }
  }
  assert.equal(new Set(apis).size, ORDER.length, 'every mount must get its own api');
  assert.equal(harness.screenEl.dataset.step, 'quiz-ready');

  for (const name of ORDER) {
    assert.equal(
      DEFAULT_ACTIVITY_MODULES[name].mount.length,
      3,
      `${name}.mount must take (container, data, api)`,
    );
  }
});

test('contract: the activity api is frozen and has exactly speak, cancelSpeech, onDone, random, asset, direction', () => {
  const calls = [];
  const played = Promise.resolve({ status: 'done' });
  const audio = {
    speak(input) {
      calls.push(['speak', input]);
      return played;
    },
    cancel() {
      calls.push(['cancel']);
    },
    hasArabicVoice() {
      return Promise.resolve(true);
    },
  };
  let done = 0;
  const values = [0.25, 0.75];
  const api = createActivityApi({
    audio,
    onDone: () => {
      done += 1;
    },
    random: () => values.shift(),
  });

  assertApiShape(api);
  assert.deepEqual([...ACTIVITY_API_KEYS].sort(), [...API_KEYS].sort());
  for (const key of Reflect.ownKeys(api)) {
    assert.notEqual(api[key], audio, 'the api hands out the audio module');
  }

  assert.equal(api.speak('مَ'), played, 'speak must return what audio.speak returns');
  assert.deepEqual(calls, [['speak', 'مَ']], 'speak must not cancel by itself');
  api.cancelSpeech();
  assert.deepEqual(calls, [['speak', 'مَ'], ['cancel']]);
  api.onDone();
  assert.equal(done, 1);
  assert.equal(api.random(), 0.25);
  assert.equal(api.random(), 0.75);
  assert.equal(api.asset('assets/words/mawz.svg'), 'assets/words/mawz.svg');
  assert.equal(api.asset('assets/lessons/u1-meem.svg'), 'assets/lessons/u1-meem.svg');
  assert.equal(api.direction, 'rtl');

  assert.throws(() => {
    api.speak = () => null;
  }, TypeError);
  assert.throws(() => {
    api.store = {};
  }, TypeError);
  assert.throws(() => {
    delete api.onDone;
  }, TypeError);
  assert.equal(api.store, undefined);
  assert.equal(api.audio, undefined);
  assert.equal(api.lesson, undefined);

  const plain = createActivityApi({ audio: { speak: () => 'said', cancel() {} } });
  assert.equal(plain.speak('مَ'), 'said');

  const bare = createActivityApi();
  assertApiShape(bare, 'an api without audio');
  assert.equal(bare.speak('مَ'), null);
  assert.doesNotThrow(() => bare.cancelSpeech());
  assert.doesNotThrow(() => bare.onDone());
  const value = bare.random();
  assert.ok(value >= 0 && value < 1, 'without random the api uses Math.random');
  assert.equal(bare.asset('assets/start.svg'), 'assets/start.svg');
});

// Every import of one source file: static, re-export, bare, dynamic, require.
function importsOf(source) {
  const found = [];
  const pattern =
    /(?:^|[\s;])(import|export)\s*(?:[\w$*{}\s,]*?\s*from\s*)?['"]([^'"]+)['"]|(?:^|[\s;])import\s*\(\s*['"]([^'"]+)['"]\s*\)/g;
  for (const match of source.matchAll(pattern)) {
    found.push({ keyword: match[1] || 'import', from: match[2] || match[3] });
  }
  return found;
}

test('contract: no activity module imports audio, the store, the ledger, the lesson flow or another activity type', () => {
  const engineDir = resolve(docs, 'engine');
  const activityDirs = new Map(
    REGISTRY_ORDER.map((type) => [type, resolve(docs, 'activities', type)]),
  );
  const registryPath = resolve(engineDir, 'activity-registry.js');
  // Task 30b/30c: the registry is not an activity; it is the one place that
  // imports the activity views (each type's view, nothing else).
  assert.ok(
    readdirSync(engineDir).includes('activity-registry.js'),
    'docs/engine/activity-registry.js is missing',
  );
  const registrySource = readFileSync(registryPath, 'utf8');
  assert.doesNotMatch(
    registrySource,
    /\bimport\s*\(/,
    'activity-registry.js uses a dynamic import',
  );
  const registryImports = importsOf(registrySource).map((entry) => entry.from);
  assert.deepEqual(
    [...registryImports].sort(),
    REGISTRY_ORDER.map((type) => `../activities/${type}/activity-${type}.js`).sort(),
    'the registry may import only the seven activity views',
  );
  assert.ok(
    readdirSync(engineDir).includes('activity-api.js'),
    'docs/engine/activity-api.js is missing',
  );
  const activityApiSource = readFileSync(resolve(engineDir, 'activity-api.js'), 'utf8');
  assert.deepEqual(importsOf(activityApiSource), [], 'activity-api.js must import nothing');
  assert.doesNotMatch(activityApiSource, /\bimport\s*\(/, 'activity-api.js uses a dynamic import');
  assert.doesNotMatch(activityApiSource, /\brequire\s*\(/, 'activity-api.js uses require');

  const files = [];
  for (const type of REGISTRY_ORDER) {
    const dir = activityDirs.get(type);
    const names = readdirSync(dir).filter((name) => name.endsWith('.js')).sort();
    for (const wanted of [`activity-${type}.js`, `activity-${type}-logic.js`]) {
      assert.ok(names.includes(wanted), `${type}/${wanted} is missing`);
    }
    if (type === 'trace') {
      assert.ok(names.includes('trace-judge.js'), 'trace/trace-judge.js is missing');
    }
    for (const name of names) {
      if (!/^activity-.+\.js$/.test(name)) {
        continue;
      }
      files.push({ name, source: readFileSync(resolve(dir, name), 'utf8') });
    }
  }

  const forbidden = [
    '../../engine/audio.js',
    '../../engine/voice-clips.js',
    '../../engine/progress-store.js',
    '../../engine/reward-ledger.js',
    '../../engine/lesson-flow.js',
    '../../engine/lesson-screen.js',
    '../../engine/lesson-steps.js',
    '../../engine/app.js',
  ];

  for (const { name, source } of files) {
    assert.doesNotMatch(source, /\bimport\s*\(/, `${name} uses a dynamic import`);
    assert.doesNotMatch(source, /\brequire\s*\(/, `${name} uses require`);

    const imports = importsOf(source);
    const importWords = (source.match(/\bimport\b/g) || []).length;
    assert.equal(
      imports.filter((entry) => entry.keyword === 'import').length,
      importWords,
      `${name}: an import was not understood by this scan`,
    );

    const match = /^activity-(.+?)(-logic)?\.js$/.exec(name);
    const type = match[1];
    const isLogic = Boolean(match[2]);
    let allowed = [];
    if (!isLogic) {
      allowed.push(`./activity-${type}-logic.js`);
    }
    if (type === 'trace') {
      allowed.push('./trace-judge.js');
    }
    if (!isLogic) {
      assert.ok(
        imports.some((entry) => entry.from === `./activity-${type}-logic.js`),
        `${name} does not import its own logic (the scan found nothing)`,
      );
    }

    for (const entry of imports) {
      assert.equal(
        forbidden.includes(entry.from),
        false,
        `${name} imports ${entry.from}`,
      );
      for (const other of REGISTRY_ORDER) {
        if (type === other) {
          continue;
        }
        assert.equal(
          entry.from.includes(`activity-${other}`),
          false,
          `${name} imports another activity type: ${entry.from}`,
        );
      }
      assert.ok(
        allowed.includes(entry.from),
        `${name} may import only ${allowed.join(' and ') || 'nothing'}, not ${entry.from}`,
      );
    }
  }
});

test('contract: after unmount, a late speak or onDone from that activity does nothing', async () => {
  {
    const log = [];
    const audio = makeAudio();
    const harness = makeScreen({ modules: makeRecordingModules(log), audio });
    harness.screenView.open(DATA);
    const first = log.at(-1).api;

    // closed (home)
    harness.screenView.close();
    const heard = audio.events.length;
    assert.equal(first.speak('مَ'), null, 'a closed api must not speak');
    first.cancelSpeech();
    first.onDone();
    assert.equal(audio.events.length, heard, 'a closed activity reached the audio');
    assert.equal(harness.actionsHost.children.length, 0);
    assert.equal(harness.screenEl.dataset.step, undefined);

    // the lesson opened again: the old api must not mark the new run done
    harness.screenView.open(DATA);
    const second = log.at(-1).api;
    assert.notEqual(second, first);
    first.onDone();
    first.speak('مَ');
    assert.equal(nextButton(harness), null, 'a closed activity marked the reopened lesson done');
    assert.equal(harness.screenEl.dataset.step, 'listen-pick');
    assert.equal(audio.events.length, heard);

    // next step: the old api must not mark the new activity done
    second.onDone();
    clickNext(harness);
    assert.equal(harness.screenEl.dataset.step, 'trace');
    const trace = log.at(-1).api;
    const afterNext = audio.events.length;
    second.onDone();
    assert.equal(second.speak('أحسنت!'), null);
    second.cancelSpeech();
    assert.equal(nextButton(harness), null, 'a late onDone of listen-pick marked trace done');
    assert.equal(harness.screenEl.dataset.step, 'trace');
    assert.equal(audio.events.length, afterNext, 'a closed activity reached the audio');

    // the live api still works
    assert.notEqual(trace.speak('مَ'), null);
    assert.equal(audio.events.length, afterNext + 1);
    trace.onDone();
    assert.ok(nextButton(harness), 'the mounted activity can still report done');
  }

  {
    // The real build-word: its letter, praise, word chain is still waiting for
    // the letter sound when the child goes home and opens the lesson again.
    const log = [];
    const fakes = makeRecordingModules(log);
    const audio = makeHeldAudio();
    const harness = makeScreen({
      modules: {
        ...DEFAULT_ACTIVITY_MODULES,
        'listen-pick': fakes['listen-pick'],
        trace: fakes.trace,
      },
      audio,
    });
    harness.screenView.open(DATA);
    log.at(-1).api.onDone();
    clickNext(harness);
    log.at(-1).api.onDone();
    clickNext(harness);
    const rootElement = harness.activityHost.querySelector('.activity-build-word');
    assert.ok(rootElement, 'build-word was not mounted');
    for (const letter of activityData(DATA, 'build-word').letters) {
      const tile = rootElement
        .querySelectorAll('.activity-build-word-tile')
        .find((button) => !button.hidden && button.dataset.letter === letter);
      assert.ok(tile, `no free tile for ${letter}`);
      tile.click();
    }
    assert.equal(rootElement.dataset.done, 'true');
    assert.equal(nextButton(harness), null, 'build-word reported done before its sounds');

    harness.screenView.close();
    harness.screenView.open(DATA);
    assert.equal(harness.screenEl.dataset.step, 'listen-pick');
    const heard = audio.events.length;

    await audio.finishAll();

    assert.equal(
      nextButton(harness),
      null,
      'the closed build-word marked the reopened lesson done',
    );
    assert.equal(harness.screenEl.dataset.step, 'listen-pick');
    assert.equal(audio.events.length, heard, 'the closed build-word kept speaking');
  }

  {
    // Leaving a not-finished activity must still stop its sound. The view is
    // destroyed before its api closes, so the view's own cancelSpeech reaches
    // the audio module; if the api closed first the prompt would keep playing.
    const audio = makeHeldAudio();
    const harness = makeScreen({ modules: DEFAULT_ACTIVITY_MODULES, audio });
    harness.screenView.open(DATA);
    assert.equal(harness.screenEl.dataset.step, 'listen-pick');
    assert.deepEqual(
      audio.events,
      [CANCEL, 'مَ'],
      'the mounted listen-pick did not start speaking its prompt',
    );
    harness.screenView.close();
    assert.equal(
      audio.events.at(-1),
      CANCEL,
      'leaving a still-speaking activity did not stop its sound',
    );
    assert.deepEqual(audio.events, [CANCEL, 'مَ', CANCEL]);
  }

  {
    // closeActivityApi is final and ignores what is not an api.
    const audio = makeAudio();
    let done = 0;
    const api = createActivityApi({ audio, onDone: () => (done += 1) });
    closeActivityApi(api);
    closeActivityApi(api);
    assert.doesNotThrow(() => closeActivityApi(null));
    assert.doesNotThrow(() => closeActivityApi({}));
    assert.equal(api.speak('مَ'), null);
    api.cancelSpeech();
    api.onDone();
    assert.deepEqual(audio.events, []);
    assert.equal(done, 0);
  }
});

// ---- the whole u1-meem activity run, through the real lesson screen ----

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
  const line = (to) => {
    const length = Math.hypot(to.x - current.x, to.y - current.y);
    const count = Math.max(1, Math.ceil(length / 2));
    for (let step = 1; step <= count; step += 1) {
      const t = step / count;
      points.push({
        x: current.x + (to.x - current.x) * t,
        y: current.y + (to.y - current.y) * t,
      });
    }
    current = to;
  };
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
      line({ x: read(), y: read() });
    } else if (command === 'C') {
      const p0 = current;
      const p1 = { x: read(), y: read() };
      const p2 = { x: read(), y: read() };
      const p3 = { x: read(), y: read() };
      for (let step = 1; step <= 40; step += 1) {
        const t = step / 40;
        const mt = 1 - t;
        points.push({
          x: mt * mt * mt * p0.x + 3 * mt * mt * t * p1.x + 3 * mt * t * t * p2.x + t * t * t * p3.x,
          y: mt * mt * mt * p0.y + 3 * mt * mt * t * p1.y + 3 * mt * t * t * p2.y + t * t * t * p3.y,
        });
      }
      current = p3;
    } else {
      throw new Error(`unsupported path command ${command} in ${path}`);
    }
  }
  return points;
}

function pointer(type, point) {
  return {
    type,
    clientX: point.x,
    clientY: point.y,
    pointerId: 1,
    isPrimary: true,
    pointerType: 'touch',
    preventDefault() {},
  };
}

function drawStroke(surface, points) {
  surface.dispatchEvent(pointer('pointerdown', points[0]));
  for (const point of points.slice(1)) {
    surface.dispatchEvent(pointer('pointermove', point));
  }
  surface.dispatchEvent(pointer('pointerup', points[points.length - 1]));
}

test('contract: every lesson activity speaks exactly the same phrases in the same order as before', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const audio = makeAudio();
  const harness = makeScreen({
    modules: DEFAULT_ACTIVITY_MODULES,
    audio,
    random: () => 0,
    drawable: true,
  });

  const activityRoot = (name) => {
    const found = harness.activityHost.querySelector(`.activity-${name}`);
    assert.ok(found, `${name} is not mounted`);
    return found;
  };
  const lastSpoken = () => audio.events.filter((entry) => entry !== CANCEL).at(-1);
  const choice = (id) =>
    activityRoot('listen-pick')
      .querySelectorAll('.activity-listen-pick-choice')
      .find((button) => button.dataset.choiceId === id);
  const surface = () => activityRoot('trace').querySelector('.activity-trace-surface');
  const traceForm = (name) => {
    assert.equal(surface().dataset.formName, name);
    const form = activityData(DATA, 'trace').forms.find((entry) => entry.name === name);
    for (const stroke of form.strokes) {
      drawStroke(surface(), parseStroke(stroke));
    }
  };
  const tile = (letter) =>
    activityRoot('build-word')
      .querySelectorAll('.activity-build-word-tile')
      .find((button) => !button.hidden && button.dataset.letter === letter);
  const mark = (matches) =>
    activityRoot('vowels-madd')
      .querySelectorAll('.activity-vowels-madd-mark')
      .find((button) => matches(button.dataset.text));
  const kindOf = (text) => {
    for (const pair of activityData(DATA, 'vowels-madd').pairs) {
      if (pair.short.text === text) {
        return 'short';
      }
      if (pair.long.text === text) {
        return 'long';
      }
    }
    assert.fail(`the vowels activity said ${text}, which is no sound of a pair`);
  };
  const bar = (kind) =>
    activityRoot('vowels-madd')
      .querySelectorAll('.activity-vowels-madd-choice')
      .find((button) => button.dataset.kind === kind);
  const click = (element, label) => {
    assert.ok(element, `${label} is missing`);
    element.click();
  };
  const isolated = activityData(DATA, 'trace').forms.find((entry) => entry.name === 'isolated');
  const letters = activityData(DATA, 'build-word').letters;

  // One action per fixture step, in the fixture's order.
  const actions = [
    () => assert.equal(harness.screenView.open(DATA), true),
    () => click(choice('1'), 'listen-pick choice 1'),
    () => click(activityRoot('listen-pick').querySelector('.activity-listen-pick-speaker'), 'the speaker'),
    () => click(choice('0'), 'listen-pick choice 0'),
    () => clickNext(harness),
    () => drawStroke(surface(), parseStroke(isolated.strokes[0]).reverse()),
    () => t.mock.timers.tick(1000),
    () => traceForm('isolated'),
    () => traceForm('initial'),
    () => traceForm('middle'),
    () => traceForm('final'),
    () => clickNext(harness),
    () => click(tile('ا'), 'an alif tile'),
    () => t.mock.timers.tick(420),
    () => click(activityRoot('build-word').querySelector('.activity-build-word-speaker'), 'the speaker'),
    () => click(tile(letters[0]), `tile ${letters[0]}`),
    () => click(tile(letters[1]), `tile ${letters[1]}`),
    () => click(tile(letters[2]), `tile ${letters[2]}`),
    () => click(tile(letters[3]), `tile ${letters[3]}`),
    () => clickNext(harness),
    () => {
      const heard = lastSpoken();
      click(mark((text) => text !== heard), 'a wrong mark');
    },
    () => click(activityRoot('vowels-madd').querySelector('.activity-vowels-madd-speaker'), 'the speaker'),
    () => {
      const heard = lastSpoken();
      click(mark((text) => text === heard), `the mark ${heard}`);
    },
    () => {
      const heard = lastSpoken();
      click(mark((text) => text === heard), `the mark ${heard}`);
    },
    () => {
      const heard = lastSpoken();
      click(mark((text) => text === heard), `the mark ${heard}`);
    },
    () => click(bar(kindOf(lastSpoken()) === 'short' ? 'long' : 'short'), 'the wrong bar'),
    () => click(bar(kindOf(lastSpoken())), 'the right bar'),
    () => click(bar(kindOf(lastSpoken())), 'the right bar'),
    () => click(bar(kindOf(lastSpoken())), 'the right bar'),
  ];
  assert.equal(actions.length, SPEECH.steps.length, 'the driver and the fixture differ in steps');

  for (let index = 0; index < actions.length; index += 1) {
    const expected = SPEECH.steps[index];
    const from = audio.events.length;
    actions[index]();
    await settle();
    await settle();
    assert.deepEqual(
      audio.events.slice(from),
      expected.audio,
      `step ${index + 1} "${expected.action}" sounds different from before`,
    );
  }

  assert.equal(harness.screenEl.dataset.step, 'quiz-ready');
  assert.ok(harness.actionsHost.querySelector('#quiz-button'), 'the quiz button did not come');
  assert.deepEqual(
    audio.events,
    SPEECH.steps.flatMap((step) => step.audio),
    'the whole run sounds different from before',
  );
});

test('contract: every picture from the activity data goes through api.asset', () => {
  const silent = { speak: () => Promise.resolve({ status: 'done' }), cancel() {} };
  const CONSTANT_PICTURES = new Set(['assets/speaker.svg']);
  const cases = [
    {
      name: 'listen-pick',
      mount: mountListenPick,
      pictures: [
        activityData(DATA, 'listen-pick').picture,
        ...activityData(DATA, 'listen-pick').choices.map((entry) => entry.picture),
      ],
    },
    { name: 'trace', mount: mountTrace, pictures: [activityData(DATA, 'trace').picture] },
    { name: 'build-word', mount: mountBuildWord, pictures: [activityData(DATA, 'build-word').picture] },
    { name: 'vowels-madd', mount: mountVowelsMadd, pictures: [activityData(DATA, 'vowels-madd').picture] },
  ];
  for (const entry of cases) {
    const { container } = createFakeDom();
    const asked = [];
    const api = createActivityApi({
      audio: silent,
      random: () => 0,
      asset: (path) => {
        asked.push(path);
        return `pack/${path}`;
      },
    });
    const view = entry.mount(container, activityData(DATA, entry.name), api);
    const sources = container.querySelectorAll('img').map((image) => image.getAttribute('src'));
    const resolved = sources
      .filter((src) => src.startsWith('pack/'))
      .map((src) => src.slice('pack/'.length));
    assert.deepEqual(resolved.sort(), [...entry.pictures].sort(), `${entry.name}: a data picture skipped api.asset`);
    assert.deepEqual([...asked].sort(), [...entry.pictures].sort());
    for (const src of sources.filter((value) => !value.startsWith('pack/'))) {
      assert.ok(CONSTANT_PICTURES.has(src), `${entry.name}: ${src} is shown without api.asset`);
    }
    view.destroy();
  }
});
