export const WRONG_FEEDBACK = 'حاول مرة أخرى';
export const PRAISE = 'أحسنت!';
export const HAPPY_PICTURE = 'assets/happy.svg';

const ARABIC_LETTER = /[\u0621-\u064a]/;
const MARK = /[\u064b-\u0652\u0670\u0640]/;
const MARKS = /[\u064b-\u0652\u0670\u0640]/g;
// Marks that give a letter a sound of its own: tanween, fatha, damma, kasra.
const SOUND_VOWEL = /[\u064b-\u0650]/;

function isObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function isNonEmptyString(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function isArabicLetter(character) {
  return (
    typeof character === 'string' &&
    character.length === 1 &&
    ARABIC_LETTER.test(character) &&
    !MARK.test(character)
  );
}

function stripMarks(value) {
  return String(value).replace(MARKS, '');
}

function baseLetters(value) {
  return Array.from(stripMarks(value)).filter(isArabicLetter);
}

// A word is read as letter clusters: the letter shape plus any vowel marks that
// follow it. The tile is only the letter shape; the sound is the whole cluster.
function splitWord(word) {
  const clusters = [];
  for (const character of Array.from(word)) {
    if (MARK.test(character)) {
      if (clusters.length > 0) {
        clusters[clusters.length - 1].spoken += character;
      }
      continue;
    }
    if (isArabicLetter(character)) {
      clusters.push({ letter: character, spoken: character });
    }
  }
  return soundClusters(clusters, word);
}

// A letter is never sounded bare (that would say its name). A letter that
// carries its own short vowel or tanween is sounded alone (مَ). A letter
// without one (a long-vowel ا, or a letter with sukun) is sounded as the
// syllable it closes, from the nearest earlier vowelled letter (مَا, بَيْ).
// If no earlier letter carries a vowel, the whole word is spoken instead.
function soundClusters(clusters, word) {
  const raw = clusters.map((cluster) => cluster.spoken);
  return clusters.map((cluster, index) => {
    if (SOUND_VOWEL.test(raw[index])) {
      return cluster;
    }
    for (let start = index - 1; start >= 0; start -= 1) {
      if (SOUND_VOWEL.test(raw[start])) {
        return { letter: cluster.letter, spoken: raw.slice(start, index + 1).join('') };
      }
    }
    return { letter: cluster.letter, spoken: word };
  });
}

// lesson.activities is the play-order list [{type, data}].
export function getBuildWordActivity(lesson) {
  if (!isObject(lesson) || !Array.isArray(lesson.activities)) {
    return null;
  }
  const entry = lesson.activities.find(
    (item) => isObject(item) && item.type === 'build-word',
  );
  const activity = entry ? entry.data : null;
  return isObject(activity) ? activity : null;
}

function normaliseActivity(activity) {
  if (!isObject(activity)) {
    return null;
  }
  if (!isNonEmptyString(activity.picture) || !isNonEmptyString(activity.word)) {
    return null;
  }
  const clusters = splitWord(activity.word);
  if (clusters.length === 0) {
    return null;
  }
  if (!Array.isArray(activity.letters) || activity.letters.length !== clusters.length) {
    return null;
  }
  for (let index = 0; index < activity.letters.length; index += 1) {
    const value = activity.letters[index];
    if (typeof value !== 'string') {
      return null;
    }
    const letters = baseLetters(value);
    if (letters.length !== 1 || letters[0] !== clusters[index].letter) {
      return null;
    }
  }
  return {
    picture: activity.picture,
    word: activity.word,
    clusters: clusters.map((cluster) => ({ ...cluster })),
  };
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

export function shuffleTiles(tiles, random = Math.random) {
  const result = Array.isArray(tiles) ? tiles.slice() : [];
  const next = typeof random === 'function' ? random : Math.random;
  for (let index = result.length - 1; index > 0; index -= 1) {
    const swapWith = Math.floor(randomValue(next) * (index + 1));
    const current = result[index];
    result[index] = result[swapWith];
    result[swapWith] = current;
  }
  return result;
}

function isSolvedOrder(tiles, clusters) {
  if (tiles.length !== clusters.length) {
    return false;
  }
  return tiles.every((tile, index) => tile.letter === clusters[index].letter);
}

function hasAnotherOrder(clusters) {
  const first = clusters.length > 0 ? clusters[0].letter : null;
  return clusters.some((cluster) => cluster.letter !== first);
}

function avoidSolvedStart(tiles, clusters) {
  if (!isSolvedOrder(tiles, clusters) || !hasAnotherOrder(clusters)) {
    return tiles;
  }
  for (let left = 0; left < tiles.length; left += 1) {
    for (let right = left + 1; right < tiles.length; right += 1) {
      if (tiles[left].letter !== tiles[right].letter) {
        const current = tiles[left];
        tiles[left] = tiles[right];
        tiles[right] = current;
        return tiles;
      }
    }
  }
  return tiles;
}

export function createBuildWordGame(input, { random = Math.random } = {}) {
  const activity = getBuildWordActivity(input) || (isObject(input) ? input : null);
  if (!activity) {
    return null;
  }
  const normalised = normaliseActivity(activity);
  if (!normalised) {
    return null;
  }

  const clusters = normalised.clusters;
  const tiles = avoidSolvedStart(
    shuffleTiles(
      clusters.map((cluster, index) => ({
        id: index,
        letter: cluster.letter,
      })),
      random,
    ),
    clusters,
  );
  const slots = clusters.map((cluster) => ({
    letter: cluster.letter,
    spoken: cluster.spoken,
    tileId: null,
  }));
  let status = 'active';
  let feedback = null;

  function isPlaced(tileId) {
    return slots.some((slot) => slot.tileId === tileId);
  }

  function nextSlotIndex() {
    return slots.findIndex((slot) => slot.tileId === null);
  }

  function getSlots() {
    return slots.map((slot) => ({ ...slot }));
  }

  function getTiles() {
    return tiles.map((tile) => ({
      id: tile.id,
      letter: tile.letter,
      placed: isPlaced(tile.id),
    }));
  }

  function getState() {
    return {
      status,
      feedback,
      picture: normalised.picture,
      word: normalised.word,
      slots: getSlots(),
      tiles: getTiles(),
      nextSlot: nextSlotIndex(),
    };
  }

  function ignore() {
    return { status: 'ignored', feedback };
  }

  function place(tileId) {
    if (status === 'done') {
      return ignore();
    }
    const tile = tiles.find((entry) => entry.id === tileId);
    if (!tile || isPlaced(tile.id)) {
      return ignore();
    }
    const index = nextSlotIndex();
    if (index === -1) {
      return ignore();
    }
    const slot = slots[index];
    if (tile.letter !== slot.letter) {
      feedback = 'wrong';
      return {
        status: 'wrong',
        feedback,
        encouragement: WRONG_FEEDBACK,
      };
    }

    slot.tileId = tile.id;
    const placed = {
      slotIndex: index,
      letter: slot.letter,
      spoken: slot.spoken,
    };
    if (nextSlotIndex() === -1) {
      status = 'done';
      feedback = 'correct';
      return {
        status: 'complete',
        feedback,
        ...placed,
        word: normalised.word,
        praise: PRAISE,
        happyPicture: HAPPY_PICTURE,
      };
    }
    feedback = null;
    return { status: 'placed', feedback, ...placed };
  }

  function remove(slotIndex) {
    if (status === 'done') {
      return ignore();
    }
    if (!Number.isInteger(slotIndex) || slotIndex < 0 || slotIndex >= slots.length) {
      return ignore();
    }
    const slot = slots[slotIndex];
    if (slot.tileId === null) {
      return ignore();
    }
    const tileId = slot.tileId;
    slot.tileId = null;
    feedback = null;
    return { status: 'removed', slotIndex, tileId };
  }

  function undo() {
    for (let index = slots.length - 1; index >= 0; index -= 1) {
      if (slots[index].tileId !== null) {
        return remove(index);
      }
    }
    return ignore();
  }

  return { getState, getSlots, getTiles, place, remove, undo };
}

export const createBuildWordActivity = createBuildWordGame;
export const createBuildWord = createBuildWordGame;
