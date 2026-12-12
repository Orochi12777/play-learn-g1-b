export const ORDER_PICTURES_MIN = 3;
export const ORDER_PICTURES_MAX = 4;
export const PRAISE = 'أحسنت!';

function isObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function isNonEmptyString(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

// lesson.activities is the play-order list [{type, data}].
export function getOrderPicturesActivity(lesson) {
  if (!isObject(lesson) || !Array.isArray(lesson.activities)) {
    return null;
  }
  const entry = lesson.activities.find(
    (item) => isObject(item) && item.type === 'order-pictures',
  );
  const activity = entry ? entry.data : null;
  return isObject(activity) ? activity : null;
}

function normaliseActivity(activity) {
  if (!isObject(activity)) {
    return null;
  }
  const pictures = activity.pictures;
  if (
    !Array.isArray(pictures) ||
    pictures.length < ORDER_PICTURES_MIN ||
    pictures.length > ORDER_PICTURES_MAX
  ) {
    return null;
  }
  const seen = new Set();
  for (const picture of pictures) {
    if (!isNonEmptyString(picture) || seen.has(picture)) {
      return null;
    }
    seen.add(picture);
  }
  const prompt = isObject(activity.prompt) ? activity.prompt : null;
  if (!prompt || !isNonEmptyString(prompt.text)) {
    return null;
  }
  return {
    prompt: { ...prompt },
    pictures: pictures.slice(),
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

export function shufflePictures(pictures, random = Math.random) {
  const result = Array.isArray(pictures) ? pictures.slice() : [];
  const next = typeof random === 'function' ? random : Math.random;
  for (let index = result.length - 1; index > 0; index -= 1) {
    const swapWith = Math.floor(randomValue(next) * (index + 1));
    const current = result[index];
    result[index] = result[swapWith];
    result[swapWith] = current;
  }
  return result;
}

function isSolvedOrder(tiles, pictures) {
  return (
    tiles.length === pictures.length &&
    tiles.every((tile, index) => tile.picture === pictures[index])
  );
}

function avoidSolvedStart(tiles, pictures) {
  if (!isSolvedOrder(tiles, pictures)) {
    return tiles;
  }
  for (let left = 0; left < tiles.length; left += 1) {
    for (let right = left + 1; right < tiles.length; right += 1) {
      if (tiles[left].picture !== tiles[right].picture) {
        const current = tiles[left];
        tiles[left] = tiles[right];
        tiles[right] = current;
        return tiles;
      }
    }
  }
  return tiles;
}

export function createOrderPicturesGame(input, { random = Math.random } = {}) {
  const activity = getOrderPicturesActivity(input) || (isObject(input) ? input : null);
  if (!activity) {
    return null;
  }
  const normalised = normaliseActivity(activity);
  if (!normalised) {
    return null;
  }

  const pictures = normalised.pictures;
  const tiles = avoidSolvedStart(
    shufflePictures(
      pictures.map((picture, index) => ({ id: index, picture })),
      random,
    ),
    pictures,
  );
  const slots = pictures.map(() => ({ tileId: null }));
  let status = 'active';
  let feedback = null;

  function isPlaced(tileId) {
    return slots.some((slot) => slot.tileId === tileId);
  }

  function nextSlotIndex() {
    return slots.findIndex((slot) => slot.tileId === null);
  }

  function getSlots() {
    return slots.map((slot) => ({
      tileId: slot.tileId,
      picture:
        slot.tileId === null
          ? null
          : tiles.find((tile) => tile.id === slot.tileId)?.picture ?? null,
    }));
  }

  function getTiles() {
    return tiles.map((tile) => ({
      id: tile.id,
      picture: tile.picture,
      placed: isPlaced(tile.id),
    }));
  }

  function getState() {
    return {
      status,
      feedback,
      prompt: { ...normalised.prompt },
      pictures: pictures.slice(),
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
    if (tile.picture !== pictures[index]) {
      feedback = 'wrong';
      return { status: 'wrong', feedback };
    }

    slots[index].tileId = tile.id;
    if (nextSlotIndex() === -1) {
      status = 'done';
      feedback = 'correct';
      return {
        status: 'complete',
        feedback,
        slotIndex: index,
        picture: tile.picture,
        praise: PRAISE,
      };
    }
    feedback = null;
    return { status: 'placed', feedback, slotIndex: index, picture: tile.picture };
  }

  return { getState, getSlots, getTiles, place };
}

export const createOrderPicturesActivity = createOrderPicturesGame;
export const createOrderPictures = createOrderPicturesGame;
