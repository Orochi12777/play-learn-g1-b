import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateLesson } from '../docs/js/lesson-schema.js';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');
const docs = resolve(root, 'docs');
const fixture = JSON.parse(
  readFileSync(resolve(here, 'fixtures/lesson-meem.json'), 'utf8'),
);

const assetExists = (path) => existsSync(resolve(docs, path));
const baseOptions = { taughtLetters: ['م'], assetExists };

function validLesson() {
  return JSON.parse(JSON.stringify(fixture));
}

function validate(lesson, options = baseOptions) {
  return validateLesson(lesson, options);
}

function hasError(errors, fragment) {
  return errors.some((error) => error.includes(fragment));
}

test('the fixture lesson is valid with the real site assets', () => {
  assert.deepEqual(validate(validLesson()), []);
});

test('non-object lessons produce errors instead of throwing', () => {
  for (const value of [null, undefined, 'lesson', 42, [], true]) {
    const errors = validate(value);
    assert.ok(errors.length > 0, `expected errors for ${String(value)}`);
    assert.ok(hasError(errors, 'lesson: must be an object'));
  }
});

test('missing required lesson fields are reported', () => {
  const lesson = validLesson();
  delete lesson.letter;
  delete lesson.sounds;
  delete lesson.words;
  delete lesson.activities;
  delete lesson.quiz;

  const errors = validate(lesson);
  assert.ok(hasError(errors, 'lesson.letter'));
  assert.ok(hasError(errors, 'lesson.sounds: must be an object'));
  assert.ok(hasError(errors, 'lesson.words: must be an array'));
  assert.ok(hasError(errors, 'lesson.activities: must be an object'));
  assert.ok(hasError(errors, 'lesson.quiz: must be an object'));
});

test('a lesson needs a valid subject and a valid short id', () => {
  const missing = validLesson();
  delete missing.subject;
  assert.ok(hasError(validate(missing), 'lesson.subject: must be a non-empty string'));

  for (const subject of ['', '   ', 'AR1', 'ar 1', 'ar_1', '../ar1', 'ar/1', 7]) {
    const lesson = validLesson();
    lesson.subject = subject;
    assert.ok(
      hasError(validate(lesson), 'lesson.subject'),
      `invalid subject was accepted: ${JSON.stringify(subject)}`,
    );
  }

  for (const id of ['', '   ', 'U1-MEEM', 'u1 meem', 'u1_meem', '../u1-meem', 'u1/meem', 7]) {
    const lesson = validLesson();
    lesson.id = id;
    assert.ok(
      hasError(validate(lesson), 'lesson.id'),
      `invalid lesson id was accepted: ${JSON.stringify(id)}`,
    );
  }

  const valid = validLesson();
  valid.subject = 'math1';
  valid.id = 'u1-meem';
  assert.deepEqual(validate(valid), []);
});

test('wrong value types are reported without throwing', () => {
  const lesson = validLesson();
  lesson.sounds.short.fatha = 5;
  lesson.words = 'not-an-array';
  lesson.activities.trace.forms = 'not-an-array';
  lesson.quiz.questions = {};

  const errors = validate(lesson);
  assert.ok(hasError(errors, 'lesson.sounds.short.fatha'));
  assert.ok(hasError(errors, 'lesson.words: must be an array'));
  assert.ok(hasError(errors, 'lesson.activities.trace.forms: must be an array'));
  assert.ok(hasError(errors, 'lesson.quiz.questions: must be an array'));
});

test('duplicate ids are reported', () => {
  const lesson = validLesson();
  lesson.words[0].id = lesson.id;
  lesson.quiz.questions[1].id = lesson.quiz.questions[0].id;

  const errors = validate(lesson);
  assert.ok(hasError(errors, 'duplicate id "fixture-u1-meem"'));
  assert.ok(hasError(errors, 'duplicate id "fixture-q-listen"'));
});

test('unknown activity types are reported', () => {
  const lesson = validLesson();
  lesson.activities['spell-word'] = { picture: 'assets/home.svg' };

  const errors = validate(lesson);
  assert.ok(hasError(errors, 'lesson.activities.spell-word: unknown activity type'));
});

test('a missing required activity is reported', () => {
  const lesson = validLesson();
  delete lesson.activities.trace;

  const errors = validate(lesson);
  assert.ok(hasError(errors, 'lesson.activities.trace: missing required activity'));
});

test('unknown question types are reported', () => {
  const lesson = validLesson();
  lesson.quiz.questions[0].type = 'spell-word';

  const errors = validate(lesson);
  assert.ok(hasError(errors, 'unknown question type: spell-word'));
});

test('a question without a type is reported', () => {
  const lesson = validLesson();
  delete lesson.quiz.questions[0].type;

  const errors = validate(lesson);
  assert.ok(hasError(errors, 'lesson.quiz.questions[0].type: must be a non-empty question type'));
});

test('every activity needs a picture', () => {
  for (const name of ['listen-pick', 'trace', 'build-word', 'vowels-madd']) {
    const lesson = validLesson();
    delete lesson.activities[name].picture;

    const errors = validate(lesson);
    assert.ok(
      hasError(errors, `lesson.activities.${name}.picture`),
      `missing picture was not reported for ${name}`,
    );
  }
});

test('every quiz question needs a picture', () => {
  validLesson().quiz.questions.forEach((question, index) => {
    const lesson = validLesson();
    delete lesson.quiz.questions[index].picture;

    const errors = validate(lesson);
    assert.ok(
      hasError(errors, `lesson.quiz.questions[${index}].picture`),
      `missing picture was not reported for ${question.type}`,
    );
  });
});

test('a quiz question may not use a letter card as its picture', () => {
  validLesson().quiz.questions.forEach((question, index) => {
    const lesson = validLesson();
    lesson.quiz.questions[index].picture = 'assets/lessons/u1-meem.svg';

    const errors = validate(lesson);
    assert.ok(
      hasError(errors, `lesson.quiz.questions[${index}].picture`),
      `letter-card question picture was not reported for ${question.type}`,
    );
    assert.ok(
      hasError(errors, 'must not be a letter card that shows the answer'),
      `letter-card question picture did not use the letter-card error for ${question.type}`,
    );
  });

  const wordLesson = validLesson();
  wordLesson.words[0].picture = 'assets/lessons/u1-meem.svg';
  wordLesson.activities['listen-pick'].picture = 'assets/lessons/u1-meem.svg';
  assert.deepEqual(validate(wordLesson), []);
});

test('a pick-letter-in-word wrong choice may not occur in the word', () => {
  const lesson = validLesson();
  lesson.quiz.questions[2].choices[1].letter = 'ا';

  const errors = validate(lesson);
  assert.ok(
    hasError(
      errors,
      'lesson.quiz.questions[2].choices[1].letter: wrong choice letter occurs in the word: ا',
    ),
  );
  assert.deepEqual(validate(validLesson()), []);
});

test('duplicate choices are rejected for letters and pictures', () => {
  const letters = validLesson();
  letters.quiz.questions[2].choices[1].letter = letters.quiz.questions[2].choices[0].letter;
  assert.ok(
    hasError(validate(letters), 'lesson.quiz.questions[2].choices[1]: duplicate choice'),
  );

  const pictures = validLesson();
  pictures.quiz.questions[0].choices[1].picture = pictures.quiz.questions[0].choices[0].picture;
  assert.ok(
    hasError(validate(pictures), 'lesson.quiz.questions[0].choices[1]: duplicate choice'),
  );

  const activity = validLesson();
  activity.activities['listen-pick'].choices[1].picture =
    activity.activities['listen-pick'].choices[0].picture;
  assert.ok(
    hasError(validate(activity), 'lesson.activities.listen-pick.choices[1]: duplicate choice'),
  );
});

test('a choice question must have exactly three choices', () => {
  const activityLesson = validLesson();
  activityLesson.activities['listen-pick'].choices.pop();
  assert.ok(
    hasError(
      validate(activityLesson),
      'lesson.activities.listen-pick.choices: must have exactly 3 choices, got 2',
    ),
  );

  const quizLesson = validLesson();
  quizLesson.quiz.questions[1].choices.push({
    picture: 'assets/icon.svg',
    correct: false,
  });
  assert.ok(
    hasError(
      validate(quizLesson),
      'lesson.quiz.questions[1].choices: must have exactly 3 choices, got 4',
    ),
  );
});

test('a choice question must have exactly one correct choice', () => {
  const tooMany = validLesson();
  tooMany.activities['listen-pick'].choices[1].correct = true;
  assert.ok(
    hasError(
      validate(tooMany),
      'lesson.activities.listen-pick.choices: must have exactly one correct choice, got 2',
    ),
  );

  const none = validLesson();
  none.quiz.questions[1].choices.forEach((choice) => {
    choice.correct = false;
  });
  assert.ok(
    hasError(
      validate(none),
      'lesson.quiz.questions[1].choices: must have exactly one correct choice, got 0',
    ),
  );
});

test('a letter choice must be exactly one Arabic letter', () => {
  const lesson = validLesson();
  lesson.quiz.questions[2].choices[0].letter = 'مم';

  const errors = validate(lesson);
  assert.ok(
    hasError(errors, 'lesson.quiz.questions[2].choices[0].letter: must be exactly one Arabic letter'),
  );
});

test('a word without a picture is reported', () => {
  const lesson = validLesson();
  delete lesson.words[0].picture;

  const errors = validate(lesson);
  assert.ok(hasError(errors, 'lesson.words[0].picture: must be a non-empty picture path'));
});

test('a word without an audio key is reported', () => {
  const lesson = validLesson();
  delete lesson.words[0].audio;

  const errors = validate(lesson);
  assert.ok(hasError(errors, 'lesson.words[0].audio: must be a non-empty string'));
});

test('an unvowelled word text is reported', () => {
  const lesson = validLesson();
  lesson.words[0].text = 'ماما';

  const errors = validate(lesson);
  assert.ok(hasError(errors, 'lesson.words[0].text: word text must be fully vowelled: ماما'));
});

test('unsafe picture paths are reported', () => {
  const unsafe = [
    '../secret.svg',
    '/assets/lessons/u1-meem.svg',
    'https://example.test/a.svg',
    'data:image/svg+xml,<svg/>',
    'assets\\lessons\\u1-meem.svg',
    'assets/../secret.svg',
    'assets/%2e%2e/secret.svg',
    'assets//u1-meem.svg',
    'assets/u1-meem.svg?x=1',
    'assets/u1-meem.svg#x',
    '',
  ];
  for (const picture of unsafe) {
    const lesson = validLesson();
    lesson.words[0].picture = picture;

    const errors = validate(lesson, {
      taughtLetters: ['م'],
      assetExists: () => true,
    });
    assert.ok(
      hasError(errors, 'lesson.words[0].picture'),
      `unsafe picture was not reported: ${JSON.stringify(picture)}`,
    );
  }
});

test('a picture that assetExists rejects is reported', () => {
  const lesson = validLesson();
  lesson.words[0].picture = 'assets/lessons/does-not-exist.svg';

  const errors = validate(lesson);
  assert.ok(hasError(errors, 'lesson.words[0].picture: picture asset does not exist'));
});

test('an assetExists that throws produces an error instead of an exception', () => {
  const lesson = validLesson();
  lesson.words[0].picture = 'assets/lessons/u1-meem.svg';

  const errors = validate(lesson, {
    taughtLetters: ['م'],
    assetExists: () => {
      throw new Error('boom');
    },
  });
  assert.ok(hasError(errors, 'lesson.words[0].picture: picture asset does not exist'));
});

test('build-word rejects a letter that is not taught yet', () => {
  const lesson = validLesson();
  lesson.activities['build-word'].letters[1] = 'ب';

  const errors = validate(lesson);
  assert.ok(
    hasError(
      errors,
      'lesson.activities.build-word.letters[1]: uses a letter not taught yet: ب',
    ),
  );
});

test('build-word rejects a word text that uses a letter not taught yet', () => {
  const lesson = validLesson();
  lesson.activities['build-word'].word = 'بَابَا';

  const errors = validate(lesson);
  assert.ok(
    hasError(
      errors,
      'lesson.activities.build-word.word: uses a letter not taught yet: ب',
    ),
  );
});

test('order-letters rejects a letter that is not taught yet', () => {
  const lesson = validLesson();
  lesson.quiz.questions[3].letters[1] = 'ب';

  const errors = validate(lesson);
  assert.ok(
    hasError(
      errors,
      'lesson.quiz.questions[3].letters[1]: uses a letter not taught yet: ب',
    ),
  );
});

test('order-letters rejects a word text that uses a letter not taught yet', () => {
  const lesson = validLesson();
  lesson.quiz.questions[3].word.text = 'بَابَا';

  const errors = validate(lesson);
  assert.ok(
    hasError(
      errors,
      'lesson.quiz.questions[3].word.text: uses a letter not taught yet: ب',
    ),
  );
});

test('vowel marks do not count as letters and the long vowels are always allowed', () => {
  const marked = validLesson();
  marked.activities['build-word'].letters = ['مَ', 'ا', 'مَ', 'ا'];
  assert.deepEqual(validate(marked), []);

  const longVowels = validLesson();
  longVowels.activities['build-word'].letters = ['م', 'ا', 'و', 'ي'];
  assert.deepEqual(validate(longVowels), []);

  const onlyMark = validLesson();
  onlyMark.activities['build-word'].letters = ['م', 'َ', 'م', 'ا'];
  const errors = validate(onlyMark);
  assert.ok(
    hasError(errors, 'lesson.activities.build-word.letters[1]: must contain at least one letter'),
  );
});

test('a spoken letter name is reported', () => {
  for (const name of ['ميم', 'باء']) {
    const lesson = validLesson();
    lesson.sounds.short.fatha = name;

    const errors = validate(lesson);
    assert.ok(
      hasError(errors, 'lesson.sounds.short.fatha: must be sounded with a vowel, not the letter name'),
      `letter name was not reported: ${name}`,
    );
  }
});

test('a bare letter with no vowel is reported as a spoken form', () => {
  for (const bare of ['م', 'مْ']) {
    const lesson = validLesson();
    lesson.sounds.short.damma = bare;

    const errors = validate(lesson);
    assert.ok(
      hasError(errors, 'lesson.sounds.short.damma: must be sounded with a vowel, not a bare letter'),
      `bare spoken form was not reported: ${bare}`,
    );
  }
});

test('a long vowel spoken form without a vowel mark is reported', () => {
  const lesson = validLesson();
  lesson.sounds.long.alef = 'ما';

  const errors = validate(lesson);
  assert.ok(hasError(errors, 'lesson.sounds.long.alef'));
});

test('missing sound keys are reported', () => {
  const lesson = validLesson();
  delete lesson.sounds.short.kasra;
  delete lesson.sounds.long.yaa;

  const errors = validate(lesson);
  assert.ok(hasError(errors, 'lesson.sounds.short.kasra'));
  assert.ok(hasError(errors, 'lesson.sounds.long.yaa'));
});

test('an isolated trace form is accepted', () => {
  const lesson = validLesson();
  assert.ok(lesson.activities.trace.forms.some((form) => form.name === 'isolated'));
  assert.deepEqual(validate(lesson), []);
});

test('an unknown trace form name is rejected', () => {
  const lesson = validLesson();
  lesson.activities.trace.forms[0].name = 'medial';

  const errors = validate(lesson);
  assert.ok(
    hasError(
      errors,
      'lesson.activities.trace.forms[0].name: must be "isolated", "initial", "middle", or "final"',
    ),
  );
});

test('a duplicate trace form is rejected', () => {
  const lesson = validLesson();
  lesson.activities.trace.forms[1].name = 'initial';

  const errors = validate(lesson);
  assert.ok(
    hasError(errors, 'lesson.activities.trace.forms[1].name: duplicate trace form: initial'),
  );
});

test('a lesson using only the old three trace forms is still accepted', () => {
  const lesson = validLesson();
  lesson.activities.trace.forms = lesson.activities.trace.forms.filter(
    (form) => form.name !== 'isolated',
  );

  assert.deepEqual(validate(lesson), []);
});

test('trace forms may be any of the four, with start points and strokes', () => {
  const onlyIsolated = validLesson();
  onlyIsolated.activities.trace.forms = onlyIsolated.activities.trace.forms.filter(
    (form) => form.name === 'isolated',
  );
  assert.deepEqual(validate(onlyIsolated), []);

  const emptyForms = validLesson();
  emptyForms.activities.trace.forms = [];
  assert.ok(
    hasError(
      validate(emptyForms),
      'lesson.activities.trace.forms: must contain at least one form',
    ),
  );

  const badForm = validLesson();
  delete badForm.activities.trace.forms[0].start;
  badForm.activities.trace.forms[1].strokes = [];
  const badErrors = validate(badForm);
  assert.ok(hasError(badErrors, 'lesson.activities.trace.forms[0].start: must be an object'));
  assert.ok(hasError(badErrors, 'lesson.activities.trace.forms[1].strokes: must contain at least one path'));
});

test('build-word needs a word, a picture, and letters', () => {
  const lesson = validLesson();
  delete lesson.activities['build-word'].word;
  lesson.activities['build-word'].letters = [];

  const errors = validate(lesson);
  assert.ok(hasError(errors, 'lesson.activities.build-word.word: must be a non-empty word text'));
  assert.ok(hasError(errors, 'lesson.activities.build-word.letters: must contain at least one letter'));
});

test('vowels-madd needs at least one short/long pair', () => {
  const empty = validLesson();
  empty.activities['vowels-madd'].pairs = [];
  assert.ok(
    hasError(
      validate(empty),
      'lesson.activities.vowels-madd.pairs: must contain at least one short/long pair',
    ),
  );

  const incomplete = validLesson();
  delete incomplete.activities['vowels-madd'].pairs[0].long;
  const errors = validate(incomplete);
  assert.ok(hasError(errors, 'lesson.activities.vowels-madd.pairs[0].long: must be an object'));
});

test('a prompt needs a known kind, a text, and an audio key', () => {
  const lesson = validLesson();
  lesson.activities['listen-pick'].prompt.kind = 'sentence';
  delete lesson.activities['listen-pick'].prompt.audio;

  const errors = validate(lesson);
  assert.ok(
    hasError(errors, 'lesson.activities.listen-pick.prompt.kind: must be "letter" or "word"'),
  );
  assert.ok(hasError(errors, 'lesson.activities.listen-pick.prompt.audio'));
});

test('order-words needs at least two words and each needs a text', () => {
  const oneWord = validLesson();
  oneWord.quiz.questions[4].words = [{ text: 'مَامَا' }];
  assert.ok(
    hasError(
      validate(oneWord),
      'lesson.quiz.questions[4].words: must contain at least two words',
    ),
  );

  const missingText = validLesson();
  delete missingText.quiz.questions[4].words[0].text;
  assert.ok(
    hasError(
      validate(missingText),
      'lesson.quiz.questions[4].words[0].text: must be a non-empty word text',
    ),
  );
});

test('a quiz without questions is reported', () => {
  const lesson = validLesson();
  lesson.quiz.questions = [];

  const errors = validate(lesson);
  assert.ok(hasError(errors, 'lesson.quiz.questions: must contain at least one question'));
});

test('a missing option bag does not throw', () => {
  const errors = validateLesson(validLesson(), null);
  assert.ok(Array.isArray(errors));
  assert.ok(errors.length > 0, 'without a taught list the letters cannot be accepted');
});
