// Guard for the test tools themselves (2026-12-04): a failing assertion prints its actual value with util.inspect.
// Without a short printed form, one element of a mounted activity printed to megabytes and a single failing view test
// used more than 15 GB of memory, which stopped the build line. Depth 12 keeps this test fast even when it fails.
import test from 'node:test';
import assert from 'node:assert/strict';
import { inspect } from 'node:util';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createFakeDom } from '../support/fake-dom.mjs';
import { mount } from '../../docs/activities/trace/activity-trace.js';
import { createActivityApi } from '../../docs/engine/activity-api.js';
import { activityData } from '../support/lesson-activities.mjs';

const here = dirname(fileURLToPath(import.meta.url));

test('fake dom: an element prints as a short tag', () => {
  const lesson = JSON.parse(readFileSync(resolve(here, '../../docs/data/lessons/u1-meem.json'), 'utf8'));
  const { container } = createFakeDom();
  const view = mount(
    container,
    activityData(lesson, 'trace'),
    createActivityApi({ audio: { speak: () => Promise.resolve({ status: 'silent' }) } }),
  );
  const nodes = [container, ...container.querySelectorAll('*')];
  assert.ok(nodes.length > 10, `the mounted activity has only ${nodes.length} nodes`);
  const started = Date.now();
  for (const node of nodes) {
    const text = inspect(node, { depth: 12 });
    assert.ok(text.length < 300, `a fake ${node.tagName} printed as ${text.length} characters`);
  }
  assert.ok(inspect(container.ownerDocument, { depth: 12 }).length < 300, 'the fake document printed long');
  assert.ok(Date.now() - started < 2000, `printing ${nodes.length} nodes took ${Date.now() - started} ms`);
  if (view && typeof view.destroy === 'function') {
    view.destroy();
  }
});
