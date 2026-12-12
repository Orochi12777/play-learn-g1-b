// The tablet owner must never see a screen scroll or a control cut off. Every
// screen owns exactly one viewport of height, with 100vh as the fallback for
// browsers that do not understand dynamic viewport units.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const cssDir = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', 'docs', 'css');
const css = readdirSync(cssDir)
  .filter((file) => file.endsWith('.css'))
  .map((file) => readFileSync(resolve(cssDir, file), 'utf8'))
  .join('\n')
  .replace(/\/\*[\s\S]*?\*\//g, '');

const rules = [];
for (const match of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
  rules.push({
    selectors: match[1].split(',').map((value) => value.trim()),
    body: match[2],
  });
}

test('css: every screen is one viewport high', () => {
  const screenBlocks = rules
    .filter((rule) => rule.selectors.includes('.screen'))
    .map((rule) => rule.body)
    .join('\n');
  assert.ok(screenBlocks, 'missing CSS rule for .screen');
  assert.match(screenBlocks, /(?:^|;)\s*height\s*:\s*100vh\s*(?:;|$)/i, '.screen must fall back to 100vh');
  assert.match(screenBlocks, /(?:^|;)\s*height\s*:\s*100dvh\s*(?:;|$)/i, '.screen must use 100dvh');

  const oversized = [];
  for (const rule of rules) {
    for (const declaration of rule.body.split(';')) {
      const match = declaration.match(/^\s*(height|min-height)\s*:\s*([0-9.]+)px\s*$/i);
      if (match && Number(match[2]) > 700) {
        oversized.push(`${rule.selectors.join(', ')} { ${match[1]}: ${match[2]}px }`);
      }
    }
  }
  assert.deepEqual(oversized, [], 'fixed height or min-height above 700px keeps a screen taller than the tablet');
});
