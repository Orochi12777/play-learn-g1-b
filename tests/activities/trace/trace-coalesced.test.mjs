import test from 'node:test';
import assert from 'node:assert/strict';
import { mount } from '../../../docs/activities/trace/activity-trace.js';
import { createActivityApi } from '../../../docs/engine/activity-api.js';
import { TRACE_PRAISE, traceTouchAimOffset } from '../../../docs/activities/trace/activity-trace-logic.js';
import { createFakeDom } from '../../support/fake-dom.mjs';
import { activityData } from '../../support/lesson-activities.mjs';

// The isolated م as the meem lesson draws it (loop from the start dot, then the
// tail). Copied here so this test is about pointer events, not content.
const MEEM_START = { x: 88, y: 84 };
const MEEM_FORM = {
  name: 'isolated',
  start: MEEM_START,
  strokes: [
    'M 88 84 C 88 41.33 152 41.33 152 84 C 152 126.67 88 126.67 88 84 L 70 150',
  ],
};

function makeLesson() {
  return {
    activities: [
      {
        type: 'trace',
        data: {
          picture: 'assets/lessons/u1-meem.svg',
          forms: [JSON.parse(JSON.stringify(MEEM_FORM))],
        },
      },
    ],
  };
}

function cubicAt(p0, p1, p2, p3, t) {
  const mt = 1 - t;
  return {
    x:
      mt * mt * mt * p0.x +
      3 * mt * mt * t * p1.x +
      3 * mt * t * t * p2.x +
      t * t * t * p3.x,
    y:
      mt * mt * mt * p0.y +
      3 * mt * mt * t * p1.y +
      3 * mt * t * t * p2.y +
      t * t * t * p3.y,
  };
}

// 41 finger points along the correct م stroke, like the Android gate's stroke.
function meemFingerPoints() {
  const points = [{ x: MEEM_START.x, y: MEEM_START.y }];
  const top = [MEEM_START, { x: 88, y: 41.33 }, { x: 152, y: 41.33 }, { x: 152, y: 84 }];
  const bottom = [{ x: 152, y: 84 }, { x: 152, y: 126.67 }, { x: 88, y: 126.67 }, { x: 88, y: 84 }];
  for (const curve of [top, bottom]) {
    for (let step = 1; step <= 15; step += 1) {
      points.push(cubicAt(...curve, step / 15));
    }
  }
  const tailFrom = { x: 88, y: 84 };
  const tailTo = { x: 70, y: 150 };
  for (let step = 1; step <= 10; step += 1) {
    const t = step / 10;
    points.push({
      x: tailFrom.x + (tailTo.x - tailFrom.x) * t,
      y: tailFrom.y + (tailTo.y - tailFrom.y) * t,
    });
  }
  return points;
}

// The fake surface sits on the "screen" scaled and shifted, as in the view
// tests, so the view must map clientX/clientY through the screen matrix.
const SCREEN_SCALE = 3.5;
const SCREEN_LEFT = 37;
const SCREEN_TOP = 112;
// These fake touch events carry no contact height, so the touch aim lift is the
// documented fallback (40 px -> 10 px), converted into viewBox units.
const TOUCH_LIFT = traceTouchAimOffset('touch', undefined) / SCREEN_SCALE;

function lifted(points) {
  return points.map((point) => ({ x: point.x, y: point.y - TOUCH_LIFT }));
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
  if (typeof surfaceElement.getScreenCTM !== 'function') {
    surfaceElement.getScreenCTM = () => screenMatrix(surfaceElement);
  }
}

function toScreen(surfaceElement, point) {
  const m = screenMatrix(surfaceElement);
  return {
    x: m.a * point.x + m.c * point.y + m.e,
    y: m.b * point.x + m.d * point.y + m.f,
  };
}

function pointerEvent(type, client, pointerId = 1) {
  return {
    type,
    bubbles: true,
    cancelable: true,
    pointerId,
    pointerType: 'touch',
    isPrimary: true,
    clientX: client.x,
    clientY: client.y,
    x: client.x,
    y: client.y,
    defaultPrevented: false,
    preventCalls: 0,
    preventDefault() {
      this.preventCalls += 1;
      this.defaultPrevented = true;
    },
  };
}

function eventAt(surfaceElement, type, point, pointerId = 1) {
  placeOnScreen(surfaceElement);
  return pointerEvent(type, toScreen(surfaceElement, point), pointerId);
}

function down(surfaceElement, point) {
  const event = eventAt(surfaceElement, 'pointerdown', point);
  surfaceElement.dispatchEvent(event);
  return event;
}

function move(surfaceElement, point) {
  const event = eventAt(surfaceElement, 'pointermove', point);
  surfaceElement.dispatchEvent(event);
  return event;
}

function up(surfaceElement, point) {
  const event = eventAt(surfaceElement, 'pointerup', point);
  surfaceElement.dispatchEvent(event);
  return event;
}

// One pointermove as Chrome sends it when the device is busy: the event itself
// sits at the last point, and getCoalescedEvents() lists every point in order.
// An entry at `unmappableAt` has no usable position and must be skipped.
function coalescedMove(surfaceElement, points, { unmappableAt = null } = {}) {
  placeOnScreen(surfaceElement);
  const entries = points.map((point) =>
    pointerEvent('pointermove', toScreen(surfaceElement, point)),
  );
  if (unmappableAt !== null) {
    const broken = pointerEvent('pointermove', { x: NaN, y: NaN });
    entries.splice(unmappableAt, 0, broken);
  }
  const event = pointerEvent(
    'pointermove',
    toScreen(surfaceElement, points[points.length - 1]),
  );
  event.getCoalescedEvents = () => entries.slice();
  surfaceElement.dispatchEvent(event);
  return { event, entries };
}

function setup() {
  const { container } = createFakeDom();
  const spoken = [];
  const audio = {
    cancel() {},
    speak(input) {
      spoken.push(input);
      return Promise.resolve({ status: 'done' });
    },
  };
  const calls = [];
  // the activity contract (30a): mount(container, its own data, api)
  const view = mount(
    container,
    activityData(makeLesson(), 'trace'),
    createActivityApi({ audio, onDone: () => calls.push('done') }),
  );
  const rootElement = container.querySelector('.activity-trace');
  assert.ok(rootElement, 'the trace activity did not mount');
  return { view, rootElement, calls, spoken };
}

function surface(rootElement) {
  return rootElement.querySelector('.activity-trace-surface');
}

function inkPoints(rootElement) {
  const ink = surface(rootElement).querySelector('.activity-trace-ink');
  assert.ok(ink, 'no ink polyline while drawing');
  return (ink.getAttribute('points') || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((pair) => {
      const [x, y] = pair.split(',').map(Number);
      return { x, y };
    });
}

function assertPointsClose(actual, expected, label) {
  assert.equal(
    actual.length,
    expected.length,
    `${label}: ${actual.length} ink points drawn, ${expected.length} expected`,
  );
  for (let index = 0; index < expected.length; index += 1) {
    assert.ok(
      Math.abs(actual[index].x - expected[index].x) < 1e-6 &&
        Math.abs(actual[index].y - expected[index].y) < 1e-6,
      `${label}: point ${index} is (${actual[index].x}, ${actual[index].y}), expected (${expected[index].x}, ${expected[index].y})`,
    );
  }
}

function assertAccepted(context, label) {
  assert.deepEqual(context.calls, ['done'], `${label}: the correct م stroke was not accepted`);
  assert.equal(context.rootElement.dataset.done, 'true', `${label}: not marked done`);
  assert.equal(context.rootElement.dataset.feedback, undefined, `${label}: shown as wrong`);
  assert.equal(context.spoken.at(-1), TRACE_PRAISE, `${label}: no praise`);
}

function assertRejected(context, label) {
  assert.deepEqual(context.calls, [], `${label}: was accepted`);
  assert.equal(context.rootElement.dataset.feedback, 'wrong', `${label}: not shown as wrong`);
}

test('trace: a stroke whose moves arrive coalesced is drawn and judged from every point, as when they arrive one by one', () => {
  const points = meemFingerPoints();
  assert.equal(points.length, 41);
  const last = points[points.length - 1];

  // (a) one point per pointermove.
  const single = setup();
  const singleSurface = surface(single.rootElement);
  down(singleSurface, points[0]);
  for (const point of points.slice(1)) {
    const event = move(singleSurface, point);
    assert.equal(event.preventCalls, 1, 'a one-point move was not prevented once');
  }
  const singleInk = inkPoints(single.rootElement);
  assertPointsClose(singleInk, lifted(points), 'one by one');
  up(singleSurface, last);
  assertAccepted(single, 'one by one');
  single.view.destroy();

  // (b) the same stroke: the first part one by one, then the busy phone merges
  // the rest of the loop and the tail into three pointermoves.
  const groups = [points.slice(11, 21), points.slice(21, 31), points.slice(31)];
  const merged = setup();
  const mergedSurface = surface(merged.rootElement);
  down(mergedSurface, points[0]);
  for (const point of points.slice(1, 11)) {
    move(mergedSurface, point);
  }
  const sent = groups.map((group, index) =>
    coalescedMove(mergedSurface, group, { unmappableAt: index === 1 ? 4 : null }),
  );
  for (const { event, entries } of sent) {
    assert.equal(event.preventCalls, 1, 'a merged pointermove was not prevented exactly once');
    for (const entry of entries) {
      assert.equal(entry.preventCalls, 0, 'a coalesced entry was prevented on its own');
    }
  }
  assert.ok(
    mergedSurface.classList.contains('drawing'),
    'the stroke stopped drawing during the merged moves',
  );
  const mergedInk = inkPoints(merged.rootElement);
  assertPointsClose(mergedInk, singleInk, 'merged');
  up(mergedSurface, last);
  assertAccepted(merged, 'merged');
  merged.view.destroy();

  // (c) what the events alone carry (one point per event, the coalesced points
  // ignored): straight chords across the loop of م. The judge rejects that,
  // so a view that ignores getCoalescedEvents() cannot pass (b).
  const eventOnly = [...points.slice(0, 11), ...groups.map((group) => group[group.length - 1])];
  assert.ok(eventOnly.length < points.length);
  const chords = setup();
  const chordsSurface = surface(chords.rootElement);
  down(chordsSurface, eventOnly[0]);
  for (const point of eventOnly.slice(1)) {
    move(chordsSurface, point);
  }
  up(chordsSurface, last);
  assertRejected(chords, 'the event points alone');
  chords.view.destroy();
});

test('trace: without getCoalescedEvents, or with an empty list, the event itself is used', () => {
  const points = meemFingerPoints();
  const last = points[points.length - 1];

  // No getCoalescedEvents at all (older browsers, mouse in some engines).
  const plain = setup();
  const plainSurface = surface(plain.rootElement);
  down(plainSurface, points[0]);
  for (const point of points.slice(1)) {
    const event = move(plainSurface, point);
    assert.equal(typeof event.getCoalescedEvents, 'undefined');
    assert.equal(event.preventCalls, 1, 'a move without coalesced points was not prevented once');
  }
  assertPointsClose(inkPoints(plain.rootElement), lifted(points), 'without getCoalescedEvents');
  up(plainSurface, last);
  assertAccepted(plain, 'without getCoalescedEvents');
  plain.view.destroy();

  // getCoalescedEvents() exists but returns an empty list.
  const empty = setup();
  const emptySurface = surface(empty.rootElement);
  down(emptySurface, points[0]);
  for (const point of points.slice(1)) {
    const event = eventAt(emptySurface, 'pointermove', point);
    event.getCoalescedEvents = () => [];
    emptySurface.dispatchEvent(event);
    assert.equal(event.preventCalls, 1, 'a move with an empty list was not prevented once');
  }
  assertPointsClose(inkPoints(empty.rootElement), lifted(points), 'with an empty list');
  up(emptySurface, last);
  assertAccepted(empty, 'with an empty list');
  empty.view.destroy();
});
