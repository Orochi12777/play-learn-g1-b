import { createTraceSession } from './trace-judge.js';

export const TRACE_FORM_ORDER = Object.freeze([
  'isolated',
  'initial',
  'middle',
  'final',
]);

export const TRACE_PRAISE = 'أحسنت!';
export const TRACE_WRONG_FEEDBACK = 'حاول مرة أخرى';

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export function getTraceActivity(lesson) {
  if (!isPlainObject(lesson) || !isPlainObject(lesson.activities)) {
    return null;
  }
  const activity = lesson.activities.trace;
  return isPlainObject(activity) ? activity : null;
}

function copyForm(form) {
  return {
    name: form.name,
    start: { x: form.start.x, y: form.start.y },
    strokes: form.strokes.slice(),
  };
}

function normaliseForms(activity) {
  if (!Array.isArray(activity.forms)) {
    return null;
  }
  const byName = new Map();
  for (const raw of activity.forms) {
    if (!isPlainObject(raw) || !TRACE_FORM_ORDER.includes(raw.name)) {
      continue;
    }
    if (byName.has(raw.name)) {
      continue;
    }
    if (!isPlainObject(raw.start) || !Array.isArray(raw.strokes)) {
      continue;
    }
    const form = copyForm(raw);
    if (createTraceSession(form).getState().status === 'invalid') {
      continue;
    }
    byName.set(raw.name, form);
  }
  if (byName.size === 0) {
    return null;
  }
  return TRACE_FORM_ORDER.filter((name) => byName.has(name)).map((name) =>
    byName.get(name),
  );
}

export function createTraceGame(input) {
  const activity =
    getTraceActivity(input) ||
    (isPlainObject(input) && Array.isArray(input.forms) ? input : null);
  if (!activity) {
    return null;
  }
  if (typeof activity.picture !== 'string' || !activity.picture.trim()) {
    return null;
  }
  const forms = normaliseForms(activity);
  if (!forms) {
    return null;
  }

  const picture = activity.picture;
  const entries = forms.map((form) => ({
    form,
    session: createTraceSession(form),
    completed: false,
  }));
  let activeIndex = 0;
  let status = 'active';
  let feedback = null;
  let destroyed = false;

  function activeEntry() {
    return entries[activeIndex] || null;
  }

  function nextIncomplete() {
    return entries.findIndex((entry) => !entry.completed);
  }

  function completedCount() {
    return entries.filter((entry) => entry.completed).length;
  }

  function formSummary(entry, index) {
    return {
      index,
      name: entry.form.name,
      completed: entry.completed,
      active: index === activeIndex,
    };
  }

  function getForms() {
    return entries.map(formSummary);
  }

  function getForm(index) {
    const entry = entries[index];
    if (!entry) {
      return null;
    }
    return {
      index,
      name: entry.form.name,
      start: { x: entry.form.start.x, y: entry.form.start.y },
      strokes: entry.form.strokes.slice(),
      completed: entry.completed,
      active: index === activeIndex,
      picture,
    };
  }

  function getActiveForm() {
    return getForm(activeIndex);
  }

  function getState() {
    const entry = activeEntry();
    return {
      status: destroyed ? 'destroyed' : status,
      feedback,
      picture,
      activeIndex,
      activeForm: entry ? entry.form.name : null,
      completedCount: completedCount(),
      total: entries.length,
      forms: getForms(),
    };
  }

  function result(kind, entry, reasons = []) {
    return {
      status: kind,
      feedback,
      formName: entry ? entry.form.name : null,
      activeForm: activeEntry() ? activeEntry().form.name : null,
      completedCount: completedCount(),
      total: entries.length,
      correct: status === 'done',
      reasons,
    };
  }

  function selectForm(target) {
    if (destroyed || status !== 'active') {
      return false;
    }
    let index = -1;
    if (typeof target === 'number') {
      index = target;
    } else if (typeof target === 'string') {
      index = entries.findIndex((entry) => entry.form.name === target);
    }
    if (!Number.isInteger(index) || index < 0 || index >= entries.length) {
      return false;
    }
    if (index === activeIndex) {
      return false;
    }
    const current = activeEntry();
    if (current && !current.completed) {
      current.session.reset();
    }
    activeIndex = index;
    const selected = activeEntry();
    if (selected.completed) {
      selected.session = createTraceSession(selected.form);
    }
    feedback = null;
    return true;
  }

  function start(point, options = {}) {
    if (destroyed || status !== 'active') {
      return false;
    }
    const entry = activeEntry();
    if (!entry) {
      return false;
    }
    feedback = null;
    return entry.session.start(point, options);
  }

  function move(point, options = {}) {
    if (destroyed || status !== 'active') {
      return false;
    }
    const entry = activeEntry();
    return entry ? entry.session.move(point, options) : false;
  }

  function cancel(options = {}) {
    if (destroyed || status !== 'active') {
      return false;
    }
    const entry = activeEntry();
    return entry ? entry.session.cancel(options) : false;
  }

  function end(options = {}) {
    if (destroyed || status !== 'active') {
      return result('ignored', activeEntry());
    }
    const entry = activeEntry();
    if (!entry) {
      return result('ignored', null);
    }
    const accepted = entry.session.end(options);
    const state = entry.session.getState();
    if (!accepted) {
      if (state.status === 'wrong') {
        feedback = 'wrong';
        const reasons = state.reasons.slice();
        entry.session.reset();
        return result('wrong', entry, reasons);
      }
      return result('not-accepted', entry);
    }
    if (!state.correct) {
      return result('accepted', entry);
    }
    entry.completed = true;
    feedback = 'correct';
    const next = nextIncomplete();
    if (next === -1) {
      status = 'done';
      return result('complete', entry);
    }
    activeIndex = next;
    return result('form-complete', entry);
  }

  function destroy() {
    destroyed = true;
    status = 'destroyed';
    feedback = null;
    for (const entry of entries) {
      entry.session.reset();
    }
  }

  return {
    getForms,
    getForm,
    getActiveForm,
    getState,
    selectForm,
    start,
    move,
    end,
    cancel,
    destroy,
  };
}

export const createTraceActivity = createTraceGame;
