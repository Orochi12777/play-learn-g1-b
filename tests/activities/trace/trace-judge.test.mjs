import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  TRACE_FORM_NAMES,
  TRACE_LIMITS,
  createTraceSession,
  judgeTrace,
} from '../../../docs/activities/trace/trace-judge.js';
import { activityData } from '../../support/lesson-activities.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const fixture = JSON.parse(
  readFileSync(resolve(here, '../../fixtures/lesson-meem.json'), 'utf8'),
);
const lesson = JSON.parse(
  readFileSync(resolve(here, '../../../docs/data/lessons/u1-meem.json'), 'utf8'),
);

const lineForm = {
  name: 'isolated',
  start: { x: 0, y: 0 },
  strokes: ['M 0 0 L 100 0'],
};

const twoStrokeForm = {
  name: 'initial',
  start: { x: 0, y: 0 },
  strokes: ['M 0 0 L 100 0', 'M 0 30 L 100 30'],
};

const dottedForm = {
  name: 'final',
  start: { x: 0, y: 0 },
  strokes: ['M 0 0 L 100 0', 'M 50 60 L 50 62'],
};

const bowedForm = {
  name: 'middle',
  start: { x: 0, y: 0 },
  strokes: ['M 0 0 Q 50 40 100 0'],
};

const loopForm = {
  name: 'isolated',
  start: { x: 0, y: 0 },
  strokes: ['M 0 0 L 100 0 L 100 100 L 0 100 Z'],
};

function between(a, b, count = 21) {
  const points = [];
  for (let index = 0; index <= count; index += 1) {
    const t = index / count;
    points.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
  }
  return points;
}

function linePoints({ y = 0, reverse = false } = {}) {
  const points = between({ x: 0, y }, { x: 100, y });
  return reverse ? points.reverse() : points;
}

function reversed(points) {
  return points.slice().reverse();
}

function draw(session, points, { pointerId = 1, time = 0, step = 1 } = {}) {
  assert.equal(session.start(points[0], { pointerId, time }), true);
  let currentTime = time;
  for (let index = 1; index < points.length; index += 1) {
    currentTime += step;
    assert.equal(
      session.move(points[index], { pointerId, time: currentTime }),
      true,
    );
  }
  return session.end({ pointerId, time: currentTime + step });
}

function parsePathPoints(data) {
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
  let start = null;

  const read = () => {
    const token = tokens[index];
    index += 1;
    const value = Number(token);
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
      const x = baseX + read();
      const y = baseY + read();
      const point = { x, y };
      if (upper === 'M' && !start) {
        start = point;
      }
      push(point);
      current = point;
      if (upper === 'M') {
        command = relative ? 'l' : 'L';
      }
    } else if (upper === 'H') {
      const point = { x: baseX + read(), y: current.y };
      push(point);
      current = point;
    } else if (upper === 'V') {
      const point = { x: current.x, y: baseY + read() };
      push(point);
      current = point;
    } else if (upper === 'Z') {
      push({ x: start.x, y: start.y });
      current = { x: start.x, y: start.y };
      command = null;
    } else {
      throw new Error(`unsupported path command ${command} in: ${data}`);
    }
  }
  return points;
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

function quadraticAt(p0, p1, p2, t) {
  const mt = 1 - t;
  return {
    x: mt * mt * p0.x + 2 * mt * t * p1.x + t * t * p2.x,
    y: mt * mt * p0.y + 2 * mt * t * p1.y + t * t * p2.y,
  };
}

function sampleDetailedPath(data, steps = 32) {
  const tokens =
    data.match(/[a-zA-Z]|[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/g) || [];
  let index = 0;
  let command = null;
  let current = { x: 0, y: 0 };
  let start = { x: 0, y: 0 };
  const points = [];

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

    if (upper === 'Z') {
      push({ x: start.x, y: start.y });
      current = { x: start.x, y: start.y };
      command = null;
      continue;
    }

    if (upper === 'M' || upper === 'L') {
      const point = { x: baseX + read(), y: baseY + read() };
      if (upper === 'M' && points.length === 0) {
        start = { x: point.x, y: point.y };
      }
      push(point);
      current = point;
      if (upper === 'M') {
        command = relative ? 'l' : 'L';
      }
      continue;
    }

    if (upper === 'H') {
      const point = { x: baseX + read(), y: current.y };
      push(point);
      current = point;
      continue;
    }

    if (upper === 'V') {
      const point = { x: current.x, y: baseY + read() };
      push(point);
      current = point;
      continue;
    }

    if (upper === 'C') {
      const p0 = { x: current.x, y: current.y };
      const p1 = { x: baseX + read(), y: baseY + read() };
      const p2 = { x: baseX + read(), y: baseY + read() };
      const p3 = { x: baseX + read(), y: baseY + read() };
      for (let step = 1; step <= steps; step += 1) {
        push(cubicAt(p0, p1, p2, p3, step / steps));
      }
      current = p3;
      continue;
    }

    if (upper === 'Q') {
      const p0 = { x: current.x, y: current.y };
      const p1 = { x: baseX + read(), y: baseY + read() };
      const p2 = { x: baseX + read(), y: baseY + read() };
      for (let step = 1; step <= steps; step += 1) {
        push(quadraticAt(p0, p1, p2, step / steps));
      }
      current = p2;
      continue;
    }

    throw new Error(`unsupported path command ${command} in: ${data}`);
  }

  return points;
}

function denseAlong(points, perSegment = 8) {
  const dense = [];
  const push = (point) => {
    const last = dense[dense.length - 1];
    if (!last || last.x !== point.x || last.y !== point.y) {
      dense.push(point);
    }
  };
  for (let index = 1; index < points.length; index += 1) {
    for (const point of between(points[index - 1], points[index], perSegment)) {
      push(point);
    }
  }
  return dense;
}

function seededOffsets(seed) {
  let state = seed >>> 0;
  const random = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
  return {
    x: (random() * 2 - 1) * 3,
    y: (random() * 2 - 1) * 3,
  };
}

function traceFixtureForm(form) {
  return judgeTrace(
    form,
    form.strokes.map((stroke) => parsePathPoints(stroke)),
  );
}

function loopPoints() {
  const corners = [
    { x: 0, y: 0 },
    { x: 100, y: 0 },
    { x: 100, y: 100 },
    { x: 0, y: 100 },
    { x: 0, y: 0 },
  ];
  const points = [];
  for (let index = 1; index < corners.length; index += 1) {
    for (const point of between(corners[index - 1], corners[index], 20)) {
      const last = points[points.length - 1];
      if (!last || last.x !== point.x || last.y !== point.y) {
        points.push(point);
      }
    }
  }
  return points;
}

test('an accurate forward trace is correct', () => {
  const result = judgeTrace(lineForm, [linePoints()]);
  assert.equal(result.correct, true);
  assert.deepEqual(result.reasons, []);
  assert.equal(result.status, 'correct');
});

test('all four letter forms can be judged', () => {
  assert.deepEqual(TRACE_FORM_NAMES, ['isolated', 'initial', 'middle', 'final']);
  const names = activityData(fixture, 'trace').forms.map((form) => form.name);
  assert.deepEqual([...names].sort(), [...TRACE_FORM_NAMES].sort());
  for (const form of activityData(fixture, 'trace').forms) {
    const result = traceFixtureForm(form);
    assert.equal(result.correct, true, `form was not judged correct: ${form.name}`);
  }
});

test('a start point inside the start tolerance is accepted', () => {
  const result = judgeTrace(lineForm, [
    [{ x: 10, y: 0 }, ...linePoints()],
  ]);
  assert.equal(result.correct, true);
});

test('a start point outside the start tolerance is rejected', () => {
  const result = judgeTrace(lineForm, [
    [{ x: 30, y: 0 }, ...linePoints()],
  ]);
  assert.equal(result.correct, false);
  assert.ok(result.reasons.includes('start-too-far'));
  assert.ok(30 > TRACE_LIMITS.START_TOLERANCE);
});

test('a reversed stroke is rejected', () => {
  const result = judgeTrace(lineForm, [reversed(linePoints())]);
  assert.equal(result.correct, false);
  assert.equal(result.reasons[0], 'wrong-direction');
});

test('a trace just inside the off-path tolerance is accepted', () => {
  const result = judgeTrace(lineForm, [linePoints({ y: 7 })]);
  assert.equal(result.correct, true);
  assert.ok(7 < TRACE_LIMITS.OFF_PATH_TOLERANCE);
});

test('a trace just outside the off-path tolerance is rejected', () => {
  const result = judgeTrace(lineForm, [linePoints({ y: 9 })]);
  assert.equal(result.correct, false);
  assert.ok(result.reasons.includes('off-path'));
  assert.ok(9 > TRACE_LIMITS.OFF_PATH_TOLERANCE);
});

test('scribbling that covers the path is rejected', () => {
  const scribble = [];
  for (let pass = 0; pass < 3; pass += 1) {
    const points = between({ x: 0, y: 0 }, { x: 100, y: 0 });
    if (pass % 2 === 1) {
      points.reverse();
    }
    for (const point of points) {
      const last = scribble[scribble.length - 1];
      if (!last || last.x !== point.x || last.y !== point.y) {
        scribble.push(point);
      }
    }
  }
  const result = judgeTrace(lineForm, [scribble]);
  assert.equal(result.correct, false);
  assert.ok(result.reasons.includes('scribble'));
});

test('a straight chord that misses a bowed path is rejected for coverage', () => {
  const result = judgeTrace(bowedForm, [
    [{ x: 0, y: 0 }, { x: 100, y: 0 }],
  ]);
  assert.equal(result.correct, false);
  assert.deepEqual(result.reasons, ['coverage']);
});

test('a trace that finishes away from the stroke end is rejected for its end', () => {
  const points = linePoints();
  points.push({ x: 85, y: 0 });
  const result = judgeTrace(lineForm, [points]);
  assert.equal(result.correct, false);
  assert.deepEqual(result.reasons, ['end-too-far']);
});

test('a closed loop traced in order is correct', () => {
  const result = judgeTrace(loopForm, [loopPoints()]);
  assert.equal(result.correct, true);
  assert.deepEqual(result.reasons, []);
});

test('a closed loop traced backwards is rejected for direction', () => {
  const result = judgeTrace(loopForm, [reversed(loopPoints())]);
  assert.equal(result.correct, false);
  assert.ok(result.reasons.includes('wrong-direction'));
});

test('options cannot override the form start or the first-stroke check', () => {
  const result = judgeTrace(
    lineForm,
    [[{ x: 30, y: 0 }, ...linePoints()]],
    { checkStart: false, start: { x: 30, y: 0 }, durationMs: 1000000 },
  );
  assert.equal(result.correct, false);
  assert.deepEqual(result.reasons, ['start-too-far']);
});

test('a gigantic path is rejected quickly instead of being sampled forever', () => {
  const giganticForm = {
    name: 'initial',
    start: { x: 0, y: 0 },
    strokes: ['M 0 0 L 1e12 0'],
  };
  let result;
  assert.doesNotThrow(() => {
    result = judgeTrace(giganticForm, [linePoints()]);
  });
  assert.equal(result.correct, false);
  assert.equal(result.reasons[0], 'invalid-form');

  let session;
  assert.doesNotThrow(() => {
    session = createTraceSession(giganticForm);
  });
  assert.equal(session.getState().status, 'invalid');
});

test('a tap and a half stroke are rejected as too short', () => {
  const tap = judgeTrace(lineForm, [[{ x: 0, y: 0 }]]);
  assert.equal(tap.correct, false);
  assert.ok(tap.reasons.includes('too-short'));

  const half = judgeTrace(lineForm, [
    between({ x: 0, y: 0 }, { x: 40, y: 0 }, 8),
  ]);
  assert.equal(half.correct, false);
  assert.ok(half.reasons.includes('too-short'));
});

test('an accurate very fast trace is accepted', () => {
  const result = judgeTrace(lineForm, [
    { points: linePoints(), durationMs: 1 },
  ]);
  assert.equal(result.correct, true);
  assert.ok(1 >= TRACE_LIMITS.TOO_FAST_MS);
});

test('an accurate very slow trace is accepted', () => {
  const result = judgeTrace(lineForm, [
    { points: linePoints(), durationMs: 1000000 },
  ]);
  assert.equal(result.correct, true);
  assert.ok(1000000 <= TRACE_LIMITS.TOO_SLOW_MS);
});

test('an accurate trace with a negative duration is still correct', () => {
  const direct = judgeTrace(lineForm, [
    { points: linePoints(), durationMs: -1 },
  ]);
  assert.equal(direct.correct, true);
  assert.deepEqual(direct.reasons, []);

  const session = createTraceSession(lineForm);
  const points = linePoints();
  assert.equal(session.start(points[0]), true);
  for (const point of points.slice(1)) {
    assert.equal(session.move(point), true);
  }
  assert.equal(session.end({ durationMs: -5 }), true);
  assert.equal(session.getState().correct, true);
});

test('judgeTrace rejects a missing expected stroke and an extra stroke', () => {
  const missing = judgeTrace(twoStrokeForm, [linePoints({ y: 0 })]);
  assert.equal(missing.correct, false);
  assert.ok(missing.reasons.includes('missing-stroke'));

  const extra = judgeTrace(lineForm, [linePoints(), linePoints({ y: 30 })]);
  assert.equal(extra.correct, false);
  assert.ok(extra.reasons.includes('extra-stroke'));
});

test('a several-stroke form is correct only in stroke order', () => {
  const correct = createTraceSession(twoStrokeForm);
  assert.equal(draw(correct, linePoints({ y: 0 })), true);
  assert.equal(draw(correct, linePoints({ y: 30 })), true);
  assert.equal(correct.getState().correct, true);

  const wrong = createTraceSession(twoStrokeForm);
  assert.equal(draw(wrong, linePoints({ y: 30 })), false);
  assert.equal(wrong.getState().status, 'wrong');
  assert.equal(wrong.getState().correct, false);
});

test('a missing stroke is rejected when the trace is finished', () => {
  const session = createTraceSession(twoStrokeForm);
  assert.equal(draw(session, linePoints({ y: 0 })), true);
  assert.equal(session.finish(), false);
  assert.equal(session.getState().status, 'wrong');
  assert.ok(session.getState().reasons.includes('missing-stroke'));
});

test('a dot can be traced with a tap and is still required', () => {
  const complete = createTraceSession(dottedForm);
  assert.equal(draw(complete, linePoints({ y: 0 })), true);
  assert.equal(draw(complete, [{ x: 50, y: 60 }]), true);
  assert.equal(complete.getState().correct, true);

  const missing = createTraceSession(dottedForm);
  assert.equal(draw(missing, linePoints({ y: 0 })), true);
  assert.equal(missing.finish(), false);
  assert.ok(missing.getState().reasons.includes('missing-stroke'));
});

test('lifting the finger in the middle is not a complete stroke', () => {
  const session = createTraceSession(lineForm);
  assert.equal(session.start({ x: 0, y: 0 }), true);
  assert.equal(session.move({ x: 40, y: 0 }), true);
  assert.equal(session.end(), false);
  assert.equal(session.getState().status, 'wrong');
  assert.equal(session.getState().strokeIndex, 0);
  assert.ok(session.getState().reasons.includes('too-short'));
});

test('a second finger is rejected', () => {
  const session = createTraceSession(lineForm);
  assert.equal(session.start({ x: 0, y: 0 }, { pointerId: 1 }), true);
  assert.equal(session.move({ x: 20, y: 0 }, { pointerId: 1 }), true);
  assert.equal(session.start({ x: 40, y: 0 }, { pointerId: 2 }), false);
  assert.equal(session.getState().status, 'wrong');
  assert.ok(session.getState().reasons.includes('second-finger'));
  assert.equal(session.end({ pointerId: 1 }), false);
  assert.equal(session.getState().correct, false);
});

test('an abandoned stroke is discarded and can be restarted', () => {
  const session = createTraceSession(lineForm);
  assert.equal(session.start({ x: 0, y: 0 }), true);
  assert.equal(session.move({ x: 40, y: 0 }), true);
  assert.equal(session.cancel(), true);
  assert.equal(session.getState().status, 'ready');
  assert.equal(session.getState().strokeIndex, 0);
  assert.deepEqual(session.getState().reasons, []);
  assert.equal(draw(session, linePoints()), true);
  assert.equal(session.getState().correct, true);
});

test('reset clears a wrong or finished attempt', () => {
  const session = createTraceSession(lineForm);
  assert.equal(draw(session, reversed(linePoints())), false);
  assert.equal(session.getState().status, 'wrong');
  assert.equal(session.reset(), true);
  assert.equal(session.getState().status, 'ready');
  assert.equal(session.getState().strokeIndex, 0);
  assert.deepEqual(session.getState().reasons, []);
  assert.equal(draw(session, linePoints()), true);
  assert.equal(session.getState().correct, true);

  assert.equal(session.reset(), true);
  assert.equal(session.getState().status, 'ready');
  assert.equal(session.getState().strokeIndex, 0);
  assert.equal(session.getState().correct, false);
  assert.equal(draw(session, linePoints()), true);
});

test('malformed input never throws and is never correct', () => {
  const badForms = [
    null,
    {},
    { start: { x: NaN, y: 0 }, strokes: ['M 0 0 L 1 1'] },
    { start: { x: 0, y: Infinity }, strokes: ['M 0 0 L 1 1'] },
    { start: { x: 0, y: 0 }, strokes: [] },
    { start: { x: 0, y: 0 }, strokes: ['not a path'] },
    { start: { x: 0, y: 0 }, strokes: [null] },
  ];
  for (const form of badForms) {
    let session;
    assert.doesNotThrow(() => {
      session = createTraceSession(form);
    });
    assert.equal(session.getState().status, 'invalid');
    assert.equal(session.getState().correct, false);
    assert.doesNotThrow(() => {
      session.start({ x: 0, y: 0 });
      session.move({ x: 1, y: 1 });
      session.end();
      session.cancel();
      session.finish();
      session.reset();
    });
    assert.equal(session.getState().correct, false);
  }

  const session = createTraceSession(lineForm);
  for (const point of [null, { x: NaN, y: 0 }, { x: '0', y: 1 }, { x: Infinity, y: 0 }]) {
    assert.doesNotThrow(() => session.start(point));
    assert.equal(session.getState().correct, false);
    session.reset();
  }
  assert.doesNotThrow(() => session.start({ x: 0, y: 0 }, null));
  assert.doesNotThrow(() => session.move({ x: 5, y: 0 }, null));
  assert.doesNotThrow(() => session.end(null));
  assert.doesNotThrow(() => session.cancel(null));
  assert.doesNotThrow(() => session.finish(null));
  assert.equal(session.getState().correct, false);

  const badAttempts = [
    null,
    'attempt',
    {},
    { strokes: 'no' },
    { strokes: [null] },
    { strokes: [[{ x: NaN, y: 0 }]] },
    { strokes: [{ points: [] }] },
  ];
  for (const attempt of badAttempts) {
    let result;
    assert.doesNotThrow(() => {
      result = judgeTrace(lineForm, attempt);
    });
    assert.equal(result.correct, false);
  }
});

test('a stroke that passes back through its own start is judged by drawing order', () => {
  const form = {
    name: 'isolated',
    start: { x: 0, y: 0 },
    strokes: ['M 0 0 L 60 0 L 60 60 L 0 60 L 0 0 L 30 30'],
  };
  const forward = denseAlong(parsePathPoints(form.strokes[0]), 8);
  for (const delta of [0.000001, 0.3, 2]) {
    const attempt = forward.map((point) => ({ x: point.x, y: point.y }));
    attempt[0].x += delta;
    attempt[0].y += delta;
    const result = judgeTrace(form, [attempt]);
    assert.equal(
      result.correct,
      true,
      `forward trace shifted by ${delta} was rejected: ${result.reasons.join(', ')}`,
    );
  }
  const result = judgeTrace(form, [reversed(forward)]);
  assert.equal(result.correct, false);
  assert.ok(
    result.reasons.includes('wrong-direction'),
    `reversed trace reasons: ${result.reasons.join(', ')}`,
  );
});

test('each meem trace form passes with a small offset at the start and fails when reversed', () => {
  const forms = activityData(lesson, 'trace').forms;
  for (const form of forms) {
    const strokes = form.strokes.map((stroke) => sampleDetailedPath(stroke));
    const offset = strokes.map((points) =>
      points.map((point) => ({ x: point.x, y: point.y })),
    );
    offset[0][0].x += 0.3;
    offset[0][0].y += 0.3;
    const followed = judgeTrace(form, offset);
    assert.equal(
      followed.correct,
      true,
      `offset ${form.name} was rejected: ${followed.reasons.join(', ')}`,
    );

    const backwards = strokes.map((points) => reversed(points));
    const result = judgeTrace(form, backwards);
    assert.equal(result.correct, false, `reversed ${form.name} was accepted`);
    assert.ok(
      result.reasons.includes('wrong-direction'),
      `reversed ${form.name} reasons: ${result.reasons.join(', ')}`,
    );
  }
});

test('each meem trace form passes with finger jitter', () => {
  const forms = activityData(lesson, 'trace').forms;
  for (const form of forms) {
    const strokes = form.strokes.map((stroke) => sampleDetailedPath(stroke));
    for (let seed = 1; seed <= 24; seed += 1) {
      const offset = seededOffsets(seed);
      const jittered = strokes.map((points) =>
        points.map((point) => ({
          x: point.x + offset.x,
          y: point.y + offset.y,
        })),
      );
      const result = judgeTrace(form, jittered);
      assert.equal(
        result.correct,
        true,
        `jittered ${form.name} seed ${seed} was rejected: ${result.reasons.join(', ')}`,
      );
    }
  }
});

test('trace: a first point inside the start zone counts as the start', () => {
  const forms = activityData(lesson, 'trace').forms;
  const directions = [];
  for (let index = 0; index < 8; index += 1) {
    const angle = (index * Math.PI) / 4;
    directions.push({ x: Math.cos(angle), y: Math.sin(angle) });
  }
  for (const form of forms) {
    const strokes = form.strokes.map((stroke) => sampleDetailedPath(stroke));
    for (const distance of [9, 12, 17]) {
      for (const direction of directions) {
        const attempt = strokes.map((points) =>
          points.map((point) => ({ x: point.x, y: point.y })),
        );
        attempt[0][0].x += direction.x * distance;
        attempt[0][0].y += direction.y * distance;
        const result = judgeTrace(form, attempt);
        assert.equal(
          result.correct,
          true,
          `${form.name} first point ${distance} units off was rejected: ${result.reasons.join(', ')}`,
        );
      }
    }
    for (const direction of directions) {
      const attempt = strokes.map((points) =>
        points.map((point) => ({ x: point.x, y: point.y })),
      );
      attempt[0][0].x += direction.x * 25;
      attempt[0][0].y += direction.y * 25;
      const result = judgeTrace(form, attempt);
      assert.equal(
        result.correct,
        false,
        `${form.name} first point 25 units off was accepted`,
      );
    }
  }
});

test('trace: tolerances have a CSS pixel floor', () => {
  const tenUnitsBeside = between({ x: 0, y: 10 }, { x: 100, y: 10 });
  const sixteenUnitsBeside = between({ x: 0, y: 16 }, { x: 100, y: 16 });

  const floored = judgeTrace(lineForm, [tenUnitsBeside], { pxPerUnit: 2 });
  assert.equal(
    floored.correct,
    true,
    `10 units beside was rejected with the floor: ${floored.reasons.join(', ')}`,
  );
  const outside = judgeTrace(lineForm, [sixteenUnitsBeside], { pxPerUnit: 2 });
  assert.equal(outside.correct, false, '16 units beside was accepted');

  const today = judgeTrace(lineForm, [tenUnitsBeside]);
  assert.equal(today.correct, false, '10 units beside was accepted without a floor');

  const session = createTraceSession(lineForm, { pxPerUnit: 2 });
  assert.equal(draw(session, tenUnitsBeside), true);
  assert.equal(session.getState().correct, true);

  const todaySession = createTraceSession(lineForm);
  assert.equal(draw(todaySession, tenUnitsBeside), false);
  assert.ok(todaySession.getState().reasons.includes('off-path'));
});

test('trace: reversed and wrong shapes are still rejected', () => {
  const forms = activityData(lesson, 'trace').forms;
  for (const options of [undefined, { pxPerUnit: 2 }]) {
    for (const form of forms) {
      const strokes = form.strokes.map((stroke) => sampleDetailedPath(stroke));
      const backwards = strokes.map((points) => reversed(points));
      const result = judgeTrace(form, backwards, options);
      assert.equal(
        result.correct,
        false,
        `reversed ${form.name} was accepted with ${JSON.stringify(options)}`,
      );
    }

    const loop = judgeTrace(loopForm, [reversed(loopPoints())], options);
    assert.equal(
      loop.correct,
      false,
      `reversed closed loop was accepted with ${JSON.stringify(options)}`,
    );
    assert.ok(
      loop.reasons.includes('wrong-direction'),
      `reversed closed loop was not rejected for direction: ${loop.reasons.join(', ')}`,
    );

    const straight = judgeTrace(
      bowedForm,
      [[{ x: 0, y: 0 }, { x: 100, y: 0 }]],
      options,
    );
    assert.equal(
      straight.correct,
      false,
      `straight chord was accepted with ${JSON.stringify(options)}`,
    );
  }
});

test('trace: a finger 30 px off the start dot on the phone layout is accepted', () => {
  const forms = activityData(lesson, 'trace').forms;
  const pxPerUnit = 1.99;
  const directions = [];
  for (let index = 0; index < 8; index += 1) {
    const angle = (index * Math.PI) / 4;
    directions.push({ x: Math.cos(angle), y: Math.sin(angle) });
  }
  for (const form of forms) {
    const strokes = form.strokes.map((stroke) => sampleDetailedPath(stroke));
    for (const direction of directions) {
      const attempt = strokes.map((points) =>
        points.map((point) => ({ x: point.x, y: point.y })),
      );
      attempt[0][0].x += (direction.x * 30) / pxPerUnit;
      attempt[0][0].y += (direction.y * 30) / pxPerUnit;
      const result = judgeTrace(form, attempt, { pxPerUnit });
      assert.equal(
        result.correct,
        true,
        `${form.name} first point 30 px off was rejected: ${result.reasons.join(', ')}`,
      );
    }
  }
});

test('trace: far strokes are still rejected with the pixel floor', () => {
  const forms = activityData(lesson, 'trace').forms;
  const pxPerUnit = 1.99;
  const beside = 60 / pxPerUnit;
  const offDot = 70 / pxPerUnit;
  for (const form of forms) {
    const strokes = form.strokes.map((stroke) => sampleDetailedPath(stroke));

    const shifted = strokes.map((points) =>
      points.map((point) => ({ x: point.x, y: point.y + beside })),
    );
    const besideResult = judgeTrace(form, shifted, { pxPerUnit });
    assert.equal(
      besideResult.correct,
      false,
      `${form.name} was accepted 60 px beside the path`,
    );

    const movedStart = strokes.map((points) =>
      points.map((point) => ({ x: point.x, y: point.y })),
    );
    movedStart[0][0].x += offDot;
    const startResult = judgeTrace(form, movedStart, { pxPerUnit });
    assert.equal(
      startResult.correct,
      false,
      `${form.name} was accepted with its first point 70 px off the dot`,
    );
    assert.ok(
      startResult.reasons.includes('start-too-far'),
      `${form.name} first point 70 px off did not report start-too-far: ${startResult.reasons.join(', ')}`,
    );

    const backwards = strokes.map((points) => reversed(points));
    const reversedResult = judgeTrace(form, backwards, { pxPerUnit });
    assert.equal(
      reversedResult.correct,
      false,
      `reversed ${form.name} was accepted with the pixel floor`,
    );
  }

  const loop = loopPoints();
  const withoutTail = loop.slice(
    0,
    loop.findIndex((point) => point.x === 0 && point.y === 100) + 1,
  );
  const loopResult = judgeTrace(loopForm, [withoutTail], { pxPerUnit });
  assert.equal(
    loopResult.correct,
    false,
    'a closed loop without its tail was accepted with the pixel floor',
  );
});
