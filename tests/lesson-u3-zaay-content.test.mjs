import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateLesson } from '../docs/engine/lesson-schema.js';
import { judgeTrace } from '../docs/activities/trace/trace-judge.js';
import { lessonKey } from '../docs/engine/lesson-key.js';
import { createProgressStore } from '../docs/engine/progress-store.js';
import { createQuizEngine } from '../docs/engine/quiz-engine.js';
import { createRewardLedger } from '../docs/engine/reward-ledger.js';
import { activityData } from './support/lesson-activities.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');
const docs = resolve(root, 'docs');
const lessonPath = resolve(docs, 'data/lessons/u3-zaay.json');
const fixturePath = resolve(root, 'tests/fixtures/lesson-u3-zaay.json');
const lesson = JSON.parse(readFileSync(lessonPath, 'utf8'));
const fixture = JSON.parse(readFileSync(fixturePath, 'utf8'));
const catalogue = JSON.parse(readFileSync(resolve(docs, 'data/lessons.json'), 'utf8'));
const manifest = JSON.parse(readFileSync(resolve(docs, 'audio/manifest.json'), 'utf8'));
const swSource = readFileSync(resolve(docs, 'sw.js'), 'utf8');

const ZAAY = '\u0632';
const TRACE_FORMS = ['isolated', 'final'];
const LESSON_FILE = 'data/lessons/u3-zaay.json';

const assetExists = (path) => existsSync(resolve(docs, path));

function precacheEntries() {
  const block = swSource.match(/const PRECACHE = Object\.freeze\(\[([\s\S]*?)\]\);/);
  assert.ok(block, 'docs/sw.js has no PRECACHE list');
  return [...block[1].matchAll(/'([^']+)'/g)].map((match) => match[1]);
}

function collectNamed(value, found = { pictures: [], audio: [] }) {
  if (Array.isArray(value)) {
    for (const entry of value) {
      collectNamed(entry, found);
    }
  } else if (value && typeof value === 'object') {
    for (const [key, entry] of Object.entries(value)) {
      if (key === 'picture' && typeof entry === 'string') {
        found.pictures.push(entry);
      } else if (key === 'audio' && typeof entry === 'string') {
        found.audio.push(entry);
      } else {
        collectNamed(entry, found);
      }
    }
  }
  return found;
}

function clipForAudioKey(audioKey) {
  const key = audioKey.split('/').pop();
  return manifest.clips.find((clip) => clip.key === key);
}

function tokensOf(data) {
  return data.match(/[a-zA-Z]|[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/g) || [];
}

function cubicPoint(p0, p1, p2, p3, t) {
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

function quadraticPoint(p0, p1, p2, t) {
  const mt = 1 - t;
  return {
    x: mt * mt * p0.x + 2 * mt * t * p1.x + t * t * p2.x,
    y: mt * mt * p0.y + 2 * mt * t * p1.y + t * t * p2.y,
  };
}

function samplePath(data, steps = 32) {
  const tokens = tokensOf(data);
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
      push(start);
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
        push(cubicPoint(p0, p1, p2, p3, step / steps));
      }
      current = p3;
      continue;
    }

    if (upper === 'Q') {
      const p0 = { x: current.x, y: current.y };
      const p1 = { x: baseX + read(), y: baseY + read() };
      const p2 = { x: baseX + read(), y: baseY + read() };
      for (let step = 1; step <= steps; step += 1) {
        push(quadraticPoint(p0, p1, p2, step / steps));
      }
      current = p2;
      continue;
    }

    throw new Error(`unsupported path command ${command} in: ${data}`);
  }

  return points;
}

function linePoints(from, to, count = 24) {
  const points = [];
  for (let index = 0; index <= count; index += 1) {
    const t = index / count;
    points.push({
      x: from.x + (to.x - from.x) * t,
      y: from.y + (to.y - from.y) * t,
    });
  }
  return points;
}

function firstPointOf(form) {
  return samplePath(form.strokes[0], 1)[0];
}

function straightProbe(form) {
  return form.strokes.map((stroke) => {
    const points = samplePath(stroke);
    return linePoints(points[0], points[points.length - 1]);
  });
}

function answerFor(shown, source) {
  if (shown.choices) {
    const wanted = source.choices.find((choice) => choice.correct === true);
    assert.ok(wanted, `question ${source.id} has no correct choice`);
    const index = shown.choices.findIndex((choice) =>
      wanted.letter !== undefined
        ? choice.letter === wanted.letter
        : choice.picture === wanted.picture,
    );
    assert.notEqual(index, -1, `the correct choice of ${source.id} was not presented`);
    return { questionId: shown.id, attempt: shown.attempt, choice: index };
  }
  const order = source.letters
    ? source.letters.slice()
    : source.words.map((word) => word.text);
  return { questionId: shown.id, attempt: shown.attempt, order };
}

function makeLedger() {
  const data = new Map();
  const storage = {
    getItem(key) {
      return data.has(key) ? data.get(key) : null;
    },
    setItem(key, value) {
      data.set(key, String(value));
    },
    removeItem(key) {
      data.delete(key);
    },
  };
  const store = createProgressStore({ storage });
  const ledger = createRewardLedger({ store, items: [] });
  return { store, ledger };
}

test('lesson u3-zaay: the file is exactly the fixture', () => {
  assert.deepEqual(lesson, fixture);
});

test('lesson u3-zaay: it passes the lesson validator with the letters taught so far', () => {
  const index = catalogue.lessons.findIndex(
    (entry) => entry.subject === 'ar1' && entry.id === 'u3-zaay',
  );
  assert.ok(index >= 0, 'docs/data/lessons.json has no u3-zaay entry');
  const taughtLetters = catalogue.lessons
    .slice(0, index + 1)
    .map((entry) => entry.letter);
  assert.ok(taughtLetters.includes(ZAAY), 'the letters taught so far omit ز');
  const errors = validateLesson(lesson, { taughtLetters, assetExists });
  assert.deepEqual(errors, []);

  const { store, ledger } = makeLedger();
  const key = lessonKey(lesson.subject, lesson.id);
  const engine = createQuizEngine(lesson);
  let result = null;
  while (engine.getState().canAnswer) {
    const shown = engine.getQuestion();
    const source = lesson.quiz.questions.find((question) => question.id === shown.id);
    result = engine.answer(answerFor(shown, source));
  }
  assert.deepEqual(result, { allCorrect: true });
  assert.deepEqual(ledger.completeQuiz(key, result), { starAwarded: true });
  assert.equal(store.getState().starsEarned, 1);
  assert.equal(ledger.balance(), 1);
  assert.deepEqual(ledger.completeQuiz(key, result), { starAwarded: false });
  assert.equal(store.getState().starsEarned, 1);
  assert.equal(ledger.balance(), 1);
});

test('lesson u3-zaay: every picture and clip it names exists and is precached', () => {
  const precache = new Set(precacheEntries());
  assert.ok(
    precache.has(LESSON_FILE),
    `${LESSON_FILE} must be in PRECACHE exactly once`,
  );

  const named = collectNamed(lesson);
  assert.ok(named.pictures.length > 0, 'the lesson names no pictures');
  assert.ok(named.audio.length > 0, 'the lesson names no clips');

  for (const picture of new Set(named.pictures)) {
    assert.ok(existsSync(resolve(docs, picture)), `picture is missing: ${picture}`);
    assert.ok(precache.has(picture), `picture is not precached: ${picture}`);
  }

  for (const audioKey of new Set(named.audio)) {
    const clip = clipForAudioKey(audioKey);
    assert.ok(clip, `the manifest has no clip for audio key: ${audioKey}`);
    assert.ok(existsSync(resolve(docs, clip.file)), `clip is missing: ${clip.file}`);
    assert.ok(precache.has(clip.file), `clip is not precached: ${clip.file}`);
  }
});

test('lesson u3-zaay: each trace form passes the judge when followed and fails a straight line', () => {
  const forms = activityData(lesson, 'trace').forms;
  assert.deepEqual(
    forms.map((form) => form.name).sort(),
    [...TRACE_FORMS].sort(),
    'the lesson must have the isolated and final trace forms exactly once',
  );
  for (const form of forms) {
    const first = firstPointOf(form);
    assert.equal(first.x, form.start.x, `start x is not the first stroke point for ${form.name}`);
    assert.equal(first.y, form.start.y, `start y is not the first stroke point for ${form.name}`);

    const strokes = form.strokes.map((stroke) => samplePath(stroke));
    const followed = judgeTrace(form, strokes);
    assert.equal(
      followed.correct,
      true,
      `following the ${form.name} strokes was rejected: ${followed.reasons.join(', ')}`,
    );

    const straight = judgeTrace(form, straightProbe(form));
    assert.equal(
      straight.correct,
      false,
      `a straight line was accepted for the ${form.name} form`,
    );
    assert.ok(
      straight.reasons.some((reason) => reason === 'off-path' || reason === 'coverage'),
      `a straight line was not rejected for shape on the ${form.name} form: ${straight.reasons.join(', ')}`,
    );
  }
});
