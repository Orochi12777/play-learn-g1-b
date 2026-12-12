import {
  PRAISE,
  WRONG_FEEDBACK,
  createStoryGame,
  createStoryQuestion,
} from './activity-story-logic.js';

const ROOT_CLASS = 'activity-story';
const PANEL_CLASS = 'activity-story-panel';
const PICTURE_CLASS = 'activity-story-picture';
const TEXT_CLASS = 'activity-story-text';
const CONTROLS_CLASS = 'activity-story-controls';
const REPLAY_CLASS = 'activity-story-replay touch-target';
const NEXT_CLASS = 'activity-story-next touch-target';
const QUESTION_ROOT_CLASS = 'activity-listen-pick';
const QUESTION_SPEAKER_CLASS = 'activity-listen-pick-speaker touch-target';
const QUESTION_CHOICES_CLASS = 'activity-listen-pick-choices';
const QUESTION_CHOICE_CLASS = 'activity-listen-pick-choice touch-target';
const SPEAKER_PICTURE = 'assets/speaker.svg';
const NEXT_PICTURE = 'assets/start.svg';
const REPLAY_LABEL = 'اسمع القصة مرة أخرى';
const NEXT_LABEL = 'التالي';
const QUESTION_LABEL = 'اختر صورة';
const QUESTION_SPEAKER_LABEL = 'اسمع السؤال مرة أخرى';

function noopView() {
  return { destroy() {} };
}

function documentFor(container) {
  if (container && container.ownerDocument) {
    return container.ownerDocument;
  }
  return globalThis.document || null;
}

function picture(document, src, className) {
  const image = document.createElement('img');
  image.src = src;
  image.alt = '';
  image.draggable = false;
  if (className) {
    image.className = className;
  }
  return image;
}

function assetPath(api, path) {
  return api && typeof api.asset === 'function' ? api.asset(path) : path;
}

function randomFrom(api) {
  return api && typeof api.random === 'function' ? () => api.random() : undefined;
}

function makeChildApi(parent, onDone) {
  let closed = false;
  const child = Object.freeze({
    speak(input) {
      if (closed || !parent || typeof parent.speak !== 'function') {
        return null;
      }
      return parent.speak(input);
    },
    cancelSpeech() {
      if (closed || !parent || typeof parent.cancelSpeech !== 'function') {
        return;
      }
      parent.cancelSpeech();
    },
    onDone() {
      if (closed) {
        return;
      }
      closed = true;
      if (typeof onDone === 'function') {
        onDone();
      }
    },
    random() {
      if (parent && typeof parent.random === 'function') {
        return parent.random();
      }
      return Math.random();
    },
    asset(path) {
      return assetPath(parent, path);
    },
    direction:
      parent && typeof parent.direction === 'string' && parent.direction
        ? parent.direction
        : 'rtl',
  });
  return {
    api: child,
    close() {
      closed = true;
    },
  };
}

export function mount(container, data, api) {
  if (!container || typeof container.append !== 'function') {
    return noopView();
  }
  const game = createStoryGame(data);
  if (!game) {
    return noopView();
  }
  const document = documentFor(container);
  if (!document || typeof document.createElement !== 'function') {
    return noopView();
  }
  const parentApi = api && typeof api === 'object' ? api : {};

  let destroyed = false;
  let finished = false;
  let phase = 'panel';
  let panelIndex = 0;
  let questionIndex = 0;
  let child = null;

  function speakThrough(target, text) {
    if (destroyed) {
      return;
    }
    try {
      if (target && typeof target.cancelSpeech === 'function') {
        target.cancelSpeech();
      }
    } catch {
    }
    try {
      const result =
        target && typeof target.speak === 'function' ? target.speak(text) : null;
      if (result && typeof result.catch === 'function') {
        result.catch(() => {});
      }
    } catch {
    }
  }

  function closeChild() {
    if (child) {
      try {
        child.close();
      } catch {
      }
      child = null;
    }
  }

  const root = document.createElement('div');
  root.className = ROOT_CLASS;
  root.dataset.activity = 'story';
  root.setAttribute('role', 'group');

  function speakPanel(text) {
    speakThrough(parentApi, text);
  }

  function speakAgain() {
    const panel = game.getPanels()[panelIndex];
    if (panel) {
      speakPanel(panel.text);
    }
  }

  function renderPanel() {
    const panel = game.getPanels()[panelIndex];
    if (!panel) {
      startQuestions();
      return;
    }
    root.replaceChildren();
    const panelElement = document.createElement('div');
    panelElement.className = PANEL_CLASS;
    panelElement.dataset.panelIndex = String(panelIndex);
    const image = picture(
      document,
      assetPath(parentApi, panel.picture),
      PICTURE_CLASS,
    );
    const text = document.createElement('p');
    text.className = TEXT_CLASS;
    text.dir = 'rtl';
    text.textContent = panel.text;
    panelElement.append(image, text);

    const controls = document.createElement('div');
    controls.className = CONTROLS_CLASS;
    const replay = document.createElement('button');
    replay.type = 'button';
    replay.className = REPLAY_CLASS;
    replay.setAttribute('aria-label', REPLAY_LABEL);
    replay.append(picture(document, SPEAKER_PICTURE));
    replay.addEventListener('click', () => {
      if (destroyed || phase !== 'panel') {
        return;
      }
      speakAgain();
    });
    const next = document.createElement('button');
    next.type = 'button';
    next.className = NEXT_CLASS;
    next.setAttribute('aria-label', NEXT_LABEL);
    next.append(picture(document, NEXT_PICTURE));
    next.addEventListener('click', () => {
      if (destroyed || phase !== 'panel') {
        return;
      }
      goNext();
    });
    controls.append(replay, next);
    root.append(panelElement, controls);
    speakPanel(panel.text);
  }

  function goNext() {
    if (panelIndex < game.getPanels().length - 1) {
      panelIndex += 1;
      renderPanel();
      return;
    }
    startQuestions();
  }

  function finishStory() {
    if (destroyed || finished) {
      return;
    }
    finished = true;
    phase = 'done';
    closeChild();
    root.dataset.done = 'true';
    speakPanel(PRAISE);
    try {
      if (typeof parentApi.onDone === 'function') {
        parentApi.onDone();
      }
    } catch {
    }
  }

  function nextQuestion() {
    if (destroyed || finished) {
      return;
    }
    questionIndex += 1;
    if (questionIndex < game.questionCount) {
      renderQuestion();
      return;
    }
    finishStory();
  }

  function renderQuestion() {
    closeChild();
    const question = game.getQuestion(questionIndex);
    if (!question) {
      finishStory();
      return;
    }
    const round = createStoryQuestion(question, { random: randomFrom(parentApi) });
    if (!round) {
      finishStory();
      return;
    }
    phase = 'questions';
    root.replaceChildren();

    const questionRoot = document.createElement('div');
    questionRoot.className = QUESTION_ROOT_CLASS;
    questionRoot.dataset.activity = 'listen-pick';
    questionRoot.setAttribute('role', 'group');

    let questionClosed = false;
    const localChild = makeChildApi(parentApi, () => {
      if (questionClosed) {
        return;
      }
      questionClosed = true;
      nextQuestion();
    });
    child = localChild;

    const speaker = document.createElement('button');
    speaker.type = 'button';
    speaker.className = QUESTION_SPEAKER_CLASS;
    speaker.setAttribute('aria-label', QUESTION_SPEAKER_LABEL);
    speaker.append(picture(document, SPEAKER_PICTURE));
    speaker.addEventListener('click', () => {
      if (destroyed || questionClosed || questionRoot.dataset.done === 'true') {
        return;
      }
      speakThrough(localChild.api, question.prompt.text);
    });

    const choices = document.createElement('div');
    choices.className = QUESTION_CHOICES_CLASS;
    const buttons = new Map();

    function choose(id) {
      if (destroyed || questionClosed || questionRoot.dataset.done === 'true') {
        return;
      }
      const result = round.choose(id);
      if (!result) {
        return;
      }
      if (result.status === 'correct') {
        questionRoot.dataset.done = 'true';
        for (const button of buttons.values()) {
          button.setAttribute('aria-disabled', 'true');
          button.classList.add('done');
        }
        localChild.api.onDone();
        return;
      }
      if (result.status === 'wrong') {
        questionRoot.dataset.feedback = 'wrong';
        speakThrough(localChild.api, WRONG_FEEDBACK);
      }
    }

    for (const choice of round.getChoices()) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = QUESTION_CHOICE_CLASS;
      button.dataset.choiceId = String(choice.id);
      button.setAttribute('aria-label', QUESTION_LABEL);
      button.append(picture(document, assetPath(parentApi, choice.picture)));
      button.addEventListener('click', () => choose(choice.id));
      buttons.set(choice.id, button);
      choices.append(button);
    }

    questionRoot.append(speaker, choices);
    root.append(questionRoot);
    speakThrough(localChild.api, question.prompt.text);
  }

  function startQuestions() {
    phase = 'questions';
    questionIndex = 0;
    renderQuestion();
  }

  container.append(root);
  renderPanel();

  function destroy() {
    if (destroyed) {
      return;
    }
    destroyed = true;
    closeChild();
    try {
      if (typeof parentApi.cancelSpeech === 'function') {
        parentApi.cancelSpeech();
      }
    } catch {
    }
    if (typeof root.remove === 'function') {
      root.remove();
    } else if (root.parentNode) {
      root.parentNode.removeChild(root);
    }
  }

  return { destroy };
}
