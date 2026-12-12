import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createFakeDom } from '../support/fake-dom.mjs';
import { mount } from '../../docs/activities/story/activity-story.js';
import {
  PRAISE,
  WRONG_FEEDBACK,
} from '../../docs/activities/story/activity-story-logic.js';
import { validatePrep } from '../../docs/engine/prep-data.js';

const here = dirname(fileURLToPath(import.meta.url));
const docs = resolve(here, '../..', 'docs');
const readDocs = (relativePath) => readFileSync(resolve(docs, relativePath), 'utf8');
const prep = JSON.parse(readDocs('data/prep.json'));
const fixture = JSON.parse(
  readFileSync(resolve(here, '../fixtures/prep-content-20f.json'), 'utf8'),
);
const fixtureStory = fixture.groups
  .find((group) => group.id === 'stories')
  .games.find((game) => game.id === 's1-red-ball');
const STORY = fixtureStory.activities[0].data;

function mountStory(data = STORY, { random = () => 0.5 } = {}) {
  const { document, container } = createFakeDom();
  const spoken = [];
  let done = 0;
  const api = {
    speak(input) {
      spoken.push(input);
      return Promise.resolve();
    },
    cancelSpeech() {},
    onDone() {
      done += 1;
    },
    random() {
      return random();
    },
    asset(path) {
      return path;
    },
    direction: 'rtl',
  };
  const view = mount(container, data, api);
  const root = container.querySelector('.activity-story');
  assert.ok(root, 'the story activity is not mounted');
  return { document, container, root, spoken, done: () => done, view };
}

function currentPanel(root) {
  return root.querySelector('.activity-story-panel');
}

function panelText(root) {
  return root.querySelector('.activity-story-text').textContent;
}

function panelPicture(root) {
  return root.querySelector('.activity-story-picture').src;
}

function questionRoot(root) {
  return root.querySelector('.activity-listen-pick');
}

function choiceFor(root, picture) {
  return root.querySelectorAll('.activity-listen-pick-choice').find((button) => {
    const image = button.querySelector('img');
    return image && image.src === picture;
  });
}

function answer(root, picture) {
  const button = choiceFor(root, picture);
  assert.ok(button, `no choice button for ${picture}`);
  button.click();
}

function rightPicture(question) {
  return question.choices.find((choice) => choice.correct).picture;
}

function advanceToQuestions(harness) {
  for (const panel of STORY.panels) {
    const button = harness.root.querySelector('.activity-story-next');
    assert.ok(button, 'the story next button is missing');
    assert.equal(panelText(harness.root), panel.text);
    button.click();
  }
  assert.equal(currentPanel(harness.root), null, 'a panel is still on screen');
  assert.ok(questionRoot(harness.root), 'the questions did not follow the last panel');
}

function stripPunctuation(text) {
  return String(text).trim().replace(/[.!?؟،,…]+$/u, '').trim();
}

function storyData() {
  return JSON.parse(JSON.stringify(STORY));
}

function storyPictures(data = STORY) {
  const pictures = new Set();
  for (const panel of data.panels) {
    pictures.add(panel.picture);
  }
  for (const question of data.questions) {
    for (const choice of question.choices) {
      pictures.add(choice.picture);
    }
  }
  return pictures;
}

function storyClips(data = STORY) {
  const clips = new Set();
  const add = (text) => {
    clips.add(text);
    const stripped = stripPunctuation(text);
    if (stripped) {
      clips.add(stripped);
    }
  };
  for (const panel of data.panels) {
    add(panel.text);
  }
  for (const question of data.questions) {
    add(question.prompt.text);
  }
  return clips;
}

function prepWithStory(data) {
  return {
    version: 1,
    groups: [
      { id: 'play', games: [] },
      {
        id: 'stories',
        games: [
          {
            id: 's1-red-ball',
            picture: 'assets/words/kura.svg',
            activities: [{ type: 'story', data }],
          },
        ],
      },
    ],
  };
}

test('story: panels come in order, each narrated, with a replay button', () => {
  const harness = mountStory();
  const panels = STORY.panels;

  assert.equal(harness.spoken.at(-1), panels[0].text, 'the first panel was not narrated');
  for (let index = 0; index < panels.length; index += 1) {
    assert.equal(
      harness.root.querySelectorAll('.activity-story-panel').length,
      1,
      'the story showed more than one panel at a time',
    );
    assert.equal(panelPicture(harness.root), panels[index].picture);
    assert.equal(panelText(harness.root), panels[index].text);
    assert.ok(
      harness.spoken.includes(panels[index].text),
      `panel ${index + 1} was not narrated`,
    );

    const replay = harness.root.querySelector('.activity-story-replay');
    assert.ok(replay, 'the replay button is missing');
    assert.ok(replay.classList.contains('touch-target'));
    const before = harness.spoken.length;
    replay.click();
    assert.equal(harness.spoken.length, before + 1, 'the replay button did not speak again');
    assert.equal(harness.spoken.at(-1), panels[index].text);

    const next = harness.root.querySelector('.activity-story-next');
    assert.ok(next, 'the story next button is missing');
    assert.ok(next.classList.contains('touch-target'));
    if (index < panels.length - 1) {
      next.click();
      assert.equal(harness.spoken.at(-1), panels[index + 1].text);
    }
  }

  assert.equal(panelText(harness.root), panels.at(-1).text, 'the story moved on by itself');
  harness.view.destroy();
});

test('story: the questions follow the last panel and the story ends after the last right answer', () => {
  const harness = mountStory();
  advanceToQuestions(harness);
  assert.equal(harness.root.dataset.done, undefined, 'the story ended before its questions');

  for (let index = 0; index < STORY.questions.length; index += 1) {
    const question = STORY.questions[index];
    const before = harness.spoken.length;
    answer(harness.root, rightPicture(question));
    if (index < STORY.questions.length - 1) {
      assert.equal(harness.root.dataset.done, undefined, 'the story ended before the last answer');
      assert.equal(harness.done(), 0, 'onDone was called before the last answer');
      assert.ok(questionRoot(harness.root), 'the next question did not come');
    } else {
      assert.ok(
        harness.spoken.slice(before).includes(PRAISE),
        'the story did not say «أحسنت!» after the last right answer',
      );
    }
  }

  assert.equal(harness.root.dataset.done, 'true', 'the story did not finish');
  assert.equal(harness.done(), 1, 'onDone was not called exactly once');
  assert.equal(questionRoot(harness.root).dataset.done, 'true');
  harness.view.destroy();
});

test('story: a wrong answer gives the gentle hint and never ends the story', () => {
  const harness = mountStory();
  advanceToQuestions(harness);

  const question = STORY.questions[0];
  const correct = rightPicture(question);
  const wrong = harness.root
    .querySelectorAll('.activity-listen-pick-choice')
    .find((button) => button.querySelector('img').src !== correct);
  assert.ok(wrong, 'there is no wrong choice to tap');
  wrong.click();

  const root = questionRoot(harness.root);
  assert.equal(root.dataset.feedback, 'wrong', 'the gentle hint is not shown');
  assert.equal(harness.root.dataset.done, undefined, 'a wrong answer ended the story');
  assert.equal(harness.done(), 0, 'a wrong answer called onDone');
  assert.ok(harness.spoken.includes(WRONG_FEEDBACK), 'the gentle hint was not spoken');
  assert.ok(questionRoot(harness.root), 'the question disappeared after a wrong answer');
  assert.equal(root.dataset.done, undefined, 'a wrong answer finished the question');

  answer(harness.root, correct);
  assert.equal(harness.root.dataset.done, undefined, 'the story ended after the first question');
  assert.equal(harness.done(), 0, 'the story ended after a retried first question');

  answer(harness.root, rightPicture(STORY.questions[1]));
  assert.equal(harness.root.dataset.done, undefined, 'the story ended before the last question');
  answer(harness.root, rightPicture(STORY.questions[2]));
  assert.equal(harness.root.dataset.done, 'true', 'the retried story did not finish');
  assert.equal(harness.done(), 1, 'onDone was not called exactly once');
  harness.view.destroy();
});

test('prep: the validator checks every story panel picture and clip', () => {
  const pictures = storyPictures();
  const clips = storyClips();
  const validate = (data) =>
    validatePrep(prepWithStory(data), {
      pictureExists: (path) => pictures.has(path),
      clipExists: (text) => clips.has(text),
    });

  const valid = validate(storyData());
  assert.equal(valid.ok, true, valid.errors.join('\n'));

  const missingPanelPicture = storyData();
  missingPanelPicture.panels[1].picture = 'assets/words/not-real.svg';
  assert.equal(validate(missingPanelPicture).ok, false, 'a missing panel picture was accepted');

  const missingPanelClip = storyData();
  missingPanelClip.panels[2].text = 'كَلِمَة';
  assert.equal(validate(missingPanelClip).ok, false, 'a panel with no clip was accepted');

  const missingChoicePicture = storyData();
  missingChoicePicture.questions[0].choices[0].picture = 'assets/words/not-real.svg';
  assert.equal(validate(missingChoicePicture).ok, false, 'a missing question picture was accepted');

  const missingQuestionClip = storyData();
  missingQuestionClip.questions[1].prompt.text = 'كَلِمَة';
  assert.equal(validate(missingQuestionClip).ok, false, 'a question with no clip was accepted');

  const wrongKind = storyData();
  wrongKind.questions[0].prompt.kind = 'word';
  assert.equal(validate(wrongKind).ok, false, 'a non-question prompt was accepted');

  const twoPanels = storyData();
  twoPanels.panels.splice(2);
  assert.equal(validate(twoPanels).ok, false, 'two panels were accepted');

  const fivePanels = storyData();
  fivePanels.panels.push(storyData().panels[0]);
  assert.equal(validate(fivePanels).ok, false, 'five panels were accepted');

  const twoQuestions = storyData();
  twoQuestions.questions.pop();
  assert.equal(validate(twoQuestions).ok, false, 'two questions were accepted');

  const fourQuestions = storyData();
  fourQuestions.questions.push(storyData().questions[0]);
  assert.equal(validate(fourQuestions).ok, false, 'four questions were accepted');

  const twoRight = storyData();
  twoRight.questions[0].choices[1].correct = true;
  assert.equal(validate(twoRight).ok, false, 'two right choices were accepted');

  const noRight = storyData();
  for (const choice of noRight.questions[2].choices) {
    choice.correct = false;
  }
  assert.equal(validate(noRight).ok, false, 'a question with no right choice was accepted');

  const manifest = JSON.parse(readDocs('audio/manifest.json'));
  const realClips = new Set(manifest.clips.map((clip) => clip.text));
  const pictureExists = (path) =>
    typeof path === 'string' &&
    !/^(?:[a-z][a-z0-9+.-]*:|\/\/|\/)/i.test(path) &&
    existsSync(resolve(docs, path));
  const real = validatePrep(prep, {
    pictureExists,
    clipExists: (text) => realClips.has(text),
  });
  assert.equal(real.ok, true, real.errors.join('\n'));

  const prepStory = prep.groups
    .find((group) => group.id === 'stories')
    .games.find((game) => game.id === 's1-red-ball');
  assert.deepEqual(prepStory, fixtureStory, 'prep.json does not hold the fixture story');
  assert.equal(prepStory.activities[0].data.panels.length, 4);
  assert.equal(prepStory.activities[0].data.questions.length, 3);
});
