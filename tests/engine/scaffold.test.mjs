import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve, sep } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const docs = resolve(root, 'docs');

const readDocs = (relativePath) => readFileSync(resolve(docs, relativePath), 'utf8');

const html = readDocs('index.html');
const manifest = JSON.parse(readDocs('manifest.webmanifest'));
const css = readDocs('css/base.css');

const isAbsoluteReference = (value) => /^(?:[a-z][a-z0-9+.-]*:|\/\/|\/)/i.test(value.trim());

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

function pxDeclaration(block, property) {
  const pattern = new RegExp(`(?:^|;)\\s*${property}\\s*:\\s*([0-9.]+)px`, 'i');
  const match = block.match(pattern);
  assert.ok(match, `missing ${property} in px`);
  return Number(match[1]);
}

function assertLocalFile(reference, source) {
  assert.equal(typeof reference, 'string', `${source} must be a string`);
  const value = reference.trim();
  assert.ok(value.length > 0, `${source} must not be empty`);
  assert.ok(!isAbsoluteReference(value), `${source} must be relative, got: ${reference}`);
  const clean = value.split(/[?#]/, 1)[0];
  const file = resolve(docs, clean);
  assert.ok(file === docs || file.startsWith(docs + sep), `${source} escapes docs/: ${reference}`);
  assert.ok(existsSync(file), `${source} is missing: ${reference}`);
}

function htmlReferences(source) {
  const references = [];
  const attributePattern = /\b(?:href|src)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi;
  for (const match of source.matchAll(attributePattern)) {
    const value = (match[1] ?? match[2] ?? '').trim();
    if (!value || value.startsWith('#')) {
      continue;
    }
    if (/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(value)) {
      continue;
    }
    references.push(value);
  }
  return references;
}

test('index.html declares Arabic and RTL', () => {
  const htmlTag = html.match(/<html\b[^>]*>/i)?.[0] ?? '';
  assert.match(htmlTag, /\blang="ar"/i);
  assert.match(htmlTag, /\bdir="rtl"/i);
});

test('index.html has the required app shell and start screen', () => {
  assert.match(html, /<meta\b[^>]*\bname="viewport"/i);
  assert.match(html, /<main\b[^>]*\bid="app"/i);
  assert.match(html, /<title>\s*ألعب وأتعلم\s*<\/title>/);
  assert.match(html, /<h1[^>]*>\s*ألعب وأتعلم\s*<\/h1>/);
  assert.match(html, /<img\b[^>]*\bsrc="assets\/start\.svg"/i);
});

test('index.html references local files that all exist', () => {
  const references = htmlReferences(html);
  assert.ok(references.some((value) => value.endsWith('manifest.webmanifest')), 'manifest link is missing');
  assert.ok(references.some((value) => value.endsWith('base.css')), 'stylesheet link is missing');
  assert.ok(references.some((value) => value.endsWith('app.js')), 'app module is missing');
  assert.ok(references.some((value) => value.endsWith('.svg')), 'local SVG picture or favicon is missing');
  for (const reference of references) {
    assertLocalFile(reference, `index.html reference ${reference}`);
  }
});

test('manifest parses with Arabic RTL standalone settings', () => {
  assert.equal(typeof manifest, 'object');
  assert.equal(manifest.lang, 'ar');
  assert.equal(manifest.dir, 'rtl');
  assert.equal(manifest.display, 'standalone');
  assert.match(manifest.name, /ألعب وأتعلم/);
  assert.match(manifest.short_name, /ألعب وأتعلم/);
  assert.match(manifest.background_color, /^#[0-9a-f]{6}$/i);
  assert.match(manifest.theme_color, /^#[0-9a-f]{6}$/i);
});

test('manifest start_url and scope are relative', () => {
  for (const key of ['start_url', 'scope']) {
    assert.equal(typeof manifest[key], 'string', `${key} must be a string`);
    assert.ok(!isAbsoluteReference(manifest[key]), `${key} must be relative, got: ${manifest[key]}`);
  }
  assert.ok(!manifest.start_url.trim().startsWith('/'));
  assert.ok(!manifest.scope.trim().startsWith('/'));
});

test('manifest references local icon and start files that exist', () => {
  assert.ok(Array.isArray(manifest.icons) && manifest.icons.length > 0, 'manifest needs at least one icon');
  assertLocalFile(manifest.start_url, 'manifest start_url');
  for (const icon of manifest.icons) {
    assert.equal(icon.type, 'image/svg+xml');
    assertLocalFile(icon.src, `manifest icon ${icon.src}`);
  }
});

test('lesson data is valid local JSON', () => {
  const data = JSON.parse(readDocs('data/lessons.json'));
  assert.ok(Array.isArray(data.lessons));
});

test('docs use no outside URLs', () => {
  const allowed = new Set([
    'http://www.w3.org/2000/svg',
    'http://www.w3.org/1999/xlink',
    'http://www.w3.org/1999/xhtml',
  ]);
  const files = [
    'index.html',
    'manifest.webmanifest',
    'css/base.css',
    'engine/app.js',
    'engine/core.js',
    'assets/start.svg',
    'assets/favicon.svg',
    'assets/icon.svg',
    'data/lessons.json',
  ];
  for (const file of files) {
    const source = readDocs(file);
    const found = source.match(/(?:https?:)?\/\/[^\s"'<>)]+/gi) ?? [];
    const outside = found.filter((url) => !allowed.has(url.replace(/\/$/, '')));
    assert.deepEqual(outside, [], `${file} contains an outside URL`);
  }
});

test('interactive touch targets are at least 64px', () => {
  for (const selector of ['.start-button', '.touch-target']) {
    const block = cssRule(selector);
    assert.ok(pxDeclaration(block, 'min-width') >= 64, `${selector} min-width must be at least 64px`);
    assert.ok(pxDeclaration(block, 'min-height') >= 64, `${selector} min-height must be at least 64px`);
  }
});

test('layout prevents horizontal scrolling at tablet viewports', () => {
  assert.match(cssRule('body'), /overflow-x\s*:\s*hidden/i);
  assert.match(cssRule('.app-shell'), /width\s*:\s*100%/i);
  assert.match(cssRule('.start-button'), /max-width\s*:\s*100%/i);
  assert.match(cssRule('.start-picture'), /max-width\s*:\s*100%/i);
});

test('canary scaffold files are absent', () => {
  assert.equal(existsSync(resolve(docs, 'canary.txt')), false);
  assert.equal(existsSync(resolve(here, 'canary.test.mjs')), false);
});
