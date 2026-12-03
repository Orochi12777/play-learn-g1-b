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
} = {}) {
  let screen = 'home';
  let selected = null;
  let selectedKey = null;
  let engine = null;
  let reward = null;
  let redoSpeech = null;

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
      return { screen, quizAvailable: false };
    }
    selected = lesson;
    selectedKey = keyOf(lesson);
    engine = null;
    reward = null;
    screen = 'lesson';

    const loader =
      typeof loadLesson === 'function'
        ? loadLesson
        : (value) => loadLessonData(value, { taughtLetters });

    if (selectedKey !== null) {
      let data = null;
      try {
        data = await loader(lesson);
      } catch {
        data = null;
      }
      if (selected !== lesson || screen !== 'lesson') {
        return { screen, quizAvailable: false };
      }
      if (data) {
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

    if (typeof lesson.sound === 'string' && lesson.sound.trim()) {
      speak(lesson.sound);
    }
    return { screen, quizAvailable: engine !== null };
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
      speak(REDO_PHRASE);
    }
    return result;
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
    screen = 'quiz';
    reward = null;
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
