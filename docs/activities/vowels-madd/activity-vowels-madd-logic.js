export const PRAISE = 'أحسنت!';
export const WRONG_FEEDBACK = 'حاول مرة أخرى';
export const HAPPY_PICTURE = 'assets/happy.svg';
export const SHORT_KIND = 'short';
export const LONG_KIND = 'long';
export const CHOICE_KINDS = Object.freeze([SHORT_KIND, LONG_KIND]);

function isObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function isNonEmptyString(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

// lesson.activities is the play-order list [{type, data}].
export function getVowelsMaddActivity(lesson) {
  if (!isObject(lesson) || !Array.isArray(lesson.activities)) {
    return null;
  }
  const entry = lesson.activities.find(
    (item) => isObject(item) && item.type === 'vowels-madd',
  );
  const activity = entry ? entry.data : null;
  return isObject(activity) ? activity : null;
}

function normaliseSound(sound) {
  if (!isObject(sound) || !isNonEmptyString(sound.audio)) {
    return null;
  }
  return {
    audio: sound.audio,
    text: isNonEmptyString(sound.text) ? sound.text : null,
  };
}

function normaliseActivity(activity) {
  if (!isObject(activity) || !isNonEmptyString(activity.picture)) {
    return null;
  }
  if (!Array.isArray(activity.pairs) || activity.pairs.length === 0) {
    return null;
  }
  const pairs = [];
  for (const pair of activity.pairs) {
    if (!isObject(pair)) {
      return null;
    }
    const short = normaliseSound(pair.short);
    const long = normaliseSound(pair.long);
    if (!short || !long) {
      return null;
    }
    pairs.push({ short, long });
  }
  return { picture: activity.picture, pairs };
}

function randomValue(random) {
  let value = 0;
  try {
    value = Number(random());
  } catch {
    value = 0;
  }
  if (!Number.isFinite(value) || value < 0) {
    return 0;
  }
  if (value >= 1) {
    return 1 - Number.EPSILON;
  }
  return value;
}

function chooseTarget(random) {
  return randomValue(random) < 0.5 ? SHORT_KIND : LONG_KIND;
}

function shuffled(values, random) {
  const result = values.slice();
  for (let index = result.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(randomValue(random) * (index + 1));
    const value = result[index];
    result[index] = result[swap];
    result[swap] = value;
  }
  return result;
}

export function createVowelsMaddMarks(input, { random = Math.random } = {}) {
  const activity = getVowelsMaddActivity(input) || (isObject(input) ? input : null);
  if (!activity) {
    return null;
  }
  const normalised = normaliseActivity(activity);
  if (!normalised) {
    return null;
  }

  const next = typeof random === 'function' ? random : Math.random;
  const choices = [];
  const seen = new Set();
  for (const pair of normalised.pairs) {
    const text = pair.short.text;
    if (!isNonEmptyString(text) || seen.has(text)) {
      continue;
    }
    seen.add(text);
    choices.push({ text, audio: pair.short.audio });
  }
  if (choices.length === 0) {
    return null;
  }

  const rounds = shuffled(
    choices.map((_, index) => index),
    next,
  );
  let index = 0;
  let status = 'active';
  let feedback = null;

  function detail(roundIndex) {
    const sound = choices[rounds[roundIndex]];
    return {
      index: roundIndex,
      count: rounds.length,
      text: sound.text,
      audio: sound.audio,
      choices: choices.map((choice) => choice.text),
    };
  }

  function getState() {
    return {
      status,
      feedback,
      ...detail(index),
    };
  }

  function getCurrent() {
    return detail(index);
  }

  function ignore() {
    return { status: 'ignored', feedback };
  }

  function answer(text) {
    if (status === 'done') {
      return ignore();
    }
    if (!isNonEmptyString(text)) {
      return ignore();
    }
    const current = detail(index);
    if (text !== current.text) {
      feedback = 'wrong';
      return {
        status: 'wrong',
        feedback,
        ...current,
      };
    }

    feedback = null;
    if (index === rounds.length - 1) {
      status = 'done';
      feedback = 'correct';
      return {
        status: 'complete',
        feedback,
        ...current,
      };
    }

    index += 1;
    return {
      status: 'next',
      feedback,
      ...detail(index),
    };
  }

  return { getState, getCurrent, answer };
}

export function createVowelsMaddGame(input, { random = Math.random } = {}) {
  const activity = getVowelsMaddActivity(input) || (isObject(input) ? input : null);
  if (!activity) {
    return null;
  }
  const normalised = normaliseActivity(activity);
  if (!normalised) {
    return null;
  }

  const next = typeof random === 'function' ? random : Math.random;
  const pairs = normalised.pairs;
  const targets = pairs.map(() => chooseTarget(next));
  let index = 0;
  let status = 'active';
  let feedback = null;

  function detail(pairIndex) {
    const target = targets[pairIndex];
    const sound = pairs[pairIndex][target];
    return {
      pairIndex,
      pairCount: pairs.length,
      target,
      audio: sound.audio,
      text: sound.text,
    };
  }

  function getState() {
    return {
      status,
      feedback,
      picture: normalised.picture,
      ...detail(index),
    };
  }

  function getCurrent() {
    return detail(index);
  }

  function ignore() {
    return { status: 'ignored', feedback };
  }

  function answer(kind) {
    if (status === 'done') {
      return ignore();
    }
    if (kind !== SHORT_KIND && kind !== LONG_KIND) {
      return ignore();
    }
    const current = detail(index);
    if (kind !== current.target) {
      feedback = 'wrong';
      return {
        status: 'wrong',
        feedback,
        encouragement: WRONG_FEEDBACK,
        ...current,
      };
    }

    feedback = null;
    if (index === pairs.length - 1) {
      status = 'done';
      feedback = 'correct';
      return {
        status: 'complete',
        feedback,
        ...current,
        praise: PRAISE,
        happyPicture: HAPPY_PICTURE,
      };
    }

    index += 1;
    return {
      status: 'next',
      feedback,
      ...detail(index),
    };
  }

  return { getState, getCurrent, answer };
}

export const createVowelsMaddActivity = createVowelsMaddGame;
export const createVowelsMadd = createVowelsMaddGame;
