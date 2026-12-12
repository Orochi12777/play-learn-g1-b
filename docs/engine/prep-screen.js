// The prep section is a separate path from lessons: it mounts its own
// listen-pick rounds, never touches the lesson flow or the reward ledger, and
// only appends a finished game id to progress.prepDone.
import { closeActivityApi, createActivityApi } from './activity-api.js';
import { DEFAULT_ACTIVITY_REGISTRY } from './activity-registry.js';

export const PREP_ROUND_DELAY_MS = 900;
const FALLBACK_COVER = 'assets/prep-play.svg';
const PLAY_GROUP = 'play';
const FINAL_PRAISE = 'أحسنت!';

function gameLabel(game) {
  const activities = game && Array.isArray(game.activities) ? game.activities : [];
  for (const activity of activities) {
    const text = activity && activity.data && activity.data.prompt
      ? activity.data.prompt.text
      : null;
    if (typeof text === 'string' && text.trim()) {
      return `لعبة ${text.trim()}`;
    }
  }
  return 'لعبة';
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

function coverFor(game) {
  if (game && typeof game.picture === 'string' && game.picture.trim()) {
    return game.picture;
  }
  const activities = game && Array.isArray(game.activities) ? game.activities : [];
  for (const activity of activities) {
    const data = activity && activity.data;
    if (data && typeof data.picture === 'string' && data.picture.trim()) {
      return data.picture;
    }
  }
  return FALLBACK_COVER;
}

function groupsOf(data) {
  if (!data || !Array.isArray(data.groups)) {
    return [];
  }
  return data.groups.filter((group) => group && typeof group === 'object');
}

function gamesOf(data, groupId) {
  const group = groupsOf(data).find((entry) => entry.id === groupId);
  return group && Array.isArray(group.games) ? group.games : [];
}

export function createPrepScreen({
  document: doc,
  screen,
  groupButtons = {},
  gamesHost,
  homeButton,
  gameScreen,
  activityHost,
  nextButton,
  store,
  audio,
  data,
  registry = DEFAULT_ACTIVITY_REGISTRY,
  showScreen,
  onHome,
  resumeStore,
} = {}) {
  const document =
    doc ||
    (screen && screen.ownerDocument) ||
    (activityHost && activityHost.ownerDocument) ||
    globalThis.document;

  let prepData = data;
  let activeGroup = PLAY_GROUP;
  let currentGame = null;
  let activityIndex = 0;
  let activityDone = false;
  let advanceTimer = null;
  let activityApi = null;
  let activityView = null;

  function resumeIndexFor(game) {
    if (!resumeStore || !game || typeof game.id !== 'string') {
      return 0;
    }
    let point = null;
    try {
      point = resumeStore.getPrep(game.id);
    } catch {
      point = null;
    }
    if (!point) {
      return 0;
    }
    const total = Array.isArray(game.activities) ? game.activities.length : 0;
    const index = point.activityIndex;
    if (!Number.isSafeInteger(index) || index < 0 || index > total) {
      try {
        resumeStore.clearPrep(game.id);
      } catch {
      }
      return 0;
    }
    return index;
  }

  function rememberRound(index) {
    if (!resumeStore || !currentGame || typeof currentGame.id !== 'string') {
      return;
    }
    try {
      resumeStore.setPrep(currentGame.id, { activityIndex: index });
    } catch {
    }
  }

  function forgetRound(gameId) {
    if (!resumeStore || typeof gameId !== 'string') {
      return;
    }
    try {
      resumeStore.clearPrep(gameId);
    } catch {
    }
  }

  function show(name) {
    if (typeof showScreen === 'function') {
      showScreen(name);
      return;
    }
    if (screen) {
      screen.hidden = name !== 'prep';
    }
    if (gameScreen) {
      gameScreen.hidden = name !== 'prepGame';
    }
  }

  function clearAdvanceTimer() {
    if (advanceTimer === null) {
      return;
    }
    clearTimeout(advanceTimer);
    advanceTimer = null;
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

  function doneSet() {
    try {
      const state = store && typeof store.getState === 'function' ? store.getState() : null;
      return new Set(state && Array.isArray(state.prepDone) ? state.prepDone : []);
    } catch {
      return new Set();
    }
  }

  function renderGroups() {
    for (const [id, button] of Object.entries(groupButtons)) {
      if (!button) {
        continue;
      }
      button.setAttribute('aria-pressed', id === activeGroup ? 'true' : 'false');
    }
  }

  function renderGames() {
    if (!gamesHost) {
      return;
    }
    gamesHost.replaceChildren();
    const done = doneSet();
    for (const game of gamesOf(prepData, activeGroup)) {
      if (!game || typeof game.id !== 'string' || !game.id.trim()) {
        continue;
      }
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'prep-game-button touch-target';
      button.dataset.gameId = game.id;
      button.setAttribute('data-game-id', game.id);
      button.setAttribute('aria-label', gameLabel(game));
      const isDone = done.has(game.id);
      button.dataset.done = isDone ? 'true' : 'false';
      button.setAttribute('data-done', isDone ? 'true' : 'false');
      button.append(picture(document, coverFor(game)));
      if (isDone) {
        const tick = document.createElement('span');
        tick.className = 'prep-tick';
        tick.textContent = '✓';
        tick.setAttribute('aria-hidden', 'true');
        button.append(tick);
      }
      button.addEventListener('click', () => {
        openGame(game);
      });
      gamesHost.append(button);
    }
  }

  function mountRound() {
    clearActivity();
    if (!currentGame) {
      return;
    }
    const entry = currentGame.activities[activityIndex];
    if (
      !entry ||
      typeof entry.type !== 'string' ||
      !registry.has(entry.type) ||
      !entry.data ||
      typeof entry.data !== 'object'
    ) {
      activityIndex += 1;
      if (activityIndex < currentGame.activities.length) {
        mountRound();
      } else {
        finishGame();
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
    if (!currentGame || activityDone) {
      return;
    }
    activityDone = true;
    rememberRound(activityIndex + 1);
    if (nextButton) {
      nextButton.hidden = false;
    }
    clearAdvanceTimer();
    advanceTimer = setTimeout(() => {
      advanceTimer = null;
      advance();
    }, PREP_ROUND_DELAY_MS);
  }

  function openGame(game) {
    if (!game || !Array.isArray(game.activities) || game.activities.length === 0) {
      return;
    }
    clearAdvanceTimer();
    clearActivity();
    currentGame = game;
    activityIndex = resumeIndexFor(game);
    activityDone = false;
    if (gameScreen) {
      gameScreen.hidden = false;
    }
    show('prepGame');
    if (activityIndex >= game.activities.length) {
      // Every round was reported done but the game was never ticked. Do not
      // finish (and speak the praise) behind the child's back: show the last
      // round's «next» so one tap finishes the game, as before.
      activityDone = true;
      if (nextButton) {
        nextButton.hidden = false;
      }
      return;
    }
    mountRound();
  }

  function saveDone(gameId) {
    if (!store || typeof store.update !== 'function') {
      return;
    }
    try {
      store.update((state) => {
        if (state.prepDone.includes(gameId)) {
          return state;
        }
        return { ...state, prepDone: [...state.prepDone, gameId] };
      });
    } catch {
      // A failed save must not block the child returning to the prep screen.
    }
  }

  function speakFinalPraise() {
    try {
      if (audio && typeof audio.speak === 'function') {
        const result = audio.speak(FINAL_PRAISE);
        if (result && typeof result.catch === 'function') {
          result.catch(() => {});
        }
      }
    } catch {
      // Praise is nice to hear but must never block saving and returning.
    }
  }

  function finishGame() {
    const game = currentGame;
    clearAdvanceTimer();
    clearActivity();
    speakFinalPraise();
    if (game && typeof game.id === 'string') {
      saveDone(game.id);
      forgetRound(game.id);
    }
    currentGame = null;
    activityIndex = 0;
    activityDone = false;
    if (nextButton) {
      nextButton.hidden = true;
    }
    renderGames();
    show('prep');
  }

  function advance() {
    clearAdvanceTimer();
    if (!currentGame || !activityDone) {
      return;
    }
    activityDone = false;
    if (nextButton) {
      nextButton.hidden = true;
    }
    activityIndex += 1;
    if (activityIndex < currentGame.activities.length) {
      rememberRound(activityIndex);
      mountRound();
    } else {
      finishGame();
    }
  }

  function open() {
    clearAdvanceTimer();
    clearActivity();
    currentGame = null;
    activityIndex = 0;
    activityDone = false;
    activeGroup = groupsOf(prepData).some((group) => group.id === PLAY_GROUP)
      ? PLAY_GROUP
      : groupsOf(prepData)[0]?.id ?? PLAY_GROUP;
    if (gameScreen) {
      gameScreen.hidden = true;
    }
    if (screen) {
      screen.hidden = false;
    }
    renderGroups();
    renderGames();
    show('prep');
  }

  function close() {
    clearAdvanceTimer();
    clearActivity();
    currentGame = null;
    activityIndex = 0;
    activityDone = false;
    if (nextButton) {
      nextButton.hidden = true;
    }
  }

  function setData(nextData) {
    prepData = nextData;
    if (screen && screen.hidden === false) {
      renderGames();
    }
  }

  for (const [id, button] of Object.entries(groupButtons)) {
    if (!button) {
      continue;
    }
    button.addEventListener('click', () => {
      activeGroup = id;
      renderGroups();
      renderGames();
    });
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
  return { open, close, setData, advance, getGroup: () => activeGroup };
}
