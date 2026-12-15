// Unit openings and reviews. A unit part is a list of activity rounds played
// one after another, like a prep game, with its own resume point. The opening
// changes no progress; a finished review grants the unit sticker once.
import { closeActivityApi, createActivityApi } from './activity-api.js';
import { DEFAULT_ACTIVITY_REGISTRY } from './activity-registry.js';
import { unitState, validateUnits } from './unit-data.js';

export const OPENING_KIND = 'opening';
export const REVIEW_KIND = 'review';

const HAPPY_PICTURE = 'assets/happy.svg';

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

function safeState(store) {
  try {
    return store && typeof store.getState === 'function' ? store.getState() : null;
  } catch {
    return null;
  }
}

// The same validation the units file has always used. A missing or broken file
// is simply no units: the caller keeps its home screen exactly as before.
export function prepareUnits(data, options = {}) {
  try {
    const errors = validateUnits(data, options);
    if (errors.length > 0) {
      return null;
    }
    return Array.isArray(data.units) ? data.units : null;
  } catch {
    return null;
  }
}

export function createUnitScreen({
  document: doc,
  homeHost,
  screen,
  activityHost,
  nextButton,
  homeButton,
  rewardScreen,
  rewardPicture,
  rewardItem,
  rewardCompanion,
  rewardHomeButton,
  renderCompanion,
  store,
  ledger,
  audio,
  resumeStore,
  registry = DEFAULT_ACTIVITY_REGISTRY,
  showScreen,
  onHome,
  subject = 'ar1',
} = {}) {
  const document =
    doc ||
    (homeHost && homeHost.ownerDocument) ||
    (activityHost && activityHost.ownerDocument) ||
    (screen && screen.ownerDocument) ||
    globalThis.document;

  let units = [];
  let current = null;
  let activityIndex = 0;
  let activityDone = false;
  let activityApi = null;
  let activityView = null;

  function resumeIndexFor(part) {
    if (!resumeStore || !part || typeof part.id !== 'string') {
      return 0;
    }
    let point = null;
    try {
      point = resumeStore.getPrep(part.id);
    } catch {
      point = null;
    }
    if (!point) {
      return 0;
    }
    const total = Array.isArray(part.activities) ? part.activities.length : 0;
    const index = point.activityIndex;
    if (!Number.isSafeInteger(index) || index < 0 || index > total) {
      try {
        resumeStore.clearPrep(part.id);
      } catch {
      }
      return 0;
    }
    return index;
  }

  function rememberRound(index) {
    if (!resumeStore || !current || typeof current.part.id !== 'string') {
      return;
    }
    try {
      resumeStore.setPrep(current.part.id, { activityIndex: index });
    } catch {
    }
  }

  function forgetRound(partId) {
    if (!resumeStore || typeof partId !== 'string') {
      return;
    }
    try {
      resumeStore.clearPrep(partId);
    } catch {
    }
  }

  function show(name) {
    if (typeof showScreen === 'function') {
      showScreen(name);
      return;
    }
    if (screen) {
      screen.hidden = name !== 'unit';
    }
    if (rewardScreen) {
      rewardScreen.hidden = name !== 'reward';
    }
  }

  function clearActivity() {
    if (activityView && typeof activityView.destroy === 'function') {
      try {
        activityView.destroy();
      } catch {
      }
    }
    activityView = null;
    if (activityApi) {
      closeActivityApi(activityApi);
      activityApi = null;
    }
    if (activityHost) {
      activityHost.replaceChildren();
    }
  }

  function addButton(className, unit, part, kind, sticker) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `${className} touch-target`;
    button.dataset.unitId = unit.id;
    button.setAttribute('data-unit-id', unit.id);
    button.setAttribute('aria-label', typeof unit.title === 'string' ? unit.title : '');
    if (sticker) {
      button.dataset.sticker = 'earned';
      button.setAttribute('data-sticker', 'earned');
    }
    button.append(picture(document, part.picture));
    button.addEventListener('click', () => {
      openPart(unit, kind);
    });
    return button;
  }

  function renderHome() {
    if (!homeHost) {
      return;
    }
    homeHost.replaceChildren();
    const state = safeState(store);
    const usable = state && Array.isArray(units) && units.length > 0;
    homeHost.hidden = !usable;
    if (!usable) {
      return;
    }
    const completed = Array.isArray(state.completedLessons) ? state.completedLessons : [];
    const stickers = Array.isArray(state.unitStickers) ? state.unitStickers : [];
    const states = unitState(units, completed, stickers, subject);
    states.forEach((entry, index) => {
      const unit = units[index];
      if (!unit || typeof unit !== 'object') {
        return;
      }
      if (entry.reached && unit.opening) {
        homeHost.append(
          addButton('unit-opening-button', unit, unit.opening, OPENING_KIND, false),
        );
      }
      if (entry.reviewOpen && unit.review) {
        homeHost.append(
          addButton('unit-review-button', unit, unit.review, REVIEW_KIND, entry.stickerEarned),
        );
      }
    });
  }

  function mountRound() {
    clearActivity();
    if (!current) {
      return;
    }
    const activities = current.part.activities;
    const entry = activities[activityIndex];
    if (
      !entry ||
      typeof entry.type !== 'string' ||
      !registry.has(entry.type) ||
      !entry.data ||
      typeof entry.data !== 'object'
    ) {
      activityIndex += 1;
      if (activityIndex < activities.length) {
        mountRound();
      } else {
        finishPart();
      }
      return;
    }
    if (nextButton) {
      nextButton.hidden = true;
    }
    const api = createActivityApi({
      audio,
      direction: 'rtl',
      onDone: handleRoundDone,
    });
    activityApi = api;
    activityView = registry.get(entry.type).mount(activityHost, entry.data, api);
  }

  function handleRoundDone() {
    if (!current || activityDone) {
      return;
    }
    activityDone = true;
    rememberRound(activityIndex + 1);
    if (nextButton) {
      nextButton.hidden = false;
    }
  }

  function openPart(unit, kind) {
    if (!unit || typeof unit !== 'object') {
      return false;
    }
    const part = kind === REVIEW_KIND ? unit.review : unit.opening;
    if (!part || !Array.isArray(part.activities) || part.activities.length === 0) {
      return false;
    }
    clearActivity();
    current = { unit, part, kind };
    activityIndex = resumeIndexFor(part);
    activityDone = false;
    if (nextButton) {
      nextButton.hidden = true;
    }
    show('unit');
    if (activityIndex >= part.activities.length) {
      // Every round was reported done but the part was not finished: show the
      // last «next» so one tap finishes it, as a resumed prep game does.
      activityDone = true;
      if (nextButton) {
        nextButton.hidden = false;
      }
      return true;
    }
    mountRound();
    return true;
  }

  function showReviewReward(unit) {
    if (rewardPicture) {
      rewardPicture.replaceChildren(
        picture(document, HAPPY_PICTURE, 'reward-happy-picture'),
      );
    }
    if (rewardItem) {
      rewardItem.replaceChildren(
        picture(document, unit.review.picture, 'reward-sticker'),
      );
    }
    if (rewardCompanion && typeof renderCompanion === 'function') {
      try {
        renderCompanion(rewardCompanion, { pose: 'joy', expression: 'joy' });
      } catch {
      }
    }
    show('reward');
    if (rewardHomeButton && typeof rewardHomeButton.focus === 'function') {
      rewardHomeButton.focus();
    }
  }

  function finishPart() {
    const finished = current;
    clearActivity();
    if (nextButton) {
      nextButton.hidden = true;
    }
    current = null;
    activityIndex = 0;
    activityDone = false;
    if (!finished) {
      return;
    }
    const { unit, part, kind } = finished;
    forgetRound(part.id);
    if (kind === REVIEW_KIND) {
      let granted = false;
      try {
        granted =
          ledger &&
          typeof ledger.grantUnitSticker === 'function' &&
          ledger.grantUnitSticker(unit.id) === true;
      } catch {
        granted = false;
      }
      if (granted) {
        showReviewReward(unit);
        return;
      }
    }
    if (typeof onHome === 'function') {
      onHome();
    }
  }

  function advance() {
    if (!current || !activityDone) {
      return;
    }
    activityDone = false;
    if (nextButton) {
      nextButton.hidden = true;
    }
    activityIndex += 1;
    if (activityIndex < current.part.activities.length) {
      rememberRound(activityIndex);
      mountRound();
    } else {
      finishPart();
    }
  }

  function open(unitId, kind) {
    const unit = units.find((entry) => entry && entry.id === unitId);
    if (!unit) {
      return false;
    }
    return openPart(unit, kind === REVIEW_KIND ? REVIEW_KIND : OPENING_KIND);
  }

  function close() {
    clearActivity();
    current = null;
    activityIndex = 0;
    activityDone = false;
    if (nextButton) {
      nextButton.hidden = true;
    }
  }

  function setData(nextData) {
    const list = Array.isArray(nextData)
      ? nextData
      : nextData && Array.isArray(nextData.units)
        ? nextData.units
        : [];
    units = list.filter((unit) => unit && typeof unit === 'object');
    renderHome();
  }

  function getState() {
    return {
      open: current !== null,
      kind: current ? current.kind : null,
      unitId: current ? current.unit.id : null,
      activityIndex,
      activityDone,
      unitCount: units.length,
    };
  }

  if (homeButton) {
    homeButton.addEventListener('click', () => {
      if (typeof onHome === 'function') {
        onHome();
      }
    });
  }
  if (nextButton) {
    nextButton.addEventListener('click', advance);
  }

  return { setData, renderHome, open, openPart, advance, close, getState };
}
