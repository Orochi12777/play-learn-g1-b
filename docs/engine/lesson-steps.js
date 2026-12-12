export const ACTIVITY_ORDER = Object.freeze([
  'listen-pick',
  'trace',
  'build-word',
  'vowels-madd',
]);

export const QUIZ_READY = 'quiz-ready';

function orderOf(order) {
  if (!Array.isArray(order) || order.length === 0) {
    return ACTIVITY_ORDER.slice();
  }
  return order.slice();
}

export function createLessonSteps({ order, startIndex = 0 } = {}) {
  const activities = orderOf(order);
  const total = activities.length;
  let index = Number.isSafeInteger(startIndex)
    ? Math.min(Math.max(startIndex, 0), total)
    : 0;
  let done = false;

  function current() {
    return index < total ? activities[index] : null;
  }

  function step() {
    return index < total ? activities[index] : QUIZ_READY;
  }

  function quizReady() {
    return index >= total;
  }

  function canShowNext() {
    return done && index < total;
  }

  function completedCount() {
    if (index >= total) {
      return total;
    }
    return index + (done ? 1 : 0);
  }

  function reportDone() {
    if (done || index >= total) {
      return false;
    }
    done = true;
    if (index === total - 1) {
      index = total;
    }
    return true;
  }

  function advance() {
    if (!done || index >= total) {
      return null;
    }
    index += 1;
    done = false;
    return step();
  }

  function reset() {
    index = 0;
    done = false;
    return step();
  }

  function getState() {
    return {
      step: step(),
      current: current(),
      index,
      total,
      done,
      completed: completedCount(),
      canShowNext: canShowNext(),
      quizReady: quizReady(),
      activities: activities.slice(),
    };
  }

  return {
    getStep: step,
    current,
    reportDone,
    advance,
    reset,
    canShowNext,
    quizReady,
    getState,
  };
}
