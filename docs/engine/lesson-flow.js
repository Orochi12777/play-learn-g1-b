import { createQuizEngine } from './quiz-engine.js';
import { createLessonSequence } from './lesson-sequence.js';
import { lessonKey } from './lesson-key.js';
import { loadLessonData } from './lesson-data.js';
import { createRewardLedger } from './reward-ledger.js';
import { spokenText } from './spoken-form.js';

export { createRewardLedger };

export const REDO_PHRASE = 'هيا نحاول مرة أخرى';

const HAPPY_PICTURE = 'assets/happy.svg';

function isLesson(value) {
  return value !== null && typeof value === 'object';
}

function keyOf(lesson) {
  try {
    return lessonKey(lesson.subject, lesson.id);
  } catch {
    return null;
  }
}

function itemPicture(itemId) {
  return `assets/items/${itemId}.svg`;
}

function answerSpeech(item) {
  if (item && item.answer && typeof item.answer.letter === 'string') {
    return spokenText(item.answer.letter) || '';
  }
  if (item && item.answer && Array.isArray(item.answer.order)) {
    if (item.word && typeof item.word.text === 'string') {
      return item.word.text;
    }
    return item.answer.order
      .filter((value) => typeof value === 'string' && value.trim())
      .join(' ');
  }
  if (item && item.prompt && typeof item.prompt.text === 'string') {
    return item.prompt.text;
  }
  if (item && item.word && typeof item.word.text === 'string') {
    return item.word.text;
  }
  return '';
}

function reviewModel(item) {
  return {
    id: item.id,
    type: item.type,
    index: item.index,
    answer: item.answer,
    prompt: item.prompt,
    word: item.word,
    questionPicture: typeof item.picture === 'string' ? item.picture : null,
    answerPicture:
      (item.answer && typeof item.answer.picture === 'string' && item.answer.picture) ||
      (typeof item.picture === 'string' ? item.picture : null),
    speech: answerSpeech(item),
  };
}

export function createLessonFlow({
  lessons = [],
  store,
  ledger,
  audio,
  loadLesson,
  taughtLetters = [],
  random,
  redoScope,
  resumeStore,
} = {}) {
  let screen = 'home';
  let selected = null;
  let selectedKey = null;
  let engine = null;
  let reward = null;
  let redoSpeech = null;
  let reviewSpeechToken = 0;
  let activityTotal = 0;
  let quizResumed = false;

  function readResumePoint() {
    if (!resumeStore || selectedKey === null) {
      return null;
    }
    try {
      return resumeStore.getLesson(selectedKey);
    } catch {
      return null;
    }
  }

  function writeResumePoint(point) {
    if (!resumeStore || selectedKey === null) {
      return;
    }
    try {
      if (point === null) {
        resumeStore.clearLesson(selectedKey);
      } else {
        resumeStore.setLesson(selectedKey, point);
      }
    } catch {
    }
  }

  function writeQuizResume() {
    if (!engine || selectedKey === null) {
      return;
    }
    const snapshot =
      typeof engine.exportState === 'function' ? engine.exportState() : null;
    if (!snapshot) {
      return;
    }
    writeResumePoint({ activityIndex: activityTotal, quiz: snapshot });
  }

  function speak(input) {
    if (!audio) {
      return Promise.resolve();
    }
    try {
      if (typeof audio.cancel === 'function') {
        audio.cancel();
      }
    } catch {
    }
    try {
      return typeof audio.speak === 'function' ? audio.speak(input) : Promise.resolve();
    } catch {
      return Promise.resolve();
    }
  }

  function safeState() {
    if (!store || typeof store.getState !== 'function') {
      return { completedLessons: [] };
    }
    try {
      return store.getState();
    } catch {
      return { completedLessons: [] };
    }
  }

  function getHome() {
    const completed = safeState().completedLessons;
    const model = createLessonSequence(lessons, completed);
    return {
      nextLesson: model.nextLesson,
      completed: model.completed,
      locked: model.locked,
    };
  }

  async function openLesson(lesson) {
    if (!isLesson(lesson)) {
      return { screen, quizAvailable: false, activityIndex: 0, quizResumed: false };
    }
    selected = lesson;
    selectedKey = keyOf(lesson);
    engine = null;
    reward = null;
    screen = 'lesson';
    activityTotal = 0;
    quizResumed = false;

    const loader =
      typeof loadLesson === 'function'
        ? loadLesson
        : (value) => loadLessonData(value, { taughtLetters });

    // A transient load failure must not touch the saved point: the spec only
    // lets a broken or outdated point be ignored, not erased by a failed fetch.
    let loaded = false;
    if (selectedKey !== null) {
      let data = null;
      try {
        data = await loader(lesson);
      } catch {
        data = null;
      }
      if (selected !== lesson || screen !== 'lesson') {
        return { screen, quizAvailable: false, activityIndex: 0, quizResumed: false };
      }
      if (data) {
        loaded = true;
        activityTotal = Array.isArray(data.activities) ? data.activities.length : 0;
        try {
          const options = typeof random === 'function' ? { random } : {};
          if (redoScope !== undefined) {
            options.redoScope = redoScope;
          }
          const candidate = createQuizEngine(data, options);
          if (candidate.getState().status !== 'invalid') {
            engine = candidate;
          }
        } catch {
          engine = null;
        }
      }
    }

    let activityIndex = 0;
    // When the lesson file could not be read, keep any saved point untouched so
    // a retry on the next open can still continue where the child stopped.
    const point = loaded ? readResumePoint() : null;
    if (point) {
      const validIndex =
        Number.isSafeInteger(point.activityIndex) &&
        point.activityIndex >= 0 &&
        point.activityIndex <= activityTotal;
      const hasQuiz = point.quiz !== null && point.quiz !== undefined;
      let restored = false;
      if (hasQuiz && validIndex && point.activityIndex === activityTotal && engine) {
        try {
          restored =
            typeof engine.restoreState === 'function'
              ? engine.restoreState(point.quiz)
              : false;
        } catch {
          restored = false;
        }
      }
      if (!validIndex || (hasQuiz && !restored)) {
        writeResumePoint(null);
      } else {
        activityIndex = point.activityIndex;
        quizResumed = restored;
      }
    }

    return { screen, quizAvailable: engine !== null, activityIndex, quizResumed };
  }

  function quizAvailable() {
    return engine !== null;
  }

  function startQuiz() {
    if (!engine || screen !== 'lesson') {
      return false;
    }
    const state = engine.getState();
    if (state.status === 'invalid' || state.status === 'passed') {
      return false;
    }
    if (state.status === 'review') {
      return startAttempt();
    }
    screen = 'quiz';
    writeQuizResume();
    return true;
  }

  // Opens a quiz that a saved snapshot restored. A review snapshot opens the
  // review screen instead of starting the redo by itself.
  function resumeQuiz() {
    if (!engine || screen !== 'lesson') {
      return false;
    }
    const state = engine.getState();
    if (state.status === 'invalid' || state.status === 'passed') {
      return false;
    }
    if (state.status === 'review') {
      reward = null;
      screen = 'review';
      return true;
    }
    screen = 'quiz';
    return true;
  }

  function getQuestion() {
    if (screen !== 'quiz' || !engine) {
      return null;
    }
    return engine.getQuestion();
  }

  function answer(reference) {
    if (screen !== 'quiz' || !engine) {
      return { accepted: false, reason: 'not-active' };
    }
    const result = engine.answer(reference);
    if (result && result.allCorrect === true) {
      writeResumePoint(null);
      let saved = { starAwarded: false };
      if (ledger && selectedKey !== null) {
        try {
          saved = ledger.completeQuiz(selectedKey, result);
        } catch {
          saved = { starAwarded: false };
        }
      }
      if (saved && saved.starAwarded === true) {
        reward = {
          kind: 'quiz',
          star: 1,
          sticker: `sticker-${selectedKey}`,
          stickerPicture: typeof selected.picture === 'string' ? selected.picture : null,
          happyPicture: HAPPY_PICTURE,
        };
        screen = 'reward';
      } else {
        reward = null;
        screen = 'home';
      }
    } else if (result && result.review === true) {
      reward = null;
      screen = 'review';
      writeQuizResume();
      const phrase = speak(REDO_PHRASE);
      startReviewSpeech(phrase);
    } else if (result && result.accepted === true) {
      writeQuizResume();
    }
    return result;
  }

  function startReviewSpeech(phrase) {
    const token = ++reviewSpeechToken;
    const items = getReview();
    return Promise.resolve(phrase)
      .catch(() => {})
      .then(async () => {
        if (!Array.isArray(items)) {
          return;
        }
        for (const item of items) {
          if (token !== reviewSpeechToken || screen !== 'review') {
            return;
          }
          if (!item.speech) {
            continue;
          }
          try {
            await speak(item.speech);
          } catch {
          }
        }
      });
  }

  function getReview() {
    if (screen !== 'review' || !engine) {
      return null;
    }
    const review = engine.getReview();
    return Array.isArray(review) ? review.map(reviewModel) : null;
  }

  function getReviewPhrase() {
    return REDO_PHRASE;
  }

  function speakReview(id) {
    const review = getReview();
    if (!review) {
      return false;
    }
    const item = review.find((entry) => entry.id === id);
    if (!item || !item.speech) {
      return false;
    }
    reviewSpeechToken += 1;
    speak(item.speech);
    return true;
  }

  function startAttempt() {
    if (screen !== 'review' || !engine) {
      return false;
    }
    if (engine.redo() !== true) {
      return false;
    }
    reviewSpeechToken += 1;
    screen = 'quiz';
    reward = null;
    writeQuizResume();
    const phrase = speak(REDO_PHRASE);
    redoSpeech =
      phrase && typeof phrase.then === 'function' ? phrase : Promise.resolve();
    return true;
  }

  function whenRedoPhraseSettled() {
    return redoSpeech || Promise.resolve();
  }

  function canGift() {
    if (!ledger || reward !== null) {
      return false;
    }
    try {
      return ledger.balance() > 0;
    } catch {
      return false;
    }
  }

  function gift() {
    if (!ledger) {
      return { ok: false, reason: 'no-ledger' };
    }
    if (reward !== null) {
      return { ok: false, reason: 'busy' };
    }
    let result;
    try {
      result = ledger.spendStar();
    } catch {
      result = { ok: false, reason: 'save-failed' };
    }
    if (result && result.ok === true && result.item) {
      const item = { ...result.item };
      reward = {
        kind: 'gift',
        item,
        picture: itemPicture(item.id),
      };
      screen = 'reward';
      return { ok: true, item };
    }
    return result;
  }

  function getReward() {
    if (reward === null) {
      return null;
    }
    if (reward.kind === 'gift') {
      return { kind: 'gift', item: { ...reward.item }, picture: reward.picture };
    }
    return { ...reward };
  }

  function goHome() {
    const wasReview = screen === 'review';
    reviewSpeechToken += 1;
    if (wasReview && audio && typeof audio.cancel === 'function') {
      try {
        audio.cancel();
      } catch {
      }
    }
    screen = 'home';
    selected = null;
    selectedKey = null;
    engine = null;
    reward = null;
    return getHome();
  }

  function getState() {
    return {
      screen,
      lesson: selected,
      key: selectedKey,
      quizAvailable: engine !== null,
      question: getQuestion(),
      review: getReview(),
      reward: getReward(),
      canGift: canGift(),
    };
  }

  return {
    getHome,
    getState,
    openLesson,
    quizAvailable,
    startQuiz,
    resumeQuiz,
    getQuestion,
    answer,
    getReview,
    getReviewPhrase,
    speakReview,
    startAttempt,
    whenRedoPhraseSettled,
    canGift,
    gift,
    getReward,
    goHome,
    speak,
  };
}
