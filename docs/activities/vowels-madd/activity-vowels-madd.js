import {
  HAPPY_PICTURE,
  LONG_KIND,
  PRAISE,
  SHORT_KIND,
  createVowelsMaddGame,
  createVowelsMaddMarks,
} from './activity-vowels-madd-logic.js';

const ROOT_CLASS = 'activity-vowels-madd';
const PICTURE_CLASS = 'activity-vowels-madd-picture';
const MARKS_CLASS = 'activity-vowels-madd-marks';
const MARK_CLASS = 'activity-vowels-madd-mark touch-target';
const SPEAKER_CLASS = 'activity-vowels-madd-speaker touch-target';
const BARS_CLASS = 'activity-vowels-madd-bars';
const CHOICE_CLASS = 'activity-vowels-madd-choice touch-target';
const BAR_CLASS = 'activity-vowels-madd-bar';
const SYLLABLE_CLASS = 'activity-vowels-madd-syllable';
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

function pairText(pair, kind) {
  if (pair && pair[kind] && typeof pair[kind].text === 'string') {
    return pair[kind].text;
  }
  return '';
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

// data is the "data" of the lesson's vowels-madd entry; api is the activity api.
export function mount(container, data, api) {
  if (!container || typeof container.append !== 'function') {
    return noopView();
  }
  const activity = isObject(data) ? data : null;
  if (!activity) {
    return noopView();
  }
  const random = randomFrom(api);
  const game = createVowelsMaddGame(activity, { random });
  if (!game) {
    return noopView();
  }
  const marksGame = createVowelsMaddMarks(activity, { random });
  const document = documentFor(container);
  if (!document || typeof document.createElement !== 'function') {
    return noopView();
  }

  let destroyed = false;
  let completed = false;
  let doneCalled = false;
  let marksDone = marksGame === null;
  let speech = null;

  function cancelAudio() {
    try {
      if (api && typeof api.cancelSpeech === 'function') {
        api.cancelSpeech();
      }
    } catch {
    }
  }

  function speakNow(input) {
    if (destroyed) {
      return null;
    }
    cancelAudio();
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

  // A new phrase waits for the previous one to finish before it cancels and
  // starts, so a sound is never cut off in the middle of a word.
  function speak(input) {
    if (destroyed) {
      return null;
    }
    const previous = speech;
    let result;
    if (!previous) {
      result = speakNow(input);
    } else {
      result = Promise.resolve(previous)
        .catch(() => {})
        .then(() => speakNow(input));
    }
    speech = result;
    return result;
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

  const root = document.createElement('div');
  root.className = ROOT_CLASS;
  root.dataset.activity = 'vowels-madd';
  root.setAttribute('role', 'group');

  const activityPicture = picture(
    document,
    assetFrom(api, game.getState().picture),
    PICTURE_CLASS,
  );

  const marks = marksGame ? document.createElement('div') : null;
  if (marks) {
    marks.className = MARKS_CLASS;
  }

  const speaker = marksGame ? document.createElement('button') : null;
  if (speaker) {
    speaker.type = 'button';
    speaker.className = SPEAKER_CLASS;
    speaker.setAttribute('aria-label', 'استمع');
    speaker.append(picture(document, 'assets/speaker.svg'));
  }

  const bars = document.createElement('div');
  bars.className = BARS_CLASS;

  const choiceButtons = new Map();
  const syllableLabels = new Map();

  function updateSyllables(pairIndex) {
    const pair = Array.isArray(activity.pairs) ? activity.pairs[pairIndex] : null;
    const shortLabel = syllableLabels.get(SHORT_KIND);
    const longLabel = syllableLabels.get(LONG_KIND);
    if (shortLabel) {
      shortLabel.textContent = pairText(pair, SHORT_KIND);
    }
    if (longLabel) {
      longLabel.textContent = pairText(pair, LONG_KIND);
    }
  }

  function speakMarksCurrent() {
    const current = marksGame.getCurrent();
    if (current && typeof current.text === 'string' && current.text.trim()) {
      speak(current.text);
    }
  }

  function speakGameCurrent() {
    const current = game.getCurrent();
    updateSyllables(current.pairIndex);
    if (current && typeof current.text === 'string' && current.text.trim()) {
      speak(current.text);
    }
  }

  function showBars() {
    if (marks && marks.parentNode) {
      marks.remove();
    }
    if (speaker && speaker.parentNode) {
      speaker.remove();
    }
    root.append(bars);
  }

  function chooseMark(text) {
    if (destroyed || completed || marksDone) {
      return;
    }
    const result = marksGame.answer(text);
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
      marksDone = true;
      showBars();
      speakGameCurrent();
    }
  }

  function choose(kind) {
    if (destroyed || completed || !marksDone) {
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
      updateSyllables(result.pairIndex);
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
    const syllable = document.createElement('span');
    syllable.className = SYLLABLE_CLASS;
    button.append(bar, syllable);
    button.addEventListener('click', () => choose(kind));
    choiceButtons.set(kind, button);
    syllableLabels.set(kind, syllable);
    bars.append(button);
  }

  if (marks) {
    for (const text of marksGame.getState().choices) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = MARK_CLASS;
      button.dataset.text = text;
      button.textContent = text;
      button.setAttribute('aria-label', text);
      button.addEventListener('click', () => chooseMark(text));
      marks.append(button);
    }
  }

  if (speaker) {
    speaker.addEventListener('click', () => {
      if (destroyed || completed || marksDone) {
        return;
      }
      speakMarksCurrent();
    });
    root.append(activityPicture, marks, speaker);
  } else {
    updateSyllables(game.getCurrent().pairIndex);
    root.append(activityPicture, bars);
  }

  container.append(root);
  if (marksDone) {
    speakGameCurrent();
  } else {
    speakMarksCurrent();
  }

  function destroy() {
    if (destroyed) {
      return;
    }
    destroyed = true;
    if (!completed) {
      cancelAudio();
    }
    if (typeof root.remove === 'function') {
      root.remove();
    } else if (root.parentNode) {
      root.parentNode.removeChild(root);
    }
  }

  return { destroy };
}
