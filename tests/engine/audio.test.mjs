import test from 'node:test';
import assert from 'node:assert/strict';
import { createAudio } from '../../docs/engine/audio.js';

const flush = () => new Promise((resolve) => setImmediate(resolve));

function within(promise, ms = 1000) {
  let id;
  const timeout = new Promise((_, reject) => {
    id = setTimeout(() => reject(new Error('timed out waiting for speak to resolve')), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(id));
}

class FakeUtterance {
  constructor(text) {
    this.text = text;
    this.lang = '';
    this.voice = null;
    this.onend = null;
    this.onerror = null;
    this.listeners = { end: [], error: [] };
  }

  addEventListener(type, handler) {
    if (!this.listeners[type]) {
      this.listeners[type] = [];
    }
    this.listeners[type].push(handler);
  }

  removeEventListener(type, handler) {
    const list = this.listeners[type];
    if (!list) {
      return;
    }
    this.listeners[type] = list.filter((entry) => entry !== handler);
  }

  fire(type, event) {
    const handler = this[`on${type}`];
    if (typeof handler === 'function') {
      handler(event);
    }
    for (const entry of [...(this.listeners[type] || [])]) {
      entry(event);
    }
  }

  end() {
    this.fire('end', { type: 'end' });
  }

  fail() {
    this.fire('error', { type: 'error', error: 'synthesis-failed' });
  }
}

function createFakeSynth({ voices = [], throwOnSpeak = false } = {}) {
  let voiceList = voices.slice();
  const listeners = new Map();
  const synth = {
    spoken: [],
    cancelCalls: 0,
    throwOnSpeak,
    getVoices() {
      return voiceList.slice();
    },
    addEventListener(type, handler) {
      if (!listeners.has(type)) {
        listeners.set(type, []);
      }
      listeners.get(type).push(handler);
    },
    removeEventListener(type, handler) {
      const list = listeners.get(type);
      if (!list) {
        return;
      }
      listeners.set(type, list.filter((entry) => entry !== handler));
    },
    setVoices(next) {
      voiceList = next.slice();
      for (const handler of [...(listeners.get('voiceschanged') || [])]) {
        handler({ type: 'voiceschanged' });
      }
    },
    speak(utterance) {
      synth.spoken.push(utterance);
      const shouldThrow =
        synth.throwOnSpeak === true ||
        (typeof synth.throwOnSpeak === 'number' && synth.throwOnSpeak > 0);
      if (shouldThrow) {
        if (typeof synth.throwOnSpeak === 'number') {
          synth.throwOnSpeak -= 1;
        }
        throw new Error('speak failed');
      }
    },
    cancel() {
      synth.cancelCalls += 1;
    },
  };
  return synth;
}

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
      if (!listeners[type]) {
        listeners[type] = [];
      }
      listeners[type].push(handler);
    },
    removeEventListener(type, handler) {
      const list = listeners[type];
      if (!list) {
        return;
      }
      listeners[type] = list.filter((entry) => entry !== handler);
    },
    play() {
      player.playCalls += 1;
      if (playThrows) {
        throw new Error('play failed');
      }
      if (playRejects) {
        return Promise.reject(new Error('play rejected'));
      }
      return Promise.resolve();
    },
    pause() {
      player.pauseCalls += 1;
    },
    fire(type, event) {
      const handler = player[`on${type}`];
      if (typeof handler === 'function') {
        handler(event);
      }
      for (const entry of [...(listeners[type] || [])]) {
        entry(event);
      }
    },
    finish() {
      player.fire('ended', { type: 'ended' });
    },
    fail() {
      player.fire('error', { type: 'error' });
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

function makeAudio(options = {}) {
  const synth =
    options.synth === undefined
      ? createFakeSynth({ voices: [{ lang: 'ar-SA', name: 'Arabic', localService: true }] })
      : options.synth;
  const timers = options.timers ?? createFakeTimers();
  const players = [];
  const playerOptions = options.playerOptions ?? {};
  const createPlayer =
    options.createPlayer ??
    ((src) => {
      const player = createFakePlayer(src, playerOptions);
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
  return { audio, synth, timers, players };
}

test('works in Node with no window and never rejects without speech support', async () => {
  const audio = createAudio();
  assert.equal(await audio.hasArabicVoice(), false);
  assert.deepEqual(await audio.speak('hello'), { status: 'unavailable' });
});

test('resolves unavailable when the synth is missing', async () => {
  const { audio } = makeAudio({ synth: null });
  assert.equal(await audio.hasArabicVoice(), false);
  assert.deepEqual(await audio.speak('no speech'), { status: 'unavailable' });
});

test('speaks requests FIFO with an Arabic voice and ar-SA', async () => {
  const synth = createFakeSynth({
    voices: [
      { lang: 'en-US', name: 'English' },
      { lang: 'ar-EG', name: 'Arabic Egypt', localService: true },
    ],
  });
  const { audio } = makeAudio({ synth });
  const first = audio.speak('one');
  const second = audio.speak('two');
  await flush();
  assert.equal(synth.spoken.length, 1);
  assert.equal(synth.spoken[0].text, 'one');
  assert.equal(synth.spoken[0].lang, 'ar-SA');
  assert.equal(synth.spoken[0].voice.name, 'Arabic Egypt');
  synth.spoken[0].end();
  assert.deepEqual(await first, { status: 'done' });
  await flush();
  assert.equal(synth.spoken.length, 2);
  assert.equal(synth.spoken[1].text, 'two');
  synth.spoken[1].end();
  assert.deepEqual(await second, { status: 'done' });
  assert.equal(synth.cancelCalls, 0);
});

test('an utterance error resolves error and starts the next queued item', async () => {
  const synth = createFakeSynth({ voices: [{ lang: 'ar', localService: true }] });
  const { audio } = makeAudio({ synth });
  const first = audio.speak('one');
  const second = audio.speak('two');
  await flush();
  synth.spoken[0].fail();
  assert.deepEqual(await first, { status: 'error' });
  await flush();
  assert.equal(synth.spoken.length, 2);
  assert.equal(synth.spoken[1].text, 'two');
  synth.spoken[1].end();
  assert.deepEqual(await second, { status: 'done' });
});

test('a throwing synth.speak resolves error and continues', async () => {
  const synth = createFakeSynth({ voices: [{ lang: 'ar-SA', localService: true }], throwOnSpeak: 1 });
  const { audio } = makeAudio({ synth });
  const first = audio.speak('boom');
  const second = audio.speak('after');
  await flush();
  assert.deepEqual(await first, { status: 'error' });
  await flush();
  assert.equal(synth.spoken.length, 2);
  assert.equal(synth.spoken[1].text, 'after');
  synth.spoken[1].end();
  assert.deepEqual(await second, { status: 'done' });
});

test('waits for a late voiceschanged event before speaking', async () => {
  const synth = createFakeSynth({ voices: [] });
  const { audio } = makeAudio({ synth });
  const result = audio.speak('late');
  await flush();
  assert.equal(synth.spoken.length, 0);
  synth.setVoices([{ lang: 'ar-SA', name: 'Late Arabic', localService: true }]);
  await flush();
  assert.equal(synth.spoken.length, 1);
  assert.equal(synth.spoken[0].voice.name, 'Late Arabic');
  synth.spoken[0].end();
  assert.deepEqual(await result, { status: 'done' });
});

test('hasArabicVoice resolves true when voices arrive late', async () => {
  const synth = createFakeSynth({ voices: [] });
  const { audio, timers } = makeAudio({ synth });
  const pending = audio.hasArabicVoice();
  await flush();
  synth.setVoices([{ lang: 'ar-MA', localService: true }]);
  assert.equal(await pending, true);
  assert.equal(timers.pending(), 0);
});

test('resolves unavailable when no Arabic voice arrives before the timeout', async () => {
  const synth = createFakeSynth({ voices: [{ lang: 'en-US', name: 'English' }] });
  const { audio, timers } = makeAudio({ synth });
  const result = audio.speak('hello');
  await flush();
  assert.equal(synth.spoken.length, 0);
  timers.advance(3000);
  assert.deepEqual(await result, { status: 'unavailable' });
  assert.equal(synth.spoken.length, 0);
  const has = audio.hasArabicVoice();
  timers.advance(3000);
  assert.equal(await has, false);
});

test('cancel stops playback, empties the queue, and resolves every pending promise', async () => {
  const synth = createFakeSynth({ voices: [{ lang: 'ar-SA', localService: true }] });
  const { audio } = makeAudio({ synth });
  const first = audio.speak('one');
  const second = audio.speak('two');
  await flush();
  assert.equal(synth.spoken.length, 1);
  audio.cancel();
  assert.deepEqual(await first, { status: 'cancelled' });
  assert.deepEqual(await second, { status: 'cancelled' });
  assert.equal(synth.cancelCalls, 1);
  await flush();
  assert.equal(synth.spoken.length, 1);
});

test('late end and error from a cancelled item cannot finish or skip a newer item', async () => {
  const synth = createFakeSynth({ voices: [{ lang: 'ar-SA', localService: true }] });
  const { audio } = makeAudio({ synth });
  const first = audio.speak('one');
  await flush();
  const oldUtterance = synth.spoken[0];
  const lateEnd = oldUtterance.onend;
  const lateError = oldUtterance.onerror;
  audio.cancel();
  assert.deepEqual(await first, { status: 'cancelled' });
  const next = audio.speak('two');
  const third = audio.speak('three');
  await flush();
  assert.equal(synth.spoken.length, 2);
  assert.equal(synth.spoken[1].text, 'two');
  lateEnd();
  lateError();
  await flush();
  assert.equal(synth.spoken.length, 2);
  let settled = false;
  next.then(() => {
    settled = true;
  });
  await flush();
  assert.equal(settled, false);
  synth.spoken[1].end();
  assert.deepEqual(await next, { status: 'done' });
  await flush();
  assert.equal(synth.spoken.length, 3);
  assert.equal(synth.spoken[2].text, 'three');
  synth.spoken[2].end();
  assert.deepEqual(await third, { status: 'done' });
});

test('cancel during voices loading resolves cancelled and never speaks', async () => {
  const synth = createFakeSynth({ voices: [] });
  const { audio, timers } = makeAudio({ synth });
  const result = audio.speak('waiting');
  await flush();
  audio.cancel();
  assert.deepEqual(await result, { status: 'cancelled' });
  synth.setVoices([{ lang: 'ar-SA', localService: true }]);
  await flush();
  assert.equal(synth.spoken.length, 0);
  timers.advance(3000);
  await flush();
  assert.equal(synth.spoken.length, 0);
});

test('safety timeout frees the queue when end never fires', async () => {
  const synth = createFakeSynth({ voices: [{ lang: 'ar-SA', localService: true }] });
  const { audio, timers } = makeAudio({ synth });
  const first = audio.speak('stuck');
  const second = audio.speak('next');
  await flush();
  assert.equal(synth.spoken.length, 1);
  timers.advance(15000);
  assert.deepEqual(await first, { status: 'done' });
  await flush();
  assert.equal(synth.spoken.length, 2);
  assert.equal(synth.spoken[1].text, 'next');
  synth.spoken[1].end();
  assert.deepEqual(await second, { status: 'done' });
});

test('plays an explicit {file} through createPlayer', async () => {
  const synth = createFakeSynth({ voices: [{ lang: 'ar-SA', localService: true }] });
  const { audio, players } = makeAudio({ synth });
  const result = audio.speak({ file: 'audio/lesson-1.mp3' });
  await flush();
  assert.equal(players.length, 1);
  assert.equal(players[0].src, 'audio/lesson-1.mp3');
  assert.equal(players[0].playCalls, 1);
  assert.equal(synth.spoken.length, 0);
  players[0].finish();
  assert.deepEqual(await result, { status: 'done' });
});

test('a player error resolves error and continues with the next item', async () => {
  const synth = createFakeSynth({ voices: [{ lang: 'ar-SA', localService: true }] });
  const { audio, players } = makeAudio({ synth });
  const first = audio.speak({ file: 'audio/broken.mp3' });
  const second = audio.speak('spoken next');
  await flush();
  assert.equal(players.length, 1);
  players[0].fail();
  assert.deepEqual(await first, { status: 'error' });
  await flush();
  assert.equal(synth.spoken.length, 1);
  assert.equal(synth.spoken[0].text, 'spoken next');
  synth.spoken[0].end();
  assert.deepEqual(await second, { status: 'done' });
});

test('a rejected play() promise resolves error', async () => {
  const synth = createFakeSynth({ voices: [{ lang: 'ar-SA', localService: true }] });
  const { audio, players } = makeAudio({ synth, playerOptions: { playRejects: true } });
  const result = audio.speak({ file: 'audio/rejected.mp3' });
  assert.deepEqual(await result, { status: 'error' });
  assert.equal(players.length, 1);
});

test('a throwing createPlayer resolves error without rejecting speak', async () => {
  const synth = createFakeSynth({ voices: [{ lang: 'ar-SA', localService: true }] });
  const { audio } = makeAudio({
    synth,
    createPlayer: () => {
      throw new Error('cannot create');
    },
  });
  const result = await audio.speak({ file: 'audio/missing.mp3' });
  assert.deepEqual(result, { status: 'error' });
});

test('cancel during file playback pauses and resets the player', async () => {
  const synth = createFakeSynth({ voices: [{ lang: 'ar-SA', localService: true }] });
  const { audio, players } = makeAudio({ synth });
  const first = audio.speak({ file: 'audio/long.mp3' });
  const second = audio.speak('queued speech');
  await flush();
  assert.equal(players.length, 1);
  players[0].currentTime = 42;
  audio.cancel();
  assert.deepEqual(await first, { status: 'cancelled' });
  assert.deepEqual(await second, { status: 'cancelled' });
  assert.equal(players[0].pauseCalls, 1);
  assert.equal(players[0].currentTime, 0);
  assert.equal(synth.spoken.length, 0);
});

test('safety timeout also frees a stuck file playback', async () => {
  const synth = createFakeSynth({ voices: [{ lang: 'ar-SA', localService: true }] });
  const { audio, timers, players } = makeAudio({ synth });
  const first = audio.speak({ file: 'audio/stuck.mp3' });
  const second = audio.speak('after file');
  await flush();
  timers.advance(15000);
  assert.deepEqual(await first, { status: 'done' });
  await flush();
  assert.equal(synth.spoken.length, 1);
  synth.spoken[0].end();
  assert.deepEqual(await second, { status: 'done' });
  assert.equal(players.length, 1);
});

test('setSource replaces speech with a recorded file and can fall back to speech', async () => {
  const synth = createFakeSynth({ voices: [{ lang: 'ar-SA', localService: true }] });
  const { audio, players } = makeAudio({ synth });
  audio.setSource((text) => (text === 'hello' ? { file: 'audio/hello.mp3' } : null));
  const first = audio.speak('hello');
  await flush();
  assert.equal(players.length, 1);
  assert.equal(players[0].src, 'audio/hello.mp3');
  players[0].finish();
  assert.deepEqual(await first, { status: 'done' });
  const second = audio.speak('other');
  await flush();
  assert.equal(synth.spoken.length, 1);
  assert.equal(synth.spoken[0].text, 'other');
  synth.spoken[0].end();
  assert.deepEqual(await second, { status: 'done' });
});

test('a throwing or unusable setSource falls back to Web Speech', async () => {
  const synth = createFakeSynth({ voices: [{ lang: 'ar-SA', localService: true }] });
  const { audio, players } = makeAudio({ synth });
  audio.setSource(() => {
    throw new Error('lookup failed');
  });
  const first = audio.speak('still spoken');
  await flush();
  assert.equal(players.length, 0);
  assert.equal(synth.spoken.length, 1);
  synth.spoken[0].end();
  assert.deepEqual(await first, { status: 'done' });
  audio.setSource(() => ({ file: '' }));
  const second = audio.speak('again');
  await flush();
  assert.equal(players.length, 0);
  assert.equal(synth.spoken.length, 2);
  synth.spoken[1].end();
  assert.deepEqual(await second, { status: 'done' });
});

test('malformed input resolves error and does not block the next item', async () => {
  const synth = createFakeSynth({ voices: [{ lang: 'ar-SA', localService: true }] });
  const { audio } = makeAudio({ synth });
  const bad = audio.speak(null);
  const good = audio.speak('good');
  assert.deepEqual(await bad, { status: 'error' });
  await flush();
  assert.equal(synth.spoken.length, 1);
  assert.equal(synth.spoken[0].text, 'good');
  synth.spoken[0].end();
  assert.deepEqual(await good, { status: 'done' });
});

test('a missing Utterance resolves unavailable for each request', async () => {
  const synth = createFakeSynth({ voices: [{ lang: 'ar-SA', localService: true }] });
  const audio = createAudio({ synth, Utterance: null });
  const first = audio.speak('one');
  const second = audio.speak('two');
  assert.deepEqual(await first, { status: 'unavailable' });
  assert.deepEqual(await second, { status: 'unavailable' });
  assert.equal(synth.spoken.length, 0);
});

test('voiceschanged without an Arabic voice keeps waiting for one', async () => {
  const synth = createFakeSynth({ voices: [] });
  const { audio } = makeAudio({ synth });
  const result = audio.speak('wait');
  await flush();
  synth.setVoices([{ lang: 'en-US' }, { lang: 'arn-CL' }]);
  await flush();
  assert.equal(synth.spoken.length, 0);
  synth.setVoices([{ lang: 'ar_SA', localService: true }]);
  await flush();
  assert.equal(synth.spoken.length, 1);
  synth.spoken[0].end();
  assert.deepEqual(await result, { status: 'done' });
});

test('after the voices timeout the next queued item still runs', async () => {
  const synth = createFakeSynth({ voices: [] });
  const { audio, timers, players } = makeAudio({ synth });
  const first = audio.speak('no voice');
  const second = audio.speak({ file: 'audio/next.mp3' });
  await flush();
  assert.equal(players.length, 0);
  timers.advance(3000);
  assert.deepEqual(await first, { status: 'unavailable' });
  assert.equal(players.length, 1);
  players[0].finish();
  assert.deepEqual(await second, { status: 'done' });
});

test('cancel during voices loading drops the queue and a new request works', async () => {
  const synth = createFakeSynth({ voices: [] });
  const { audio, timers } = makeAudio({ synth });
  const first = audio.speak('one');
  const second = audio.speak('two');
  await flush();
  audio.cancel();
  assert.deepEqual(await first, { status: 'cancelled' });
  assert.deepEqual(await second, { status: 'cancelled' });
  const third = audio.speak('three');
  synth.setVoices([{ lang: 'ar-SA', localService: true }]);
  await flush();
  assert.deepEqual(synth.spoken.map((u) => u.text), ['three']);
  timers.advance(3000);
  await flush();
  assert.equal(synth.spoken.length, 1);
  synth.spoken[0].end();
  assert.deepEqual(await third, { status: 'done' });
});

test('late player events after cancel cannot finish a newer item', async () => {
  const { audio, players } = makeAudio();
  const first = audio.speak({ file: 'audio/old.mp3' });
  const lateEnd = players[0].onended;
  const lateError = players[0].onerror;
  audio.cancel();
  assert.deepEqual(await first, { status: 'cancelled' });
  let outcome = null;
  const next = audio.speak({ file: 'audio/new.mp3' });
  const third = audio.speak({ file: 'audio/third.mp3' });
  next.then((value) => {
    outcome = value;
  });
  lateEnd();
  lateError();
  players[0].finish();
  players[0].fail();
  await flush();
  assert.equal(outcome, null);
  assert.equal(players.length, 2);
  players[1].finish();
  assert.deepEqual(await next, { status: 'done' });
  assert.equal(players.length, 3);
  players[2].finish();
  assert.deepEqual(await third, { status: 'done' });
});

test('the safety timeout stops the stuck utterance before the next one', async () => {
  const synth = createFakeSynth({ voices: [{ lang: 'ar-SA', localService: true }] });
  const { audio, timers } = makeAudio({ synth });
  const log = [];
  const speak = synth.speak;
  synth.speak = (utterance) => {
    log.push(`speak ${utterance.text}`);
    speak(utterance);
  };
  synth.cancel = () => {
    log.push('cancel');
    // A real browser reports the interrupted utterance as an error.
    synth.spoken.at(-1).fail();
  };
  const first = audio.speak('stuck');
  const second = audio.speak('next');
  await flush();
  timers.advance(15000);
  assert.deepEqual(await first, { status: 'done' });
  await flush();
  assert.deepEqual(log, ['speak stuck', 'cancel', 'speak next']);
  synth.spoken[1].end();
  assert.deepEqual(await second, { status: 'done' });
  assert.equal(timers.pending(), 0);
});

test('the safety timeout stops a stuck player', async () => {
  const { audio, timers, players } = makeAudio();
  const result = audio.speak({ file: 'audio/stuck.mp3' });
  players[0].currentTime = 7;
  timers.advance(15000);
  assert.deepEqual(await result, { status: 'done' });
  assert.equal(players[0].pauseCalls, 1);
  assert.equal(players[0].currentTime, 0);
});

test('a finished item leaves no safety timer behind', async () => {
  const { audio, synth, timers } = makeAudio();
  const result = audio.speak('one');
  await flush();
  assert.equal(timers.pending(), 1);
  synth.spoken[0].end();
  assert.deepEqual(await result, { status: 'done' });
  assert.equal(timers.pending(), 0);
});

test('setSource is consulted when a request reaches the head of the queue', async () => {
  const { audio, synth, players } = makeAudio();
  const first = audio.speak('one');
  const second = audio.speak('two');
  await flush();
  audio.setSource(() => ({ file: 'audio/two.mp3' }));
  assert.equal(players.length, 0);
  synth.spoken[0].end();
  assert.deepEqual(await first, { status: 'done' });
  assert.equal(players.length, 1);
  assert.equal(players[0].src, 'audio/two.mp3');
  players[0].finish();
  assert.deepEqual(await second, { status: 'done' });
});

test('accepts Arabic three-letter language tags such as arb and arz', async () => {
  for (const lang of ['arb', 'arz']) {
    const synth = createFakeSynth({
      voices: [{ lang, name: `Arabic ${lang}`, localService: true }],
    });
    const { audio } = makeAudio({ synth });
    const result = audio.speak('one');
    await flush();
    assert.equal(synth.spoken.length, 1);
    assert.equal(synth.spoken[0].voice.name, `Arabic ${lang}`);
    synth.spoken[0].end();
    assert.deepEqual(await result, { status: 'done' });
  }
});

test('an on-device Arabic voice is preferred over a network voice', async () => {
  const synth = createFakeSynth({
    voices: [
      { lang: 'ar-SA', name: 'Network', localService: false },
      { lang: 'ar-EG', name: 'Device', localService: true },
    ],
  });
  const { audio } = makeAudio({ synth });
  const result = audio.speak('one');
  await flush();
  assert.equal(synth.spoken[0].voice.name, 'Device');
  synth.spoken[0].end();
  assert.deepEqual(await result, { status: 'done' });
});

test('only network Arabic voices resolve unavailable and never speak', async () => {
  const synth = createFakeSynth({
    voices: [
      { lang: 'ar-SA', name: 'Network SA', localService: false },
      { lang: 'ar-EG', name: 'Network EG', localService: false },
      { lang: 'en-US', name: 'English', localService: true },
    ],
  });
  const { audio, timers } = makeAudio({ synth });
  const has = audio.hasArabicVoice();
  await flush();
  timers.advance(3000);
  assert.equal(await has, false);
  const result = audio.speak('network only');
  await flush();
  assert.equal(synth.spoken.length, 0);
  timers.advance(3000);
  assert.deepEqual(await result, { status: 'unavailable' });
  assert.equal(synth.spoken.length, 0);
});

test('never speaks when the on-device voice is gone at the moment of use', async () => {
  const synth = createFakeSynth();
  let reads = 0;
  synth.getVoices = () => {
    reads += 1;
    return reads === 1
      ? [{ lang: 'ar-SA', name: 'Device', localService: true }]
      : [{ lang: 'ar-SA', name: 'Network', localService: false }];
  };
  const { audio, timers, players } = makeAudio({ synth });
  const first = audio.speak('one');
  const second = audio.speak({ file: 'audio/next.mp3' });
  await flush();
  assert.equal(reads, 2);
  assert.equal(synth.spoken.length, 0);
  assert.deepEqual(await within(first), { status: 'unavailable' });
  assert.equal(players.length, 1);
  players[0].finish();
  assert.deepEqual(await within(second), { status: 'done' });
  assert.equal(timers.pending(), 0);
});

test('rejects unsafe file paths as error without creating a player', async () => {
  const synth = createFakeSynth({ voices: [{ lang: 'ar-SA', localService: true }] });
  const { audio, players } = makeAudio({ synth });
  const unsafe = [
    'http://example.com/a.mp3',
    'https://example.com/a.mp3',
    'data:audio/mp3;base64,AAAA',
    'javascript:alert(1)',
    '/audio/a.mp3',
    '\\audio\\a.mp3',
    '../secret.mp3',
    'audio/../../secret.mp3',
    'audio\\..\\secret.mp3',
    '\u0000//evil.example/a.mp3',
    '\u0001http://evil.example/a.mp3',
    ' \u0000/a.mp3',
    'audio/%2e%2e/secret.mp3',
    'audio/.%2e/x.mp3',
    '%2e%2e/secret.mp3',
    'audio%2f..%2fsecret.mp3',
    '%68ttp://evil.example/a.mp3',
    '%252e%252e/secret.mp3',
    'audio/..?x',
    'audio/..#x',
    'audio/..%23x',
  ];
  for (const file of unsafe) {
    assert.deepEqual(await within(audio.speak({ file })), { status: 'error' });
  }
  assert.equal(players.length, 0);
  const good = audio.speak({ file: 'audio/ok.mp3' });
  await flush();
  assert.equal(players.length, 1);
  assert.equal(players[0].src, 'audio/ok.mp3');
  players[0].finish();
  assert.deepEqual(await good, { status: 'done' });
});

test('rejects an unsafe file returned by setSource without creating a player', async () => {
  const synth = createFakeSynth({ voices: [{ lang: 'ar-SA', localService: true }] });
  const { audio, players } = makeAudio({ synth });
  audio.setSource(() => ({ file: 'https://example.com/a.mp3' }));
  const result = audio.speak('hello');
  await flush();
  assert.equal(players.length, 0);
  assert.equal(synth.spoken.length, 0);
  assert.deepEqual(await within(result), { status: 'error' });
});

test('cancel is safe when idle and after everything finished', async () => {
  const synth = createFakeSynth({ voices: [{ lang: 'ar-SA', localService: true }] });
  const { audio } = makeAudio({ synth });
  assert.doesNotThrow(() => audio.cancel());
  const result = audio.speak('one');
  await flush();
  synth.spoken[0].end();
  assert.deepEqual(await result, { status: 'done' });
  assert.doesNotThrow(() => audio.cancel());
});
