// A small on-device error log for later debugging. It stores only error
// records in one localStorage key, never the child's progress or answers, and
// it must never throw: a missing, blocked or full storage is simply ignored.

export const ERROR_LOG_KEY = 'lughati.errorlog';
export const MAX_ERROR_ENTRIES = 200;
export const MAX_ERROR_AGE_MS = 14 * 24 * 60 * 60 * 1000;
export const ERROR_MESSAGE_LIMIT = 300;
export const ERROR_STACK_LIMIT = 1500;

function asText(value) {
  if (typeof value === 'string') {
    return value;
  }
  if (value === null || value === undefined) {
    return '';
  }
  try {
    return String(value);
  } catch {
    return '';
  }
}

function cut(value, limit) {
  const text = asText(value);
  return text.length > limit ? text.slice(0, limit) : text;
}

function defaultStorage() {
  try {
    return globalThis.localStorage || null;
  } catch {
    return null;
  }
}

function isStoredEntry(value) {
  return (
    value !== null &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Number.isFinite(Number(value.t))
  );
}

function copyStoredEntry(entry) {
  return {
    t: Number(entry.t),
    v: asText(entry.v) || 'unknown',
    where: asText(entry.where),
    kind: asText(entry.kind),
    message: cut(entry.message, ERROR_MESSAGE_LIMIT),
    stack: cut(entry.stack, ERROR_STACK_LIMIT),
  };
}

function readStored(backend) {
  if (!backend || typeof backend.getItem !== 'function') {
    return null;
  }
  let raw;
  try {
    raw = backend.getItem(ERROR_LOG_KEY);
  } catch {
    return null;
  }
  if (raw === null || raw === undefined) {
    return [];
  }
  if (typeof raw !== 'string') {
    return [];
  }
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) {
    return [];
  }
  const list = [];
  for (const item of parsed) {
    if (isStoredEntry(item)) {
      list.push(copyStoredEntry(item));
    }
  }
  return list;
}

function writeStored(backend, list) {
  if (!backend || typeof backend.setItem !== 'function') {
    return false;
  }
  try {
    backend.setItem(ERROR_LOG_KEY, JSON.stringify(list));
    return true;
  } catch {
    return false;
  }
}

function oneLine(value) {
  return asText(value).replace(/[\r\n]+/g, ' ');
}

function formatEntry(entry) {
  let stamp;
  try {
    stamp = new Date(entry.t).toISOString();
  } catch {
    stamp = String(entry.t);
  }
  const where = oneLine(entry.where) || '-';
  const kind = oneLine(entry.kind) || 'error';
  const message = oneLine(entry.message);
  const stack = oneLine(entry.stack);
  return `${stamp} ${oneLine(entry.v) || 'unknown'} ${where} ${kind}: ${message}${stack ? ` | ${stack}` : ''}`;
}

let defaultVersionSource = () => 'unknown';

export function setVersionSource(source) {
  if (typeof source === 'function') {
    defaultVersionSource = source;
  } else {
    const fixed = source;
    defaultVersionSource = () => fixed;
  }
}

export function createErrorLog({ storage, now = () => Date.now(), version } = {}) {
  const resolveStorage =
    typeof storage === 'function'
      ? () => {
          try {
            return storage() || null;
          } catch {
            return null;
          }
        }
      : storage === undefined
        ? defaultStorage
        : () => storage;

  let memory = [];
  let dirty = false;
  let hasBackend = false;
  let lastBackend;
  const listeners = new Set();

  function sync() {
    const backend = resolveStorage();
    if (!hasBackend || backend !== lastBackend) {
      hasBackend = true;
      lastBackend = backend;
      const loaded = readStored(backend);
      memory = loaded === null ? [] : loaded;
      dirty = false;
    }
    if (!dirty) {
      const loaded = readStored(backend);
      if (loaded !== null) {
        memory = loaded;
      }
    }
    return backend;
  }

  function safeNow() {
    try {
      const value = typeof now === 'function' ? now() : now;
      const number = Number(value);
      if (Number.isFinite(number)) {
        return number;
      }
    } catch {
      // fall through
    }
    return Date.now();
  }

  function currentVersion() {
    try {
      let value = version;
      if (typeof value === 'function') {
        value = value();
      } else if (value && typeof value === 'object' && typeof value.getStatus === 'function') {
        value = value.getStatus().running;
      }
      if (typeof value === 'string' && value.trim()) {
        return value;
      }
    } catch {
      // an unknown version is still a valid log entry
    }
    return 'unknown';
  }

  function notify() {
    for (const listener of [...listeners]) {
      try {
        listener();
      } catch {
        // a listener (diag) must never break logging
      }
    }
  }

  function report(input) {
    try {
      const backend = sync();
      const at = safeNow();
      const cutoff = at - MAX_ERROR_AGE_MS;
      const entry = {
        t: at,
        v: currentVersion(),
        where: asText(input && input.where),
        kind: asText(input && input.kind) || 'error',
        message: cut(input && input.message, ERROR_MESSAGE_LIMIT),
        stack: cut(input && input.stack, ERROR_STACK_LIMIT),
      };
      let next = memory.filter((item) => item && item.t >= cutoff);
      next.push(entry);
      if (next.length > MAX_ERROR_ENTRIES) {
        next = next.slice(next.length - MAX_ERROR_ENTRIES);
      }
      memory = next;
      dirty = !writeStored(backend, next);
      if (!backend || typeof backend.setItem !== 'function') {
        dirty = true;
      }
    } catch {
      // logging must never throw into the app
    }
    notify();
  }

  function entries() {
    try {
      sync();
      return memory.map((entry) => ({ ...entry }));
    } catch {
      return [];
    }
  }

  function clear() {
    try {
      const backend = sync();
      memory = [];
      if (backend && typeof backend.removeItem === 'function') {
        try {
          backend.removeItem(ERROR_LOG_KEY);
          dirty = false;
        } catch {
          dirty = true;
        }
      } else if (backend && typeof backend.setItem === 'function') {
        try {
          backend.setItem(ERROR_LOG_KEY, '[]');
          dirty = false;
        } catch {
          dirty = true;
        }
      } else {
        dirty = true;
      }
    } catch {
      // logging must never throw into the app
    }
    notify();
  }

  function text() {
    const list = entries();
    const lines = [];
    for (let index = list.length - 1; index >= 0; index -= 1) {
      lines.push(formatEntry(list[index]));
    }
    return lines.join('\n');
  }

  function subscribe(listener) {
    if (typeof listener !== 'function') {
      return () => {};
    }
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }

  return { report, entries, clear, text, subscribe };
}

export const errorLog = createErrorLog({
  version: () => defaultVersionSource(),
});

export const defaultErrorLog = errorLog;
export default errorLog;
