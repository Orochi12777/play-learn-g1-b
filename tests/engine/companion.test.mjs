import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mount } from '../../docs/engine/companion.js';
import { getCompanionLayers } from '../../docs/engine/companion-logic.js';
import { createFakeDom } from '../support/fake-dom.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const docs = resolve(root, 'docs');

const ALL_OWNED = [
  'shirt-blue',
  'shirt-red',
  'shirt-yellow',
  'shirt-purple',
  'thobe-white',
  'school-uniform',
  'white-cap',
  'red-ghutra',
  'blue-cap',
  'gold-crown',
  'glasses',
  'red-scarf',
  'medal',
  'red-cape',
  'backpack',
];

function layerImages(container) {
  return container.querySelectorAll('.companion-layer');
}

function layerSources(container) {
  return layerImages(container).map((image) => image.getAttribute('src'));
}

function setup(options) {
  const { document, container } = createFakeDom();
  const view = mount(container, options);
  return { document, container, view };
}

test('mount stacks one absolutely positioned img per default layer', () => {
  const { container, document } = setup();
  const rootElement = container.querySelector('.companion-character');

  assert.ok(rootElement, 'the companion root was not mounted');
  assert.equal(rootElement.getAttribute('role'), 'img');
  assert.deepEqual(layerSources(container), [
    'assets/character/idle/body-default.svg',
    'assets/character/idle/head-smile.svg',
  ]);
  for (const image of layerImages(container)) {
    assert.equal(image.alt, '');
    assert.equal(image.draggable, false);
    assert.equal(image.tagName, 'IMG');
  }
  assert.equal(
    document.created.filter((node) => node.tagName === 'SVG').length,
    0,
    'the SVG files must be used as img sources, never inlined',
  );
});

test('mount shows the owned outfit, expression, pose and accessory in order', () => {
  const options = {
    owned: ALL_OWNED,
    worn: { outfit: 'shirt-red', accessory: 'backpack' },
    pose: 'joy',
    expression: 'surprise',
  };
  const { container } = setup(options);

  assert.deepEqual(
    layerSources(container),
    getCompanionLayers(
      { pose: 'joy', expression: 'surprise', outfit: 'shirt-red', accessory: 'backpack' },
      ALL_OWNED,
    ),
  );
  assert.deepEqual(layerSources(container), [
    'assets/character/joy/item-backpack-back.svg',
    'assets/character/joy/body-shirt-red.svg',
    'assets/character/joy/head-surprise.svg',
    'assets/character/joy/item-backpack.svg',
  ]);
});

test('a locked accessory produces no hidden or preloaded image', () => {
  const { container, document } = setup({
    owned: ['shirt-blue'],
    worn: { outfit: 'shirt-red', accessory: 'red-cape' },
  });

  assert.deepEqual(layerSources(container), [
    'assets/character/idle/body-default.svg',
    'assets/character/idle/head-smile.svg',
  ]);
  assert.equal(layerImages(container).length, 2);
  const createdSources = document.created
    .filter((node) => node.tagName === 'IMG')
    .map((node) => node.getAttribute('src'));
  assert.equal(
    createdSources.some((src) => src && src.includes('red-cape')),
    false,
    'a locked item must never even be created',
  );
});

test('unknown and unowned worn ids fall back in the mounted view', () => {
  const { container } = setup({
    owned: ['glasses'],
    worn: { outfit: 'space-suit', accessory: 'jetpack' },
    pose: 'dancing',
    expression: 'angry',
  });

  assert.deepEqual(layerSources(container), [
    'assets/character/idle/body-default.svg',
    'assets/character/idle/head-smile.svg',
  ]);
});

test('update replaces the layers and drops an item that is no longer owned', () => {
  const { container, view } = setup({
    owned: ALL_OWNED,
    worn: { outfit: 'shirt-red', accessory: 'red-cape' },
  });
  assert.equal(layerSources(container)[0], 'assets/character/idle/item-red-cape-back.svg');

  view.update({ owned: ['glasses'], worn: { outfit: 'shirt-red', accessory: 'red-cape' } });

  assert.deepEqual(layerSources(container), [
    'assets/character/idle/body-default.svg',
    'assets/character/idle/head-smile.svg',
  ]);
  assert.equal(
    layerSources(container).some((src) => src.includes('red-cape')),
    false,
  );
});

test('update may change only pose or expression and keeps the rest', () => {
  const { container, view } = setup({
    owned: ALL_OWNED,
    worn: { outfit: 'school-uniform', accessory: 'glasses' },
  });

  view.update({ pose: 'joy' });
  assert.deepEqual(layerSources(container), [
    'assets/character/joy/body-school-uniform.svg',
    'assets/character/joy/head-smile.svg',
    'assets/character/joy/item-glasses.svg',
  ]);

  view.update({ expression: 'focus' });
  assert.deepEqual(layerSources(container), [
    'assets/character/joy/body-school-uniform.svg',
    'assets/character/joy/head-focus.svg',
    'assets/character/joy/item-glasses.svg',
  ]);
});

test('update can clear the worn item so only body and head remain', () => {
  const { container, view } = setup({
    owned: ALL_OWNED,
    worn: { outfit: 'thobe-white', accessory: 'gold-crown' },
  });

  view.update({ worn: null });

  assert.deepEqual(layerSources(container), [
    'assets/character/idle/body-default.svg',
    'assets/character/idle/head-smile.svg',
  ]);
});

test('destroy removes the character and later updates do nothing', () => {
  const { container, view } = setup({ owned: ALL_OWNED, worn: { accessory: 'medal' } });
  assert.ok(container.querySelector('.companion-character'));

  view.destroy();
  assert.equal(container.querySelector('.companion-character'), null);

  view.update({ worn: { accessory: 'red-cape' } });
  assert.equal(container.querySelector('.companion-character'), null);
  assert.equal(container.children.length, 0);

  view.destroy();
});

test('mount on an invalid container returns a harmless no-op view', () => {
  const view = mount(null, {});
  assert.equal(typeof view.update, 'function');
  assert.equal(typeof view.destroy, 'function');
  assert.doesNotThrow(() => view.update({ owned: ALL_OWNED }));
  assert.doesNotThrow(() => view.destroy());
});

test('the character CSS keeps a bounded 2:3 box and stacks the layers in it', () => {
  const css = readFileSync(resolve(docs, 'css/base.css'), 'utf8');
  const rootBlock = css.match(/\.companion-character\s*\{([^}]*)\}/);
  const layerBlock = css.match(/\.companion-layer\s*\{([^}]*)\}/);

  assert.ok(rootBlock, '.companion-character rule is missing');
  assert.ok(layerBlock, '.companion-layer rule is missing');
  assert.match(rootBlock[1], /width:\s*min\([^;]*\b320px\b[^;]*\)/);
  assert.match(rootBlock[1], /aspect-ratio:\s*2\s*\/\s*3/);
  assert.match(layerBlock[1], /position:\s*absolute/);
  assert.match(layerBlock[1], /inset:\s*0/);
  assert.match(layerBlock[1], /width:\s*100%/);
  assert.match(layerBlock[1], /height:\s*100%/);
});
