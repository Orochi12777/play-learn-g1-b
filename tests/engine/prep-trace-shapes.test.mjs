import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createTraceGame } from '../../docs/activities/trace/activity-trace-logic.js';
import { mount } from '../../docs/activities/trace/activity-trace.js';
import { createActivityApi } from '../../docs/engine/activity-api.js';
import { validatePrep } from '../../docs/engine/prep-data.js';
import { createFakeDom } from '../support/fake-dom.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const docs = resolve(here, '../..', 'docs');
const PROMPT = { kind: 'question', text: 'تَتَبَّعِ الشَّكْلَ' };

// The five prep shapes, copied exactly from the task.
const SHAPES = {
  line: {
    name: 'line',
    start: { x: 40, y: 100 },
    strokes: ['M 40 100 L 200 100'],
  },
  curve: {
    name: 'curve',
    start: { x: 40, y: 140 },
    strokes: ['M 40 140 C 70 40 170 40 200 140'],
  },
  zigzag: {
    name: 'zigzag',
    start: { x: 30, y: 140 },
    strokes: ['M 30 140 L 75 60 L 120 140 L 165 60 L 210 140'],
  },
  circle: {
    name: 'circle',
    start: { x: 120, y: 40 },
    strokes: ['M 120 40 C 175 40 180 160 120 160 C 60 160 65 40 120 40'],
  },
  star: {
    name: 'star',
    start: { x: 120, y: 30 },
    strokes: ['M 120 30 L 155 165 L 45 80 L 195 80 L 85 165 L 120 30'],
  },
};

function copyShape(shape) {
  return JSON.parse(JSON.stringify(shape));
}

function sampleCubic(p0, p1, p2, p3, step, push) {
  const count = Math.max(1, Math.ceil(200 / step));
  for (let index = 1; index <= count; index += 1) {
    const t = index / count;
    const mt = 1 - t;
    push({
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
    });
  }
}

function samplePath(data, step = 1) {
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
  const push = (point) => {
    const last = points[points.length - 1];
    if (!last || last.x !== point.x || last.y !== point.y) {
      points.push(point);
    }
  };
  const read = () => {
    const value = Number(tokens[index]);
    index += 1;
    if (!Number.isFinite(value)) {
      throw new Error(`bad number in path: ${data}`);
    }
    return value;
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
      if (upper === 'M' && points.length === 0) {
        push(point);
      } else {
        const distance = Math.hypot(point.x - current.x, point.y - current.y);
        const count = Math.max(1, Math.ceil(distance / step));
        for (let stepIndex = 1; stepIndex <= count; stepIndex += 1) {
          const t = stepIndex / count;
          push({
            x: current.x + (point.x - current.x) * t,
            y: current.y + (point.y - current.y) * t,
          });
        }
      }
      current = point;
      if (upper === 'M') {
        command = relative ? 'l' : 'L';
      }
    } else if (upper === 'C') {
      const p1 = { x: baseX + read(), y: baseY + read() };
      const p2 = { x: baseX + read(), y: baseY + read() };
      const p3 = { x: baseX + read(), y: baseY + read() };
      sampleCubic(current, p1, p2, p3, step, push);
      current = p3;
    } else {
      throw new Error(`unsupported path command ${command}`);
    }
  }
  return points;
}

function pathEnd(data) {
  const match = /([+-]?(?:\d+\.?\d*|\.\d+)) ([+-]?(?:\d+\.?\d*|\.\d+))\s*$/.exec(
    data.trim(),
  );
  if (!match) {
    throw new Error(`no end point in path: ${data}`);
  }
  return { x: Number(match[1]), y: Number(match[2]) };
}

function straightBetween(a, b, count = 40) {
  const points = [];
  for (let index = 0; index <= count; index += 1) {
    const t = index / count;
    points.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
  }
  return points;
}

function drawPoints(game, points) {
  assert.equal(game.start(points[0], { pointerId: 1 }), true);
  for (const point of points.slice(1)) {
    assert.equal(game.move(point, { pointerId: 1 }), true);
  }
  return game.end({ pointerId: 1 });
}

function gameFor(shape) {
  return createTraceGame({ forms: [copyShape(shape)] });
}

function prepWith(rounds) {
  return {
    version: 1,
    groups: [
      {
        id: 'play',
        games: [{ id: 'g6-sample', picture: 'assets/words/qalam.svg', activities: rounds }],
      },
      { id: 'stories', games: [] },
    ],
  };
}

function traceRound(shape, extra = {}) {
  return {
    type: 'trace',
    data: { ...extra, forms: [copyShape(shape)] },
  };
}

test('trace shapes: each of the five prep shapes passes the judge when followed', () => {
  for (const [name, shape] of Object.entries(SHAPES)) {
    const game = gameFor(shape);
    assert.ok(game, `${name} does not mount`);
    assert.equal(game.getActiveForm().name, name);
    const result = drawPoints(game, samplePath(shape.strokes[0]));
    assert.equal(
      result.status,
      'complete',
      `${name} was not accepted: ${JSON.stringify(result.reasons)}`,
    );
    assert.equal(result.correct, true);
  }
});

test('trace shapes: a stroke drawn backwards fails each shape', () => {
  for (const [name, shape] of Object.entries(SHAPES)) {
    const game = gameFor(shape);
    assert.ok(game, `${name} does not mount`);
    const points = samplePath(shape.strokes[0]).reverse();
    const result = drawPoints(game, points);
    assert.equal(result.status, 'wrong', `${name} accepted a backwards stroke`);
    assert.ok(result.reasons.length > 0, `${name} failed without a reason`);
  }
});

test('trace shapes: a straight line from start to end fails the curve, zigzag, circle and star', () => {
  for (const name of ['curve', 'zigzag', 'circle', 'star']) {
    const shape = SHAPES[name];
    const game = gameFor(shape);
    assert.ok(game, `${name} does not mount`);
    const points = straightBetween(shape.start, pathEnd(shape.strokes[0]));
    const result = drawPoints(game, points);
    assert.equal(
      result.status,
      'wrong',
      `${name} accepted a straight line from start to end`,
    );
  }
});

test('trace shapes: a shape round needs no picture', () => {
  const game = gameFor(SHAPES.line);
  assert.ok(game, 'a shape round without a picture did not mount');
  assert.equal(game.getState().picture, null);
  assert.equal(game.getActiveForm().name, 'line');

  const { container } = createFakeDom();
  const view = mount(
    container,
    { forms: [copyShape(SHAPES.line)] },
    createActivityApi({
      audio: { speak: () => Promise.resolve(), cancel() {} },
    }),
  );
  const root = container.querySelector('.activity-trace');
  assert.ok(root, 'the shape round did not mount in the view');
  assert.equal(root.querySelector('.activity-trace-picture'), null);
  const stage = root.querySelector('.activity-trace-stage');
  assert.ok(stage, 'the trace stage is missing');
  const svg = stage.querySelector('svg');
  assert.ok(svg, 'the shape guide is missing');
  assert.equal(svg.dataset.formName, 'line');
  assert.equal(root.textContent, '', 'the shape round shows written text');
  view.destroy();

  const prep = JSON.parse(readFileSync(resolve(docs, 'data/prep.json'), 'utf8'));
  const g6 = prep.groups
    .find((group) => group.id === 'play')
    .games.find((entry) => entry.id === 'g6-trace');
  assert.ok(g6, 'g6-trace is missing from prep.json');
  assert.equal(g6.picture, 'assets/words/qalam.svg');
  assert.deepEqual(
    g6.activities.map((activity) => activity.type),
    ['trace', 'trace', 'trace', 'trace', 'trace'],
  );
  for (const activity of g6.activities) {
    assert.equal(activity.data.picture, undefined, 'a shape round carries a picture');
    assert.equal(activity.data.forms.length, 1);
    assert.deepEqual(activity.data.prompt, PROMPT);
  }
  assert.deepEqual(
    g6.activities.map((activity) => activity.data.forms[0].name),
    ['line', 'curve', 'zigzag', 'circle', 'star'],
  );
});

test('trace shapes: the optional prompt is spoken only after its button is tapped', () => {
  const spoken = [];
  const { container } = createFakeDom();
  const view = mount(
    container,
    { prompt: PROMPT, forms: [copyShape(SHAPES.circle)] },
    createActivityApi({
      audio: {
        speak(input) {
          spoken.push(input);
          return Promise.resolve();
        },
        cancel() {},
      },
    }),
  );
  const root = container.querySelector('.activity-trace');
  assert.ok(root, 'the prompted shape round did not mount');
  assert.deepEqual(spoken, [], 'the prompt was spoken before a tap');
  const speaker = root.querySelector('.activity-trace-speaker');
  assert.ok(speaker, 'the prompt speaker button is missing');
  assert.ok(speaker.classList.contains('touch-target'));
  speaker.click();
  assert.deepEqual(spoken, [PROMPT.text]);
  view.destroy();
});

test('prep: the validator accepts a trace round with one shape form', () => {
  const options = {
    pictureExists: () => true,
    clipExists: (text) => text === PROMPT.text,
  };
  const validate = (data, nextOptions = options) => validatePrep(data, nextOptions);

  const line = validate(prepWith([traceRound(SHAPES.line)]));
  assert.equal(line.ok, true, line.errors.join('\n'));

  const prompted = validate(prepWith([traceRound(SHAPES.circle, { prompt: PROMPT })]));
  assert.equal(prompted.ok, true, prompted.errors.join('\n'));

  const emptyForms = validate(
    prepWith([{ type: 'trace', data: { forms: [] } }]),
  );
  assert.equal(emptyForms.ok, false, 'empty forms were accepted');

  const noName = validate(
    prepWith([
      {
        type: 'trace',
        data: {
          forms: [{ start: { x: 0, y: 0 }, strokes: ['M 0 0 L 10 10'] }],
        },
      },
    ]),
  );
  assert.equal(noName.ok, false, 'a form without a name was accepted');

  const noStart = validate(
    prepWith([
      {
        type: 'trace',
        data: { forms: [{ name: 'line', strokes: ['M 0 0 L 10 10'] }] },
      },
    ]),
  );
  assert.equal(noStart.ok, false, 'a form without a start was accepted');

  const noStroke = validate(
    prepWith([
      {
        type: 'trace',
        data: { forms: [{ name: 'line', start: { x: 0, y: 0 }, strokes: [] }] },
      },
    ]),
  );
  assert.equal(noStroke.ok, false, 'a form without a stroke was accepted');

  const badStroke = validate(
    prepWith([
      {
        type: 'trace',
        data: {
          forms: [{ name: 'line', start: { x: 0, y: 0 }, strokes: ['not a path'] }],
        },
      },
    ]),
  );
  assert.equal(badStroke.ok, false, 'an undrawable stroke was accepted');

  const noClip = validate(prepWith([traceRound(SHAPES.circle, { prompt: PROMPT })]), {
    pictureExists: () => true,
    clipExists: () => false,
  });
  assert.equal(noClip.ok, false, 'a prompt with no clip was accepted');

  const missingPicture = validate(
    prepWith([traceRound(SHAPES.line, { picture: 'assets/words/not-real.svg' })]),
    { pictureExists: () => false, clipExists: () => true },
  );
  assert.equal(missingPicture.ok, false, 'a missing picture was accepted');
});
