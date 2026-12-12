// Task 30b: a lesson lists its activities in play order as [{type, data}].
// These helpers let tests reach one activity's data by type.

// The data object of the first entry of this type (the same object, not a copy),
// or undefined when the lesson has no such entry.
export function activityData(lesson, type) {
  const list = lesson && Array.isArray(lesson.activities) ? lesson.activities : [];
  const entry = list.find((item) => item && item.type === type);
  return entry ? entry.data : undefined;
}

// The index of the first entry of this type in the list, or -1.
export function activityIndex(lesson, type) {
  const list = lesson && Array.isArray(lesson.activities) ? lesson.activities : [];
  return list.findIndex((item) => item && item.type === type);
}

// A lesson-shaped object with these activities, in the given key order:
// lessonWith({ 'build-word': data }) -> { activities: [{ type: 'build-word', data }] }.
export function lessonWith(byType) {
  return {
    activities: Object.keys(byType).map((type) => ({ type, data: byType[type] })),
  };
}
