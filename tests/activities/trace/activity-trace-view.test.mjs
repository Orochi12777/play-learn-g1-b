import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mount, surfacePoint } from '../../../docs/activities/trace/activity-trace.js';
import { createActivityApi } from '../../../docs/engine/activity-api.js';
import {
  TRACE_FORM_ORDER,
  TRACE_PRAISE,
  TRACE_WRONG_FEEDBACK,
  traceTouchAimOffset,
} from '../../../docs/activities/trace/activity-trace-logic.js';
import { createFakeDom } from '../../support/fake-dom.mjs';
import { activityData, lessonWith } from '../../support/lesson-activities.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../../..');
const fixture = JSON.parse(
  readFileSync(resolve(here, '../../fixtures/lesson-meem.json'), 'utf8'),
);

function makeActivity() {
  return JSON.parse(JSON.stringify(activityData(fixture, 'trace')));
}

function makeLesson(activity = makeActivity()) {
  return lessonWith({ trace: activity });
}

function makeAudio() {
  const events = [];
  return {
    events,
    cancel() {
      events.push({ type: 'cancel' });
    },
    speak(input) {
      events.push({ type: 'speak', input });
      return Promise.resolve({ status: 'done' });
    },
  };
}

function setup({ lesson = makeLesson(), activity } = {}) {
  const { document, container } = createFakeDom();
  const audio = makeAudio();
  const calls = [];
  const given = activity ? makeLesson(activity) : lesson;
  const view = mount(
    container,
    activityData(given, 'trace'),
    createActivityApi({ audio, onDone: () => calls.push('done') }),
  );
  const rootElement = container.querySelector('.activity-trace');
  return { document, container, audio, calls, view, rootElement };
}

function spoken(audio) {
  return audio.events
    .filter((event) => event.type === 'speak')
    .map((event) => event.input);
}

function formButton(rootElement, name) {
  return rootElement
    .querySelectorAll('.activity-trace-form')
    .find((button) => button.dataset.formName === name);
}

function surface(rootElement) {
  return rootElement.querySelector('.activity-trace-surface');
}

function guidePaths(rootElement) {
  return surface(rootElement).querySelectorAll('.activity-trace-guide');
}

function completedForms(rootElement) {
  return rootElement
    .querySelectorAll('.activity-trace-form')
    .filter((button) => button.classList.contains('completed'));
}

function parsePath(data) {
  const tokens = data.match(
    /[a-zA-Z]|[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/g,
  );
  if (!tokens) {
    throw new Error(`unparseable path: ${data}`);
  }
  const points = [];
  let index = 0;
  let command = null;
  let current = { x: 0, y: 0 };
  const read = () => {
    const value = Number(tokens[index]);
    index += 1;
    if (!Number.isFinite(value)) {
      throw new Error(`bad number in path: ${data}`);
    }
    return value;
  };
  const push = (point) => {
    const last = points[points.length - 1];
    if (!last || last.x !== point.x || last.y !== point.y) {
      points.push(point);
    }
  };
  while (index < tokens.length) {
    if (/[a-zA-Z]/.test(tokens[index])) {
      command = tokens[index];
      index += 1;
    }
    if (!command) {
      throw new Error(`missing command in path: ${data}`);
    }
    const upper = command.toUpperCase();
    const relative = command !== upper;
    const baseX = relative ? current.x : 0;
    const baseY = relative ? current.y : 0;
    if (upper === 'M' || upper === 'L') {
      const point = { x: baseX + read(), y: baseY + read() };
      push(point);
      current = point;
      if (upper === 'M') {
        command = relative ? 'l' : 'L';
      }
    } else if (upper === 'Z') {
      push({ x: points[0].x, y: points[0].y });
      command = null;
    } else {
      throw new Error(`unsupported path command ${command}`);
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

// The fake surface sits on the "screen" scaled and shifted, so viewport
// pixels (clientX/clientY, and x/y which alias them in browsers) are never
// equal to viewBox units. A view that reads screen pixels as viewBox units
// cannot complete a trace.
const SCREEN_SCALE = 3.5;
const SCREEN_LEFT = 37;
const SCREEN_TOP = 112;
// These fake touch events carry no contact height, so the touch aim lift is the
// documented fallback (40 px -> 10 px), converted into viewBox units.
const TOUCH_LIFT = traceTouchAimOffset('touch', undefined) / SCREEN_SCALE;

function lifted(point) {
  return { x: point.x, y: point.y - TOUCH_LIFT };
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
    preventDefault() {
      this.defaultPrevented = true;
    },
  };
}

function dispatchAt(surfaceElement, type, point, pointerId = 1) {
  placeOnScreen(surfaceElement);
  return surfaceElement.dispatchEvent(
    pointerEvent(type, toScreen(surfaceElement, point), pointerId),
  );
}

function down(surfaceElement, point, pointerId = 1) {
  return dispatchAt(surfaceElement, 'pointerdown', point, pointerId);
}

function move(surfaceElement, point, pointerId = 1) {
  return dispatchAt(surfaceElement, 'pointermove', point, pointerId);
}

function up(surfaceElement, point, pointerId = 1) {
  return dispatchAt(surfaceElement, 'pointerup', point, pointerId);
}

function traceStroke(surfaceElement, stroke, { pointerId = 1, reverse = false } = {}) {
  const points = pointsForStroke(stroke);
  if (reverse) {
    points.reverse();
  }
  down(surfaceElement, points[0], pointerId);
  for (const point of points.slice(1)) {
    move(surfaceElement, point, pointerId);
  }
  up(surfaceElement, points[points.length - 1], pointerId);
}

function traceForm(rootElement, form, options) {
  for (const stroke of form.strokes) {
    traceStroke(surface(rootElement), stroke, options);
  }
}

function inkPolyline(rootElement) {
  return surface(rootElement).querySelector('.activity-trace-ink');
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

function assertPointsClose(actual, expected) {
  assert.equal(actual.length, expected.length);
  for (let index = 0; index < expected.length; index += 1) {
    assert.ok(
      Math.abs(actual[index].x - expected[index].x) < 1e-6,
      `point ${index} x: ${actual[index].x} != ${expected[index].x}`,
    );
    assert.ok(
      Math.abs(actual[index].y - expected[index].y) < 1e-6,
      `point ${index} y: ${actual[index].y} != ${expected[index].y}`,
    );
  }
}

test('a mounted activity shows the picture, four form pictures, and the tracing guide', () => {
  const activity = makeActivity();
  const { audio, rootElement } = setup({ activity });

  assert.ok(rootElement, 'the activity root was not mounted');
  assert.equal(rootElement.textContent, '', 'the trace screen shows no written text');
  const picture = rootElement.querySelector('.activity-trace-picture');
  assert.equal(picture.getAttribute('src'), activity.picture);
  assert.equal(picture.getAttribute('alt'), '');

  const buttons = rootElement.querySelectorAll('.activity-trace-form');
  assert.equal(buttons.length, 4);
  for (const button of buttons) {
    assert.ok(button.classList.contains('touch-target'));
    assert.equal(button.querySelectorAll('img').length, 0);
    assert.equal(button.querySelectorAll('svg').length, 1);
    assert.equal(button.textContent, '', 'every form button is a picture button');
  }
  assert.deepEqual(
    buttons.map((button) => button.dataset.formName),
    [...TRACE_FORM_ORDER],
  );

  const active = activity.forms.find((form) => form.name === 'isolated');
  const paths = guidePaths(rootElement);
  assert.equal(paths.length, active.strokes.length);
  assert.equal(paths[0].getAttribute('d'), active.strokes[0]);
  assert.match(paths[0].getAttribute('marker-start'), /^url\(#/);
  assert.match(paths[0].getAttribute('marker-mid'), /^url\(#/);
  assert.ok(surface(rootElement).querySelectorAll('marker').length >= 1);

  const dot = surface(rootElement).querySelector('.activity-trace-start-dot');
  assert.ok(dot, 'the start dot is missing');
  assert.equal(dot.getAttribute('cx'), String(active.start.x));
  assert.equal(dot.getAttribute('cy'), String(active.start.y));

  const css = readFileSync(resolve(root, 'docs/css/base.css'), 'utf8');
  const guide = css.match(/\.activity-trace-guide\s*\{([^}]*)\}/);
  assert.ok(guide, 'the dotted guide rule is missing');
  assert.match(guide[1], /stroke-dasharray/);
  assert.deepEqual(spoken(audio), []);
});

test('tapping a form picture shows that form and leaves the others available', () => {
  const activity = makeActivity();
  const { rootElement } = setup({ activity });
  const button = formButton(rootElement, 'final');

  button.click();

  assert.equal(surface(rootElement).dataset.formName, 'final');
  assert.ok(button.classList.contains('active'));
  assert.equal(formButton(rootElement, 'isolated').classList.contains('active'), false);
  const final = activity.forms.find((form) => form.name === 'final');
  assert.deepEqual(
    guidePaths(rootElement).map((path) => path.getAttribute('d')),
    final.strokes,
  );
  const dot = surface(rootElement).querySelector('.activity-trace-start-dot');
  assert.equal(dot.getAttribute('cx'), String(final.start.x));
  assert.equal(dot.getAttribute('cy'), String(final.start.y));
});

test('an accurate pointer trace of all four forms finishes once and shows no star', () => {
  const activity = makeActivity();
  const { audio, calls, rootElement } = setup({ activity });

  for (const name of TRACE_FORM_ORDER) {
    assert.equal(surface(rootElement).dataset.formName, name);
    const form = activity.forms.find((entry) => entry.name === name);
    traceForm(rootElement, form);
  }

  assert.deepEqual(calls, ['done']);
  assert.equal(rootElement.dataset.done, 'true');
  assert.equal(spoken(audio).at(-1), TRACE_PRAISE);
  assert.equal(
    spoken(audio).filter((value) => value === TRACE_PRAISE).length,
    TRACE_FORM_ORDER.length,
  );
  assert.equal(rootElement.querySelectorAll('img[src="assets/star.svg"]').length, 0);
  assert.equal(completedForms(rootElement).length, 4);
});

test('a wrong trace is gentle, keeps the same form open, and can be retried', () => {
  const activity = makeActivity();
  const { audio, calls, rootElement } = setup({ activity });
  const form = activity.forms.find((entry) => entry.name === 'isolated');

  traceStroke(surface(rootElement), form.strokes[0], { reverse: true });

  assert.deepEqual(calls, []);
  assert.equal(rootElement.dataset.feedback, 'wrong');
  assert.equal(surface(rootElement).dataset.formName, 'isolated');
  assert.equal(completedForms(rootElement).length, 0);
  assert.equal(spoken(audio).at(-1), TRACE_WRONG_FEEDBACK);

  traceForm(rootElement, form);
  assert.equal(completedForms(rootElement).length, 1);
  assert.equal(rootElement.dataset.feedback, undefined);
  assert.deepEqual(calls, []);

  for (const name of TRACE_FORM_ORDER.slice(1)) {
    traceForm(rootElement, activity.forms.find((entry) => entry.name === name));
  }
  assert.deepEqual(calls, ['done']);
});

test('cancelling mid-stroke keeps nothing and a fresh stroke can be traced', () => {
  const activity = makeActivity();
  const { calls, rootElement } = setup({ activity });
  const form = activity.forms.find((entry) => entry.name === 'isolated');
  const points = pointsForStroke(form.strokes[0]);

  down(surface(rootElement), points[0]);
  for (const point of points.slice(1, Math.floor(points.length / 2))) {
    move(surface(rootElement), point);
  }
  dispatchAt(surface(rootElement), 'pointercancel', points[0]);

  assert.deepEqual(calls, []);
  assert.equal(completedForms(rootElement).length, 0);
  assert.equal(surface(rootElement).dataset.formName, 'isolated');

  traceForm(rootElement, form);
  assert.equal(completedForms(rootElement).length, 1);
});

test('destroying mid-stroke removes the view, keeps nothing, and ignores late events', () => {
  const activity = makeActivity();
  const { audio, calls, container, view, rootElement } = setup({ activity });
  const form = activity.forms.find((entry) => entry.name === 'isolated');
  const points = pointsForStroke(form.strokes[0]);

  down(surface(rootElement), points[0]);
  move(surface(rootElement), points[Math.floor(points.length / 2)]);
  view.destroy();

  assert.equal(container.childNodes.length, 0);
  assert.equal(rootElement.parentNode, null);
  assert.deepEqual(calls, []);
  assert.ok(audio.events.some((event) => event.type === 'cancel'));
  const afterDestroy = audio.events.length;
  up(surface(rootElement), points[points.length - 1]);
  assert.deepEqual(calls, []);
  assert.equal(audio.events.length, afterDestroy);
  assert.doesNotThrow(() => view.destroy());
});

test('pointer positions come from clientX/clientY through the screen matrix, never from x/y or offsetX/offsetY', () => {
  const box = { minX: 0, minY: 0, width: 100, height: 100 };
  const scaled = {
    getScreenCTM: () => ({ a: 2, b: 0, c: 0, d: 2, e: 100, f: 50 }),
  };
  assert.deepEqual(
    surfacePoint(scaled, box, {
      clientX: 140,
      clientY: 90,
      x: 7,
      y: 9,
      offsetX: 3,
      offsetY: 4,
    }),
    { x: 20, y: 20 },
  );

  // A rotated matrix proves the whole 2x2 part is inverted, not just a and d.
  const rotated = {
    getScreenCTM: () => ({ a: 0, b: 2, c: -2, d: 0, e: 10, f: 20 }),
  };
  assert.deepEqual(surfacePoint(rotated, box, { clientX: 2, clientY: 26 }), {
    x: 3,
    y: 4,
  });
});

test('without a screen matrix the bounding box is used, minus the border and the letterbox', () => {
  // Border box 412x212 with a 6 px border: content 400x200. A 100x100 viewBox
  // drawn with xMidYMid meet scales by 2 and is centred 100 px from the left.
  const svg = {
    getScreenCTM: () => null,
    getBoundingClientRect: () => ({ left: 100, top: 50, width: 412, height: 212 }),
    clientLeft: 6,
    clientTop: 6,
    clientWidth: 400,
    clientHeight: 200,
  };
  const box = { minX: -10, minY: -10, width: 100, height: 100 };
  assert.deepEqual(
    surfacePoint(svg, box, { clientX: 306, clientY: 106, x: 1, y: 2 }),
    { x: 40, y: 15 },
  );
});

test('a pointer position that cannot be mapped is not guessed', () => {
  const box = { minX: 0, minY: 0, width: 100, height: 100 };
  const scaled = {
    getScreenCTM: () => ({ a: 2, b: 0, c: 0, d: 2, e: 0, f: 0 }),
  };
  assert.equal(surfacePoint(scaled, box, { x: 5, y: 5, offsetX: 5, offsetY: 5 }), null);
  assert.equal(surfacePoint({}, box, { clientX: 5, clientY: 5 }), null);
  const flat = { getScreenCTM: () => ({ a: 0, b: 0, c: 0, d: 0, e: 0, f: 0 }) };
  assert.equal(surfacePoint(flat, box, { clientX: 5, clientY: 5 }), null);
});

test('screen pixels are never judged as if they were viewBox units', () => {
  const activity = makeActivity();
  const { calls, rootElement } = setup({ activity });
  const form = activity.forms.find((entry) => entry.name === 'isolated');
  const target = surface(rootElement);
  placeOnScreen(target);

  // Viewport pixels equal to the viewBox numbers: on this screen they are far
  // away from the letter, so nothing may complete.
  for (const stroke of form.strokes) {
    const points = pointsForStroke(stroke);
    target.dispatchEvent(pointerEvent('pointerdown', points[0]));
    for (const point of points.slice(1)) {
      target.dispatchEvent(pointerEvent('pointermove', point));
    }
    target.dispatchEvent(pointerEvent('pointerup', points[points.length - 1]));
  }
  assert.equal(completedForms(rootElement).length, 0);
  assert.deepEqual(calls, []);

  // The same trace placed on the screen through the surface's matrix works.
  traceForm(rootElement, form);
  assert.equal(completedForms(rootElement).length, 1);
});

test('a surface that is not laid out ignores the finger without throwing', () => {
  const activity = makeActivity();
  const { calls, rootElement } = setup({ activity });
  const target = surface(rootElement);
  const event = pointerEvent('pointerdown', { x: 50, y: 50 });

  assert.doesNotThrow(() => target.dispatchEvent(event));
  assert.equal(target.classList.contains('drawing'), false);
  assert.equal(completedForms(rootElement).length, 0);
  assert.deepEqual(calls, []);
});

test('a lesson without trace data mounts nothing and speaks nothing', () => {
  const { container, audio, calls, rootElement, view } = setup({
    lesson: lessonWith({ 'listen-pick': { picture: 'assets/start.svg' } }),
  });

  assert.equal(rootElement, null);
  assert.equal(container.childNodes.length, 0);
  assert.deepEqual(audio.events, []);
  assert.deepEqual(calls, []);
  assert.equal(typeof view.destroy, 'function');
  assert.doesNotThrow(() => view.destroy());
});

test('tracing cannot scroll or zoom the page', () => {
  const css = readFileSync(resolve(root, 'docs/css/base.css'), 'utf8');
  const surfaceRule = css.match(/\.activity-trace-surface\s*\{([^}]*)\}/);
  assert.ok(surfaceRule, 'the tracing surface rule is missing');
  assert.match(surfaceRule[1], /touch-action\s*:\s*none/);
  assert.match(surfaceRule[1], /overscroll-behavior\s*:\s*contain/);
  assert.match(surfaceRule[1], /user-select\s*:\s*none/);
});

test('the trace modules use only the injected audio module, no network, and no star', () => {
  const files = [
    resolve(root, 'docs/activities/trace/activity-trace.js'),
    resolve(root, 'docs/activities/trace/activity-trace-logic.js'),
  ];
  for (const file of files) {
    const source = readFileSync(file, 'utf8');
    assert.doesNotMatch(source, /\bspeechSynthesis\b/);
    assert.doesNotMatch(source, /\bnew\s+Audio\b/);
    assert.doesNotMatch(source, /\bfetch\s*\(/);
    assert.doesNotMatch(source, /XMLHttpRequest|WebSocket|EventSource/);
    assert.doesNotMatch(source, /localStorage|sessionStorage|indexedDB/);
    assert.doesNotMatch(source, /assets\/star\.svg/);
  }
});

test("trace: the finger's line is drawn while dragging", () => {
  const activity = makeActivity();
  const { rootElement } = setup({ activity });
  const form = activity.forms.find((entry) => entry.name === 'isolated');
  const points = pointsForStroke(form.strokes[0]);

  down(surface(rootElement), points[0]);
  const drawn = [points[0]];
  for (const point of points.slice(1, 7)) {
    move(surface(rootElement), point);
    drawn.push(point);
  }

  const ink = inkPolyline(rootElement);
  assert.ok(ink, 'no .activity-trace-ink polyline in the surface while dragging');
  assert.equal(ink.tagName, 'POLYLINE');
  assert.ok(ink.classList.contains('activity-trace-ink'));
  assertPointsClose(inkPoints(ink), drawn.map(lifted));
});

test('trace: a wrong attempt is visible without sound', async () => {
  const silentAudio = {
    cancel() {},
    speak() {
      return Promise.resolve({ status: 'silent' });
    },
  };
  const { container } = createFakeDom();
  const view = mount(
    container,
    activityData(makeLesson(), 'trace'),
    createActivityApi({ audio: silentAudio }),
  );
  const activity = makeActivity();
  const rootElement = container.querySelector('.activity-trace');
  const form = activity.forms.find((entry) => entry.name === 'isolated');

  traceStroke(surface(rootElement), form.strokes[0], { reverse: true });

  assert.equal(rootElement.dataset.feedback, 'wrong');
  assert.ok(surface(rootElement).classList.contains('wrong'));
  const ink = inkPolyline(rootElement);
  assert.ok(ink, 'the wrong stroke disappeared immediately');
  assert.equal(rootElement.textContent, '', 'the wrong state added visible text');

  await new Promise((resolve) => setTimeout(resolve, 1200));

  assert.equal(inkPolyline(rootElement), null, 'the wrong ink never cleared');
  assert.equal(rootElement.dataset.feedback, undefined);
  assert.equal(surface(rootElement).classList.contains('wrong'), false);
  assert.equal(container.childNodes.length, 1);
  view.destroy();
});

test('trace: a touch-down far from the start dot shows where to start', () => {
  const activity = makeActivity();
  const { rootElement } = setup({ activity });
  const target = surface(rootElement);
  const form = activity.forms.find((entry) => entry.name === 'isolated');
  const dot = target.querySelector('.activity-trace-start-dot');

  assert.equal(dot.classList.contains('activity-trace-start-hint'), false);

  down(target, { x: form.start.x + 70, y: form.start.y + 70 });

  assert.ok(
    dot.classList.contains('activity-trace-start-hint'),
    'the start dot did not show the hint on a far touch-down',
  );
});

test('trace: every wrong attempt pulses the start dot and tints the letter outline', async () => {
  const activity = makeActivity();
  const { rootElement } = setup({ activity });
  const target = surface(rootElement);
  const form = activity.forms.find((entry) => entry.name === 'isolated');
  const points = pointsForStroke(form.strokes[0]);
  const stop = Math.max(2, Math.floor(points.length / 3));

  down(target, points[0]);
  for (const point of points.slice(1, stop)) {
    move(target, point);
  }
  up(target, points[stop - 1]);

  assert.equal(rootElement.dataset.feedback, 'wrong');
  const dot = target.querySelector('.activity-trace-start-dot');
  assert.ok(
    dot.classList.contains('activity-trace-start-pulse'),
    'the start dot did not pulse after a wrong attempt',
  );
  for (const guide of guidePaths(rootElement)) {
    assert.ok(
      guide.classList.contains('activity-trace-guide-tint'),
      'the letter outline was not tinted after a wrong attempt',
    );
  }
  assert.ok(
    rootElement
      .querySelector('.activity-trace-guide')
      .classList.contains('activity-trace-guide-tint'),
    'the first letter outline in the page was not tinted after a wrong attempt',
  );
  assert.ok(inkPolyline(rootElement), 'the wrong ink was not kept visible');

  await new Promise((resolve) => setTimeout(resolve, 1200));

  assert.equal(
    dot.classList.contains('activity-trace-start-pulse'),
    false,
    'the start dot kept pulsing after the wrong state ended',
  );
  for (const guide of guidePaths(rootElement)) {
    assert.equal(
      guide.classList.contains('activity-trace-guide-tint'),
      false,
      'the letter outline kept its tint after the wrong state ended',
    );
  }
  assert.equal(
    rootElement
      .querySelector('.activity-trace-guide')
      .classList.contains('activity-trace-guide-tint'),
    false,
    'the first letter outline kept its tint after the wrong state ended',
  );
  assert.equal(inkPolyline(rootElement), null, 'the wrong ink never cleared');
  assert.equal(rootElement.dataset.feedback, undefined);
  assert.equal(target.classList.contains('wrong'), false);
});
