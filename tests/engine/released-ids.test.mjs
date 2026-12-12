import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const docs = resolve(root, 'docs');

const read = (relativePath) => readFileSync(resolve(root, relativePath), 'utf8');
const fixture = JSON.parse(read('tests/fixtures/released-ids.json'));
const lessonsData = JSON.parse(read('docs/data/lessons.json'));
const itemsData = JSON.parse(read('docs/data/items.json'));

function lessonKeyOf(lesson) {
  return `${lesson.subject}/${lesson.id}`;
}

function currentLessonKeys() {
  return new Set(lessonsData.lessons.map(lessonKeyOf));
}

function currentItemIds() {
  const ids = new Set();
  const add = (list) => {
    if (!Array.isArray(list)) {
      return;
    }
    for (const item of list) {
      if (item && typeof item.id === 'string') {
        ids.add(item.id);
      }
    }
  };
  if (Array.isArray(itemsData)) {
    add(itemsData);
  } else if (itemsData && typeof itemsData === 'object') {
    for (const value of Object.values(itemsData)) {
      add(value);
    }
  }
  return ids;
}

test('no released lesson id or subject can disappear from docs/data', () => {
  assert.ok(Array.isArray(fixture.lessons), 'fixture needs a lessons list');
  assert.ok(fixture.lessons.length > 0, 'fixture needs at least one released lesson');
  const current = currentLessonKeys();
  for (const released of fixture.lessons) {
    assert.equal(typeof released.subject, 'string', 'released lesson needs a subject');
    assert.equal(typeof released.id, 'string', 'released lesson needs an id');
    const key = lessonKeyOf(released);
    assert.ok(current.has(key), `released lesson id disappeared from docs/data: ${key}`);
  }
});

test('no released item id can disappear from docs/data', () => {
  assert.ok(Array.isArray(fixture.items), 'fixture needs an items list');
  assert.ok(fixture.items.length > 0, 'fixture needs at least one released item');
  const current = currentItemIds();
  for (const id of fixture.items) {
    assert.equal(typeof id, 'string', 'released item id must be a string');
    assert.ok(current.has(id), `released item id disappeared from docs/data: ${id}`);
  }
});

test('the permanent-id rule is written at the top of both docs/data consumers', () => {
  const sources = [
    ['docs/engine/lesson-sequence.js', 'lesson', read('docs/engine/lesson-sequence.js')],
    ['docs/engine/reward-ledger.js', 'item', read('docs/engine/reward-ledger.js')],
  ];
  for (const [file, kind, source] of sources) {
    const top = source.split('\n').slice(0, 8).join('\n');
    assert.match(top, new RegExp(`Permanent ${kind} ids`, 'i'), `${file} is missing the rule`);
    assert.match(top, /Never rename or remove/i, `${file} must forbid rename/removal`);
    assert.match(top, /released-ids\.json/, `${file} must point at the fixture`);
  }
});
