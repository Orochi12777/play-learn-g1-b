import { ALWAYS_ALLOWED_LONG_VOWELS } from './lesson-schema.js';

export const UNITS_VERSION = 1;
export const UNIT_ACTIVITY_TYPES = Object.freeze([
  'chant',
  'story',
  'listen-pick',
  'build-word',
]);

const ACTIVITY_TYPE_SET = new Set(UNIT_ACTIVITY_TYPES);
const ARABIC_LETTER = /[\u0621-\u064a]/;
const HARAKA = /[\u064b-\u0652\u0670]/;
const MARKS = /[\u064b-\u0652\u0670\u0640]/g;
const KNOWN_LESSON_LETTERS = Object.freeze({
  'u1-meem': 'م',
  'u1-baa': 'ب',
  'u1-laam': 'ل',
  'u1-daal': 'د',
  'u1-noon': 'ن',
  'u1-raa': 'ر',
  'u2-saad': 'ص',
  'u2-faa': 'ف',
  'u2-seen': 'س',
  'u2-qaaf': 'ق',
  'u2-taa': 'ت',
  'u2-haa': 'ح',
  'u3-alif': 'أ',
  'u3-ttaa': 'ط',
  'u3-zaay': 'ز',
  'u3-waaw': 'و',
  'u3-jeem': 'ج',
  'u3-sheen': 'ش',
});
const KNOWN_SUFFIX_LETTERS = Object.freeze({
  meem: 'م',
  baa: 'ب',
  laam: 'ل',
  daal: 'د',
  noon: 'ن',
  raa: 'ر',
  saad: 'ص',
  faa: 'ف',
  seen: 'س',
  qaaf: 'ق',
  taa: 'ت',
  haa: 'ح',
  alif: 'أ',
  ttaa: 'ط',
  zaay: 'ز',
  waaw: 'و',
  jeem: 'ج',
  sheen: 'ش',
});

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function isNonEmptyString(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function stripMarks(value) {
  return String(value).replace(MARKS, '');
}

function baseLetters(value) {
  if (typeof value !== 'string') {
    return [];
  }
  return Array.from(stripMarks(value)).filter((letter) => ARABIC_LETTER.test(letter));
}

function hasVowelMark(value) {
  return typeof value === 'string' && HARAKA.test(value);
}

function lessonLetter(id) {
  if (typeof id !== 'string') {
    return null;
  }
  if (KNOWN_LESSON_LETTERS[id]) {
    return KNOWN_LESSON_LETTERS[id];
  }
  const short = id.includes('/') ? id.slice(id.lastIndexOf('/') + 1) : id;
  if (KNOWN_LESSON_LETTERS[short]) {
    return KNOWN_LESSON_LETTERS[short];
  }
  const suffix = short.includes('-') ? short.slice(short.lastIndexOf('-') + 1) : short;
  return KNOWN_SUFFIX_LETTERS[suffix] || null;
}

function normaliseCatalogue(lessonIds) {
  let entries = null;
  if (Array.isArray(lessonIds)) {
    entries = lessonIds;
  } else if (isPlainObject(lessonIds) && Array.isArray(lessonIds.lessons)) {
    entries = lessonIds.lessons;
  } else if (isPlainObject(lessonIds)) {
    entries = Object.entries(lessonIds).map(([id, value]) => {
      if (typeof value === 'string') {
        return { id, letter: value };
      }
      if (isPlainObject(value)) {
        return { ...value, id: isNonEmptyString(value.id) ? value.id : id };
      }
      return { id };
    });
  }
  if (!entries) {
    return null;
  }
  return entries.map((entry) => {
    if (isNonEmptyString(entry)) {
      return { id: entry, letter: lessonLetter(entry) };
    }
    if (!isPlainObject(entry)) {
      return { id: null, letter: null };
    }
    const id = isNonEmptyString(entry.id)
      ? entry.id
      : isNonEmptyString(entry.lessonId)
        ? entry.lessonId
        : null;
    if (!id) {
      return { id: null, letter: null };
    }
    const letter = isNonEmptyString(entry.letter) ? entry.letter : lessonLetter(id);
    return { id, letter };
  });
}

function checkPicture(path, where, pictureExists, errors) {
  if (!isNonEmptyString(path)) {
    errors.push(`${where}: picture must be a non-empty string`);
    return;
  }
  let exists = false;
  try {
    exists = pictureExists(path) === true;
  } catch {
    exists = false;
  }
  if (!exists) {
    errors.push(`${where}: picture does not exist: ${path}`);
  }
}

function clipVariants(text) {
  const raw = typeof text === 'string' ? text : '';
  const variants = [raw];
  const stripped = raw.trim().replace(/[.!?؟،,…]+$/u, '').trim();
  if (stripped && stripped !== raw) {
    variants.push(stripped);
  }
  return variants;
}

function checkClip(text, where, clipExists, errors) {
  let hasClip = false;
  for (const variant of clipVariants(text)) {
    try {
      if (clipExists(variant) === true) {
        hasClip = true;
        break;
      }
    } catch {
      hasClip = false;
    }
  }
  if (!hasClip) {
    errors.push(`${where}: no clip for: ${text}`);
  }
}

function checkTaught(value, where, taught, errors) {
  if (typeof value !== 'string') {
    errors.push(`${where}: must be a string containing letters`);
    return;
  }
  const letters = baseLetters(value);
  if (letters.length === 0) {
    errors.push(`${where}: must contain at least one letter`);
    return;
  }
  for (const letter of letters) {
    if (ALWAYS_ALLOWED_LONG_VOWELS.includes(letter) || taught.has(letter)) {
      continue;
    }
    errors.push(`${where}: uses a letter not taught yet: ${letter}`);
  }
}

function isValidChant(data) {
  if (!isPlainObject(data) || !Array.isArray(data.lines)) {
    return false;
  }
  if (data.lines.length < 3 || data.lines.length > 6) {
    return false;
  }
  return data.lines.every(
    (line) =>
      isPlainObject(line) &&
      isNonEmptyString(line.text) &&
      isNonEmptyString(line.picture),
  );
}

function isValidStory(data) {
  if (!isPlainObject(data) || !Array.isArray(data.panels)) {
    return false;
  }
  if (data.panels.length < 3 || data.panels.length > 4) {
    return false;
  }
  for (const panel of data.panels) {
    if (
      !isPlainObject(panel) ||
      !isNonEmptyString(panel.picture) ||
      !isNonEmptyString(panel.text)
    ) {
      return false;
    }
  }
  if (!Array.isArray(data.questions) || data.questions.length !== 3) {
    return false;
  }
  for (const question of data.questions) {
    if (!isPlainObject(question)) {
      return false;
    }
    const prompt = isPlainObject(question.prompt) ? question.prompt : null;
    if (!prompt || prompt.kind !== 'question' || !isNonEmptyString(prompt.text)) {
      return false;
    }
    if (
      !Array.isArray(question.choices) ||
      question.choices.length < 3 ||
      question.choices.length > 4
    ) {
      return false;
    }
    let correctCount = 0;
    for (const choice of question.choices) {
      if (
        !isPlainObject(choice) ||
        !isNonEmptyString(choice.picture) ||
        typeof choice.correct !== 'boolean'
      ) {
        return false;
      }
      if (choice.correct) {
        correctCount += 1;
      }
    }
    if (correctCount !== 1) {
      return false;
    }
  }
  return true;
}

function validateChant(data, where, context, errors) {
  if (!isValidChant(data)) {
    errors.push(`${where}: invalid chant data`);
  }
  if (data.picture !== undefined && data.picture !== null) {
    checkPicture(data.picture, `${where}.picture`, context.pictureExists, errors);
  }
  if (Array.isArray(data.lines)) {
    data.lines.forEach((line, index) => {
      const at = `${where}.lines[${index}]`;
      if (!isPlainObject(line)) {
        return;
      }
      checkPicture(line.picture, `${at}.picture`, context.pictureExists, errors);
      if (isNonEmptyString(line.text)) {
        checkClip(line.text, at, context.clipExists, errors);
      } else {
        errors.push(`${at}.text: must be a non-empty string`);
      }
    });
  }
}

function validateStory(data, where, context, errors) {
  if (!isValidStory(data)) {
    errors.push(`${where}: invalid story data`);
  }
  if (Array.isArray(data.panels)) {
    data.panels.forEach((panel, index) => {
      const at = `${where}.panels[${index}]`;
      if (!isPlainObject(panel)) {
        return;
      }
      checkPicture(panel.picture, `${at}.picture`, context.pictureExists, errors);
      if (isNonEmptyString(panel.text)) {
        checkClip(panel.text, at, context.clipExists, errors);
      } else {
        errors.push(`${at}.text: must be a non-empty string`);
      }
    });
  }
  if (Array.isArray(data.questions)) {
    data.questions.forEach((question, index) => {
      const at = `${where}.questions[${index}]`;
      if (!isPlainObject(question)) {
        return;
      }
      const prompt = isPlainObject(question.prompt) ? question.prompt : null;
      if (!prompt) {
        errors.push(`${at}.prompt: must be an object`);
      } else if (isNonEmptyString(prompt.text)) {
        checkClip(prompt.text, `${at}.prompt`, context.clipExists, errors);
      } else {
        errors.push(`${at}.prompt.text: must be a non-empty string`);
      }
      if (Array.isArray(question.choices)) {
        question.choices.forEach((choice, choiceIndex) => {
          const choiceAt = `${at}.choices[${choiceIndex}]`;
          if (!isPlainObject(choice)) {
            errors.push(`${choiceAt}: choice must be an object`);
            return;
          }
          checkPicture(choice.picture, `${choiceAt}.picture`, context.pictureExists, errors);
        });
      }
    });
  }
}

function validateListenPick(data, where, context, errors) {
  const prompt = isPlainObject(data.prompt) ? data.prompt : null;
  if (!prompt) {
    errors.push(`${where}.prompt: must be an object`);
  } else {
    if (prompt.kind !== 'letter' && prompt.kind !== 'word') {
      errors.push(`${where}.prompt.kind: must be "letter" or "word"`);
    }
    if (!isNonEmptyString(prompt.text)) {
      errors.push(`${where}.prompt.text: must be a non-empty string`);
    } else {
      if (!hasVowelMark(prompt.text)) {
        errors.push(`${where}.prompt.text: text must be vowelled: ${prompt.text}`);
      }
      checkClip(prompt.text, `${where}.prompt`, context.clipExists, errors);
    }
  }
  checkPicture(data.picture, `${where}.picture`, context.pictureExists, errors);
  if (!Array.isArray(data.choices) || data.choices.length !== 3) {
    errors.push(`${where}.choices: must have exactly 3 choices`);
  }
  if (!Array.isArray(data.choices)) {
    return;
  }
  let correctCount = 0;
  data.choices.forEach((choice, index) => {
    const at = `${where}.choices[${index}]`;
    if (!isPlainObject(choice)) {
      errors.push(`${at}: choice must be an object`);
      return;
    }
    checkPicture(choice.picture, `${at}.picture`, context.pictureExists, errors);
    if (typeof choice.correct !== 'boolean') {
      errors.push(`${at}.correct: must be true or false`);
    } else if (choice.correct) {
      correctCount += 1;
    }
  });
  if (correctCount !== 1) {
    errors.push(`${where}.choices: exactly one choice must be correct`);
  }
}

function validateBuildWord(data, where, context, taught, errors) {
  checkPicture(data.picture, `${where}.picture`, context.pictureExists, errors);
  if (!isNonEmptyString(data.word)) {
    errors.push(`${where}.word: must be a non-empty word`);
  } else {
    if (!hasVowelMark(data.word)) {
      errors.push(`${where}.word: word must be vowelled: ${data.word}`);
    }
    checkClip(data.word, `${where}.word`, context.clipExists, errors);
    checkTaught(data.word, `${where}.word`, taught, errors);
  }
  if (!Array.isArray(data.letters) || data.letters.length === 0) {
    errors.push(`${where}.letters: must be a non-empty list`);
    return;
  }
  const wordLetters = baseLetters(data.word);
  if (wordLetters.length > 0 && data.letters.length !== wordLetters.length) {
    errors.push(`${where}.letters: must match the word's letters`);
  }
  data.letters.forEach((letter, index) => {
    const at = `${where}.letters[${index}]`;
    if (!isNonEmptyString(letter)) {
      errors.push(`${at}: must be a non-empty string`);
      return;
    }
    checkTaught(letter, at, taught, errors);
    const base = baseLetters(letter);
    if (base.length !== 1) {
      errors.push(`${at}: must be exactly one letter`);
    } else if (
      wordLetters.length === data.letters.length &&
      base[0] !== wordLetters[index]
    ) {
      errors.push(`${at}: does not match the word letter`);
    }
  });
}

function validateActivities(activities, where, context, taught, errors) {
  if (!Array.isArray(activities) || activities.length === 0) {
    errors.push(`${where}: must be a non-empty list`);
    return;
  }
  activities.forEach((entry, index) => {
    const at = `${where}[${index}]`;
    if (!isPlainObject(entry)) {
      errors.push(`${at}: activity must be an object`);
      return;
    }
    if (!isNonEmptyString(entry.type)) {
      errors.push(`${at}.type: must be a non-empty activity type`);
      return;
    }
    if (!ACTIVITY_TYPE_SET.has(entry.type)) {
      errors.push(`${at}.type: unknown activity type: ${entry.type}`);
      return;
    }
    const dataWhere = `${at}.data`;
    if (!isPlainObject(entry.data)) {
      errors.push(`${dataWhere}: must be an object`);
      return;
    }
    if (entry.type === 'chant') {
      validateChant(entry.data, dataWhere, context, errors);
    } else if (entry.type === 'story') {
      validateStory(entry.data, dataWhere, context, errors);
    } else if (entry.type === 'listen-pick') {
      validateListenPick(entry.data, dataWhere, context, errors);
    } else {
      validateBuildWord(entry.data, dataWhere, context, taught, errors);
    }
  });
}

function validateSection(section, where, context, taught, sectionIds, errors, unitId) {
  if (!isPlainObject(section)) {
    errors.push(`${where}: must be an object`);
    return;
  }
  if (!isNonEmptyString(section.id)) {
    errors.push(`${where}.id: must be a non-empty string`);
  } else if (sectionIds.has(section.id)) {
    errors.push(`${where}.id: duplicate opening or review id: ${section.id}`);
  } else {
    sectionIds.add(section.id);
  }
  checkPicture(section.picture, `${where}.picture`, context.pictureExists, errors);
  if (isNonEmptyString(unitId)) {
    const sticker = `assets/units/${unitId}-sticker.svg`;
    if (section.picture !== sticker) {
      errors.push(`${where}.picture: must be the unit's sticker: ${sticker}`);
    }
  }
  validateActivities(section.activities, `${where}.activities`, context, taught, errors);
}

export function validateUnits(data, options = {}) {
  const errors = [];
  const opts = isPlainObject(options) ? options : {};
  const hasPictureExists = typeof opts.pictureExists === 'function';
  const hasClipExists = typeof opts.clipExists === 'function';
  if (!hasPictureExists) {
    errors.push('units.options.pictureExists: must be a function');
  }
  if (!hasClipExists) {
    errors.push('units.options.clipExists: must be a function');
  }
  const pictureExists = hasPictureExists ? opts.pictureExists : () => false;
  const clipExists = hasClipExists ? opts.clipExists : () => false;
  const catalogue = normaliseCatalogue(opts.lessonIds);
  const catalogueList = catalogue || [];
  if (!catalogue) {
    errors.push('units.lessonIds: must be a list of lesson ids');
  }
  const lessonLetters = new Map();
  const catalogueIds = [];
  for (const entry of catalogueList) {
    if (!isPlainObject(entry) || !isNonEmptyString(entry.id)) {
      errors.push('units.lessonIds: every lesson id must be a non-empty string');
      continue;
    }
    if (catalogueIds.includes(entry.id)) {
      errors.push(`units.lessonIds: duplicate lesson id: ${entry.id}`);
      continue;
    }
    catalogueIds.push(entry.id);
    lessonLetters.set(entry.id, entry.letter);
  }

  if (!isPlainObject(data)) {
    return ['units: data must be an object'];
  }
  if (data.version !== UNITS_VERSION) {
    errors.push(`units.version: must be ${UNITS_VERSION}`);
  }
  if (!Array.isArray(data.units) || data.units.length === 0) {
    errors.push('units.units: must be a non-empty list');
    return errors;
  }

  const context = { pictureExists, clipExists };
  const unitIds = new Set();
  const sectionIds = new Set();
  const seenLessons = new Set();
  const assignedLessons = [];
  const taught = new Set();

  data.units.forEach((unit, unitIndex) => {
    const where = `units.units[${unitIndex}]`;
    if (!isPlainObject(unit)) {
      errors.push(`${where}: unit must be an object`);
      return;
    }
    if (!isNonEmptyString(unit.id)) {
      errors.push(`${where}.id: must be a non-empty string`);
    } else if (unitIds.has(unit.id)) {
      errors.push(`${where}.id: duplicate unit id: ${unit.id}`);
    } else {
      unitIds.add(unit.id);
    }
    if (!isNonEmptyString(unit.title)) {
      errors.push(`${where}.title: must be a non-empty string`);
    }

    if (!Array.isArray(unit.lessons) || unit.lessons.length === 0) {
      errors.push(`${where}.lessons: must be a non-empty list`);
    } else {
      let previousIndex = -1;
      unit.lessons.forEach((lessonId, lessonIndex) => {
        const at = `${where}.lessons[${lessonIndex}]`;
        if (!isNonEmptyString(lessonId)) {
          errors.push(`${at}: must be a non-empty lesson id`);
          return;
        }
        if (!lessonLetters.has(lessonId)) {
          errors.push(`${at}: lesson is not in the catalogue: ${lessonId}`);
        } else {
          const catalogueIndex = catalogueIds.indexOf(lessonId);
          if (catalogueIndex <= previousIndex) {
            errors.push(`${at}: lesson is not in the catalogue order: ${lessonId}`);
          }
          previousIndex = catalogueIndex;
          for (const letter of baseLetters(lessonLetters.get(lessonId))) {
            taught.add(letter);
          }
        }
        if (seenLessons.has(lessonId)) {
          errors.push(`${at}: lesson appears in more than one unit: ${lessonId}`);
        } else {
          seenLessons.add(lessonId);
        }
        assignedLessons.push(lessonId);
      });
    }

    validateSection(unit.opening, `${where}.opening`, context, taught, sectionIds, errors);
    validateSection(
      unit.review,
      `${where}.review`,
      context,
      taught,
      sectionIds,
      errors,
      unit.id,
    );
  });

  for (const lessonId of catalogueIds) {
    if (!seenLessons.has(lessonId)) {
      errors.push(`units.units: catalogue lesson is in no unit: ${lessonId}`);
    }
  }
  if (catalogueIds.length > 0) {
    const same =
      assignedLessons.length === catalogueIds.length &&
      assignedLessons.every((lessonId, index) => lessonId === catalogueIds[index]);
    if (!same) {
      errors.push('units.units: lessons must cover the catalogue in order');
    }
  }
  return errors;
}

function completedIdSet(completedLessonKeys, subject) {
  const ids = new Set();
  const keys = Array.isArray(completedLessonKeys)
    ? completedLessonKeys
    : completedLessonKeys instanceof Set
      ? [...completedLessonKeys]
      : [];
  for (const key of keys) {
    if (!isNonEmptyString(key)) {
      continue;
    }
    const slash = key.indexOf('/');
    if (slash >= 0 && slash < key.length - 1) {
      if (key.slice(0, slash) === subject) {
        ids.add(key.slice(slash + 1));
      }
    } else {
      ids.add(key);
    }
  }
  return ids;
}

export function unitState(
  units,
  completedLessonKeys,
  ownedUnitStickers,
  subject = 'ar1',
) {
  const list = Array.isArray(units) ? units : [];
  const wantedSubject = isNonEmptyString(subject) ? subject : 'ar1';
  const completed = completedIdSet(completedLessonKeys, wantedSubject);
  const stickers =
    ownedUnitStickers instanceof Set
      ? ownedUnitStickers
      : new Set(Array.isArray(ownedUnitStickers) ? ownedUnitStickers : []);
  const lessonList = (unit) =>
    isPlainObject(unit) && Array.isArray(unit.lessons) ? unit.lessons : [];
  const allDone = (lessons) =>
    lessons.every((lessonId) => typeof lessonId === 'string' && completed.has(lessonId));
  const anyDone = (lessons) =>
    lessons.some((lessonId) => typeof lessonId === 'string' && completed.has(lessonId));

  return list.map((unit, index) => {
    const lessons = lessonList(unit);
    const previous = index > 0 ? lessonList(list[index - 1]) : [];
    const reached =
      index === 0 ? true : allDone(previous) || anyDone(lessons);
    const reviewOpen = allDone(lessons);
    const stickerEarned =
      isPlainObject(unit) &&
      isNonEmptyString(unit.id) &&
      stickers.has(unit.id);
    return {
      id: isPlainObject(unit) ? unit.id : undefined,
      reached,
      reviewOpen,
      stickerEarned,
    };
  });
}
