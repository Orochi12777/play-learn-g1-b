import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mount } from '../../../docs/activities/trace/activity-trace.js';
import {
  TRACE_DEMO_FADE_MS,
  TRACE_DEMO_REDUCED_HOLD_MS,
  TRACE_DEMO_STROKE_MS,
  traceDemoAt,
} from '../../../docs/activities/trace/activity-trace-logic.js';
import { createActivityApi } from '../../../docs/engine/activity-api.js';
import { createFakeDom } from '../../support/fake-dom.mjs';
import { activityData, lessonWith } from '../../support/lesson-activities.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../../..');

const SCREEN_SCALE = 3.5;
const SCREEN_LEFT = 37;
const SCREEN_TOP = 112;

function toyActivity() {
  return {
    forms: [
      {
        name: 'isolated',
        start: { x: 0, y: 0 },
        strokes: ['M 0 0 L 100 0'],
      },
      {
        name: 'initial',
        start: { x: 0, y: 50 },
        strokes: ['M 0 50 L 100 50'],
      },
    ],
  };
}

function setup({ activity = toyActivity(), reduced = false } = {}) {
  const { document, container } = createFakeDom();
  document.defaultView = {
    innerWidth: 412,
    innerHeight: 915,
    matchMedia: () => ({ matches: reduced }),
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
    activityData(lessonWith({ trace: activity }), 'trace'),
    createActivityApi({ audio, onDone: () => calls.push('done') }),
  );
  const rootElement = container.querySelector('.activity-trace');
  assert.ok(rootElement, 'the trace activity did not mount');
  return { document, container, view, rootElement, calls };
}

function surface(rootElement) {
  return rootElement.querySelector('.activity-trace-surface');
}

function marker(rootElement) {
  return rootElement.querySelector('.activity-trace-demo');
}

function demoInk(rootElement) {
  return rootElement.querySelectorAll('.activity-trace-demo-ink');
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitFor(predicate, timeout = 2000) {
  const limit = Date.now() + timeout;
  while (Date.now() < limit) {
    const value = predicate();
    if (value) {
      return value;
    }
    await delay(20);
  }
  return predicate();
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
  const matrix = screenMatrix(surfaceElement);
  return {
    x: matrix.a * point.x + matrix.c * point.y + matrix.e,
    y: matrix.b * point.x + matrix.d * point.y + matrix.f,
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

function linePoints(start, end, count = 40) {
  const points = [];
  for (let index = 0; index <= count; index += 1) {
    const t = index / count;
    points.push({
      x: start.x + (end.x - start.x) * t,
      y: start.y + (end.y - start.y) * t,
    });
  }
  return points;
}

function traceLine(surfaceElement, start, end, pointerId = 1) {
  const points = linePoints(start, end);
  dispatchAt(surfaceElement, 'pointerdown', points[0], pointerId);
  for (const point of points.slice(1)) {
    dispatchAt(surfaceElement, 'pointermove', point, pointerId);
  }
  dispatchAt(surfaceElement, 'pointerup', points[points.length - 1], pointerId);
}

function completedForms(rootElement) {
  return rootElement
    .querySelectorAll('.activity-trace-form')
    .filter((button) => button.classList.contains('completed'));
}

test('trace demo: it plays each form\'s strokes in order and in the drawing direction, then leaves nothing', async () => {
  const strokes = ['M 0 0 L 100 0', 'M 0 50 L 100 50'];
  const start = traceDemoAt(strokes, 0);
  assert.equal(start.index, 0);
  assert.equal(start.done, false);
  assert.deepEqual(start.point, { x: 0, y: 0 });

  const quarter = traceDemoAt(strokes, TRACE_DEMO_STROKE_MS * 0.25);
  assert.equal(quarter.index, 0);
  assert.ok(quarter.point.x > start.point.x, 'the demo did not move forward');
  const threeQuarters = traceDemoAt(strokes, TRACE_DEMO_STROKE_MS * 0.75);
  assert.equal(threeQuarters.index, 0);
  assert.ok(
    threeQuarters.point.x > quarter.point.x,
    'the demo went back along the first stroke',
  );

  const second = traceDemoAt(strokes, TRACE_DEMO_STROKE_MS);
  assert.equal(second.index, 1, 'the demo did not move to the second stroke');
  assert.deepEqual(second.point, { x: 0, y: 50 });
  const secondForward = traceDemoAt(strokes, TRACE_DEMO_STROKE_MS * 1.5);
  assert.equal(secondForward.index, 1);
  assert.ok(
    secondForward.point.x > second.point.x,
    'the second stroke ran backwards',
  );

  const over = traceDemoAt(strokes, TRACE_DEMO_STROKE_MS * 2);
  assert.equal(over.done, true);
  assert.equal(over.index, 2);
  assert.equal(over.point, null);

  const { view, rootElement } = setup();
  try {
    assert.ok(marker(rootElement), 'the demo did not start with the form');
    assert.equal(demoInk(rootElement).length, 1);
    assert.equal(
      rootElement.querySelector('.activity-trace-ink'),
      null,
      'the demo used the child\'s ink class',
    );

    await waitFor(() => !marker(rootElement), TRACE_DEMO_STROKE_MS + 600);
    assert.equal(marker(rootElement), null, 'the demo marker never disappeared');

    await delay(TRACE_DEMO_FADE_MS + 250);
    assert.equal(
      rootElement.querySelectorAll('.activity-trace-demo-ink').length,
      0,
      'the demo line was left on the surface',
    );
    assert.equal(rootElement.querySelector('.activity-trace-ink'), null);
  } finally {
    view.destroy();
  }
});

test('trace demo: the replay button plays it again', async () => {
  const css = readFileSync(resolve(root, 'docs/css/base.css'), 'utf8');
  const rule = css.match(/\.activity-trace-demo-replay\s*\{([^}]*)\}/);
  assert.ok(rule, 'the replay button has no CSS rule');
  assert.match(rule[1], /min-width\s*:\s*64px/);
  assert.match(rule[1], /min-height\s*:\s*64px/);

  const { view, rootElement } = setup();
  try {
    const replay = rootElement.querySelector('.activity-trace-demo-replay');
    assert.ok(replay, 'the replay button is missing');
    assert.equal(replay.getAttribute('aria-label'), 'شاهد');
    assert.ok(marker(rootElement), 'the first demo did not start');

    await waitFor(
      () =>
        !marker(rootElement) &&
        rootElement.querySelectorAll('.activity-trace-demo-ink').length === 0,
      TRACE_DEMO_STROKE_MS + TRACE_DEMO_FADE_MS + 700,
    );
    assert.equal(marker(rootElement), null);
    assert.equal(rootElement.querySelectorAll('.activity-trace-demo-ink').length, 0);

    replay.click();

    const again = marker(rootElement);
    assert.ok(again, 'the replay button did not start a new demo');
    assert.ok(Math.abs(Number(again.getAttribute('cx'))) < 1);
    assert.ok(Math.abs(Number(again.getAttribute('cy'))) < 1);
    assert.equal(demoInk(rootElement).length, 1);
  } finally {
    view.destroy();
  }
});

test('trace demo: a touch stops it at once and the stroke is judged as always', async () => {
  const activity = toyActivity();
  const { view, rootElement } = setup({ activity });
  try {
    await delay(300);
    assert.ok(marker(rootElement), 'the demo was not playing before the touch');
    const target = surface(rootElement);
    placeOnScreen(target);

    dispatchAt(target, 'pointerdown', { x: 0, y: 0 });
    assert.equal(marker(rootElement), null, 'the touch did not stop the demo');
    assert.equal(
      rootElement.querySelectorAll('.activity-trace-demo-ink').length,
      0,
      'the touch left the demo line behind',
    );

    await delay(150);
    assert.equal(marker(rootElement), null, 'the demo came back after the touch');

    const points = linePoints({ x: 0, y: 0 }, { x: 100, y: 0 });
    for (const point of points.slice(1)) {
      dispatchAt(target, 'pointermove', point);
    }
    dispatchAt(target, 'pointerup', points[points.length - 1]);

    assert.equal(completedForms(rootElement).length, 1, 'the stroke was not judged');
    assert.equal(surface(rootElement).dataset.formName, 'initial');

    const next = await waitFor(() => marker(rootElement), 1600);
    assert.ok(next, "the next form's demo did not start within 1.6 s");
    assert.ok(Math.abs(Number(next.getAttribute('cx'))) < 1);
    assert.ok(Math.abs(Number(next.getAttribute('cy')) - 50) < 1);
  } finally {
    view.destroy();
  }
});

test('trace demo: with reduced motion the whole line shows without a moving marker', async () => {
  const { view, rootElement } = setup({ reduced: true });
  try {
    assert.equal(marker(rootElement), null, 'reduced motion showed a moving marker');
    const lines = demoInk(rootElement);
    assert.equal(lines.length, 1, 'reduced motion did not show the whole line');
    assert.equal(lines[0].getAttribute('points'), '0,0 100,0');

    await delay(TRACE_DEMO_REDUCED_HOLD_MS + TRACE_DEMO_FADE_MS + 300);
    assert.equal(
      rootElement.querySelectorAll('.activity-trace-demo-ink').length,
      0,
      'the reduced-motion line never went away',
    );

    const replay = rootElement.querySelector('.activity-trace-demo-replay');
    replay.click();
    assert.equal(marker(rootElement), null, 'replay moved a marker under reduced motion');
    const again = demoInk(rootElement);
    assert.equal(again.length, 1, 'replay did not show the whole line again');
    assert.equal(again[0].getAttribute('points'), '0,0 100,0');
  } finally {
    view.destroy();
  }
});
