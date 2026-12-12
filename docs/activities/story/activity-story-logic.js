export const STORY_PANEL_MIN = 3;
export const STORY_PANEL_MAX = 4;
export const STORY_QUESTION_COUNT = 3;
export const STORY_CHOICE_MIN = 3;
export const STORY_CHOICE_MAX = 4;
export const PRAISE = 'أحسنت!';
export const WRONG_FEEDBACK = 'حاول مرة أخرى';
export const HAPPY_PICTURE = 'assets/happy.svg';

function isObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function isNonEmptyString(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function normaliseChoices(choices) {
  if (
    !Array.isArray(choices) ||
    choices.length < STORY_CHOICE_MIN ||
    choices.length > STORY_CHOICE_MAX
  ) {
    return null;
  }
  const normalised = [];
  let correctCount = 0;
  for (let index = 0; index < choices.length; index += 1) {
    const choice = choices[index];
    if (!isObject(choice) || !isNonEmptyString(choice.picture)) {
      return null;
    }
    if (typeof choice.correct !== 'boolean') {
      return null;
    }
    if (choice.correct) {
      correctCount += 1;
    }
    normalised.push({
      id: index,
      picture: choice.picture,
      correct: choice.correct,
    });
  }
  return correctCount === 1 ? normalised : null;
}

function normaliseQuestion(question) {
  if (!isObject(question)) {
    return null;
  }
  const prompt = isObject(question.prompt) ? question.prompt : null;
  if (!prompt || prompt.kind !== 'question' || !isNonEmptyString(prompt.text)) {
    return null;
  }
  const choices = normaliseChoices(question.choices);
  if (!choices) {
    return null;
  }
  return {
    prompt: { kind: 'question', text: prompt.text },
    choices,
  };
}

export function createStoryGame(input) {
  const data = isObject(input) ? input : null;
  if (!data) {
    return null;
  }
  const panels = Array.isArray(data.panels) ? data.panels : null;
  if (
    !panels ||
    panels.length < STORY_PANEL_MIN ||
    panels.length > STORY_PANEL_MAX
  ) {
    return null;
  }
  const normalisedPanels = [];
  for (const panel of panels) {
    if (
      !isObject(panel) ||
      !isNonEmptyString(panel.picture) ||
      !isNonEmptyString(panel.text)
    ) {
      return null;
    }
    normalisedPanels.push({ picture: panel.picture, text: panel.text });
  }
  const questions = Array.isArray(data.questions) ? data.questions : null;
  if (!questions || questions.length !== STORY_QUESTION_COUNT) {
    return null;
  }
  const normalisedQuestions = [];
  for (const question of questions) {
    const normalised = normaliseQuestion(question);
    if (!normalised) {
      return null;
    }
    normalisedQuestions.push(normalised);
  }
  return {
    getPanels() {
      return normalisedPanels.map((panel) => ({ ...panel }));
    },
    getQuestion(index) {
      const question = normalisedQuestions[index];
      if (!question) {
        return null;
      }
      return {
        prompt: { ...question.prompt },
        choices: question.choices.map((choice) => ({ ...choice })),
      };
    },
    get questionCount() {
      return normalisedQuestions.length;
    },
  };
}

export function shuffleChoices(choices, random = Math.random) {
  const result = Array.isArray(choices) ? choices.slice() : [];
  const next = typeof random === 'function' ? random : Math.random;
  for (let index = result.length - 1; index > 0; index -= 1) {
    let value = 0;
    try {
      value = Number(next());
    } catch {
      value = 0;
    }
    if (!Number.isFinite(value) || value < 0) {
      value = 0;
    } else if (value >= 1) {
      value = 1 - Number.EPSILON;
    }
    const swapWith = Math.floor(value * (index + 1));
    const current = result[index];
    result[index] = result[swapWith];
    result[swapWith] = current;
  }
  return result;
}

export function createStoryQuestion(question, { random = Math.random } = {}) {
  const normalised = normaliseQuestion(question);
  if (!normalised) {
    return null;
  }
  const ordered = shuffleChoices(normalised.choices, random);
  let status = 'active';

  function getChoices() {
    return ordered.map((choice) => ({ id: choice.id, picture: choice.picture }));
  }

  function choose(id) {
    if (status === 'done') {
      return { status: 'ignored' };
    }
    const choice = ordered.find((entry) => entry.id === id);
    if (!choice) {
      return { status: 'ignored' };
    }
    if (choice.correct) {
      status = 'done';
      return { status: 'correct' };
    }
    return { status: 'wrong' };
  }

  return { getChoices, choose };
}
