/**
 * Lesson quiz engine
 * ==================
 *
 * Pure state and logic for one lesson quiz. It never touches the DOM, storage,
 * sound, stars, files, or the network.
 *
 * createQuizEngine(lessonOrQuestions, { random = Math.random, redoScope } = {})
 *   Accepts a lesson with `quiz.questions`, an object with `questions`, or a
 *   question array. A missing, empty, or invalid question list creates an inert
 *   engine in the `invalid` state, which can never pass.
 *
 * REDO_SCOPE
 *   The single exported redo setting. Its default, provisional value is
 *   `'whole-quiz'`: a redo replays every original question. Passing
 *   `{ redoScope: 'wrong-only' }` redoes only the questions answered wrongly in
 *   the run that just finished. There is no other restart setting.
 *
 * getState()
 *   Returns a snapshot:
 *   {
 *     status: 'invalid' | 'ready' | 'active' | 'review' | 'passed',
 *     attempt: number | null,
 *     questionIndex: number | null,
 *     questionCount: number,
 *     canAnswer: boolean,
 *     finished: boolean,
 *     passed: boolean,
 *     redoScope: 'whole-quiz' | 'wrong-only'
 *   }
 *
 * getQuestion()
 *   Returns the current question in a form safe for the screen, or null when
 *   the quiz is invalid, in review, or passed. Choice questions carry `choices`
 *   (each `{ id, picture }` or `{ id, letter }`); ordering questions carry
 *   `tiles` (each `{ id, letter }` or `{ id, text }`). There is no `correct`
 *   flag and no expected ordering. `id`, `attempt`, `index`, and `count` are
 *   included so an answer can name its question and attempt.
 *
 *   Two fields of the lesson data are withheld because they give answers away:
 *   - `listen-pick-picture` and `match-word-picture` carry no question
 *     `picture` (it could equal a choice's picture). Their choices are the
 *     pictures. The other three types carry `picture`.
 *   - `order-letters` carries `word.audio` only in its enumerable form, never
 *     `word.text` (that text is the letters in the expected order). The text
 *     stays on the object as a non-enumerable field so the question can be
 *     spoken without being rendered.
 *   Picture choices likewise carry their own fully vowelled word as a
 *   non-enumerable `text`, for the tapped choice's speech only.
 *
 * answer({ questionId, attempt, choice })
 * answer({ questionId, attempt, order })
 *   For the three choice types, `choice` is a presented choice id. For
 *   `order-letters` and `order-words`, `order` is an array of presented tile
 *   ids or visible letters/words. Ordering is judged by the visible labels, so
 *   repeated identical letters are interchangeable. Answers that do not name
 *   the current question and current attempt are ignored.
 *
 *   The child answers every question in the run. A wrong answer never ends the
 *   run and the answer result never reports "wrong" while questions remain.
 *   After the last answer, a run with no mistakes ends `passed` and returns
 *   exactly `{ allCorrect: true }` once. A run with any mistake enters `review`
 *   and returns `{ accepted: true, allCorrect: false, review: true }`.
 *
 * getReview()
 *   Null until the last question of a run has been answered. In `review` it
 *   returns the mistaken questions of that run, each with its right answer
 *   (`answer: { letter }`, `answer: { picture }`, or `answer: { order }`).
 *   Nothing is revealed while questions remain.
 *
 * redo()
 *   Only accepted in `review`. Starts the next run from its question 0 and
 *   returns true. The questions keep their order; choices and ordering tiles
 *   are reshuffled. In `whole-quiz` mode every original question is replayed;
 *   in `wrong-only` mode only the run's mistaken questions are replayed. Redos
 *   are unlimited. A second `redo()` before an answer changes nothing.
 */

export const REDO_SCOPE = 'whole-quiz';

const REDO_SCOPES = Object.freeze([REDO_SCOPE, 'wrong-only']);

const QUESTION_TYPES = Object.freeze([
  'listen-pick-picture',
  'match-word-picture',
  'pick-letter-in-word',
  'order-letters',
  'order-words',
]);

const CHOICE_KINDS = Object.freeze({
  'listen-pick-picture': 'picture',
  'match-word-picture': 'picture',
  'pick-letter-in-word': 'letter',
});

const ARABIC_LETTER = /[\u0621-\u064a]/;

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isNonEmptyString(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function isArabicLetter(value) {
  return typeof value === 'string' && value.length === 1 && ARABIC_LETTER.test(value);
}

function readPicture(value) {
  return isNonEmptyString(value) ? value : null;
}

function isLetterCardPicture(value) {
  return typeof value === 'string' && value.startsWith('assets/lessons/');
}

function readPrompt(value) {
  if (!isPlainObject(value)) {
    return null;
  }
  if (value.kind !== 'letter' && value.kind !== 'word') {
    return null;
  }
  if (!isNonEmptyString(value.text) || !isNonEmptyString(value.audio)) {
    return null;
  }
  return { kind: value.kind, text: value.text, audio: value.audio };
}

function readWord(value) {
  if (!isPlainObject(value)) {
    return null;
  }
  if (!isNonEmptyString(value.text) || !isNonEmptyString(value.audio)) {
    return null;
  }
  return { text: value.text, audio: value.audio };
}

function readChoices(value, kind) {
  if (!Array.isArray(value) || value.length !== 3) {
    return null;
  }
  const choices = [];
  let correctCount = 0;
  for (const raw of value) {
    if (!isPlainObject(raw) || typeof raw.correct !== 'boolean') {
      return null;
    }
    if (raw.correct) {
      correctCount += 1;
    }
    if (kind === 'picture') {
      const picture = readPicture(raw.picture);
      if (!picture) {
        return null;
      }
      const text = isNonEmptyString(raw.text) ? raw.text : null;
      choices.push({
        correct: raw.correct,
        picture,
        ...(text !== null ? { text } : {}),
      });
    } else {
      if (!isArabicLetter(raw.letter)) {
        return null;
      }
      choices.push({ correct: raw.correct, letter: raw.letter });
    }
  }
  if (correctCount !== 1) {
    return null;
  }
  return choices;
}

function readLetters(value) {
  if (!Array.isArray(value) || value.length === 0) {
    return null;
  }
  const letters = [];
  for (const raw of value) {
    if (typeof raw !== 'string' || raw.length === 0) {
      return null;
    }
    letters.push(raw);
  }
  return letters;
}

function readWords(value) {
  if (!Array.isArray(value) || value.length < 2) {
    return null;
  }
  const words = [];
  for (const raw of value) {
    if (!isPlainObject(raw) || !isNonEmptyString(raw.text)) {
      return null;
    }
    if (raw.audio !== undefined && !isNonEmptyString(raw.audio)) {
      return null;
    }
    words.push(raw.audio === undefined ? { text: raw.text } : { text: raw.text, audio: raw.audio });
  }
  return words;
}

function normalizeQuestion(raw, seenIds) {
  if (!isPlainObject(raw) || !isNonEmptyString(raw.id) || !QUESTION_TYPES.includes(raw.type)) {
    return null;
  }
  const id = raw.id.trim();
  if (!id || seenIds.has(id)) {
    return null;
  }
  const picture = readPicture(raw.picture);
  if (!picture || isLetterCardPicture(picture)) {
    return null;
  }

  if (raw.type in CHOICE_KINDS) {
    const kind = CHOICE_KINDS[raw.type];
    const choices = readChoices(raw.choices, kind);
    if (!choices) {
      return null;
    }
    if (raw.type === 'listen-pick-picture') {
      const prompt = readPrompt(raw.prompt);
      if (!prompt) {
        return null;
      }
      return { id, type: raw.type, picture, prompt, choices };
    }
    const word = readWord(raw.word);
    if (!word) {
      return null;
    }
    return { id, type: raw.type, picture, word, choices };
  }

  if (raw.type === 'order-letters') {
    const word = readWord(raw.word);
    const letters = readLetters(raw.letters);
    if (!word || !letters) {
      return null;
    }
    return { id, type: raw.type, picture, word, letters };
  }

  const words = readWords(raw.words);
  if (!words) {
    return null;
  }
  return { id, type: raw.type, picture, words };
}

function normalizeQuestions(input) {
  let list = null;
  if (Array.isArray(input)) {
    list = input;
  } else if (isPlainObject(input) && isPlainObject(input.quiz) && Array.isArray(input.quiz.questions)) {
    list = input.quiz.questions;
  } else if (isPlainObject(input) && Array.isArray(input.questions)) {
    list = input.questions;
  }

  if (!list || list.length === 0) {
    return null;
  }
  const seenIds = new Set();
  const questions = [];
  for (const raw of list) {
    const question = normalizeQuestion(raw, seenIds);
    if (!question) {
      return null;
    }
    seenIds.add(question.id);
    questions.push(question);
  }
  return questions;
}

function sample(random) {
  try {
    const value = Number(random());
    if (!Number.isFinite(value)) {
      return 0;
    }
    return Math.min(0.9999999999999999, Math.max(0, value));
  } catch {
    return 0;
  }
}

function shuffle(items, random) {
  const result = items.slice();
  for (let index = result.length - 1; index > 0; index -= 1) {
    const target = Math.floor(sample(random) * (index + 1));
    const temporary = result[index];
    result[index] = result[target];
    result[target] = temporary;
  }
  return result;
}

function labelsOf(items) {
  return items.map((item) => (item.letter !== undefined ? item.letter : item.text));
}

function sameSequence(left, right) {
  if (left.length !== right.length) {
    return false;
  }
  for (let index = 0; index < left.length; index += 1) {
    if (left[index] !== right[index]) {
      return false;
    }
  }
  return true;
}

function hasAnotherOrder(labels) {
  for (let index = 1; index < labels.length; index += 1) {
    if (labels[index] !== labels[0]) {
      return true;
    }
  }
  return false;
}

function present(question, attempt, index, count, random) {
  const base = {
    id: question.id,
    type: question.type,
    attempt,
    index,
    count,
    picture: question.picture,
  };
  if (question.prompt) {
    base.prompt = { ...question.prompt };
  }
  if (question.word) {
    base.word = { ...question.word };
  }

  if (question.choices) {
    const shuffled = shuffle(question.choices, random);
    base.choices = shuffled.map((choice, position) => ({
      id: position,
      correct: choice.correct,
      ...(choice.letter !== undefined ? { letter: choice.letter } : { picture: choice.picture }),
      ...(choice.text !== undefined ? { text: choice.text } : {}),
    }));
    return base;
  }

  const expected =
    question.type === 'order-letters'
      ? question.letters.slice()
      : question.words.map((word) => word.text);
  const source =
    question.type === 'order-letters'
      ? question.letters.map((letter) => ({ letter }))
      : question.words.map((word) => ({ text: word.text }));

  let tiles = shuffle(source, random);
  if (sameSequence(labelsOf(tiles), expected) && hasAnotherOrder(expected)) {
    tiles = tiles.slice(1).concat(tiles[0]);
  }
  base.tiles = tiles.map((tile, position) => ({
    id: position,
    ...(tile.letter !== undefined ? { letter: tile.letter } : { text: tile.text }),
  }));
  base.expected = expected;
  return base;
}

function withHiddenText(target, text) {
  if (typeof text !== 'string') {
    return target;
  }
  Object.defineProperty(target, 'text', {
    value: text,
    enumerable: false,
    configurable: true,
    writable: false,
  });
  return target;
}

function publicQuestion(presentation) {
  const copy = {
    id: presentation.id,
    type: presentation.type,
    attempt: presentation.attempt,
    index: presentation.index,
    count: presentation.count,
  };
  if (CHOICE_KINDS[presentation.type] !== 'picture') {
    copy.picture = presentation.picture;
  }
  if (presentation.prompt) {
    copy.prompt = { ...presentation.prompt };
  }
  if (presentation.word) {
    copy.word =
      presentation.type === 'order-letters'
        ? withHiddenText({ audio: presentation.word.audio }, presentation.word.text)
        : { ...presentation.word };
  }
  if (presentation.choices) {
    copy.choices = presentation.choices.map((choice) => {
      const shown =
        choice.letter !== undefined
          ? { id: choice.id, letter: choice.letter }
          : { id: choice.id, picture: choice.picture };
      return withHiddenText(shown, choice.text);
    });
  }
  if (presentation.tiles) {
    copy.tiles = presentation.tiles.map((tile) =>
      tile.letter !== undefined
        ? { id: tile.id, letter: tile.letter }
        : { id: tile.id, text: tile.text },
    );
  }
  return copy;
}

function ignored(reason) {
  return { accepted: false, reason };
}

function evaluateChoice(presentation, choice) {
  if (!Array.isArray(presentation.choices)) {
    return null;
  }
  if (!Number.isInteger(choice) || choice < 0 || choice >= presentation.choices.length) {
    return null;
  }
  return presentation.choices[choice].correct ? 'correct' : 'wrong';
}

function resolveOrder(tiles, order) {
  if (!Array.isArray(order) || order.length !== tiles.length) {
    return null;
  }
  const used = new Set();
  const labels = [];
  for (const entry of order) {
    let index = -1;
    if (typeof entry === 'number' && Number.isInteger(entry)) {
      if (entry < 0 || entry >= tiles.length) {
        return null;
      }
      index = entry;
    } else if (typeof entry === 'string') {
      index = tiles.findIndex((tile, position) => !used.has(position) && tile.letter === entry);
      if (index === -1) {
        index = tiles.findIndex((tile, position) => !used.has(position) && tile.text === entry);
      }
      if (index === -1) {
        return null;
      }
    } else {
      return null;
    }
    if (used.has(index)) {
      return null;
    }
    used.add(index);
    const tile = tiles[index];
    labels.push(tile.letter !== undefined ? tile.letter : tile.text);
  }
  return labels;
}

function evaluateOrder(presentation, order) {
  if (!presentation.expected) {
    return null;
  }
  const labels = resolveOrder(presentation.tiles, order);
  if (!labels) {
    return null;
  }
  return sameSequence(labels, presentation.expected) ? 'correct' : 'wrong';
}

function correctAnswerOf(question) {
  if (question.choices) {
    const correct = question.choices.find((choice) => choice.correct);
    return correct.letter !== undefined
      ? { letter: correct.letter }
      : { picture: correct.picture };
  }
  if (question.type === 'order-letters') {
    return { order: question.letters.slice() };
  }
  return { order: question.words.map((word) => word.text) };
}

export function createQuizEngine(input, options = {}) {
  const opts = isPlainObject(options) ? options : {};
  const questions = normalizeQuestions(input);
  const randomFn = typeof opts.random === 'function' ? opts.random : Math.random;
  const redoScope = REDO_SCOPES.includes(opts.redoScope) ? opts.redoScope : REDO_SCOPE;
  let status = 'invalid';
  let attempt = 0;
  let index = 0;
  let runQuestions = [];
  let presentations = [];
  let verdicts = [];
  let review = null;

  function beginRun(source) {
    if (!Array.isArray(source) || source.length === 0) {
      return false;
    }
    const nextAttempt = attempt + 1;
    let nextPresentations;
    try {
      nextPresentations = source.map((question, position) =>
        present(question, nextAttempt, position, source.length, randomFn),
      );
    } catch {
      status = 'invalid';
      return false;
    }
    attempt = nextAttempt;
    runQuestions = source.slice();
    presentations = nextPresentations;
    verdicts = new Array(source.length).fill(false);
    index = 0;
    status = 'ready';
    review = null;
    return true;
  }

  function getState() {
    return {
      status,
      attempt: status === 'invalid' ? null : attempt,
      questionIndex: status === 'ready' || status === 'active' ? index : null,
      questionCount: runQuestions.length,
      canAnswer: status === 'ready' || status === 'active',
      finished: status === 'invalid' || status === 'review' || status === 'passed',
      passed: status === 'passed',
      redoScope,
    };
  }

  function getQuestion() {
    if (status !== 'ready' && status !== 'active') {
      return null;
    }
    const presentation = presentations[index];
    return presentation ? publicQuestion(presentation) : null;
  }

  function buildReview() {
    const items = [];
    runQuestions.forEach((question, position) => {
      if (verdicts[position]) {
        return;
      }
      const presentation = presentations[position];
      const item = {
        id: question.id,
        type: question.type,
        index: presentation.index,
        picture: question.picture,
        answer: correctAnswerOf(question),
      };
      if (question.prompt) {
        item.prompt = { ...question.prompt };
      }
      if (question.word) {
        item.word = { ...question.word };
      }
      items.push(item);
    });
    return items;
  }

  function getReview() {
    if (status !== 'review' || !review) {
      return null;
    }
    return review.map((item) => {
      const copy = {
        id: item.id,
        type: item.type,
        index: item.index,
        answer:
          item.answer.order !== undefined
            ? { order: item.answer.order.slice() }
            : { ...item.answer },
      };
      if (CHOICE_KINDS[item.type] !== 'picture') {
        copy.picture = item.picture;
      }
      if (item.prompt) {
        copy.prompt = { ...item.prompt };
      }
      if (item.word) {
        copy.word = { ...item.word };
      }
      return copy;
    });
  }

  function submit(questionId, answerAttempt, evaluate) {
    if (status !== 'ready' && status !== 'active') {
      return ignored('not-active');
    }
    const presentation = presentations[index];
    if (!presentation) {
      return ignored('not-active');
    }
    if (typeof questionId !== 'string' || questionId !== presentation.id) {
      return ignored('wrong-question');
    }
    if (answerAttempt !== attempt) {
      return ignored('wrong-attempt');
    }
    const verdict = evaluate(presentation);
    if (verdict === null) {
      return ignored('bad-answer');
    }
    verdicts[index] = verdict === 'correct';
    const isLast = index >= runQuestions.length - 1;
    if (!isLast) {
      index += 1;
      status = 'active';
      return { accepted: true, questionIndex: index };
    }
    const allCorrect = verdicts.every(Boolean);
    if (allCorrect) {
      status = 'passed';
      review = null;
      return { allCorrect: true };
    }
    status = 'review';
    review = buildReview();
    return { accepted: true, allCorrect: false, review: true };
  }

  function answer(ref) {
    if (!isPlainObject(ref)) {
      return ignored('bad-reference');
    }
    return submit(ref.questionId, ref.attempt, (presentation) =>
      presentation.expected ? evaluateOrder(presentation, ref.order) : evaluateChoice(presentation, ref.choice),
    );
  }

  function redo() {
    if (status !== 'review') {
      return false;
    }
    const source =
      redoScope === 'wrong-only'
        ? runQuestions.filter((question, position) => !verdicts[position])
        : questions;
    if (!source || source.length === 0) {
      return false;
    }
    return beginRun(source);
  }

  // A JSON-safe snapshot of a run that is not finished. It names questions by
  // id, so it is refused when the lesson file no longer has those questions.
  function exportState() {
    if (status !== 'ready' && status !== 'active' && status !== 'review') {
      return null;
    }
    return {
      status,
      attempt,
      index,
      questionIds: runQuestions.map((question) => question.id),
      verdicts: verdicts.slice(),
    };
  }

  function restoreState(value) {
    if (!isPlainObject(value)) {
      return false;
    }
    const savedStatus = value.status;
    if (savedStatus !== 'ready' && savedStatus !== 'active' && savedStatus !== 'review') {
      return false;
    }
    if (!Number.isSafeInteger(value.attempt) || value.attempt < 1) {
      return false;
    }
    if (!Number.isSafeInteger(value.index)) {
      return false;
    }
    if (!Array.isArray(value.questionIds) || value.questionIds.length === 0) {
      return false;
    }
    if (
      !Array.isArray(value.verdicts) ||
      value.verdicts.length !== value.questionIds.length ||
      !value.verdicts.every((verdict) => typeof verdict === 'boolean')
    ) {
      return false;
    }
    if (!questions) {
      return false;
    }
    // A snapshot must name the whole quiz in its current order. A shorter list
    // that merely uses real ids would let a corrupt value finish the lesson
    // after skipping questions the child never saw.
    if (
      value.questionIds.length !== questions.length ||
      questions.some((question, position) => value.questionIds[position] !== question.id)
    ) {
      return false;
    }
    const byId = new Map(questions.map((question) => [question.id, question]));
    const seen = new Set();
    const restoredQuestions = [];
    for (const id of value.questionIds) {
      if (typeof id !== 'string' || seen.has(id) || !byId.has(id)) {
        return false;
      }
      seen.add(id);
      restoredQuestions.push(byId.get(id));
    }
    if (value.index < 0 || value.index >= restoredQuestions.length) {
      return false;
    }
    if (savedStatus === 'ready' && (value.index !== 0 || value.verdicts.some(Boolean))) {
      return false;
    }
    // In an unfinished run, every question from `index` on is still unanswered.
    if (savedStatus === 'active' && value.verdicts.slice(value.index).some(Boolean)) {
      return false;
    }
    // A review only exists after at least one wrong answer; an all-correct
    // review snapshot would show nothing and its redo could never start.
    if (savedStatus === 'review' && value.verdicts.every(Boolean)) {
      return false;
    }
    if (savedStatus === 'review' && value.index !== restoredQuestions.length - 1) {
      return false;
    }
    let restoredPresentations;
    try {
      restoredPresentations = restoredQuestions.map((question, position) =>
        present(question, value.attempt, position, restoredQuestions.length, randomFn),
      );
    } catch {
      return false;
    }
    runQuestions = restoredQuestions;
    presentations = restoredPresentations;
    verdicts = value.verdicts.slice();
    attempt = value.attempt;
    index = value.index;
    status = savedStatus;
    review = savedStatus === 'review' ? buildReview() : null;
    return true;
  }

  if (questions) {
    beginRun(questions);
  }

  return { getState, getQuestion, getReview, answer, redo, exportState, restoreState };
}
