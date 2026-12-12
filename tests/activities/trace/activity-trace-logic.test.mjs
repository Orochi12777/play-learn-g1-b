import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  TRACE_FORM_ORDER,
  TRACE_PRAISE,
  TRACE_WRONG_FEEDBACK,
  createTraceGame,
  getTraceActivity,
} from '../../../docs/activities/trace/activity-trace-logic.js';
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

function drawStroke(game, stroke, { pointerId = 1 } = {}) {
  const points = pointsForStroke(stroke);
  assert.equal(game.start(points[0], { pointerId }), true);
  for (const point of points.slice(1)) {
    assert.equal(game.move(point, { pointerId }), true);
  }
  return game.end({ pointerId });
}

function drawForm(game, form, options) {
  let result = null;
  for (const stroke of form.strokes) {
    result = drawStroke(game, stroke, options);
  }
  return result;
}

function drawWholeActivity(game) {
  const results = [];
  while (game.getState().status === 'active') {
    const form = game.getActiveForm();
    results.push(drawForm(game, form));
  }
  return results;
}

test('a lesson without the trace activity has no game', () => {
  assert.equal(getTraceActivity({}), null);
  assert.equal(getTraceActivity({ activities: [] }), null);
  assert.equal(getTraceActivity(lessonWith({ 'listen-pick': {} })), null);
  assert.equal(createTraceGame({ activities: [] }), null);
  assert.equal(createTraceGame(null), null);
  assert.equal(createTraceGame({ picture: 'assets/start.svg' }), null);
});

test('the game presents all four forms in the canonical order', () => {
  const game = createTraceGame(makeLesson());
  assert.ok(game);
  assert.deepEqual(TRACE_FORM_ORDER, ['isolated', 'initial', 'middle', 'final']);
  assert.deepEqual(
    game.getForms().map((form) => form.name),
    [...TRACE_FORM_ORDER],
  );
  const active = game.getActiveForm();
  assert.equal(active.name, 'isolated');
  assert.equal(active.completed, false);
  assert.equal(game.getState().total, 4);
  assert.equal(game.getState().completedCount, 0);
  for (let index = 0; index < 4; index += 1) {
    const form = game.getForm(index);
    assert.ok(Array.isArray(form.strokes));
    assert.ok(form.strokes.length > 0);
    assert.equal(Number.isFinite(form.start.x), true);
    assert.equal(Number.isFinite(form.start.y), true);
  }
});

test('an accurate trace of every form completes the activity', () => {
  const game = createTraceGame(makeLesson());
  const results = drawWholeActivity(game);
  assert.equal(results.length, 4);
  for (const result of results.slice(0, 3)) {
    assert.equal(result.status, 'form-complete');
    assert.equal(result.feedback, 'correct');
  }
  assert.equal(results[3].status, 'complete');
  assert.equal(results[3].feedback, 'correct');
  assert.equal(game.getState().status, 'done');
  assert.equal(game.getState().completedCount, 4);
  assert.equal(game.getForms().every((form) => form.completed), true);
  assert.equal(game.getActiveForm().name, 'final');
});

test('a wrong trace is gentle and the same form can be retried', () => {
  const game = createTraceGame(makeLesson());
  const form = game.getActiveForm();
  const points = pointsForStroke(form.strokes[0]).reverse();
  assert.equal(game.start(points[0], { pointerId: 1 }), true);
  for (const point of points.slice(1)) {
    assert.equal(game.move(point, { pointerId: 1 }), true);
  }
  const wrong = game.end({ pointerId: 1 });
  assert.equal(wrong.status, 'wrong');
  assert.equal(wrong.feedback, 'wrong');
  assert.equal(wrong.completedCount, 0);
  assert.equal(game.getState().status, 'active');
  assert.equal(game.getState().feedback, 'wrong');
  assert.equal(game.getState().completedCount, 0);

  const retry = drawForm(game, form);
  assert.equal(retry.status, 'form-complete');
  assert.equal(game.getState().completedCount, 1);
});

test('leaving a stroke unfinished keeps nothing and a fresh attempt works', () => {
  const game = createTraceGame(makeLesson());
  const form = game.getActiveForm();
  const points = pointsForStroke(form.strokes[0]);
  assert.equal(game.start(points[0], { pointerId: 1 }), true);
  assert.equal(
    game.move(points[Math.floor(points.length / 2)], { pointerId: 1 }),
    true,
  );
  assert.equal(game.cancel({ pointerId: 1 }), true);
  assert.equal(game.getState().completedCount, 0);
  assert.equal(game.getState().status, 'active');
  assert.equal(game.getActiveForm().name, form.name);

  const retry = drawForm(game, form);
  assert.equal(retry.status, 'form-complete');
  assert.equal(game.getState().completedCount, 1);
});

test('switching form mid-stroke discards the unfinished form attempt', () => {
  const activity = {
    picture: 'assets/start.svg',
    forms: [
      {
        name: 'isolated',
        start: { x: 0, y: 0 },
        strokes: ['M 0 0 L 100 0', 'M 0 30 L 100 30'],
      },
      {
        name: 'initial',
        start: { x: 0, y: 0 },
        strokes: ['M 0 0 L 100 0'],
      },
    ],
  };
  const game = createTraceGame(activity);
  assert.ok(game);
  assert.equal(drawStroke(game, 'M 0 0 L 100 0').status, 'accepted');
  assert.equal(game.getState().completedCount, 0);

  assert.equal(game.selectForm('initial'), true);
  assert.equal(game.start({ x: 0, y: 0 }, { pointerId: 1 }), true);
  assert.equal(game.move({ x: 50, y: 0 }, { pointerId: 1 }), true);
  assert.equal(game.selectForm('isolated'), true);

  const staleStroke = drawStroke(game, 'M 0 30 L 100 30');
  assert.equal(staleStroke.status, 'wrong');
  assert.equal(game.getState().status, 'active');

  const result = drawForm(game, game.getActiveForm());
  assert.equal(result.status, 'form-complete');
  assert.equal(game.getState().completedCount, 1);
});

test('a form with several strokes is complete only after all of them', () => {
  const activity = {
    picture: 'assets/start.svg',
    forms: [
      {
        name: 'isolated',
        start: { x: 0, y: 0 },
        strokes: ['M 0 0 L 100 0', 'M 0 30 L 100 30'],
      },
    ],
  };
  const game = createTraceGame(activity);
  const first = drawStroke(game, 'M 0 0 L 100 0');
  assert.equal(first.status, 'accepted');
  assert.equal(game.getState().completedCount, 0);
  const second = drawStroke(game, 'M 0 30 L 100 30');
  assert.equal(second.status, 'complete');
  assert.equal(game.getState().status, 'done');
});

test('an activity object can be passed directly', () => {
  const game = createTraceGame(makeActivity());
  assert.ok(game);
  assert.equal(game.getForms().length, 4);
});

test('malformed trace data is rejected instead of throwing', () => {
  const cases = [
    null,
    {},
    { picture: 'assets/start.svg' },
    { picture: 'assets/start.svg', forms: null },
    { picture: 'assets/start.svg', forms: [] },
    { picture: '', forms: makeActivity().forms },
    {
      picture: 'assets/start.svg',
      forms: [{ name: 'isolated', start: { x: 0, y: 0 }, strokes: ['not a path'] }],
    },
    {
      picture: 'assets/start.svg',
      forms: [{ name: 'medial', start: { x: 0, y: 0 }, strokes: ['M 0 0 L 1 1'] }],
    },
    {
      picture: 'assets/start.svg',
      forms: [{ name: 'isolated', start: { x: NaN, y: 0 }, strokes: ['M 0 0 L 1 1'] }],
    },
  ];
  for (const activity of cases) {
    assert.doesNotThrow(() => createTraceGame(activity));
    assert.equal(createTraceGame(activity), null);
  }
});

test('destroying the game keeps nothing and a new game starts fresh', () => {
  const lesson = makeLesson();
  const game = createTraceGame(lesson);
  const form = game.getActiveForm();
  drawForm(game, form);
  assert.equal(game.getState().completedCount, 1);

  game.destroy();
  assert.equal(game.getState().status, 'destroyed');
  assert.equal(game.start({ x: 0, y: 0 }, { pointerId: 1 }), false);

  const fresh = createTraceGame(lesson);
  assert.equal(fresh.getState().status, 'active');
  assert.equal(fresh.getState().completedCount, 0);
  assert.equal(fresh.getActiveForm().name, 'isolated');
});

test('the logic delegates every trace judgement to trace-judge', () => {
  const source = readFileSync(
    resolve(root, 'docs/activities/trace/activity-trace-logic.js'),
    'utf8',
  );
  assert.match(source, /from '\.\/trace-judge\.js'/);
  assert.match(source, /createTraceSession/);
  assert.doesNotMatch(source, /TRACE_LIMITS/);
  assert.doesNotMatch(source, /distanceToPolyline|nearestOnPolyline|judgeStroke/);
});

test('the trace activity text is only used for sound, never shown', () => {
  const source = readFileSync(
    resolve(root, 'docs/activities/trace/activity-trace-logic.js'),
    'utf8',
  );
  assert.equal(TRACE_PRAISE, 'أحسنت!');
  assert.equal(TRACE_WRONG_FEEDBACK, 'حاول مرة أخرى');
  assert.match(source, /TRACE_PRAISE/);
  assert.match(source, /TRACE_WRONG_FEEDBACK/);
  assert.doesNotMatch(source, /star\.svg|["']stars?["']|stars/i);
});
