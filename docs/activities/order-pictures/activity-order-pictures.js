import {
  PRAISE,
  createOrderPicturesGame,
} from './activity-order-pictures-logic.js';

const SPEAKER_PICTURE = 'assets/speaker.svg';
const ROOT_CLASS = 'activity-order-pictures';
const SPEAKER_CLASS = 'activity-order-pictures-speaker touch-target';
const SLOTS_CLASS = 'activity-order-pictures-slots';
const SLOT_CLASS = 'activity-order-pictures-slot';
const SLOT_PICTURE_CLASS = 'activity-order-pictures-slot-picture';
const TILES_CLASS = 'activity-order-pictures-tiles';
const TILE_CLASS = 'activity-order-pictures-tile touch-target';
const TILE_PICTURE_CLASS = 'activity-order-pictures-tile-picture';
const SPEAKER_LABEL = 'اسمع الطلب مرة أخرى';
const TILE_LABEL = 'ضع هذه الصورة في الترتيب';
const HINT_MS = 520;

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

function isObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function randomFrom(api) {
  return api && typeof api.random === 'function' ? () => api.random() : undefined;
}

function assetFrom(api, path) {
  return api && typeof api.asset === 'function' ? api.asset(path) : path;
}

// data is the "data" of the prep order-pictures entry; api is the activity api.
export function mount(container, data, api) {
  if (!container || typeof container.append !== 'function') {
    return noopView();
  }
  const activity = isObject(data) ? data : null;
  if (!activity) {
    return noopView();
  }
  const game = createOrderPicturesGame(activity, { random: randomFrom(api) });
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
  let hintTimer = null;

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

  function speakPrompt() {
    if (destroyed || completed) {
      return;
    }
    speak(game.getState().prompt.text);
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

  function clearHint() {
    if (hintTimer !== null) {
      clearTimeout(hintTimer);
      hintTimer = null;
    }
    if (root) {
      delete root.dataset.feedback;
      root.removeAttribute('data-feedback');
    }
    for (const button of tileButtons.values()) {
      button.classList.remove('wrong');
    }
  }

  function showHint(button) {
    clearHint();
    root.dataset.feedback = 'wrong';
    root.setAttribute('data-feedback', 'wrong');
    if (button && button.classList) {
      button.classList.add('wrong');
    }
    hintTimer = setTimeout(() => {
      hintTimer = null;
      if (root) {
        delete root.dataset.feedback;
        root.removeAttribute('data-feedback');
      }
      if (button && button.classList) {
        button.classList.remove('wrong');
      }
    }, HINT_MS);
    if (hintTimer && typeof hintTimer.unref === 'function') {
      hintTimer.unref();
    }
  }

  const root = document.createElement('div');
  root.className = ROOT_CLASS;
  root.dataset.activity = 'order-pictures';
  root.setAttribute('data-activity', 'order-pictures');
  root.setAttribute('role', 'group');

  const speaker = document.createElement('button');
  speaker.type = 'button';
  speaker.className = SPEAKER_CLASS;
  speaker.setAttribute('aria-label', SPEAKER_LABEL);
  speaker.append(picture(document, SPEAKER_PICTURE));
  speaker.addEventListener('click', () => {
    if (destroyed || completed) {
      return;
    }
    speakPrompt();
  });

  const slotsContainer = document.createElement('div');
  slotsContainer.className = SLOTS_CLASS;
  const slotElements = [];
  for (let index = 0; index < game.getState().slots.length; index += 1) {
    const slot = document.createElement('div');
    slot.className = SLOT_CLASS;
    slot.dataset.slotIndex = String(index);
    slot.dataset.filled = 'false';
    slot.setAttribute('data-slot-index', String(index));
    slot.setAttribute('data-filled', 'false');
    slotElements.push(slot);
    slotsContainer.append(slot);
  }

  const tilesContainer = document.createElement('div');
  tilesContainer.className = TILES_CLASS;
  const tileButtons = new Map();
  for (const tile of game.getState().tiles) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = TILE_CLASS;
    button.dataset.tileId = String(tile.id);
    button.dataset.picture = tile.picture;
    button.setAttribute('data-tile-id', String(tile.id));
    button.setAttribute('aria-label', TILE_LABEL);
    button.append(
      picture(document, assetFrom(api, tile.picture), TILE_PICTURE_CLASS),
    );
    button.addEventListener('click', () => {
      if (destroyed || completed) {
        return;
      }
      const result = game.place(tile.id);
      if (!result || result.status === 'ignored') {
        return;
      }
      if (result.status === 'wrong') {
        showHint(button);
        speakPrompt();
        return;
      }
      clearHint();
      render();
      if (result.status === 'complete') {
        completeRound();
      } else {
        speakPrompt();
      }
    });
    tileButtons.set(tile.id, button);
    tilesContainer.append(button);
  }

  function render() {
    const state = game.getState();
    for (let index = 0; index < slotElements.length; index += 1) {
      const slot = state.slots[index];
      const element = slotElements[index];
      const filled = slot.tileId !== null;
      element.dataset.filled = filled ? 'true' : 'false';
      element.setAttribute('data-filled', filled ? 'true' : 'false');
      if (filled) {
        element.setAttribute('aria-label', 'صورة في مكانها');
        element.replaceChildren(
          picture(document, assetFrom(api, slot.picture), SLOT_PICTURE_CLASS),
        );
      } else {
        element.removeAttribute('aria-label');
        element.replaceChildren();
      }
    }
    for (const tile of state.tiles) {
      const button = tileButtons.get(tile.id);
      if (!button) {
        continue;
      }
      button.dataset.placed = tile.placed ? 'true' : 'false';
      button.setAttribute('data-placed', tile.placed ? 'true' : 'false');
      button.disabled = tile.placed;
      if (tile.placed) {
        button.setAttribute('aria-disabled', 'true');
      }
    }
  }

  function completeRound() {
    completed = true;
    root.dataset.done = 'true';
    root.setAttribute('data-done', 'true');
    for (const button of tileButtons.values()) {
      button.disabled = true;
      button.setAttribute('aria-disabled', 'true');
    }
    speak(PRAISE);
    finish();
  }

  root.append(speaker, slotsContainer, tilesContainer);
  container.append(root);
  render();

  function destroy() {
    if (destroyed) {
      return;
    }
    destroyed = true;
    if (hintTimer !== null) {
      clearTimeout(hintTimer);
      hintTimer = null;
    }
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
