import { createChantGame } from './activity-chant-logic.js';

const ROOT_CLASS = 'activity-chant';
const LINE_CLASS = 'activity-chant-line';
const PICTURE_CLASS = 'activity-chant-picture';
const TEXT_CLASS = 'activity-chant-text';
const CONTROLS_CLASS = 'activity-chant-controls';
const AGAIN_CLASS = 'activity-chant-again touch-target';
const NEXT_CLASS = 'activity-chant-next touch-target';
const SPEAKER_PICTURE = 'assets/speaker.svg';
const NEXT_PICTURE = 'assets/start.svg';
const AGAIN_LABEL = 'اسمع السطر مرة أخرى';
const NEXT_LABEL = 'التالي';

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

function assetPath(api, path) {
  return api && typeof api.asset === 'function' ? api.asset(path) : path;
}

export function mount(container, data, api) {
  if (!container || typeof container.append !== 'function') {
    return noopView();
  }
  const game = createChantGame(data);
  if (!game) {
    return noopView();
  }
  const document = documentFor(container);
  if (!document || typeof document.createElement !== 'function') {
    return noopView();
  }
  const parentApi = api && typeof api === 'object' ? api : {};

  let destroyed = false;
  let finished = false;

  function speakThrough(text) {
    if (destroyed || finished) {
      return;
    }
    try {
      if (typeof parentApi.cancelSpeech === 'function') {
        parentApi.cancelSpeech();
      }
    } catch {
    }
    try {
      const result =
        typeof parentApi.speak === 'function' ? parentApi.speak(text) : null;
      if (result && typeof result.catch === 'function') {
        result.catch(() => {});
      }
    } catch {
    }
  }

  const root = document.createElement('div');
  root.className = ROOT_CLASS;
  root.dataset.activity = 'chant';
  root.setAttribute('data-activity', 'chant');
  root.setAttribute('role', 'group');

  function finish() {
    if (destroyed || finished) {
      return;
    }
    finished = true;
    root.dataset.done = 'true';
    root.setAttribute('data-done', 'true');
    try {
      if (typeof parentApi.onDone === 'function') {
        parentApi.onDone();
      }
    } catch {
    }
  }

  function goNext() {
    if (destroyed || finished) {
      return;
    }
    const result = game.next();
    if (!result || result.done) {
      finish();
      return;
    }
    renderLine();
  }

  function renderLine() {
    if (destroyed || finished) {
      return;
    }
    const line = game.getCurrent();
    if (!line) {
      finish();
      return;
    }
    root.replaceChildren();

    const lineElement = document.createElement('div');
    lineElement.className = LINE_CLASS;
    lineElement.dataset.index = String(line.index);
    lineElement.setAttribute('data-index', String(line.index));
    const image = picture(
      document,
      assetPath(parentApi, line.picture),
      PICTURE_CLASS,
    );
    const text = document.createElement('p');
    text.className = TEXT_CLASS;
    text.dir = 'rtl';
    text.textContent = line.text;
    lineElement.append(image, text);

    const controls = document.createElement('div');
    controls.className = CONTROLS_CLASS;

    const again = document.createElement('button');
    again.type = 'button';
    again.className = AGAIN_CLASS;
    again.setAttribute('aria-label', AGAIN_LABEL);
    again.append(picture(document, SPEAKER_PICTURE));
    again.addEventListener('click', () => {
      if (destroyed || finished) {
        return;
      }
      const current = game.getCurrent();
      if (current) {
        speakThrough(current.text);
      }
    });

    const next = document.createElement('button');
    next.type = 'button';
    next.className = NEXT_CLASS;
    next.setAttribute('aria-label', NEXT_LABEL);
    next.append(picture(document, NEXT_PICTURE));
    next.addEventListener('click', () => {
      if (destroyed || finished) {
        return;
      }
      goNext();
    });

    controls.append(again, next);
    root.append(lineElement, controls);
    speakThrough(line.text);
  }

  container.append(root);
  renderLine();

  function destroy() {
    if (destroyed) {
      return;
    }
    destroyed = true;
    try {
      if (typeof parentApi.cancelSpeech === 'function') {
        parentApi.cancelSpeech();
      }
    } catch {
    }
    if (typeof root.remove === 'function') {
      root.remove();
    } else if (root.parentNode) {
      root.parentNode.removeChild(root);
    }
  }

  return { destroy };
}
