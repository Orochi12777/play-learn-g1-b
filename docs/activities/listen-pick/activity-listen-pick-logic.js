// A lesson round today still defaults to three choices. Prep rounds may use four
// (the odd-one-out and match games), so the accepted range is three to four.
export const LISTEN_PICK_CHOICE_COUNT = 3;
export const LISTEN_PICK_CHOICE_MIN = 3;
export const LISTEN_PICK_CHOICE_MAX = 4;
export const WRONG_FEEDBACK = 'حاول مرة أخرى';
export const PRAISE = 'أحسنت!';
export const HAPPY_PICTURE = 'assets/happy.svg';

function isObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

// lesson.activities is the play-order list [{type, data}].
export function getListenPickActivity(lesson) {
  if (!isObject(lesson) || !Array.isArray(lesson.activities)) {
    return null;
  }
  const entry = lesson.activities.find(
    (item) => isObject(item) && item.type === 'listen-pick',
  );
  const activity = entry ? entry.data : null;
  return isObject(activity) ? activity : null;
}

function normaliseChoices(activity) {
  if (
    !Array.isArray(activity.choices) ||
    activity.choices.length < LISTEN_PICK_CHOICE_MIN ||
    activity.choices.length > LISTEN_PICK_CHOICE_MAX
  ) {
    return null;
  }
  const choices = [];
  let correctCount = 0;
  for (let index = 0; index < activity.choices.length; index += 1) {
    const choice = activity.choices[index];
    if (!isObject(choice) || typeof choice.picture !== 'string' || !choice.picture.trim()) {
      return null;
    }
    if (typeof choice.correct !== 'boolean') {
      return null;
    }
    if (choice.correct) {
      correctCount += 1;
    }
    choices.push({
      id: index,
      picture: choice.picture,
      correct: choice.correct,
    });
  }
  return correctCount === 1 ? choices : null;
}

export function shuffleChoices(choices, random = Math.random) {
  const result = Array.isArray(choices) ? choices.slice() : [];
  const next = typeof random === 'function' ? random : Math.random;
  for (let index = result.length - 1; index > 0; index -= 1) {
    let value = 0;
    try {
      value = Number(next());
    } catch {
      value = 0;
    }
    if (!Number.isFinite(value) || value < 0) {
      value = 0;
    } else if (value >= 1) {
      value = 1 - Number.EPSILON;
    }
    const swapWith = Math.floor(value * (index + 1));
    const current = result[index];
    result[index] = result[swapWith];
    result[swapWith] = current;
  }
  return result;
}

export function createListenPickGame(input, { random = Math.random } = {}) {
  const activity = getListenPickActivity(input) || (isObject(input) ? input : null);
  if (!activity) {
    return null;
  }
  const normalised = normaliseChoices(activity);
  if (!normalised) {
    return null;
  }

  const ordered = shuffleChoices(normalised, random);
  let status = 'active';
  let feedback = null;

  function getChoices() {
    return ordered.map((choice) => ({ id: choice.id, picture: choice.picture }));
  }

  function getState() {
    return {
      status,
      feedback,
      picture: typeof activity.picture === 'string' ? activity.picture : null,
      prompt: isObject(activity.prompt) ? { ...activity.prompt } : null,
      choices: getChoices(),
    };
  }

  function choose(id) {
    if (status === 'done') {
      return { status: 'ignored', feedback };
    }
    const choice = ordered.find((entry) => entry.id === id);
    if (!choice) {
      return { status: 'ignored', feedback };
    }
    if (choice.correct) {
      status = 'done';
      feedback = 'correct';
      return {
        status: 'correct',
        feedback,
        praise: PRAISE,
        happyPicture: HAPPY_PICTURE,
      };
    }
    feedback = 'wrong';
    return {
      status: 'wrong',
      feedback,
      encouragement: WRONG_FEEDBACK,
    };
  }

  return { getChoices, getState, choose };
}

export const createListenPickActivity = createListenPickGame;
export const createListenPick = createListenPickGame;
