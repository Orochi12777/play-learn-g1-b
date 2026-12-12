import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validatePrep } from '../../docs/engine/prep-data.js';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const docs = resolve(root, 'docs');
const readDocs = (relativePath) => readFileSync(resolve(docs, relativePath), 'utf8');
const readJson = (path) => JSON.parse(readFileSync(resolve(root, path), 'utf8'));

const prep = JSON.parse(readDocs('data/prep.json'));
const fixture = readJson('tests/fixtures/prep-content-20f.json');

function precacheEntries() {
  const source = readDocs('sw.js');
  const block = source.match(/const PRECACHE = Object\.freeze\(\[([\s\S]*?)\]\);/);
  assert.ok(block, 'docs/sw.js has no PRECACHE list');
  return new Set([...block[1].matchAll(/'([^']+)'/g)].map((match) => match[1]));
}

function normaliseText(text) {
  return String(text).trim().replace(/[.!?؟،,…]+$/u, '').trim();
}

function collectContent(data) {
  const pictures = new Set();
  const texts = new Set();
  const addPicture = (path) => {
    if (typeof path === 'string') {
      pictures.add(path);
    }
  };
  const addText = (text) => {
    if (typeof text === 'string') {
      texts.add(text);
    }
  };
  for (const group of data.groups) {
    for (const game of group.games) {
      addPicture(game.picture);
      for (const activity of game.activities) {
        const round = activity.data;
        if (activity.type === 'listen-pick') {
          addPicture(round.picture);
          if (round.prompt) {
            addText(round.prompt.text);
          }
          for (const choice of round.choices) {
            addPicture(choice.picture);
          }
        } else if (activity.type === 'order-pictures') {
          addText(round.prompt.text);
          for (const picture of round.pictures) {
            addPicture(picture);
          }
        } else if (activity.type === 'trace') {
          addPicture(round.picture);
          if (round.prompt) {
            addText(round.prompt.text);
          }
        } else if (activity.type === 'story') {
          for (const panel of round.panels) {
            addPicture(panel.picture);
            addText(panel.text);
          }
          for (const question of round.questions) {
            addText(question.prompt.text);
            for (const choice of question.choices) {
              addPicture(choice.picture);
            }
          }
        }
      }
    }
  }
  return { pictures, texts };
}

test('prep content: docs/data/prep.json is exactly tests/fixtures/prep-content-20f.json', () => {
  assert.deepEqual(
    prep,
    fixture,
    'docs/data/prep.json does not hold the owner-approved 20f content',
  );

  const playIds = prep.groups
    .find((group) => group.id === 'play')
    .games.map((game) => game.id);
  assert.deepEqual(playIds, [
    'g1-hear-pick',
    'g3-odd-one',
    'g4-match',
    'g5-order',
    'g6-trace',
    'g7-colours',
  ]);
  const storyIds = prep.groups
    .find((group) => group.id === 'stories')
    .games.map((game) => game.id);
  assert.deepEqual(storyIds, [
    's1-red-ball',
    's2-little-camel',
    's3-fish-home',
    's4-first-rain',
    's5-little-bee',
    's6-new-shoes',
  ]);
  assert.equal(
    JSON.stringify(prep).includes('g2'),
    false,
    'the sounds game G2 must not be in the prep content yet',
  );
});

test('prep content: every picture and clip in prep.json exists and is precached', () => {
  const precache = precacheEntries();
  const manifest = JSON.parse(readDocs('audio/manifest.json'));
  const clips = manifest.clips;
  const clipTexts = new Set(clips.map((clip) => clip.text));
  const { pictures, texts } = collectContent(prep);

  assert.ok(pictures.size > 0, 'no pictures were collected');
  for (const picture of pictures) {
    assert.match(
      picture,
      /^assets\//,
      `prep picture is not a local asset: ${picture}`,
    );
    assert.equal(existsSync(resolve(docs, picture)), true, `missing picture: ${picture}`);
    assert.equal(precache.has(picture), true, `picture is not precached: ${picture}`);
  }

  const missingTexts = [];
  for (const text of texts) {
    const hasText =
      clipTexts.has(text) || clipTexts.has(normaliseText(text));
    if (!hasText) {
      missingTexts.push(text);
    }
  }
  assert.deepEqual(missingTexts, [], 'some prep texts have no clip');
  assert.ok(texts.size > 0, 'no spoken texts were collected');

  for (const clip of clips) {
    if (!clip.file) {
      continue;
    }
    assert.match(clip.file, /^audio\//, `clip is not a local audio file: ${clip.file}`);
    assert.equal(existsSync(resolve(docs, clip.file)), true, `missing clip file: ${clip.file}`);
    assert.equal(precache.has(clip.file), true, `clip file is not precached: ${clip.file}`);
  }
});

test('prep content: the content passes the prep validator', () => {
  const manifest = JSON.parse(readDocs('audio/manifest.json'));
  const clipTexts = new Set(manifest.clips.map((clip) => clip.text));
  const pictureExists = (path) =>
    typeof path === 'string' &&
    !/^(?:[a-z][a-z0-9+.-]*:|\/\/|\/)/i.test(path) &&
    existsSync(resolve(docs, path));
  const clipExists = (text) =>
    clipTexts.has(text) || clipTexts.has(normaliseText(text));

  const result = validatePrep(prep, { pictureExists, clipExists });
  assert.equal(result.ok, true, result.errors.join('\n'));
});
