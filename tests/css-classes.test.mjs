// Every screen and activity sets class names from its JS; if a merge drops the matching CSS rules nothing else fails
// (the app still runs, unstyled). One named test per task: the class names that task's code sets must each appear as
// a selector in docs/css/*.css. A later task that adds a screen or activity adds its own test here, same name pattern.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const cssDir = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'docs', 'css');
const css = readdirSync(cssDir)
  .filter((f) => f.endsWith('.css'))
  .map((f) => readFileSync(resolve(cssDir, f), 'utf8'))
  .join('\n')
  .replace(/\/\*[\s\S]*?\*\//g, '');

function unstyled(names) {
  return names.filter((name) => !new RegExp(`\\.${name.replace(/[-]/g, '\\-')}(?![\\w-])`).test(css));
}

const TASKS = {
  'home and quiz screens': ['app-shell', 'screen', 'touch-target', 'home-button', 'gift-button', 'quiz-button',
    'start-button', 'quiz-choice', 'quiz-letter', 'quiz-order', 'quiz-question-picture', 'quiz-tile', 'quiz-word',
    'review-item', 'review-answer', 'review-answer-text', 'load-failure-button'],
  'listen-pick': ['activity-listen-pick', 'activity-listen-pick-choice', 'activity-listen-pick-choices',
    'activity-listen-pick-picture', 'activity-listen-pick-speaker'],
  trace: ['activity-trace', 'activity-trace-form', 'activity-trace-forms', 'activity-trace-guide',
    'activity-trace-picture', 'activity-trace-stage', 'activity-trace-start-dot', 'activity-trace-surface'],
  'build-word': ['activity-build-word', 'activity-build-word-letter', 'activity-build-word-picture',
    'activity-build-word-slot', 'activity-build-word-slots', 'activity-build-word-speaker', 'activity-build-word-tile',
    'activity-build-word-tiles'],
  'vowels-madd': ['activity-vowels-madd', 'activity-vowels-madd-bar', 'activity-vowels-madd-bar-long',
    'activity-vowels-madd-bars', 'activity-vowels-madd-bar-short', 'activity-vowels-madd-choice',
    'activity-vowels-madd-picture'],
  'lesson screen': ['lesson-activity', 'next-activity-button'],
  companion: ['companion-character', 'companion-layer'],
  'reward and companion screens': ['home-companion', 'reward-companion', 'reward-picture', 'reward-item',
    'reward-item-picture', 'reward-happy-picture', 'reward-star', 'reward-sticker'],
};

for (const [task, names] of Object.entries(TASKS)) {
  test(`css: ${task} classes are styled`, () => {
    assert.deepEqual(unstyled(names), [], `class names with no rule in docs/css/*.css`);
  });
}
