import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve, sep } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const docs = resolve(root, 'docs');

const readDocs = (relativePath) => readFileSync(resolve(docs, relativePath), 'utf8');
const lessonsData = JSON.parse(readDocs('data/lessons.json'));
const appSource = readDocs('engine/app.js');
const html = readDocs('index.html');
const css = readDocs('css/base.css');

function cssRule(selector) {
  const blocks = [];
  for (const match of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selectors = match[1].split(',').map((value) => value.trim());
    if (selectors.includes(selector)) {
      blocks.push(match[2]);
    }
  }
  assert.ok(blocks.length > 0, `missing CSS rule for ${selector}`);
  return blocks.join('\n');
}

function localFile(reference) {
  const clean = reference.split(/[?#]/, 1)[0];
  const file = resolve(docs, clean);
  assert.ok(file === docs || file.startsWith(docs + sep), `escapes docs/: ${reference}`);
  return file;
}

function minValues(block, property) {
  const match = block.match(new RegExp(`${property}\\s*:\\s*min\\(([^)]*)\\)`, 'i'));
  assert.ok(match, `missing min() ${property}`);
  return match[1].split(',').map((value) => Number.parseFloat(value));
}

test('lesson list is the 18 letters of the three units in the book order', () => {
  assert.equal(lessonsData.version, 1);
  assert.deepEqual(
    lessonsData.lessons.map((lesson) => lesson.id),
    [
      'u1-meem', 'u1-baa', 'u1-laam', 'u1-daal', 'u1-noon', 'u1-raa',
      'u2-saad', 'u2-faa', 'u2-seen', 'u2-qaaf', 'u2-taa', 'u2-haa',
      'u3-alif', 'u3-ttaa', 'u3-zaay', 'u3-waaw', 'u3-jeem', 'u3-sheen',
    ],
  );
  assert.deepEqual(
    lessonsData.lessons.map((lesson) => lesson.letter),
    ['م', 'ب', 'ل', 'د', 'ن', 'ر', 'ص', 'ف', 'س', 'ق', 'ت', 'ح', 'أ', 'ط', 'ز', 'و', 'ج', 'ش'],
  );
  for (const lesson of lessonsData.lessons) {
    assert.equal(lesson.subject, 'ar1');
  }
});

test('home data can hold several subjects and the app keys buttons by subject', () => {
  for (const lesson of lessonsData.lessons) {
    assert.match(lesson.subject, /^[a-z0-9]+(?:-[a-z0-9]+)*$/);
    assert.match(lesson.id, /^[a-z0-9]+(?:-[a-z0-9]+)*$/);
  }
  assert.match(appSource, /import\s+\{\s*lessonKey\s*\}\s+from\s+['"]\.\/lesson-key\.js['"]/);
  assert.match(appSource, /lessonKey\(lesson\.subject,\s*lesson\.id\)/);
  assert.match(appSource, /dataset\.lessonKey/);
  assert.doesNotMatch(appSource, /subject\s*===\s*['"]/);
});

test('every lesson speaks its sound with a fatha and never a letter name', () => {
  const names = ['ميم', 'باء', 'لام', 'دال', 'نون', 'راء'];
  for (const lesson of lessonsData.lessons) {
    assert.equal(lesson.sound, `${lesson.letter}\u064E`, lesson.id);
  }
  for (const name of names) {
    assert.ok(!JSON.stringify(lessonsData).includes(name), `letter name leaked: ${name}`);
    assert.ok(!appSource.includes(name), `letter name leaked into app: ${name}`);
  }
});

test('every lesson picture is a local file inside docs', () => {
  for (const lesson of lessonsData.lessons) {
    assert.equal(typeof lesson.picture, 'string');
    assert.ok(!/^(?:[a-z][a-z0-9+.-]*:|\/\/|\/)/i.test(lesson.picture), lesson.picture);
    assert.ok(existsSync(localFile(lesson.picture)), `missing picture: ${lesson.picture}`);
  }
});

test('home screen and placeholder lesson screen are present with picture buttons', () => {
  assert.match(html, /id="home-screen"/);
  assert.match(html, /id="next-lesson"/);
  assert.match(html, /id="completed-lessons"/);
  assert.match(html, /id="lesson-screen"/);
  assert.match(html, /id="lesson-picture"/);
  assert.match(html, /id="home-button"/);
  assert.match(html, /<img\b[^>]*\bsrc="assets\/home\.svg"/i);
  assert.ok(existsSync(localFile('assets/home.svg')));
});

test('app speaks only through audio.js and does not import rewards', () => {
  assert.match(appSource, /from\s+['"]\.\/audio\.js['"]/);
  assert.match(appSource, /audio\.speak\(/);
  assert.doesNotMatch(appSource, /new\s+Audio\b|speechSynthesis|SpeechSynthesisUtterance/);
  assert.doesNotMatch(appSource, /reward-ledger|starsEarned|spendStar|نجم|نجمة|نجوم/);
});

test('lesson buttons are at least 64px and the next picture is much larger', () => {
  assert.match(appSource, /className\s*=\s*`lesson-button \$\{variant\} touch-target`/);
  const touch = cssRule('.touch-target');
  assert.match(touch, /min-width\s*:\s*64px/i);
  assert.match(touch, /min-height\s*:\s*64px/i);

  const next = minValues(cssRule('.next-lesson-button img'), 'width');
  const completed = minValues(cssRule('.completed-lesson-button img'), 'width');
  assert.equal(next.length, completed.length);
  for (let index = 0; index < next.length; index += 1) {
    assert.ok(next[index] > completed[index], `next width ${next[index]} must exceed ${completed[index]}`);
  }
});
