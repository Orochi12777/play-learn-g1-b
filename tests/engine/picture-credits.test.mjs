import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';

const docs = `${import.meta.dirname}/../../docs`;
const allowedSources = new Set(['original', 'kenney-cc0', 'fluent-emoji-mit']);

const expectedHashes = {
  bayt: '5bb72e848a3aa5e3c890fd5858566f7a77e7eb126c3e8e28b208dc65753145bc',
  fam: '6ca0b2b4035c9883c91b13855bfff75a1f53d6e6215dedaeab630ff903edbbff',
  jamal: '8429058a99be601e86c86caf191fc80d93391a833b2137cef8b32b018c00c745',
  kura: '27320659018aaf6641ffde8f4fd8d082e29788d4dfa0a094cda2f3f9ce733b3d',
  maama: '8eb475512d0fe353ac89db6865095c72dac841b5c7a9e851fe6814e4ee333619',
  mawz: 'b9825d75077c7b8d0bec4ca026821b55d92d02b6e09da5a540ece7567c8c48c9',
  miftaah: '622a77a5daa86ab7f17502dddf0bec8324fe52e1f9282632507df5c88c3a35fa',
  qalam: '73ea0d9ac2b7c94b7af6289ea566a331a73dd88fc1b97962830a29018d33d493',
  qamar: 'abb0c45b6ef1f1beb992b1422e00903f50408d2836aade61e95d821c024d8da6',
  samaka: 'e8c048c3a502fd81f39a6e20914cdb7f386d3364039b7c3747c7914b3aa91c6b',
  shajara: '5bbb5dc5dcee81c335bbb71e8479bbb8c6bf98e89f4708121ae9570728222eb6',
  shams: '028e6b68f2c5a4a272a4598c15870dd85355791eacd1e4d4cdd193e125f0441e',
  warda: 'dd93e84ea88fb38dad3b9f4e6fc0eafc7b913e81110f8813bc1717018e133896',
};

function walk(dir, prefix = '') {
  const files = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      files.push(...walk(`${dir}/${entry.name}`, relative));
    } else {
      files.push(relative);
    }
  }
  return files;
}

function globToRegExp(pattern) {
  let source = '^';
  for (let index = 0; index < pattern.length; index += 1) {
    const character = pattern[index];
    if (character === '*') {
      if (pattern[index + 1] === '*') {
        source += '.*';
        index += 1;
      } else {
        source += '[^/]*';
      }
    } else if ('.+^${}()|[]\\'.includes(character)) {
      source += `\\${character}`;
    } else {
      source += character;
    }
  }
  return new RegExp(`${source}$`);
}

test('pictures: every picture file is listed in docs/LICENSES/credits.json with an allowed source', () => {
  const creditsPath = `${docs}/LICENSES/credits.json`;
  assert.ok(existsSync(creditsPath), 'docs/LICENSES/credits.json is missing');
  const credits = JSON.parse(readFileSync(creditsPath, 'utf8'));
  assert.ok(Array.isArray(credits.files), 'credits.json has no files list');

  const entries = credits.files.map((entry) => {
    assert.equal(typeof entry.path, 'string', 'a credits entry has no path');
    assert.ok(allowedSources.has(entry.source), `${entry.path} has a source that is not allowed`);
    if (entry.source === 'fluent-emoji-mit') {
      assert.equal(typeof entry.icon, 'string', `${entry.path} names no Fluent icon`);
      assert.ok(entry.icon.length > 0, `${entry.path} names an empty Fluent icon`);
    }
    return { ...entry, matcher: globToRegExp(entry.path) };
  });

  for (const picture of walk(`${docs}/assets`)) {
    const relative = `assets/${picture}`;
    assert.ok(
      entries.some((entry) => entry.matcher.test(relative)),
      `${relative} is not listed in docs/LICENSES/credits.json`,
    );
  }
});

test('pictures: the lesson meem word pictures are the Fluent files, and their MIT licence ships with them', () => {
  for (const [name, expected] of Object.entries(expectedHashes)) {
    const file = `${docs}/assets/words/${name}.svg`;
    assert.ok(existsSync(file), `${name}.svg is missing`);
    const text = `${readFileSync(file, 'utf8').replace(/\s+$/, '')}\n`;
    const digest = createHash('sha256').update(text).digest('hex');
    assert.equal(digest, expected, `${name}.svg is not the exact Fluent Emoji file`);
  }

  const licencePath = `${docs}/LICENSES/fluent-emoji-MIT.txt`;
  assert.ok(existsSync(licencePath), 'docs/LICENSES/fluent-emoji-MIT.txt is missing');
  const licence = readFileSync(licencePath, 'utf8');
  assert.ok(licence.includes('MIT License'), 'the MIT licence text is missing');
  assert.ok(
    licence.includes('Copyright (c) Microsoft Corporation'),
    'the Microsoft copyright line is missing',
  );
});
