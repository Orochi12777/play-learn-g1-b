import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const docs = resolve(root, 'docs');
const TYPES = ['listen-pick', 'trace', 'build-word', 'vowels-madd', 'order-pictures', 'story', 'chant'];

function walk(dir) {
  const files = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      files.push(...walk(path));
    } else {
      files.push(path);
    }
  }
  return files;
}

function slash(path) {
  return path.split(sep).join('/');
}

// Every relative import of one module: static, re-export and dynamic.
function importsOf(source) {
  const found = [];
  const pattern =
    /(?:^|[\s;])(import|export)\s*(?:[\w$*{}\s,]*?\s*from\s*)?['"]([^'"]+)['"]|import\s*\(\s*['"]([^'"]+)['"]\s*\)/g;
  for (const match of source.matchAll(pattern)) {
    found.push(match[2] || match[3]);
  }
  return found;
}

function moduleTargets(file, source) {
  const dir = dirname(file);
  const targets = [];
  for (const specifier of importsOf(source)) {
    if (!specifier.startsWith('.')) {
      continue;
    }
    targets.push({ specifier, target: resolve(dir, specifier) });
  }
  return targets;
}

function precacheEntries() {
  const source = readFileSync(resolve(docs, 'sw.js'), 'utf8');
  const block = source.match(/const PRECACHE = Object\.freeze\(\[([\s\S]*?)\]\);/);
  assert.ok(block, 'docs/sw.js has no PRECACHE list');
  return [...block[1].matchAll(/'([^']+)'/g)].map((match) => match[1]);
}

test('layout: every module is in its lane folder and nothing else imports across lanes', () => {
  assert.equal(existsSync(resolve(docs, 'js')), false, 'docs/js must not exist any more');

  const engineDir = resolve(docs, 'engine');
  const files = walk(docs).filter((file) => file.endsWith('.js'));

  for (const file of files) {
    if (file === resolve(docs, 'sw.js')) {
      continue;
    }
    const fromDocs = slash(relative(docs, file));
    const inEngine = dirname(file) === engineDir;
    const inActivity = TYPES.some((type) => dirname(file) === resolve(docs, 'activities', type));
    assert.ok(
      inEngine || inActivity,
      `${fromDocs} is not under docs/engine/ or docs/activities/<type>/`,
    );
  }

  for (const type of TYPES) {
    const dir = resolve(docs, 'activities', type);
    if (!existsSync(dir)) {
      continue;
    }
    for (const file of walk(dir).filter((entry) => entry.endsWith('.js'))) {
      for (const { specifier, target } of moduleTargets(file, readFileSync(file, 'utf8'))) {
        assert.equal(
          dirname(target),
          dir,
          `${slash(relative(docs, file))} imports ${specifier} outside its own activity folder`,
        );
        assert.ok(existsSync(target), `${slash(relative(docs, file))} imports missing ${specifier}`);
      }
    }
  }

  for (const file of walk(engineDir).filter((entry) => entry.endsWith('.js'))) {
    const name = relative(engineDir, file);
    const targets = moduleTargets(file, readFileSync(file, 'utf8'));
    if (name === 'activity-registry.js') {
      assert.deepEqual(
        targets.map((entry) => slash(relative(docs, entry.target))).sort(),
        TYPES.map((type) => `activities/${type}/activity-${type}.js`).sort(),
        'docs/engine/activity-registry.js must import exactly the seven activity views',
      );
      for (const { target } of targets) {
        assert.ok(existsSync(target), `activity-registry imports missing ${slash(relative(docs, target))}`);
      }
      continue;
    }
    for (const { specifier, target } of targets) {
      assert.equal(
        dirname(target),
        engineDir,
        `docs/engine/${name} imports ${specifier} outside docs/engine/`,
      );
      assert.ok(existsSync(target), `docs/engine/${name} imports missing ${specifier}`);
    }
  }

  for (const entry of precacheEntries()) {
    assert.ok(
      existsSync(resolve(docs, entry)),
      `PRECACHE entry is not a file that exists: ${entry}`,
    );
  }
});
