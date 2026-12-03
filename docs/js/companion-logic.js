export const DEFAULT_POSE = 'idle';
export const DEFAULT_EXPRESSION = 'smile';
export const DEFAULT_OUTFIT = 'default';

export const POSES = Object.freeze(['idle', 'joy']);
export const EXPRESSIONS = Object.freeze(['smile', 'focus', 'surprise', 'joy']);
export const OUTFITS = Object.freeze([
  DEFAULT_OUTFIT,
  'shirt-blue',
  'shirt-red',
  'shirt-yellow',
  'shirt-purple',
  'thobe-white',
  'school-uniform',
]);
export const ACCESSORIES = Object.freeze([
  'white-cap',
  'red-ghutra',
  'blue-cap',
  'gold-crown',
  'glasses',
  'red-scarf',
  'medal',
  'red-cape',
  'backpack',
]);
export const BACK_ACCESSORIES = Object.freeze(['red-cape', 'backpack']);

const OUTFIT_IDS = new Set(OUTFITS);
const ACCESSORY_IDS = new Set(ACCESSORIES);
const BACK_ACCESSORY_IDS = new Set(BACK_ACCESSORIES);

function isObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function ownedIds(owned) {
  const ids = new Set();
  if (typeof owned === 'string') {
    ids.add(owned);
    return ids;
  }
  if (!owned || typeof owned[Symbol.iterator] !== 'function') {
    return ids;
  }
  for (const entry of owned) {
    if (typeof entry === 'string') {
      ids.add(entry);
    } else if (isObject(entry) && typeof entry.id === 'string') {
      ids.add(entry.id);
    }
  }
  return ids;
}

function pathPart(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function resolvePose(value) {
  const pose = pathPart(value);
  return POSES.includes(pose) ? pose : DEFAULT_POSE;
}

function resolveExpression(value) {
  const expression = pathPart(value);
  return EXPRESSIONS.includes(expression) ? expression : DEFAULT_EXPRESSION;
}

function resolveOutfit(value, owned) {
  const outfit = pathPart(value);
  if (outfit === DEFAULT_OUTFIT) {
    return DEFAULT_OUTFIT;
  }
  if (OUTFIT_IDS.has(outfit) && outfit !== DEFAULT_OUTFIT && owned.has(outfit)) {
    return outfit;
  }
  return DEFAULT_OUTFIT;
}

function resolveAccessory(value, owned) {
  const accessory = pathPart(value);
  if (ACCESSORY_IDS.has(accessory) && owned.has(accessory)) {
    return accessory;
  }
  return null;
}

export function resolveCompanionAppearance(appearance = {}, owned = []) {
  const source = isObject(appearance) ? appearance : {};
  const collection = ownedIds(
    owned === undefined || owned === null ? source.owned : owned,
  );
  return {
    pose: resolvePose(source.pose),
    expression: resolveExpression(source.expression),
    outfit: resolveOutfit(source.outfit, collection),
    accessory: resolveAccessory(source.accessory, collection),
  };
}

export function getCompanionLayers(appearance = {}, owned = []) {
  const resolved = resolveCompanionAppearance(appearance, owned);
  const folder = `assets/character/${resolved.pose}`;
  const layers = [];

  if (resolved.accessory && BACK_ACCESSORY_IDS.has(resolved.accessory)) {
    layers.push(`${folder}/item-${resolved.accessory}-back.svg`);
  }
  layers.push(`${folder}/body-${resolved.outfit}.svg`);
  layers.push(`${folder}/head-${resolved.expression}.svg`);
  if (resolved.accessory) {
    layers.push(`${folder}/item-${resolved.accessory}.svg`);
  }
  return layers;
}

export const getLayers = getCompanionLayers;
export const buildCompanionLayers = getCompanionLayers;
