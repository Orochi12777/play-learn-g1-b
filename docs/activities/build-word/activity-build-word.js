import {
  HAPPY_PICTURE,
  PRAISE,
  WRONG_FEEDBACK,
  createBuildWordGame,
} from './activity-build-word-logic.js';

const SPEAKER_PICTURE = 'assets/speaker.svg';
const ROOT_CLASS = 'activity-build-word';
const PICTURE_CLASS = 'activity-build-word-picture';
const SPEAKER_CLASS = 'activity-build-word-speaker touch-target';
const SLOTS_CLASS = 'activity-build-word-slots';
const SLOT_CLASS = 'activity-build-word-slot touch-target';
const TILES_CLASS = 'activity-build-word-tiles';
const TILE_CLASS = 'activity-build-word-tile touch-target';
const LETTER_CLASS = 'activity-build-word-letter';
const JIGGLE_MS = 420;

function noopView() {
  return { destroy() {} };
}

function documentFor(container) {
  if (container && container.ownerDocument) {
    return container.ownerDocument;
  }
  return globalThis.document || null;
}

function picture(document, src, className) {
  const image = document.createElement('img');
  image.src = src;
  image.alt = '';
  image.draggable = false;
  if (className) {
    image.className = className;
  }
  return image;
}

function after(value, callback) {
  if (value && typeof value.then === 'function') {
    value.then(callback, callback);
    return;
  }
  callback();
}

function isObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function randomFrom(api) {
  return api && typeof api.random === 'function' ? () => api.random() : undefined;
}

function assetFrom(api, path) {
  return api && typeof api.asset === 'function' ? api.asset(path) : path;
}

// data is the "data" of the lesson's build-word entry; api is the activity api.
export function mount(container, data, api) {
  if (!container || typeof container.append !== 'function') {
    return noopView();
  }
  const activity = isObject(data) ? data : null;
  if (!activity) {
    return noopView();
  }
  const game = createBuildWordGame(activity, { random: randomFrom(api) });
  if (!game) {
    return noopView();
  }
  const document = documentFor(container);
  if (!document || typeof document.createElement !== 'function') {
    return noopView();
  }

  let destroyed = false;
  let completed = false;
  let doneCalled = false;

  function cancelSpeech() {
    try {
      if (api && typeof api.cancelSpeech === 'function') {
        api.cancelSpeech();
      }
    } catch {
    }
  }

  function speak(input) {
    if (destroyed) {
      return null;
    }
    cancelSpeech();
    try {
      const result =
        api && typeof api.speak === 'function' ? api.speak(input) : null;
      if (result && typeof result.catch === 'function') {
        result.catch(() => {});
      }
      return result;
    } catch {
      return null;
    }
  }

  function finish() {
    if (doneCalled) {
      return;
    }
    doneCalled = true;
    if (api && typeof api.onDone === 'function') {
      try {
        api.onDone();
      } catch {
      }
    }
  }

  function jiggle(button) {
    if (!button || typeof button.classList === 'undefined') {
      return;
    }
    button.classList.add('wrong');
    try {
      const timer = setTimeout(() => {
        button.classList.remove('wrong');
      }, JIGGLE_MS);
      if (timer && typeof timer.unref === 'function') {
        timer.unref();
      }
    } catch {
    }
  }

  const root = document.createElement('div');
  root.className = ROOT_CLASS;
  root.dataset.activity = 'build-word';
  root.setAttribute('role', 'group');

  const activityPicture = picture(
    document,
    assetFrom(api, game.getState().picture),
    PICTURE_CLASS,
  );

  const speaker = document.createElement('button');
  speaker.type = 'button';
  speaker.className = SPEAKER_CLASS;
  speaker.setAttribute('aria-label', game.getState().word);
  speaker.append(picture(document, SPEAKER_PICTURE));
  speaker.addEventListener('click', () => {
    if (destroyed || completed) {
      return;
    }
    speak(game.getState().word);
  });

  const slotsContainer = document.createElement('div');
  slotsContainer.className = SLOTS_CLASS;

  const slotButtons = [];
  for (let index = 0; index < game.getState().slots.length; index += 1) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = SLOT_CLASS;
    button.dataset.slotIndex = String(index);
    button.dataset.filled = 'false';
    const label = document.createElement('span');
    label.className = LETTER_CLASS;
    button.append(label);
    button.addEventListener('click', () => {
      if (destroyed || completed) {
        return;
      }
      const slot = game.getState().slots[index];
      if (!slot || slot.tileId === null) {
        return;
      }
      if (game.remove(index).status === 'removed') {
        delete root.dataset.feedback;
        render();
      }
    });
    slotButtons.push(button);
    slotsContainer.append(button);
  }

  const tilesContainer = document.createElement('div');
  tilesContainer.className = TILES_CLASS;

  const tileButtons = new Map();
  for (const tile of game.getState().tiles) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = TILE_CLASS;
    button.dataset.tileId = String(tile.id);
    button.dataset.letter = tile.letter;
    const label = document.createElement('span');
    label.className = LETTER_CLASS;
    label.textContent = tile.letter;
    button.append(label);
    button.addEventListener('click', () => {
      if (destroyed || completed) {
        return;
      }
      const result = game.place(tile.id);
      if (!result || result.status === 'ignored') {
        return;
      }
      if (result.status === 'wrong') {
        root.dataset.feedback = 'wrong';
        jiggle(button);
        speak(WRONG_FEEDBACK);
        return;
      }
      delete root.dataset.feedback;
      render();
      if (result.status === 'complete') {
        announceComplete(result);
      } else {
        speak(result.spoken);
      }
    });
    tileButtons.set(tile.id, button);
    tilesContainer.append(button);
  }

  function render() {
    const state = game.getState();
    for (let index = 0; index < slotButtons.length; index += 1) {
      const slot = state.slots[index];
      const button = slotButtons[index];
      const label = button.querySelector(`.${LETTER_CLASS}`);
      const filled = slot.tileId !== null;
      button.dataset.filled = filled ? 'true' : 'false';
      if (filled) {
        button.dataset.tileId = String(slot.tileId);
        button.setAttribute('aria-label', slot.spoken);
      } else {
        delete button.dataset.tileId;
        button.removeAttribute('aria-label');
      }
      if (label) {
        label.textContent = filled ? slot.letter : '';
      }
    }
    for (const tile of state.tiles) {
      const button = tileButtons.get(tile.id);
      if (!button) {
        continue;
      }
      button.hidden = tile.placed;
      button.dataset.placed = tile.placed ? 'true' : 'false';
    }
  }

  function announceComplete(result) {
    completed = true;
    root.dataset.done = 'true';
    activityPicture.src = HAPPY_PICTURE;
    activityPicture.alt = '';
    for (const button of slotButtons) {
      button.setAttribute('aria-disabled', 'true');
    }
    for (const button of tileButtons.values()) {
      button.setAttribute('aria-disabled', 'true');
    }

    const letter = speak(result.spoken);
    after(letter, () => {
      const praise = speak(PRAISE);
      after(praise, () => {
        const word = speak(result.word);
        after(word, finish);
      });
    });
  }

  root.append(activityPicture, speaker, slotsContainer, tilesContainer);
  container.append(root);
  render();
  speak(game.getState().word);

  function destroy() {
    if (destroyed) {
      return;
    }
    destroyed = true;
    if (!completed) {
      cancelSpeech();
    }
    if (typeof root.remove === 'function') {
      root.remove();
    } else if (root.parentNode) {
      root.parentNode.removeChild(root);
    }
  }

  return { destroy };
}
