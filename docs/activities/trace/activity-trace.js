import {
  TRACE_PRAISE,
  TRACE_WRONG_FEEDBACK,
  createTraceGame,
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
const WRONG_STATE_MS = 1000;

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
// are used: event.x/y are viewport pixels too, and offsetX/Y are CSS pixels.
export function surfacePoint(svg, box, event) {
  if (!event || !svg || !box) {
    return null;
  }
  const clientX = event.clientX;
  const clientY = event.clientY;
  if (!Number.isFinite(clientX) || !Number.isFinite(clientY)) {
    return null;
  }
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
    root.append(speaker);
  }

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

  function stopDrawing() {
    if (drawingPointer !== null) {
      release(drawingPointer);
    }
    drawingPointer = null;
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
  }

  function appendInk(point) {
    if (!ink) {
      return;
    }
    ink.points.push({ x: point.x, y: point.y });
    ink.element.setAttribute(
      'points',
      ink.points.map((value) => `${value.x},${value.y}`).join(' '),
    );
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
  }

  renderActiveForm();

  function destroy() {
    if (destroyed) {
      return;
    }
    destroyed = true;
    clearWrongTimer();
    clearInk();
    stopDrawing();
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
