import { validateLesson } from './lesson-schema.js';

const SHORT_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function lessonDataPath(id) {
  if (typeof id !== 'string' || !SHORT_ID.test(id)) {
    return null;
  }
  return `../data/lessons/${id}.json`;
}

export async function loadLessonData(
  lesson,
  { fetchImpl = globalThis.fetch, taughtLetters = [], assetExists } = {},
) {
  try {
    const id = lesson && typeof lesson === 'object' ? lesson.id : undefined;
    const path = lessonDataPath(id);
    if (!path || typeof fetchImpl !== 'function') {
      return null;
    }
    const response = await fetchImpl(new URL(path, import.meta.url));
    if (!response || response.ok !== true) {
      return null;
    }
    const data = await response.json();
    const options = { taughtLetters };
    if (typeof assetExists === 'function') {
      options.assetExists = assetExists;
    }
    if (validateLesson(data, options).length > 0) {
      return null;
    }
    return data;
  } catch {
    return null;
  }
}
