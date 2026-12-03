import {
  HAPPY_PICTURE,
  PRAISE,
  WRONG_FEEDBACK,
  createListenPickGame,
  getListenPickActivity,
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

export function mount(container, { lesson, audio, onDone, random } = {}) {
  if (!container || typeof container.append !== 'function') {
    return noopView();
  }
  const activity = getListenPickActivity(lesson);
  if (!activity || typeof activity.picture !== 'string' || !activity.picture.trim()) {
    return noopView();
  }
  const game = createListenPickGame(activity, { random });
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
      return;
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
    } catch {
    }
  }

  function speakPrompt() {
    if (destroyed || completed) {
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
    if (typeof onDone === 'function') {
      try {
        onDone();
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
      activityPicture.src = HAPPY_PICTURE;
      activityPicture.alt = '';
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

  const activityPicture = picture(document, activity.picture, PICTURE_CLASS);

  const speaker = document.createElement('button');
  speaker.type = 'button';
  speaker.className = SPEAKER_CLASS;
  speaker.setAttribute('aria-label', SPEAKER_LABEL);
  speaker.append(picture(document, SPEAKER_PICTURE));
  speaker.addEventListener('click', speakPrompt);

  const choices = document.createElement('div');
  choices.className = CHOICES_CLASS;

  const choiceButtons = new Map();
  for (const choice of game.getChoices()) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = CHOICE_CLASS;
    button.dataset.choiceId = String(choice.id);
    button.setAttribute('aria-label', CHOICE_LABEL);
    button.append(picture(document, choice.picture));
    button.addEventListener('click', () => choose(choice.id));
    choiceButtons.set(choice.id, button);
    choices.append(button);
  }

  root.append(activityPicture, speaker, choices);
  container.append(root);
  speakPrompt();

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
