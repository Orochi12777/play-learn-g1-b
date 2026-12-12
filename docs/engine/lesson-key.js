/**
 * Builds the one identifier used to store anything about a lesson.
 *
 * A subject and a lesson id are both short ids: lowercase ASCII letters, digits,
 * and single hyphens between alphanumeric runs. The stored form is
 * `<subject>/<lesson-id>`, for example `ar1/u1-meem`, so the same short lesson
 * id in two subjects can never collide. Invalid input is rejected with a
 * TypeError instead of producing a key.
 */
const SHORT_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function invalid(kind, value) {
  return new TypeError(`invalid lesson ${kind}: ${String(value)}`);
}

export function lessonKey(subject, id) {
  if (typeof subject !== 'string' || !SHORT_ID.test(subject)) {
    throw invalid('subject', subject);
  }
  if (typeof id !== 'string' || !SHORT_ID.test(id)) {
    throw invalid('id', id);
  }
  return `${subject}/${id}`;
}
