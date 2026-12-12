import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateLesson } from '../../docs/engine/lesson-schema.js';
import { judgeTrace } from '../../docs/activities/trace/trace-judge.js';
import { createLessonFlow } from '../../docs/engine/lesson-flow.js';
import { activityData } from '../support/lesson-activities.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const docs = resolve(root, 'docs');
const lessonPath = resolve(docs, 'data/lessons/u1-meem.json');
const lesson = JSON.parse(readFileSync(lessonPath, 'utf8'));
const catalogue = JSON.parse(readFileSync(resolve(docs, 'data/lessons.json'), 'utf8'));

const MEEM = '\u0645';
const MARKS = /[\u064b-\u0652\u0670\u0640]/g;
const TRACE_FORMS = ['isolated', 'initial', 'middle', 'final'];
const WRONG_PICTURES = new Set([
  'assets/words/kura.svg',
  'assets/words/bayt.svg',
  'assets/words/shajara.svg',
  'assets/words/warda.svg',
]);

const assetExists = (path) => existsSync(resolve(docs, path));

function baseLetters(text) {
  return Array.from(String(text).replace(MARKS, ''));
}

function collectPictures(value, found = []) {
  if (Array.isArray(value)) {
    for (const entry of value) {
      collectPictures(entry, found);
    }
  } else if (value && typeof value === 'object') {
    for (const [key, entry] of Object.entries(value)) {
      if (key === 'picture' && typeof entry === 'string') {
        found.push(entry);
      } else {
        collectPictures(entry, found);
      }
    }
  }
  return found;
}

function choiceGroups() {
  const groups = [];
  if (Array.isArray(activityData(lesson, 'listen-pick').choices)) {
    groups.push(activityData(lesson, 'listen-pick').choices);
  }
  for (const question of lesson.quiz.questions) {
    if (Array.isArray(question.choices)) {
      groups.push(question.choices);
    }
  }
  return groups;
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

test('the meem lesson file passes the lesson validator', () => {
  const errors = validateLesson(lesson, {
    taughtLetters: [MEEM],
    assetExists,
  });
  assert.deepEqual(errors, []);
});

test('every picture in the meem lesson exists on disk', () => {
  const pictures = collectPictures(lesson);
  assert.ok(pictures.length > 0, 'the lesson has no pictures');
  for (const picture of pictures) {
    assert.ok(
      existsSync(resolve(docs, picture)),
      `picture is missing from docs/: ${picture}`,
    );
  }
});

test('every wrong picture choice is a word without meem', () => {
  const groups = choiceGroups();
  let wrongCount = 0;
  for (const choices of groups) {
    for (const choice of choices) {
      if (choice.picture === undefined) {
        continue;
      }
      if (choice.correct === false) {
        wrongCount += 1;
        assert.ok(
          WRONG_PICTURES.has(choice.picture),
          `wrong picture choice is not one of the word-without-meem pictures: ${choice.picture}`,
        );
      } else {
        const word = lesson.words.find((entry) => entry.picture === choice.picture);
        assert.ok(word, `correct picture choice has no word: ${choice.picture}`);
        assert.ok(
          baseLetters(word.text).includes(MEEM),
          `correct picture choice is not a word with meem: ${word.text}`,
        );
      }
    }
  }
  assert.ok(wrongCount > 0, 'the lesson has no wrong picture choices');
});

test('every pick-letter question has meem as its one right letter and wrong letters absent from the word', () => {
  const questions = lesson.quiz.questions.filter(
    (question) => question.type === 'pick-letter-in-word',
  );
  assert.ok(questions.length > 0, 'the lesson has no pick-letter questions');
  for (const question of questions) {
    const correct = question.choices
      .filter((choice) => choice.correct === true)
      .map((choice) => choice.letter);
    assert.deepEqual(correct, [MEEM], `wrong correct letter in ${question.id}`);
    const wordLetters = baseLetters(question.word.text);
    for (const choice of question.choices) {
      if (choice.correct === false) {
        assert.ok(
          !wordLetters.includes(choice.letter),
          `wrong letter ${choice.letter} occurs in the word for ${question.id}`,
        );
      }
    }
  }
});

test('each meem trace form passes the judge when followed and fails for a straight line', () => {
  const forms = activityData(lesson, 'trace').forms;
  assert.deepEqual(
    forms.map((form) => form.name).sort(),
    [...TRACE_FORMS].sort(),
    'the lesson must have all four trace forms exactly once',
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

    const across = form.start.x < 100 ? { x: 200, y: 200 } : { x: 0, y: 200 };
    const straight = judgeTrace(form, [linePoints(form.start, across)]);
    assert.equal(
      straight.correct,
      false,
      `a straight line was accepted for the ${form.name} form`,
    );
  }
});

test('the meem lesson file is in the offline list', () => {
  const swSource = readFileSync(resolve(docs, 'sw.js'), 'utf8');
  const block = swSource.match(/const PRECACHE = Object\.freeze\(\[([\s\S]*?)\]\);/);
  assert.ok(block, 'docs/sw.js has no PRECACHE list');
  const entries = [...block[1].matchAll(/'([^']+)'/g)].map((match) => match[1]);
  assert.equal(
    entries.filter((entry) => entry === 'data/lessons/u1-meem.json').length,
    1,
    'data/lessons/u1-meem.json must be in PRECACHE exactly once',
  );
});

test('the app loads the meem lesson and offers its quiz', async () => {
  const entry = catalogue.lessons.find(
    (item) => item.subject === 'ar1' && item.id === 'u1-meem',
  );
  assert.ok(entry, 'docs/data/lessons.json has no u1-meem entry');
  const flow = createLessonFlow({
    lessons: [entry],
    taughtLetters: [MEEM],
    loadLesson: async () =>
      JSON.parse(readFileSync(lessonPath, 'utf8')),
  });

  const result = await flow.openLesson(entry);
  assert.equal(result.screen, 'lesson');
  assert.equal(result.quizAvailable, true);
  assert.equal(flow.startQuiz(), true);
  assert.ok(flow.getQuestion());
});
