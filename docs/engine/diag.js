import { errorLog as defaultErrorLog } from './error-log.js';

const SPEECH_TEST_TEXT = 'مَرْحَبًا';

const ARABIC_3_LETTER = new Set([
  'ara',
  'arb',
  'arz',
  'ary',
  'arq',
  'ars',
  'apc',
  'acm',
  'afb',
  'aeb',
  'ajp',
  'apd',
  'ayl',
]);

function isArabicVoice(voice) {
  if (!voice || typeof voice.lang !== 'string') {
    return false;
  }
  const primary = voice.lang.trim().toLowerCase().split(/[-_]/)[0];
  return primary === 'ar' || ARABIC_3_LETTER.has(primary);
}

function activationNow() {
  try {
    const activation = globalThis.navigator && globalThis.navigator.userActivation;
    return Boolean(activation && activation.hasBeenActive === true);
  } catch {
    return false;
  }
}

function errorKind(event) {
  if (event && typeof event.error === 'string' && event.error) {
    return event.error;
  }
  return 'unknown';
}

function safeVoices(synth) {
  if (!synth || typeof synth.getVoices !== 'function') {
    return [];
  }
  try {
    const voices = synth.getVoices();
    return Array.isArray(voices) ? voices : [];
  } catch {
    return [];
  }
}

function listen(target, type, handler) {
  if (!target) {
    return;
  }
  try {
    if (typeof target.addEventListener === 'function') {
      target.addEventListener(type, handler);
    } else {
      target[`on${type}`] = handler;
    }
  } catch {
    // diagnostics must never break the app
  }
}

function addText(document, parent, tagName, text, id, className) {
  const element = document.createElement(tagName);
  if (id) {
    element.id = id;
  }
  if (className) {
    element.className = className;
  }
  element.textContent = text;
  parent.append(element);
  return element;
}

export function mountDiag({
  document: doc = globalThis.document,
  synth = globalThis.speechSynthesis,
  navigator: nav = globalThis.navigator,
  Utterance = globalThis.SpeechSynthesisUtterance,
  audio = null,
  updates = null,
  errorLog = defaultErrorLog,
} = {}) {
  if (!doc) {
    return null;
  }
  const existing = typeof doc.getElementById === 'function' ? doc.getElementById('diag') : null;
  if (existing) {
    return existing;
  }
  const host = doc.body || doc.documentElement;
  if (!host) {
    return null;
  }

  const root = doc.createElement('div');
  root.id = 'diag';
  root.className = 'diag';
  root.dir = 'ltr';
  root.setAttribute('dir', 'ltr');
  root.setAttribute('data-arabic-voice', 'no');
  root.dataset.arabicVoice = 'no';

  const head = doc.createElement('div');
  head.className = 'diag-head';
  addText(doc, head, 'h2', 'Diagnostics', 'diag-title', 'diag-title');
  const close = doc.createElement('button');
  close.type = 'button';
  close.id = 'diag-close';
  close.className = 'diag-close touch-target';
  close.setAttribute('aria-label', 'Close diagnostics');
  close.textContent = 'Close';
  close.addEventListener('click', () => {
    root.hidden = true;
  });
  head.append(close);
  root.append(head);

  const body = doc.createElement('div');
  body.className = 'diag-body';
  root.append(body);

  const ua = addText(doc, body, 'p', '', 'diag-ua', 'diag-line');
  const viewport = addText(doc, body, 'p', '', 'diag-viewport', 'diag-line');
  const support = addText(doc, body, 'p', '', 'diag-speech-support', 'diag-line');
  const versionLine = addText(doc, body, 'p', 'version: unknown', 'diag-version', 'diag-line');
  const waitingLine = addText(
    doc,
    body,
    'p',
    'new version waiting: no',
    'diag-update-waiting',
    'diag-line',
  );

  addText(doc, body, 'p', 'Voices:', 'diag-voices-label', 'diag-label');
  const voicesList = doc.createElement('ul');
  voicesList.id = 'diag-voices';
  voicesList.className = 'diag-voices';
  body.append(voicesList);

  const speakTest = doc.createElement('button');
  speakTest.type = 'button';
  speakTest.id = 'diag-speak-test';
  speakTest.className = 'diag-speak-test touch-target';
  speakTest.textContent = `Speak ${SPEECH_TEST_TEXT}`;
  body.append(speakTest);

  addText(doc, body, 'p', 'This utterance:', 'diag-speech-label', 'diag-label');
  const speechLog = doc.createElement('ol');
  speechLog.id = 'diag-speech-log';
  speechLog.className = 'diag-speech-log';
  body.append(speechLog);

  const speechErrors = addText(
    doc,
    body,
    'p',
    'speech errors: none',
    'diag-speech-errors',
    'diag-line',
  );
  const firstSpeech = addText(
    doc,
    body,
    'p',
    'first speech: not yet',
    'diag-first-speech',
    'diag-line',
  );

  addText(doc, body, 'p', 'Errors:', 'diag-errors-label', 'diag-label');
  const errorsLog = addText(doc, body, 'pre', 'errors: none', 'diag-errors', 'diag-errors');
  const errorButtons = doc.createElement('div');
  errorButtons.className = 'diag-error-actions';
  const copyLog = doc.createElement('button');
  copyLog.type = 'button';
  copyLog.id = 'diag-copy-log';
  copyLog.className = 'diag-copy-log touch-target';
  copyLog.textContent = 'Copy log';
  const clearLog = doc.createElement('button');
  clearLog.type = 'button';
  clearLog.id = 'diag-clear-log';
  clearLog.className = 'diag-clear-log touch-target';
  clearLog.textContent = 'Clear';
  errorButtons.append(copyLog, clearLog);
  body.append(errorButtons);
  const copyStatus = addText(doc, body, 'p', '', 'diag-copy-status', 'diag-line');

  addText(doc, body, 'p', 'Pointer pad:', 'diag-pad-label', 'diag-label');
  const pad = doc.createElement('div');
  pad.id = 'diag-pad';
  pad.className = 'diag-pad';
  pad.style.touchAction = 'none';
  if (typeof pad.style.setProperty === 'function') {
    pad.style.setProperty('touch-action', 'none');
  }
  const svg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('width', '100%');
  svg.setAttribute('height', '100%');
  svg.setAttribute('aria-hidden', 'true');
  const ink = doc.createElementNS('http://www.w3.org/2000/svg', 'polyline');
  ink.id = 'diag-ink';
  ink.setAttribute('fill', 'none');
  ink.setAttribute('stroke', '#15324b');
  ink.setAttribute('stroke-width', '6');
  ink.setAttribute('stroke-linecap', 'round');
  ink.setAttribute('stroke-linejoin', 'round');
  ink.setAttribute('points', '');
  svg.append(ink);
  pad.append(svg);
  body.append(pad);
  const pointerLog = addText(
    doc,
    body,
    'p',
    'none pointerdown 0 pointermove 0 pointerup 0 pointercancel 0',
    'diag-pointer-log',
    'diag-line',
  );

  let diagFirstSpeech = null;
  let unsubscribeReport = null;
  let unsubscribeUpdates = null;
  let unsubscribeErrors = null;
  const counts = {
    pointerdown: 0,
    pointermove: 0,
    pointerup: 0,
    pointercancel: 0,
  };
  let lastPointerType = 'none';
  let drawing = false;
  let activePointer = null;
  let points = [];

  function arabicVoice() {
    const voices = safeVoices(synth);
    return (
      voices.find((voice) => isArabicVoice(voice) && voice.localService === true) ||
      voices.find((voice) => isArabicVoice(voice)) ||
      null
    );
  }

  function renderVoices() {
    if (!voicesList) {
      return;
    }
    voicesList.replaceChildren();
    const voices = safeVoices(synth);
    for (const voice of voices) {
      const name = voice && voice.name ? voice.name : '(unnamed)';
      const lang = voice && voice.lang ? voice.lang : '(unknown)';
      const service = voice && voice.localService === true ? 'local' : 'remote';
      addText(doc, voicesList, 'li', `${name} — ${lang} (${service})`, null, 'diag-voice');
    }
    const hasArabic = Boolean(arabicVoice());
    root.setAttribute('data-arabic-voice', hasArabic ? 'yes' : 'no');
    root.dataset.arabicVoice = hasArabic ? 'yes' : 'no';
  }

  function renderReport() {
    const report =
      audio && typeof audio.getSpeechReport === 'function'
        ? audio.getSpeechReport()
        : { errors: [], firstSpeechAfterTap: null };
    const errors = Array.isArray(report.errors) ? report.errors : [];
    speechErrors.textContent =
      errors.length > 0 ? `speech errors: ${errors.join(', ')}` : 'speech errors: none';
    const first =
      report.firstSpeechAfterTap !== null ? report.firstSpeechAfterTap : diagFirstSpeech;
    firstSpeech.textContent =
      first === null
        ? 'first speech: not yet'
        : first
          ? 'first speech: after a tap'
          : 'first speech: not after a tap';
  }

  // The build RUNNING in this page (not the newest one in the cache) and whether a newer one waits.
  function renderUpdate() {
    let status = null;
    try {
      status = updates && typeof updates.getStatus === 'function' ? updates.getStatus() : null;
    } catch {
      status = null;
    }
    const running =
      status && typeof status.running === 'string' && status.running ? status.running : 'unknown';
    versionLine.textContent = `version: ${running}`;
    waitingLine.textContent = `new version waiting: ${status && status.waiting === true ? 'yes' : 'no'}`;
  }

  function storedLogText() {
    try {
      return errorLog && typeof errorLog.text === 'function' ? String(errorLog.text()) : '';
    } catch {
      return '';
    }
  }

  function renderErrors() {
    const text = storedLogText();
    errorsLog.textContent = text ? text : 'errors: none';
  }

  function copyLogToClipboard() {
    const text = storedLogText();
    let pending;
    try {
      const clipboard = nav && nav.clipboard;
      if (!clipboard || typeof clipboard.writeText !== 'function') {
        copyStatus.textContent = 'copy failed';
        return;
      }
      pending = clipboard.writeText(text);
    } catch {
      copyStatus.textContent = 'copy failed';
      return;
    }
    if (pending && typeof pending.then === 'function') {
      pending.then(
        () => {
          copyStatus.textContent = 'copied';
        },
        () => {
          copyStatus.textContent = 'copy failed';
        },
      );
    } else {
      copyStatus.textContent = 'copied';
    }
  }

  function clearStoredLog() {
    try {
      if (errorLog && typeof errorLog.clear === 'function') {
        errorLog.clear();
      }
    } catch {
      // clearing must never break the panel
    }
    copyStatus.textContent = '';
    renderErrors();
  }

  function appendSpeechEvent(text) {
    addText(doc, speechLog, 'li', text, null, 'diag-speech-event');
  }

  function runSpeakTest() {
    if (!synth || typeof synth.speak !== 'function' || typeof Utterance !== 'function') {
      appendSpeechEvent('error:unavailable');
      return;
    }
    if (diagFirstSpeech === null) {
      diagFirstSpeech = activationNow();
      renderReport();
    }
    let utterance;
    try {
      utterance = new Utterance(SPEECH_TEST_TEXT);
    } catch {
      appendSpeechEvent('error:unknown');
      return;
    }
    const voice = arabicVoice();
    try {
      utterance.lang = 'ar-SA';
      if (voice) {
        utterance.voice = voice;
      }
    } catch {
      // keep going: the utterance can still report its own failure
    }
    const logged = new Set();
    const logOnce = (type, text) => {
      if (logged.has(type)) {
        return;
      }
      logged.add(type);
      appendSpeechEvent(text);
    };
    const onStart = () => logOnce('start', 'start');
    const onEnd = () => logOnce('end', 'end');
    const onError = (event) => logOnce('error', `error:${errorKind(event)}`);
    try {
      utterance.onstart = onStart;
      utterance.onend = onEnd;
      utterance.onerror = onError;
      if (typeof utterance.addEventListener === 'function') {
        utterance.addEventListener('start', onStart);
        utterance.addEventListener('end', onEnd);
        utterance.addEventListener('error', onError);
      }
    } catch {
      // the utterance may have no usable event hooks at all
    }
    try {
      synth.speak(utterance);
    } catch {
      appendSpeechEvent('error:unknown');
    }
  }

  function padPoint(event) {
    let left = 0;
    let top = 0;
    try {
      if (typeof pad.getBoundingClientRect === 'function') {
        const rect = pad.getBoundingClientRect();
        left = Number(rect.left) || 0;
        top = Number(rect.top) || 0;
      }
    } catch {
      left = 0;
      top = 0;
    }
    return {
      x: (Number(event.clientX) || 0) - left,
      y: (Number(event.clientY) || 0) - top,
    };
  }

  function renderInk() {
    ink.setAttribute(
      'points',
      points.map((point) => `${point.x},${point.y}`).join(' '),
    );
  }

  function renderPointerLog() {
    pointerLog.textContent =
      `${lastPointerType} pointerdown ${counts.pointerdown}` +
      ` pointermove ${counts.pointermove}` +
      ` pointerup ${counts.pointerup}` +
      ` pointercancel ${counts.pointercancel}`;
  }

  function onPointerDown(event) {
    counts.pointerdown += 1;
    lastPointerType = event.pointerType || 'unknown';
    drawing = true;
    activePointer = event.pointerId;
    points = [padPoint(event)];
    renderInk();
    renderPointerLog();
  }

  function onPointerMove(event) {
    counts.pointermove += 1;
    lastPointerType = event.pointerType || lastPointerType;
    if (drawing && (activePointer === null || event.pointerId === activePointer)) {
      points.push(padPoint(event));
      renderInk();
    }
    renderPointerLog();
  }

  function endPointer(event) {
    if (event.type === 'pointerup') {
      counts.pointerup += 1;
    } else {
      counts.pointercancel += 1;
    }
    lastPointerType = event.pointerType || lastPointerType;
    if (drawing && (activePointer === null || event.pointerId === activePointer)) {
      if (event.type === 'pointerup') {
        points.push(padPoint(event));
        renderInk();
      }
      drawing = false;
      activePointer = null;
    }
    renderPointerLog();
  }

  ua.textContent = `user agent: ${nav && nav.userAgent ? nav.userAgent : 'unknown'}`;
  const width = Number(globalThis.innerWidth) || 0;
  const height = Number(globalThis.innerHeight) || 0;
  const dpr = Number(globalThis.devicePixelRatio) || 1;
  viewport.textContent = `viewport: ${width}x${height} devicePixelRatio ${dpr}`;
  support.textContent = synth ? 'speechSynthesis: yes' : 'speechSynthesis: no';

  renderVoices();
  renderReport();
  renderUpdate();
  renderPointerLog();
  renderErrors();

  speakTest.addEventListener('click', runSpeakTest);
  copyLog.addEventListener('click', copyLogToClipboard);
  clearLog.addEventListener('click', clearStoredLog);
  listen(pad, 'pointerdown', onPointerDown);
  listen(pad, 'pointermove', onPointerMove);
  listen(pad, 'pointerup', endPointer);
  listen(pad, 'pointercancel', endPointer);
  listen(synth, 'voiceschanged', renderVoices);
  if (audio && typeof audio.subscribeSpeechReport === 'function') {
    unsubscribeReport = audio.subscribeSpeechReport(renderReport);
  }
  if (updates && typeof updates.subscribe === 'function') {
    try {
      unsubscribeUpdates = updates.subscribe(renderUpdate);
    } catch {
      unsubscribeUpdates = null;
    }
  }
  if (errorLog && typeof errorLog.subscribe === 'function') {
    try {
      unsubscribeErrors = errorLog.subscribe(renderErrors);
    } catch {
      unsubscribeErrors = null;
    }
  }
  root.__diagCleanup = () => {
    if (unsubscribeReport) {
      unsubscribeReport();
      unsubscribeReport = null;
    }
    if (typeof unsubscribeUpdates === 'function') {
      unsubscribeUpdates();
      unsubscribeUpdates = null;
    }
    if (typeof unsubscribeErrors === 'function') {
      unsubscribeErrors();
      unsubscribeErrors = null;
    }
  };

  host.append(root);
  return root;
}
