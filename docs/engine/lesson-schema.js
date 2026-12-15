/**
 * Lesson data format
 * ==================
 *
 * A lesson is plain JSON. This module only checks its shape and content rules;
 * it never touches the DOM, the filesystem, or the network.
 *
 * {
 *   "subject": "ar1",                      // short subject id, e.g. "ar1"
 *   "id": "u1-meem",                       // short lesson id, unique in its subject
 *   "letter": "م",                         // exactly one Arabic letter
 *   "sounds": {
 *     "short": { "fatha": "مَ", "damma": "مُ", "kasra": "مِ" },
 *     "long":  { "alef": "مَا", "waw": "مُو", "yaa": "مِي" }
 *   },
 *   "words": [
 *     {
 *       "id": "word-maama",                // non-empty string, unique in the lesson
 *       "text": "مَامَا",                   // fully vowelled Arabic word
 *       "picture": "assets/lessons/u1-meem.svg", // safe relative path inside docs/
 *       "audio": "words/maama"             // non-empty audio key
 *     }
 *   ],
 *   "activities": [                        // a LIST, in the order the child plays them
 *     {                                    // each entry is {type, data} and nothing else;
 *       "type": "listen-pick",             // each of the four types exactly once
 *       "data": {
 *         "picture": "assets/lessons/u1-meem.svg",
 *         "prompt": { "kind": "letter", "text": "مَ", "audio": "letters/meem-fatha" },
 *         "choices": [                     // exactly 3, exactly one correct
 *           { "picture": "assets/lessons/u1-meem.svg", "correct": true },
 *           { "picture": "assets/home.svg", "correct": false },
 *           { "picture": "assets/start.svg", "correct": false }
 *         ]
 *       }
 *     },
 *     {
 *       "type": "trace",
 *       "data": {
 *         "picture": "assets/lessons/u1-meem.svg",
 *         "forms": [                       // any of the four forms, each at most once
 *           {
 *             "name": "initial",           // "isolated" | "initial" | "middle" | "final"
 *             "start": { "x": 10, "y": 20 }, // finite numbers
 *             "strokes": ["M 10 20 L 30 40"] // non-empty SVG path data strings
 *           }
 *         ]
 *       }
 *     },
 *     {
 *       "type": "build-word",
 *       "data": {
 *         "picture": "assets/lessons/u1-meem.svg",
 *         "word": "مَامَا",                 // fully vowelled word
 *         "letters": ["م", "ا", "م", "ا"]   // letters, vowel marks ignored
 *       }
 *     },
 *     {
 *       "type": "vowels-madd",
 *       "data": {
 *         "picture": "assets/lessons/u1-meem.svg",
 *         "pairs": [                       // short against long sounds
 *           {
 *             "short": { "text": "مَ", "audio": "letters/meem-fatha" },
 *             "long": { "text": "مَا", "audio": "letters/meem-alef" }
 *           }
 *         ]
 *       }
 *     }
 *   ],
 *   "quiz": {
 *     "questions": [                       // ids unique in the lesson
 *       {
 *         "id": "q-listen",
 *         "type": "listen-pick-picture",
 *         "picture": "assets/lessons/u1-meem.svg",
 *         "prompt": { "kind": "letter", "text": "مَ", "audio": "letters/meem-fatha" },
 *         "choices": [ { "picture": "...", "text": "قَمَر", "correct": true }, ... ]
 *       },
 *       {
 *         "id": "q-match",
 *         "type": "match-word-picture",
 *         "picture": "assets/lessons/u1-meem.svg",
 *         "word": { "text": "مَامَا", "audio": "words/maama" },
 *         "choices": [ { "picture": "...", "text": "سَمَكَة", "correct": true }, ... ]
 *       },
 *       {
 *         "id": "q-pick-letter",
 *         "type": "pick-letter-in-word",
 *         "picture": "assets/lessons/u1-meem.svg",
 *         "word": { "text": "مَامَا", "audio": "words/maama" },
 *         "choices": [ { "letter": "م", "correct": true }, ... ]
 *       },
 *       {
 *         "id": "q-order-letters",
 *         "type": "order-letters",
 *         "picture": "assets/lessons/u1-meem.svg",
 *         "word": { "text": "مَامَا", "audio": "words/maama" },
 *         "letters": ["م", "ا", "م", "ا"]
 *       },
 *       {
 *         "id": "q-order-words",
 *         "type": "order-words",
 *         "picture": "assets/lessons/u1-meem.svg",
 *         "words": [ { "text": "مَامَا" }, { "text": "مُومُو" } ]
 *       }
 *     ]
 *   }
 * }
 *
 * Rules enforced here:
 * - Every activity and every quiz question has a picture.
 * - Every choice question has exactly 3 choices and exactly one correct choice.
 * - Every picture choice in a quiz has its own fully vowelled text. That text is
 *   only spoken, never built or read, so it is exempt from the taught-letters
 *   rule (which still applies to every other word).
 * - Every word has a text, picture, and audio key.
 * - Pictures are safe relative paths inside the site and pass assetExists.
 * - Words used by build-word and order-letters contain only taught letters.
 *   Vowel marks are ignored, and the long vowels ا و ي are always allowed.
 *   That allowance is provisional and lives in the single exported constant
 *   ALWAYS_ALLOWED_LONG_VOWELS.
 * - Spoken forms contain a vowel; a bare letter or a letter name is rejected.
 * - The subject and lesson id are short ids (lowercase letters, digits, hyphen),
 *   and lessonKey(subject, id) must accept them.
 * - Ids are unique, activity/question types are known, required fields exist,
 *   and values have the right types.
 * - The activities list names each of the four activity types exactly once
 *   ("missing required activity", "duplicate activity"); any other type is
 *   refused ("unknown activity type"). Paths name the list entry, e.g.
 *   lesson.activities[1].data.choices.
 *
 * validateLesson(lesson, { taughtLetters, assetExists }) returns an array of
 * human-readable error strings. An empty array means the lesson is valid.
 * Bad input always produces errors, never an exception.
 *
 * reportLongVowelReliance(lesson, taughtLetters) returns the words that only
 * pass because of that provisional allowance. Each entry is
 * { id, text, where, letters }: the word's id (or null), its text, the path
 * where it appears, and the untaught long-vowel letters it uses. Words that do
 * not rely on the allowance are not listed. Bad input returns [].
 */

import { lessonKey } from './lesson-key.js';

const ACTIVITY_TYPES = Object.freeze([
  'listen-pick',
  'trace',
  'build-word',
  'vowels-madd',
]);

const QUESTION_TYPES = Object.freeze([
  'listen-pick-picture',
  'match-word-picture',
  'pick-letter-in-word',
  'order-letters',
  'order-words',
]);

const CHOICE_QUESTION_TYPES = new Set([
  'listen-pick-picture',
  'match-word-picture',
  'pick-letter-in-word',
]);

const SHORT_VOWEL_KEYS = Object.freeze(['fatha', 'damma', 'kasra']);
const LONG_VOWEL_KEYS = Object.freeze(['alef', 'waw', 'yaa']);
const TRACE_FORM_NAMES = Object.freeze(['isolated', 'initial', 'middle', 'final']);
// Provisional: these long vowels may appear in a word before they are taught.
export const ALWAYS_ALLOWED_LONG_VOWELS = Object.freeze(['ا', 'و', 'ي']);
const CHOICE_COUNT = 3;

const ARABIC_LETTER = /[\u0621-\u064a]/;
const HARAKA = /[\u064b-\u0652\u0670]/;
const SOUND_VOWEL = /[\u064e\u064f\u0650]/;
const MADDA = 'آ';
const MARKS = /[\u064b-\u0652\u0670\u0640]/g;

const LETTER_NAMES = new Set([
  'الف', 'ألف', 'باء', 'تاء', 'ثاء', 'جيم', 'حاء', 'خاء', 'دال', 'ذال',
  'راء', 'زاي', 'زين', 'سين', 'شين', 'صاد', 'ضاد', 'طاء', 'ظاء', 'عين',
  'غين', 'فاء', 'قاف', 'كاف', 'لام', 'ميم', 'نون', 'هاء', 'واو', 'ياء',
  'همزة',
]);

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function isNonEmptyString(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function isFiniteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

function addError(errors, path, message) {
  errors.push(`${path}: ${message}`);
}

function requireObject(errors, value, path) {
  if (!isPlainObject(value)) {
    addError(errors, path, 'must be an object');
    return false;
  }
  return true;
}

function requireString(errors, value, path) {
  if (!isNonEmptyString(value)) {
    addError(errors, path, 'must be a non-empty string');
    return false;
  }
  return true;
}

function requireArray(errors, value, path) {
  if (!Array.isArray(value)) {
    addError(errors, path, 'must be an array');
    return false;
  }
  return true;
}

function stripMarks(value) {
  return String(value).replace(MARKS, '');
}

function hasVowelMark(value) {
  return typeof value === 'string' && HARAKA.test(value);
}

function isLetterName(value) {
  if (typeof value !== 'string') {
    return false;
  }
  const plain = stripMarks(value).replace(/[\s-]/g, '');
  return LETTER_NAMES.has(plain);
}

function isArabicLetter(value) {
  return typeof value === 'string' && value.length === 1 && ARABIC_LETTER.test(value);
}

function isValidSubject(value) {
  if (!isNonEmptyString(value)) {
    return false;
  }
  try {
    lessonKey(value, 'lesson');
    return true;
  } catch {
    return false;
  }
}

function isValidLessonId(value) {
  if (!isNonEmptyString(value)) {
    return false;
  }
  try {
    lessonKey('subject', value);
    return true;
  } catch {
    return false;
  }
}

function safeAssetPath(value) {
  if (typeof value !== 'string' || value.length === 0) {
    return null;
  }
  if (/[\u0000-\u0020\u007f]/.test(value)) {
    return null;
  }
  let decoded;
  try {
    decoded = decodeURIComponent(value);
  } catch {
    return null;
  }
  if (!decoded || decoded.includes('%') || /[\u0000-\u0020\u007f]/.test(decoded)) {
    return null;
  }
  if (decoded.startsWith('/') || decoded.startsWith('\\') || decoded.includes('\\')) {
    return null;
  }
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(decoded)) {
    return null;
  }
  if (/[?#]/.test(decoded)) {
    return null;
  }
  const segments = decoded.split('/');
  if (segments.some((segment) => segment === '' || segment === '.' || segment === '..')) {
    return null;
  }
  return decoded;
}

function isLetterCardPicture(value) {
  const path = safeAssetPath(value);
  return path !== null && path.startsWith('assets/lessons/');
}

function validatePicture(errors, value, path, assetExists) {
  if (!isNonEmptyString(value)) {
    addError(errors, path, 'must be a non-empty picture path');
    return;
  }
  if (!safeAssetPath(value)) {
    addError(errors, path, `is not a safe relative path inside the site: ${value}`);
    return;
  }
  if (typeof assetExists !== 'function') {
    return;
  }
  let exists = false;
  try {
    exists = Boolean(assetExists(value));
  } catch {
    exists = false;
  }
  if (!exists) {
    addError(errors, path, `picture asset does not exist: ${value}`);
  }
}

function validateSpokenSound(errors, value, path) {
  if (!isNonEmptyString(value)) {
    addError(errors, path, 'must be a non-empty spoken form');
    return;
  }
  if (isLetterName(value)) {
    addError(errors, path, `must be sounded with a vowel, not the letter name: ${value}`);
    return;
  }
  if (!SOUND_VOWEL.test(value) && !value.startsWith(MADDA)) {
    addError(errors, path, `must be sounded with a vowel, not a bare letter: ${value}`);
  }
}

function validateVowelledText(errors, value, path) {
  if (!isNonEmptyString(value)) {
    addError(errors, path, 'must be a non-empty word text');
    return;
  }
  if (!hasVowelMark(value)) {
    addError(errors, path, `word text must be fully vowelled: ${value}`);
  }
}

function validateAudioKey(errors, value, path) {
  requireString(errors, value, path);
}

function validatePrompt(errors, prompt, path) {
  if (!requireObject(errors, prompt, path)) {
    return;
  }
  const kindOk =
    prompt.kind === 'letter' || prompt.kind === 'word';
  if (!kindOk) {
    addError(errors, `${path}.kind`, 'must be "letter" or "word"');
  }
  if (kindOk && prompt.kind === 'letter') {
    validateSpokenSound(errors, prompt.text, `${path}.text`);
  } else {
    validateVowelledText(errors, prompt.text, `${path}.text`);
  }
  validateAudioKey(errors, prompt.audio, `${path}.audio`);
}

function validateWordReference(errors, word, path) {
  if (!requireObject(errors, word, path)) {
    return;
  }
  validateVowelledText(errors, word.text, `${path}.text`);
  validateAudioKey(errors, word.audio, `${path}.audio`);
}

function validateChoices(errors, choices, path, kind, assetExists, requirePictureText = false) {
  if (!requireArray(errors, choices, path)) {
    return;
  }
  if (choices.length !== CHOICE_COUNT) {
    addError(
      errors,
      path,
      `must have exactly ${CHOICE_COUNT} choices, got ${choices.length}`,
    );
  }
  let correct = 0;
  const seen = new Map();
  choices.forEach((choice, index) => {
    const choicePath = `${path}[${index}]`;
    if (!requireObject(errors, choice, choicePath)) {
      return;
    }
    if (typeof choice.correct !== 'boolean') {
      addError(errors, `${choicePath}.correct`, 'must be true or false');
    } else if (choice.correct) {
      correct += 1;
    }
    let signature = null;
    if (kind === 'picture') {
      validatePicture(errors, choice.picture, `${choicePath}.picture`, assetExists);
      if (requirePictureText || choice.text !== undefined) {
        validateVowelledText(errors, choice.text, `${choicePath}.text`);
      }
      if (isNonEmptyString(choice.picture)) {
        signature = `picture:${choice.picture}`;
      }
    } else if (kind === 'letter') {
      if (!isArabicLetter(choice.letter)) {
        addError(errors, `${choicePath}.letter`, 'must be exactly one Arabic letter');
      } else {
        signature = `letter:${choice.letter}`;
      }
    }
    if (signature !== null) {
      if (seen.has(signature)) {
        addError(
          errors,
          choicePath,
          `duplicate choice (already used at ${seen.get(signature)})`,
        );
      } else {
        seen.set(signature, choicePath);
      }
    }
  });
  if (correct !== 1) {
    addError(
      errors,
      path,
      `must have exactly one correct choice, got ${correct}`,
    );
  }
}

function baseLetters(value) {
  if (typeof value !== 'string') {
    return [];
  }
  return Array.from(stripMarks(value)).filter((char) => ARABIC_LETTER.test(char));
}

function validateTaughtLetters(errors, value, path, taught) {
  if (typeof value !== 'string') {
    addError(errors, path, 'must be a string containing letters');
    return;
  }
  const letters = baseLetters(value);
  if (letters.length === 0) {
    addError(errors, path, 'must contain at least one letter');
    return;
  }
  for (const letter of letters) {
    if (ALWAYS_ALLOWED_LONG_VOWELS.includes(letter) || taught.has(letter)) {
      continue;
    }
    addError(errors, path, `uses a letter not taught yet: ${letter}`);
  }
}

function untaughtAllowedLongVowels(taught, ...values) {
  const used = [];
  for (const value of values) {
    const items = Array.isArray(value) ? value : [value];
    for (const item of items) {
      for (const letter of baseLetters(item)) {
        if (
          ALWAYS_ALLOWED_LONG_VOWELS.includes(letter) &&
          !taught.has(letter) &&
          !used.includes(letter)
        ) {
          used.push(letter);
        }
      }
    }
  }
  return used;
}

function collectTaughtLetters(taughtLetters) {
  const taught = new Set();
  for (const value of taughtLetters) {
    for (const letter of baseLetters(value)) {
      taught.add(letter);
    }
  }
  return taught;
}

function validateSounds(errors, sounds) {
  if (!requireObject(errors, sounds, 'lesson.sounds')) {
    return;
  }
  if (requireObject(errors, sounds.short, 'lesson.sounds.short')) {
    for (const key of SHORT_VOWEL_KEYS) {
      validateSpokenSound(
        errors,
        sounds.short[key],
        `lesson.sounds.short.${key}`,
      );
    }
  }
  if (requireObject(errors, sounds.long, 'lesson.sounds.long')) {
    for (const key of LONG_VOWEL_KEYS) {
      validateSpokenSound(
        errors,
        sounds.long[key],
        `lesson.sounds.long.${key}`,
      );
    }
  }
}

function validateWords(errors, words, assetExists, addId) {
  if (!requireArray(errors, words, 'lesson.words')) {
    return;
  }
  if (words.length === 0) {
    addError(errors, 'lesson.words', 'must contain at least one word');
  }
  words.forEach((word, index) => {
    const path = `lesson.words[${index}]`;
    if (!requireObject(errors, word, path)) {
      return;
    }
    if (requireString(errors, word.id, `${path}.id`)) {
      addId(word.id, `${path}.id`);
    }
    validateVowelledText(errors, word.text, `${path}.text`);
    validatePicture(errors, word.picture, `${path}.picture`, assetExists);
    validateAudioKey(errors, word.audio, `${path}.audio`);
  });
}

function validateListenPick(errors, activity, path, assetExists) {
  validatePicture(errors, activity.picture, `${path}.picture`, assetExists);
  validatePrompt(errors, activity.prompt, `${path}.prompt`);
  validateChoices(errors, activity.choices, `${path}.choices`, 'picture', assetExists);
}

function validateTrace(errors, activity, path, assetExists) {
  validatePicture(errors, activity.picture, `${path}.picture`, assetExists);
  if (!requireArray(errors, activity.forms, `${path}.forms`)) {
    return;
  }
  if (activity.forms.length === 0) {
    addError(errors, `${path}.forms`, 'must contain at least one form');
  }
  const seen = new Set();
  activity.forms.forEach((form, index) => {
    const formPath = `${path}.forms[${index}]`;
    if (!requireObject(errors, form, formPath)) {
      return;
    }
    if (!TRACE_FORM_NAMES.includes(form.name)) {
      addError(
        errors,
        `${formPath}.name`,
        'must be "isolated", "initial", "middle", or "final"',
      );
    } else if (seen.has(form.name)) {
      addError(errors, `${formPath}.name`, `duplicate trace form: ${form.name}`);
    } else {
      seen.add(form.name);
    }
    if (requireObject(errors, form.start, `${formPath}.start`)) {
      if (!isFiniteNumber(form.start.x)) {
        addError(errors, `${formPath}.start.x`, 'must be a finite number');
      }
      if (!isFiniteNumber(form.start.y)) {
        addError(errors, `${formPath}.start.y`, 'must be a finite number');
      }
    }
    if (requireArray(errors, form.strokes, `${formPath}.strokes`)) {
      if (form.strokes.length === 0) {
        addError(errors, `${formPath}.strokes`, 'must contain at least one path');
      }
      form.strokes.forEach((stroke, strokeIndex) => {
        requireString(
          errors,
          stroke,
          `${formPath}.strokes[${strokeIndex}]`,
        );
      });
    }
  });
}

function validateBuildWord(errors, activity, path, assetExists, taught) {
  validatePicture(errors, activity.picture, `${path}.picture`, assetExists);
  validateVowelledText(errors, activity.word, `${path}.word`);
  validateTaughtLetters(errors, activity.word, `${path}.word`, taught);
  if (requireArray(errors, activity.letters, `${path}.letters`)) {
    if (activity.letters.length === 0) {
      addError(errors, `${path}.letters`, 'must contain at least one letter');
    }
    activity.letters.forEach((letter, index) => {
      validateTaughtLetters(errors, letter, `${path}.letters[${index}]`, taught);
    });
  }
}

function validateSoundPair(errors, pair, path) {
  if (!requireObject(errors, pair, path)) {
    return;
  }
  if (requireObject(errors, pair.short, `${path}.short`)) {
    validateSpokenSound(errors, pair.short.text, `${path}.short.text`);
    validateAudioKey(errors, pair.short.audio, `${path}.short.audio`);
  }
  if (requireObject(errors, pair.long, `${path}.long`)) {
    validateSpokenSound(errors, pair.long.text, `${path}.long.text`);
    validateAudioKey(errors, pair.long.audio, `${path}.long.audio`);
  }
}

function validateVowelsMadd(errors, activity, path, assetExists) {
  validatePicture(errors, activity.picture, `${path}.picture`, assetExists);
  if (!requireArray(errors, activity.pairs, `${path}.pairs`)) {
    return;
  }
  if (activity.pairs.length === 0) {
    addError(errors, `${path}.pairs`, 'must contain at least one short/long pair');
  }
  activity.pairs.forEach((pair, index) => {
    validateSoundPair(errors, pair, `${path}.pairs[${index}]`);
  });
}

const ACTIVITY_ENTRY_KEYS = Object.freeze(['type', 'data']);

function validateActivities(errors, activities, assetExists, taught) {
  if (!requireArray(errors, activities, 'lesson.activities')) {
    return;
  }
  const validators = {
    'listen-pick': validateListenPick,
    trace: validateTrace,
    'build-word': validateBuildWord,
    'vowels-madd': validateVowelsMadd,
  };
  const seen = new Map();
  activities.forEach((entry, index) => {
    const entryPath = `lesson.activities[${index}]`;
    if (!requireObject(errors, entry, entryPath)) {
      return;
    }
    for (const key of Object.keys(entry)) {
      if (!ACTIVITY_ENTRY_KEYS.includes(key)) {
        addError(
          errors,
          `${entryPath}.${key}`,
          'is not allowed: an activity entry has only "type" and "data"',
        );
      }
    }
    const type = entry.type;
    if (!isNonEmptyString(type)) {
      addError(errors, `${entryPath}.type`, 'must be a non-empty activity type');
      return;
    }
    if (!ACTIVITY_TYPES.includes(type)) {
      addError(errors, `${entryPath}.type`, `unknown activity type: ${type}`);
      return;
    }
    if (seen.has(type)) {
      addError(
        errors,
        `${entryPath}.type`,
        `duplicate activity: ${type} (already at ${seen.get(type)})`,
      );
      return;
    }
    seen.set(type, entryPath);
    const path = `${entryPath}.data`;
    if (!requireObject(errors, entry.data, path)) {
      return;
    }
    if (type === 'build-word') {
      validators[type](errors, entry.data, path, assetExists, taught);
    } else {
      validators[type](errors, entry.data, path, assetExists);
    }
  });
  for (const type of ACTIVITY_TYPES) {
    if (!seen.has(type)) {
      addError(errors, 'lesson.activities', `missing required activity: ${type}`);
    }
  }
}

function validateOrderWords(errors, question, path) {
  if (!requireArray(errors, question.words, `${path}.words`)) {
    return;
  }
  if (question.words.length < 2) {
    addError(errors, `${path}.words`, 'must contain at least two words');
  }
  question.words.forEach((word, index) => {
    const wordPath = `${path}.words[${index}]`;
    if (!requireObject(errors, word, wordPath)) {
      return;
    }
    validateVowelledText(errors, word.text, `${wordPath}.text`);
    if (word.audio !== undefined) {
      validateAudioKey(errors, word.audio, `${wordPath}.audio`);
    }
  });
}

function validateQuestion(errors, question, path, assetExists, taught, addId) {
  if (!requireObject(errors, question, path)) {
    return;
  }
  if (requireString(errors, question.id, `${path}.id`)) {
    addId(question.id, `${path}.id`);
  }
  validatePicture(errors, question.picture, `${path}.picture`, assetExists);
  if (isLetterCardPicture(question.picture)) {
    addError(
      errors,
      `${path}.picture`,
      `must not be a letter card that shows the answer: ${question.picture}`,
    );
  }

  if (!isNonEmptyString(question.type)) {
    addError(errors, `${path}.type`, 'must be a non-empty question type');
    return;
  }
  if (!QUESTION_TYPES.includes(question.type)) {
    addError(errors, `${path}.type`, `unknown question type: ${question.type}`);
    return;
  }

  if (CHOICE_QUESTION_TYPES.has(question.type)) {
    const kind = question.type === 'pick-letter-in-word' ? 'letter' : 'picture';
    if (question.type === 'listen-pick-picture') {
      validatePrompt(errors, question.prompt, `${path}.prompt`);
    } else {
      validateWordReference(errors, question.word, `${path}.word`);
    }
    validateChoices(
      errors,
      question.choices,
      `${path}.choices`,
      kind,
      assetExists,
      kind === 'picture',
    );
    if (question.type === 'pick-letter-in-word' && Array.isArray(question.choices)) {
      const wordLetters = baseLetters(question.word && question.word.text);
      question.choices.forEach((choice, index) => {
        if (!isPlainObject(choice)) {
          return;
        }
        if (
          choice.correct === false &&
          isArabicLetter(choice.letter) &&
          wordLetters.includes(choice.letter)
        ) {
          addError(
            errors,
            `${path}.choices[${index}].letter`,
            `wrong choice letter occurs in the word: ${choice.letter}`,
          );
        }
      });
    }
    return;
  }

  if (question.type === 'order-letters') {
    validateWordReference(errors, question.word, `${path}.word`);
    validateTaughtLetters(errors, question.word && question.word.text, `${path}.word.text`, taught);
    if (requireArray(errors, question.letters, `${path}.letters`)) {
      if (question.letters.length === 0) {
        addError(errors, `${path}.letters`, 'must contain at least one letter');
      }
      question.letters.forEach((letter, index) => {
        validateTaughtLetters(errors, letter, `${path}.letters[${index}]`, taught);
      });
    }
    return;
  }

  validateOrderWords(errors, question, path);
}

function validateQuiz(errors, quiz, assetExists, taught, addId) {
  if (!requireObject(errors, quiz, 'lesson.quiz')) {
    return;
  }
  if (!requireArray(errors, quiz.questions, 'lesson.quiz.questions')) {
    return;
  }
  if (quiz.questions.length === 0) {
    addError(errors, 'lesson.quiz.questions', 'must contain at least one question');
  }
  quiz.questions.forEach((question, index) => {
    validateQuestion(
      errors,
      question,
      `lesson.quiz.questions[${index}]`,
      assetExists,
      taught,
      addId,
    );
  });
}

export function reportLongVowelReliance(lesson, taughtLetters) {
  const report = [];
  try {
    if (!isPlainObject(lesson) || !Array.isArray(taughtLetters)) {
      return report;
    }
    const taught = collectTaughtLetters(taughtLetters);

    const addWord = (entry) => {
      const letters = untaughtAllowedLongVowels(
        taught,
        entry.text,
        entry.letters,
      );
      if (letters.length === 0) {
        return;
      }
      report.push({
        id: isNonEmptyString(entry.id) ? entry.id : null,
        text: typeof entry.text === 'string' ? entry.text : null,
        where: entry.where,
        letters,
      });
    };

    const activities = lesson.activities;
    if (Array.isArray(activities)) {
      activities.forEach((entry, index) => {
        if (!isPlainObject(entry) || entry.type !== 'build-word') {
          return;
        }
        const buildWord = entry.data;
        if (!isPlainObject(buildWord)) {
          return;
        }
        addWord({
          id: null,
          text: buildWord.word,
          where: `lesson.activities[${index}].data.word`,
          letters: buildWord.letters,
        });
      });
    }

    const quiz = lesson.quiz;
    if (isPlainObject(quiz) && Array.isArray(quiz.questions)) {
      quiz.questions.forEach((question, index) => {
        if (!isPlainObject(question) || question.type !== 'order-letters') {
          return;
        }
        const word = question.word;
        addWord({
          id: question.id,
          text: isPlainObject(word) ? word.text : null,
          where: `lesson.quiz.questions[${index}].word`,
          letters: question.letters,
        });
      });
    }
  } catch {
    return [];
  }
  return report;
}

export function validateLesson(lesson, options = {}) {
  const errors = [];
  try {
    const opts = isPlainObject(options) ? options : {};
    const taught = new Set();
    if (Array.isArray(opts.taughtLetters)) {
      for (const value of opts.taughtLetters) {
        for (const letter of baseLetters(value)) {
          taught.add(letter);
        }
      }
    }
    const assetExists =
      typeof opts.assetExists === 'function' ? opts.assetExists : null;

    if (!isPlainObject(lesson)) {
      addError(errors, 'lesson', 'must be an object');
      return errors;
    }

    const idEntries = [];
    const addId = (value, path) => {
      idEntries.push({ id: String(value).trim(), path });
    };

    if (requireString(errors, lesson.subject, 'lesson.subject')) {
      if (!isValidSubject(lesson.subject)) {
        addError(
          errors,
          'lesson.subject',
          `must be a short lowercase id (letters, digits, hyphen): ${lesson.subject}`,
        );
      }
    }

    if (requireString(errors, lesson.id, 'lesson.id')) {
      if (!isValidLessonId(lesson.id)) {
        addError(
          errors,
          'lesson.id',
          `must be a short lowercase id (letters, digits, hyphen): ${lesson.id}`,
        );
      } else {
        addId(lesson.id, 'lesson.id');
      }
    }

    if (!isArabicLetter(lesson.letter)) {
      addError(errors, 'lesson.letter', 'must be exactly one Arabic letter');
    }

    validateSounds(errors, lesson.sounds);
    validateWords(errors, lesson.words, assetExists, addId);
    validateActivities(errors, lesson.activities, assetExists, taught);
    validateQuiz(errors, lesson.quiz, assetExists, taught, addId);

    const seenIds = new Map();
    for (const entry of idEntries) {
      if (seenIds.has(entry.id)) {
        addError(
          errors,
          entry.path,
          `duplicate id "${entry.id}" (already used at ${seenIds.get(entry.id)})`,
        );
      } else {
        seenIds.set(entry.id, entry.path);
      }
    }
  } catch (error) {
    const message =
      error && typeof error.message === 'string' ? error.message : 'unknown error';
    addError(errors, 'lesson', `could not be validated: ${message}`);
  }
  return errors;
}
