export const APP_NAME = 'ألعب وأتعلم';

export function greetingForHour(hour) {
  if (!Number.isInteger(hour) || hour < 0 || hour > 23) {
    return 'مرحباً';
  }
  return hour < 12 ? 'صباح الخير' : 'مساء الخير';
}

export function startGreeting(now = new Date()) {
  return `${greetingForHour(now.getHours())}!`;
}

export function isReadyLesson(lesson) {
  return Boolean(
    lesson &&
      typeof lesson.id === 'string' &&
      lesson.id.trim().length > 0 &&
      typeof lesson.title === 'string' &&
      lesson.title.trim().length > 0 &&
      lesson.available !== false,
  );
}

export function countReadyLessons(lessons) {
  return Array.isArray(lessons) ? lessons.filter(isReadyLesson).length : 0;
}

export function isRelativeUrl(value) {
  if (typeof value !== 'string') {
    return false;
  }
  const trimmed = value.trim();
  if (!trimmed) {
    return false;
  }
  return !/^(?:[a-z][a-z0-9+.-]*:|\/\/|\/)/i.test(trimmed);
}
