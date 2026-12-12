// The only thing an activity is given besides its container and its own data.
// An activity never sees the lesson, the audio module, the store, the ledger or
// another activity: it speaks, reports done and draws its pictures through this.
//
// One api per mounted activity. The lesson screen closes it when the activity is
// unmounted; after that speak, cancelSpeech and onDone do nothing, so a late
// callback of a closed activity can never speak or move the lesson on.

export const ACTIVITY_API_KEYS = Object.freeze([
  'speak',
  'cancelSpeech',
  'onDone',
  'random',
  'asset',
  'direction',
]);

const DEFAULT_DIRECTION = 'rtl';

// api object -> its close function. Kept outside the api so the api itself has
// exactly the six members of the contract.
const closers = new WeakMap();

export function createActivityApi({ audio, onDone, random, asset, direction } = {}) {
  let open = true;

  const api = Object.freeze({
    speak(input) {
      if (!open || !audio || typeof audio.speak !== 'function') {
        return null;
      }
      return audio.speak(input);
    },
    cancelSpeech() {
      if (!open || !audio || typeof audio.cancel !== 'function') {
        return;
      }
      audio.cancel();
    },
    onDone() {
      if (!open || typeof onDone !== 'function') {
        return;
      }
      onDone();
    },
    random() {
      return typeof random === 'function' ? random() : Math.random();
    },
    // Content packs will resolve picture paths here later; today a path is
    // used exactly as the lesson data gives it.
    asset(path) {
      return typeof asset === 'function' ? asset(path) : path;
    },
    direction:
      typeof direction === 'string' && direction ? direction : DEFAULT_DIRECTION,
  });

  closers.set(api, () => {
    open = false;
  });
  return api;
}

// Called by the lesson screen when the activity is unmounted. Final: a closed
// api never opens again.
export function closeActivityApi(api) {
  const close = api ? closers.get(api) : null;
  if (typeof close === 'function') {
    close();
  }
}
