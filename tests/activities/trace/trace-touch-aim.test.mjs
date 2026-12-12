import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mount } from '../../../docs/activities/trace/activity-trace.js';
import {
  TRACE_LOUPE_SIZE,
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
const VIEWPORT = { width: 412, height: 915 };

function makeActivity() {
  return JSON.parse(JSON.stringify(activityData(fixture, 'trace')));
}

function setup() {
  const { document, container } = createFakeDom();
  document.defaultView = {
    innerWidth: VIEWPORT.width,
    innerHeight: VIEWPORT.height,
  };
  const audio = {
    cancel() {},
    speak() {
      return Promise.resolve({ status: 'done' });
    },
  };
  const view = mount(
    container,
    activityData(lessonWith({ trace: makeActivity() }), 'trace'),
    createActivityApi({ audio }),
  );
  const rootElement = container.querySelector('.activity-trace');
  assert.ok(rootElement, 'the trace activity did not mount');
  return { document, container, view, rootElement };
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

function pointerEvent(
  type,
  client,
  { pointerId = 1, pointerType = 'touch', height } = {},
) {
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
    height,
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

function inkToScreen(surfaceElement, point) {
  const m = screenMatrix(surfaceElement);
  return {
    x: m.a * point.x + m.c * point.y + m.e,
    y: m.b * point.x + m.d * point.y + m.f,
  };
}

function oneLoupe(rootElement) {
  const found = rootElement.querySelectorAll('.activity-trace-loupe');
  assert.equal(found.length, 1, `expected exactly one loupe, saw ${found.length}`);
  return found[0];
}

function viewBoxOf(svg) {
  const [minX, minY, width, height] = svg
    .getAttribute('viewBox')
    .trim()
    .split(/\s+/)
    .map(Number);
  return { minX, minY, width, height };
}

test('touch aim: a touch point is drawn k px above where the screen reports it', () => {
  const height = 28;
  const k = traceTouchAimOffset('touch', height);
  assert.equal(k, 7, 'the contact height did not give the expected lift');

  const { rootElement, view } = setup();
  const target = surface(rootElement);
  placeOnScreen(target);
  const points = pointsForStroke(activeForm().strokes[0]);
  const options = { pointerType: 'touch', height };
  const drawn = [points[0]];

  dispatchAt(target, 'pointerdown', points[0], options);
  for (const point of points.slice(1, 7)) {
    dispatchAt(target, 'pointermove', point, options);
    drawn.push(point);
  }

  const ink = target.querySelector('.activity-trace-ink');
  assert.ok(ink, 'no ink was drawn for the touch');
  const inkPointsOnScreen = inkPoints(ink).map((point) =>
    inkToScreen(target, point),
  );
  assert.equal(
    inkPointsOnScreen.length,
    drawn.length,
    'the touch did not draw every point',
  );
  for (let index = 0; index < drawn.length; index += 1) {
    const reported = toScreen(target, drawn[index]);
    const actual = inkPointsOnScreen[index];
    assert.ok(
      Math.abs(actual.x - reported.x) <= 1.5,
      `ink point ${index} moved sideways: ${actual.x} vs ${reported.x}`,
    );
    assert.ok(
      Math.abs(reported.y - actual.y - k) <= 1.5,
      `ink point ${index} is ${reported.y - actual.y} px above the report, expected ${k}`,
    );
  }
  view.destroy();
});

test('touch aim: k follows the contact height within 6 to 14 px, and 10 px without a height', () => {
  assert.equal(traceTouchAimOffset('touch', undefined), 10);
  assert.equal(traceTouchAimOffset('touch', Number.NaN), 10);
  assert.equal(traceTouchAimOffset('touch', Number.POSITIVE_INFINITY), 10);
  assert.equal(traceTouchAimOffset('touch', 0), 10);
  assert.equal(traceTouchAimOffset('touch', 1), 10);

  assert.equal(traceTouchAimOffset('touch', 8), 6);
  assert.equal(traceTouchAimOffset('touch', 12), 6);
  assert.equal(traceTouchAimOffset('touch', 24), 6);
  assert.equal(traceTouchAimOffset('touch', 28), 7);
  assert.equal(traceTouchAimOffset('touch', 40), 10);
  assert.equal(traceTouchAimOffset('touch', 56), 14);
  assert.equal(traceTouchAimOffset('touch', 60), 14);
  assert.equal(traceTouchAimOffset('touch', 100), 14);

  for (let height = 2; height <= 200; height += 1) {
    const k = traceTouchAimOffset('touch', height);
    assert.ok(k >= 6 && k <= 14, `touch height ${height} gave k=${k}`);
    assert.equal(k, Math.min(14, Math.max(6, Math.round(0.25 * height))));
  }
  assert.equal(traceTouchAimOffset('pen', 28), 0);
  assert.equal(traceTouchAimOffset('mouse', 28), 0);
});

test('touch aim: pen and mouse points are used exactly as reported', () => {
  for (const pointerType of ['pen', 'mouse']) {
    const { rootElement, view } = setup();
    const target = surface(rootElement);
    placeOnScreen(target);
    const points = pointsForStroke(activeForm().strokes[0]);
    const options = { pointerType, height: 28 };
    const drawn = [points[0]];

    dispatchAt(target, 'pointerdown', points[0], options);
    for (const point of points.slice(1, 7)) {
      dispatchAt(target, 'pointermove', point, options);
      drawn.push(point);
    }

    const ink = target.querySelector('.activity-trace-ink');
    assert.ok(ink, `no ink was drawn for the ${pointerType}`);
    const actual = inkPoints(ink);
    assert.equal(actual.length, drawn.length, `${pointerType} point count`);
    for (let index = 0; index < drawn.length; index += 1) {
      assert.ok(
        Math.abs(actual[index].x - drawn[index].x) < 1e-6 &&
          Math.abs(actual[index].y - drawn[index].y) < 1e-6,
        `${pointerType} point ${index} was moved: ${actual[index].x},${actual[index].y} vs ${drawn[index].x},${drawn[index].y}`,
      );
    }
    view.destroy();
  }
});

test('touch aim: the loupe centres on the moved point and is placed from the finger', () => {
  const height = 28;
  const k = traceTouchAimOffset('touch', height);
  const { rootElement, view } = setup();
  const target = surface(rootElement);
  placeOnScreen(target);
  const points = pointsForStroke(activeForm().strokes[0]);
  const options = { pointerType: 'touch', height };

  dispatchAt(target, 'pointerdown', points[0], options);
  for (const point of points.slice(1, 4)) {
    dispatchAt(target, 'pointermove', point, options);
  }

  const reportedLast = points[3];
  const movedLast = {
    x: reportedLast.x,
    y: reportedLast.y - k / SCREEN_SCALE,
  };
  const loupe = oneLoupe(rootElement);
  const svg = loupe.querySelector('svg');
  assert.ok(svg, 'the loupe has no svg');
  const box = viewBoxOf(svg);
  assert.ok(
    Math.abs(box.minX + box.width / 2 - movedLast.x) < 1e-6 &&
      Math.abs(box.minY + box.height / 2 - movedLast.y) < 1e-6,
    'the loupe view is not centred on the moved touch point',
  );

  const mark = loupe.querySelector('.activity-trace-loupe-mark');
  assert.ok(mark, 'the loupe has no centre mark');
  assert.ok(Math.abs(Number(mark.getAttribute('cx')) - movedLast.x) < 1e-6);
  assert.ok(Math.abs(Number(mark.getAttribute('cy')) - movedLast.y) < 1e-6);

  const client = toScreen(target, reportedLast);
  const expected = placeTraceLoupe(
    client,
    { width: TRACE_LOUPE_SIZE, height: TRACE_LOUPE_SIZE },
    VIEWPORT,
  );
  assert.equal(loupe.style.left, `${expected.left}px`);
  assert.equal(loupe.style.top, `${expected.top}px`);
  view.destroy();
});
