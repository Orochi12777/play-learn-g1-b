import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const docs = resolve(root, 'docs');

const WORDS = [
  'mawz',
  'miftaah',
  'qamar',
  'samaka',
  'jamal',
  'shams',
  'qalam',
  'fam',
  'maama',
  'kura',
  'bayt',
  'shajara',
  'warda',
];
const PATHS = WORDS.map((word) => `assets/words/${word}.svg`);
const MAX_BYTES = 8 * 1024;
const ALLOWED_ELEMENTS = new Set([
  'svg',
  'g',
  'path',
  'circle',
  'ellipse',
  'rect',
  'polygon',
  'line',
]);
const FORBIDDEN_ELEMENTS = [
  'script',
  'foreignObject',
  'image',
  'a',
  'style',
  'animate',
  'animateTransform',
  'animateMotion',
  'set',
  'text',
  'tspan',
];

const read = (relativePath) => readFileSync(resolve(docs, relativePath), 'utf8');
const sources = new Map(
  PATHS.map((relativePath) => [
    relativePath,
    existsSync(resolve(docs, relativePath)) ? read(relativePath) : '',
  ]),
);

function tagNames(source) {
  return [...source.matchAll(/<\s*\/?\s*([A-Za-z][\w:-]*)/g)].map((match) => match[1]);
}

test('every word picture exists and is a square svg', () => {
  for (const relativePath of PATHS) {
    const file = resolve(docs, relativePath);
    assert.ok(existsSync(file), `${relativePath} is missing`);
    const bytes = statSync(file).size;
    assert.ok(bytes <= MAX_BYTES, `${relativePath} is ${bytes} bytes, over the ${MAX_BYTES} byte limit`);
    const source = sources.get(relativePath);
    assert.ok(source.startsWith('<svg'), `${relativePath} does not start with <svg`);
    const rootTag = source.match(/^<svg\b[^>]*>/)?.[0] ?? '';
    assert.match(
      rootTag,
      /^<svg\s+xmlns="http:\/\/www\.w3\.org\/2000\/svg"\s+viewBox="0 0 400 400"\s*>$/,
      `${relativePath} must have only xmlns and a square 0 0 400 400 viewBox, with no width or height`,
    );
  }
});

test('no word picture can run code or load anything', () => {
  for (const relativePath of PATHS) {
    const source = sources.get(relativePath);
    for (const element of FORBIDDEN_ELEMENTS) {
      assert.doesNotMatch(
        source,
        new RegExp(`<\\s*${element}\\b`, 'i'),
        `${relativePath} contains a forbidden <${element}> element`,
      );
    }
    for (const name of tagNames(source)) {
      assert.ok(ALLOWED_ELEMENTS.has(name), `${relativePath} uses a disallowed <${name}> element`);
    }
    assert.doesNotMatch(source, /\son[a-z]+\s*=/i, `${relativePath} contains an event handler attribute`);
    assert.doesNotMatch(source, /\bhref\s*=/i, `${relativePath} contains a href or xlink:href`);
    assert.doesNotMatch(source, /data:/i, `${relativePath} contains a data: URL`);
    const withoutSvgNamespace = source.split('http://www.w3.org/2000/svg').join('');
    assert.doesNotMatch(withoutSvgNamespace, /https?:/i, `${relativePath} contains an outside URL`);
    const ids = new Set([...source.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]));
    for (const match of source.matchAll(/url\s*\(\s*([^)]*?)\s*\)/gi)) {
      const reference = match[1];
      assert.match(reference, /^#[A-Za-z_][\w:.-]*$/, `${relativePath} contains a non-local url(${reference})`);
      assert.ok(ids.has(reference.slice(1)), `${relativePath} references an id from another file: ${reference}`);
    }
    for (const tag of source.match(/<rect\b[^>]*>/gi) ?? []) {
      const x = Number(tag.match(/\bx="(-?[\d.]+)"/)?.[1] ?? 0);
      const y = Number(tag.match(/\by="(-?[\d.]+)"/)?.[1] ?? 0);
      const width = Number(tag.match(/\bwidth="([\d.]+)"/)?.[1] ?? 0);
      const height = Number(tag.match(/\bheight="([\d.]+)"/)?.[1] ?? 0);
      assert.ok(
        !(x <= 0 && y <= 0 && width >= 400 && height >= 400),
        `${relativePath} contains a rectangle that covers the whole canvas`,
      );
    }
    for (const tag of source.match(/<circle\b[^>]*>/gi) ?? []) {
      const radius = Number(tag.match(/\br="([\d.]+)"/)?.[1] ?? 0);
      assert.ok(radius < 200, `${relativePath} contains a circle that covers the whole canvas`);
    }
    for (const tag of source.match(/<ellipse\b[^>]*>/gi) ?? []) {
      const rx = Number(tag.match(/\brx="([\d.]+)"/)?.[1] ?? 0);
      const ry = Number(tag.match(/\bry="([\d.]+)"/)?.[1] ?? 0);
      assert.ok(
        !(rx >= 200 && ry >= 200),
        `${relativePath} contains an ellipse that covers the whole canvas`,
      );
    }
  }
});

test('no word picture contains text', () => {
  for (const relativePath of PATHS) {
    const source = sources.get(relativePath);
    for (const element of ['text', 'tspan']) {
      assert.doesNotMatch(
        source,
        new RegExp(`<\\s*${element}\\b`, 'i'),
        `${relativePath} contains a <${element}> element`,
      );
    }
    const content = source
      .replace(/<!--[\s\S]*?-->/g, '')
      .replace(/<[^>]*>/g, '');
    assert.doesNotMatch(content, /\p{L}/u, `${relativePath} contains a letter in its element content`);
  }
});

test('every word picture is in the offline list', () => {
  const swSource = read('sw.js');
  const block = swSource.match(/const PRECACHE = Object\.freeze\(\[([\s\S]*?)\]\);/);
  assert.ok(block, 'docs/sw.js has no PRECACHE list');
  const entries = [...block[1].matchAll(/'([^']+)'/g)].map((match) => match[1]);
  for (const relativePath of PATHS) {
    assert.ok(entries.includes(relativePath), `${relativePath} is missing from PRECACHE`);
  }
});

