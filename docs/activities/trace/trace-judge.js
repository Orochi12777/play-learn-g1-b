const START_TOLERANCE = 18;
const OFF_PATH_TOLERANCE = 8;
const END_TOLERANCE = 14;
const COVERAGE_STEP = 5;
const DOT_MAX_LENGTH = 8;
const MIN_LENGTH_RATIO = 0.6;
const MAX_DRAWN_LENGTH_RATIO = 2.5;
const MIN_FORWARD_PROGRESS = 0.5;
const TOO_FAST_MS = 0;
const TOO_SLOW_MS = Infinity;
const MAX_PATH_LENGTH = 100000;
const MAX_COVERAGE_SAMPLES = 20000;
const START_PX_FLOOR = 40;
const OFF_PATH_PX_FLOOR = 24;
const END_PX_FLOOR = 32;

export const TRACE_FORM_NAMES = Object.freeze([
  'isolated',
  'initial',
  'middle',
  'final',
]);

export const TRACE_LIMITS = Object.freeze({
  START_TOLERANCE,
  OFF_PATH_TOLERANCE,
  END_TOLERANCE,
  COVERAGE_STEP,
  DOT_MAX_LENGTH,
  MIN_LENGTH_RATIO,
  MAX_DRAWN_LENGTH_RATIO,
  MIN_FORWARD_PROGRESS,
  TOO_FAST_MS,
  TOO_SLOW_MS,
  MAX_PATH_LENGTH,
  MAX_COVERAGE_SAMPLES,
});

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function isFinitePoint(value) {
  return isPlainObject(value) && Number.isFinite(value.x) && Number.isFinite(value.y);
}

function readPxPerUnit(options) {
  if (!isPlainObject(options)) {
    return null;
  }
  const value = options.pxPerUnit;
  return Number.isFinite(value) && value > 0 ? value : null;
}

function flooredTolerance(base, floorPx, pxPerUnit) {
  if (pxPerUnit === null) {
    return base;
  }
  return Math.max(base, floorPx / pxPerUnit);
}

export function resolveTraceTolerances(options = {}) {
  const pxPerUnit = readPxPerUnit(options);
  return {
    start: flooredTolerance(START_TOLERANCE, START_PX_FLOOR, pxPerUnit),
    offPath: flooredTolerance(
      OFF_PATH_TOLERANCE,
      OFF_PATH_PX_FLOOR,
      pxPerUnit,
    ),
    end: flooredTolerance(END_TOLERANCE, END_PX_FLOOR, pxPerUnit),
  };
}

function distance(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function distanceToSegment(point, a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSquared = dx * dx + dy * dy;
  if (lengthSquared === 0) {
    return distance(point, a);
  }
  let t = ((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSquared;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(point.x - (a.x + t * dx), point.y - (a.y + t * dy));
}

function nearestOnPolyline(point, points) {
  if (!Array.isArray(points) || points.length === 0) {
    return { distance: Infinity, u: 0 };
  }
  if (points.length === 1) {
    return { distance: distance(point, points[0]), u: 0 };
  }
  let total = 0;
  const lengths = [];
  for (let index = 1; index < points.length; index += 1) {
    const length = distance(points[index - 1], points[index]);
    lengths.push(length);
    total += length;
  }
  if (total === 0) {
    return { distance: distance(point, points[0]), u: 0 };
  }
  let best = Infinity;
  let bestAlong = 0;
  let along = 0;
  for (let index = 1; index < points.length; index += 1) {
    const a = points[index - 1];
    const b = points[index];
    const segmentLength = lengths[index - 1];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const lengthSquared = dx * dx + dy * dy;
    let t = 0;
    if (lengthSquared > 0) {
      t = ((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSquared;
      t = Math.max(0, Math.min(1, t));
    }
    const projected = { x: a.x + t * dx, y: a.y + t * dy };
    const candidate = distance(point, projected);
    if (candidate < best) {
      best = candidate;
      bestAlong = along + segmentLength * t;
    }
    along += segmentLength;
  }
  return { distance: best, u: bestAlong / total };
}

function distanceToPolyline(point, points) {
  return nearestOnPolyline(point, points).distance;
}

function polylineLength(points) {
  let total = 0;
  for (let index = 1; index < points.length; index += 1) {
    total += distance(points[index - 1], points[index]);
  }
  return total;
}

function samplePolyline(points, step) {
  if (!Array.isArray(points) || points.length === 0) {
    return [];
  }
  if (points.length === 1) {
    return [{ x: points[0].x, y: points[0].y }];
  }
  const total = polylineLength(points);
  if (total === 0) {
    return [{ x: points[0].x, y: points[0].y }];
  }
  const count = Math.min(
    MAX_COVERAGE_SAMPLES,
    Math.max(1, Math.ceil(total / step)),
  );
  const spacing = total / count;
  const samples = [];
  let segment = 1;
  let segmentStart = 0;
  let segmentLength = distance(points[0], points[1]);
  for (let index = 0; index <= count; index += 1) {
    const target = Math.min(total, index * spacing);
    while (
      segment < points.length - 1 &&
      segmentStart + segmentLength < target
    ) {
      segmentStart += segmentLength;
      segment += 1;
      segmentLength = distance(points[segment - 1], points[segment]);
    }
    const t =
      segmentLength === 0 ? 0 : (target - segmentStart) / segmentLength;
    const a = points[segment - 1];
    const b = points[segment] || a;
    samples.push({
      x: a.x + (b.x - a.x) * t,
      y: a.y + (b.y - a.y) * t,
    });
  }
  return samples;
}

function cubicPoints(p0, p1, p2, p3) {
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

function quadraticPoints(p0, p1, p2) {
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

function arcPoints(p0, rx, ry, rotation, largeArc, sweep, p1) {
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

function parsePathData(data) {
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
        for (const point of cubicPoints(p0, p1, p2, p3)) {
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
            ? { x: 2 * current.x - lastControl.x, y: 2 * current.y - lastControl.y }
            : { x: current.x, y: current.y };
        const p2 = { x: baseX + x2, y: baseY + y2 };
        const p3 = { x: baseX + x, y: baseY + y };
        for (const point of cubicPoints(p0, p1, p2, p3)) {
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
        for (const point of quadraticPoints(p0, p1, p2)) {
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
            ? { x: 2 * current.x - lastControl.x, y: 2 * current.y - lastControl.y }
            : { x: current.x, y: current.y };
        const p2 = { x: baseX + x, y: baseY + y };
        for (const point of quadraticPoints(p0, p1, p2)) {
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
        for (const point of arcPoints(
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

function normalizeForm(form) {
  try {
    if (!isPlainObject(form) || !isFinitePoint(form.start)) {
      return null;
    }
    if (!Array.isArray(form.strokes) || form.strokes.length === 0) {
      return null;
    }
    const strokes = [];
    for (const data of form.strokes) {
      const points = parsePathData(data);
      if (!points || points.length === 0) {
        return null;
      }
      const length = polylineLength(points);
      if (!Number.isFinite(length) || length > MAX_PATH_LENGTH) {
        return null;
      }
      const closed =
        points.length > 2 &&
        distance(points[0], points[points.length - 1]) <= OFF_PATH_TOLERANCE;
      strokes.push({
        points,
        length,
        closed,
        samples: samplePolyline(points, COVERAGE_STEP),
      });
    }
    return {
      name: typeof form.name === 'string' ? form.name : null,
      start: { x: form.start.x, y: form.start.y },
      strokes,
    };
  } catch {
    return null;
  }
}

function readPoint(value) {
  if (!isFinitePoint(value)) {
    return null;
  }
  return {
    x: value.x,
    y: value.y,
    t: Number.isFinite(value.t) ? value.t : null,
  };
}

function readTime(options, point) {
  if (isPlainObject(options) && Number.isFinite(options.time)) {
    return options.time;
  }
  return point && Number.isFinite(point.t) ? point.t : null;
}

function readPointer(options) {
  return isPlainObject(options) && Number.isFinite(options.pointerId)
    ? options.pointerId
    : 1;
}

function durationOf(points, options) {
  if (isPlainObject(options) && Number.isFinite(options.durationMs)) {
    return options.durationMs;
  }
  const times = [];
  for (const point of points) {
    if (Number.isFinite(point.t)) {
      times.push(point.t);
    }
  }
  if (times.length < 2) {
    return null;
  }
  const duration = times[times.length - 1] - times[0];
  return duration >= 0 ? duration : null;
}

function firstCoverageIndexes(
  attempt,
  samples,
  offPathTolerance = OFF_PATH_TOLERANCE,
) {
  const indexes = [];
  for (const sample of samples) {
    let found = null;
    if (attempt.length === 1) {
      if (distance(sample, attempt[0]) <= offPathTolerance) {
        found = 0;
      }
    } else {
      for (let index = 1; index < attempt.length; index += 1) {
        if (
          distanceToSegment(sample, attempt[index - 1], attempt[index]) <=
          offPathTolerance
        ) {
          found = index;
          break;
        }
      }
    }
    indexes.push(found);
  }
  return indexes;
}

function projectionCandidates(
  point,
  points,
  totalLength,
  offPathTolerance = OFF_PATH_TOLERANCE,
) {
  if (!Array.isArray(points) || points.length === 0) {
    return [{ distance: Infinity, u: 0 }];
  }
  if (points.length === 1) {
    return [{ distance: distance(point, points[0]), u: 0 }];
  }
  const candidates = [];
  let along = 0;
  for (let index = 1; index < points.length; index += 1) {
    const a = points[index - 1];
    const b = points[index];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const lengthSquared = dx * dx + dy * dy;
    const segmentLength = Math.sqrt(lengthSquared);
    let t = 0;
    if (lengthSquared > 0) {
      t = ((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSquared;
      t = Math.max(0, Math.min(1, t));
    }
    const projected = { x: a.x + t * dx, y: a.y + t * dy };
    const candidateDistance = distance(point, projected);
    if (candidateDistance <= offPathTolerance) {
      const u =
        totalLength === 0 ? 0 : (along + segmentLength * t) / totalLength;
      let duplicate = null;
      for (const existing of candidates) {
        if (Math.abs(existing.u - u) <= 1e-12) {
          duplicate = existing;
          break;
        }
      }
      if (!duplicate) {
        candidates.push({ distance: candidateDistance, u });
      } else if (candidateDistance < duplicate.distance) {
        duplicate.distance = candidateDistance;
      }
    }
    along += segmentLength;
  }
  if (candidates.length === 0) {
    const nearest = nearestOnPolyline(point, points);
    candidates.push({ distance: nearest.distance, u: nearest.u });
  }
  return candidates;
}

function orderedWrongDirection(
  attempt,
  ideal,
  offPathTolerance = OFF_PATH_TOLERANCE,
) {
  const candidates = attempt.map((point) =>
    projectionCandidates(
      point,
      ideal.points,
      ideal.length,
      offPathTolerance,
    ),
  );
  const parents = [];
  let costs = candidates[0].map(() => 0);
  for (let index = 1; index < candidates.length; index += 1) {
    const previous = candidates[index - 1];
    const current = candidates[index];
    const nextCosts = new Array(current.length).fill(Infinity);
    const nextParents = new Array(current.length).fill(-1);
    for (
      let currentIndex = 0;
      currentIndex < current.length;
      currentIndex += 1
    ) {
      for (
        let previousIndex = 0;
        previousIndex < previous.length;
        previousIndex += 1
      ) {
        const cost =
          costs[previousIndex] +
          Math.abs(current[currentIndex].u - previous[previousIndex].u) +
          current[currentIndex].distance * 1e-9;
        if (cost < nextCosts[currentIndex]) {
          nextCosts[currentIndex] = cost;
          nextParents[currentIndex] = previousIndex;
        }
      }
    }
    costs = nextCosts;
    parents.push(nextParents);
  }
  let lastIndex = 0;
  for (let index = 1; index < costs.length; index += 1) {
    if (costs[index] < costs[lastIndex]) {
      lastIndex = index;
    }
  }
  const chosen = new Array(candidates.length);
  let candidateIndex = lastIndex;
  for (let index = candidates.length - 1; index >= 0; index -= 1) {
    chosen[index] = candidates[index][candidateIndex].u;
    if (index > 0) {
      candidateIndex = parents[index - 1][candidateIndex];
    }
  }
  return chosen[chosen.length - 1] - chosen[0] < MIN_FORWARD_PROGRESS;
}

function startZoneAttempt(attempt, target) {
  const points = [
    {
      x: target.x,
      y: target.y,
      t: Number.isFinite(attempt[0].t) ? attempt[0].t : null,
    },
  ];
  for (let index = 1; index < attempt.length; index += 1) {
    points.push(attempt[index]);
  }
  return points;
}

function judgeStroke(attempt, ideal, options = {}) {
  const reasons = [];
  if (!Array.isArray(attempt) || attempt.length === 0) {
    return ['too-short'];
  }
  if (attempt.some((point) => !isFinitePoint(point))) {
    return ['invalid-point'];
  }

  const tolerances = resolveTraceTolerances(options);
  const target = options.start || ideal.points[0];
  let points = attempt;
  if (options.checkStart) {
    if (distance(attempt[0], target) <= tolerances.start) {
      points = startZoneAttempt(attempt, target);
    }
  }

  const drawnLength = polylineLength(points);
  if (
    ideal.length > DOT_MAX_LENGTH &&
    drawnLength < ideal.length * MIN_LENGTH_RATIO
  ) {
    reasons.push('too-short');
  }

  if (!reasons.includes('too-short') && ideal.length > DOT_MAX_LENGTH) {
    if (ideal.closed) {
      const indexes = firstCoverageIndexes(
        points,
        ideal.samples,
        tolerances.offPath,
      );
      let forward = 0;
      let backward = 0;
      for (let index = 1; index < indexes.length; index += 1) {
        const previous = indexes[index - 1];
        const current = indexes[index];
        if (previous === null || current === null) {
          continue;
        }
        if (current > previous) {
          forward += 1;
        } else if (current < previous) {
          backward += 1;
        }
      }
      if (backward > forward) {
        reasons.push('wrong-direction');
      }
    } else if (orderedWrongDirection(points, ideal, tolerances.offPath)) {
      reasons.push('wrong-direction');
    }
  }

  if (options.checkStart) {
    if (distance(attempt[0], target) > tolerances.start) {
      reasons.push('start-too-far');
    }
  }

  if (
    distance(attempt[attempt.length - 1], ideal.points[ideal.points.length - 1]) >
    tolerances.end
  ) {
    reasons.push('end-too-far');
  }

  let offPath = false;
  for (const point of points) {
    if (distanceToPolyline(point, ideal.points) > tolerances.offPath) {
      offPath = true;
      break;
    }
  }
  if (offPath) {
    reasons.push('off-path');
  }

  let missingCoverage = false;
  for (const sample of ideal.samples) {
    if (distanceToPolyline(sample, points) > tolerances.offPath) {
      missingCoverage = true;
      break;
    }
  }
  if (missingCoverage) {
    reasons.push('coverage');
  }

  if (
    ideal.length > DOT_MAX_LENGTH &&
    drawnLength > ideal.length * MAX_DRAWN_LENGTH_RATIO + DOT_MAX_LENGTH
  ) {
    reasons.push('scribble');
  }

  if (Number.isFinite(options.durationMs) && options.durationMs >= 0) {
    if (options.durationMs < TOO_FAST_MS) {
      reasons.push('too-fast');
    }
    if (options.durationMs > TOO_SLOW_MS) {
      reasons.push('too-slow');
    }
  }

  return reasons;
}

function normalizeAttempt(attempt) {
  let strokes = null;
  if (Array.isArray(attempt)) {
    strokes = attempt;
  } else if (isPlainObject(attempt) && Array.isArray(attempt.strokes)) {
    strokes = attempt.strokes;
  }
  if (!strokes) {
    return null;
  }
  const normalized = [];
  for (const raw of strokes) {
    let rawPoints = null;
    let explicitDuration = null;
    if (Array.isArray(raw)) {
      rawPoints = raw;
    } else if (isPlainObject(raw) && Array.isArray(raw.points)) {
      rawPoints = raw.points;
      if (Number.isFinite(raw.durationMs)) {
        explicitDuration = raw.durationMs;
      }
    } else {
      return null;
    }
    const points = [];
    for (const rawPoint of rawPoints) {
      const point = readPoint(rawPoint);
      if (!point) {
        return null;
      }
      points.push(point);
    }
    normalized.push({
      points,
      durationMs:
        explicitDuration === null ? durationOf(points, null) : explicitDuration,
    });
  }
  return normalized;
}

function invalidFormResult() {
  return {
    status: 'invalid',
    correct: false,
    complete: false,
    reasons: ['invalid-form'],
    reason: 'invalid-form',
    formName: null,
    strokeIndex: 0,
    strokeCount: 0,
  };
}

export function judgeTrace(form, attempt, options = {}) {
  try {
    const normalizedForm = normalizeForm(form);
    if (!normalizedForm) {
      return invalidFormResult();
    }
    const strokes = normalizeAttempt(attempt);
    if (!strokes) {
      return {
        status: 'wrong',
        correct: false,
        complete: false,
        reasons: ['invalid-attempt'],
        reason: 'invalid-attempt',
        formName: normalizedForm.name,
        strokeIndex: 0,
        strokeCount: normalizedForm.strokes.length,
      };
    }
    const reasons = [];
    if (strokes.length < normalizedForm.strokes.length) {
      reasons.push('missing-stroke');
    }
    if (strokes.length > normalizedForm.strokes.length) {
      reasons.push('extra-stroke');
    }
    const count = Math.min(strokes.length, normalizedForm.strokes.length);
    for (let index = 0; index < count; index += 1) {
      const strokeReasons = judgeStroke(
        strokes[index].points,
        normalizedForm.strokes[index],
        {
          checkStart: index === 0,
          start: normalizedForm.start,
          durationMs: strokes[index].durationMs,
          pxPerUnit: readPxPerUnit(options),
        },
      );
      for (const reason of strokeReasons) {
        if (!reasons.includes(reason)) {
          reasons.push(reason);
        }
      }
    }
    const correct =
      reasons.length === 0 &&
      strokes.length === normalizedForm.strokes.length;
    return {
      status: correct ? 'correct' : 'wrong',
      correct,
      complete: correct,
      reasons,
      reason: reasons.length > 0 ? reasons[0] : null,
      formName: normalizedForm.name,
      strokeIndex: count,
      strokeCount: normalizedForm.strokes.length,
    };
  } catch {
    return {
      status: 'wrong',
      correct: false,
      complete: false,
      reasons: ['invalid-input'],
      reason: 'invalid-input',
      formName: null,
      strokeIndex: 0,
      strokeCount: 0,
    };
  }
}

export function createTraceSession(form, options = {}) {
  const normalized = normalizeForm(form);
  const basePxPerUnit = readPxPerUnit(options);
  let strokePxPerUnit = basePxPerUnit;
  let status = normalized ? 'ready' : 'invalid';
  let completed = 0;
  let current = null;
  let reasons = [];

  function snapshot() {
    return {
      status,
      correct: status === 'correct',
      complete: status === 'correct',
      formName: normalized ? normalized.name : null,
      strokeIndex: completed,
      strokeCount: normalized ? normalized.strokes.length : 0,
      pointerId: current ? current.pointerId : null,
      drawing: status === 'drawing',
      reasons: reasons.slice(),
      reason: reasons.length > 0 ? reasons[0] : null,
    };
  }

  function fail(reason) {
    status = 'wrong';
    reasons = [reason];
    current = null;
    return false;
  }

  function start(point, startOptions = {}) {
    try {
      if (!normalized) {
        return false;
      }
      if (status === 'wrong' || status === 'correct') {
        return false;
      }
      if (status === 'drawing') {
        const pointerId = readPointer(startOptions);
        if (pointerId !== current.pointerId) {
          return fail('second-finger');
        }
        return false;
      }
      const read = readPoint(point);
      if (!read) {
        return fail('invalid-point');
      }
      if (completed >= normalized.strokes.length) {
        return false;
      }
      const time = readTime(startOptions, read);
      const startPxPerUnit = readPxPerUnit(startOptions);
      strokePxPerUnit =
        startPxPerUnit === null ? basePxPerUnit : startPxPerUnit;
      current = {
        pointerId: readPointer(startOptions),
        points: [{ x: read.x, y: read.y, t: time }],
      };
      status = 'drawing';
      reasons = [];
      return true;
    } catch {
      return fail('invalid-input');
    }
  }

  function move(point, moveOptions = {}) {
    try {
      if (!normalized || status !== 'drawing' || !current) {
        return false;
      }
      if (readPointer(moveOptions) !== current.pointerId) {
        return false;
      }
      const read = readPoint(point);
      if (!read) {
        return fail('invalid-point');
      }
      current.points.push({
        x: read.x,
        y: read.y,
        t: readTime(moveOptions, read),
      });
      return true;
    } catch {
      return fail('invalid-input');
    }
  }

  function end(endOptions = {}) {
    try {
      if (!normalized || status !== 'drawing' || !current) {
        return false;
      }
      if (readPointer(endOptions) !== current.pointerId) {
        return false;
      }
      const ideal = normalized.strokes[completed];
      const endPxPerUnit = readPxPerUnit(endOptions);
      const strokeReasons = judgeStroke(current.points, ideal, {
        checkStart: completed === 0,
        start: normalized.start,
        durationMs: durationOf(current.points, endOptions),
        pxPerUnit:
          endPxPerUnit === null ? strokePxPerUnit : endPxPerUnit,
      });
      current = null;
      if (strokeReasons.length > 0) {
        status = 'wrong';
        reasons = strokeReasons;
        return false;
      }
      completed += 1;
      if (completed >= normalized.strokes.length) {
        status = 'correct';
        reasons = [];
        return true;
      }
      status = 'ready';
      reasons = [];
      return true;
    } catch {
      return fail('invalid-input');
    }
  }

  function cancel(cancelOptions = {}) {
    try {
      if (!normalized || status !== 'drawing' || !current) {
        return false;
      }
      if (readPointer(cancelOptions) !== current.pointerId) {
        return false;
      }
      current = null;
      status = 'ready';
      reasons = [];
      return true;
    } catch {
      return fail('invalid-input');
    }
  }

  function finish() {
    try {
      if (!normalized) {
        return false;
      }
      if (status === 'drawing') {
        current = null;
        status = 'wrong';
        reasons = ['unfinished-stroke'];
        return false;
      }
      if (status === 'wrong') {
        return false;
      }
      if (status === 'correct') {
        return true;
      }
      if (completed < normalized.strokes.length) {
        status = 'wrong';
        reasons = ['missing-stroke'];
        return false;
      }
      status = 'correct';
      return true;
    } catch {
      return fail('invalid-input');
    }
  }

  function reset() {
    try {
      if (!normalized) {
        status = 'invalid';
        completed = 0;
        current = null;
        reasons = [];
        return false;
      }
      status = 'ready';
      completed = 0;
      current = null;
      reasons = [];
      return true;
    } catch {
      return fail('invalid-input');
    }
  }

  return {
    start,
    move,
    end,
    cancel,
    finish,
    reset,
    getState: snapshot,
  };
}
