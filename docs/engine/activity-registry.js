// The activity types a lesson may list, each with its mount function.
// A lesson file lists its activities in play order as [{type, data}]; the
// lesson screen looks each type up here and calls
// mount(container, data, api). A new activity type is registered here, not
// wired into the screen.
import { mount as mountListenPick } from '../activities/listen-pick/activity-listen-pick.js';
import { mount as mountTrace } from '../activities/trace/activity-trace.js';
import { mount as mountBuildWord } from '../activities/build-word/activity-build-word.js';
import { mount as mountVowelsMadd } from '../activities/vowels-madd/activity-vowels-madd.js';
import { mount as mountOrderPictures } from '../activities/order-pictures/activity-order-pictures.js';
import { mount as mountStory } from '../activities/story/activity-story.js';
import { mount as mountChant } from '../activities/chant/activity-chant.js';

function isNonEmptyString(value) {
  return typeof value === 'string' && value.length > 0;
}

// entries: a list of {type, mount}, or an object {type: {mount}}.
// A bad entry (no type, no mount function) or a repeated type is a
// programming mistake and throws, so a broken registry never reaches a child.
export function createActivityRegistry(entries) {
  let list;
  if (Array.isArray(entries)) {
    list = entries;
  } else if (entries && typeof entries === 'object') {
    list = Object.keys(entries).map((type) => ({
      type,
      mount: entries[type] ? entries[type].mount : undefined,
    }));
  } else {
    throw new TypeError('activity registry: entries must be a list or an object');
  }

  const table = new Map();
  for (const entry of list) {
    const type = entry ? entry.type : undefined;
    if (!isNonEmptyString(type)) {
      throw new TypeError('activity registry: every entry needs a type');
    }
    if (typeof entry.mount !== 'function') {
      throw new TypeError(`activity registry: ${type} has no mount function`);
    }
    if (table.has(type)) {
      throw new TypeError(`activity registry: ${type} is registered twice`);
    }
    table.set(type, Object.freeze({ type, mount: entry.mount }));
  }

  function has(type) {
    return isNonEmptyString(type) && table.has(type);
  }

  function get(type) {
    return has(type) ? table.get(type) : null;
  }

  function types() {
    return Array.from(table.keys());
  }

  return Object.freeze({ get, has, types });
}

export const DEFAULT_ACTIVITY_REGISTRY = createActivityRegistry([
  { type: 'listen-pick', mount: mountListenPick },
  { type: 'trace', mount: mountTrace },
  { type: 'build-word', mount: mountBuildWord },
  { type: 'vowels-madd', mount: mountVowelsMadd },
  { type: 'order-pictures', mount: mountOrderPictures },
  { type: 'story', mount: mountStory },
  { type: 'chant', mount: mountChant },
]);
