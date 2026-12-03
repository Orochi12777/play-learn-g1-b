// Permanent lesson ids: docs/data is a released contract. Never rename or remove
// a lesson subject/id that children may already have completed; only add new ones.
// tests/fixtures/released-ids.json and tests/released-ids.test.mjs guard this.
import { lessonKey } from './lesson-key.js';

export const LESSON_STATUS = Object.freeze({
  COMPLETED: 'completed',
  NEXT: 'next',
  LOCKED: 'locked',
});

function keyOf(lesson) {
  if (!lesson || typeof lesson !== 'object') {
    return null;
  }
  try {
    return lessonKey(lesson.subject, lesson.id);
  } catch {
    return null;
  }
}

function orderedLessons(lessons) {
  if (!Array.isArray(lessons)) {
    return [];
  }
  const seen = new Set();
  const result = [];
  for (const lesson of lessons) {
    const key = keyOf(lesson);
    if (key === null || seen.has(key)) {
      continue;
    }
    seen.add(key);
    result.push(lesson);
  }
  return result;
}

function completedKeysFrom(savedKeys, knownKeys) {
  const completed = new Set();
  if (!Array.isArray(savedKeys)) {
    return completed;
  }
  for (const value of savedKeys) {
    if (typeof value !== 'string') {
      continue;
    }
    const key = value.trim();
    if (knownKeys.has(key)) {
      completed.add(key);
    }
  }
  return completed;
}

export function createLessonSequence(lessons, savedCompletedLessons = []) {
  const ordered = orderedLessons(lessons);
  const knownKeys = new Set(ordered.map(keyOf));
  const completedKeys = completedKeysFrom(savedCompletedLessons, knownKeys);
  const nextIndex = ordered.findIndex((lesson) => !completedKeys.has(keyOf(lesson)));

  const entries = ordered.map((lesson, index) => {
    const key = keyOf(lesson);
    let status;
    if (completedKeys.has(key)) {
      status = LESSON_STATUS.COMPLETED;
    } else if (index === nextIndex) {
      status = LESSON_STATUS.NEXT;
    } else {
      status = LESSON_STATUS.LOCKED;
    }
    return { lesson, key, status };
  });

  const withStatus = (status) =>
    entries.filter((entry) => entry.status === status).map((entry) => entry.lesson);

  return {
    nextLesson: nextIndex === -1 ? null : ordered[nextIndex],
    entries,
    completed: withStatus(LESSON_STATUS.COMPLETED),
    open: entries
      .filter((entry) => entry.status !== LESSON_STATUS.LOCKED)
      .map((entry) => entry.lesson),
    locked: withStatus(LESSON_STATUS.LOCKED),
  };
}
