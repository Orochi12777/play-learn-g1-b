import { getCompanionLayers } from './companion-logic.js';

const ROOT_CLASS = 'companion-character';
const LAYER_CLASS = 'companion-layer';
const ROOT_LABEL = 'الشخصية';

function isObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function noopView() {
  return {
    update() {},
    destroy() {},
  };
}

function documentFor(container) {
  if (container && container.ownerDocument) {
    return container.ownerDocument;
  }
  return globalThis.document || null;
}

function stateFrom(options) {
  const source = isObject(options) ? options : {};
  return {
    owned: source.owned === undefined || source.owned === null ? [] : source.owned,
    worn: isObject(source.worn) ? { ...source.worn } : {},
    pose: source.pose,
    expression: source.expression,
  };
}

export function mount(container, options = {}) {
  if (!container || typeof container.append !== 'function') {
    return noopView();
  }
  const document = documentFor(container);
  if (!document || typeof document.createElement !== 'function') {
    return noopView();
  }

  let state = stateFrom(options);
  let destroyed = false;

  const root = document.createElement('div');
  root.className = ROOT_CLASS;
  root.setAttribute('role', 'img');
  root.setAttribute('aria-label', ROOT_LABEL);

  function layers() {
    return getCompanionLayers(
      {
        pose: state.pose,
        expression: state.expression,
        outfit: state.worn.outfit,
        accessory: state.worn.accessory,
      },
      state.owned,
    );
  }

  function render() {
    if (destroyed) {
      return;
    }
    const images = [];
    for (const src of layers()) {
      const image = document.createElement('img');
      image.className = LAYER_CLASS;
      image.src = src;
      image.alt = '';
      image.draggable = false;
      images.push(image);
    }
    root.replaceChildren(...images);
  }

  function update(next = {}) {
    if (destroyed || !isObject(next)) {
      return;
    }
    if (Object.prototype.hasOwnProperty.call(next, 'owned')) {
      state.owned = next.owned === undefined || next.owned === null ? [] : next.owned;
    }
    if (Object.prototype.hasOwnProperty.call(next, 'worn')) {
      state.worn = isObject(next.worn) ? { ...next.worn } : {};
    }
    if (Object.prototype.hasOwnProperty.call(next, 'pose')) {
      state.pose = next.pose;
    }
    if (Object.prototype.hasOwnProperty.call(next, 'expression')) {
      state.expression = next.expression;
    }
    render();
  }

  function destroy() {
    if (destroyed) {
      return;
    }
    destroyed = true;
    if (typeof root.remove === 'function') {
      root.remove();
    } else if (root.parentNode) {
      root.parentNode.removeChild(root);
    }
  }

  render();
  container.append(root);

  return { update, destroy, getLayers: layers };
}
