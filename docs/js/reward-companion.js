import { mount as mountCompanion } from './companion.js';

const SLOTS = new Set(['accessory', 'outfit']);

export function giftSlot(item) {
  if (!item || typeof item !== 'object') {
    return null;
  }
  return SLOTS.has(item.slot) ? item.slot : null;
}

export function wearGift(ledger, item) {
  const slot = giftSlot(item);
  if (
    !slot ||
    !item ||
    typeof item.id !== 'string' ||
    !ledger ||
    typeof ledger.wear !== 'function'
  ) {
    return false;
  }
  try {
    return ledger.wear(slot, item.id) === true;
  } catch {
    return false;
  }
}

export function companionOptions(state, pose = 'idle', expression) {
  const source = state && typeof state === 'object' ? state : {};
  const owned = Array.isArray(source.unlockedItems)
    ? source.unlockedItems.slice()
    : [];
  const savedWorn =
    source.worn && typeof source.worn === 'object' ? source.worn : {};
  const worn = {};
  for (const slot of SLOTS) {
    const value = savedWorn[slot];
    worn[slot] = typeof value === 'string' && value.trim() ? value : null;
  }
  const options = { owned, worn, pose };
  if (typeof expression === 'string' && expression.trim()) {
    options.expression = expression;
  }
  return options;
}

export function createCompanionPresenter({ mount = mountCompanion, getState } = {}) {
  const views = new Map();

  function currentState() {
    if (typeof getState !== 'function') {
      return {};
    }
    try {
      return getState();
    } catch {
      return {};
    }
  }

  function render(container, { pose = 'idle', expression } = {}) {
    if (!container) {
      return null;
    }
    const options = companionOptions(currentState(), pose, expression);
    const existing = views.get(container);
    if (existing) {
      existing.update(options);
      return existing;
    }
    const view = mount(container, options);
    views.set(container, view);
    return view;
  }

  function destroy(container) {
    const view = views.get(container);
    if (!view) {
      return;
    }
    views.delete(container);
    if (typeof view.destroy === 'function') {
      view.destroy();
    }
  }

  return { render, destroy };
}
