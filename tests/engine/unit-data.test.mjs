import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateUnits, unitState } from '../../docs/engine/unit-data.js';
import { lessonKey } from '../../docs/engine/lesson-key.js';
import { createClipLookup } from '../../docs/engine/voice-clips.js';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const docs = resolve(root, 'docs');
const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'));

const units = readJson(resolve(docs, 'data/units.json'));
const fixture = readJson(resolve(here, '../fixtures/units.json'));
const lessons = readJson(resolve(docs, 'data/lessons.json')).lessons;
const lessonIds = lessons.map((lesson) => lesson.id);
const manifest = readJson(resolve(docs, 'audio/manifest.json'));
const clipLookup = createClipLookup(manifest);

const pictureExists = (path) =>
  typeof path === 'string' &&
  !/^(?:[a-z][a-z0-9+.-]*:|\/\/|\/)/i.test(path) &&
  existsSync(resolve(docs, path));
const clipExists = (text) => clipLookup(text) !== null;
const options = { lessonIds: lessons, pictureExists, clipExists };
const clone = () => JSON.parse(JSON.stringify(units));

test('units: the file is exactly the fixture', () => {
  assert.deepEqual(units, fixture);
});

test('units: the real units file passes the validator', () => {
  const errors = validateUnits(units, options);
  assert.deepEqual(errors, []);
});

test('units: the validator rejects a missing picture, a missing clip, two right answers and an untaught letter', () => {
  const missingPicture = clone();
  missingPicture.units[0].opening.picture = 'assets/units/not-there.svg';
  const pictureErrors = validateUnits(missingPicture, options);
  assert.ok(pictureErrors.length > 0, 'a missing picture was accepted');
  assert.ok(
    pictureErrors.some((error) => /picture does not exist/.test(error)),
    `missing picture error was not reported: ${pictureErrors.join('; ')}`,
  );

  const missingClip = clone();
  missingClip.units[0].opening.activities[1].data.panels[0].text =
    'نَصٌّ لَا مَقْطَعَ لَهُ';
  const clipErrors = validateUnits(missingClip, options);
  assert.ok(clipErrors.length > 0, 'a missing clip was accepted');
  assert.ok(
    clipErrors.some((error) => /no clip for/.test(error)),
    `missing clip error was not reported: ${clipErrors.join('; ')}`,
  );

  const twoRight = clone();
  twoRight.units[0].review.activities[0].data.choices[1].correct = true;
  const rightErrors = validateUnits(twoRight, options);
  assert.ok(rightErrors.length > 0, 'two right answers were accepted');
  assert.ok(
    rightErrors.some((error) => /exactly one choice must be correct/.test(error)),
    `two right answers error was not reported: ${rightErrors.join('; ')}`,
  );

  const untaught = clone();
  const buildWord = untaught.units[0].review.activities.find(
    (activity) => activity.type === 'build-word',
  );
  buildWord.data.word = 'قَلَم';
  buildWord.data.letters = ['ق', 'ل', 'م'];
  const letterErrors = validateUnits(untaught, options);
  assert.ok(letterErrors.length > 0, 'an untaught letter was accepted');
  assert.ok(
    letterErrors.some(
      (error) => /uses a letter not taught yet: ق/.test(error),
    ),
    `untaught letter error was not reported: ${letterErrors.join('; ')}`,
  );

  const duplicateUnit = clone();
  duplicateUnit.units[1].id = 'u1';
  const duplicateUnitErrors = validateUnits(duplicateUnit, options);
  assert.ok(
    duplicateUnitErrors.some((error) =>
      /duplicate unit id: u1/.test(error),
    ),
    `duplicate unit id error was not reported: ${duplicateUnitErrors.join('; ')}`,
  );

  const duplicateSection = clone();
  duplicateSection.units[0].review.id = duplicateSection.units[0].opening.id;
  const duplicateSectionErrors = validateUnits(duplicateSection, options);
  assert.ok(
    duplicateSectionErrors.some((error) =>
      /duplicate opening or review id/.test(error),
    ),
    `duplicate section id error was not reported: ${duplicateSectionErrors.join('; ')}`,
  );

  const unknownType = clone();
  unknownType.units[0].opening.activities[0].type = 'trace';
  const unknownTypeErrors = validateUnits(unknownType, options);
  assert.ok(
    unknownTypeErrors.some((error) =>
      /unknown activity type: trace/.test(error),
    ),
    `unknown activity type error was not reported: ${unknownTypeErrors.join('; ')}`,
  );

  const wrongSticker = clone();
  wrongSticker.units[0].review.picture = 'assets/units/u1.svg';
  const wrongStickerErrors = validateUnits(wrongSticker, options);
  assert.ok(
    wrongStickerErrors.some((error) =>
      /must be the unit's sticker: assets\/units\/u1-sticker\.svg/.test(error),
    ),
    `review sticker error was not reported: ${wrongStickerErrors.join('; ')}`,
  );

  const noCallbacks = validateUnits(units);
  assert.ok(
    noCallbacks.some((error) =>
      /pictureExists: must be a function/.test(error),
    ),
    `missing pictureExists callback was not reported: ${noCallbacks.join('; ')}`,
  );
  assert.ok(
    noCallbacks.some((error) => /clipExists: must be a function/.test(error)),
    `missing clipExists callback was not reported: ${noCallbacks.join('; ')}`,
  );
});

test('units: every catalogue lesson is in exactly one unit, in order', () => {
  const assigned = units.units.flatMap((unit) => unit.lessons);
  assert.deepEqual(assigned, lessonIds);
  assert.deepEqual(validateUnits(units, options), []);

  const swapped = clone();
  const first = swapped.units[0].lessons[0];
  swapped.units[0].lessons[0] = swapped.units[0].lessons[1];
  swapped.units[0].lessons[1] = first;
  assert.ok(
    validateUnits(swapped, options).length > 0,
    'lessons out of catalogue order were accepted',
  );

  const duplicated = clone();
  duplicated.units[1].lessons[0] = duplicated.units[0].lessons[0];
  assert.ok(
    validateUnits(duplicated, options).length > 0,
    'a lesson in two units was accepted',
  );

  const missing = clone();
  missing.units[missing.units.length - 1].lessons.pop();
  assert.ok(
    validateUnits(missing, options).length > 0,
    'a catalogue lesson in no unit was accepted',
  );
});

test('units: unit 1 is reached at once, a later unit after the one before it is completed', () => {
  const fresh = unitState(units.units, [], []);
  assert.deepEqual(
    fresh.map((entry) => entry.reached),
    [true, false, false],
  );

  const unit1Keys = units.units[0].lessons.map((id) => lessonKey('ar1', id));
  const afterUnit1 = unitState(units.units, unit1Keys, []);
  assert.deepEqual(
    afterUnit1.map((entry) => entry.reached),
    [true, true, false],
  );

  const ownLesson = unitState(
    units.units,
    [lessonKey('ar1', units.units[1].lessons[0])],
    [],
  );
  assert.deepEqual(
    ownLesson.map((entry) => entry.reached),
    [true, true, false],
  );

  const partialUnit1 = unitState(units.units, unit1Keys.slice(0, -1), []);
  assert.deepEqual(
    partialUnit1.map((entry) => entry.reached),
    [true, false, false],
    'a later unit must stay locked until every lesson of the unit before it is done',
  );
  assert.equal(partialUnit1[0].reviewOpen, false);

  const otherSubject = unitState(
    units.units,
    unit1Keys.map((key) => lessonKey('ar2', key.split('/')[1])),
    [],
  );
  assert.deepEqual(
    otherSubject.map((entry) => entry.reached),
    [true, false, false],
    'another subject must not open these units',
  );
  assert.equal(otherSubject[0].reviewOpen, false);

  const otherSubjectOwn = unitState(
    units.units,
    [lessonKey('ar2', units.units[1].lessons[0])],
    [],
    'ar2',
  );
  assert.equal(otherSubjectOwn[1].reached, true);
});

test('units: a review opens only when every lesson of its unit is completed', () => {
  const unit1 = units.units[0];
  const allButOne = unit1.lessons
    .slice(0, -1)
    .map((id) => lessonKey('ar1', id));
  const partial = unitState(units.units, allButOne, []);
  assert.equal(partial[0].reached, true);
  assert.equal(partial[0].reviewOpen, false);
  assert.equal(partial[0].stickerEarned, false);

  const allKeys = unit1.lessons.map((id) => lessonKey('ar1', id));
  const complete = unitState(units.units, allKeys, ['u1']);
  assert.equal(complete[0].reviewOpen, true);
  assert.equal(complete[0].stickerEarned, true);
  assert.equal(complete[1].reviewOpen, false);
  assert.equal(complete[1].stickerEarned, false);

  const ownedEarly = unitState(units.units, [], ['u3']);
  assert.deepEqual(
    ownedEarly.map((entry) => entry.stickerEarned),
    [false, false, true],
  );
});
