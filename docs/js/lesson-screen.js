import { ACTIVITY_ORDER, QUIZ_READY, createLessonSteps } from './lesson-steps.js';
import { mount as mountListenPick } from './activity-listen-pick.js';
import { mount as mountTrace } from './activity-trace.js';
import { mount as mountBuildWord } from './activity-build-word.js';
import { mount as mountVowelsMadd } from './activity-vowels-madd.js';

export const DEFAULT_ACTIVITY_MODULES = Object.freeze({
  'listen-pick': { mount: mountListenPick },
  trace: { mount: mountTrace },
  'build-word': { mount: mountBuildWord },
  'vowels-madd': { mount: mountVowelsMadd },
});

const NEXT_LABEL = 'التالي';
const NEXT_PICTURE = 'assets/start.svg';

function picture(document, src) {
  const image = document.createElement('img');
  image.src = src;
  image.alt = '';
  image.draggable = false;
  return image;
}

function hasActivities(data) {
  if (!data || typeof data !== 'object') {
    return false;
  }
  const activities = data.activities;
  if (!activities || typeof activities !== 'object') {
    return false;
  }
  return ACTIVITY_ORDER.every(
    (name) => activities[name] && typeof activities[name] === 'object',
  );
}

export function createLessonScreen({
  document: doc,
  screen,
  activityHost,
  actionsHost,
  pictureHost,
  audio,
  modules = DEFAULT_ACTIVITY_MODULES,
  random,
  onQuiz,
} = {}) {
  const document =
    doc ||
    (activityHost && activityHost.ownerDocument) ||
    (screen && screen.ownerDocument) ||
    globalThis.document;

  let steps = null;
  let view = null;
  let lessonData = null;
  let closed = true;

  function speak(input) {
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

  function setStep(name) {
    if (screen && screen.dataset) {
      if (name) {
        screen.dataset.step = name;
      } else {
        delete screen.dataset.step;
      }
    }
  }

  function destroyActivity() {
    if (view && typeof view.destroy === 'function') {
      try {
        view.destroy();
      } catch {
      }
    }
    view = null;
    if (activityHost) {
      activityHost.replaceChildren();
    }
  }

  function renderActions() {
    if (!actionsHost) {
      return;
    }
    actionsHost.replaceChildren();
    if (closed || !steps) {
      return;
    }
    if (steps.canShowNext()) {
      const button = document.createElement('button');
      button.type = 'button';
      button.id = 'next-activity-button';
      button.className = 'next-activity-button start-button touch-target';
      button.setAttribute('aria-label', NEXT_LABEL);
      button.append(picture(document, NEXT_PICTURE));
      button.addEventListener('click', () => {
        if (closed || !steps || !steps.canShowNext()) {
          return;
        }
        speak(NEXT_LABEL);
        const next = steps.advance();
        if (next === QUIZ_READY) {
          setStep(QUIZ_READY);
          renderActions();
          return;
        }
        mountCurrent();
      });
      actionsHost.append(button);
      return;
    }
    if (steps.quizReady()) {
      const button = document.createElement('button');
      button.type = 'button';
      button.id = 'quiz-button';
      button.className = 'quiz-button start-button touch-target';
      button.setAttribute('aria-label', 'اختبار');
      button.append(picture(document, NEXT_PICTURE));
      button.addEventListener('click', () => {
        if (closed) {
          return;
        }
        if (typeof onQuiz === 'function') {
          onQuiz();
        }
      });
      actionsHost.append(button);
    }
  }

  function handleDone() {
    if (closed || !steps) {
      return;
    }
    if (!steps.reportDone()) {
      return;
    }
    if (steps.quizReady()) {
      setStep(QUIZ_READY);
    }
    renderActions();
  }

  function mountCurrent() {
    destroyActivity();
    if (closed || !steps) {
      return;
    }
    const name = steps.current();
    if (!name) {
      setStep(QUIZ_READY);
      renderActions();
      return;
    }
    setStep(name);
    const module = modules[name];
    if (!module || typeof module.mount !== 'function') {
      renderActions();
      return;
    }
    let mounted = null;
    try {
      mounted = module.mount(activityHost, {
        lesson: lessonData,
        audio,
        onDone: handleDone,
        random,
      });
    } catch {
      mounted = null;
    }
    view =
      mounted && typeof mounted.destroy === 'function' ? mounted : null;
    renderActions();
  }

  function open(data) {
    close();
    if (!hasActivities(data)) {
      return false;
    }
    lessonData = data;
    closed = false;
    if (pictureHost) {
      pictureHost.hidden = true;
    }
    if (activityHost) {
      activityHost.replaceChildren();
    }
    if (actionsHost) {
      actionsHost.replaceChildren();
    }
    steps = createLessonSteps();
    mountCurrent();
    return true;
  }

  function close() {
    destroyActivity();
    steps = null;
    lessonData = null;
    closed = true;
    setStep(null);
    if (actionsHost) {
      actionsHost.replaceChildren();
    }
    if (pictureHost) {
      pictureHost.hidden = false;
    }
  }

  function getStep() {
    if (!steps) {
      return null;
    }
    return steps.getStep();
  }

  return { open, close, getStep };
}
