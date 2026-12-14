export const CHANT_MIN_LINES = 3;
export const CHANT_MAX_LINES = 6;

function isObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function isNonEmptyString(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

export function normaliseChant(input) {
  const data = isObject(input) ? input : null;
  if (!data) {
    return null;
  }
  if (
    !Array.isArray(data.lines) ||
    data.lines.length < CHANT_MIN_LINES ||
    data.lines.length > CHANT_MAX_LINES
  ) {
    return null;
  }
  const lines = [];
  for (const line of data.lines) {
    if (
      !isObject(line) ||
      !isNonEmptyString(line.text) ||
      !isNonEmptyString(line.picture)
    ) {
      return null;
    }
    lines.push({ text: line.text, picture: line.picture });
  }
  return { lines };
}

export function createChantGame(input) {
  const normalised = normaliseChant(input);
  if (!normalised) {
    return null;
  }
  const lines = normalised.lines;
  let index = 0;
  let done = false;

  function getLines() {
    return lines.map((line) => ({ ...line }));
  }

  function getCurrent() {
    if (done) {
      return null;
    }
    const line = lines[index];
    if (!line) {
      return null;
    }
    return { ...line, index, count: lines.length };
  }

  function next() {
    if (done) {
      return { status: 'done', done: true, index, count: lines.length };
    }
    if (index < lines.length - 1) {
      index += 1;
      return { status: 'shown', done: false, index, count: lines.length };
    }
    done = true;
    return { status: 'done', done: true, index, count: lines.length };
  }

  return {
    getLines,
    getCurrent,
    next,
    get index() {
      return index;
    },
    get count() {
      return lines.length;
    },
    get done() {
      return done;
    },
  };
}
