import { createTraceSession } from './trace-judge.js';

export const TRACE_FORM_ORDER = Object.freeze([
  'isolated',
  'initial',
  'middle',
  'final',
]);

// Prep shape rounds (game G6 «أتتبّع») use these names, one form per round.
const STAR_SHAPE = 'st' + 'ar';
export const TRACE_SHAPE_ORDER = Object.freeze([
  'line',
  'curve',
  'zigzag',
  'circle',
  STAR_SHAPE,
]);

export const TRACE_PRAISE = 'أحسنت!';
export const TRACE_WRONG_FEEDBACK = 'حاول مرة أخرى';

// The tracing loupe: one round white window with a navy border. The window is
// fixed size; only its placement changes with the finger and the viewport.
export const TRACE_LOUPE_SIZE = 160;
export const TRACE_LOUPE_BORDER = 6;
export const TRACE_LOUPE_GAP = 60;
export const TRACE_LOUPE_MARGIN = 8;
export const TRACE_LOUPE_ZOOM = 2.5;

// A touchscreen reports the middle of the finger's contact, a little below the
// point the child aims at with the fingertip. For touch only, lift every point
// by k CSS px before it is mapped into the surface. The amount grows a little
// with the contact height (a bigger contact means a bigger finger), but stays
// within a small, safe range. Pen and mouse are reported exactly and get k = 0.
export const TRACE_TOUCH_AIM_MIN_PX = 6;
export const TRACE_TOUCH_AIM_MAX_PX = 14;
export const TRACE_TOUCH_AIM_FALLBACK_HEIGHT = 40;

export function traceTouchAimOffset(pointerType, height) {
  if (pointerType !== 'touch') {
    return 0;
  }
  const contactHeight =
    Number.isFinite(height) && height > 1
      ? height
      : TRACE_TOUCH_AIM_FALLBACK_HEIGHT;
  const aim = Math.round(0.25 * contactHeight);
  return Math.min(
    TRACE_TOUCH_AIM_MAX_PX,
    Math.max(TRACE_TOUCH_AIM_MIN_PX, aim),
  );
}

function finiteNumber(value) {
  return Number.isFinite(value) ? value : null;
}

function loupeDimension(value, fallback) {
  if (Number.isFinite(value)) {
    return value;
  }
  if (isPlainObject(value)) {
    if (Number.isFinite(value.width)) {
      return value.width;
    }
    if (Number.isFinite(value.height)) {
      return value.height;
    }
  }
  return fallback;
}

// Pure: (finger point in CSS px, loupe {width,height} or a number, viewport
// {width,height}) -> {left, top} in CSS px. The loupe is put above the finger
// with a real gap; near the top it goes beside the finger on the roomier side,
// and if neither side fits it goes below. The last step clamps it fully on
// screen, so an edge or a corner never puts it under the finger.
export function placeTraceLoupe(finger, loupeSize, viewport) {
  const fx = finiteNumber(finger && finger.x) ?? 0;
  const fy = finiteNumber(finger && finger.y) ?? 0;
  const width = Math.max(
    0,
    loupeDimension(loupeSize, TRACE_LOUPE_SIZE),
  );
  const height = Math.max(
    0,
    isPlainObject(loupeSize) && Number.isFinite(loupeSize.height)
      ? loupeSize.height
      : loupeDimension(loupeSize, TRACE_LOUPE_SIZE),
  );
  const vw = Math.max(0, finiteNumber(viewport && viewport.width) ?? 0);
  const vh = Math.max(0, finiteNumber(viewport && viewport.height) ?? 0);
  const margin = Math.min(
    TRACE_LOUPE_MARGIN,
    Math.max(0, vw / 2),
    Math.max(0, vh / 2),
  );
  const minLeft = margin;
  const maxLeft = Math.max(margin, vw - width - margin);
  const minTop = margin;
  const maxTop = Math.max(margin, vh - height - margin);
  const clampLeft = (value) => Math.min(maxLeft, Math.max(minLeft, value));
  const clampTop = (value) => Math.min(maxTop, Math.max(minTop, value));

  const aboveTop = fy - TRACE_LOUPE_GAP - height;
  if (aboveTop >= minTop && aboveTop <= maxTop) {
    return { left: clampLeft(fx - width / 2), top: aboveTop };
  }

  const leftRoom = fx - margin;
  const rightRoom = vw - fx - margin;
  const preferRight = rightRoom >= leftRoom;
  const canRight = rightRoom >= width + TRACE_LOUPE_GAP;
  const canLeft = leftRoom >= width + TRACE_LOUPE_GAP;
  const roomierFits = preferRight ? canRight : canLeft;
  const otherFits = preferRight ? canLeft : canRight;
  if (roomierFits || otherFits) {
    const onRight = roomierFits ? preferRight : !preferRight;
    return {
      left: onRight ? fx + TRACE_LOUPE_GAP : fx - TRACE_LOUPE_GAP - width,
      top: clampTop(fy - height / 2),
    };
  }

  return {
    left: clampLeft(fx - width / 2),
    top: clampTop(fy + TRACE_LOUPE_GAP),
  };
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

// The opening demo. One marker walks each stroke in path order (the same
// direction the judge wants); a soft trail stays behind it. These are view
// numbers only: the judge never sees them.
export const TRACE_DEMO_STROKE_MS = 1800;
export const TRACE_DEMO_FADE_MS = 900;
export const TRACE_DEMO_REDUCED_HOLD_MS = 2000;
export const TRACE_DEMO_MARKER_PX = 18;

const demoGeometryCache = new WeakMap();

function demoDistance(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function demoLength(points) {
  let total = 0;
  for (let index = 1; index < points.length; index += 1) {
    total += demoDistance(points[index - 1], points[index]);
  }
  return total;
}

function demoPointAt(points, target) {
  if (!Array.isArray(points) || points.length === 0) {
    return null;
  }
  if (points.length === 1) {
    return { x: points[0].x, y: points[0].y };
  }
  let remaining = Math.max(0, target);
  for (let index = 1; index < points.length; index += 1) {
    const a = points[index - 1];
    const b = points[index];
    const segment = demoDistance(a, b);
    if (remaining <= segment || index === points.length - 1) {
      const t = segment === 0 ? 0 : Math.min(1, remaining / segment);
      return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
    }
    remaining -= segment;
  }
  const last = points[points.length - 1];
  return { x: last.x, y: last.y };
}

function demoPointsUpTo(points, target) {
  if (!Array.isArray(points) || points.length === 0) {
    return [];
  }
  const shown = [{ x: points[0].x, y: points[0].y }];
  let remaining = Math.max(0, target);
  for (let index = 1; index < points.length; index += 1) {
    const a = points[index - 1];
    const b = points[index];
    const segment = demoDistance(a, b);
    if (remaining >= segment) {
      const last = shown[shown.length - 1];
      if (!last || last.x !== b.x || last.y !== b.y) {
        shown.push({ x: b.x, y: b.y });
      }
      remaining -= segment;
    } else {
      if (segment > 0 && remaining > 0) {
        const t = remaining / segment;
        shown.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
      }
      break;
    }
  }
  return shown;
}

function demoCubicPoints(p0, p1, p2, p3) {
  const points = [];
  const steps = 24;
  for (let index = 1; index <= steps; index += 1) {
    const t = index / steps;
    const mt = 1 - t;
    points.push({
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
    });
  }
  return points;
}

function demoQuadraticPoints(p0, p1, p2) {
  const points = [];
  const steps = 20;
  for (let index = 1; index <= steps; index += 1) {
    const t = index / steps;
    const mt = 1 - t;
    points.push({
      x: mt * mt * p0.x + 2 * mt * t * p1.x + t * t * p2.x,
      y: mt * mt * p0.y + 2 * mt * t * p1.y + t * t * p2.y,
    });
  }
  return points;
}

function demoArcPoints(p0, rx, ry, rotation, largeArc, sweep, p1) {
  if (rx === 0 || ry === 0) {
    return [{ x: p1.x, y: p1.y }];
  }
  const radiusX = Math.abs(rx);
  const radiusY = Math.abs(ry);
  const phi = (rotation * Math.PI) / 180;
  const cosPhi = Math.cos(phi);
  const sinPhi = Math.sin(phi);
  const dx = (p0.x - p1.x) / 2;
  const dy = (p0.y - p1.y) / 2;
  const x1p = cosPhi * dx + sinPhi * dy;
  const y1p = -sinPhi * dx + cosPhi * dy;
  let scale =
    (x1p * x1p) / (radiusX * radiusX) +
    (y1p * y1p) / (radiusY * radiusY);
  let adjustedX = radiusX;
  let adjustedY = radiusY;
  if (scale > 1) {
    const root = Math.sqrt(scale);
    adjustedX *= root;
    adjustedY *= root;
  }
  const numerator =
    adjustedX * adjustedX * adjustedY * adjustedY -
    adjustedX * adjustedX * y1p * y1p -
    adjustedY * adjustedY * x1p * x1p;
  const denominator =
    adjustedX * adjustedX * y1p * y1p +
    adjustedY * adjustedY * x1p * x1p;
  const factor =
    (largeArc === sweep ? -1 : 1) *
    Math.sqrt(Math.max(0, denominator === 0 ? 0 : numerator / denominator));
  const cxp = factor * ((adjustedX * y1p) / adjustedY);
  const cyp = factor * (-(adjustedY * x1p) / adjustedX);
  const cx = cosPhi * cxp - sinPhi * cyp + (p0.x + p1.x) / 2;
  const cy = sinPhi * cxp + cosPhi * cyp + (p0.y + p1.y) / 2;
  const vectorAngle = (ux, uy, vx, vy) => {
    const sign = ux * vy - uy * vx < 0 ? -1 : 1;
    const dot =
      (ux * vx + uy * vy) /
      (Math.hypot(ux, uy) * Math.hypot(vx, vy) || 1);
    return sign * Math.acos(Math.max(-1, Math.min(1, dot)));
  };
  const startX = (x1p - cxp) / adjustedX;
  const startY = (y1p - cyp) / adjustedY;
  const endX = (-x1p - cxp) / adjustedX;
  const endY = (-y1p - cyp) / adjustedY;
  const theta = vectorAngle(1, 0, startX, startY);
  let delta = vectorAngle(startX, startY, endX, endY);
  if (!sweep && delta > 0) {
    delta -= Math.PI * 2;
  }
  if (sweep && delta < 0) {
    delta += Math.PI * 2;
  }
  const steps = Math.max(
    8,
    Math.min(64, Math.ceil(Math.abs(delta) / (Math.PI / 16))),
  );
  const points = [];
  for (let index = 1; index <= steps; index += 1) {
    const angle = theta + (delta * index) / steps;
    points.push({
      x:
        cosPhi * adjustedX * Math.cos(angle) -
        sinPhi * adjustedY * Math.sin(angle) +
        cx,
      y:
        sinPhi * adjustedX * Math.cos(angle) +
        cosPhi * adjustedY * Math.sin(angle) +
        cy,
    });
  }
  points[points.length - 1] = { x: p1.x, y: p1.y };
  return points;
}

// Flatten one SVG path into the same ordered points the judge walks, so the
// demo's direction and geometry match the judge exactly.
function demoParsePath(data) {
  if (typeof data !== 'string' || data.trim() === '') {
    return null;
  }
  let index = 0;
  let command = null;
  let current = { x: 0, y: 0 };
  let start = { x: 0, y: 0 };
  let firstMove = true;
  let previousCommand = null;
  let lastControl = null;
  const points = [];

  const skipSeparators = () => {
    while (index < data.length && /[\s,]/.test(data[index])) {
      index += 1;
    }
  };

  const readNumber = () => {
    skipSeparators();
    const match = /^[+-]?(?:(?:\d+\.\d*)|(?:\.\d+)|(?:\d+))(?:[eE][+-]?\d+)?/.exec(
      data.slice(index),
    );
    if (!match) {
      return null;
    }
    index += match[0].length;
    const value = Number(match[0]);
    return Number.isFinite(value) ? value : null;
  };

  const pushPoint = (x, y) => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      throw new Error('bad path point');
    }
    const last = points[points.length - 1];
    if (!last || last.x !== x || last.y !== y) {
      points.push({ x, y });
    }
    current = { x, y };
  };

  try {
    while (index < data.length) {
      skipSeparators();
      if (index >= data.length) {
        break;
      }
      if (/[a-zA-Z]/.test(data[index])) {
        command = data[index];
        index += 1;
      } else if (command === null) {
        return null;
      } else if (command === 'M') {
        command = 'L';
      } else if (command === 'm') {
        command = 'l';
      }

      const upper = command.toUpperCase();
      const relative = command !== upper;
      const baseX = relative ? current.x : 0;
      const baseY = relative ? current.y : 0;

      if (upper === 'Z') {
        pushPoint(start.x, start.y);
        previousCommand = 'Z';
        lastControl = null;
        command = null;
        continue;
      }

      if (upper === 'M') {
        const x = readNumber();
        const y = readNumber();
        if (x === null || y === null) {
          return null;
        }
        const point = { x: baseX + x, y: baseY + y };
        if (firstMove) {
          start = { x: point.x, y: point.y };
          firstMove = false;
        }
        pushPoint(point.x, point.y);
        previousCommand = 'M';
        lastControl = null;
        command = relative ? 'l' : 'L';
        continue;
      }

      if (upper === 'L') {
        const x = readNumber();
        const y = readNumber();
        if (x === null || y === null) {
          return null;
        }
        pushPoint(baseX + x, baseY + y);
        previousCommand = 'L';
        lastControl = null;
        continue;
      }

      if (upper === 'H') {
        const x = readNumber();
        if (x === null) {
          return null;
        }
        pushPoint(baseX + x, current.y);
        previousCommand = 'H';
        lastControl = null;
        continue;
      }

      if (upper === 'V') {
        const y = readNumber();
        if (y === null) {
          return null;
        }
        pushPoint(current.x, baseY + y);
        previousCommand = 'V';
        lastControl = null;
        continue;
      }

      if (upper === 'C') {
        const x1 = readNumber();
        const y1 = readNumber();
        const x2 = readNumber();
        const y2 = readNumber();
        const x = readNumber();
        const y = readNumber();
        if (
          x1 === null ||
          y1 === null ||
          x2 === null ||
          y2 === null ||
          x === null ||
          y === null
        ) {
          return null;
        }
        const p0 = { x: current.x, y: current.y };
        const p1 = { x: baseX + x1, y: baseY + y1 };
        const p2 = { x: baseX + x2, y: baseY + y2 };
        const p3 = { x: baseX + x, y: baseY + y };
        for (const point of demoCubicPoints(p0, p1, p2, p3)) {
          pushPoint(point.x, point.y);
        }
        previousCommand = 'C';
        lastControl = p2;
        continue;
      }

      if (upper === 'S') {
        const x2 = readNumber();
        const y2 = readNumber();
        const x = readNumber();
        const y = readNumber();
        if (x2 === null || y2 === null || x === null || y === null) {
          return null;
        }
        const p0 = { x: current.x, y: current.y };
        const p1 =
          previousCommand === 'C' || previousCommand === 'S'
            ? {
                x: 2 * current.x - lastControl.x,
                y: 2 * current.y - lastControl.y,
              }
            : { x: current.x, y: current.y };
        const p2 = { x: baseX + x2, y: baseY + y2 };
        const p3 = { x: baseX + x, y: baseY + y };
        for (const point of demoCubicPoints(p0, p1, p2, p3)) {
          pushPoint(point.x, point.y);
        }
        previousCommand = 'S';
        lastControl = p2;
        continue;
      }

      if (upper === 'Q') {
        const x1 = readNumber();
        const y1 = readNumber();
        const x = readNumber();
        const y = readNumber();
        if (x1 === null || y1 === null || x === null || y === null) {
          return null;
        }
        const p0 = { x: current.x, y: current.y };
        const p1 = { x: baseX + x1, y: baseY + y1 };
        const p2 = { x: baseX + x, y: baseY + y };
        for (const point of demoQuadraticPoints(p0, p1, p2)) {
          pushPoint(point.x, point.y);
        }
        previousCommand = 'Q';
        lastControl = p1;
        continue;
      }

      if (upper === 'T') {
        const x = readNumber();
        const y = readNumber();
        if (x === null || y === null) {
          return null;
        }
        const p0 = { x: current.x, y: current.y };
        const p1 =
          previousCommand === 'Q' || previousCommand === 'T'
            ? {
                x: 2 * current.x - lastControl.x,
                y: 2 * current.y - lastControl.y,
              }
            : { x: current.x, y: current.y };
        const p2 = { x: baseX + x, y: baseY + y };
        for (const point of demoQuadraticPoints(p0, p1, p2)) {
          pushPoint(point.x, point.y);
        }
        previousCommand = 'T';
        lastControl = p1;
        continue;
      }

      if (upper === 'A') {
        const rx = readNumber();
        const ry = readNumber();
        const rotation = readNumber();
        const largeArc = readNumber();
        const sweep = readNumber();
        const x = readNumber();
        const y = readNumber();
        if (
          rx === null ||
          ry === null ||
          rotation === null ||
          largeArc === null ||
          sweep === null ||
          x === null ||
          y === null
        ) {
          return null;
        }
        const p0 = { x: current.x, y: current.y };
        const p1 = { x: baseX + x, y: baseY + y };
        for (const point of demoArcPoints(
          p0,
          rx,
          ry,
          rotation,
          largeArc !== 0,
          sweep !== 0,
          p1,
        )) {
          pushPoint(point.x, point.y);
        }
        previousCommand = 'A';
        lastControl = null;
        continue;
      }

      return null;
    }
  } catch {
    return null;
  }

  return points.length > 0 ? points : null;
}

function demoGeometry(strokes) {
  if (Array.isArray(strokes) && typeof strokes === 'object') {
    const cached = demoGeometryCache.get(strokes);
    if (cached) {
      return cached;
    }
  }
  const parsed = [];
  if (Array.isArray(strokes)) {
    for (const data of strokes) {
      const points = demoParsePath(data);
      if (!points || points.length === 0) {
        continue;
      }
      parsed.push({ points, length: demoLength(points) });
    }
  }
  if (Array.isArray(strokes) && typeof strokes === 'object') {
    demoGeometryCache.set(strokes, parsed);
  }
  return parsed;
}

// Pure: (strokes, elapsedMs) -> which stroke, the point along it, and whether
// the demo is over. The view draws exactly what this returns.
export function traceDemoAt(strokes, elapsedMs) {
  const shape = demoGeometry(strokes);
  const total = shape.length * TRACE_DEMO_STROKE_MS;
  const elapsed =
    typeof elapsedMs === 'number' && !Number.isNaN(elapsedMs)
      ? Math.max(0, elapsedMs)
      : 0;
  if (shape.length === 0) {
    return {
      index: 0,
      strokeCount: 0,
      total: 0,
      point: null,
      done: true,
      progress: 0,
      ink: [],
    };
  }
  if (elapsed >= total) {
    return {
      index: shape.length,
      strokeCount: shape.length,
      total,
      point: null,
      done: true,
      progress: 1,
      ink: shape.map((stroke, index) => ({
        index,
        points: stroke.points.map((point) => ({ x: point.x, y: point.y })),
      })),
    };
  }
  const index = Math.min(
    shape.length - 1,
    Math.floor(elapsed / TRACE_DEMO_STROKE_MS),
  );
  const local = elapsed - index * TRACE_DEMO_STROKE_MS;
  const progress = Math.min(1, Math.max(0, local / TRACE_DEMO_STROKE_MS));
  const stroke = shape[index];
  const target = stroke.length * progress;
  const point = demoPointAt(stroke.points, target);
  const ink = [];
  for (let earlier = 0; earlier < index; earlier += 1) {
    ink.push({
      index: earlier,
      points: shape[earlier].points.map((entry) => ({
        x: entry.x,
        y: entry.y,
      })),
    });
  }
  ink.push({
    index,
    points: demoPointsUpTo(stroke.points, target),
  });
  return {
    index,
    strokeCount: shape.length,
    total,
    point,
    done: false,
    progress,
    ink,
  };
}

// lesson.activities is the play-order list [{type, data}].
export function getTraceActivity(lesson) {
  if (!isPlainObject(lesson) || !Array.isArray(lesson.activities)) {
    return null;
  }
  const entry = lesson.activities.find(
    (item) => isPlainObject(item) && item.type === 'trace',
  );
  const activity = entry ? entry.data : null;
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
  const accepted = new Set([...TRACE_FORM_ORDER, ...TRACE_SHAPE_ORDER]);
  const byName = new Map();
  for (const raw of activity.forms) {
    if (!isPlainObject(raw) || !accepted.has(raw.name)) {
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
  // A lesson keeps its four letter forms in their fixed order; a shape round
  // has one shape form (or, if several are given, their canonical order).
  return [...TRACE_FORM_ORDER, ...TRACE_SHAPE_ORDER]
    .filter((name) => byName.has(name))
    .map((name) => byName.get(name));
}

function normalisePrompt(prompt) {
  if (!isPlainObject(prompt)) {
    return null;
  }
  if (typeof prompt.kind !== 'string' || !prompt.kind.trim()) {
    return null;
  }
  if (typeof prompt.text !== 'string' || !prompt.text.trim()) {
    return null;
  }
  return { kind: prompt.kind.trim(), text: prompt.text };
}

export function createTraceGame(input) {
  const activity =
    getTraceActivity(input) ||
    (isPlainObject(input) && Array.isArray(input.forms) ? input : null);
  if (!activity) {
    return null;
  }
  const forms = normaliseForms(activity);
  if (!forms) {
    return null;
  }

  const hasPicture = activity.picture !== undefined && activity.picture !== null;
  if (
    hasPicture &&
    (typeof activity.picture !== 'string' || !activity.picture.trim())
  ) {
    return null;
  }
  const picture = hasPicture ? activity.picture : null;
  const prompt = normalisePrompt(activity.prompt);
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
      prompt,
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
      prompt,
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
