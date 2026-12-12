import {
  TRACE_DEMO_FADE_MS,
  TRACE_DEMO_MARKER_PX,
  TRACE_DEMO_REDUCED_HOLD_MS,
  TRACE_LOUPE_BORDER,
  TRACE_LOUPE_SIZE,
  TRACE_LOUPE_ZOOM,
  TRACE_PRAISE,
  TRACE_WRONG_FEEDBACK,
  createTraceGame,
  placeTraceLoupe,
  traceDemoAt,
  traceTouchAimOffset,
} from './activity-trace-logic.js';
import { resolveTraceTolerances } from './trace-judge.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const ROOT_CLASS = 'activity-trace';
const PICTURE_CLASS = 'activity-trace-picture';
const SPEAKER_CLASS = 'activity-trace-speaker touch-target';
const SPEAKER_LABEL = 'اسمع الصوت مرة أخرى';
const SPEAKER_PICTURE = 'assets/speaker.svg';
const FORMS_CLASS = 'activity-trace-forms';
const FORM_CLASS = 'activity-trace-form touch-target';
const STAGE_CLASS = 'activity-trace-stage';
const SURFACE_CLASS = 'activity-trace-surface';
const GUIDE_CLASS = 'activity-trace-guide';
const GUIDE_TINT_CLASS = 'activity-trace-guide-tint';
const START_CLASS = 'activity-trace-start-dot';
const START_HINT_CLASS = 'activity-trace-start-hint';
const START_PULSE_CLASS = 'activity-trace-start-pulse';
const INK_CLASS = 'activity-trace-ink';
const LOUPE_CLASS = 'activity-trace-loupe';
const LOUPE_MARK_CLASS = 'activity-trace-loupe-mark';
const CONTROLS_CLASS = 'activity-trace-controls';
const REPLAY_CLASS = 'activity-trace-demo-replay touch-target';
const REPLAY_LABEL = 'شاهد';
const DEMO_CLASS = 'activity-trace-demo';
const DEMO_INK_CLASS = 'activity-trace-demo-ink';
const DEMO_FADING_CLASS = 'activity-trace-demo-fading';
const DEMO_FRAME_MS = 30;
const WRONG_STATE_MS = 1000;
const LOUPE_CONTENT_SIZE = TRACE_LOUPE_SIZE - 2 * TRACE_LOUPE_BORDER;

let nextInstanceId = 1;

function noopView() {
  return { destroy() {} };
}

function documentFor(container) {
  if (container && container.ownerDocument) {
    return container.ownerDocument;
  }
  return globalThis.document || null;
}

function createSvg(document, tagName) {
  if (typeof document.createElementNS === 'function') {
    return document.createElementNS(SVG_NS, tagName);
  }
  return document.createElement(tagName);
}

function numbersInForm(form) {
  const values = [form.start.x, form.start.y];
  for (const stroke of form.strokes) {
    const tokens = String(stroke).match(
      /[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/g,
    );
    if (!tokens) {
      continue;
    }
    for (const token of tokens) {
      const value = Number(token);
      if (Number.isFinite(value)) {
        values.push(value);
      }
    }
  }
  return values;
}

function viewBoxFor(form) {
  const values = numbersInForm(form);
  const xs = values.filter((value, index) => index % 2 === 0);
  const ys = values.filter((value, index) => index % 2 === 1);
  let minX = Math.min(...xs);
  let maxX = Math.max(...xs);
  let minY = Math.min(...ys);
  let maxY = Math.max(...ys);
  if (!Number.isFinite(minX) || !Number.isFinite(maxX)) {
    minX = 0;
    maxX = 100;
  }
  if (!Number.isFinite(minY) || !Number.isFinite(maxY)) {
    minY = 0;
    maxY = 100;
  }
  const padding = Math.max(8, Math.max(maxX - minX, maxY - minY) * 0.12);
  minX -= padding;
  minY -= padding;
  maxX += padding;
  maxY += padding;
  let width = maxX - minX;
  let height = maxY - minY;
  if (!(width > 0)) {
    width = 100;
    minX -= 50;
  }
  if (!(height > 0)) {
    height = 100;
    minY -= 50;
  }
  return {
    minX,
    minY,
    width,
    height,
    value: `${minX} ${minY} ${width} ${height}`,
  };
}

function renderGuide(document, form, { mini = false, prefix = '' } = {}) {
  const box = viewBoxFor(form);
  const svg = createSvg(document, 'svg');
  svg.setAttribute('viewBox', box.value);
  svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
  if (mini) {
    svg.setAttribute('aria-hidden', 'true');
  }

  if (!mini) {
    const defs = createSvg(document, 'defs');
    for (let index = 0; index < form.strokes.length; index += 1) {
      const markerId = `${prefix}-arrow-${index}`;
      const marker = createSvg(document, 'marker');
      marker.setAttribute('id', markerId);
      marker.setAttribute('viewBox', '0 0 10 10');
      marker.setAttribute('refX', '1');
      marker.setAttribute('refY', '5');
      marker.setAttribute('markerWidth', '4');
      marker.setAttribute('markerHeight', '4');
      marker.setAttribute('orient', 'auto');
      const arrow = createSvg(document, 'path');
      arrow.setAttribute('d', 'M 0 0 L 10 5 L 0 10 Z');
      arrow.setAttribute('fill', '#9b8cff');
      marker.append(arrow);
      defs.append(marker);
    }
    svg.append(defs);
  }

  for (let index = 0; index < form.strokes.length; index += 1) {
    const path = createSvg(document, 'path');
    path.setAttribute('class', GUIDE_CLASS);
    path.setAttribute('d', form.strokes[index]);
    if (!mini) {
      const markerId = `${prefix}-arrow-${index}`;
      path.setAttribute('marker-start', `url(#${markerId})`);
      path.setAttribute('marker-mid', `url(#${markerId})`);
    }
    svg.append(path);
  }

  const dot = createSvg(document, 'circle');
  dot.setAttribute('class', START_CLASS);
  dot.setAttribute('cx', String(form.start.x));
  dot.setAttribute('cy', String(form.start.y));
  dot.setAttribute('r', mini ? '5' : '4');
  svg.append(dot);

  return { svg, box, dot };
}

function picture(document, src, className) {
  const image = document.createElement('img');
  image.src = src;
  image.alt = '';
  image.draggable = false;
  image.setAttribute('alt', '');
  image.setAttribute('draggable', 'false');
  if (className) {
    image.className = className;
  }
  return image;
}

function replayPicture(document) {
  const svg = createSvg(document, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const triangle = createSvg(document, 'path');
  triangle.setAttribute('d', 'M8 5v14l11-7z');
  triangle.setAttribute('fill', 'currentColor');
  svg.append(triangle);
  return svg;
}

function throughScreenMatrix(svg, clientX, clientY) {
  if (typeof svg.getScreenCTM !== 'function') {
    return null;
  }
  let matrix = null;
  try {
    matrix = svg.getScreenCTM();
  } catch {
    return null;
  }
  if (!matrix) {
    return null;
  }
  const { a, b, c, d, e, f } = matrix;
  if (![a, b, c, d, e, f].every((value) => Number.isFinite(value))) {
    return null;
  }
  // screen = [a c e; b d f] * viewBox point, so invert the 2x2 part.
  const det = a * d - b * c;
  if (!Number.isFinite(det) || det === 0) {
    return null;
  }
  const dx = clientX - e;
  const dy = clientY - f;
  return {
    x: (d * dx - c * dy) / det,
    y: (a * dy - b * dx) / det,
  };
}

function throughBoundingRect(svg, box, clientX, clientY) {
  if (typeof svg.getBoundingClientRect !== 'function') {
    return null;
  }
  let rect = null;
  try {
    rect = svg.getBoundingClientRect();
  } catch {
    return null;
  }
  if (
    !rect ||
    !Number.isFinite(rect.left) ||
    !Number.isFinite(rect.top) ||
    !(rect.width > 0) ||
    !(rect.height > 0)
  ) {
    return null;
  }
  // The bounding rect includes the border; the viewBox is drawn in the
  // content box, centred with xMidYMid meet.
  const borderLeft = Number.isFinite(svg.clientLeft) ? svg.clientLeft : 0;
  const borderTop = Number.isFinite(svg.clientTop) ? svg.clientTop : 0;
  const innerWidth =
    svg.clientWidth > 0 ? svg.clientWidth : rect.width - 2 * borderLeft;
  const innerHeight =
    svg.clientHeight > 0 ? svg.clientHeight : rect.height - 2 * borderTop;
  if (
    !(innerWidth > 0) ||
    !(innerHeight > 0) ||
    !(box.width > 0) ||
    !(box.height > 0)
  ) {
    return null;
  }
  const scale = Math.min(innerWidth / box.width, innerHeight / box.height);
  const offsetX = (innerWidth - box.width * scale) / 2;
  const offsetY = (innerHeight - box.height * scale) / 2;
  return {
    x: box.minX + (clientX - rect.left - borderLeft - offsetX) / scale,
    y: box.minY + (clientY - rect.top - borderTop - offsetY) / scale,
  };
}

// Maps a pointer event to the surface's viewBox units. Only clientX/clientY
// are used for the position (event.x/y are viewport pixels too, and offsetX/Y
// are CSS pixels); pointerType and height only decide the touch aim lift.
export function surfacePoint(svg, box, event) {
  if (!event || !svg || !box) {
    return null;
  }
  const clientX = event.clientX;
  const reportedY = event.clientY;
  if (!Number.isFinite(clientX) || !Number.isFinite(reportedY)) {
    return null;
  }
  // The finger's contact sits below the fingertip the child aims with, so a
  // touch is lifted here, before it is mapped, for the ink, the judge, the
  // start hint and the loupe view alike. This is the one place a client point
  // is read. Pen and mouse are lifted by 0.
  const clientY =
    reportedY - traceTouchAimOffset(event.pointerType, event.height);
  const fromMatrix = throughScreenMatrix(svg, clientX, clientY);
  if (fromMatrix) {
    return fromMatrix;
  }
  return throughBoundingRect(svg, box, clientX, clientY);
}

function cssPixelsPerUnit(svg) {
  if (!svg || typeof svg.getScreenCTM !== 'function') {
    return null;
  }
  let matrix = null;
  try {
    matrix = svg.getScreenCTM();
  } catch {
    return null;
  }
  if (!matrix) {
    return null;
  }
  const scaleX = Math.hypot(matrix.a, matrix.b);
  const scaleY = Math.hypot(matrix.c, matrix.d);
  const scales = [scaleX, scaleY].filter(
    (value) => Number.isFinite(value) && value > 0,
  );
  if (scales.length === 0) {
    return null;
  }
  return Math.min(...scales);
}

function viewportSize(document) {
  const view = document && document.defaultView;
  if (
    view &&
    Number.isFinite(view.innerWidth) &&
    Number.isFinite(view.innerHeight) &&
    view.innerWidth > 0 &&
    view.innerHeight > 0
  ) {
    return { width: view.innerWidth, height: view.innerHeight };
  }
  if (
    Number.isFinite(globalThis.innerWidth) &&
    Number.isFinite(globalThis.innerHeight) &&
    globalThis.innerWidth > 0 &&
    globalThis.innerHeight > 0
  ) {
    return { width: globalThis.innerWidth, height: globalThis.innerHeight };
  }
  const root = document && document.documentElement;
  const width = root && Number.isFinite(root.clientWidth) ? root.clientWidth : 0;
  const height =
    root && Number.isFinite(root.clientHeight) ? root.clientHeight : 0;
  return { width, height };
}

function loupeSpanFor(pxPerUnit) {
  const surfaceScale =
    Number.isFinite(pxPerUnit) && pxPerUnit > 0 ? pxPerUnit : 1;
  return LOUPE_CONTENT_SIZE / (surfaceScale * TRACE_LOUPE_ZOOM);
}

function showsLoupe(event) {
  return Boolean(
    event && (event.pointerType === 'touch' || event.pointerType === 'pen'),
  );
}

// The points a pointermove carries in getCoalescedEvents(), or null when the
// browser gives none (no such method, an error, or an empty list).
function coalescedMoves(event) {
  if (!event || typeof event.getCoalescedEvents !== 'function') {
    return null;
  }
  let list = null;
  try {
    list = event.getCoalescedEvents();
  } catch {
    return null;
  }
  if (!list || typeof list.length !== 'number' || list.length === 0) {
    return null;
  }
  return Array.from(list);
}

function pointDistance(a, b) {
  if (!a || !b) {
    return Infinity;
  }
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function isObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function assetFrom(api, path) {
  return api && typeof api.asset === 'function' ? api.asset(path) : path;
}

// data is the "data" of the lesson's trace entry; api is the activity api.
export function mount(container, data, api) {
  if (!container || typeof container.append !== 'function') {
    return noopView();
  }
  const game = isObject(data) ? createTraceGame(data) : null;
  if (!game) {
    return noopView();
  }
  const document = documentFor(container);
  if (!document || typeof document.createElement !== 'function') {
    return noopView();
  }

  const instanceId = nextInstanceId;
  nextInstanceId += 1;

  let destroyed = false;
  let doneCalled = false;
  let drawingPointer = null;
  let surface = null;
  let surfaceBox = viewBoxFor(game.getActiveForm());
  let startDot = null;
  let ink = null;
  let wrongTimer = null;
  let currentPxPerUnit = null;
  let loupe = null;
  let loupeSvg = null;
  let loupeInk = null;
  let loupeMark = null;
  let demo = null;

  const root = document.createElement('div');
  root.className = ROOT_CLASS;
  root.dataset.activity = 'trace';
  root.setAttribute('role', 'group');

  const initialState = game.getState();
  if (initialState.picture) {
    root.append(
      picture(document, assetFrom(api, initialState.picture), PICTURE_CLASS),
    );
  }

  const controls = document.createElement('div');
  controls.className = CONTROLS_CLASS;

  const prompt =
    initialState.prompt &&
    typeof initialState.prompt.text === 'string' &&
    initialState.prompt.text.trim()
      ? initialState.prompt.text
      : null;
  if (prompt) {
    const speaker = document.createElement('button');
    speaker.type = 'button';
    speaker.className = SPEAKER_CLASS;
    speaker.setAttribute('aria-label', SPEAKER_LABEL);
    speaker.append(picture(document, assetFrom(api, SPEAKER_PICTURE)));
    speaker.addEventListener('click', () => {
      if (destroyed) {
        return;
      }
      speak(prompt);
    });
    controls.append(speaker);
  }

  const replay = document.createElement('button');
  replay.type = 'button';
  replay.className = REPLAY_CLASS;
  replay.setAttribute('aria-label', REPLAY_LABEL);
  replay.append(replayPicture(document));
  replay.addEventListener('click', () => {
    if (destroyed) {
      return;
    }
    startDemo();
  });
  controls.append(replay);
  root.append(controls);

  const formsBar = document.createElement('div');
  formsBar.className = FORMS_CLASS;
  const formButtons = new Map();
  const forms = game.getForms();
  for (const summary of forms) {
    const form = game.getForm(summary.index);
    const button = document.createElement('button');
    button.type = 'button';
    button.className = FORM_CLASS;
    button.dataset.formName = form.name;
    button.setAttribute('aria-label', form.name);
    button.append(
      renderGuide(document, form, {
        mini: true,
        prefix: `${instanceId}-${summary.index}`,
      }).svg,
    );
    button.addEventListener('click', () => {
      if (destroyed) {
        return;
      }
      if (game.selectForm(form.name)) {
        renderActiveForm();
        syncForms();
      }
    });
    formButtons.set(form.name, button);
    formsBar.append(button);
  }
  root.append(formsBar);

  const stage = document.createElement('div');
  stage.className = STAGE_CLASS;
  root.append(stage);

  container.append(root);

  function cancelSpeech() {
    try {
      if (api && typeof api.cancelSpeech === 'function') {
        api.cancelSpeech();
      }
    } catch {
    }
  }

  function speak(input) {
    if (destroyed) {
      return;
    }
    cancelSpeech();
    try {
      const result =
        api && typeof api.speak === 'function' ? api.speak(input) : null;
      if (result && typeof result.catch === 'function') {
        result.catch(() => {});
      }
    } catch {
    }
  }

  function finish() {
    if (doneCalled) {
      return;
    }
    doneCalled = true;
    if (api && typeof api.onDone === 'function') {
      try {
        api.onDone();
      } catch {
      }
    }
  }

  function prevent(event) {
    if (event && typeof event.preventDefault === 'function') {
      event.preventDefault();
    }
  }

  function pointerIdOf(event) {
    return event && Number.isFinite(event.pointerId) ? event.pointerId : 1;
  }

  function localPoint(event) {
    return surfacePoint(surface, surfaceBox, event);
  }

  function capture(pointerId) {
    try {
      if (surface && typeof surface.setPointerCapture === 'function') {
        surface.setPointerCapture(pointerId);
      }
    } catch {
    }
  }

  function release(pointerId) {
    try {
      if (surface && typeof surface.releasePointerCapture === 'function') {
        surface.releasePointerCapture(pointerId);
      }
    } catch {
    }
  }

  function removeLoupe() {
    if (loupe && typeof loupe.remove === 'function') {
      loupe.remove();
    } else if (loupe && loupe.parentNode) {
      loupe.parentNode.removeChild(loupe);
    }
    loupe = null;
    loupeSvg = null;
    loupeInk = null;
    loupeMark = null;
  }

  function updateLoupe(point, pxPerUnit) {
    if (!loupe || !loupeSvg || !point) {
      return;
    }
    const span = Math.max(1e-6, loupeSpanFor(pxPerUnit));
    const minX = point.x - span / 2;
    const minY = point.y - span / 2;
    loupeSvg.setAttribute('viewBox', `${minX} ${minY} ${span} ${span}`);
    if (loupeMark) {
      loupeMark.setAttribute('cx', String(point.x));
      loupeMark.setAttribute('cy', String(point.y));
      loupeMark.setAttribute(
        'r',
        String((span * 3) / LOUPE_CONTENT_SIZE),
      );
    }
  }

  function positionLoupe(event) {
    if (!loupe || !event) {
      return;
    }
    const { left, top } = placeTraceLoupe(
      { x: event.clientX, y: event.clientY },
      { width: TRACE_LOUPE_SIZE, height: TRACE_LOUPE_SIZE },
      viewportSize(document),
    );
    loupe.style.left = `${left}px`;
    loupe.style.top = `${top}px`;
  }

  function createLoupe(form, point, pxPerUnit, event) {
    removeLoupe();
    if (!form || !point) {
      return;
    }
    const element = document.createElement('div');
    element.className = LOUPE_CLASS;
    element.setAttribute('aria-hidden', 'true');
    const svg = createSvg(document, 'svg');
    svg.setAttribute('aria-hidden', 'true');
    for (const stroke of form.strokes) {
      const path = createSvg(document, 'path');
      path.setAttribute('class', GUIDE_CLASS);
      path.setAttribute('d', stroke);
      svg.append(path);
    }
    const dot = createSvg(document, 'circle');
    dot.setAttribute('class', START_CLASS);
    dot.setAttribute('cx', String(form.start.x));
    dot.setAttribute('cy', String(form.start.y));
    dot.setAttribute('r', '5');
    svg.append(dot);
    const polyline = createSvg(document, 'polyline');
    polyline.setAttribute('class', INK_CLASS);
    polyline.setAttribute('points', `${point.x},${point.y}`);
    svg.append(polyline);
    const mark = createSvg(document, 'circle');
    mark.setAttribute('class', LOUPE_MARK_CLASS);
    svg.append(mark);
    element.append(svg);
    root.append(element);
    loupe = element;
    loupeSvg = svg;
    loupeInk = polyline;
    loupeMark = mark;
    updateLoupe(point, pxPerUnit);
    positionLoupe(event);
  }

  function stopDrawing() {
    if (drawingPointer !== null) {
      release(drawingPointer);
    }
    drawingPointer = null;
    removeLoupe();
    if (surface) {
      surface.classList.remove('drawing');
    }
  }

  function clearInk() {
    if (ink && ink.element && typeof ink.element.remove === 'function') {
      ink.element.remove();
    }
    ink = null;
  }

  function startInk(point) {
    clearInk();
    if (!surface) {
      return;
    }
    const polyline = createSvg(document, 'polyline');
    polyline.setAttribute('class', INK_CLASS);
    polyline.setAttribute('points', `${point.x},${point.y}`);
    surface.append(polyline);
    ink = { element: polyline, points: [{ x: point.x, y: point.y }] };
    if (loupeInk) {
      loupeInk.setAttribute('points', `${point.x},${point.y}`);
    }
  }

  function appendInk(point) {
    if (!ink) {
      return;
    }
    ink.points.push({ x: point.x, y: point.y });
    const value = ink.points
      .map((entry) => `${entry.x},${entry.y}`)
      .join(' ');
    ink.element.setAttribute('points', value);
    if (loupeInk) {
      loupeInk.setAttribute('points', value);
    }
  }

  function demoNow() {
    const perf = globalThis.performance;
    return perf && typeof perf.now === 'function' ? perf.now() : Date.now();
  }

  function removeDemoNode(node) {
    if (!node) {
      return;
    }
    if (typeof node.remove === 'function') {
      node.remove();
    } else if (node.parentNode) {
      node.parentNode.removeChild(node);
    }
  }

  function cancelDemoClock(session) {
    if (!session) {
      return;
    }
    if (session.frameId !== null) {
      const cancel = globalThis.cancelAnimationFrame;
      if (typeof cancel === 'function') {
        try {
          cancel(session.frameId);
        } catch {
        }
      }
      session.frameId = null;
    }
    if (session.timerId !== null) {
      clearTimeout(session.timerId);
      session.timerId = null;
    }
    if (session.cleanupTimer !== null) {
      clearTimeout(session.cleanupTimer);
      session.cleanupTimer = null;
    }
  }

  function removeDemoParts(session) {
    if (!session) {
      return;
    }
    if (session.marker) {
      removeDemoNode(session.marker);
      session.marker = null;
    }
    for (const line of session.inks) {
      removeDemoNode(line);
    }
    session.inks = [];
  }

  function stopDemo() {
    if (!demo) {
      return;
    }
    const session = demo;
    demo = null;
    cancelDemoClock(session);
    removeDemoParts(session);
  }

  function prefersReducedMotion() {
    const view = document && document.defaultView;
    const media =
      view && typeof view.matchMedia === 'function'
        ? view
        : typeof globalThis.matchMedia === 'function'
          ? globalThis
          : null;
    if (!media) {
      return false;
    }
    try {
      const query = media.matchMedia('(prefers-reduced-motion: reduce)');
      return Boolean(query && query.matches);
    } catch {
      return false;
    }
  }

  function putDemoInk(session, frame) {
    if (!frame) {
      return;
    }
    for (let index = 0; index < session.inks.length; index += 1) {
      const entry = frame.ink.find((item) => item.index === index);
      const value = entry
        ? entry.points.map((point) => `${point.x},${point.y}`).join(' ')
        : '';
      session.inks[index].setAttribute('points', value);
    }
  }

  function moveDemoMarker(session, point) {
    if (!session.marker || !point) {
      return;
    }
    session.marker.setAttribute('cx', String(point.x));
    session.marker.setAttribute('cy', String(point.y));
    const scale = cssPixelsPerUnit(surface);
    const radius =
      Number.isFinite(scale) && scale > 0
        ? TRACE_DEMO_MARKER_PX / 2 / scale
        : Math.max(surfaceBox.width, surfaceBox.height) * 0.03 || 6;
    session.marker.setAttribute('r', String(radius));
  }

  function fadeDemoAway(session) {
    if (!session || session !== demo) {
      return;
    }
    for (const line of session.inks) {
      if (line.classList && typeof line.classList.add === 'function') {
        line.classList.add(DEMO_FADING_CLASS);
      }
    }
    session.cleanupTimer = setTimeout(() => {
      session.cleanupTimer = null;
      if (session === demo) {
        demo = null;
      }
      removeDemoParts(session);
    }, TRACE_DEMO_FADE_MS);
  }

  function finishDemo(session) {
    if (!session || session !== demo || session.finished) {
      return;
    }
    session.finished = true;
    if (session.marker) {
      removeDemoNode(session.marker);
      session.marker = null;
    }
    putDemoInk(session, traceDemoAt(session.strokes, Number.POSITIVE_INFINITY));
    fadeDemoAway(session);
  }

  function scheduleDemoFrame(session) {
    if (!session || session !== demo || session.finished) {
      return;
    }
    const request = globalThis.requestAnimationFrame;
    if (typeof request === 'function') {
      try {
        session.frameId = request(() => {
          session.frameId = null;
          runDemoFrame(session);
        });
        return;
      } catch {
      }
    }
    session.timerId = setTimeout(() => {
      session.timerId = null;
      runDemoFrame(session);
    }, DEMO_FRAME_MS);
  }

  function runDemoFrame(session) {
    if (!session || session !== demo || session.finished || destroyed) {
      return;
    }
    const elapsed = demoNow() - session.startedAt;
    const frame = traceDemoAt(session.strokes, elapsed);
    if (frame.done) {
      finishDemo(session);
      return;
    }
    putDemoInk(session, frame);
    moveDemoMarker(session, frame.point);
    scheduleDemoFrame(session);
  }

  function startDemo() {
    stopDemo();
    if (destroyed || !surface) {
      return;
    }
    const form = game.getActiveForm();
    if (!form) {
      return;
    }
    const inks = [];
    for (let index = 0; index < form.strokes.length; index += 1) {
      const line = createSvg(document, 'polyline');
      line.setAttribute('class', DEMO_INK_CLASS);
      line.setAttribute('points', '');
      surface.append(line);
      inks.push(line);
    }
    const session = {
      strokes: form.strokes,
      inks,
      marker: null,
      frameId: null,
      timerId: null,
      cleanupTimer: null,
      startedAt: demoNow(),
      finished: false,
    };
    demo = session;
    if (prefersReducedMotion()) {
      putDemoInk(
        session,
        traceDemoAt(session.strokes, Number.POSITIVE_INFINITY),
      );
      session.cleanupTimer = setTimeout(() => {
        session.cleanupTimer = null;
        fadeDemoAway(session);
      }, TRACE_DEMO_REDUCED_HOLD_MS);
      return;
    }
    const marker = createSvg(document, 'circle');
    marker.setAttribute('class', DEMO_CLASS);
    marker.setAttribute('cx', String(form.start.x));
    marker.setAttribute('cy', String(form.start.y));
    marker.setAttribute('r', '0');
    surface.append(marker);
    session.marker = marker;
    runDemoFrame(session);
  }

  function setStartHint(show) {
    if (startDot && typeof startDot.classList.toggle === 'function') {
      startDot.classList.toggle(START_HINT_CLASS, Boolean(show));
    }
  }

  function setStartPulse(show) {
    if (startDot && typeof startDot.classList.toggle === 'function') {
      startDot.classList.toggle(START_PULSE_CLASS, Boolean(show));
    }
  }

  function setGuideTint(show) {
    if (!root || typeof root.querySelectorAll !== 'function') {
      return;
    }
    // Tint every letter outline, including the small form previews, so the
    // first .activity-trace-guide in the page always shows the gentle colour.
    for (const guide of root.querySelectorAll(`.${GUIDE_CLASS}`)) {
      if (guide.classList && typeof guide.classList.toggle === 'function') {
        guide.classList.toggle(GUIDE_TINT_CLASS, Boolean(show));
      }
    }
  }

  function clearWrongTimer() {
    if (wrongTimer !== null) {
      clearTimeout(wrongTimer);
      wrongTimer = null;
    }
  }

  function clearWrongState() {
    clearWrongTimer();
    setStartPulse(false);
    setGuideTint(false);
    delete root.dataset.feedback;
    if (surface) {
      surface.classList.remove('wrong');
    }
  }

  function scheduleWrongClear() {
    clearWrongTimer();
    wrongTimer = setTimeout(() => {
      wrongTimer = null;
      clearInk();
      setStartPulse(false);
      setGuideTint(false);
      delete root.dataset.feedback;
      if (surface) {
        surface.classList.remove('wrong');
      }
    }, WRONG_STATE_MS);
  }

  function handleResult(result) {
    if (!result) {
      clearInk();
      return;
    }
    if (result.status === 'wrong') {
      root.dataset.feedback = 'wrong';
      if (surface) {
        surface.classList.add('wrong');
      }
      setStartPulse(true);
      setGuideTint(true);
      if (Array.isArray(result.reasons) && result.reasons.includes('start-too-far')) {
        setStartHint(true);
      }
      speak(TRACE_WRONG_FEEDBACK);
      scheduleWrongClear();
      return;
    }
    if (result.status === 'form-complete') {
      clearWrongState();
      clearInk();
      setStartHint(false);
      speak(TRACE_PRAISE);
      renderActiveForm();
      syncForms();
      return;
    }
    if (result.status === 'complete') {
      stopDemo();
      clearWrongState();
      clearInk();
      setStartHint(false);
      root.dataset.done = 'true';
      speak(TRACE_PRAISE);
      syncForms();
      finish();
      return;
    }
    clearInk();
  }

  function onPointerDown(event) {
    if (destroyed || game.getState().status !== 'active') {
      return;
    }
    if (event && event.isPrimary === false) {
      return;
    }
    if (
      event &&
      event.pointerType === 'mouse' &&
      Number.isFinite(event.button) &&
      event.button !== 0
    ) {
      return;
    }
    stopDemo();
    prevent(event);
    const pointerId = pointerIdOf(event);
    if (drawingPointer !== null && drawingPointer !== pointerId) {
      return;
    }
    const point = localPoint(event);
    if (!point) {
      return;
    }
    const pxPerUnit = cssPixelsPerUnit(surface);
    currentPxPerUnit = pxPerUnit;
    clearWrongState();
    clearInk();
    const form = game.getActiveForm();
    const startTolerance = resolveTraceTolerances({ pxPerUnit }).start;
    setStartHint(
      Boolean(form && pointDistance(point, form.start) > startTolerance),
    );
    if (game.start(point, { pointerId, pxPerUnit })) {
      drawingPointer = pointerId;
      if (showsLoupe(event)) {
        createLoupe(form, point, pxPerUnit, event);
      }
      startInk(point);
      capture(pointerId);
      surface.classList.add('drawing');
    }
  }

  function onPointerMove(event) {
    if (destroyed || drawingPointer === null) {
      return;
    }
    const pointerId = pointerIdOf(event);
    if (pointerId !== drawingPointer) {
      return;
    }
    prevent(event);
    // A busy device merges several finger moves into one pointermove and
    // keeps every point in getCoalescedEvents(); use them all, in order.
    const moves = coalescedMoves(event) || [event];
    for (const entry of moves) {
      const point = localPoint(entry);
      if (!point) {
        continue;
      }
      appendInk(point);
      game.move(point, { pointerId });
      if (loupe) {
        updateLoupe(point, currentPxPerUnit);
        positionLoupe(entry);
      }
    }
  }

  function onPointerUp(event) {
    if (destroyed || drawingPointer === null) {
      return;
    }
    const pointerId = pointerIdOf(event);
    if (pointerId !== drawingPointer) {
      return;
    }
    prevent(event);
    const result = game.end({
      pointerId,
      pxPerUnit: currentPxPerUnit,
    });
    stopDrawing();
    handleResult(result);
  }

  function onPointerCancel(event) {
    if (destroyed || drawingPointer === null) {
      return;
    }
    const pointerId = pointerIdOf(event);
    if (pointerId !== drawingPointer) {
      return;
    }
    prevent(event);
    game.cancel({ pointerId });
    stopDrawing();
    clearInk();
    setStartHint(false);
    setStartPulse(false);
    setGuideTint(false);
  }

  function syncForms() {
    const state = game.getState();
    for (const summary of state.forms) {
      const button = formButtons.get(summary.name);
      if (!button) {
        continue;
      }
      button.classList.toggle('active', summary.active);
      button.classList.toggle('completed', summary.completed);
    }
  }

  function renderActiveForm() {
    const form = game.getActiveForm();
    if (!form) {
      return;
    }
    const { svg, box, dot } = renderGuide(document, form, {
      prefix: `${instanceId}-${form.index}`,
    });
    ink = null;
    startDot = dot;
    svg.classList.add(SURFACE_CLASS);
    svg.dataset.formName = form.name;
    svg.setAttribute('aria-label', 'تتبع الحرف');
    svg.addEventListener('pointerdown', onPointerDown);
    svg.addEventListener('pointermove', onPointerMove);
    svg.addEventListener('pointerup', onPointerUp);
    svg.addEventListener('pointercancel', onPointerCancel);
    svg.addEventListener('pointerleave', onPointerCancel);
    svg.addEventListener('lostpointercapture', onPointerCancel);
    surface = svg;
    surfaceBox = box;
    stage.replaceChildren(svg);
    syncForms();
    startDemo();
  }

  renderActiveForm();

  function destroy() {
    if (destroyed) {
      return;
    }
    destroyed = true;
    stopDemo();
    clearWrongTimer();
    clearInk();
    stopDrawing();
    removeLoupe();
    game.destroy();
    if (!doneCalled) {
      cancelSpeech();
    }
    if (typeof root.remove === 'function') {
      root.remove();
    } else if (root.parentNode) {
      root.parentNode.removeChild(root);
    }
  }

  return { destroy };
}
