import { lessonKey } from './lesson-key.js';
import { RESUME_STORAGE_KEY } from './resume-store.js';

export const PROGRESS_VERSION = 5;
export const PROGRESS_STORAGE_KEY = 'lughati-g1.progress';
export const PROGRESS_BACKUP_KEY = 'lughati-g1.progress.backup';

const LEGACY_SUBJECT = 'ar1';
const STICKER_PREFIX = 'sticker-';

// Backup slots are PROGRESS_BACKUP_KEY, then PROGRESS_BACKUP_KEY.1, .2, ... A used slot is never replaced.
const MAX_BACKUP_SLOTS = 100;

function backupSlotKey(slot) {
  return slot === 0 ? PROGRESS_BACKUP_KEY : `${PROGRESS_BACKUP_KEY}.${slot}`;
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isNonNegativeInteger(value) {
  return Number.isSafeInteger(value) && value >= 0;
}

function isId(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function isStoredLessonKey(value) {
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

function isStoredStickerId(value) {
  if (typeof value !== 'string' || !value.startsWith(STICKER_PREFIX)) {
    return false;
  }
  return isStoredLessonKey(value.slice(STICKER_PREFIX.length));
}

function legacyLessonKey(value) {
  if (typeof value !== 'string') {
    return null;
  }
  const text = value.trim();
  if (isStoredLessonKey(text)) {
    return text;
  }
  try {
    return lessonKey(LEGACY_SUBJECT, text);
  } catch {
    return null;
  }
}

function legacyStickerId(value) {
  if (typeof value !== 'string') {
    return null;
  }
  const text = value.trim();
  if (isStoredStickerId(text)) {
    return text;
  }
  if (!text.startsWith(STICKER_PREFIX)) {
    return null;
  }
  const key = legacyLessonKey(text.slice(STICKER_PREFIX.length));
  return key === null ? null : `${STICKER_PREFIX}${key}`;
}

function defaultState() {
  return {
    version: PROGRESS_VERSION,
    starsEarned: 0,
    starsSpent: 0,
    completedLessons: [],
    stickers: [],
    unlockedItems: [],
    prepDone: [],
    unitStickers: [],
    worn: { accessory: null, outfit: null },
  };
}

function copyState(state) {
  return {
    version: state.version,
    starsEarned: state.starsEarned,
    starsSpent: state.starsSpent,
    completedLessons: state.completedLessons.slice(),
    stickers: state.stickers.slice(),
    unlockedItems: state.unlockedItems.slice(),
    prepDone: state.prepDone.slice(),
    unitStickers: state.unitStickers.slice(),
    worn: { accessory: state.worn.accessory, outfit: state.worn.outfit },
  };
}

function statesEqual(left, right) {
  if (
    left.version !== right.version ||
    left.starsEarned !== right.starsEarned ||
    left.starsSpent !== right.starsSpent ||
    left.worn.accessory !== right.worn.accessory ||
    left.worn.outfit !== right.worn.outfit
  ) {
    return false;
  }
  for (const key of ['completedLessons', 'stickers', 'unlockedItems', 'prepDone', 'unitStickers']) {
    const leftIds = left[key];
    const rightIds = right[key];
    if (leftIds.length !== rightIds.length) {
      return false;
    }
    for (let index = 0; index < leftIds.length; index += 1) {
      if (leftIds[index] !== rightIds[index]) {
        return false;
      }
    }
  }
  return true;
}

function isValidState(state) {
  if (!isPlainObject(state) || state.version !== PROGRESS_VERSION) {
    return false;
  }
  if (!isNonNegativeInteger(state.starsEarned) || !isNonNegativeInteger(state.starsSpent)) {
    return false;
  }
  if (state.starsSpent > state.starsEarned) {
    return false;
  }
  if (!hasUniqueIds(state.completedLessons, isStoredLessonKey)) {
    return false;
  }
  if (!hasUniqueIds(state.stickers, isStoredStickerId)) {
    return false;
  }
  if (!hasUniqueIds(state.unlockedItems, isId)) {
    return false;
  }
  if (!hasUniqueIds(state.prepDone, isId)) {
    return false;
  }
  if (!hasUniqueIds(state.unitStickers, isId)) {
    return false;
  }
  return isValidWorn(state.worn);
}

function hasUniqueIds(ids, isValid) {
  if (!Array.isArray(ids)) {
    return false;
  }
  const seen = new Set();
  for (const id of ids) {
    if (!isValid(id) || seen.has(id)) {
      return false;
    }
    seen.add(id);
  }
  return true;
}

function isValidWorn(worn) {
  if (!isPlainObject(worn)) {
    return false;
  }
  for (const key of ['accessory', 'outfit']) {
    const value = worn[key];
    if (value !== null && !isId(value)) {
      return false;
    }
  }
  return true;
}

function readIds(value, isValid) {
  if (value === undefined || value === null) {
    return [];
  }
  if (!Array.isArray(value)) {
    return null;
  }
  const seen = new Set();
  const ids = [];
  for (const id of value) {
    if (!isValid(id)) {
      return null;
    }
    if (!seen.has(id)) {
      seen.add(id);
      ids.push(id);
    }
  }
  return ids;
}

function readUnitStickers(value) {
  if (!Array.isArray(value)) {
    return [];
  }
  const seen = new Set();
  for (const id of value) {
    if (!isId(id) || seen.has(id)) {
      return [];
    }
    seen.add(id);
  }
  return value.slice();
}

function readWorn(value) {
  if (value === undefined || value === null) {
    return { accessory: null, outfit: null };
  }
  if (!isPlainObject(value)) {
    return null;
  }
  const accessory = value.accessory === undefined ? null : value.accessory;
  const outfit = value.outfit === undefined ? null : value.outfit;
  if (accessory !== null && !isId(accessory)) {
    return null;
  }
  if (outfit !== null && !isId(outfit)) {
    return null;
  }
  return { accessory, outfit };
}

function readCurrent(value) {
  if (!isPlainObject(value) || value.version !== PROGRESS_VERSION) {
    return null;
  }
  if (!isNonNegativeInteger(value.starsEarned) || !isNonNegativeInteger(value.starsSpent)) {
    return null;
  }
  if (value.starsSpent > value.starsEarned) {
    return null;
  }
  const completedLessons = readIds(value.completedLessons, isStoredLessonKey);
  const stickers = readIds(value.stickers, isStoredStickerId);
  const unlockedItems = readIds(value.unlockedItems, isId);
  const prepDone = readIds(value.prepDone, isId);
  const unitStickers = readUnitStickers(value.unitStickers);
  const worn = readWorn(value.worn);
  if (!completedLessons || !stickers || !unlockedItems || !prepDone || !worn) {
    return null;
  }
  return {
    version: PROGRESS_VERSION,
    starsEarned: value.starsEarned,
    starsSpent: value.starsSpent,
    completedLessons,
    stickers,
    unlockedItems,
    prepDone,
    unitStickers,
    worn,
  };
}

function readStars(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return 0;
  }
  return Math.max(0, Math.floor(value));
}

function normalizeIds(value) {
  if (!Array.isArray(value)) {
    return [];
  }
  const seen = new Set();
  const ids = [];
  for (const id of value) {
    if (isId(id) && !seen.has(id)) {
      seen.add(id);
      ids.push(id);
    }
  }
  return ids;
}

function normalizeMigratedIds(value, convert) {
  if (!Array.isArray(value)) {
    return [];
  }
  const seen = new Set();
  const ids = [];
  for (const raw of value) {
    const id = convert(raw);
    if (id === null || seen.has(id)) {
      continue;
    }
    seen.add(id);
    ids.push(id);
  }
  return ids;
}

function normalizeWorn(value) {
  if (!isPlainObject(value)) {
    return { accessory: null, outfit: null };
  }
  return {
    accessory: isId(value.accessory) ? value.accessory : null,
    outfit: isId(value.outfit) ? value.outfit : null,
  };
}

const migrations = {
  0(value) {
    return {
      version: 1,
      stars: readStars(value.stars),
      completedLessons: normalizeIds(value.completed),
      stickers: normalizeIds(value.stickers),
      unlockedItems: normalizeIds(value.unlocked),
      worn: normalizeWorn(value.worn),
    };
  },
  1(value) {
    return {
      version: 2,
      starsEarned: readStars(value.stars),
      starsSpent: 0,
      completedLessons: normalizeIds(value.completedLessons),
      stickers: normalizeIds(value.stickers),
      unlockedItems: normalizeIds(value.unlockedItems),
      worn: normalizeWorn(value.worn),
    };
  },
  2(value) {
    return {
      version: 3,
      starsEarned: readStars(value.starsEarned),
      starsSpent: readStars(value.starsSpent),
      completedLessons: normalizeMigratedIds(value.completedLessons, legacyLessonKey),
      stickers: normalizeMigratedIds(value.stickers, legacyStickerId),
      unlockedItems: normalizeIds(value.unlockedItems),
      worn: normalizeWorn(value.worn),
    };
  },
  3(value) {
    return {
      version: 4,
      starsEarned: readStars(value.starsEarned),
      starsSpent: readStars(value.starsSpent),
      completedLessons: normalizeIds(value.completedLessons),
      stickers: normalizeIds(value.stickers),
      unlockedItems: normalizeIds(value.unlockedItems),
      prepDone: normalizeIds(value.prepDone),
      worn: normalizeWorn(value.worn),
    };
  },
  4(value) {
    return {
      version: 5,
      starsEarned: readStars(value.starsEarned),
      starsSpent: readStars(value.starsSpent),
      completedLessons: normalizeIds(value.completedLessons),
      stickers: normalizeIds(value.stickers),
      unlockedItems: normalizeIds(value.unlockedItems),
      prepDone: normalizeIds(value.prepDone),
      unitStickers: [],
      worn: normalizeWorn(value.worn),
    };
  },
};

function detectVersion(value) {
  if (!isPlainObject(value)) {
    return null;
  }
  if (value.version === undefined) {
    return 'completed' in value || 'stars' in value ? 0 : null;
  }
  if (!Number.isSafeInteger(value.version) || value.version < 0) {
    return null;
  }
  return value.version;
}

function migrate(value, fromVersion) {
  let current = value;
  let version = fromVersion;
  while (version < PROGRESS_VERSION) {
    const step = migrations[version];
    if (!step) {
      return null;
    }
    current = step(current);
    const nextVersion = detectVersion(current);
    if (nextVersion === null || nextVersion <= version) {
      return null;
    }
    version = nextVersion;
  }
  return current;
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

function asText(value) {
  if (typeof value === 'string') {
    return value;
  }
  try {
    const text = JSON.stringify(value);
    return typeof text === 'string' ? text : String(value);
  } catch {
    return String(value);
  }
}

export function createProgressStore({ storage } = {}) {
  const backend = storage === undefined ? storageFromWindow() : storage;
  const canUse = Boolean(backend) && typeof backend.getItem === 'function' && typeof backend.setItem === 'function';

  let state = defaultState();
  let mode = canUse ? 'normal' : 'no-storage';
  let backupRaw = null;
  let needsBackup = false;

  function keepBackup(raw) {
    if (!canUse) {
      return false;
    }
    try {
      for (let slot = 0; slot < MAX_BACKUP_SLOTS; slot += 1) {
        const key = backupSlotKey(slot);
        const existing = backend.getItem(key);
        if (existing === raw) {
          return true;
        }
        if (existing === null || existing === undefined) {
          backend.setItem(key, raw);
          return true;
        }
      }
    } catch {
      return false;
    }
    return false;
  }

  function startCorrupt(raw, canWrite = true) {
    state = defaultState();
    mode = 'normal';
    backupRaw = raw;
    needsBackup = true;
    if (canWrite && keepBackup(raw)) {
      needsBackup = false;
    }
  }

  function load(canWrite = true) {
    if (!canUse) {
      state = defaultState();
      mode = 'no-storage';
      backupRaw = null;
      needsBackup = false;
      return;
    }

    let raw;
    try {
      raw = backend.getItem(PROGRESS_STORAGE_KEY);
    } catch {
      state = defaultState();
      mode = 'blocked';
      return;
    }

    if (raw === null || raw === undefined) {
      state = defaultState();
      mode = 'normal';
      backupRaw = null;
      needsBackup = false;
      return;
    }

    if (typeof raw !== 'string') {
      startCorrupt(asText(raw), canWrite);
      return;
    }

    let saved;
    try {
      saved = JSON.parse(raw);
    } catch {
      startCorrupt(raw, canWrite);
      return;
    }

    const version = detectVersion(saved);
    if (version === null) {
      startCorrupt(raw, canWrite);
      return;
    }

    if (version > PROGRESS_VERSION) {
      state = defaultState();
      mode = 'newer';
      return;
    }

    if (version === PROGRESS_VERSION) {
      const loaded = readCurrent(saved);
      if (!loaded) {
        startCorrupt(raw, canWrite);
        return;
      }
      state = loaded;
      mode = 'normal';
      backupRaw = null;
      needsBackup = false;
      return;
    }

    const migrated = migrate(saved, version);
    if (!migrated || !isValidState(migrated)) {
      startCorrupt(raw, canWrite);
      return;
    }

    state = copyState(migrated);
    mode = 'normal';
    backupRaw = raw;
    needsBackup = true;
    if (canWrite && keepBackup(raw)) {
      needsBackup = false;
      try {
        backend.setItem(PROGRESS_STORAGE_KEY, JSON.stringify(state));
      } catch {
        // The old value stays in place; the next successful save will replace it.
      }
    }
  }

  function commit(candidate) {
    if (!isValidState(candidate)) {
      return false;
    }
    if (!canUse || mode === 'newer' || mode === 'blocked' || mode === 'no-storage') {
      return false;
    }
    if (needsBackup) {
      if (!keepBackup(backupRaw)) {
        return false;
      }
      needsBackup = false;
    }
    try {
      backend.setItem(PROGRESS_STORAGE_KEY, JSON.stringify(candidate));
    } catch {
      return false;
    }
    state = copyState(candidate);
    return true;
  }

  function getState() {
    load(false);
    return copyState(state);
  }

  function update(fn) {
    if (typeof fn !== 'function') {
      return false;
    }
    load();
    const draft = copyState(state);
    let result;
    try {
      result = fn(draft);
    } catch {
      return false;
    }
    if (!isValidState(result)) {
      return false;
    }
    const candidate = copyState(result);
    if (
      canUse &&
      mode === 'normal' &&
      backupRaw === null &&
      !needsBackup &&
      statesEqual(state, candidate)
    ) {
      return true;
    }
    return commit(candidate);
  }

  function reset() {
    load();
    if (!canUse || mode === 'newer' || mode === 'blocked') {
      return false;
    }
    if (needsBackup) {
      if (!keepBackup(backupRaw)) {
        return false;
      }
      needsBackup = false;
    }
    try {
      backend.removeItem(PROGRESS_STORAGE_KEY);
    } catch {
      return false;
    }
    try {
      for (let slot = 0; slot < MAX_BACKUP_SLOTS; slot += 1) {
        backend.removeItem(backupSlotKey(slot));
      }
    } catch {
      // The main key is already cleared; an old backup is harmless.
    }
    try {
      backend.removeItem(RESUME_STORAGE_KEY);
    } catch {
      // The main key is already cleared; an old resume point is harmless.
    }
    state = defaultState();
    mode = 'normal';
    backupRaw = null;
    needsBackup = false;
    return true;
  }

  load();

  return { getState, reset, update };
}
