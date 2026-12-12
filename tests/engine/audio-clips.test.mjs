import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { createAudio } from '../../docs/engine/audio.js';
import { createClipLookup, normalise } from '../../docs/engine/voice-clips.js';
import { choiceSpeech, tileSpeech } from '../../docs/engine/spoken-form.js';
import { createBuildWordGame, PRAISE as BUILD_PRAISE, WRONG_FEEDBACK as BUILD_WRONG } from '../../docs/activities/build-word/activity-build-word-logic.js';
import { PRAISE as PICK_PRAISE, WRONG_FEEDBACK as PICK_WRONG } from '../../docs/activities/listen-pick/activity-listen-pick-logic.js';
import { TRACE_PRAISE, TRACE_WRONG_FEEDBACK } from '../../docs/activities/trace/activity-trace-logic.js';
import { PRAISE as VOWELS_PRAISE, WRONG_FEEDBACK as VOWELS_WRONG } from '../../docs/activities/vowels-madd/activity-vowels-madd-logic.js';
import { REDO_PHRASE } from '../../docs/engine/lesson-flow.js';
import { FakeDocument } from '../support/fake-dom.mjs';
import { activityData } from '../support/lesson-activities.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const docs = resolve(root, 'docs');
const manifest = JSON.parse(readFileSync(resolve(docs, 'audio/manifest.json'), 'utf8'));
const lessonIndex = JSON.parse(readFileSync(resolve(docs, 'data/lessons.json'), 'utf8'));
const items = JSON.parse(readFileSync(resolve(docs, 'data/items.json'), 'utf8'));
const swSource = readFileSync(resolve(docs, 'sw.js'), 'utf8');

const KB = 1024;
const FILE_BUDGET = 20 * KB;
const LESSON_BUDGET = 200 * KB;
const TOTAL_BUDGET = 8 * KB * KB;

const flush = () => new Promise((resolveFlush) => setImmediate(resolveFlush));

function within(promise, ms = 1000) {
  let id;
  const timeout = new Promise((_, reject) => {
    id = setTimeout(() => reject(new Error('speak() was left pending')), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(id));
}

function clipFor(text) {
  const clip = manifest.clips.find((entry) => entry.text === text);
  assert.ok(clip, `the manifest has no clip for ${text}`);
  return clip;
}

// ---- fakes (same shape as tests/audio.test.mjs) ----

class FakeUtterance {
  constructor(text) {
    this.text = text;
    this.lang = '';
    this.voice = null;
    this.onend = null;
    this.onerror = null;
  }

  end() {
    if (typeof this.onend === 'function') {
      this.onend({ type: 'end' });
    }
  }
}

function createFakeSynth({ voices = [] } = {}) {
  const synth = {
    spoken: [],
    cancelCalls: 0,
    getVoices() {
      return voices.slice();
    },
    addEventListener() {},
    removeEventListener() {},
    speak(utterance) {
      synth.spoken.push(utterance);
    },
    cancel() {
      synth.cancelCalls += 1;
    },
  };
  return synth;
}

const ARABIC = [{ lang: 'ar-SA', name: 'Device Arabic', localService: true }];

function createFakePlayer(src, { playThrows = false, playRejects = false } = {}) {
  const listeners = { ended: [], error: [] };
  const player = {
    src,
    currentTime: 0,
    playCalls: 0,
    pauseCalls: 0,
    onended: null,
    onerror: null,
    addEventListener(type, handler) {
      (listeners[type] ||= []).push(handler);
    },
    removeEventListener(type, handler) {
      listeners[type] = (listeners[type] || []).filter((entry) => entry !== handler);
    },
    play() {
      player.playCalls += 1;
      if (playThrows) {
        throw new Error('NotAllowedError');
      }
      if (playRejects) {
        return Promise.reject(new Error('NotAllowedError'));
      }
      return Promise.resolve();
    },
    pause() {
      player.pauseCalls += 1;
    },
    fire(type) {
      const handler = player[`on${type}`];
      if (typeof handler === 'function') {
        handler({ type });
      }
      for (const entry of [...(listeners[type] || [])]) {
        entry({ type });
      }
    },
    finish() {
      player.fire('ended');
    },
    fail() {
      player.fire('error');
    },
  };
  return player;
}

function createFakeTimers() {
  let now = 0;
  let nextId = 0;
  const timers = new Map();
  return {
    setTimeout(handler, delay) {
      const id = ++nextId;
      timers.set(id, { handler, at: now + Math.max(0, Number(delay) || 0) });
      return id;
    },
    clearTimeout(id) {
      timers.delete(id);
    },
    advance(ms) {
      now += Math.max(0, Number(ms) || 0);
      let ran = true;
      while (ran) {
        ran = false;
        const due = [...timers.entries()]
          .filter(([, timer]) => timer.at <= now)
          .sort((a, b) => a[1].at - b[1].at || a[0] - b[0]);
        for (const [id, timer] of due) {
          if (!timers.has(id)) {
            continue;
          }
          timers.delete(id);
          timer.handler();
          ran = true;
        }
      }
    },
  };
}

function makeAudio(options = {}) {
  const synth = options.synth === undefined ? createFakeSynth({ voices: ARABIC }) : options.synth;
  const timers = createFakeTimers();
  const players = [];
  const createPlayer =
    options.createPlayer ??
    ((src) => {
      const player = createFakePlayer(src, options.playerOptions ?? {});
      players.push(player);
      return player;
    });
  const audio = createAudio({
    synth,
    Utterance: FakeUtterance,
    createPlayer,
    setTimer: timers.setTimeout,
    clearTimer: timers.clearTimeout,
  });
  audio.setSource(createClipLookup(manifest));
  return { audio, synth, timers, players };
}

// ---- what the app speaks, collected from the real data and modules ----

function lessonFiles() {
  const dir = resolve(docs, 'data/lessons');
  return readdirSync(dir)
    .filter((name) => name.endsWith('.json'))
    .sort()
    .map((name) => ({
      name,
      lesson: JSON.parse(readFileSync(join(dir, name), 'utf8')),
    }));
}

function lessonPhrases(lesson) {
  const out = [];
  const add = (text) => {
    if (typeof text === 'string' && text.trim()) {
      out.push(text);
    }
  };
  for (const group of Object.values(lesson.sounds || {})) {
    for (const value of Object.values(group || {})) {
      add(value);
    }
  }
  for (const word of lesson.words || []) {
    add(word.text);
  }
  const pick = activityData(lesson, 'listen-pick');
  if (pick) {
    add(pick.prompt && pick.prompt.text);
    for (const choice of pick.choices || []) {
      add(choice.text);
    }
  }
  const build = activityData(lesson, 'build-word');
  if (build) {
    add(build.word);
    const game = createBuildWordGame(lesson, { random: () => 0 });
    assert.ok(game, `${lesson.id}: the build-word game did not start`);
    for (const slot of game.getState().slots) {
      add(slot.spoken);
    }
  }
  const vowels = activityData(lesson, 'vowels-madd');
  if (vowels) {
    for (const pair of vowels.pairs || []) {
      add(pair.short && pair.short.text);
      add(pair.long && pair.long.text);
    }
  }
  for (const question of (lesson.quiz && lesson.quiz.questions) || []) {
    add(question.prompt && question.prompt.text);
    add(question.word && question.word.text);
    for (const choice of question.choices || []) {
      add(choiceSpeech(question, choice));
    }
    for (const letter of question.letters || []) {
      add(tileSpeech({ letter }));
    }
  }
  const entry = lessonIndex.lessons.find((value) => value.id === lesson.id);
  if (entry) {
    add(entry.sound);
  }
  return out;
}

function giftNames() {
  return [...(items.accessories || []), ...(items.outfits || [])].map((item) => item.name);
}

function literalSpeech(file) {
  const source = readFileSync(resolve(docs, file), 'utf8');
  return [...source.matchAll(/speak\(\s*'([^']+)'\s*\)/g)].map((match) => match[1]);
}

function uiPhrases() {
  const nextLabel = readFileSync(resolve(docs, 'engine/lesson-screen.js'), 'utf8').match(
    /const NEXT_LABEL = '([^']+)'/,
  );
  assert.ok(nextLabel, 'lesson-screen.js has no NEXT_LABEL');
  return [
    ...new Set([
      BUILD_PRAISE,
      BUILD_WRONG,
      PICK_PRAISE,
      PICK_WRONG,
      TRACE_PRAISE,
      TRACE_WRONG_FEEDBACK,
      VOWELS_PRAISE,
      VOWELS_WRONG,
      REDO_PHRASE,
      nextLabel[1],
      ...literalSpeech('engine/app.js'),
      'أحسنت!',
      'حاول مرة أخرى',
      'هيا نحاول مرة أخرى',
      'التالي',
      'الرئيسية',
      'لا توجد هدية',
    ]),
  ];
}

function walk(dir) {
  const files = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      files.push(...walk(path));
    } else {
      files.push(path);
    }
  }
  return files;
}

function precacheList() {
  const context = vm.createContext({
    self: { addEventListener() {}, location: { origin: 'https://example.test' } },
    caches: {},
    URL,
    console,
    fetch: async () => {
      throw new Error('offline');
    },
  });
  vm.runInContext(swSource, context, { filename: 'docs/sw.js' });
  return Array.from(vm.runInContext('PRECACHE', context));
}

// ---- the app, driven in Node with a recording Audio element ----

function setGlobal(name, value) {
  Object.defineProperty(globalThis, name, {
    value,
    writable: true,
    configurable: true,
    enumerable: true,
  });
}

function makeStorage() {
  const data = new Map();
  return {
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => data.set(key, String(value)),
    removeItem: (key) => data.delete(key),
  };
}

function dataFilePath(target) {
  const clean = String(target).split('?')[0].split('#')[0];
  const at = clean.indexOf('/docs/');
  return at === -1 ? null : resolve(docs, clean.slice(at + '/docs/'.length));
}

let appCase = 0;

async function setupApp() {
  const storage = makeStorage();
  const utterances = [];
  const elements = [];
  setGlobal('speechSynthesis', {
    getVoices: () => ARABIC.slice(),
    speak(utterance) {
      utterances.push(utterance);
      setTimeout(() => {
        if (typeof utterance.onend === 'function') {
          utterance.onend();
        }
      }, 0);
    },
    cancel() {},
    addEventListener() {},
    removeEventListener() {},
  });
  setGlobal('SpeechSynthesisUtterance', class {
    constructor(text) {
      this.text = String(text);
    }
  });
  setGlobal('Audio', class {
    constructor(src) {
      this.src = src;
      this.currentTime = 0;
      this.onended = null;
      this.onerror = null;
      elements.push(this);
    }

    addEventListener() {}

    removeEventListener() {}

    play() {
      setTimeout(() => {
        if (typeof this.onended === 'function') {
          this.onended({ type: 'ended' });
        }
      }, 0);
      return Promise.resolve();
    }

    pause() {}
  });
  setGlobal('window', { localStorage: storage, addEventListener() {}, removeEventListener() {} });
  setGlobal('localStorage', storage);
  setGlobal('navigator', {});
  setGlobal('fetch', async (url) => {
    const path = dataFilePath(url);
    try {
      const text = readFileSync(path, 'utf8');
      return { ok: true, json: async () => JSON.parse(text) };
    } catch {
      return { ok: false, json: async () => ({}) };
    }
  });

  Reflect.deleteProperty(globalThis, 'document');
  const app = await import(`../../docs/engine/app.js?clips=${++appCase}`);
  const document = new FakeDocument();
  const html = readFileSync(resolve(docs, 'index.html'), 'utf8');
  for (const match of html.matchAll(/\bid="([^"]+)"/g)) {
    const element = document.createElement('div');
    element.setAttribute('id', match[1]);
    document.body.append(element);
  }
  setGlobal('document', document);
  await app.start();
  return { document, utterances, elements };
}

async function waitFor(predicate, label, timeout = 4000) {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    if (predicate()) {
      return;
    }
    await new Promise((resolveWait) => setTimeout(resolveWait, 2));
  }
  assert.ok(predicate(), `timed out waiting for ${label}`);
}

// ---- the tests ----

test('voice: a phrase with a clip plays the clip and not the device voice', async () => {
  const { audio, synth, players } = makeAudio();
  for (const clip of manifest.clips) {
    const before = players.length;
    const result = audio.speak(clip.text);
    await flush();
    assert.equal(players.length, before + 1, `no clip was played for ${clip.text}`);
    const player = players[players.length - 1];
    assert.equal(player.src, clip.file, `the wrong clip was played for ${clip.text}`);
    assert.equal(player.playCalls, 1);
    player.finish();
    assert.deepEqual(await within(result), { status: 'done' });
  }
  const praise = audio.speak('أحسنت!');
  await flush();
  assert.equal(players.at(-1).src, 'audio/stella/ui/praise.mp3');
  players.at(-1).finish();
  assert.deepEqual(await within(praise), { status: 'done' });
  assert.equal(synth.spoken.length, 0, 'the device voice spoke a phrase that has a clip');
  assert.deepEqual(audio.getSpeechReport().errors, []);

  // The app itself loads the manifest and gives the lookup to the audio module:
  // opening the lesson plays the prompt's clip, with an Arabic voice present.
  const app = await setupApp();
  const next = app.document.getElementById('next-lesson').querySelector('button');
  assert.ok(next, 'the first lesson button was not rendered');
  next.click();
  const prompt = clipFor('مَ').file;
  await waitFor(
    () => app.elements.some((element) => element.src === prompt),
    'the lesson prompt clip',
  );
  await new Promise((resolveWait) => setTimeout(resolveWait, 50));
  assert.deepEqual(
    app.utterances.map((utterance) => utterance.text),
    [],
    'the device voice spoke while the clip was there',
  );
});

test('voice: a missing or failing clip falls back to the device voice', async () => {
  // Not in the manifest: straight to the device voice, no player.
  {
    const { audio, synth, players } = makeAudio();
    const result = audio.speak('تعذر تحميل الدروس');
    await flush();
    assert.equal(players.length, 0);
    assert.equal(synth.spoken.length, 1);
    assert.equal(synth.spoken[0].text, 'تعذر تحميل الدروس');
    synth.spoken[0].end();
    assert.deepEqual(await within(result), { status: 'done' });
  }

  // The clip fails to load (404 / decode error): the SAME phrase is spoken.
  {
    const { audio, synth, players } = makeAudio();
    const result = audio.speak('حاول مرة أخرى');
    const after = audio.speak('التالي');
    await flush();
    assert.equal(players.length, 1);
    assert.equal(players[0].src, clipFor('حاول مرة أخرى').file);
    players[0].fail();
    await flush();
    assert.equal(synth.spoken.length, 1, 'the device voice did not take over');
    assert.equal(synth.spoken[0].text, 'حاول مرة أخرى');
    assert.equal(players[0].pauseCalls, 1, 'the failed clip was not stopped');

    // A late event from the failed clip cannot finish the phrase early.
    let settled = false;
    result.then(() => {
      settled = true;
    });
    players[0].finish();
    players[0].fail();
    await flush();
    assert.equal(settled, false, 'the old clip finished the phrase before the voice did');
    assert.equal(players.length, 1, 'the next phrase started before this one ended');

    synth.spoken[0].end();
    assert.deepEqual(await within(result), { status: 'done' });
    await flush();
    assert.equal(players.length, 2, 'the queue did not move on to the next phrase');
    assert.equal(players[1].src, clipFor('التالي').file);
    players[1].finish();
    assert.deepEqual(await within(after), { status: 'done' });
    assert.deepEqual(audio.getSpeechReport().errors, ['clip:error']);
  }

  // The player cannot even be created.
  {
    const { audio, synth } = makeAudio({
      createPlayer: () => {
        throw new Error('no audio element');
      },
    });
    const result = audio.speak('الرئيسية');
    await flush();
    assert.equal(synth.spoken.length, 1);
    assert.equal(synth.spoken[0].text, 'الرئيسية');
    synth.spoken[0].end();
    assert.deepEqual(await within(result), { status: 'done' });
    assert.deepEqual(audio.getSpeechReport().errors, ['clip:error']);
  }
});

test('voice: a refused or stalled clip falls back and never leaves speak() pending', async () => {
  // play() refused (rejected promise, e.g. NotAllowedError).
  {
    const { audio, synth, players } = makeAudio({ playerOptions: { playRejects: true } });
    const result = audio.speak('مَ');
    await flush();
    assert.equal(players.length, 1);
    assert.equal(synth.spoken.length, 1, 'a refused clip did not fall back');
    assert.equal(synth.spoken[0].text, 'مَ');
    synth.spoken[0].end();
    assert.deepEqual(await within(result), { status: 'done' });
    assert.deepEqual(audio.getSpeechReport().errors, ['clip:refused']);
  }

  // play() throws.
  {
    const { audio, synth } = makeAudio({ playerOptions: { playThrows: true } });
    const result = audio.speak('مُ');
    await flush();
    assert.equal(synth.spoken.length, 1);
    assert.equal(synth.spoken[0].text, 'مُ');
    synth.spoken[0].end();
    assert.deepEqual(await within(result), { status: 'done' });
    assert.deepEqual(audio.getSpeechReport().errors, ['clip:refused']);
  }

  // Stalled: no 'ended' within the clip's length + 3 s after it started playing (18x: the end
  // limit counts from the 'playing' event, not from play()).
  {
    const { audio, synth, timers, players } = makeAudio();
    const clip = clipFor('أحسنت');
    const limit = Math.ceil(clip.seconds * 1000) + 3000;
    const result = audio.speak('أحسنت!');
    await flush();
    assert.equal(players.length, 1);
    players[0].fire('playing');
    timers.advance(limit - 1);
    await flush();
    assert.equal(synth.spoken.length, 0, 'the clip was given up before its length + 3 s');
    assert.equal(players[0].pauseCalls, 0);
    timers.advance(1);
    await flush();
    assert.equal(players[0].pauseCalls, 1, 'the stalled clip was not stopped');
    assert.equal(synth.spoken.length, 1, 'a stalled clip did not fall back');
    assert.equal(synth.spoken[0].text, 'أحسنت!');
    synth.spoken[0].end();
    assert.deepEqual(await within(result), { status: 'done' });
    assert.deepEqual(audio.getSpeechReport().errors, ['clip:stalled']);
  }

  // Stalled and no device voice (the owner's phone): settles, and the next phrase plays.
  {
    const { audio, synth, timers, players } = makeAudio({ synth: createFakeSynth({ voices: [] }) });
    const clip = clipFor('هيا نحاول مرة أخرى');
    const first = audio.speak('هيا نحاول مرة أخرى');
    const second = audio.speak('التالي');
    await flush();
    players[0].fire('playing');
    timers.advance(Math.ceil(clip.seconds * 1000) + 3000);
    await flush();
    timers.advance(3000);
    assert.deepEqual(await within(first), { status: 'unavailable' });
    assert.equal(synth.spoken.length, 0);
    await flush();
    assert.equal(players.length, 2);
    assert.equal(players[1].src, clipFor('التالي').file);
    players[1].finish();
    assert.deepEqual(await within(second), { status: 'done' });
  }

  // Refused and no speech support at all.
  {
    const { audio } = makeAudio({ synth: null, playerOptions: { playRejects: true } });
    assert.deepEqual(await within(audio.speak('بَ')), { status: 'unavailable' });
  }

  // Cancelled while a clip plays: settles cancelled; its late rejection is ignored.
  {
    const { audio, synth, players } = makeAudio();
    const result = audio.speak('نَ');
    await flush();
    audio.cancel();
    assert.deepEqual(await within(result), { status: 'cancelled' });
    players[0].fail();
    await flush();
    assert.equal(synth.spoken.length, 0, 'a cancelled clip fell back to the voice');
  }
});

test('voice: the lookup finds a phrase written two equivalent ways', async () => {
  const lookup = createClipLookup(manifest);
  const praise = clipFor('أحسنت').file;
  const decomposed = 'أحسنت'.normalize('NFD');
  assert.notEqual(decomposed, 'أحسنت', 'the NFD spelling must really differ');
  for (const variant of ['أحسنت', 'أحسنت!', `${decomposed}`, `  ${decomposed}  !! `, 'أحسنت…', 'أحسنت.']) {
    const hit = lookup(variant);
    assert.ok(hit, `no clip for ${JSON.stringify(variant)}`);
    assert.equal(hit.file, praise);
  }
  const lets = clipFor('هيا نحاول مرة أخرى').file;
  for (const variant of ['هيا  نحاول\tمرة أخرى', ' هيا نحاول مرة أخرى؟ ', 'هيا نحاول مرة أخرى، ', 'هيا نحاول مرة أخرى'.normalize('NFD')]) {
    assert.equal(lookup(variant)?.file, lets, `no clip for ${JSON.stringify(variant)}`);
  }
  // The clip was made from «مَ.»; the app speaks «مَ».
  assert.equal(lookup('مَ.')?.file, clipFor('مَ').file);

  // Marks written in a different order are the same phrase (canonical order).
  const shaddaFirst = 'مَّ';
  const fathaFirst = 'مَّ';
  assert.equal(normalise(shaddaFirst), normalise(fathaFirst));

  // Equivalent spelling is not "close enough": marks and words still matter.
  assert.equal(lookup('م'), null, 'a bare letter matched a vowelled clip');
  assert.notEqual(lookup('مُ').file, lookup('مَ').file);
  assert.notEqual(lookup('مَا').file, lookup('مَ').file);
  assert.equal(lookup('نحاول مرة أخرى'), null);
  assert.notEqual(lookup('حاول مرة أخرى').file, lets);

  // Through the audio module: the NFD spelling plays the clip, not the voice.
  const { audio, synth, players } = makeAudio();
  const result = audio.speak(`${decomposed} !`);
  await flush();
  assert.equal(players.length, 1);
  assert.equal(players[0].src, praise);
  assert.equal(synth.spoken.length, 0);
  players[0].finish();
  assert.deepEqual(await within(result), { status: 'done' });
});

test('voice: every phrase a lesson or gift speaks has a clip', () => {
  const lookup = createClipLookup(manifest);
  const missing = [];
  const check = (where, text) => {
    const hit = lookup(text);
    if (!hit) {
      missing.push(`${where}: ${text}`);
      return;
    }
    assert.ok(existsSync(resolve(docs, hit.file)), `${where}: ${hit.file} does not exist`);
  };

  const files = lessonFiles();
  assert.ok(files.length > 0, 'no lesson files found');
  let lessonCount = 0;
  for (const { name, lesson } of files) {
    const phrases = lessonPhrases(lesson);
    assert.ok(phrases.length >= 10, `${name} speaks too few phrases to be real`);
    lessonCount += phrases.length;
    for (const phrase of phrases) {
      check(name, phrase);
    }
  }
  const gifts = giftNames();
  assert.equal(gifts.length, 15, 'items.json should have 15 gifts');
  for (const name of gifts) {
    check('items.json', name);
  }
  const ui = uiPhrases();
  assert.ok(ui.includes('الرئيسية') && ui.includes('لا توجد هدية'));
  for (const phrase of ui) {
    check('ui', phrase);
  }
  assert.deepEqual(missing, [], `phrases with no clip:\n${missing.join('\n')}`);
  assert.ok(lessonCount > 0);
});

test('voice: the manifest lists only existing files, in normal form, all precached', () => {
  assert.equal(manifest.voice, 'stella');
  assert.ok(Array.isArray(manifest.clips) && manifest.clips.length > 0);
  const precache = new Set(precacheList());
  assert.ok(precache.has('audio/manifest.json'), 'audio/manifest.json is not precached');

  const texts = new Set();
  const files = new Set();
  const keys = new Set();
  for (const clip of manifest.clips) {
    const label = JSON.stringify(clip.text);
    assert.equal(typeof clip.text, 'string', `${label}: text`);
    assert.equal(typeof clip.source_text, 'string', `${label}: source_text`);
    assert.equal(typeof clip.file, 'string', `${label}: file`);
    assert.equal(typeof clip.key, 'string', `${label}: key`);
    assert.ok(Number.isFinite(clip.seconds) && clip.seconds > 0, `${label}: seconds`);
    assert.equal(clip.text, normalise(clip.text), `${label} is not in normal form`);
    assert.ok(clip.text.length > 0, 'an empty clip text');
    assert.equal(normalise(clip.source_text), clip.text, `${label}: source_text is another phrase`);
    assert.match(clip.file, /^audio\/stella\/[a-z]+\/[a-z0-9-]+\.mp3$/, `${label}: unexpected path ${clip.file}`);
    assert.ok(existsSync(resolve(docs, clip.file)), `${label}: ${clip.file} does not exist`);
    assert.ok(statSync(resolve(docs, clip.file)).size > 0, `${label}: ${clip.file} is empty`);
    assert.ok(precache.has(clip.file), `${label}: ${clip.file} is not precached`);
    assert.ok(!texts.has(clip.text), `${label} is listed twice`);
    assert.ok(!files.has(clip.file), `${clip.file} is listed twice`);
    assert.ok(!keys.has(clip.key), `${clip.key} is listed twice`);
    texts.add(clip.text);
    files.add(clip.file);
    keys.add(clip.key);
  }

  // No clip file on disk that the manifest forgot.
  const onDisk = walk(resolve(docs, 'audio'))
    .map((path) => relative(docs, path).split(sep).join('/'))
    .filter((path) => path.endsWith('.mp3'))
    .sort();
  assert.deepEqual(onDisk, [...files].sort(), 'docs/audio has clips the manifest does not list');
});

test('voice: clips stay within the size budget', () => {
  const lookup = createClipLookup(manifest);
  const sizeOf = (file) => statSync(resolve(docs, file)).size;
  let total = 0;
  for (const clip of manifest.clips) {
    const size = sizeOf(clip.file);
    assert.ok(size <= FILE_BUDGET, `${clip.file} is ${size} bytes, over ${FILE_BUDGET}`);
    total += size;
  }
  assert.ok(total <= TOTAL_BUDGET, `all clips are ${total} bytes, over ${TOTAL_BUDGET}`);

  for (const { name, lesson } of lessonFiles()) {
    const used = new Set();
    for (const phrase of lessonPhrases(lesson)) {
      const hit = lookup(phrase);
      if (hit) {
        used.add(hit.file);
      }
    }
    assert.ok(used.size > 0, `${name} uses no clips`);
    const lessonTotal = [...used].reduce((sum, file) => sum + sizeOf(file), 0);
    assert.ok(lessonTotal <= LESSON_BUDGET, `${name} clips are ${lessonTotal} bytes, over ${LESSON_BUDGET}`);
  }
});
