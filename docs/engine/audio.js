const VOICES_TIMEOUT_MS = 3000;
const SAFETY_TIMEOUT_MS = 15000;
const CLIP_GRACE_MS = 3000;
// A recorded clip that has not STARTED playing (no 'playing' event) within
// this long after play() is stalled. A slow phone can need more than 3 s to
// begin the first clip of a lesson.
const CLIP_START_MS = 8000;

// One clip item (a phrase with a recorded clip), and the one timer it runs:
//   asked     play() called, no 'playing' yet    START timer (CLIP_START_MS)
//   started   the first 'playing' event came     END timer (clipLimit)
//   ended     'ended'                            none (settled 'done')
//   failed    'error', play() refused/threw,     none for the clip; the
//             or the START/END timer ran out     device voice takes over
//   cancelled cancel()                           none (settled 'cancelled')
//
// A recorded clip that has not ended within its own length + 3 s, counted
// from when it really started playing, is stalled. Without a known length
// (or with an absurd one) the app-wide safety timeout is the bound.
function clipLimit(seconds) {
  const value = Number(seconds);
  if (seconds === null || seconds === undefined || !Number.isFinite(value) || value <= 0) {
    return SAFETY_TIMEOUT_MS;
  }
  return Math.min(SAFETY_TIMEOUT_MS, Math.ceil(value * 1000) + CLIP_GRACE_MS);
}

function safeGetVoices(synth) {
  if (!synth || typeof synth.getVoices !== 'function') {
    return [];
  }
  try {
    const voices = synth.getVoices();
    return Array.isArray(voices) ? voices : [];
  } catch {
    return [];
  }
}

const ARABIC_3_LETTER = new Set([
  'ara',
  'arb',
  'arz',
  'ary',
  'arq',
  'ars',
  'apc',
  'acm',
  'afb',
  'aeb',
  'ajp',
  'apd',
  'ayl',
]);

function isArabicVoice(voice) {
  if (!voice || typeof voice.lang !== 'string') {
    return false;
  }
  const primary = voice.lang.trim().toLowerCase().split(/[-_]/)[0];
  return primary === 'ar' || ARABIC_3_LETTER.has(primary);
}

// Returns the decoded path when it is a safe relative path inside the site,
// otherwise null. Any control/space character, scheme, leading slash, or `..`
// segment is rejected. The checks run on the percent-decoded value, and a `%`
// left after that single decode is rejected, because the URL parser would
// still read `%2e%2e` as `..`. `?` and `#` also end a segment for that parser.
function safeFile(file) {
  if (typeof file !== 'string') {
    return null;
  }
  if (/[\u0000-\u0020\u007f]/.test(file)) {
    return null;
  }
  let value;
  try {
    value = decodeURIComponent(file);
  } catch {
    return null;
  }
  if (!value || value.includes('%') || /[\u0000-\u0020\u007f]/.test(value)) {
    return null;
  }
  if (value.startsWith('/') || value.startsWith('\\')) {
    return null;
  }
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(value)) {
    return null;
  }
  const segments = value.split(/[\\/?#]+/);
  if (segments.some((segment) => segment === '..')) {
    return null;
  }
  return value;
}

function hasBeenActive() {
  try {
    const activation = globalThis.navigator && globalThis.navigator.userActivation;
    return Boolean(activation && activation.hasBeenActive === true);
  } catch {
    return false;
  }
}

function errorKind(event) {
  if (event && typeof event.error === 'string' && event.error) {
    return event.error;
  }
  return 'unknown';
}

export function createAudio({
  synth = globalThis.speechSynthesis,
  Utterance = globalThis.SpeechSynthesisUtterance,
  createPlayer = (src) => new globalThis.Audio(src),
  setTimer = (fn, ms) => setTimeout(fn, ms),
  clearTimer = (id) => clearTimeout(id),
} = {}) {
  let queue = [];
  let current = null;
  let sourceFn = null;
  let speechErrors = [];
  let firstSpeechAfterTap = null;
  const reportHandlers = new Set();
  const idleHandlers = new Set();
  let idleTimer = null;

  // Idle: nothing playing and nothing queued.
  function isIdle() {
    return current === null && queue.length === 0;
  }

  // Checked on a later turn, so a cancel() followed at once by speak() (what
  // every caller does) is not reported as idle in between.
  function scheduleIdleCheck() {
    if (idleTimer !== null || idleHandlers.size === 0) {
      return;
    }
    try {
      idleTimer = setTimer(() => {
        idleTimer = null;
        if (!isIdle()) {
          return;
        }
        const handlers = [...idleHandlers];
        idleHandlers.clear();
        for (const handler of handlers) {
          try {
            handler();
          } catch {
            // an idle listener must never break playback
          }
        }
      }, 0);
    } catch {
      idleTimer = null;
    }
  }

  // Calls handler once, on a later turn, the first time the module is idle
  // then (also when it is idle already). Returns a function that stops it.
  function whenIdle(handler) {
    if (typeof handler !== 'function') {
      return () => {};
    }
    const entry = () => handler();
    idleHandlers.add(entry);
    scheduleIdleCheck();
    return () => {
      idleHandlers.delete(entry);
    };
  }

  function copyReport() {
    return {
      errors: speechErrors.slice(),
      firstSpeechAfterTap,
    };
  }

  function notifyReport() {
    const report = copyReport();
    for (const handler of [...reportHandlers]) {
      try {
        handler(report);
      } catch {
        // a report listener must never break playback
      }
    }
  }

  function recordSpeechError(event) {
    speechErrors.push(errorKind(event));
    notifyReport();
  }

  function recordClipError(kind) {
    speechErrors.push(kind);
    notifyReport();
  }

  function noteFirstSpeech() {
    if (firstSpeechAfterTap !== null) {
      return;
    }
    firstSpeechAfterTap = hasBeenActive();
    notifyReport();
  }

  function getSpeechReport() {
    return copyReport();
  }

  function subscribeSpeechReport(handler) {
    if (typeof handler !== 'function') {
      return () => {};
    }
    reportHandlers.add(handler);
    return () => {
      reportHandlers.delete(handler);
    };
  }

  // Only an on-device voice may speak: the app must never use the network.
  function findArabicVoice() {
    const voices = safeGetVoices(synth).filter(isArabicVoice);
    return voices.find((voice) => voice.localService === true) || null;
  }

  function subscribeVoices(handler) {
    if (!synth) {
      return () => {};
    }
    if (typeof synth.addEventListener === 'function') {
      try {
        synth.addEventListener('voiceschanged', handler);
        return () => {
          try {
            synth.removeEventListener('voiceschanged', handler);
          } catch {
            // ignore
          }
        };
      } catch {
        // try the next subscription style
      }
    }
    if (typeof synth.addListener === 'function') {
      try {
        synth.addListener('voiceschanged', handler);
        return () => {
          try {
            if (typeof synth.removeListener === 'function') {
              synth.removeListener('voiceschanged', handler);
            }
          } catch {
            // ignore
          }
        };
      } catch {
        // try the property style
      }
    }
    const previous = synth.onvoiceschanged;
    const wrapped = (event) => {
      if (typeof previous === 'function') {
        try {
          previous.call(synth, event);
        } catch {
          // ignore
        }
      }
      handler(event);
    };
    synth.onvoiceschanged = wrapped;
    return () => {
      if (synth.onvoiceschanged === wrapped) {
        synth.onvoiceschanged = previous;
      }
    };
  }

  function hasArabicVoice() {
    if (!synth || typeof synth.getVoices !== 'function' || typeof synth.speak !== 'function') {
      return Promise.resolve(false);
    }
    if (findArabicVoice()) {
      return Promise.resolve(true);
    }
    return new Promise((resolve) => {
      let settled = false;
      let timer = null;
      let unsubscribe = () => {};
      const finish = (value) => {
        if (settled) {
          return;
        }
        settled = true;
        if (timer !== null) {
          clearTimer(timer);
          timer = null;
        }
        unsubscribe();
        resolve(value);
      };
      const check = () => {
        if (findArabicVoice()) {
          finish(true);
        }
      };
      unsubscribe = subscribeVoices(check);
      if (settled) {
        unsubscribe();
        return;
      }
      if (findArabicVoice()) {
        finish(true);
        return;
      }
      timer = setTimer(() => finish(Boolean(findArabicVoice())), VOICES_TIMEOUT_MS);
    });
  }

  function readInput(input) {
    if (typeof input === 'string') {
      return { text: input, file: null, valid: true };
    }
    if (
      input &&
      typeof input === 'object' &&
      typeof input.file === 'string' &&
      input.file.trim()
    ) {
      return {
        text: typeof input.text === 'string' ? input.text : '',
        file: input.file,
        valid: true,
      };
    }
    return { text: '', file: null, valid: false };
  }

  function detachSpeech(item) {
    const utterance = item.utterance;
    if (!utterance) {
      return;
    }
    try {
      utterance.onend = null;
      utterance.onerror = null;
    } catch {
      // ignore
    }
    try {
      if (typeof utterance.removeEventListener === 'function') {
        utterance.removeEventListener('end', item.onEnd);
        utterance.removeEventListener('error', item.onError);
      }
    } catch {
      // ignore
    }
  }

  function detachPlayer(item) {
    const player = item.player;
    if (!player) {
      return;
    }
    try {
      player.onended = null;
      player.onerror = null;
      player.onplaying = null;
    } catch {
      // ignore
    }
    try {
      if (typeof player.removeEventListener === 'function') {
        player.removeEventListener('ended', item.onEnd);
        player.removeEventListener('error', item.onError);
        player.removeEventListener('playing', item.onPlaying);
      }
    } catch {
      // ignore
    }
  }

  function stopPlayer(player) {
    try {
      if (typeof player.pause === 'function') {
        player.pause();
      }
    } catch {
      // ignore
    }
    try {
      player.currentTime = 0;
    } catch {
      // ignore
    }
  }

  function stopSynth() {
    if (synth && typeof synth.cancel === 'function') {
      try {
        synth.cancel();
      } catch {
        // ignore
      }
    }
  }

  // Safety timeout: stop the stuck sound before the next one starts, so two
  // sounds never overlap and the browser's own speech queue is not left blocked.
  function expire(item) {
    if (item.settled || current !== item) {
      return;
    }
    // Detach first: stopping may fire 'end'/'error' synchronously.
    detachSpeech(item);
    detachPlayer(item);
    if (item.player) {
      stopPlayer(item.player);
    } else {
      stopSynth();
    }
    settle(item, 'done', true);
  }

  function settle(item, status, continueQueue) {
    if (!item || item.settled) {
      return;
    }
    item.settled = true;
    if (item.timer !== null) {
      clearTimer(item.timer);
      item.timer = null;
    }
    detachSpeech(item);
    detachPlayer(item);
    if (current === item) {
      current = null;
    }
    item.resolve({ status });
    if (continueQueue) {
      pump();
    }
    scheduleIdleCheck();
  }

  function pump() {
    if (current) {
      return;
    }
    const item = queue.shift();
    if (!item) {
      return;
    }
    current = item;
    start(item);
  }

  function start(item) {
    if (item.settled || current !== item) {
      return;
    }
    if (!item.valid) {
      settle(item, 'error', true);
      return;
    }
    // An explicit { file } plays as given, with no fallback (it has no phrase).
    if (item.file) {
      const safe = safeFile(item.file);
      if (!safe) {
        settle(item, 'error', true);
        return;
      }
      startFile(item, safe, null);
      return;
    }
    // A phrase plays its recorded clip first; the device voice is the fallback.
    let clip = null;
    if (sourceFn) {
      try {
        const mapped = sourceFn(item.text);
        if (mapped && typeof mapped.file === 'string' && mapped.file.trim()) {
          clip = { file: mapped.file, limit: clipLimit(mapped.seconds) };
        }
      } catch {
        clip = null;
      }
    }
    if (clip) {
      const safe = safeFile(clip.file);
      if (!safe) {
        settle(item, 'error', true);
        return;
      }
      startFile(item, safe, clip);
      return;
    }
    startSpeech(item).catch(() => settle(item, 'error', true));
  }

  // The player could not give this item its sound. A manifest clip falls back
  // to the same phrase with the device voice; an explicit file settles 'error'.
  function playerFailed(item, player, clip, kind) {
    if (item.settled || current !== item || item.player !== player) {
      return;
    }
    if (item.timer !== null) {
      clearTimer(item.timer);
      item.timer = null;
    }
    // Detach first: stopping may fire 'ended'/'error' synchronously.
    detachPlayer(item);
    if (player) {
      stopPlayer(player);
    }
    item.player = null;
    item.onEnd = null;
    item.onError = null;
    item.onPlaying = null;
    recordClipError(kind);
    if (!clip) {
      settle(item, 'error', true);
      return;
    }
    startSpeech(item).catch(() => settle(item, 'error', true));
  }

  function startFile(item, file, clip) {
    let player = null;
    try {
      player = createPlayer(file);
    } catch {
      player = null;
    }
    if (!player || typeof player.play !== 'function') {
      playerFailed(item, null, clip, 'clip:error');
      return;
    }
    item.player = player;
    const live = () => !item.settled && current === item && item.player === player;
    const onEnd = () => {
      if (live()) {
        settle(item, 'done', true);
      }
    };
    const onError = () => {
      if (live()) {
        playerFailed(item, player, clip, 'clip:error');
      }
    };
    const stalled = () => {
      if (live()) {
        playerFailed(item, player, clip, 'clip:stalled');
      }
    };
    // asked -> started: the first 'playing' stops the START timer and starts
    // the END timer (clip length + grace). A later 'playing' (after a
    // rebuffer) changes nothing.
    let started = false;
    const onPlaying = () => {
      if (!clip || started || !live()) {
        return;
      }
      started = true;
      if (item.timer !== null) {
        clearTimer(item.timer);
        item.timer = null;
      }
      item.timer = setTimer(stalled, clip.limit);
    };
    item.onEnd = onEnd;
    item.onError = onError;
    item.onPlaying = onPlaying;
    try {
      player.onended = onEnd;
      player.onerror = onError;
      player.onplaying = onPlaying;
      if (typeof player.addEventListener === 'function') {
        player.addEventListener('ended', onEnd);
        player.addEventListener('error', onError);
        player.addEventListener('playing', onPlaying);
      }
    } catch {
      playerFailed(item, player, clip, 'clip:error');
      return;
    }
    let result;
    try {
      noteFirstSpeech();
      result = player.play();
    } catch {
      playerFailed(item, player, clip, 'clip:refused');
      return;
    }
    if (result && typeof result.catch === 'function') {
      result.catch(() => {
        if (live()) {
          playerFailed(item, player, clip, 'clip:refused');
        }
      });
    }
    if (!live()) {
      return;
    }
    if (clip) {
      // asked: the clip has CLIP_START_MS to start (unless it already did).
      if (!started) {
        item.timer = setTimer(stalled, CLIP_START_MS);
      }
      return;
    }
    item.timer = setTimer(() => expire(item), SAFETY_TIMEOUT_MS);
  }

  async function startSpeech(item) {
    if (!synth || typeof synth.speak !== 'function' || typeof Utterance !== 'function') {
      settle(item, 'unavailable', true);
      return;
    }
    const available = await hasArabicVoice();
    if (item.settled || current !== item) {
      return;
    }
    if (!available) {
      settle(item, 'unavailable', true);
      return;
    }
    const voice = findArabicVoice();
    // Without an explicit voice the browser picks its default, which may be a
    // network voice.
    if (!voice) {
      settle(item, 'unavailable', true);
      return;
    }
    let utterance;
    try {
      utterance = new Utterance(item.text);
    } catch {
      settle(item, 'error', true);
      return;
    }
    item.utterance = utterance;
    const onEnd = () => settle(item, 'done', true);
    const onError = (event) => {
      recordSpeechError(event);
      settle(item, 'error', true);
    };
    item.onEnd = onEnd;
    item.onError = onError;
    try {
      utterance.lang = 'ar-SA';
      utterance.voice = voice;
      utterance.onend = onEnd;
      utterance.onerror = onError;
      if (typeof utterance.addEventListener === 'function') {
        utterance.addEventListener('end', onEnd);
        utterance.addEventListener('error', onError);
      }
    } catch {
      settle(item, 'error', true);
      return;
    }
    try {
      noteFirstSpeech();
      synth.speak(utterance);
    } catch {
      recordSpeechError(null);
      settle(item, 'error', true);
      return;
    }
    if (item.settled || current !== item) {
      return;
    }
    item.timer = setTimer(() => expire(item), SAFETY_TIMEOUT_MS);
  }

  function speak(input) {
    return new Promise((resolve) => {
      let data;
      try {
        data = readInput(input);
      } catch {
        data = { text: '', file: null, valid: false };
      }
      const item = {
        text: data.text,
        file: data.file,
        valid: data.valid,
        resolve,
        settled: false,
        utterance: null,
        player: null,
        timer: null,
        onEnd: null,
        onError: null,
        onPlaying: null,
      };
      queue.push(item);
      pump();
    });
  }

  function cancel() {
    const items = [];
    if (current) {
      items.push(current);
    }
    items.push(...queue);
    queue = [];
    current = null;
    for (const item of items) {
      if (item.settled) {
        continue;
      }
      if (item.player) {
        stopPlayer(item.player);
      }
      settle(item, 'cancelled', false);
    }
    stopSynth();
  }

  function setSource(fn) {
    sourceFn = typeof fn === 'function' ? fn : null;
  }

  return {
    speak,
    cancel,
    hasArabicVoice,
    setSource,
    getSpeechReport,
    subscribeSpeechReport,
    isIdle,
    whenIdle,
  };
}
