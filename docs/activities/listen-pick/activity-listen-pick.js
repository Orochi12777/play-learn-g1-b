import {
  HAPPY_PICTURE,
  PRAISE,
  WRONG_FEEDBACK,
  createListenPickGame,
} from './activity-listen-pick-logic.js';

const SPEAKER_PICTURE = 'assets/speaker.svg';
const ROOT_CLASS = 'activity-listen-pick';
const PICTURE_CLASS = 'activity-listen-pick-picture';
const SPEAKER_CLASS = 'activity-listen-pick-speaker touch-target';
const CHOICES_CLASS = 'activity-listen-pick-choices';
const CHOICE_CLASS = 'activity-listen-pick-choice touch-target';
const SPEAKER_LABEL = 'اسمع الصوت مرة أخرى';
const CHOICE_LABEL = 'اختر صورة';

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

function promptSpeech(prompt) {
  if (!prompt || typeof prompt !== 'object') {
    return null;
  }
  if (typeof prompt.text === 'string' && prompt.text.trim()) {
    return prompt.text;
  }
  if (typeof prompt.audio === 'string' && prompt.audio.trim()) {
    return prompt.audio;
  }
  return null;
}

function isObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function promptKind(activity) {
  const prompt = isObject(activity) ? activity.prompt : null;
  if (isObject(prompt) && typeof prompt.kind === 'string' && prompt.kind.trim()) {
    return prompt.kind.trim();
  }
  return 'word';
}

function mainPicture(activity) {
  return typeof activity.picture === 'string' && activity.picture.trim()
    ? activity.picture
    : null;
}

function randomFrom(api) {
  return api && typeof api.random === 'function' ? () => api.random() : undefined;
}

function assetFrom(api, path) {
  return api && typeof api.asset === 'function' ? api.asset(path) : path;
}

// data is the "data" of the lesson's listen-pick entry; api is the activity api.
export function mount(container, data, api) {
  if (!container || typeof container.append !== 'function') {
    return noopView();
  }
  const activity = isObject(data) ? data : null;
  if (!activity) {
    return noopView();
  }
  const kind = promptKind(activity);
  const activityPicturePath = mainPicture(activity);
  // A question may use the choices as its whole picture area; every other kind
  // (word/letter/default and picture) still needs the round's main picture.
  if (kind !== 'question' && !activityPicturePath) {
    return noopView();
  }
  const game = createListenPickGame(activity, { random: randomFrom(api) });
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
      return;
    }
    cancelSpeech();
    try {
      const result =
        api && typeof api.speak === 'function' ? api.speak(input) : null;
      if (result && typeof result.catch === 'function') {
        result.catch(() => {});
      }
    } catch {
    }
  }

  function speakPrompt() {
    if (destroyed || completed || kind === 'picture') {
      return;
    }
    const speech = promptSpeech(activity.prompt);
    if (speech !== null) {
      speak(speech);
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

  function choose(id) {
    if (destroyed || completed) {
      return;
    }
    const result = game.choose(id);
    if (!result) {
      return;
    }
    if (result.status === 'correct') {
      completed = true;
      root.dataset.done = 'true';
      if (activityPicture) {
        activityPicture.src = HAPPY_PICTURE;
        activityPicture.alt = '';
      }
      for (const button of choiceButtons.values()) {
        button.setAttribute('aria-disabled', 'true');
        button.classList.add('done');
      }
      speak(PRAISE);
      finish();
      return;
    }
    if (result.status === 'wrong') {
      root.dataset.feedback = 'wrong';
      speak(WRONG_FEEDBACK);
    }
  }

  const root = document.createElement('div');
  root.className = ROOT_CLASS;
  root.dataset.activity = 'listen-pick';
  root.setAttribute('role', 'group');

  const activityPicture = activityPicturePath
    ? picture(document, assetFrom(api, activityPicturePath), PICTURE_CLASS)
    : null;

  let speaker = null;
  if (kind !== 'picture') {
    speaker = document.createElement('button');
    speaker.type = 'button';
    speaker.className = SPEAKER_CLASS;
    speaker.setAttribute('aria-label', SPEAKER_LABEL);
    speaker.append(picture(document, SPEAKER_PICTURE));
    speaker.addEventListener('click', speakPrompt);
  }

  const choices = document.createElement('div');
  choices.className = CHOICES_CLASS;

  const choiceButtons = new Map();
  for (const choice of game.getChoices()) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = CHOICE_CLASS;
    button.dataset.choiceId = String(choice.id);
    button.setAttribute('aria-label', CHOICE_LABEL);
    button.append(picture(document, assetFrom(api, choice.picture)));
    button.addEventListener('click', () => choose(choice.id));
    choiceButtons.set(choice.id, button);
    choices.append(button);
  }

  if (activityPicture) {
    root.append(activityPicture);
  }
  if (speaker) {
    root.append(speaker);
  }
  root.append(choices);
  container.append(root);
  speakPrompt();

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
