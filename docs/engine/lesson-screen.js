import {
  ACTIVITY_ORDER,
  QUIZ_READY,
  createLessonSteps,
} from './lesson-steps.js';
import { closeActivityApi, createActivityApi } from './activity-api.js';
import {
  DEFAULT_ACTIVITY_REGISTRY,
  createActivityRegistry,
} from './activity-registry.js';

// Kept for callers that pass a plain {type: {mount}} table; built from the
// registry, so the registry is the only list of activity types.
export const DEFAULT_ACTIVITY_MODULES = Object.freeze(
  Object.fromEntries(
    DEFAULT_ACTIVITY_REGISTRY.types().map((type) => [
      type,
      { mount: DEFAULT_ACTIVITY_REGISTRY.get(type).mount },
    ]),
  ),
);

const NEXT_LABEL = 'التالي';
const NEXT_PICTURE = 'assets/start.svg';

function picture(document, src) {
  const image = document.createElement('img');
  image.src = src;
  image.alt = '';
  image.draggable = false;
  return image;
}

// A registry as given, or a plain {type: {mount}} table turned into one.
// An entry without a mount function is left out, so its type is unknown.
function registryOf(modules) {
  if (
    modules &&
    typeof modules.get === 'function' &&
    typeof modules.has === 'function'
  ) {
    return modules;
  }
  if (!modules || typeof modules !== 'object') {
    return DEFAULT_ACTIVITY_REGISTRY;
  }
  return createActivityRegistry(
    Object.keys(modules)
      .filter((type) => modules[type] && typeof modules[type].mount === 'function')
      .map((type) => ({ type, mount: modules[type].mount })),
  );
}

// The lesson's activities in play order, or null when the lesson cannot be
// opened: the list is missing or empty, an entry is not {type, data}, a
// type is not in the registry, a type is repeated, or one of the required
// types is missing (as before 30b, a lesson missing an activity is refused).
function playList(data, registry) {
  if (!data || typeof data !== 'object') {
    return null;
  }
  const list = data.activities;
  if (!Array.isArray(list) || list.length === 0) {
    return null;
  }
  const seen = new Set();
  for (const entry of list) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      return null;
    }
    if (!registry.has(entry.type)) {
      return null;
    }
    if (seen.has(entry.type)) {
      return null;
    }
    seen.add(entry.type);
    if (!entry.data || typeof entry.data !== 'object') {
      return null;
    }
  }
  for (const type of ACTIVITY_ORDER) {
    if (!seen.has(type)) {
      return null;
    }
  }
  return list.slice();
}

export function createLessonScreen({
  document: doc,
  screen,
  activityHost,
  actionsHost,
  pictureHost,
  audio,
  registry,
  modules = DEFAULT_ACTIVITY_REGISTRY,
  random,
  onQuiz,
} = {}) {
  const document =
    doc ||
    (activityHost && activityHost.ownerDocument) ||
    (screen && screen.ownerDocument) ||
    globalThis.document;
  const activities = registryOf(registry || modules);

  let steps = null;
  let view = null;
  let activityApi = null;
  let entries = null;
  let progressListener = null;
  let closed = true;

  function notifyProgress() {
    if (typeof progressListener !== 'function' || !steps) {
      return;
    }
    try {
      progressListener(steps.getState());
    } catch {
    }
  }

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
    // After destroy(), so a not-finished activity can still stop its sound;
    // from here on a late speak or onDone of that activity does nothing.
    if (activityApi) {
      closeActivityApi(activityApi);
      activityApi = null;
    }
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
        notifyProgress();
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
    notifyProgress();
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
    const entry = entries ? entries[steps.getState().index] : null;
    const module = activities.get(name);
    if (!entry || !module || typeof module.mount !== 'function') {
      renderActions();
      return;
    }
    let mounted = null;
    activityApi = createActivityApi({ audio, onDone: handleDone, random });
    try {
      mounted = module.mount(activityHost, entry.data, activityApi);
    } catch {
      mounted = null;
    }
    view =
      mounted && typeof mounted.destroy === 'function' ? mounted : null;
    renderActions();
  }

  function open(data, options = {}) {
    close();
    const list = playList(data, activities);
    if (!list) {
      return false;
    }
    const startIndex =
      options && Number.isSafeInteger(options.startIndex) ? options.startIndex : 0;
    progressListener =
      options && typeof options.onProgress === 'function' ? options.onProgress : null;
    entries = list;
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
    // The order is the lesson file's, never a list kept in code.
    steps = createLessonSteps({
      order: entries.map((entry) => entry.type),
      startIndex,
    });
    mountCurrent();
    return true;
  }

  function close() {
    destroyActivity();
    steps = null;
    entries = null;
    progressListener = null;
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

  function getProgress() {
    if (!steps) {
      return null;
    }
    return steps.getState();
  }

  return { open, close, getStep, getProgress };
}
