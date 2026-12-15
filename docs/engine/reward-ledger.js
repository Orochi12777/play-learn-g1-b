// Permanent item ids: docs/data is a released contract. Never rename or remove an
// item id that a child may already own; only add new ones. The released ids live
// in tests/fixtures/released-ids.json and are enforced by tests/released-ids.test.mjs.
import { lessonKey } from './lesson-key.js';

const GROUP_SLOTS = {
  accessories: 'accessory',
  outfits: 'outfit',
};

const SLOTS = new Set(['accessory', 'outfit']);

function isId(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

// Released unit ids from docs/data/units.json. A unit sticker may only be granted
// for one of these units; anything else is unknown and changes nothing.
const UNIT_IDS = new Set(['u1', 'u2', 'u3']);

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

function toItem(raw, slot) {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  if (!isId(raw.id) || !isId(raw.name)) {
    return null;
  }
  const itemSlot = slot ?? raw.slot ?? raw.category;
  if (!SLOTS.has(itemSlot)) {
    return null;
  }
  return { id: raw.id, name: raw.name, slot: itemSlot };
}

function normalizeCatalogue(items) {
  const list = [];
  const add = (raw, slot) => {
    const item = toItem(raw, slot);
    if (item) {
      list.push(item);
    }
  };

  if (Array.isArray(items)) {
    for (const raw of items) {
      add(raw);
    }
  } else if (items && typeof items === 'object') {
    for (const [group, value] of Object.entries(items)) {
      const slot = GROUP_SLOTS[group];
      if (!slot || !Array.isArray(value)) {
        continue;
      }
      for (const raw of value) {
        add(raw, slot);
      }
    }
  }

  const seen = new Set();
  return list.filter((item) => {
    if (seen.has(item.id)) {
      return false;
    }
    seen.add(item.id);
    return true;
  });
}

function publicItem(item) {
  return { id: item.id, name: item.name, slot: item.slot };
}

function balanceOf(state) {
  return Math.max(0, state.starsEarned - state.starsSpent);
}

function lessonStickerId(key) {
  return `sticker-${key}`;
}

export function createRewardLedger({ store, items, random = Math.random } = {}) {
  if (!store || typeof store.getState !== 'function' || typeof store.update !== 'function') {
    throw new TypeError('createRewardLedger needs a progress store');
  }

  const catalogue = normalizeCatalogue(items);
  const byId = new Map(catalogue.map((item) => [item.id, item]));
  const randomFn = typeof random === 'function' ? random : Math.random;

  function ownedFrom(state) {
    const unlocked = new Set(state.unlockedItems);
    return catalogue.filter((item) => unlocked.has(item.id));
  }

  function balance() {
    return balanceOf(store.getState());
  }

  function completeQuiz(key, result) {
    const allCorrect = Boolean(result) && typeof result === 'object' && result.allCorrect === true;
    if (!isStoredLessonKey(key) || !allCorrect) {
      return { starAwarded: false };
    }

    const current = store.getState();
    if (current.completedLessons.includes(key)) {
      return { starAwarded: false };
    }

    const stickerId = lessonStickerId(key);
    let awarded = false;
    const saved = store.update((state) => {
      if (state.completedLessons.includes(key)) {
        return null;
      }
      awarded = true;
      return {
        ...state,
        starsEarned: state.starsEarned + 1,
        completedLessons: [...state.completedLessons, key],
        stickers: state.stickers.includes(stickerId)
          ? state.stickers
          : [...state.stickers, stickerId],
      };
    });

    return { starAwarded: saved === true && awarded === true };
  }

  function spendStar() {
    const state = store.getState();
    const owned = ownedFrom(state);
    const ownedIds = new Set(owned.map((item) => item.id));

    if (balanceOf(state) <= 0) {
      return { ok: false, reason: 'no-balance' };
    }
    if (catalogue.length === 0 || ownedIds.size >= catalogue.length) {
      return { ok: false, reason: 'all-owned' };
    }

    const unowned = catalogue.filter((item) => !ownedIds.has(item.id));
    let sample = Number(randomFn());
    if (!Number.isFinite(sample)) {
      sample = 0;
    }
    sample = Math.min(0.9999999999999999, Math.max(0, sample));
    const item = unowned[Math.floor(sample * unowned.length)];

    let spent = false;
    const saved = store.update((draft) => {
      if (balanceOf(draft) <= 0) {
        return null;
      }
      const draftOwned = new Set(draft.unlockedItems);
      const ownedCount = catalogue.filter((entry) => draftOwned.has(entry.id)).length;
      if (catalogue.length === 0 || ownedCount >= catalogue.length) {
        return null;
      }
      if (draftOwned.has(item.id)) {
        return null;
      }
      spent = true;
      return {
        ...draft,
        starsSpent: draft.starsSpent + 1,
        unlockedItems: [...draft.unlockedItems, item.id],
      };
    });

    if (saved !== true || spent !== true) {
      return { ok: false, reason: 'save-failed' };
    }
    return { ok: true, item: publicItem(item) };
  }

  function grantUnitSticker(unitId) {
    if (!isId(unitId) || !UNIT_IDS.has(unitId)) {
      return false;
    }

    const current = store.getState();
    if (current.unitStickers.includes(unitId)) {
      return false;
    }

    let granted = false;
    const saved = store.update((state) => {
      if (state.unitStickers.includes(unitId)) {
        return null;
      }
      granted = true;
      return {
        ...state,
        unitStickers: [...state.unitStickers, unitId],
      };
    });

    return saved === true && granted === true;
  }

  function ownedItems() {
    return ownedFrom(store.getState()).map(publicItem);
  }

  function wear(slot, itemId) {
    if (!SLOTS.has(slot)) {
      return false;
    }
    if (itemId !== null && !isId(itemId)) {
      return false;
    }

    const state = store.getState();
    if (itemId !== null) {
      const item = byId.get(itemId);
      if (!item || item.slot !== slot || !state.unlockedItems.includes(itemId)) {
        return false;
      }
    }

    if (state.worn && state.worn[slot] === itemId) {
      return true;
    }

    return store.update((draft) => {
      if (itemId !== null) {
        const item = byId.get(itemId);
        if (!item || item.slot !== slot || !draft.unlockedItems.includes(itemId)) {
          return null;
        }
      }
      return {
        ...draft,
        worn: { ...draft.worn, [slot]: itemId },
      };
    });
  }

  return { completeQuiz, balance, spendStar, ownedItems, wear, grantUnitSticker };
}
