// 18x: the first clip of a lesson must never be dropped or cut short on a slow device.
// docs/engine/audio.js runs ONE timer per clip item:
//   asked   (play() called, no 'playing' yet)  START timer, CLIP_START_MS = 8000
//   started (first 'playing')                  END timer, clip length + CLIP_GRACE_MS (3000)
//   ended / failed / cancelled                 none
// and reports "idle now / tell me when idle" for the home reload (docs/engine/sw-update.js).
// Fake timers and a fake player that fires 'playing'/'ended' when the test says: no real waiting.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createAudio } from '../../docs/engine/audio.js';
import { createClipLookup } from '../../docs/engine/voice-clips.js';

const here = dirname(fileURLToPath(import.meta.url));
const docs = resolve(here, '../..', 'docs');
const manifest = JSON.parse(readFileSync(resolve(docs, 'audio/manifest.json'), 'utf8'));

// the contract values (task 18x); written out here so a changed constant fails the tests
const CLIP_START_MS = 8000;
const CLIP_GRACE_MS = 3000;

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
    getVoices() {
      return voices.slice();
    },
    addEventListener() {},
    removeEventListener() {},
    speak(utterance) {
      synth.spoken.push(utterance);
    },
    cancel() {},
  };
  return synth;
}

const ARABIC = [{ lang: 'ar-SA', name: 'Device Arabic', localService: true }];

function createFakePlayer(src, { playRejects = false } = {}) {
  const listeners = {};
  const player = {
    src,
    currentTime: 0,
    playCalls: 0,
    pauseCalls: 0,
    onended: null,
    onerror: null,
    onplaying: null,
    addEventListener(type, handler) {
      (listeners[type] ||= []).push(handler);
    },
    removeEventListener(type, handler) {
      listeners[type] = (listeners[type] || []).filter((entry) => entry !== handler);
    },
    play() {
      player.playCalls += 1;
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
    pending() {
      return timers.size;
    },
  };
}

function makeAudio({ voices = ARABIC, playerOptions = {} } = {}) {
  const synth = createFakeSynth({ voices });
  const timers = createFakeTimers();
  const players = [];
  const audio = createAudio({
    synth,
    Utterance: FakeUtterance,
    createPlayer: (src) => {
      const player = createFakePlayer(src, playerOptions);
      players.push(player);
      return player;
    },
    setTimer: timers.setTimeout,
    clearTimer: timers.clearTimeout,
  });
  audio.setSource(createClipLookup(manifest));
  return { audio, synth, timers, players };
}

function watch(promise) {
  const state = { settled: false };
  promise.then(() => {
    state.settled = true;
  });
  return state;
}

// ---- the required tests ----

test('audio: a clip that starts late (after the old 3 s grace) is not dropped and plays to the end', async () => {
  // the first clip of the first lesson, as measured on the slow phone: it began 3.3 s after play()
  const clip = clipFor('مَ');
  const length = Math.ceil(clip.seconds * 1000);
  const oldLimit = length + CLIP_GRACE_MS;
  // the whole scenario stays inside CLIP_START_MS, so only the old (wrong) limit could drop it
  assert.ok(oldLimit + 1000 + length + 500 < CLIP_START_MS, 'the scenario needs a short first clip');

  const { audio, synth, timers, players } = makeAudio();
  const result = audio.speak('مَ');
  const state = watch(result);
  await flush();
  assert.equal(players.length, 1);
  const player = players[0];
  assert.equal(player.src, clip.file);
  assert.equal(player.playCalls, 1);

  // still loading, well past the old limit (length + 3 s from play()): not dropped
  timers.advance(oldLimit + 1000);
  await flush();
  assert.equal(player.pauseCalls, 0, 'the clip was stopped before it could start');
  assert.equal(synth.spoken.length, 0, 'the device voice took over from a clip that was only slow');
  assert.equal(state.settled, false);

  // it starts, and plays its whole length (and a little over) without being cut off
  player.fire('playing');
  timers.advance(length + 500);
  await flush();
  assert.equal(player.pauseCalls, 0, 'the clip was cut off while it was playing');
  assert.equal(synth.spoken.length, 0);
  assert.equal(state.settled, false);

  player.finish();
  assert.deepEqual(await within(result), { status: 'done' });
  assert.equal(player.pauseCalls, 0);
  assert.equal(synth.spoken.length, 0);
  assert.deepEqual(audio.getSpeechReport().errors, []);
  assert.equal(timers.pending(), 0, 'a clip timer was left behind');
});

test('audio: the end limit counts from when the clip starts playing, not from play()', async () => {
  const clip = clipFor('مَ');
  const endLimit = Math.ceil(clip.seconds * 1000) + CLIP_GRACE_MS;

  // starts 5 s after play(); then it has its full length + 3 s from THAT moment
  {
    const { audio, synth, timers, players } = makeAudio();
    const result = audio.speak('مَ');
    await flush();
    const player = players[0];
    timers.advance(5000);
    await flush();
    player.fire('playing');
    timers.advance(endLimit - 1);
    await flush();
    assert.equal(player.pauseCalls, 0, 'the end limit was counted from play(), or the start limit still ran');
    assert.equal(synth.spoken.length, 0);

    // it never ends: stalled exactly at the end limit, then the device voice says the phrase
    timers.advance(1);
    await flush();
    assert.equal(player.pauseCalls, 1, 'a clip stuck after it started was not stopped');
    assert.equal(synth.spoken.length, 1, 'a clip stuck after it started did not fall back');
    assert.equal(synth.spoken[0].text, 'مَ');
    synth.spoken[0].end();
    assert.deepEqual(await within(result), { status: 'done' });
    assert.deepEqual(audio.getSpeechReport().errors, ['clip:stalled']);
  }

  // a second 'playing' (after a rebuffer) does not move the end limit
  {
    const { audio, synth, timers, players } = makeAudio();
    const result = audio.speak('مَ');
    await flush();
    const player = players[0];
    player.fire('playing');
    timers.advance(1000);
    player.fire('playing');
    timers.advance(endLimit - 1000 - 1);
    await flush();
    assert.equal(player.pauseCalls, 0);
    timers.advance(1);
    await flush();
    assert.equal(player.pauseCalls, 1, "a later 'playing' restarted the end limit");
    assert.equal(synth.spoken.length, 1);
    synth.spoken[0].end();
    assert.deepEqual(await within(result), { status: 'done' });
  }
});

test('audio: a clip that never starts within CLIP_START_MS falls back to the device voice', async () => {
  {
    const { audio, synth, timers, players } = makeAudio();
    const result = audio.speak('مَ');
    const state = watch(result);
    await flush();
    const player = players[0];
    timers.advance(CLIP_START_MS - 1);
    await flush();
    assert.equal(player.pauseCalls, 0, 'the clip was given up before CLIP_START_MS');
    assert.equal(synth.spoken.length, 0);

    timers.advance(1);
    await flush();
    assert.equal(player.pauseCalls, 1, 'the clip that never started was not stopped');
    assert.equal(synth.spoken.length, 1, 'a clip that never started did not fall back');
    assert.equal(synth.spoken[0].text, 'مَ');
    assert.deepEqual(audio.getSpeechReport().errors, ['clip:stalled']);

    // the dropped clip waking up late cannot start or finish the phrase
    player.fire('playing');
    player.finish();
    await flush();
    assert.equal(state.settled, false, 'the dropped clip finished the phrase');
    synth.spoken[0].end();
    assert.deepEqual(await within(result), { status: 'done' });
    assert.equal(timers.pending(), 0);
  }

  // no device voice (the owner's phone): it settles, and the next phrase still plays
  {
    const { audio, synth, timers, players } = makeAudio({ voices: [] });
    const first = audio.speak('مَ');
    const second = audio.speak('التالي');
    await flush();
    timers.advance(CLIP_START_MS);
    await flush();
    timers.advance(3000);
    assert.deepEqual(await within(first), { status: 'unavailable' });
    assert.equal(synth.spoken.length, 0);
    await flush();
    assert.equal(players.length, 2);
    assert.equal(players[1].src, clipFor('التالي').file);
    players[1].fire('playing');
    players[1].finish();
    assert.deepEqual(await within(second), { status: 'done' });
  }
});

test('audio: a clip error still falls back at once', async () => {
  // an error before the clip started
  {
    const { audio, synth, players } = makeAudio();
    const result = audio.speak('مَ');
    await flush();
    players[0].fail();
    await flush();
    assert.equal(synth.spoken.length, 1, 'an error before playing did not fall back at once');
    assert.equal(synth.spoken[0].text, 'مَ');
    assert.equal(players[0].pauseCalls, 1);
    synth.spoken[0].end();
    assert.deepEqual(await within(result), { status: 'done' });
    assert.deepEqual(audio.getSpeechReport().errors, ['clip:error']);
  }

  // an error while it plays
  {
    const { audio, synth, timers, players } = makeAudio();
    const result = audio.speak('مَ');
    await flush();
    players[0].fire('playing');
    timers.advance(200);
    players[0].fail();
    await flush();
    assert.equal(synth.spoken.length, 1, 'an error while playing did not fall back at once');
    synth.spoken[0].end();
    assert.deepEqual(await within(result), { status: 'done' });
    assert.deepEqual(audio.getSpeechReport().errors, ['clip:error']);
  }

  // play() refused
  {
    const { audio, synth } = makeAudio({ playerOptions: { playRejects: true } });
    const result = audio.speak('مَ');
    await flush();
    assert.equal(synth.spoken.length, 1, 'a refused play() did not fall back at once');
    synth.spoken[0].end();
    assert.deepEqual(await within(result), { status: 'done' });
    assert.deepEqual(audio.getSpeechReport().errors, ['clip:refused']);
  }
});

test('audio: reports idle only when nothing is playing or queued', async () => {
  const { audio, synth, timers, players } = makeAudio();
  const calls = [];
  assert.equal(audio.isIdle(), true);

  // idle already: told on a later turn, once
  audio.whenIdle(() => calls.push('a'));
  assert.deepEqual(calls, [], 'whenIdle must not call back inside the call');
  timers.advance(0);
  assert.deepEqual(calls, ['a']);

  // one clip playing and one queued: busy until both have ended
  const first = audio.speak('مَ');
  const second = audio.speak('مُ');
  assert.equal(audio.isIdle(), false, 'idle while a clip plays');
  audio.whenIdle(() => calls.push('b'));
  await flush();
  timers.advance(0);
  assert.deepEqual(calls, ['a'], 'told idle while a clip was playing');
  players[0].fire('playing');
  players[0].finish();
  assert.deepEqual(await within(first), { status: 'done' });
  assert.equal(audio.isIdle(), false, 'idle while a clip was still queued');
  timers.advance(0);
  assert.deepEqual(calls, ['a'], 'told idle while a clip was still queued');
  players[1].fire('playing');
  players[1].finish();
  assert.deepEqual(await within(second), { status: 'done' });
  assert.equal(audio.isIdle(), true);
  timers.advance(0);
  assert.deepEqual(calls, ['a', 'b']);
  timers.advance(0);
  assert.deepEqual(calls, ['a', 'b'], 'a listener was told twice');

  // a clip that falls back to the device voice is busy until the voice ends
  const fallback = audio.speak('مَ');
  audio.whenIdle(() => calls.push('c'));
  await flush();
  timers.advance(CLIP_START_MS);
  await flush();
  assert.equal(synth.spoken.length, 1);
  timers.advance(0);
  assert.equal(audio.isIdle(), false);
  assert.deepEqual(calls, ['a', 'b']);
  synth.spoken[0].end();
  assert.deepEqual(await within(fallback), { status: 'done' });
  timers.advance(0);
  assert.deepEqual(calls, ['a', 'b', 'c']);

  // cancel() then speak() at once (what every caller does) is not idle in between
  audio.speak('مَ');
  audio.whenIdle(() => calls.push('d'));
  audio.cancel();
  const next = audio.speak('مُ');
  timers.advance(0);
  assert.deepEqual(calls, ['a', 'b', 'c'], 'told idle between cancel() and the next speak()');
  // cancel() with nothing after it is idle
  audio.cancel();
  assert.deepEqual(await within(next), { status: 'cancelled' });
  assert.equal(audio.isIdle(), true);
  timers.advance(0);
  assert.deepEqual(calls, ['a', 'b', 'c', 'd']);

  // a listener that stopped listening is not told
  audio.speak('مَ');
  const off = audio.whenIdle(() => calls.push('e'));
  off();
  audio.cancel();
  timers.advance(0);
  assert.deepEqual(calls, ['a', 'b', 'c', 'd']);
  assert.equal(timers.pending(), 0);
});
