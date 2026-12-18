import { APP_NAME } from './core.js';
import { createAudio } from './audio.js';
import { createProgressStore } from './progress-store.js';
import { createResumeStore } from './resume-store.js';
import { lessonKey } from './lesson-key.js';
import { createLessonFlow, createRewardLedger } from './lesson-flow.js';
import { createLoadFailureView } from './load-failure.js';
import { loadLessonData } from './lesson-data.js';
import { createLessonScreen } from './lesson-screen.js';
import { createCompanionPresenter, wearGift } from './reward-companion.js';
import { choiceSpeech, tileSpeech } from './spoken-form.js';
import { createSwUpdate, createUpdateCheck } from './sw-update.js';
import { createClipLookup } from './voice-clips.js';
import { createPrepScreen } from './prep-screen.js';
import { createUnitScreen, prepareUnits } from './unit-screen.js';
import { errorLog, setVersionSource } from './error-log.js';

// A long press anywhere (a picture, a button or the trace surface) must never
// open the browser's menu or start a text selection. This is the one place for
// the whole app: cancel the event in the capture phase on the document, before
// any screen sees it, and never stop the tap, touch, drag or trace itself.
function cancelContextMenu(event) {
  if (event && typeof event.preventDefault === 'function') {
    event.preventDefault();
  }
}

export function installNoLongPressMenu(doc = globalThis.document) {
  if (!doc || typeof doc.addEventListener !== 'function') {
    return;
  }
  doc.addEventListener('contextmenu', cancelContextMenu, { capture: true });
}

function errorText(value) {
  if (typeof value === 'string') {
    return value;
  }
  if (value === null || value === undefined) {
    return '';
  }
  try {
    if (typeof value === 'object' && typeof value.message === 'string') {
      return value.message;
    }
    return String(value);
  } catch {
    return '';
  }
}

function errorStack(value) {
  try {
    return value && typeof value === 'object' && typeof value.stack === 'string'
      ? value.stack
      : '';
  } catch {
    return '';
  }
}

function fileBaseName(source) {
  try {
    const raw = String(source === null || source === undefined ? '' : source);
    const clean = raw.split(/[?#]/)[0];
    const parts = clean.split(/[\\/]/);
    return parts[parts.length - 1] || clean || 'unknown';
  } catch {
    return 'unknown';
  }
}

function currentWhere() {
  try {
    let screen = 'home';
    let lessonId = null;
    if (flow && typeof flow.getState === 'function') {
      const state = flow.getState();
      if (state && typeof state.screen === 'string' && state.screen) {
        screen = state.screen;
      }
      if (state && state.lesson && typeof state.lesson.id === 'string' && state.lesson.id) {
        lessonId = state.lesson.id;
      }
    }
    return lessonId ? `${screen} ${lessonId}` : screen;
  } catch {
    return 'unknown';
  }
}

function reportError(kind, message, stack = '', where = currentWhere()) {
  try {
    errorLog.report({ kind, message, stack, where });
  } catch {
    // logging must never break the app
  }
}

export function installErrorReporting(target = globalThis.window) {
  if (!target || typeof target.addEventListener !== 'function') {
    return;
  }
  try {
    target.addEventListener('error', (event) => {
      try {
        const element = event && event.target;
        if (element && typeof element.tagName === 'string' && element.tagName.toUpperCase() === 'IMG') {
          reportError('asset', fileBaseName(element.src), '', currentWhere());
          return;
        }
      } catch {
        // fall through to the plain error report
      }
      const reason = event && event.error !== undefined ? event.error : null;
      const message =
        (event && typeof event.message === 'string' && event.message) ||
        errorText(reason) ||
        'error';
      reportError('error', message, errorStack(reason) || errorStack(event));
    });
    target.addEventListener('unhandledrejection', (event) => {
      const reason = event ? event.reason : undefined;
      const message =
        errorText(reason) ||
        (event && typeof event.message === 'string' ? event.message : '') ||
        'rejection';
      reportError('rejection', message, errorStack(reason));
    });
  } catch {
    // error reporting is optional
  }
}

function persistentStorageManager() {
  try {
    if (
      typeof navigator === 'undefined' ||
      !navigator.storage ||
      typeof navigator.storage.persist !== 'function'
    ) {
      return null;
    }
    return navigator;
  } catch {
    return null;
  }
}

export function requestPersistentStorage(manager = persistentStorageManager()) {
  try {
    const storage = manager && manager.storage;
    if (!storage || typeof storage.persist !== 'function') {
      return Promise.resolve(false);
    }
    return Promise.resolve()
      .then(() => storage.persist())
      .then((granted) => granted === true, () => false);
  } catch {
    return Promise.resolve(false);
  }
}

const audio = createAudio();
const store = createProgressStore();
const resumeStore = createResumeStore();
const companionPresenter = createCompanionPresenter({
  getState: () => store.getState(),
});

let lessons = [];
let flow = null;
let ledger = null;
let loadFailure = null;
let lessonLoadFailed = false;
let lessonScreen = null;
let loadedLessonData = null;
let tileKey = null;
let tileOrder = [];
let noVoiceNoticeDismissed = false;
let hasArabicDeviceVoice = null;
let clipsReady = false;
let clipsSettled = false;
let updates = null;
let updateCheck = null;
let prep = null;
let unitScreen = null;

const dom = {
  app: null,
  homeScreen: null,
  prepScreen: null,
  prepGameScreen: null,
  unitScreen: null,
  unitArea: null,
  unitActivity: null,
  unitNextButton: null,
  unitHomeButton: null,
  lessonScreen: null,
  quizScreen: null,
  reviewScreen: null,
  rewardScreen: null,
  prepButton: null,
  prepGroupPlay: null,
  prepGroupStories: null,
  prepGames: null,
  prepHomeButton: null,
  prepGameActivity: null,
  prepNextButton: null,
  prepGameHomeButton: null,
  nextLesson: null,
  completedLessons: null,
  homeCompanion: null,
  giftArea: null,
  loadFailure: null,
  noVoiceNotice: null,
  noVoiceNoticeClose: null,
  homeStatus: null,
  lessonActivity: null,
  lessonPicture: null,
  lessonActions: null,
  homeButton: null,
  quizPicture: null,
  quizChoices: null,
  quizHomeButton: null,
  reviewItems: null,
  redoButton: null,
  reviewHomeButton: null,
  rewardPicture: null,
  rewardItem: null,
  rewardCompanion: null,
  rewardHomeButton: null,
};

function setStatus(message) {
  if (dom.homeStatus) {
    dom.homeStatus.textContent = message;
  }
}

function hasClipFailure() {
  try {
    const report = audio.getSpeechReport();
    return Boolean(
      report &&
        Array.isArray(report.errors) &&
        report.errors.some(
          (kind) => typeof kind === 'string' && kind.startsWith('clip:'),
        ),
    );
  } catch {
    return false;
  }
}

function updateNoVoiceNotice() {
  if (!dom.noVoiceNotice) {
    return;
  }
  const checking = hasArabicDeviceVoice === null;
  const clipsSuppress = clipsReady && !hasClipFailure();
  dom.noVoiceNotice.hidden =
    noVoiceNoticeDismissed ||
    hasArabicDeviceVoice === true ||
    checking ||
    !clipsSettled ||
    clipsSuppress;
}

let reportedSpeechCount = 0;
let clipLookup = null;
let lastSpokenInput = null;

try {
  const originalSpeak = audio.speak;
  if (typeof originalSpeak === 'function') {
    audio.speak = (input) => {
      lastSpokenInput = input;
      return originalSpeak.call(audio, input);
    };
  }
} catch {
  // tracking the last spoken phrase is optional
}

function clipAssetName(input) {
  try {
    if (input && typeof input === 'object' && typeof input.file === 'string') {
      return fileBaseName(input.file);
    }
    if (typeof input === 'string' && typeof clipLookup === 'function') {
      const hit = clipLookup(input);
      if (hit && typeof hit.file === 'string') {
        return fileBaseName(hit.file);
      }
    }
  } catch {
    // fall back to a generic clip name
  }
  return 'clip';
}

function watchSpeechErrors() {
  try {
    const report = audio.getSpeechReport();
    const errors = report && Array.isArray(report.errors) ? report.errors : [];
    for (let index = reportedSpeechCount; index < errors.length; index += 1) {
      const kind = errors[index];
      const label = typeof kind === 'string' && kind ? kind : 'unknown';
      if (label.startsWith('clip:')) {
        reportError('asset', clipAssetName(lastSpokenInput), '', currentWhere());
      } else {
        reportError('speech', label, '', currentWhere());
      }
    }
    reportedSpeechCount = errors.length;
  } catch {
    // reading the speech report is optional
  }
}

function watchClipFailures() {
  try {
    audio.subscribeSpeechReport(() => {
      updateNoVoiceNotice();
      watchSpeechErrors();
    });
    watchSpeechErrors();
  } catch {
    // a report listener is optional
  }
}

function checkArabicVoice() {
  let pending;
  try {
    pending = audio.hasArabicVoice();
  } catch {
    hasArabicDeviceVoice = false;
    updateNoVoiceNotice();
    return;
  }
  Promise.resolve(pending).then(
    (hasVoice) => {
      hasArabicDeviceVoice = hasVoice === true;
      updateNoVoiceNotice();
    },
    () => {
      hasArabicDeviceVoice = false;
      updateNoVoiceNotice();
    },
  );
}

function diagRequested() {
  try {
    const search = (globalThis.location && globalThis.location.search) || '';
    return new URLSearchParams(search).get('diag') === '1';
  } catch {
    return false;
  }
}

async function loadDiagnostics() {
  if (!diagRequested()) {
    return;
  }
  try {
    const { mountDiag } = await import('./diag.js');
    mountDiag({ audio, updates });
  } catch {
    // diagnostics are optional and must never break the lesson
  }
}

function speak(input) {
  lastSpokenInput = input;
  try {
    audio.cancel();
  } catch {
  }
  try {
    return audio.speak(input);
  } catch {
    return Promise.resolve();
  }
}

function watchImageError(img, source) {
  try {
    if (img && typeof img.addEventListener === 'function') {
      img.addEventListener('error', () => {
        reportError('asset', fileBaseName(source), '', currentWhere());
      });
    }
  } catch {
    // an image listener is optional
  }
}

function pictureFor(lesson) {
  const img = document.createElement('img');
  img.src = lesson.picture;
  img.alt = '';
  img.width = 400;
  img.height = 400;
  img.draggable = false;
  watchImageError(img, lesson.picture);
  return img;
}

function image(src, className) {
  const img = document.createElement('img');
  img.src = src;
  img.alt = '';
  img.draggable = false;
  if (className) {
    img.className = className;
  }
  watchImageError(img, src);
  return img;
}

function lessonKeyFor(lesson) {
  try {
    return lessonKey(lesson.subject, lesson.id);
  } catch {
    return null;
  }
}

function makeLessonButton(lesson, variant) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = `lesson-button ${variant} touch-target`;
  const key = lessonKeyFor(lesson);
  if (key !== null) {
    button.dataset.lessonKey = key;
  }
  if (lesson.sound) {
    button.setAttribute('aria-label', lesson.sound);
  }
  button.append(pictureFor(lesson));
  button.addEventListener('click', () => {
    openLesson(lesson);
  });
  return button;
}

export function makeHomeButton() {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'home-button touch-target';
  button.setAttribute('aria-label', 'الرئيسية');
  button.append(image('assets/home.svg'));
  button.addEventListener('click', () => {
    goHomeAndSay();
  });
  return button;
}

function makeGiftButton() {
  const button = document.createElement('button');
  button.type = 'button';
  button.id = 'gift-button';
  button.className = 'gift-button touch-target';
  button.setAttribute('aria-label', 'هدية');
  button.append(image('assets/gift.svg'));
  button.addEventListener('click', () => {
    const result = flow ? flow.gift() : { ok: false };
    if (result && result.ok === true) {
      if (ledger) {
        wearGift(ledger, result.item);
      }
      renderReward();
      return;
    }
    if (result && result.reason === 'no-balance') {
      speak('لا توجد هدية');
    }
  });
  return button;
}

function showScreen(name) {
  const screens = {
    home: dom.homeScreen,
    prep: dom.prepScreen,
    prepGame: dom.prepGameScreen,
    unit: dom.unitScreen,
    lesson: dom.lessonScreen,
    quiz: dom.quizScreen,
    review: dom.reviewScreen,
    reward: dom.rewardScreen,
  };
  for (const [key, screen] of Object.entries(screens)) {
    if (screen) {
      screen.hidden = key !== name;
    }
  }
  // a new version that took over during a lesson, quiz or reward is loaded now, on home
  if (name === 'home' && updates) {
    updates.homeShown();
  }
}

// Home only: the flow is on home AND the home screen is the one showing. Lesson (and its trace),
// quiz, review, reward and the loading moment before the flow exists are all "not home".
function homeIsShowing() {
  return Boolean(
    flow &&
      flow.getState().screen === 'home' &&
      dom.homeScreen &&
      dom.homeScreen.hidden === false,
  );
}

function focusFirstLesson() {
  const first =
    dom.nextLesson?.querySelector('button') ||
    dom.completedLessons?.querySelector('button');
  if (first) {
    first.focus();
  }
}

function renderHome() {
  companionPresenter.render(dom.homeCompanion, { pose: 'idle' });
  if (!dom.nextLesson || !dom.completedLessons) {
    return;
  }
  const model = flow ? flow.getHome() : { nextLesson: null, completed: [] };

  dom.nextLesson.replaceChildren();
  dom.completedLessons.replaceChildren();
  if (dom.giftArea) {
    dom.giftArea.replaceChildren();
  }

  if (model.nextLesson) {
    dom.nextLesson.append(makeLessonButton(model.nextLesson, 'next-lesson-button'));
  }

  for (const lesson of model.completed) {
    dom.completedLessons.append(makeLessonButton(lesson, 'completed-lesson-button'));
  }

  if (dom.giftArea && flow && flow.canGift()) {
    dom.giftArea.append(makeGiftButton());
  }

  if (unitScreen) {
    unitScreen.renderHome();
  }

  if (loadFailure) {
    loadFailure.update(dom.loadFailure, lessonLoadFailed);
  }

  setStatus('');
}

function renderLessonActions(lesson) {
  if (!dom.lessonActions) {
    return;
  }
  dom.lessonActions.replaceChildren();
  if (!flow || !flow.quizAvailable()) {
    return;
  }
  const button = document.createElement('button');
  button.type = 'button';
  button.id = 'quiz-button';
  button.className = 'quiz-button start-button touch-target';
  button.setAttribute('aria-label', 'اختبار');
  button.append(image('assets/start.svg'));
  button.addEventListener('click', () => {
    if (lesson && lesson.sound) {
      speak(lesson.sound);
    }
    if (flow && flow.startQuiz()) {
      tileKey = null;
      tileOrder = [];
      renderQuiz();
    }
  });
  dom.lessonActions.append(button);
}

function questionKey(question) {
  return `${question.id}\u0000${question.attempt}`;
}

function questionSpeech(question) {
  if (question.prompt && typeof question.prompt.text === 'string') {
    return question.prompt.text;
  }
  if (question.word && typeof question.word.text === 'string') {
    return question.word.text;
  }
  return '';
}

function renderQuestionPicture(question) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'quiz-question-picture touch-target';
  if (question.picture) {
    button.append(image(question.picture));
  } else {
    button.append(image('assets/speaker.svg'));
    if (question.word && typeof question.word.text === 'string') {
      const label = document.createElement('span');
      label.className = 'quiz-word';
      label.textContent = question.word.text;
      button.append(label);
    }
  }
  button.addEventListener('click', () => {
    const speech = questionSpeech(question);
    if (speech) {
      speak(speech);
    }
  });
  return button;
}

function renderChoices(question) {
  question.choices.forEach((choice) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'quiz-choice touch-target';
    if (choice.picture) {
      button.append(image(choice.picture));
    } else if (choice.letter) {
      const label = document.createElement('span');
      label.className = 'quiz-letter';
      label.textContent = choice.letter;
      button.append(label);
      button.setAttribute('aria-label', choice.letter);
    }
    button.addEventListener('click', () => {
      const speech = choiceSpeech(question, choice);
      if (speech) {
        speak(speech);
      }
      const result = flow.answer({
        questionId: question.id,
        attempt: question.attempt,
        choice: choice.id,
      });
      handleAnswer(result);
    });
    dom.quizChoices.append(button);
  });
}

function renderTiles(question) {
  const order = document.createElement('div');
  order.className = 'quiz-order';
  order.textContent = tileOrder
    .map((id) => {
      const tile = question.tiles.find((entry) => entry.id === id);
      return tile ? tile.letter ?? tile.text : '';
    })
    .join(' ');
  if (order.textContent) {
    dom.quizChoices.append(order);
  }

  question.tiles.forEach((tile) => {
    const used = tileOrder.includes(tile.id);
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'quiz-tile touch-target';
    if (used) {
      button.classList.add('used');
    }
    const label = document.createElement('span');
    label.className = 'quiz-letter';
    label.textContent = tile.letter ?? tile.text;
    button.append(label);
    button.setAttribute('aria-label', label.textContent);
    button.addEventListener('click', () => {
      if (used) {
        return;
      }
      tileOrder.push(tile.id);
      const speech = tileSpeech(tile);
      if (speech) {
        speak(speech);
      }
      if (tileOrder.length === question.tiles.length) {
        const result = flow.answer({
          questionId: question.id,
          attempt: question.attempt,
          order: tileOrder.slice(),
        });
        handleAnswer(result);
        return;
      }
      renderQuiz({ speakQuestion: false });
    });
    dom.quizChoices.append(button);
  });
}

function renderQuiz({ speakQuestion = true } = {}) {
  if (!flow) {
    return;
  }
  const question = flow.getQuestion();
  if (!question) {
    return;
  }
  const key = questionKey(question);
  if (key !== tileKey) {
    tileKey = key;
    tileOrder = [];
  }

  dom.quizPicture.replaceChildren();
  dom.quizChoices.replaceChildren();
  dom.quizPicture.append(renderQuestionPicture(question));

  if (Array.isArray(question.choices)) {
    renderChoices(question);
  } else if (Array.isArray(question.tiles)) {
    renderTiles(question);
  }

  showScreen('quiz');
  if (speakQuestion) {
    const speech = questionSpeech(question);
    if (speech) {
      speak(speech);
    }
  }
}

function speakRedoQuestion() {
  if (!flow || flow.getState().screen !== 'quiz') {
    return;
  }
  const question = flow.getQuestion();
  if (!question) {
    return;
  }
  const speech = questionSpeech(question);
  if (speech) {
    speak(speech);
  }
}

function renderReview() {
  if (!flow || !dom.reviewItems) {
    return;
  }
  const items = flow.getReview();
  if (!items) {
    return;
  }
  dom.reviewItems.replaceChildren();
  for (const item of items) {
    const card = document.createElement('div');
    card.className = 'review-item';
    if (item.questionPicture) {
      card.append(image(item.questionPicture, 'review-question-picture'));
    }
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'review-answer touch-target';
    if (item.answerPicture) {
      button.append(image(item.answerPicture, 'review-answer-picture'));
    }
    const text =
      item.answer && typeof item.answer.letter === 'string'
        ? item.answer.letter
        : item.answer && Array.isArray(item.answer.order)
          ? item.answer.order.join(' ')
          : '';
    if (text) {
      const label = document.createElement('span');
      label.className = 'review-answer-text';
      label.textContent = text;
      button.append(label);
    }
    button.addEventListener('click', () => {
      flow.speakReview(item.id);
    });
    card.append(button);
    dom.reviewItems.append(card);
  }
  if (dom.redoButton && flow) {
    dom.redoButton.setAttribute('aria-label', flow.getReviewPhrase());
  }
  showScreen('review');
  dom.redoButton?.focus();
}

function renderReward() {
  if (!flow || !dom.rewardPicture || !dom.rewardItem) {
    return;
  }
  const reward = flow.getReward();
  if (!reward) {
    renderHome();
    showScreen('home');
    focusFirstLesson();
    return;
  }
  dom.rewardPicture.replaceChildren();
  dom.rewardItem.replaceChildren();

  if (reward.kind === 'gift') {
    dom.rewardPicture.append(image(reward.picture, 'reward-item-picture'));
    speak(reward.item ? reward.item.name : '');
  } else {
    dom.rewardPicture.append(image(reward.happyPicture, 'reward-happy-picture'));
    if (reward.stickerPicture) {
      dom.rewardItem.append(image(reward.stickerPicture, 'reward-sticker'));
    }
    dom.rewardItem.append(image('assets/star.svg', 'reward-star'));
    const lesson = flow.getState().lesson;
    if (lesson && lesson.sound) {
      speak(lesson.sound);
    }
  }

  companionPresenter.render(dom.rewardCompanion, {
    pose: 'joy',
    expression: 'joy',
  });
  showScreen('reward');
  dom.rewardHomeButton?.focus();
}

function handleAnswer(result) {
  if (!result) {
    return;
  }
  if (result.allCorrect === true) {
    if (flow.getReward()) {
      renderReward();
    } else {
      renderHome();
      showScreen('home');
      focusFirstLesson();
    }
    return;
  }
  if (result.review === true) {
    renderReview();
    return;
  }
  if (result.accepted === true) {
    renderQuiz();
  }
}

function startQuizFromLesson() {
  const lesson = flow ? flow.getState().lesson : null;
  if (lesson && lesson.sound) {
    speak(lesson.sound);
  }
  if (flow && flow.startQuiz()) {
    if (lessonScreen) {
      lessonScreen.close();
    }
    tileKey = null;
    tileOrder = [];
    renderQuiz();
  }
}

function rememberActivity(lesson, progress) {
  const key = lessonKeyFor(lesson);
  if (key === null || !progress || !Number.isSafeInteger(progress.completed)) {
    return;
  }
  try {
    resumeStore.setLesson(key, { activityIndex: progress.completed, quiz: null });
  } catch {
  }
}

async function openLesson(lesson) {
  if (!flow) {
    return;
  }
  if (lessonScreen) {
    lessonScreen.close();
  }
  loadedLessonData = null;
  const opened = await flow.openLesson(lesson);
  if (flow.getState().screen !== 'lesson') {
    return;
  }
  if (opened && opened.quizResumed === true && flow.resumeQuiz()) {
    tileKey = null;
    tileOrder = [];
    if (flow.getState().screen === 'review') {
      renderReview();
    } else {
      renderQuiz();
    }
    return;
  }
  const startIndex =
    opened && Number.isSafeInteger(opened.activityIndex) ? opened.activityIndex : 0;
  if (
    lessonScreen &&
    loadedLessonData &&
    lessonScreen.open(loadedLessonData, {
      startIndex,
      onProgress: (progress) => rememberActivity(lesson, progress),
    })
  ) {
    showScreen('lesson');
    dom.homeButton?.focus();
    return;
  }
  if (lesson.sound) {
    speak(lesson.sound);
  }
  dom.lessonPicture.replaceChildren(pictureFor(lesson));
  dom.lessonPicture.hidden = false;
  renderLessonActions(lesson);
  showScreen('lesson');
  dom.homeButton?.focus();
}

function goHome() {
  if (lessonScreen) {
    lessonScreen.close();
  }
  if (prep) {
    prep.close();
  }
  if (unitScreen) {
    unitScreen.close();
  }
  if (flow) {
    flow.goHome();
  }
  renderHome();
  showScreen('home');
  updateNoVoiceNotice();
  focusFirstLesson();
}

// Every home button goes home FIRST and speaks «الرئيسية» SECOND: going home
// closes the lesson screen and flow, and that cancels whatever was speaking.
function goHomeAndSay() {
  goHome();
  speak('الرئيسية');
}

function bindDom() {
  dom.app = document.getElementById('app');
  dom.homeScreen = document.getElementById('home-screen');
  dom.prepScreen = document.getElementById('prep-screen');
  dom.prepGameScreen = document.getElementById('prep-game-screen');
  dom.unitScreen = document.getElementById('unit-screen');
  dom.unitArea = document.getElementById('unit-area');
  dom.unitActivity = document.getElementById('unit-activity');
  dom.unitNextButton = document.getElementById('unit-next-button');
  dom.unitHomeButton = document.getElementById('unit-home-button');
  dom.lessonScreen = document.getElementById('lesson-screen');
  dom.quizScreen = document.getElementById('quiz-screen');
  dom.reviewScreen = document.getElementById('review-screen');
  dom.rewardScreen = document.getElementById('reward-screen');
  dom.prepButton = document.getElementById('prep-button');
  dom.prepGroupPlay = document.getElementById('prep-group-play');
  dom.prepGroupStories = document.getElementById('prep-group-stories');
  dom.prepGames = document.getElementById('prep-games');
  dom.prepHomeButton = document.getElementById('prep-home-button');
  dom.prepGameActivity = document.getElementById('prep-game-activity');
  dom.prepNextButton = document.getElementById('prep-next-button');
  dom.prepGameHomeButton = document.getElementById('prep-game-home-button');
  dom.nextLesson = document.getElementById('next-lesson');
  dom.completedLessons = document.getElementById('completed-lessons');
  dom.homeCompanion = document.getElementById('home-companion');
  dom.giftArea = document.getElementById('gift-area');
  dom.loadFailure = document.getElementById('load-failure');
  dom.noVoiceNotice = document.getElementById('no-voice-notice');
  dom.noVoiceNoticeClose = document.getElementById('no-voice-notice-close');
  dom.homeStatus = document.getElementById('home-status');
  dom.lessonActivity = document.getElementById('lesson-activity');
  dom.lessonPicture = document.getElementById('lesson-picture');
  dom.lessonActions = document.getElementById('lesson-actions');
  dom.homeButton = document.getElementById('home-button');
  dom.quizPicture = document.getElementById('quiz-picture');
  dom.quizChoices = document.getElementById('quiz-choices');
  dom.quizHomeButton = document.getElementById('quiz-home-button');
  dom.reviewItems = document.getElementById('review-items');
  dom.redoButton = document.getElementById('redo-button');
  dom.reviewHomeButton = document.getElementById('review-home-button');
  dom.rewardPicture = document.getElementById('reward-picture');
  dom.rewardItem = document.getElementById('reward-item');
  dom.rewardCompanion = document.getElementById('reward-companion');
  dom.rewardHomeButton = document.getElementById('reward-home-button');

  if (dom.app) {
    dom.app.dataset.appName = APP_NAME;
    dom.app.dataset.ready = 'true';
  }

  if (dom.noVoiceNoticeClose) {
    dom.noVoiceNoticeClose.addEventListener('click', () => {
      noVoiceNoticeDismissed = true;
      if (dom.noVoiceNotice) {
        dom.noVoiceNotice.hidden = true;
      }
    });
  }

  if (dom.prepButton) {
    dom.prepButton.addEventListener('click', () => {
      if (prep) {
        prep.open();
      }
    });
  }
  if (dom.prepHomeButton) {
    dom.prepHomeButton.addEventListener('click', () => {
      goHomeAndSay();
    });
  }
  if (dom.prepGameHomeButton) {
    dom.prepGameHomeButton.addEventListener('click', () => {
      goHomeAndSay();
    });
  }
  if (dom.homeButton) {
    dom.homeButton.addEventListener('click', () => {
      goHomeAndSay();
    });
  }
  if (dom.quizHomeButton) {
    dom.quizHomeButton.addEventListener('click', () => {
      goHomeAndSay();
    });
  }
  if (dom.reviewHomeButton) {
    dom.reviewHomeButton.addEventListener('click', () => {
      goHomeAndSay();
    });
  }
  if (dom.rewardHomeButton) {
    dom.rewardHomeButton.addEventListener('click', () => {
      goHomeAndSay();
    });
  }
  if (dom.redoButton) {
    dom.redoButton.addEventListener('click', () => {
      if (flow && flow.startAttempt()) {
        tileKey = null;
        tileOrder = [];
        renderQuiz({ speakQuestion: false });
        const settled =
          typeof flow.whenRedoPhraseSettled === 'function'
            ? flow.whenRedoPhraseSettled()
            : null;
        if (settled && typeof settled.then === 'function') {
          settled.then(speakRedoQuestion, speakRedoQuestion);
        } else {
          speakRedoQuestion();
        }
      }
    });
  }
}

async function loadJson(relativePath) {
  const response = await fetch(new URL(relativePath, import.meta.url));
  if (!response.ok) {
    throw new Error('data-unavailable');
  }
  return response.json();
}

async function loadLessons() {
  const data = await loadJson('../data/lessons.json');
  if (!Array.isArray(data.lessons)) {
    throw new Error('invalid-lessons');
  }
  return data.lessons;
}

// The recorded voice clips (same origin, precached). Without them every
// phrase still goes to the device voice, as before.
async function loadVoiceClips() {
  try {
    const manifest = await loadJson('../audio/manifest.json');
    clipLookup = createClipLookup(manifest);
    audio.setSource(clipLookup);
    clipsReady = true;
  } catch (error) {
    clipsReady = false;
    reportError('asset', fileBaseName('../audio/manifest.json'), '', currentWhere());
  } finally {
    clipsSettled = true;
    updateNoVoiceNotice();
  }
}

async function loadItems() {
  try {
    return await loadJson('../data/items.json');
  } catch {
    return null;
  }
}

async function loadPrep() {
  try {
    return await loadJson('../data/prep.json');
  } catch {
    return null;
  }
}

function picturePathExists(path) {
  return (
    typeof path === 'string' &&
    path.trim().length > 0 &&
    !/^(?:[a-z][a-z0-9+.-]*:|\/\/|\/)/i.test(path) &&
    !path.split('/').includes('..')
  );
}

// The unit file is optional: a missing or invalid file means no unit buttons,
// while the lessons, prep and the rest of the home screen work as before.
async function loadUnits(lessonList) {
  let data;
  try {
    data = await loadJson('../data/units.json');
  } catch {
    return null;
  }
  let clipLookup = null;
  try {
    clipLookup = createClipLookup(await loadJson('../audio/manifest.json'));
  } catch {
    clipLookup = null;
  }
  return prepareUnits(data, {
    lessonIds: lessonList,
    pictureExists: picturePathExists,
    clipExists: (text) => (clipLookup ? clipLookup(text) !== null : true),
  });
}

function sessionStore() {
  try {
    return globalThis.sessionStorage || null;
  } catch {
    return null;
  }
}

function reportUpdateFailure(error) {
  reportError('update', errorText(error) || 'update-failed', errorStack(error), currentWhere());
}

function updateRegistrationForCheck(registration) {
  try {
    if (!registration || typeof registration.update !== 'function') {
      return registration;
    }
    return {
      update() {
        let pending;
        try {
          pending = registration.update();
        } catch (error) {
          reportUpdateFailure(error);
          throw error;
        }
        if (pending && typeof pending.then === 'function') {
          pending.then(
            () => {},
            (error) => {
              reportUpdateFailure(error);
            },
          );
        }
        return pending;
      },
    };
  } catch (error) {
    reportUpdateFailure(error);
    return registration;
  }
}

export function registerServiceWorker() {
  if (typeof navigator === 'undefined' || !navigator.serviceWorker) {
    return;
  }
  if (!updates) {
    try {
      updates = createSwUpdate({
        container: navigator.serviceWorker,
        storage: sessionStore(),
        reload: () => globalThis.location.reload(),
        isHome: homeIsShowing,
        // the reload waits until the spoken «الرئيسية» has finished (at most 4 s)
        audioIdle: audio,
      });
    } catch (error) {
      reportUpdateFailure(error);
      updates = null;
    }
  }
  if (!updateCheck && typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    try {
      updateCheck = createUpdateCheck();
      const syncVisibility = () => {
        updateCheck.setVisible(document.visibilityState === 'visible');
      };
      document.addEventListener('visibilitychange', syncVisibility);
      syncVisibility();
    } catch (error) {
      reportUpdateFailure(error);
      updateCheck = null;
    }
  }
  const register = () => {
    navigator.serviceWorker
      .register(new URL('../sw.js', import.meta.url))
      .then((registration) => {
        if (updates) {
          updates.attach(registration);
        }
        if (updateCheck) {
          updateCheck.setRegistration(updateRegistrationForCheck(registration));
        }
      })
      .catch((error) => {
        reportUpdateFailure(error);
      });
  };
  if (document.readyState === 'complete') {
    register();
  } else {
    window.addEventListener('load', register, { once: true });
  }
}

async function loadContent() {
  let loadedLessons = [];
  let failed = false;
  try {
    loadedLessons = await loadLessons();
  } catch (error) {
    loadedLessons = [];
    failed = true;
    reportError('load', errorText(error) || 'lessons-unavailable', errorStack(error), currentWhere());
  }
  const items = await loadItems();
  const prepData = await loadPrep();
  lessons = loadedLessons;
  lessonLoadFailed = failed;
  if (prep && prepData) {
    prep.setData(prepData);
  }
  ledger = createRewardLedger({ store, items });
  unitScreen = createUnitScreen({
    document: globalThis.document,
    homeHost: dom.unitArea,
    screen: dom.unitScreen,
    activityHost: dom.unitActivity,
    nextButton: dom.unitNextButton,
    homeButton: dom.unitHomeButton,
    rewardScreen: dom.rewardScreen,
    rewardPicture: dom.rewardPicture,
    rewardItem: dom.rewardItem,
    rewardCompanion: dom.rewardCompanion,
    rewardHomeButton: dom.rewardHomeButton,
    renderCompanion: (host, options) => companionPresenter.render(host, options),
    store,
    ledger,
    audio,
    resumeStore,
    showScreen,
    onHome: goHomeAndSay,
  });
  const unitData = await loadUnits(loadedLessons);
  unitScreen.setData(unitData);
  const taughtLetters = lessons.map((lesson) => lesson.letter);
  flow = createLessonFlow({
    lessons,
    store,
    ledger,
    audio,
    taughtLetters,
    resumeStore,
    loadLesson: async (lesson) => {
      let data = null;
      try {
        data = await loadLessonData(lesson, { taughtLetters });
      } catch (error) {
        reportError('load', errorText(error) || 'lesson-unavailable', errorStack(error), currentWhere());
        throw error;
      }
      if (!data) {
        const id = lesson && typeof lesson.id === 'string' ? lesson.id : 'unknown';
        reportError('load', `lesson ${id} unavailable`, '', currentWhere());
      }
      loadedLessonData = data;
      return data;
    },
  });
  renderHome();
  showScreen('home');
}

export async function start() {
  setVersionSource(() => {
    try {
      const status = updates && typeof updates.getStatus === 'function' ? updates.getStatus() : null;
      return status && typeof status.running === 'string' && status.running
        ? status.running
        : 'unknown';
    } catch {
      return 'unknown';
    }
  });
  installErrorReporting();
  installNoLongPressMenu();
  const clipsLoad = loadVoiceClips();
  bindDom();
  watchClipFailures();
  updateNoVoiceNotice();
  loadDiagnostics();
  checkArabicVoice();
  lessonScreen = createLessonScreen({
    document: globalThis.document,
    screen: dom.lessonScreen,
    activityHost: dom.lessonActivity,
    actionsHost: dom.lessonActions,
    pictureHost: dom.lessonPicture,
    audio,
    onQuiz: startQuizFromLesson,
  });
  loadFailure = createLoadFailureView({
    document: globalThis.document,
    speak,
    retry: () => loadContent(),
  });
  prep = createPrepScreen({
    document: globalThis.document,
    screen: dom.prepScreen,
    groupButtons: { play: dom.prepGroupPlay, stories: dom.prepGroupStories },
    gamesHost: dom.prepGames,
    gameScreen: dom.prepGameScreen,
    activityHost: dom.prepGameActivity,
    nextButton: dom.prepNextButton,
    store,
    audio,
    data: { version: 1, groups: [] },
    showScreen,
    resumeStore,
  });
  await loadContent();
  await clipsLoad;
}

if (typeof document !== 'undefined') {
  installNoLongPressMenu(document);
  registerServiceWorker();
  requestPersistentStorage();

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start, { once: true });
  } else {
    start();
  }
}
