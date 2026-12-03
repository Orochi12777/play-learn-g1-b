import {
  HAPPY_PICTURE,
  LONG_KIND,
  PRAISE,
  SHORT_KIND,
  createVowelsMaddGame,
  getVowelsMaddActivity,
} from './activity-vowels-madd-logic.js';

const ROOT_CLASS = 'activity-vowels-madd';
const PICTURE_CLASS = 'activity-vowels-madd-picture';
const BARS_CLASS = 'activity-vowels-madd-bars';
const CHOICE_CLASS = 'activity-vowels-madd-choice touch-target';
const BAR_CLASS = 'activity-vowels-madd-bar';
const SHORT_BAR_CLASS = 'activity-vowels-madd-bar-short';
const LONG_BAR_CLASS = 'activity-vowels-madd-bar-long';
const CHOICE_LABELS = {
  [SHORT_KIND]: 'قصير',
  [LONG_KIND]: 'طويل',
};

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

export function mount(container, { lesson, audio, onDone, random } = {}) {
  if (!container || typeof container.append !== 'function') {
    return noopView();
  }
  const activity = getVowelsMaddActivity(lesson);
  if (!activity) {
    return noopView();
  }
  const game = createVowelsMaddGame(activity, { random });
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

  function speak(input) {
    if (destroyed) {
      return null;
    }
    try {
      if (audio && typeof audio.cancel === 'function') {
        audio.cancel();
      }
    } catch {
    }
    try {
      const result =
        audio && typeof audio.speak === 'function' ? audio.speak(input) : null;
      if (result && typeof result.catch === 'function') {
        result.catch(() => {});
      }
      return result;
    } catch {
      return null;
    }
  }

  function speakCurrent() {
    const current = game.getCurrent();
    if (current && typeof current.text === 'string' && current.text.trim()) {
      speak(current.text);
    }
  }

  function finish() {
    if (doneCalled) {
      return;
    }
    doneCalled = true;
    if (typeof onDone === 'function') {
      try {
        onDone();
      } catch {
      }
    }
  }

  const root = document.createElement('div');
  root.className = ROOT_CLASS;
  root.dataset.activity = 'vowels-madd';
  root.setAttribute('role', 'group');

  const activityPicture = picture(document, game.getState().picture, PICTURE_CLASS);

  const bars = document.createElement('div');
  bars.className = BARS_CLASS;

  const choiceButtons = new Map();

  function choose(kind) {
    if (destroyed || completed) {
      return;
    }
    const result = game.answer(kind);
    if (!result || result.status === 'ignored') {
      return;
    }
    if (result.status === 'wrong') {
      root.dataset.feedback = 'wrong';
      if (typeof result.text === 'string' && result.text.trim()) {
        speak(result.text);
      }
      return;
    }
    delete root.dataset.feedback;
    if (result.status === 'next') {
      if (typeof result.text === 'string' && result.text.trim()) {
        speak(result.text);
      }
      return;
    }
    if (result.status === 'complete') {
      completed = true;
      root.dataset.done = 'true';
      activityPicture.src = HAPPY_PICTURE;
      activityPicture.alt = '';
      for (const button of choiceButtons.values()) {
        button.setAttribute('aria-disabled', 'true');
        button.classList.add('done');
      }
      speak(PRAISE);
      finish();
    }
  }

  for (const kind of [SHORT_KIND, LONG_KIND]) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = CHOICE_CLASS;
    button.dataset.kind = kind;
    button.setAttribute('aria-label', CHOICE_LABELS[kind]);
    const bar = document.createElement('span');
    bar.className = `${BAR_CLASS} ${kind === SHORT_KIND ? SHORT_BAR_CLASS : LONG_BAR_CLASS}`;
    bar.setAttribute('aria-hidden', 'true');
    button.append(bar);
    button.addEventListener('click', () => choose(kind));
    choiceButtons.set(kind, button);
    bars.append(button);
  }

  root.append(activityPicture, bars);
  container.append(root);
  speakCurrent();

  function destroy() {
    if (destroyed) {
      return;
    }
    destroyed = true;
    if (!completed) {
      try {
        if (audio && typeof audio.cancel === 'function') {
          audio.cancel();
        }
      } catch {
      }
    }
    if (typeof root.remove === 'function') {
      root.remove();
    } else if (root.parentNode) {
      root.parentNode.removeChild(root);
    }
  }

  return { destroy };
}
