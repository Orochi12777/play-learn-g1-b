import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mount } from '../../../docs/activities/trace/activity-trace.js';
import {
  TRACE_LOUPE_BORDER,
  TRACE_LOUPE_GAP,
  TRACE_LOUPE_SIZE,
  TRACE_LOUPE_ZOOM,
  placeTraceLoupe,
  traceTouchAimOffset,
} from '../../../docs/activities/trace/activity-trace-logic.js';
import { createActivityApi } from '../../../docs/engine/activity-api.js';
import { createFakeDom } from '../../support/fake-dom.mjs';
import { activityData, lessonWith } from '../../support/lesson-activities.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const fixture = JSON.parse(
  readFileSync(resolve(here, '../../fixtures/lesson-meem.json'), 'utf8'),
);

const SCREEN_SCALE = 3.5;
const SCREEN_LEFT = 37;
const SCREEN_TOP = 112;
// These fake touch events carry no contact height, so the touch aim lift is the
// documented fallback (40 px -> 10 px), converted into viewBox units.
const TOUCH_LIFT = traceTouchAimOffset('touch', undefined) / SCREEN_SCALE;
const LOUPE_CONTENT = TRACE_LOUPE_SIZE - 2 * TRACE_LOUPE_BORDER;

function makeActivity() {
  return JSON.parse(JSON.stringify(activityData(fixture, 'trace')));
}

function makeLesson(activity = makeActivity()) {
  return lessonWith({ trace: activity });
}

function setup(viewport = { width: 412, height: 915 }) {
  const { document, container } = createFakeDom();
  document.defaultView = {
    innerWidth: viewport.width,
    innerHeight: viewport.height,
  };
  const audio = {
    cancel() {},
    speak() {
      return Promise.resolve({ status: 'done' });
    },
  };
  const calls = [];
  const view = mount(
    container,
    activityData(makeLesson(), 'trace'),
    createActivityApi({ audio, onDone: () => calls.push('done') }),
  );
  const rootElement = container.querySelector('.activity-trace');
  assert.ok(rootElement, 'the trace activity did not mount');
  return { document, container, view, rootElement, calls };
}

function surface(rootElement) {
  return rootElement.querySelector('.activity-trace-surface');
}

function activeForm() {
  return makeActivity().forms.find((form) => form.name === 'isolated');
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

function screenMatrix(surfaceElement) {
  const [minX, minY] = surfaceElement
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

function placeOnScreen(surfaceElement) {
  surfaceElement.getScreenCTM = () => screenMatrix(surfaceElement);
}

function toScreen(surfaceElement, point) {
  const m = screenMatrix(surfaceElement);
  return {
    x: m.a * point.x + m.c * point.y + m.e,
    y: m.b * point.x + m.d * point.y + m.f,
  };
}

function pointerEvent(type, client, { pointerId = 1, pointerType = 'touch' } = {}) {
  return {
    type,
    bubbles: true,
    cancelable: true,
    pointerId,
    pointerType,
    isPrimary: true,
    clientX: client.x,
    clientY: client.y,
    x: client.x,
    y: client.y,
    defaultPrevented: false,
    preventDefault() {
      this.defaultPrevented = true;
    },
  };
}

function dispatchAt(surfaceElement, type, point, options) {
  placeOnScreen(surfaceElement);
  return surfaceElement.dispatchEvent(
    pointerEvent(type, toScreen(surfaceElement, point), options),
  );
}

function down(surfaceElement, point, options) {
  return dispatchAt(surfaceElement, 'pointerdown', point, options);
}

function move(surfaceElement, point, options) {
  return dispatchAt(surfaceElement, 'pointermove', point, options);
}

function up(surfaceElement, point, options) {
  return dispatchAt(surfaceElement, 'pointerup', point, options);
}

function loupes(rootElement) {
  return rootElement.querySelectorAll('.activity-trace-loupe');
}

function oneLoupe(rootElement) {
  const found = loupes(rootElement);
  assert.equal(found.length, 1, `expected exactly one loupe, saw ${found.length}`);
  return found[0];
}

function inkPoints(element) {
  const value = element.getAttribute('points') || '';
  return value
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((pair) => {
      const [x, y] = pair.split(',').map(Number);
      return { x, y };
    });
}

function assertPointsClose(actual, expected, label) {
  assert.equal(actual.length, expected.length, `${label}: point count`);
  for (let index = 0; index < expected.length; index += 1) {
    assert.ok(
      Math.abs(actual[index].x - expected[index].x) < 1e-6 &&
        Math.abs(actual[index].y - expected[index].y) < 1e-6,
      `${label}: point ${index} ${actual[index].x},${actual[index].y}`,
    );
  }
}

function viewBoxOf(svg) {
  const [minX, minY, width, height] = svg
    .getAttribute('viewBox')
    .trim()
    .split(/\s+/)
    .map(Number);
  return { minX, minY, width, height };
}

function traceForm(surfaceElement, form, options) {
  for (const stroke of form.strokes) {
    const points = pointsForStroke(stroke);
    down(surfaceElement, points[0], options);
    for (const point of points.slice(1)) {
      move(surfaceElement, point, options);
    }
    up(surfaceElement, points[points.length - 1], options);
  }
}

function completedForms(rootElement) {
  return rootElement
    .querySelectorAll('.activity-trace-form')
    .filter((button) => button.classList.contains('completed'));
}

test('trace loupe: it shows while a finger or pen draws and hides on lift, cancel and destroy', () => {
  const touch = setup();
  const target = surface(touch.rootElement);
  placeOnScreen(target);
  const points = pointsForStroke(activeForm().strokes[0]);

  down(target, points[0], { pointerType: 'touch' });
  oneLoupe(touch.rootElement);
  move(target, points[3], { pointerType: 'touch' });
  oneLoupe(touch.rootElement);
  up(target, points[3], { pointerType: 'touch' });
  assert.equal(loupes(touch.rootElement).length, 0, 'the loupe stayed after lift');
  touch.view.destroy();

  const pen = setup();
  const penSurface = surface(pen.rootElement);
  placeOnScreen(penSurface);
  down(penSurface, points[0], { pointerType: 'pen' });
  oneLoupe(pen.rootElement);
  up(penSurface, points[0], { pointerType: 'pen' });
  assert.equal(loupes(pen.rootElement).length, 0, 'the loupe stayed after a pen lift');
  pen.view.destroy();

  const cancelled = setup();
  const cancelSurface = surface(cancelled.rootElement);
  placeOnScreen(cancelSurface);
  down(cancelSurface, points[0], { pointerType: 'touch' });
  move(cancelSurface, points[2], { pointerType: 'touch' });
  oneLoupe(cancelled.rootElement);
  dispatchAt(cancelSurface, 'pointercancel', points[2], { pointerType: 'touch' });
  assert.equal(
    loupes(cancelled.rootElement).length,
    0,
    'the loupe stayed after pointercancel',
  );
  cancelled.view.destroy();

  const destroyed = setup();
  const destroySurface = surface(destroyed.rootElement);
  placeOnScreen(destroySurface);
  down(destroySurface, points[0], { pointerType: 'touch' });
  move(destroySurface, points[2], { pointerType: 'touch' });
  oneLoupe(destroyed.rootElement);
  destroyed.view.destroy();
  assert.equal(
    loupes(destroyed.rootElement).length,
    0,
    'destroy left a loupe element behind',
  );
  assert.equal(destroyed.container.childNodes.length, 0, 'destroy left the activity behind');

  const mouse = setup();
  const mouseSurface = surface(mouse.rootElement);
  placeOnScreen(mouseSurface);
  down(mouseSurface, points[0], { pointerType: 'mouse' });
  assert.equal(loupes(mouse.rootElement).length, 0, 'a mouse showed the loupe');
  up(mouseSurface, points[0], { pointerType: 'mouse' });
  mouse.view.destroy();
});

test('trace loupe: it copies the guide and the child\'s line, centred on the finger, at least twice as large', () => {
  const { rootElement, view } = setup();
  const target = surface(rootElement);
  placeOnScreen(target);
  const form = activeForm();
  const points = pointsForStroke(form.strokes[0]);
  const drawn = [points[0]];

  down(target, points[0], { pointerType: 'touch' });
  for (const point of points.slice(1, 6)) {
    move(target, point, { pointerType: 'touch' });
    drawn.push(point);
  }

  const loupe = oneLoupe(rootElement);
  const svg = loupe.querySelector('svg');
  assert.ok(svg, 'the loupe has no svg');
  const guidePaths = loupe.querySelectorAll('.activity-trace-guide');
  assert.equal(
    guidePaths.length,
    form.strokes.length,
    'the loupe did not copy every guide path',
  );
  for (let index = 0; index < form.strokes.length; index += 1) {
    assert.equal(guidePaths[index].getAttribute('d'), form.strokes[index]);
  }
  assert.equal(
    loupe.querySelectorAll('use').length,
    0,
    'the loupe copied the surface with a <use>',
  );

  const surfaceInk = target.querySelector('.activity-trace-ink');
  const loupeInk = loupe.querySelector('.activity-trace-ink');
  assert.ok(surfaceInk, 'the surface has no ink');
  assert.ok(loupeInk, 'the loupe has no ink polyline');
  assert.equal(loupeInk.tagName, 'POLYLINE');
  assertPointsClose(inkPoints(loupeInk), inkPoints(surfaceInk), 'loupe ink');
  const moved = drawn.map((point) => ({
    x: point.x,
    y: point.y - TOUCH_LIFT,
  }));
  assertPointsClose(inkPoints(loupeInk), moved, 'loupe ink follows the moved finger');

  const box = viewBoxOf(svg);
  const last = moved[moved.length - 1];
  assert.ok(
    Math.abs(box.minX + box.width / 2 - last.x) < 1e-6 &&
      Math.abs(box.minY + box.height / 2 - last.y) < 1e-6,
    'the loupe viewBox is not centred on the moved point',
  );
  const loupeScale = LOUPE_CONTENT / box.width;
  assert.ok(
    loupeScale >= 2 * SCREEN_SCALE,
    `the loupe is only ${loupeScale / SCREEN_SCALE}x the surface`,
  );
  assert.ok(
    Math.abs(loupeScale - TRACE_LOUPE_ZOOM * SCREEN_SCALE) < 1e-6,
    'the loupe is not the intended 2.5x magnification',
  );

  const mark = loupe.querySelector('.activity-trace-loupe-mark');
  assert.ok(mark, 'the loupe has no centre mark');
  assert.ok(Math.abs(Number(mark.getAttribute('cx')) - last.x) < 1e-6);
  assert.ok(Math.abs(Number(mark.getAttribute('cy')) - last.y) < 1e-6);

  up(target, drawn[drawn.length - 1], { pointerType: 'touch' });
  view.destroy();
});

test('trace loupe: its place is never under the finger and always on screen', () => {
  const viewports = [
    { width: 412, height: 915 },
    { width: 800, height: 1280 },
    { width: 1280, height: 800 },
  ];
  const size = { width: TRACE_LOUPE_SIZE, height: TRACE_LOUPE_SIZE };
  const distanceToRect = (point, rect) => {
    const dx = Math.max(rect.left - point.x, 0, point.x - (rect.left + rect.width));
    const dy = Math.max(rect.top - point.y, 0, point.y - (rect.top + rect.height));
    return Math.hypot(dx, dy);
  };

  for (const viewport of viewports) {
    const xs = [0, 1, viewport.width / 2, viewport.width - 1, viewport.width];
    const ys = [0, 1, viewport.height / 2, viewport.height - 1, viewport.height];
    for (const x of xs) {
      for (const y of ys) {
        const point = { x, y };
        const place = placeTraceLoupe(point, size, viewport);
        const rect = { ...place, width: size.width, height: size.height };
        assert.ok(place.left >= 0, `left off screen at ${x},${y}`);
        assert.ok(place.top >= 0, `top off screen at ${x},${y}`);
        assert.ok(
          place.left + size.width <= viewport.width,
          `right off screen at ${x},${y}`,
        );
        assert.ok(
          place.top + size.height <= viewport.height,
          `bottom off screen at ${x},${y}`,
        );
        assert.ok(
          distanceToRect(point, rect) >= TRACE_LOUPE_GAP - 1e-9,
          `the loupe is under or too near the finger at ${x},${y}`,
        );
      }
    }
  }

  const topMiddle = placeTraceLoupe(
    { x: 206, y: 4 },
    size,
    { width: 412, height: 915 },
  );
  assert.ok(
    topMiddle.top >= 4,
    'a finger near the top still got a loupe placed above it',
  );

  const { rootElement, view } = setup();
  const target = surface(rootElement);
  const form = activeForm();
  const finger = { x: form.start.x, y: form.start.y };
  const client = { x: 206, y: 5 };
  target.getScreenCTM = () => ({
    a: 1,
    b: 0,
    c: 0,
    d: 1,
    e: client.x - finger.x,
    f: client.y - finger.y,
  });
  target.dispatchEvent(pointerEvent('pointerdown', client, { pointerType: 'touch' }));
  const loupe = oneLoupe(rootElement);
  const expected = placeTraceLoupe(
    client,
    { width: TRACE_LOUPE_SIZE, height: TRACE_LOUPE_SIZE },
    { width: 412, height: 915 },
  );
  assert.equal(loupe.style.left, `${expected.left}px`);
  assert.equal(loupe.style.top, `${expected.top}px`);
  view.destroy();
});

test('trace loupe: strokes are judged exactly as without it', () => {
  const withLoupe = setup();
  for (const name of ['isolated', 'initial', 'middle', 'final']) {
    const target = surface(withLoupe.rootElement);
    placeOnScreen(target);
    assert.equal(target.dataset.formName, name);
    const form = makeActivity().forms.find((entry) => entry.name === name);
    traceForm(target, form, { pointerType: 'touch' });
  }
  assert.deepEqual(withLoupe.calls, ['done'], 'a correct touch trace was not accepted');
  assert.equal(withLoupe.rootElement.dataset.done, 'true');
  assert.equal(completedForms(withLoupe.rootElement).length, 4);
  withLoupe.view.destroy();

  const withoutLoupe = setup();
  for (const name of ['isolated', 'initial', 'middle', 'final']) {
    const target = surface(withoutLoupe.rootElement);
    placeOnScreen(target);
    const form = makeActivity().forms.find((entry) => entry.name === name);
    traceForm(target, form, { pointerType: 'mouse' });
  }
  assert.deepEqual(withoutLoupe.calls, ['done'], 'a correct mouse trace was not accepted');
  assert.equal(completedForms(withoutLoupe.rootElement).length, 4);
  withoutLoupe.view.destroy();

  const wrongWithLoupe = setup();
  const wrongSurface = surface(wrongWithLoupe.rootElement);
  placeOnScreen(wrongSurface);
  const reversed = pointsForStroke(activeForm().strokes[0]).reverse();
  down(wrongSurface, reversed[0], { pointerType: 'touch' });
  for (const point of reversed.slice(1)) {
    move(wrongSurface, point, { pointerType: 'touch' });
  }
  up(wrongSurface, reversed[reversed.length - 1], { pointerType: 'touch' });
  assert.deepEqual(wrongWithLoupe.calls, [], 'a wrong stroke was accepted');
  assert.equal(wrongWithLoupe.rootElement.dataset.feedback, 'wrong');
  assert.equal(completedForms(wrongWithLoupe.rootElement).length, 0);
  wrongWithLoupe.view.destroy();
});
