// Every screen and activity sets class names from its JS; if a merge drops the matching CSS rules nothing else fails
// (the app still runs, unstyled). One named test per task: the class names that task's code sets must each appear as
// a selector in docs/css/*.css. A later task that adds a screen or activity adds its own test here, same name pattern.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const cssDir = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', 'docs', 'css');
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
  trace: ['activity-trace', 'activity-trace-controls', 'activity-trace-demo',
    'activity-trace-demo-ink', 'activity-trace-demo-replay', 'activity-trace-form',
    'activity-trace-forms', 'activity-trace-guide', 'activity-trace-loupe',
    'activity-trace-loupe-mark', 'activity-trace-picture', 'activity-trace-speaker',
    'activity-trace-stage', 'activity-trace-start-dot', 'activity-trace-surface'],
  'build-word': ['activity-build-word', 'activity-build-word-letter', 'activity-build-word-picture',
    'activity-build-word-slot', 'activity-build-word-slots', 'activity-build-word-speaker', 'activity-build-word-tile',
    'activity-build-word-tiles'],
  'vowels-madd': ['activity-vowels-madd', 'activity-vowels-madd-bar', 'activity-vowels-madd-bar-long',
    'activity-vowels-madd-bars', 'activity-vowels-madd-bar-short', 'activity-vowels-madd-choice',
    'activity-vowels-madd-picture'],
  'vowel marks': ['activity-vowels-madd-mark', 'activity-vowels-madd-marks', 'activity-vowels-madd-speaker',
    'activity-vowels-madd-syllable'],
  'order-pictures': ['activity-order-pictures', 'activity-order-pictures-slot',
    'activity-order-pictures-slot-picture', 'activity-order-pictures-slots',
    'activity-order-pictures-speaker', 'activity-order-pictures-tile',
    'activity-order-pictures-tile-picture', 'activity-order-pictures-tiles'],
  story: ['activity-story', 'activity-story-panel', 'activity-story-picture', 'activity-story-text',
    'activity-story-controls', 'activity-story-replay', 'activity-story-next'],
  chant: ['activity-chant', 'activity-chant-line', 'activity-chant-picture', 'activity-chant-text',
    'activity-chant-controls', 'activity-chant-again', 'activity-chant-next'],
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

test('css: trace feedback classes are styled', () => {
  assert.deepEqual(
    unstyled(['activity-trace-ink', 'activity-trace-start-hint']),
    [],
    'trace feedback class names with no rule in docs/css/*.css',
  );
  assert.match(css, /\[data-feedback=['"]wrong['"]\]/, 'the trace wrong state has no CSS rule');
});

test('css: the trace wrong state is gentle', () => {
  function redHex(value) {
    const digits = value.slice(1);
    let hex = digits;
    if (digits.length === 3 || digits.length === 4) {
      hex = digits
        .slice(0, 3)
        .split('')
        .map((digit) => digit + digit)
        .join('');
    } else {
      hex = digits.slice(0, 6);
    }
    const red = Number.parseInt(hex.slice(0, 2), 16);
    const green = Number.parseInt(hex.slice(2, 4), 16);
    const blue = Number.parseInt(hex.slice(4, 6), 16);
    if (![red, green, blue].every(Number.isFinite)) {
      return false;
    }
    const max = Math.max(red, green, blue);
    const min = Math.min(red, green, blue);
    if (max - min <= 10 || min >= 235) {
      return false;
    }
    let hue;
    if (max === red) {
      hue = ((green - blue) / (max - min)) % 6;
    } else if (max === green) {
      hue = (blue - red) / (max - min) + 2;
    } else {
      hue = (red - green) / (max - min) + 4;
    }
    hue *= 60;
    if (hue < 0) {
      hue += 360;
    }
    return hue >= 340 || hue <= 22;
  }

  const wrongRules = [];
  const rulePattern = /([^{}]*wrong[^{}]*)\{([^}]*)\}/g;
  let match;
  while ((match = rulePattern.exec(css)) !== null) {
    wrongRules.push({ selector: match[1], body: match[2] });
  }
  assert.ok(wrongRules.length > 0, 'the trace wrong state has no CSS rules');
  for (const rule of wrongRules) {
    assert.doesNotMatch(
      rule.body,
      /var\(--coral\)/,
      `the wrong state rule uses coral: ${rule.selector}`,
    );
    assert.doesNotMatch(
      rule.body,
      /\b(?:coral|red|pink)\b/i,
      `the wrong state rule names a red colour: ${rule.selector}`,
    );
    for (const literal of rule.body.match(/#[0-9a-fA-F]{3,8}\b/g) || []) {
      assert.equal(
        redHex(literal),
        false,
        `the wrong state rule uses a red colour ${literal}: ${rule.selector}`,
      );
    }
  }

  assert.match(
    css,
    /\.activity-trace-guide-tint\s*\{[^}]*stroke\s*:\s*var\(--violet\)/,
    'the letter outline tint rule is missing',
  );
  const pulse = css.match(/\.activity-trace-start-pulse[^{}]*\{([^}]*)\}/);
  assert.ok(pulse, 'the start dot pulse rule is missing');
  assert.match(pulse[1], /animation\s*:/, 'the start dot pulse has no animation');

  const reduceStart = css.indexOf('@media (prefers-reduced-motion: reduce)');
  assert.ok(reduceStart >= 0, 'the reduced-motion block is missing');
  const reduced = css.slice(reduceStart);
  for (const selector of [
    '.activity-trace-start-pulse',
    '.activity-trace-surface.wrong',
    ".activity-trace[data-feedback='wrong'] .activity-trace-surface",
    ".activity-trace[data-feedback='wrong'] .activity-trace-start-dot",
  ]) {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const reducedRule = reduced.match(
      new RegExp(`([^{}]*${escaped}[^{}]*)\\{([^}]*)\\}`),
    );
    assert.ok(
      reducedRule,
      `the reduced-motion block does not switch off ${selector}`,
    );
    assert.match(
      reducedRule[2],
      /animation\s*:\s*none/,
      `the reduced-motion block does not disable the animation on ${selector}`,
    );
  }
});

test('css: chant buttons are at least 64px', () => {
  const match = css.match(/\.activity-chant-again\s*,\s*\.activity-chant-next\s*\{([^}]*)\}/);
  assert.ok(match, 'the chant button rule is missing');
  for (const property of ['min-width', 'min-height']) {
    const found = match[1].match(new RegExp(`${property}\\s*:\\s*(\\d+)px`, 'i'));
    assert.ok(found, `the chant buttons have no ${property}`);
    assert.ok(
      Number(found[1]) >= 64,
      `the chant buttons ${property} must be at least 64px`,
    );
  }
});
