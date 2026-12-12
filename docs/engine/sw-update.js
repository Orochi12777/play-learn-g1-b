// When a new version of the app takes over (docs/sw.js stops waiting once its install is complete),
// the open page still runs the old code. This module decides WHEN the page reloads into the new one:
// - once, and only while the home screen is showing (never during a lesson, trace, quiz or reward);
// - if the child is elsewhere, it waits and reloads the next time home is shown;
// - never on the very first install (the page had no controller when it loaded);
// - at most once per new version in a tab session (sessionStorage flag), so it can never loop;
// - not over a sound: with an audio module injected (audioIdle: { whenIdle }), it waits until nothing
//   is playing or queued (the spoken «الرئيسية»), at most RELOAD_IDLE_WAIT_MS, then reloads anyway.
//   Home is checked again at that moment; if the child left home, it waits for the next home.
// It never reads or writes the child's progress.

export const RELOAD_FLAG_KEY = 'lughati-g1.sw-update-reloaded';
export const VERSION_MESSAGE = 'lughati-g1:version';
export const RELOAD_IDLE_WAIT_MS = 4000;
export const UPDATE_CHECK_MIN_GAP_MS = 10000;
export const UPDATE_CHECK_INTERVAL_MS = 60 * 60 * 1000;
const UNKNOWN = 'unknown';
const VERSION_TIMEOUT_MS = 3000;

// 'lughati-g1-v1-<revision>' -> first 12 characters of the revision. The revision is stamped into
// sw.js at publish time; it is only read here, never computed.
export function versionFromCacheName(name) {
  if (typeof name !== 'string') {
    return null;
  }
  const match = name.match(/^lughati-g1-.+-([0-9a-f]{12,})$/i);
  return match ? match[1].slice(0, 12) : null;
}

// Asks a service worker which cache it serves. Resolves to its 12-character version, or null when
// it does not answer in time (an older build has no answer).
export function askWorkerVersion(worker, { timeoutMs = VERSION_TIMEOUT_MS } = {}) {
  return new Promise((resolve) => {
    let done = false;
    let channel = null;
    let timer = null;
    const finish = (value) => {
      if (done) {
        return;
      }
      done = true;
      if (timer !== null) {
        clearTimeout(timer);
      }
      try {
        if (channel) {
          channel.port1.onmessage = null;
          channel.port1.close();
        }
      } catch {
        // closing is best effort
      }
      resolve(value);
    };
    timer = setTimeout(() => finish(null), timeoutMs);
    try {
      channel = new globalThis.MessageChannel();
      channel.port1.onmessage = (event) => {
        const data = event ? event.data : null;
        finish(data && data.type === VERSION_MESSAGE ? versionFromCacheName(data.cacheName) : null);
      };
      worker.postMessage({ type: VERSION_MESSAGE }, [channel.port2]);
    } catch {
      finish(null);
    }
  });
}

// The page-side update polling. New versions are published to the same address, so a page that is
// brought back to the front asks its registration for an update; it also asks once an hour while it
// stays visible. The clock, the timers and the registration are injected so this runs in tests
// without a browser. Asking never reloads: a found version still goes through createSwUpdate.
export function createUpdateCheck({
  now = () => Date.now(),
  setTimer = (fn, ms) => setTimeout(fn, ms),
  clearTimer = (id) => clearTimeout(id),
  minimumGapMs = UPDATE_CHECK_MIN_GAP_MS,
  intervalMs = UPDATE_CHECK_INTERVAL_MS,
} = {}) {
  let registration = null;
  let visible = false;
  let lastAskAt = null;
  let timerId = null;

  function cancelTimer() {
    if (timerId === null) {
      return;
    }
    const id = timerId;
    timerId = null;
    try {
      clearTimer(id);
    } catch {
      // best effort
    }
  }

  function ask() {
    if (!registration || typeof registration.update !== 'function') {
      // never ask before the registration exists
      return false;
    }
    const at = now();
    if (lastAskAt !== null && at - lastAskAt < minimumGapMs) {
      return false;
    }
    lastAskAt = at;
    try {
      const pending = registration.update();
      if (pending && typeof pending.then === 'function') {
        // a failed or offline update is silent: no rejection escapes and nothing is shown
        pending.then(() => {}, () => {});
      }
    } catch {
      // a failed or offline update is silent
    }
    return true;
  }

  function schedule() {
    cancelTimer();
    if (!visible) {
      return;
    }
    try {
      timerId = setTimer(() => {
        timerId = null;
        if (!visible) {
          return;
        }
        ask();
        schedule();
      }, intervalMs);
    } catch {
      // without a timer the page still asks on the next visibility change
    }
  }

  function setRegistration(next) {
    registration = next || null;
  }

  function setVisible(next) {
    const wanted = next === true;
    if (wanted === visible) {
      return;
    }
    visible = wanted;
    if (!visible) {
      cancelTimer();
      return;
    }
    ask();
    schedule();
  }

  return {
    setRegistration,
    setVisible,
    ask,
    isVisible: () => visible,
  };
}

export function createSwUpdate({
  container = null,
  storage = null,
  reload = () => {},
  isHome = () => false,
  askVersion = askWorkerVersion,
  audioIdle = null,
  setTimer = (fn, ms) => setTimeout(fn, ms),
  clearTimer = (id) => clearTimeout(id),
} = {}) {
  let hadController = Boolean(container && container.controller);
  let idleWait = null;
  let running = null;
  let pending = false;
  let pendingVersion = null;
  let reloaded = false;
  let registration = null;
  let change = 0;
  const listeners = new Set();

  function getStatus() {
    let waitingWorker = false;
    try {
      waitingWorker = Boolean(registration && registration.waiting);
    } catch {
      waitingWorker = false;
    }
    return { running, waiting: pending || waitingWorker };
  }

  function notify() {
    const status = getStatus();
    for (const listener of [...listeners]) {
      try {
        listener(status);
      } catch {
        // a listener (diag) must never break the update
      }
    }
  }

  function ask(worker) {
    let answer;
    try {
      answer = Promise.resolve(askVersion(worker));
    } catch {
      answer = Promise.resolve(null);
    }
    return answer.then(
      (version) => (typeof version === 'string' && version ? version : UNKNOWN),
      () => UNKNOWN,
    );
  }

  function learnRunning(worker) {
    ask(worker).then((version) => {
      if (running === null) {
        running = version;
        notify();
      }
    });
  }

  function homeNow() {
    try {
      return isHome() === true;
    } catch {
      return false;
    }
  }

  function alreadyReloadedFor(version) {
    if (!storage) {
      return false;
    }
    try {
      return storage.getItem(RELOAD_FLAG_KEY) === version;
    } catch {
      return true;
    }
  }

  // The flag must be stored BEFORE reloading; without it a reload could repeat forever.
  function markReloaded(version) {
    if (!storage) {
      return false;
    }
    try {
      storage.setItem(RELOAD_FLAG_KEY, version);
      return storage.getItem(RELOAD_FLAG_KEY) === version;
    } catch {
      return false;
    }
  }

  function canReload() {
    if (reloaded || !pending || pendingVersion === null) {
      return false;
    }
    if (!homeNow()) {
      return false;
    }
    return !alreadyReloadedFor(pendingVersion);
  }

  function stopIdleWait() {
    const wait = idleWait;
    idleWait = null;
    if (!wait) {
      return;
    }
    if (wait.timer !== null) {
      try {
        clearTimer(wait.timer);
      } catch {
        // best effort
      }
    }
    try {
      wait.unsubscribe();
    } catch {
      // best effort
    }
  }

  // Every rule is checked again here: the audio may go idle (or 4 s pass) after the child left home.
  function reloadNow() {
    stopIdleWait();
    if (!canReload()) {
      return false;
    }
    if (!markReloaded(pendingVersion)) {
      return false;
    }
    reloaded = true;
    try {
      reload();
    } catch {
      // nothing else to do: the new code runs on the next launch
    }
    return true;
  }

  function canWaitForAudio() {
    return Boolean(audioIdle && typeof audioIdle.whenIdle === 'function');
  }

  function waitForAudioThenReload() {
    const wait = { timer: null, unsubscribe: () => {} };
    idleWait = wait;
    const fire = () => {
      if (idleWait === wait) {
        reloadNow();
      }
    };
    try {
      wait.timer = setTimer(fire, RELOAD_IDLE_WAIT_MS);
    } catch {
      // without a bound the wait could last forever: reload now
      reloadNow();
      return;
    }
    try {
      const off = audioIdle.whenIdle(fire);
      if (typeof off === 'function') {
        if (idleWait === wait) {
          wait.unsubscribe = off;
        } else {
          off();
        }
      }
    } catch {
      // the 4 s bound still reloads
    }
  }

  // true once the reload is decided: done now, or waiting for the audio to finish.
  function tryReload() {
    if (!canReload()) {
      return false;
    }
    if (idleWait) {
      return true;
    }
    if (!canWaitForAudio()) {
      return reloadNow();
    }
    waitForAudioThenReload();
    return true;
  }

  function onControllerChange() {
    const worker = container ? container.controller : null;
    if (!worker) {
      return;
    }
    if (!hadController) {
      // the first install claimed this page: it already runs the newest code
      hadController = true;
      if (running === null) {
        learnRunning(worker);
      }
      return;
    }
    pending = true;
    pendingVersion = null;
    change += 1;
    const ticket = change;
    notify();
    ask(worker).then((version) => {
      if (ticket !== change) {
        return;
      }
      pendingVersion = version;
      notify();
      tryReload();
    });
  }

  function attach(next) {
    registration = next || null;
    try {
      if (registration && typeof registration.addEventListener === 'function') {
        registration.addEventListener('updatefound', () => {
          const installing = registration.installing;
          if (installing && typeof installing.addEventListener === 'function') {
            installing.addEventListener('statechange', notify);
          }
          notify();
        });
      }
    } catch {
      // the waiting line in diag is optional
    }
    notify();
  }

  function subscribe(listener) {
    if (typeof listener !== 'function') {
      return () => {};
    }
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }

  if (container && container.controller) {
    learnRunning(container.controller);
  }
  try {
    if (container && typeof container.addEventListener === 'function') {
      container.addEventListener('controllerchange', onControllerChange);
    }
  } catch {
    // without the event the new version simply runs on the next launch
  }

  return {
    attach,
    homeShown: tryReload,
    getStatus,
    subscribe,
  };
}
