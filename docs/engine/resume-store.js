// Resume points for work that is still unfinished: one per lesson key and one
// per prep game id. This is deliberately a separate localStorage key from the
// progress record, because the Android gate compares the raw progress record
// across an update. Nothing here touches stars, stickers or completed lessons.
import { lessonKey } from './lesson-key.js';

export const RESUME_VERSION = 1;
export const RESUME_STORAGE_KEY = 'lughati-g1.resume';

const PREP_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isNonNegativeInteger(value) {
  return Number.isSafeInteger(value) && value >= 0;
}

function isLessonKey(value) {
  if (typeof value !== 'string') {
    return false;
  }
  const parts = value.split('/');
  if (parts.length !== 2) {
    return false;
  }
  try {
    return lessonKey(parts[0], parts[1]) === value;
  } catch {
    return false;
  }
}

function isPrepId(value) {
  return typeof value === 'string' && PREP_ID.test(value);
}

function defaultRecord() {
  return { version: RESUME_VERSION, lessons: {}, prep: {} };
}

function readLessonPoint(value) {
  if (!isPlainObject(value) || !isNonNegativeInteger(value.activityIndex)) {
    return null;
  }
  let quiz = null;
  if (value.quiz !== undefined && value.quiz !== null) {
    if (!isPlainObject(value.quiz)) {
      return null;
    }
    quiz = value.quiz;
  }
  return { activityIndex: value.activityIndex, quiz };
}

function readPrepPoint(value) {
  if (!isPlainObject(value) || !isNonNegativeInteger(value.activityIndex)) {
    return null;
  }
  return { activityIndex: value.activityIndex };
}

function storageFromWindow() {
  try {
    if (typeof globalThis.window === 'undefined') {
      return null;
    }
    const storage = globalThis.localStorage;
    if (!storage) {
      return null;
    }
    if (typeof storage.getItem !== 'function' || typeof storage.setItem !== 'function') {
      return null;
    }
    return storage;
  } catch {
    return null;
  }
}

function readRecord(backend) {
  const record = defaultRecord();
  let raw;
  try {
    raw = backend.getItem(RESUME_STORAGE_KEY);
  } catch {
    return record;
  }
  if (raw === null || raw === undefined) {
    return record;
  }
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return record;
  }
  if (!isPlainObject(parsed) || parsed.version !== RESUME_VERSION) {
    return record;
  }
  if (isPlainObject(parsed.lessons)) {
    for (const [key, value] of Object.entries(parsed.lessons)) {
      if (!isLessonKey(key)) {
        continue;
      }
      const point = readLessonPoint(value);
      if (point) {
        record.lessons[key] = point;
      }
    }
  }
  if (isPlainObject(parsed.prep)) {
    for (const [id, value] of Object.entries(parsed.prep)) {
      if (!isPrepId(id)) {
        continue;
      }
      const point = readPrepPoint(value);
      if (point) {
        record.prep[id] = point;
      }
    }
  }
  return record;
}

export function createResumeStore({ storage } = {}) {
  const backend = storage === undefined ? storageFromWindow() : storage;
  const canUse =
    Boolean(backend) &&
    typeof backend.getItem === 'function' &&
    typeof backend.setItem === 'function' &&
    typeof backend.removeItem === 'function';

  function writeRecord(record) {
    if (!canUse) {
      return false;
    }
    try {
      backend.setItem(RESUME_STORAGE_KEY, JSON.stringify(record));
      return true;
    } catch {
      return false;
    }
  }

  function getLesson(key) {
    if (!canUse || !isLessonKey(key)) {
      return null;
    }
    const point = readRecord(backend).lessons[key];
    return point ? { activityIndex: point.activityIndex, quiz: point.quiz } : null;
  }

  function setLesson(key, point) {
    if (!canUse || !isLessonKey(key)) {
      return false;
    }
    const read = readLessonPoint(point);
    if (!read) {
      return false;
    }
    const record = readRecord(backend);
    record.lessons[key] = read;
    return writeRecord(record);
  }

  function clearLesson(key) {
    if (!canUse || !isLessonKey(key)) {
      return false;
    }
    const record = readRecord(backend);
    if (!Object.prototype.hasOwnProperty.call(record.lessons, key)) {
      return true;
    }
    delete record.lessons[key];
    return writeRecord(record);
  }

  function getPrep(id) {
    if (!canUse || !isPrepId(id)) {
      return null;
    }
    const point = readRecord(backend).prep[id];
    return point ? { activityIndex: point.activityIndex } : null;
  }

  function setPrep(id, point) {
    if (!canUse || !isPrepId(id)) {
      return false;
    }
    const read = readPrepPoint(point);
    if (!read) {
      return false;
    }
    const record = readRecord(backend);
    record.prep[id] = read;
    return writeRecord(record);
  }

  function clearPrep(id) {
    if (!canUse || !isPrepId(id)) {
      return false;
    }
    const record = readRecord(backend);
    if (!Object.prototype.hasOwnProperty.call(record.prep, id)) {
      return true;
    }
    delete record.prep[id];
    return writeRecord(record);
  }

  function reset() {
    if (!canUse) {
      return false;
    }
    try {
      backend.removeItem(RESUME_STORAGE_KEY);
      return true;
    } catch {
      return false;
    }
  }

  return { getLesson, setLesson, clearLesson, getPrep, setPrep, clearPrep, reset };
}
