import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createQuizEngine, REDO_SCOPE } from '../../docs/engine/quiz-engine.js';
import { createProgressStore } from '../../docs/engine/progress-store.js';
import { createRewardLedger } from '../../docs/engine/reward-ledger.js';
import { lessonKey } from '../../docs/engine/lesson-key.js';

const here = dirname(fileURLToPath(import.meta.url));
const fixture = JSON.parse(
  readFileSync(resolve(here, '../fixtures/lesson-meem.json'), 'utf8'),
);
const fixtureQuestions = fixture.quiz.questions;
const fixtureKey = lessonKey('ar1', 'u1-meem');

function lessonWith(questions) {
  return { quiz: { questions } };
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function answerFor(shown, source, correct = true) {
  if (shown.choices) {
    const wanted = source.choices.find((choice) => choice.correct === correct);
    assert.ok(wanted, `source ${source.id} has no ${correct ? 'correct' : 'wrong'} choice`);
    const index = shown.choices.findIndex((choice) =>
      wanted.letter !== undefined
        ? choice.letter === wanted.letter
        : choice.picture === wanted.picture,
    );
    assert.notEqual(index, -1, `choice for ${source.id} was not presented`);
    return { questionId: shown.id, attempt: shown.attempt, choice: index };
  }
  const labels = source.letters
    ? source.letters.slice()
    : source.words.map((word) => word.text);
  let order = labels;
  if (!correct) {
    order = labels.slice().reverse();
    if (JSON.stringify(order) === JSON.stringify(labels)) {
      order = labels.slice(1).concat(labels[0]);
    }
  }
  return { questionId: shown.id, attempt: shown.attempt, order };
}

function playRun(engine, questions, wrongIds = new Set()) {
  const results = [];
  let guard = 0;
  while (engine.getState().canAnswer) {
    const shown = engine.getQuestion();
    assert.ok(shown, 'an active run must have a question');
    const source = questions.find((question) => question.id === shown.id);
    assert.ok(source, `unknown presented question ${shown.id}`);
    results.push(engine.answer(answerFor(shown, source, !wrongIds.has(shown.id))));
    guard += 1;
    assert.ok(guard <= questions.length + 1, 'the run did not end');
  }
  return results;
}

function makeStorage() {
  const data = new Map();
  return {
    getItem(key) {
      return data.has(key) ? data.get(key) : null;
    },
    setItem(key, value) {
      data.set(key, String(value));
    },
    removeItem(key) {
      data.delete(key);
    },
  };
}

function makeLedger() {
  const store = createProgressStore({ storage: makeStorage() });
  const ledger = createRewardLedger({ store, items: [] });
  return { store, ledger };
}

function choiceQuestion(overrides = {}) {
  return {
    id: 'q-one',
    type: 'listen-pick-picture',
    picture: 'assets/icon.svg',
    prompt: { kind: 'letter', text: 'مَ', audio: 'letters/meem-fatha' },
    choices: [
      { picture: 'assets/lessons/u1-meem.svg', correct: true },
      { picture: 'assets/home.svg', correct: false },
      { picture: 'assets/start.svg', correct: false },
    ],
    ...overrides,
  };
}

function orderLettersQuestion(letters = ['م', 'ا', 'م', 'ا'], overrides = {}) {
  return {
    id: 'q-order-letters',
    type: 'order-letters',
    picture: 'assets/home.svg',
    word: { text: 'مَامَا', audio: 'words/maama' },
    letters,
    ...overrides,
  };
}

function orderWordsQuestion(overrides = {}) {
  return {
    id: 'q-order-words',
    type: 'order-words',
    picture: 'assets/start.svg',
    words: [{ text: 'مَامَا' }, { text: 'مُومُو' }],
    ...overrides,
  };
}

test('a valid lesson starts ready at question zero of the first attempt', () => {
  const engine = createQuizEngine(fixture);
  assert.deepEqual(engine.getState(), {
    status: 'ready',
    attempt: 1,
    questionIndex: 0,
    questionCount: 5,
    canAnswer: true,
    finished: false,
    passed: false,
    redoScope: 'whole-quiz',
  });
  const shown = engine.getQuestion();
  assert.equal(shown.id, 'fixture-q-listen');
  assert.equal(shown.index, 0);
  assert.equal(shown.count, 5);
  assert.equal(shown.attempt, 1);
});

test('all five question types can be answered correctly in one attempt', () => {
  const engine = createQuizEngine(fixture);
  const results = playRun(engine, fixtureQuestions);

  assert.equal(results.length, 5);
  for (const result of results.slice(0, -1)) {
    assert.deepEqual(result, { accepted: true, questionIndex: results.indexOf(result) + 1 });
  }
  assert.deepEqual(results.at(-1), { allCorrect: true });
  assert.equal(engine.getState().status, 'passed');
  assert.equal(engine.getQuestion(), null);
  assert.equal(engine.getReview(), null);
});

test('the passed result is exactly { allCorrect: true } and is given once', () => {
  const engine = createQuizEngine(fixture);
  playRun(engine, fixtureQuestions);
  const passed = engine.getState();
  const finalQuestion = fixtureQuestions.at(-1);

  assert.deepEqual(engine.answer({
    questionId: finalQuestion.id,
    attempt: passed.attempt,
    order: finalQuestion.words.map((word) => word.text),
  }), { accepted: false, reason: 'not-active' });
  assert.equal(engine.redo(), false);
  assert.deepEqual(engine.getState(), passed);
  assert.equal(engine.getQuestion(), null);
  assert.equal(engine.getReview(), null);
});

test('a wrong answer does not end the run and every question is still answered', () => {
  const engine = createQuizEngine(fixture);
  const first = engine.getQuestion();
  assert.deepEqual(engine.answer(answerFor(first, fixtureQuestions[0], false)), {
    accepted: true,
    questionIndex: 1,
  });
  assert.equal(engine.getState().status, 'active');
  assert.equal(engine.getState().canAnswer, true);
  assert.equal(engine.getReview(), null);

  const remaining = playRun(engine, fixtureQuestions);
  assert.equal(remaining.length, 4);
  assert.equal(engine.getState().status, 'review');
  assert.equal(engine.getState().passed, false);
  assert.deepEqual(engine.getReview().map((item) => item.id), [fixtureQuestions[0].id]);
});

test('mistakes are shown only after the last question', () => {
  const engine = createQuizEngine(fixture);
  const wrongId = fixtureQuestions[0].id;

  for (let position = 0; position < fixtureQuestions.length; position += 1) {
    assert.equal(engine.getReview(), null, `review appeared before question ${position}`);
    const shown = engine.getQuestion();
    const source = fixtureQuestions.find((question) => question.id === shown.id);
    const result = engine.answer(answerFor(shown, source, shown.id !== wrongId));
    if (position < fixtureQuestions.length - 1) {
      assert.equal(result.accepted, true);
      assert.equal(Object.hasOwn(result, 'correct'), false);
      assert.equal(Object.hasOwn(result, 'wrong'), false);
      assert.equal(JSON.stringify(result).includes('wrong'), false);
      assert.equal(engine.getReview(), null);
    }
  }

  const review = engine.getReview();
  assert.ok(Array.isArray(review));
  assert.deepEqual(review.map((item) => item.id), [wrongId]);
});

test('the review gives the right answer for every mistaken question', () => {
  const engine = createQuizEngine(fixture);
  const wrongIds = new Set([fixtureQuestions[2].id, fixtureQuestions[4].id]);
  playRun(engine, fixtureQuestions, wrongIds);

  const review = engine.getReview();
  assert.equal(review.length, 2);

  const pickLetter = review.find((item) => item.id === fixtureQuestions[2].id);
  assert.equal(pickLetter.type, 'pick-letter-in-word');
  assert.equal(pickLetter.picture, fixtureQuestions[2].picture);
  assert.deepEqual(pickLetter.answer, { letter: 'م' });

  const orderWords = review.find((item) => item.id === fixtureQuestions[4].id);
  assert.equal(orderWords.type, 'order-words');
  assert.equal(orderWords.picture, fixtureQuestions[4].picture);
  assert.deepEqual(orderWords.answer, { order: ['مَامَا', 'مُومُو'] });
});

test('the quiz passes on the answer to the last question and not before', () => {
  const engine = createQuizEngine(fixture);
  fixtureQuestions.forEach((source, position) => {
    assert.equal(engine.getState().questionIndex, position);
    assert.equal(engine.getReview(), null);
    const result = engine.answer(answerFor(engine.getQuestion(), source, true));
    const isLast = position === fixtureQuestions.length - 1;
    assert.equal(result.allCorrect === true, isLast);
    assert.equal(engine.getState().passed, isLast);
  });
});

test('REDO_SCOPE is the one redo setting and it defaults to whole-quiz', () => {
  assert.equal(REDO_SCOPE, 'whole-quiz');
  const defaultEngine = createQuizEngine(fixture);
  assert.equal(defaultEngine.getState().redoScope, 'whole-quiz');
  assert.equal(typeof defaultEngine.startAttempt, 'undefined');
  assert.equal(
    createQuizEngine(fixture, { redoScope: 'wrong-only' }).getState().redoScope,
    'wrong-only',
  );
  assert.equal(
    createQuizEngine(fixture, { redoScope: 'everything' }).getState().redoScope,
    'whole-quiz',
  );
});

test('whole-quiz redo keeps question order and includes every question', () => {
  const engine = createQuizEngine(fixture);
  const wrongIds = new Set([fixtureQuestions[1].id, fixtureQuestions[3].id]);
  playRun(engine, fixtureQuestions, wrongIds);
  assert.deepEqual(
    engine.getReview().map((item) => item.id),
    [fixtureQuestions[1].id, fixtureQuestions[3].id],
  );

  assert.equal(engine.redo(), true);
  assert.equal(engine.getState().attempt, 2);
  assert.equal(engine.getState().questionCount, 5);

  const ids = [];
  for (let position = 0; position < fixtureQuestions.length; position += 1) {
    const shown = engine.getQuestion();
    ids.push(shown.id);
    assert.equal(shown.count, 5);
    const source = fixtureQuestions.find((question) => question.id === shown.id);
    engine.answer(answerFor(shown, source, true));
  }
  assert.deepEqual(ids, fixtureQuestions.map((question) => question.id));
  assert.equal(engine.getState().status, 'passed');
});

test('wrong-only redo contains only the mistaken questions in their original order', () => {
  const engine = createQuizEngine(fixture, { redoScope: 'wrong-only' });
  const expectedIds = [fixtureQuestions[1].id, fixtureQuestions[3].id];
  playRun(engine, fixtureQuestions, new Set(expectedIds));
  assert.deepEqual(engine.getReview().map((item) => item.id), expectedIds);

  assert.equal(engine.redo(), true);
  assert.equal(engine.getState().attempt, 2);
  assert.equal(engine.getState().questionCount, 2);

  const ids = [];
  for (let position = 0; position < expectedIds.length; position += 1) {
    const shown = engine.getQuestion();
    ids.push(shown.id);
    const source = fixtureQuestions.find((question) => question.id === shown.id);
    engine.answer(answerFor(shown, source, true));
  }
  assert.deepEqual(ids, expectedIds);
  assert.equal(engine.getState().status, 'passed');
});

test('a wrong-only redo narrows again to the mistakes of that redo', () => {
  const engine = createQuizEngine(fixture, { redoScope: 'wrong-only' });
  playRun(engine, fixtureQuestions, new Set([fixtureQuestions[1].id, fixtureQuestions[3].id]));
  engine.redo();

  const stillWrong = new Set([fixtureQuestions[3].id]);
  playRun(engine, fixtureQuestions, stillWrong);
  assert.deepEqual(engine.getReview().map((item) => item.id), [fixtureQuestions[3].id]);

  assert.equal(engine.redo(), true);
  assert.equal(engine.getState().questionCount, 1);
  assert.equal(engine.getQuestion().id, fixtureQuestions[3].id);
});

test('a redo reshuffles choices and ordering tiles', () => {
  let value = 0.5;
  let calls = 0;
  const random = () => {
    calls += 1;
    return value;
  };
  const questions = [choiceQuestion(), orderLettersQuestion(['م', 'ا', 'ل'])];
  const engine = createQuizEngine(lessonWith(questions), { random });

  const firstChoice = engine.getQuestion().choices.map((choice) => choice.picture);
  engine.answer(answerFor(engine.getQuestion(), questions[0], false));
  const firstTiles = engine.getQuestion().tiles.map((tile) => tile.letter);
  engine.answer(answerFor(engine.getQuestion(), questions[1], true));
  const callsAfterFirst = calls;
  assert.ok(callsAfterFirst > 0);

  value = 0.9999999999999999;
  assert.equal(engine.redo(), true);
  const secondChoice = engine.getQuestion().choices.map((choice) => choice.picture);
  engine.answer(answerFor(engine.getQuestion(), questions[0], true));
  const secondTiles = engine.getQuestion().tiles.map((tile) => tile.letter);

  assert.ok(calls > callsAfterFirst, 'a redo must call the random function again');
  assert.notDeepEqual(secondChoice, firstChoice);
  assert.notDeepEqual(secondTiles, firstTiles);
});

test('empty, missing, and structurally invalid question lists are inert', () => {
  const invalidInputs = [
    undefined,
    null,
    [],
    {},
    { quiz: { questions: [] } },
    { quiz: { questions: 'nope' } },
    lessonWith([null]),
    lessonWith([choiceQuestion({ type: 'spell-word' })]),
    lessonWith([choiceQuestion({ id: '' })]),
    lessonWith([choiceQuestion({ id: 'same' }), choiceQuestion({ id: 'same' })]),
    lessonWith([choiceQuestion({ choices: undefined })]),
    lessonWith([choiceQuestion({ picture: undefined })]),
    lessonWith([
      choiceQuestion({
        choices: [
          { picture: 'assets/lessons/u1-meem.svg', correct: true },
          { picture: 'assets/home.svg', correct: true },
          { picture: 'assets/start.svg', correct: false },
        ],
      }),
    ]),
    lessonWith([orderLettersQuestion([])]),
    lessonWith([orderWordsQuestion({ words: [{ text: 'مَامَا' }] })]),
  ];

  for (const input of invalidInputs) {
    const engine = createQuizEngine(input);
    assert.equal(engine.getState().status, 'invalid');
    assert.equal(engine.getState().attempt, null);
    assert.equal(engine.getQuestion(), null);
    assert.equal(engine.getReview(), null);
    assert.equal(engine.redo(), false);
    const result = engine.answer({ questionId: 'q-one', attempt: 1, choice: 0 });
    assert.notEqual(result.allCorrect, true);
    assert.equal(result.accepted, false);
  }
});

test('malformed or unidentified answers are ignored, not counted', () => {
  const engine = createQuizEngine(lessonWith([choiceQuestion()]));
  const shown = engine.getQuestion();
  const good = answerFor(shown, choiceQuestion(), true);
  const state = engine.getState();

  for (const bad of [
    null,
    {},
    { ...good, questionId: 'other' },
    { ...good, attempt: 999 },
    { ...good, choice: -1 },
    { ...good, choice: 3 },
    { ...good, choice: '0' },
    { ...good, choice: undefined },
    { ...good, choice: undefined, order: [0, 1, 2] },
  ]) {
    const result = engine.answer(bad);
    assert.notEqual(result.allCorrect, true);
    assert.equal(result.accepted, false);
    assert.deepEqual(engine.getState(), state);
  }
});

test('choices are shuffled on every run through the injected random function', () => {
  let value = 0;
  let calls = 0;
  const random = () => {
    calls += 1;
    return value;
  };
  const question = choiceQuestion();
  const engine = createQuizEngine(lessonWith([question]), { random });
  const first = engine.getQuestion().choices.map((choice) => choice.picture);
  const callsAfterFirst = calls;
  assert.ok(callsAfterFirst > 0, 'the first run must use the random function');

  assert.equal(engine.answer(answerFor(engine.getQuestion(), question, false)).review, true);
  value = 0.9999999999999999;
  assert.equal(engine.redo(), true);
  const second = engine.getQuestion().choices.map((choice) => choice.picture);

  assert.ok(calls > callsAfterFirst, 'a redo must shuffle again');
  assert.notDeepEqual(second, first);
});

test('ordering tiles are shuffled on every run through the injected random function', () => {
  let value = 0.9999999999999999;
  let calls = 0;
  const random = () => {
    calls += 1;
    return value;
  };
  const letters = ['م', 'ا', 'ل'];
  const question = orderLettersQuestion(letters, { id: 'q-order-shuffle' });
  const engine = createQuizEngine(lessonWith([question]), { random });

  const first = engine.getQuestion().tiles.map((tile) => tile.letter);
  const callsAfterFirst = calls;
  assert.ok(callsAfterFirst > 0, 'the first run must use the random function');

  assert.equal(engine.answer(answerFor(engine.getQuestion(), question, false)).review, true);
  value = 0.5;
  assert.equal(engine.redo(), true);
  const second = engine.getQuestion().tiles.map((tile) => tile.letter);

  assert.ok(calls > callsAfterFirst, 'a redo must shuffle again');
  assert.notDeepEqual(second, first);
});

test('an ordering question is not handed out already in the correct order when another exists', () => {
  const letters = ['م', 'ا', 'م', 'ا'];
  const words = orderWordsQuestion();
  const engine = createQuizEngine(
    lessonWith([orderLettersQuestion(letters), words]),
    { random: () => 0.9999999999999999 },
  );

  const shownLetters = engine.getQuestion();
  assert.notDeepEqual(
    shownLetters.tiles.map((tile) => tile.letter),
    letters,
  );

  assert.equal(engine.answer(answerFor(shownLetters, orderLettersQuestion(letters), true)).accepted, true);
  const shownWords = engine.getQuestion();
  assert.notDeepEqual(
    shownWords.tiles.map((tile) => tile.text),
    words.words.map((word) => word.text),
  );
});

test('an ordering question with only identical letters may keep its one order', () => {
  const letters = ['م', 'م', 'م'];
  const question = orderLettersQuestion(letters, { id: 'q-all-meem' });
  const engine = createQuizEngine(lessonWith([question]), {
    random: () => 0.9999999999999999,
  });

  const shown = engine.getQuestion();
  assert.deepEqual(
    shown.tiles.map((tile) => tile.letter),
    letters,
  );
  assert.deepEqual(engine.answer({
    questionId: shown.id,
    attempt: shown.attempt,
    order: letters,
  }), { allCorrect: true });
});

test('ordering is judged by the visible letters, not by tile identity', () => {
  const letters = ['م', 'ا', 'م', 'ا'];
  const question = orderLettersQuestion(letters);
  const engine = createQuizEngine(lessonWith([question]), {
    random: () => 0.2,
  });
  const shown = engine.getQuestion();
  assert.notDeepEqual(
    shown.tiles.map((tile) => tile.letter),
    letters,
  );

  const used = new Set();
  const order = letters.map((letter) => {
    const tile = shown.tiles.find((entry) => entry.letter === letter && !used.has(entry.id));
    used.add(tile.id);
    return tile.id;
  });
  assert.notDeepEqual(order, [0, 1, 2, 3]);
  assert.deepEqual(engine.answer({
    questionId: shown.id,
    attempt: shown.attempt,
    order,
  }), { allCorrect: true });
});

test('ordering answers may name visible letters or words directly', () => {
  const letters = ['م', 'ا', 'م', 'ا'];
  const words = orderWordsQuestion();
  const engine = createQuizEngine(
    lessonWith([orderLettersQuestion(letters), words]),
    { random: () => 0.2 },
  );

  const first = engine.getQuestion();
  assert.equal(
    engine.answer({
      questionId: first.id,
      attempt: first.attempt,
      order: letters,
    }).accepted,
    true,
  );

  const second = engine.getQuestion();
  assert.deepEqual(engine.answer({
    questionId: second.id,
    attempt: second.attempt,
    order: words.words.map((word) => word.text),
  }), { allCorrect: true });
});

test('the presentation never contains the correct flag or the expected order', () => {
  const engine = createQuizEngine(fixture);
  for (const source of fixtureQuestions) {
    const shown = engine.getQuestion();
    const serialized = JSON.stringify(shown);
    assert.doesNotMatch(serialized, /"correct"/);
    assert.doesNotMatch(serialized, /"expected"/);
    assert.equal(Object.hasOwn(shown, 'expected'), false);

    if (shown.choices) {
      for (const choice of shown.choices) {
        const keys = Object.keys(choice).sort();
        assert.deepEqual(keys, source.type === 'pick-letter-in-word'
          ? ['id', 'letter']
          : ['id', 'picture']);
      }
    } else {
      assert.ok(Array.isArray(shown.tiles));
      for (const tile of shown.tiles) {
        assert.equal(Object.hasOwn(tile, 'correct'), false);
      }
      assert.equal(Object.hasOwn(shown, 'letters'), false);
      assert.equal(Object.hasOwn(shown, 'words'), false);
    }
    const result = engine.answer(answerFor(shown, source, true));
    assert.ok(result.allCorrect === true || result.accepted === true);
  }
});

test('an order-letters presentation does not spell out the word', () => {
  const source = fixtureQuestions.find((question) => question.type === 'order-letters');
  assert.equal(source.word.text.replace(/[ً-ْ]/g, ''), source.letters.join(''));

  for (const value of [0, 0.2, 0.5, 0.9999999999999999]) {
    const engine = createQuizEngine(lessonWith([source]), { random: () => value });
    const shown = engine.getQuestion();
    assert.deepEqual(shown.word, { audio: source.word.audio });
    assert.equal(JSON.stringify(shown).includes(source.word.text), false);
  }
});

test('every question reaches the screen with its picture and picture choices send none', () => {
  const engine = createQuizEngine(fixture);
  for (const source of fixtureQuestions) {
    const shown = engine.getQuestion();
    if (source.type === 'listen-pick-picture' || source.type === 'match-word-picture') {
      assert.equal(Object.hasOwn(shown, 'picture'), false, source.type);
      assert.equal(shown.choices.filter((choice) => choice.picture).length, 3, source.type);
    } else {
      assert.equal(shown.picture, source.picture, source.type);
      assert.equal(source.picture.startsWith('assets/lessons/'), false, source.type);
    }
    engine.answer(answerFor(shown, source, true));
  }
  assert.equal(engine.getState().passed, true);
});

test('a picture-choice screen does not send a question picture equal to a choice', () => {
  const source = choiceQuestion({ picture: 'assets/home.svg' });
  const engine = createQuizEngine(lessonWith([source]));
  const shown = engine.getQuestion();

  assert.equal(Object.hasOwn(shown, 'picture'), false);
  const { choices, ...outsideChoices } = shown;
  assert.equal(choices.length, 3);
  assert.equal(JSON.stringify(outsideChoices).includes('assets/home.svg'), false);
});

test('a picture-choice review never sends the question picture, even when it equals a choice', () => {
  const choices = [
    { picture: 'assets/lessons/u1-meem.svg', correct: true },
    { picture: 'assets/home.svg', correct: false },
    { picture: 'assets/start.svg', correct: false },
  ];
  const cases = [
    choiceQuestion({ id: 'q-listen-review', picture: 'assets/home.svg', choices }),
    {
      id: 'q-match-review',
      type: 'match-word-picture',
      picture: 'assets/home.svg',
      word: { text: 'مَامَا', audio: 'fixture/words/maama' },
      choices,
    },
  ];

  for (const source of cases) {
    const engine = createQuizEngine(lessonWith([source]));
    const shown = engine.getQuestion();
    engine.answer(answerFor(shown, source, false));
    assert.equal(engine.getState().status, 'review');
    const [item] = engine.getReview();
    assert.equal(item.type, source.type);
    assert.equal(Object.hasOwn(item, 'picture'), false, source.type);
    const { answer, ...outsideAnswer } = item;
    assert.equal(JSON.stringify(outsideAnswer).includes(source.picture), false, source.type);
    assert.deepEqual(answer, { picture: 'assets/lessons/u1-meem.svg' });
  }
});

test('the three documented input forms all produce the same playable quiz', () => {
  const questions = clone(fixtureQuestions);
  const forms = [
    { quiz: { questions } },
    { questions },
    questions,
  ];
  for (const input of forms) {
    const engine = createQuizEngine(input);
    assert.equal(engine.getState().status, 'ready');
    const results = playRun(engine, questions);
    assert.deepEqual(results.at(-1), { allCorrect: true });
  }
});

test('leaving mid-quiz keeps nothing; the next engine starts a fresh quiz at question 1', () => {
  const engine = createQuizEngine(fixture);
  const first = engine.getQuestion();
  engine.answer(answerFor(first, fixtureQuestions[0], true));
  assert.equal(engine.getState().questionIndex, 1);

  const fresh = createQuizEngine(fixture);
  const state = fresh.getState();
  assert.equal(state.status, 'ready');
  assert.equal(state.attempt, 1);
  assert.equal(state.questionIndex, 0);
  assert.equal(fresh.getQuestion().id, fixtureQuestions[0].id);
  assert.equal(fresh.getReview(), null);
});

test('reloading mid-quiz keeps nothing; the next engine starts a fresh quiz at question 1', () => {
  const engine = createQuizEngine(fixture);
  engine.answer(answerFor(engine.getQuestion(), fixtureQuestions[0], true));
  engine.answer(answerFor(engine.getQuestion(), fixtureQuestions[1], true));
  assert.equal(engine.getState().questionIndex, 2);

  const fresh = createQuizEngine(fixture);
  assert.equal(fresh.getState().attempt, 1);
  assert.equal(fresh.getState().questionIndex, 0);
  assert.equal(fresh.getQuestion().id, fixtureQuestions[0].id);
});

test('leaving or reloading on review or before redo keeps nothing; a new engine starts at question 1', () => {
  const engine = createQuizEngine(fixture);
  playRun(engine, fixtureQuestions, new Set([fixtureQuestions[1].id]));
  assert.equal(engine.getState().status, 'review');
  assert.ok(engine.getReview().length > 0);

  const fresh = createQuizEngine(fixture);
  assert.equal(fresh.getState().status, 'ready');
  assert.equal(fresh.getState().attempt, 1);
  assert.equal(fresh.getState().questionIndex, 0);
  assert.equal(fresh.getReview(), null);
  assert.equal(fresh.getQuestion().id, fixtureQuestions[0].id);
});

test('replaying a finished lesson reports the pass again but the ledger awards no second star', () => {
  const { store, ledger } = makeLedger();
  const firstEngine = createQuizEngine(fixture);
  const firstResults = playRun(firstEngine, fixtureQuestions);
  assert.equal(firstEngine.getState().passed, true);
  assert.deepEqual(ledger.completeQuiz(fixtureKey, firstResults.at(-1)), { starAwarded: true });

  const replay = createQuizEngine(fixture);
  const replayResults = playRun(replay, fixtureQuestions);
  assert.deepEqual(replayResults.at(-1), { allCorrect: true });
  assert.equal(replay.getState().passed, true);
  assert.deepEqual(ledger.completeQuiz(fixtureKey, replayResults.at(-1)), { starAwarded: false });

  const state = store.getState();
  assert.equal(ledger.balance(), 1);
  assert.deepEqual(state.completedLessons, [fixtureKey]);
  assert.deepEqual(state.stickers, [`sticker-${fixtureKey}`]);
});

test('a double tap on the last answer is counted once', () => {
  const reviewEngine = createQuizEngine(fixture);
  for (const source of fixtureQuestions.slice(0, -1)) {
    const shown = reviewEngine.getQuestion();
    reviewEngine.answer(answerFor(shown, source, true));
  }
  const lastShown = reviewEngine.getQuestion();
  const lastSource = fixtureQuestions.at(-1);
  const wrongLast = answerFor(lastShown, lastSource, false);
  assert.deepEqual(reviewEngine.answer(wrongLast), {
    accepted: true,
    allCorrect: false,
    review: true,
  });
  const reviewState = reviewEngine.getState();
  const review = reviewEngine.getReview();
  assert.equal(review.length, 1);
  assert.deepEqual(reviewEngine.answer(wrongLast), { accepted: false, reason: 'not-active' });
  assert.deepEqual(reviewEngine.getState(), reviewState);
  assert.deepEqual(reviewEngine.getReview(), review);

  const passEngine = createQuizEngine(fixture);
  for (const source of fixtureQuestions.slice(0, -1)) {
    const shown = passEngine.getQuestion();
    passEngine.answer(answerFor(shown, source, true));
  }
  const shownLast = passEngine.getQuestion();
  const correctLast = answerFor(shownLast, lastSource, true);
  assert.deepEqual(passEngine.answer(correctLast), { allCorrect: true });
  const passed = passEngine.getState();
  assert.deepEqual(passEngine.answer(correctLast), { accepted: false, reason: 'not-active' });
  assert.deepEqual(passEngine.getState(), passed);
  assert.equal(passEngine.getReview(), null);
});

test('a late answer from an earlier run is ignored', () => {
  const engine = createQuizEngine(fixture);
  const first = engine.getQuestion();
  const oldAnswer = answerFor(first, fixtureQuestions[0], true);
  engine.answer(answerFor(first, fixtureQuestions[0], false));
  playRun(engine, fixtureQuestions);
  assert.equal(engine.getState().status, 'review');

  assert.equal(engine.redo(), true);
  const restarted = engine.getQuestion();
  assert.equal(restarted.id, fixtureQuestions[0].id);
  assert.equal(engine.getState().attempt, 2);

  const stale = { ...oldAnswer, questionId: restarted.id };
  const state = engine.getState();
  assert.deepEqual(engine.answer(stale), { accepted: false, reason: 'wrong-attempt' });
  assert.deepEqual(engine.getState(), state);
  assert.equal(engine.getState().questionIndex, 0);
});

test('"redo" tapped twice starts only one new run', () => {
  const engine = createQuizEngine(fixture);
  playRun(engine, fixtureQuestions, new Set([fixtureQuestions[0].id]));
  assert.equal(engine.getState().status, 'review');

  assert.equal(engine.redo(), true);
  const afterFirstTap = engine.getState();
  assert.equal(afterFirstTap.attempt, 2);
  assert.equal(afterFirstTap.questionIndex, 0);

  assert.equal(engine.redo(), false);
  assert.deepEqual(engine.getState(), afterFirstTap);

  const shown = engine.getQuestion();
  engine.answer(answerFor(shown, fixtureQuestions[0], true));
  assert.equal(engine.getState().questionIndex, 1);
  assert.equal(engine.getState().attempt, 2);
});

test('no star on a 99% run', () => {
  const { store, ledger } = makeLedger();
  const engine = createQuizEngine(fixture);
  const results = playRun(engine, fixtureQuestions, new Set([fixtureQuestions[3].id]));
  const final = results.at(-1);

  assert.equal(engine.getState().passed, false);
  assert.equal(engine.getState().status, 'review');
  assert.equal(engine.getReview().length, 1);
  assert.equal(final.allCorrect, false);
  assert.deepEqual(ledger.completeQuiz(fixtureKey, final), { starAwarded: false });

  const state = store.getState();
  assert.equal(ledger.balance(), 0);
  assert.deepEqual(state.completedLessons, []);
  assert.deepEqual(state.stickers, []);
});

test('star only once after many redos', () => {
  const { store, ledger } = makeLedger();
  const engine = createQuizEngine(fixture);

  for (let round = 0; round < 3; round += 1) {
    const wrongId = fixtureQuestions[round % fixtureQuestions.length].id;
    const results = playRun(engine, fixtureQuestions, new Set([wrongId]));
    assert.equal(engine.getState().passed, false);
    assert.deepEqual(ledger.completeQuiz(fixtureKey, results.at(-1)), { starAwarded: false });
    assert.equal(engine.redo(), true);
  }

  const finalResults = playRun(engine, fixtureQuestions);
  assert.deepEqual(finalResults.at(-1), { allCorrect: true });
  assert.equal(engine.getState().passed, true);
  assert.deepEqual(ledger.completeQuiz(fixtureKey, finalResults.at(-1)), { starAwarded: true });

  const state = store.getState();
  assert.equal(ledger.balance(), 1);
  assert.deepEqual(state.completedLessons, [fixtureKey]);
  assert.deepEqual(state.stickers, [`sticker-${fixtureKey}`]);
});
