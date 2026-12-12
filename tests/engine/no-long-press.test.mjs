// 20l: no long-press menu. The document-level canceller must catch every
// contextmenu in the app (in the capture phase) without ever stopping a tap,
// touch, drag or trace, and the page must not start a text selection or drag a
// picture.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { installNoLongPressMenu } from '../../docs/engine/app.js';
import { mount } from '../../docs/activities/trace/activity-trace.js';
import { TRACE_FORM_ORDER } from '../../docs/activities/trace/activity-trace-logic.js';
import { createActivityApi } from '../../docs/engine/activity-api.js';
import { createFakeDom } from '../support/fake-dom.mjs';
import { activityData, lessonWith } from '../support/lesson-activities.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const fixture = JSON.parse(
  readFileSync(resolve(here, '../fixtures/lesson-meem.json'), 'utf8'),
);

// --- a tiny DOM with real capture/bubble phases, because the menu canceller
// --- lives on the document and must run before the target sees the event.
class MenuNode {
  constructor(tagName, ownerDocument) {
    this.tagName = String(tagName).toUpperCase();
    this.ownerDocument = ownerDocument || null;
    this.parentNode = null;
    this.childNodes = [];
    this.listeners = new Map();
    this.attributes = new Map();
    this.className = '';
    this.id = '';
  }

  append(...nodes) {
    for (const node of nodes) {
      if (node.parentNode) {
        node.parentNode.removeChild(node);
      }
      node.parentNode = this;
      this.childNodes.push(node);
    }
    return this;
  }

  removeChild(node) {
    const index = this.childNodes.indexOf(node);
    if (index !== -1) {
      this.childNodes.splice(index, 1);
      node.parentNode = null;
    }
    return node;
  }

  setAttribute(name, value) {
    const text = String(value);
    this.attributes.set(String(name), text);
    if (name === 'class') {
      this.className = text;
    } else if (name === 'id') {
      this.id = text;
    }
  }

  getAttribute(name) {
    return this.attributes.has(String(name)) ? this.attributes.get(String(name)) : null;
  }

  addEventListener(type, handler, options) {
    const capture =
      options && typeof options === 'object'
        ? options.capture === true
        : options === true;
    if (!this.listeners.has(type)) {
      this.listeners.set(type, []);
    }
    this.listeners.get(type).push({ handler, capture });
  }

  removeEventListener(type, handler) {
    const list = this.listeners.get(type) || [];
    for (let index = list.length - 1; index >= 0; index -= 1) {
      if (list[index].handler === handler) {
        list.splice(index, 1);
      }
    }
  }

  runHandlers(type, event, node, phase) {
    for (const entry of [...(node.listeners.get(type) || [])]) {
      if (phase === 'capture' && entry.capture !== true) {
        continue;
      }
      if (phase === 'bubble' && entry.capture === true) {
        continue;
      }
      event.currentTarget = node;
      entry.handler.call(node, event);
      if (event.cancelBubble) {
        return;
      }
    }
  }

  dispatchEvent(event) {
    if (!event.type) {
      throw new Error('event type is required');
    }
    if (!event.target) {
      event.target = this;
    }
    if (typeof event.preventDefault !== 'function') {
      event.defaultPrevented = false;
      event.preventDefault = function preventDefault() {
        this.defaultPrevented = true;
      };
    }
    const path = [];
    for (let node = event.target; node; node = node.parentNode) {
      path.push(node);
    }
    for (let index = path.length - 1; index >= 1 && !event.cancelBubble; index -= 1) {
      this.runHandlers(event.type, event, path[index], 'capture');
    }
    if (!event.cancelBubble) {
      this.runHandlers(event.type, event, path[0], 'target');
    }
    for (let index = 1; index < path.length && !event.cancelBubble; index += 1) {
      this.runHandlers(event.type, event, path[index], 'bubble');
    }
    return !event.defaultPrevented;
  }
}

class MenuDocument extends MenuNode {
  constructor() {
    super('#document', null);
    this.readyState = 'loading';
    this.body = new MenuNode('body', this);
    this.body.parentNode = this;
    this.documentElement = this.body;
  }

  createElement(tagName) {
    return new MenuNode(tagName, this);
  }
}

function menuEvent() {
  return {
    type: 'contextmenu',
    bubbles: true,
    cancelable: true,
    defaultPrevented: false,
    cancelBubble: false,
    preventDefault() {
      this.defaultPrevented = true;
    },
    stopPropagation() {
      this.cancelBubble = true;
    },
  };
}

function element(document, tagName, className) {
  const node = document.createElement(tagName);
  if (className) {
    node.setAttribute('class', className);
  }
  return node;
}

function setGlobalDocument(value) {
  Object.defineProperty(globalThis, 'document', {
    value,
    writable: true,
    configurable: true,
    enumerable: true,
  });
}

// --- helpers for the real trace view (same fixture as the trace suite) --------

function makeActivity() {
  return JSON.parse(JSON.stringify(activityData(fixture, 'trace')));
}

function parsePath(data) {
  const tokens = data.match(
    /[a-zA-Z]|[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/g,
  );
  const points = [];
  let index = 0;
  let command = null;
  let current = { x: 0, y: 0 };
  const read = () => {
    const value = Number(tokens[index]);
    index += 1;
    return value;
  };
  while (index < tokens.length) {
    if (/[a-zA-Z]/.test(tokens[index])) {
      command = tokens[index];
      index += 1;
    }
    const upper = command.toUpperCase();
    const relative = command !== upper;
    const baseX = relative ? current.x : 0;
    const baseY = relative ? current.y : 0;
    if (upper === 'M' || upper === 'L') {
      const point = { x: baseX + read(), y: baseY + read() };
      points.push(point);
      current = point;
      if (upper === 'M') {
        command = relative ? 'l' : 'L';
      }
    } else if (upper === 'Z') {
      points.push({ x: points[0].x, y: points[0].y });
      command = null;
    }
  }
  return points;
}

function between(a, b, count = 20) {
  const points = [];
  for (let index = 0; index <= count; index += 1) {
    const t = index / count;
    points.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
  }
  return points;
}

function pointsForStroke(stroke) {
  const vertices = parsePath(stroke);
  const points = [];
  for (let index = 1; index < vertices.length; index += 1) {
    for (const point of between(vertices[index - 1], vertices[index])) {
      const last = points[points.length - 1];
      if (!last || last.x !== point.x || last.y !== point.y) {
        points.push(point);
      }
    }
  }
  return points;
}

function pointerEvent(type, client, pointerId = 1) {
  return {
    type,
    bubbles: true,
    cancelable: true,
    pointerId,
    pointerType: 'pen',
    isPrimary: true,
    clientX: client.x,
    clientY: client.y,
    x: client.x,
    y: client.y,
    defaultPrevented: false,
    cancelBubble: false,
    preventDefault() {
      this.defaultPrevented = true;
    },
    stopPropagation() {
      this.cancelBubble = true;
    },
  };
}

const SCREEN_SCALE = 3.5;
const SCREEN_LEFT = 37;
const SCREEN_TOP = 112;

function screenMatrix(surface) {
  const [minX, minY] = surface
    .getAttribute('viewBox')
    .trim()
    .split(/\s+/)
    .map(Number);
  return {
    a: SCREEN_SCALE,
    b: 0,
    c: 0,
    d: SCREEN_SCALE,
    e: SCREEN_LEFT - minX * SCREEN_SCALE,
    f: SCREEN_TOP - minY * SCREEN_SCALE,
  };
}

function toScreen(surface, point) {
  const m = screenMatrix(surface);
  return {
    x: m.a * point.x + m.c * point.y + m.e,
    y: m.b * point.x + m.d * point.y + m.f,
  };
}

function traceStroke(surface, stroke) {
  const points = pointsForStroke(stroke);
  surface.dispatchEvent(pointerEvent('pointerdown', toScreen(surface, points[0])));
  for (const point of points.slice(1)) {
    surface.dispatchEvent(pointerEvent('pointermove', toScreen(surface, point)));
  }
  surface.dispatchEvent(
    pointerEvent('pointerup', toScreen(surface, points[points.length - 1])),
  );
}

// The real trace path: identity screen matrix, pen (no touch lift), exact strokes.
function mountTraceWithMenuBlocked() {
  const { document, container } = createFakeDom();
  // Make the fake document the bubble root so its contextmenu listener runs.
  document.body.parentNode = document;
  const audio = {
    cancel() {},
    speak() {
      return Promise.resolve({ status: 'done' });
    },
  };
  const calls = [];
  const activity = makeActivity();
  const view = mount(
    container,
    activityData(lessonWith({ trace: activity }), 'trace'),
    createActivityApi({ audio, onDone: () => calls.push('done') }),
  );
  installNoLongPressMenu(document);
  const rootElement = container.querySelector('.activity-trace');
  assert.ok(rootElement, 'the trace activity did not mount');
  return { document, container, calls, view, rootElement, activity };
}

test('no menu: every contextmenu event in the app is cancelled', async () => {
  const document = new MenuDocument();
  const { body } = document;

  const homeLessonButton = element(document, 'button', 'lesson-button next-lesson-button');
  body.append(homeLessonButton);

  const traceRoot = element(document, 'div', 'activity-trace');
  body.append(traceRoot);
  const surface = element(document, 'svg', 'activity-trace-surface');
  traceRoot.append(surface);
  const path = element(document, 'path', 'activity-trace-guide');
  surface.append(path);
  const formButton = element(document, 'button', 'activity-trace-form touch-target');
  traceRoot.append(formButton);
  const tracePicture = element(document, 'img', 'activity-trace-picture');
  traceRoot.append(tracePicture);
  const traceSpeaker = element(document, 'button', 'activity-trace-speaker touch-target');
  traceRoot.append(traceSpeaker);

  const prepRoot = element(document, 'div', 'activity-listen-pick');
  body.append(prepRoot);
  const prepPicture = element(document, 'img', 'activity-listen-pick-picture');
  prepRoot.append(prepPicture);

  const previous = globalThis.document;
  setGlobalDocument(document);
  try {
    // Import with a document already present: the app installs the one listener
    // itself, exactly as index.html does.
    const app = await import(`../../docs/engine/app.js?no-menu-auto=${Date.now()}`);
    assert.equal(typeof app.installNoLongPressMenu, 'function');
    const registered = document.listeners.get('contextmenu') || [];
    assert.equal(registered.length, 1, 'the app did not install exactly one contextmenu listener');
    assert.equal(registered[0].capture, true, 'the contextmenu listener is not in the capture phase');

    const targets = [
      ['home lesson button', homeLessonButton],
      ['trace surface', surface],
      ['path inside the trace surface', path],
      ['trace form button', formButton],
      ['trace picture', tracePicture],
      ['trace speaker', traceSpeaker],
      ['prep listen-pick picture', prepPicture],
    ];

    for (const [label, target] of targets) {
      const seen = [];
      const listener = (event) => {
        seen.push(event.defaultPrevented);
      };
      target.addEventListener('contextmenu', listener);
      const event = menuEvent();
      const notPrevented = target.dispatchEvent(event);
      target.removeEventListener('contextmenu', listener);

      assert.equal(event.defaultPrevented, true, `${label}: contextmenu was not cancelled`);
      assert.equal(notPrevented, false, `${label}: dispatch still reported the menu as allowed`);
      assert.deepEqual(
        seen,
        [true],
        `${label}: the target listener did not run with the menu already cancelled`,
      );
    }
  } finally {
    if (previous === undefined) {
      Reflect.deleteProperty(globalThis, 'document');
    } else {
      setGlobalDocument(previous);
    }
  }
});

test('no menu: taps, touches and tracing still work with the menu blocked', () => {
  const document = new MenuDocument();
  const surface = element(document, 'svg', 'activity-trace-surface');
  document.body.append(surface);

  installNoLongPressMenu(document);

  const pointerSeen = [];
  for (const type of ['pointerdown', 'pointermove', 'pointerup']) {
    surface.addEventListener(type, (event) => {
      pointerSeen.push({ type: event.type, prevented: event.defaultPrevented });
    });
  }

  surface.dispatchEvent(pointerEvent('pointerdown', { x: 10, y: 20 }));
  surface.dispatchEvent(pointerEvent('pointermove', { x: 12, y: 22 }));
  surface.dispatchEvent(pointerEvent('pointerup', { x: 12, y: 22 }));
  assert.deepEqual(
    pointerSeen,
    [
      { type: 'pointerdown', prevented: false },
      { type: 'pointermove', prevented: false },
      { type: 'pointerup', prevented: false },
    ],
    'the menu blocker stopped or cancelled a pointer event',
  );

  let menuSeen = false;
  surface.addEventListener('contextmenu', () => {
    menuSeen = true;
  });
  const menu = menuEvent();
  surface.dispatchEvent(menu);
  assert.equal(menu.defaultPrevented, true, 'the surface menu was not cancelled');
  assert.equal(menuSeen, true, 'the menu blocker stopped the event from reaching the surface');

  const button = element(document, 'button', 'lesson-button');
  document.body.append(button);
  let tapped = 0;
  button.addEventListener('click', () => {
    tapped += 1;
  });
  const tap = {
    type: 'click',
    bubbles: true,
    cancelable: true,
    defaultPrevented: false,
    preventDefault() {
      this.defaultPrevented = true;
    },
  };
  button.dispatchEvent(tap);
  assert.equal(tapped, 1, 'a tap no longer reaches its button');
  assert.equal(tap.defaultPrevented, false, 'the menu blocker cancelled a tap');

  // The real trace view keeps working with the document canceller installed.
  const { calls, view, rootElement, activity } = mountTraceWithMenuBlocked();
  for (const name of TRACE_FORM_ORDER) {
    const form = activity.forms.find((entry) => entry.name === name);
    assert.ok(form, `missing trace form ${name}`);
    const target = rootElement.querySelector('.activity-trace-surface');
    target.getScreenCTM = () => screenMatrix(target);
    for (const stroke of form.strokes) {
      traceStroke(target, stroke);
    }
  }
  assert.deepEqual(calls, ['done'], 'tracing did not finish with the menu blocked');
  view.destroy();
});

test('no menu: the page cannot start a text selection or drag a picture', () => {
  const css = readFileSync(resolve(root, 'docs/css/base.css'), 'utf8');

  function ruleBodies(selector) {
    const bodies = [];
    for (const match of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const selectors = match[1].split(',').map((value) => value.trim());
      if (selectors.includes(selector)) {
        bodies.push(match[2]);
      }
    }
    assert.ok(bodies.length > 0, `missing CSS rule for ${selector}`);
    return bodies.join('\n');
  }

  function declarations(block) {
    const values = new Map();
    for (const part of block.split(';')) {
      const at = part.indexOf(':');
      if (at === -1) {
        continue;
      }
      const name = part.slice(0, at).trim().toLowerCase();
      const value = part.slice(at + 1).trim().toLowerCase();
      if (name) {
        values.set(name, value);
      }
    }
    return values;
  }

  const body = declarations(ruleBodies('body'));
  assert.equal(body.get('user-select'), 'none', 'body does not stop text selection');
  assert.equal(body.get('-webkit-user-select'), 'none', 'body does not stop WebKit text selection');
  assert.equal(body.get('-webkit-touch-callout'), 'none', 'body does not stop the WebKit callout');

  const traceRoot = declarations(ruleBodies('.activity-trace'));
  assert.equal(
    traceRoot.get('user-select'),
    'none',
    'the trace root does not compute user-select none',
  );
  assert.equal(
    traceRoot.get('-webkit-user-select'),
    'none',
    'the trace root does not stop WebKit text selection',
  );
  assert.equal(
    traceRoot.get('-webkit-touch-callout'),
    'none',
    'the trace root does not stop the WebKit callout',
  );

  const pictures = declarations(ruleBodies('img'));
  assert.equal(
    pictures.get('-webkit-user-drag'),
    'none',
    'pictures can still be dragged',
  );
});
