import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ACCESSORIES,
  BACK_ACCESSORIES,
  DEFAULT_EXPRESSION,
  DEFAULT_OUTFIT,
  DEFAULT_POSE,
  EXPRESSIONS,
  OUTFITS,
  POSES,
  getCompanionLayers,
  resolveCompanionAppearance,
} from '../../docs/engine/companion-logic.js';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const docs = resolve(root, 'docs');
const items = JSON.parse(readFileSync(resolve(docs, 'data/items.json'), 'utf8'));
const OUTFIT_IDS = items.outfits.map((item) => item.id);
const ACCESSORY_IDS = items.accessories.map((item) => item.id);

function allOwned() {
  return [...OUTFIT_IDS, ...ACCESSORY_IDS];
}

test('the default companion is the default body with the smile head', () => {
  assert.deepEqual(getCompanionLayers({}, []), [
    'assets/character/idle/body-default.svg',
    'assets/character/idle/head-smile.svg',
  ]);
  assert.equal(DEFAULT_POSE, 'idle');
  assert.equal(DEFAULT_EXPRESSION, 'smile');
  assert.equal(DEFAULT_OUTFIT, 'default');
});

test('the known outfit and accessory lists match the released item data', () => {
  assert.deepEqual([...OUTFITS].filter((id) => id !== DEFAULT_OUTFIT), OUTFIT_IDS);
  assert.deepEqual([...ACCESSORIES], ACCESSORY_IDS);
  assert.deepEqual([...BACK_ACCESSORIES], ['red-cape', 'backpack']);
  assert.deepEqual([...POSES], ['idle', 'joy']);
  assert.deepEqual([...EXPRESSIONS], ['smile', 'focus', 'surprise', 'joy']);
});

test('an owned outfit and an owned accessory are stacked in bottom-to-top order', () => {
  const layers = getCompanionLayers(
    {
      pose: 'joy',
      expression: 'surprise',
      outfit: 'shirt-blue',
      accessory: 'glasses',
    },
    allOwned(),
  );

  assert.deepEqual(layers, [
    'assets/character/joy/body-shirt-blue.svg',
    'assets/character/joy/head-surprise.svg',
    'assets/character/joy/item-glasses.svg',
  ]);
});

test('red-cape and backpack add a back layer first and their front layer last', () => {
  for (const accessory of ['red-cape', 'backpack']) {
    for (const pose of POSES) {
      const layers = getCompanionLayers(
        { pose, expression: 'focus', outfit: 'thobe-white', accessory },
        allOwned(),
      );
      assert.deepEqual(layers, [
        `assets/character/${pose}/item-${accessory}-back.svg`,
        `assets/character/${pose}/body-thobe-white.svg`,
        `assets/character/${pose}/head-focus.svg`,
        `assets/character/${pose}/item-${accessory}.svg`,
      ]);
    }
  }
});

test('an accessory without back art has no back layer', () => {
  for (const accessory of ACCESSORY_IDS.filter((id) => !BACK_ACCESSORIES.includes(id))) {
    const layers = getCompanionLayers({ accessory }, allOwned());
    assert.equal(
      layers.some((url) => url.endsWith(`item-${accessory}-back.svg`)),
      false,
      `${accessory} must not add a back layer`,
    );
    assert.equal(layers.at(-1), `assets/character/idle/item-${accessory}.svg`);
  }
});

test('a locked outfit falls back to the default and never appears in the layers', () => {
  for (const outfit of OUTFIT_IDS) {
    const layers = getCompanionLayers({ outfit }, []);
    assert.ok(layers.includes('assets/character/idle/body-default.svg'));
    assert.equal(
      layers.some((url) => url.includes(`body-${outfit}.svg`)),
      false,
      `${outfit} is locked and must not be requested`,
    );
  }
});

test('a locked accessory is never requested, front or back', () => {
  for (const accessory of ACCESSORY_IDS) {
    const layers = getCompanionLayers({ accessory }, []);
    assert.equal(
      layers.some((url) => url.includes(`item-${accessory}`)),
      false,
      `${accessory} is locked and must not be requested`,
    );
    assert.deepEqual(layers, [
      'assets/character/idle/body-default.svg',
      'assets/character/idle/head-smile.svg',
    ]);
  }
});

test('unknown outfit, accessory, pose and expression all fall back to safe art', () => {
  const layers = getCompanionLayers(
    {
      pose: 'dancing',
      expression: 'angry',
      outfit: 'space-suit',
      accessory: 'jetpack',
    },
    allOwned(),
  );

  assert.deepEqual(layers, [
    'assets/character/idle/body-default.svg',
    'assets/character/idle/head-smile.svg',
  ]);
  assert.deepEqual(
    resolveCompanionAppearance(
      { pose: 'dancing', expression: 'angry', outfit: 'space-suit', accessory: 'jetpack' },
      allOwned(),
    ),
    {
      pose: 'idle',
      expression: 'smile',
      outfit: 'default',
      accessory: null,
    },
  );
});

test('default is always wearable even when the owned list is empty', () => {
  const layers = getCompanionLayers({ outfit: 'default', accessory: null }, []);
  assert.deepEqual(layers, [
    'assets/character/idle/body-default.svg',
    'assets/character/idle/head-smile.svg',
  ]);
});

test('owned items may be supplied as ledger objects instead of bare ids', () => {
  const owned = [
    { id: 'shirt-red', name: 'قميص أحمر', slot: 'outfit' },
    { id: 'backpack', name: 'حقيبة ظهر', slot: 'accessory' },
  ];
  const layers = getCompanionLayers(
    { outfit: 'shirt-red', accessory: 'backpack' },
    owned,
  );
  assert.deepEqual(layers, [
    'assets/character/idle/item-backpack-back.svg',
    'assets/character/idle/body-shirt-red.svg',
    'assets/character/idle/head-smile.svg',
    'assets/character/idle/item-backpack.svg',
  ]);
});

test('every URL the logic can return exists and is a clean 400x600 SVG', () => {
  const urls = new Set();
  for (const pose of POSES) {
    for (const expression of EXPRESSIONS) {
      for (const outfit of [null, ...OUTFITS, ...OUTFIT_IDS, 'unknown-shirt']) {
        for (const accessory of [null, ...ACCESSORIES, ...ACCESSORY_IDS, 'unknown-item']) {
          for (const url of getCompanionLayers(
            { pose, expression, outfit, accessory },
            allOwned(),
          )) {
            urls.add(url);
          }
        }
      }
    }
  }

  assert.equal(urls.size, 44, 'the logic should cover exactly the 44 shipped layers');
  for (const url of urls) {
    assert.match(url, /^assets\/character\/(?:idle|joy)\//);
    const file = resolve(docs, url);
    assert.ok(existsSync(file), `missing layer file: ${url}`);
    const svg = readFileSync(file, 'utf8');
    assert.ok(svg.startsWith('<svg'), `${url} must start with <svg`);
    assert.match(svg, /viewBox="0 0 400 600"/);
    assert.doesNotMatch(svg, /<script\b/i, `${url} contains a script`);
    assert.doesNotMatch(svg, /\son[a-z]+\s*=/i, `${url} contains an on* handler`);
    assert.doesNotMatch(svg, /<image\b/i, `${url} contains an image tag`);
    assert.doesNotMatch(
      svg,
      /\b(?:href|xlink:href)\s*=\s*["']?\s*(?:https?:|data:)/i,
      `${url} links to http or data`,
    );
  }
});

test('the companion modules are in PRECACHE', () => {
  const sw = readFileSync(resolve(docs, 'sw.js'), 'utf8');
  assert.match(sw, /'engine\/companion-logic\.js'/);
  assert.match(sw, /'engine\/companion\.js'/);
});
