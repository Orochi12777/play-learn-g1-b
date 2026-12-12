// The fixed prep pack shape used by the family-apps content packs:
//   { version, groups: [{ id, games: [{ id, activities: [{ type, data }] }] }] }
// A prep game's activity data is either a listen-pick round:
//   { picture?, prompt: { kind: 'word' | 'question' | 'picture', text? },
//     choices: [{ picture, correct }] }
// A word needs a picture and text; a question needs text but its picture is
// optional; a picture prompt needs a picture and is silent (no text). Every
// round has three or four choices with exactly one right choice.
//
// ... or an order-pictures round:
//   { prompt: { kind: 'question', text }, pictures: [p1, p2, ...] }
// There are three or four pictures in the right order, all existing and
// distinct, and the prompt has a clip.
//
// ... or a trace round (game G6 «أتتبّع»), either a lesson shape or a prep
// shape:
//   { picture?, prompt?: { kind: 'question', text }, forms: [{ name, start, strokes }] }
// The picture and prompt are optional; forms is non-empty, every form has a
// name, a finite start and at least one drawable path stroke. If present, the
// prompt has a clip and the picture exists.
//
// An unknown type is refused here, so a future type has to be added to
// PREP_ACTIVITY_TYPES and to the registry first.
export const PREP_VERSION = 1;
export const PREP_ACTIVITY_TYPES = Object.freeze([
  'listen-pick',
  'order-pictures',
  'trace',
  'story',
]);
export const PREP_PROMPT_KINDS = Object.freeze(['word', 'question', 'picture']);
export const PREP_CHOICE_MIN = 3;
export const PREP_CHOICE_MAX = 4;
export const PREP_CHOICE_COUNT = Object.freeze([PREP_CHOICE_MIN, PREP_CHOICE_MAX]);
export const PREP_ORDER_PICTURES_MIN = 3;
export const PREP_ORDER_PICTURES_MAX = 4;
export const PREP_ORDER_PICTURES_COUNT = Object.freeze([
  PREP_ORDER_PICTURES_MIN,
  PREP_ORDER_PICTURES_MAX,
]);
export const PREP_STORY_PANELS_MIN = 3;
export const PREP_STORY_PANELS_MAX = 4;
export const PREP_STORY_QUESTION_COUNT = 3;
export const PREP_STORY_PANELS_COUNT = Object.freeze([
  PREP_STORY_PANELS_MIN,
  PREP_STORY_PANELS_MAX,
]);

const ACTIVITY_TYPES = new Set(PREP_ACTIVITY_TYPES);
const PROMPT_KINDS = new Set(PREP_PROMPT_KINDS);

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isNonEmptyString(value) {
  return typeof value === 'string' && value.trim().length > 0;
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
  const variants = [text];
  const stripped = String(text).trim().replace(/[.!?؟،,…]+$/u, '').trim();
  if (stripped && stripped !== text) {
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

function validateOrderPicturesRound(
  round,
  where,
  { pictureExists, clipExists },
  errors,
) {
  if (!isPlainObject(round)) {
    errors.push(`${where}: round must be an object`);
    return;
  }

  const prompt = isPlainObject(round.prompt) ? round.prompt : null;
  if (!prompt) {
    errors.push(`${where}.prompt: must be an object`);
  } else {
    if (prompt.kind !== 'question') {
      errors.push(`${where}.prompt.kind: must be "question"`);
    }
    if (!isNonEmptyString(prompt.text)) {
      errors.push(`${where}.prompt.text: must be a non-empty string`);
    } else {
      checkClip(prompt.text, `${where}.prompt`, clipExists, errors);
    }
  }

  if (
    !Array.isArray(round.pictures) ||
    !PREP_ORDER_PICTURES_COUNT.includes(round.pictures.length)
  ) {
    errors.push(
      `${where}.pictures: must have ${PREP_ORDER_PICTURES_MIN} or ${PREP_ORDER_PICTURES_MAX} pictures`,
    );
    return;
  }
  const seen = new Set();
  round.pictures.forEach((picture, index) => {
    const at = `${where}.pictures[${index}]`;
    checkPicture(picture, at, pictureExists, errors);
    if (isNonEmptyString(picture)) {
      if (seen.has(picture)) {
        errors.push(`${at}: duplicate picture: ${picture}`);
      } else {
        seen.add(picture);
      }
    }
  });
}


function isFiniteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

// True when the string is a path the trace judge understands: a leading
// moveto followed by SVG commands with the right number of finite arguments.
function isDrawablePath(value) {
  if (typeof value !== 'string' || value.trim() === '') {
    return false;
  }
  const text = value.trim();
  const tokens = [];
  let index = 0;
  while (index < text.length) {
    const char = text[index];
    if (/[\s,]/.test(char)) {
      index += 1;
      continue;
    }
    if (/[MmLlHhVvCcSsQqTtAaZz]/.test(char)) {
      tokens.push({ type: 'command', value: char });
      index += 1;
      continue;
    }
    const number =
      /^[+-]?(?:(?:\d+\.\d*)|(?:\.\d+)|(?:\d+))(?:[eE][+-]?\d+)?/.exec(
        text.slice(index),
      );
    if (!number) {
      return false;
    }
    const parsed = Number(number[0]);
    if (!Number.isFinite(parsed)) {
      return false;
    }
    tokens.push({ type: 'number', value: parsed });
    index += number[0].length;
  }
  if (tokens.length === 0) {
    return false;
  }

  const arity = {
    M: 2,
    L: 2,
    H: 1,
    V: 1,
    C: 6,
    S: 4,
    Q: 4,
    T: 2,
    A: 7,
    Z: 0,
  };

  let cursor = 0;
  let command = null;
  let sawMove = false;
  while (cursor < tokens.length) {
    if (tokens[cursor].type === 'command') {
      command = tokens[cursor].value;
      cursor += 1;
    } else if (command === null) {
      return false;
    }
    if (command === null) {
      return false;
    }
    const upper = command.toUpperCase();
    const expected = arity[upper];
    if (expected === undefined) {
      return false;
    }
    if (upper === 'Z') {
      if (cursor < tokens.length && tokens[cursor].type === 'number') {
        return false;
      }
      command = null;
      continue;
    }
    if (cursor + expected > tokens.length) {
      return false;
    }
    for (let step = 0; step < expected; step += 1) {
      if (tokens[cursor + step].type !== 'number') {
        return false;
      }
    }
    cursor += expected;
    if (!sawMove) {
      if (upper !== 'M') {
        return false;
      }
      sawMove = true;
    }
  }
  return sawMove;
}

function validateTraceRound(
  round,
  where,
  { pictureExists, clipExists },
  errors,
) {
  if (!isPlainObject(round)) {
    errors.push(`${where}: round must be an object`);
    return;
  }

  if (round.picture !== undefined && round.picture !== null) {
    checkPicture(round.picture, `${where}.picture`, pictureExists, errors);
  }

  if (round.prompt !== undefined && round.prompt !== null) {
    const prompt = round.prompt;
    if (!isPlainObject(prompt)) {
      errors.push(`${where}.prompt: must be an object`);
    } else {
      if (prompt.kind !== 'question') {
        errors.push(`${where}.prompt.kind: must be "question"`);
      }
      if (!isNonEmptyString(prompt.text)) {
        errors.push(`${where}.prompt.text: must be a non-empty string`);
      } else {
        checkClip(prompt.text, `${where}.prompt`, clipExists, errors);
      }
    }
  }

  if (!Array.isArray(round.forms) || round.forms.length === 0) {
    errors.push(`${where}.forms: must be a non-empty list`);
    return;
  }
  round.forms.forEach((form, formIndex) => {
    const at = `${where}.forms[${formIndex}]`;
    if (!isPlainObject(form)) {
      errors.push(`${at}: form must be an object`);
      return;
    }
    if (!isNonEmptyString(form.name)) {
      errors.push(`${at}.name: must be a non-empty string`);
    }
    if (
      !isPlainObject(form.start) ||
      !isFiniteNumber(form.start.x) ||
      !isFiniteNumber(form.start.y)
    ) {
      errors.push(`${at}.start: must have finite x and y`);
    }
    if (!Array.isArray(form.strokes) || form.strokes.length === 0) {
      errors.push(`${at}.strokes: must have at least one stroke`);
      return;
    }
    form.strokes.forEach((stroke, strokeIndex) => {
      if (!isDrawablePath(stroke)) {
        errors.push(`${at}.strokes[${strokeIndex}]: must be a path the app can draw`);
      }
    });
  });
}

function validateStoryRound(
  round,
  where,
  { pictureExists, clipExists },
  errors,
) {
  if (!isPlainObject(round)) {
    errors.push(`${where}: round must be an object`);
    return;
  }

  const panels = Array.isArray(round.panels) ? round.panels : null;
  if (!panels || !PREP_STORY_PANELS_COUNT.includes(panels.length)) {
    errors.push(
      `${where}.panels: must have ${PREP_STORY_PANELS_MIN} or ${PREP_STORY_PANELS_MAX} panels`,
    );
  } else {
    panels.forEach((panel, index) => {
      const at = `${where}.panels[${index}]`;
      if (!isPlainObject(panel)) {
        errors.push(`${at}: panel must be an object`);
        return;
      }
      checkPicture(panel.picture, `${at}.picture`, pictureExists, errors);
      if (!isNonEmptyString(panel.text)) {
        errors.push(`${at}.text: must be a non-empty string`);
      } else {
        checkClip(panel.text, at, clipExists, errors);
      }
    });
  }

  const questions = Array.isArray(round.questions) ? round.questions : null;
  if (!questions || questions.length !== PREP_STORY_QUESTION_COUNT) {
    errors.push(
      `${where}.questions: must have exactly ${PREP_STORY_QUESTION_COUNT} questions`,
    );
    return;
  }
  questions.forEach((question, index) => {
    const at = `${where}.questions[${index}]`;
    if (!isPlainObject(question)) {
      errors.push(`${at}: question must be an object`);
      return;
    }
    const prompt = isPlainObject(question.prompt) ? question.prompt : null;
    if (!prompt) {
      errors.push(`${at}.prompt: must be an object`);
    } else if (prompt.kind !== 'question') {
      errors.push(`${at}.prompt.kind: must be "question"`);
    }
    validateRound(question, at, { pictureExists, clipExists }, errors);
  });
}

function validateRound(round, where, { pictureExists, clipExists }, errors) {
  if (!isPlainObject(round)) {
    errors.push(`${where}: round must be an object`);
    return;
  }

  const prompt = isPlainObject(round.prompt) ? round.prompt : null;
  const kind = prompt ? prompt.kind : null;
  const pictureOptional = kind === 'question';
  const hasRoundPicture = round.picture !== undefined && round.picture !== null;
  if (!pictureOptional || hasRoundPicture) {
    checkPicture(round.picture, `${where}.picture`, pictureExists, errors);
  }

  if (!prompt) {
    errors.push(`${where}.prompt: must be an object`);
  } else {
    if (!PROMPT_KINDS.has(kind)) {
      errors.push(`${where}.prompt.kind: must be "word", "question" or "picture"`);
    }
    const hasText = isNonEmptyString(prompt.text);
    if (kind === 'picture') {
      if (hasText) {
        errors.push(`${where}.prompt.text: a "picture" prompt must not have text`);
      }
    } else if (!hasText) {
      errors.push(`${where}.prompt.text: must be a non-empty string`);
    } else {
      checkClip(prompt.text, `${where}.prompt`, clipExists, errors);
    }
  }

  if (
    !Array.isArray(round.choices) ||
    !PREP_CHOICE_COUNT.includes(round.choices.length)
  ) {
    errors.push(
      `${where}.choices: must have ${PREP_CHOICE_MIN} or ${PREP_CHOICE_MAX} choices`,
    );
    return;
  }
  let correctCount = 0;
  round.choices.forEach((choice, index) => {
    const at = `${where}.choices[${index}]`;
    if (!isPlainObject(choice)) {
      errors.push(`${at}: choice must be an object`);
      return;
    }
    checkPicture(choice.picture, `${at}.picture`, pictureExists, errors);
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

export function validatePrep(
  data,
  { pictureExists = () => true, clipExists = () => true } = {},
) {
  const errors = [];
  const options = {
    pictureExists: typeof pictureExists === 'function' ? pictureExists : () => true,
    clipExists: typeof clipExists === 'function' ? clipExists : () => true,
  };

  if (!isPlainObject(data)) {
    return { ok: false, errors: ['prep: data must be an object'] };
  }
  if (data.version !== PREP_VERSION) {
    errors.push(`prep.version: must be ${PREP_VERSION}`);
  }
  if (!Array.isArray(data.groups)) {
    errors.push('prep.groups: must be a list');
    return { ok: false, errors };
  }

  const groupIds = new Set();
  const gameIds = new Set();
  data.groups.forEach((group, groupIndex) => {
    const groupWhere = `prep.groups[${groupIndex}]`;
    if (!isPlainObject(group)) {
      errors.push(`${groupWhere}: group must be an object`);
      return;
    }
    if (!isNonEmptyString(group.id)) {
      errors.push(`${groupWhere}.id: must be a non-empty string`);
    } else if (groupIds.has(group.id)) {
      errors.push(`${groupWhere}.id: duplicate group id: ${group.id}`);
    } else {
      groupIds.add(group.id);
    }
    if (!Array.isArray(group.games)) {
      errors.push(`${groupWhere}.games: must be a list`);
      return;
    }
    group.games.forEach((game, gameIndex) => {
      const gameWhere = `${groupWhere}.games[${gameIndex}]`;
      if (!isPlainObject(game)) {
        errors.push(`${gameWhere}: game must be an object`);
        return;
      }
      if (!isNonEmptyString(game.id)) {
        errors.push(`${gameWhere}.id: must be a non-empty string`);
      } else if (gameIds.has(game.id)) {
        errors.push(`${gameWhere}.id: duplicate game id: ${game.id}`);
      } else {
        gameIds.add(game.id);
      }
      if (game.picture !== undefined) {
        checkPicture(game.picture, `${gameWhere}.picture`, pictureExists, errors);
      }
      if (!Array.isArray(game.activities) || game.activities.length === 0) {
        errors.push(`${gameWhere}.activities: must be a non-empty list`);
        return;
      }
      game.activities.forEach((activity, activityIndex) => {
        const activityWhere = `${gameWhere}.activities[${activityIndex}]`;
        if (!isPlainObject(activity)) {
          errors.push(`${activityWhere}: activity must be an object`);
          return;
        }
        if (!isNonEmptyString(activity.type)) {
          errors.push(`${activityWhere}.type: must be a non-empty string`);
          return;
        }
        if (!ACTIVITY_TYPES.has(activity.type)) {
          errors.push(`${activityWhere}.type: unknown prep activity type: ${activity.type}`);
          return;
        }
        const validateActivity =
          activity.type === 'order-pictures'
            ? validateOrderPicturesRound
            : activity.type === 'trace'
              ? validateTraceRound
              : activity.type === 'story'
                ? validateStoryRound
                : validateRound;
        validateActivity(activity.data, `${activityWhere}.data`, options, errors);
      });
    });
  });

  return { ok: errors.length === 0, errors };
}

export const validatePrepData = validatePrep;
