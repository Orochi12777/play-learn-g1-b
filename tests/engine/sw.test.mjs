import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, relative, resolve, sep } from 'node:path';
import vm from 'node:vm';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const docs = resolve(root, 'docs');
const swPath = resolve(docs, 'sw.js');
const swSource = readFileSync(swPath, 'utf8');
const appSource = readFileSync(resolve(docs, 'engine/app.js'), 'utf8');

const ORIGIN = 'https://example.test';
const BASE = `${ORIGIN}/app/`;
const SW_URL = `${BASE}sw.js`;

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

function siteFiles() {
  return walk(docs)
    .map((path) => relative(docs, path).split(sep).join('/'))
    .filter((path) => path !== 'sw.js')
    .sort();
}

function fingerprint(files) {
  const hash = createHash('sha256');
  for (const file of files) {
    hash.update(file);
    hash.update('\0');
    hash.update(readFileSync(resolve(docs, file)));
    hash.update('\0');
  }
  return hash.digest('hex');
}

function toUrl(input) {
  const raw =
    typeof input === 'string' ? input : input && typeof input.url === 'string' ? input.url : String(input);
  return new URL(raw, BASE).href;
}

class FakeResponse {
  constructor(body, { ok = true, status = 200 } = {}) {
    this.body = body;
    this.ok = ok;
    this.status = status;
  }

  clone() {
    return new FakeResponse(this.body, { ok: this.ok, status: this.status });
  }

  async text() {
    return this.body;
  }
}

function makeRequest(input, { method = 'GET', mode = 'cors', destination = '' } = {}) {
  return { url: toUrl(input), method, mode, destination };
}

function createHarness({ fetchImpl } = {}) {
  const listeners = new Map();
  const fetchCalls = [];
  const fetchInits = [];
  const claimCalls = [];
  const skipWaitingCalls = [];
  let currentFetch =
    fetchImpl ||
    (async (request) => new FakeResponse(`network:${toUrl(request)}`));

  const networkFetch = async (input, init) => {
    fetchCalls.push(toUrl(input));
    fetchInits.push(init);
    return currentFetch(input, init);
  };

  class FakeCache {
    constructor() {
      this.entries = new Map();
    }

    async addAll(urls) {
      const fetched = [];
      for (const url of urls) {
        const response = await networkFetch(makeRequest(url));
        if (!response || !response.ok) {
          throw new TypeError(`addAll failed: ${url}`);
        }
        fetched.push([toUrl(url), response.clone()]);
      }
      for (const [url, response] of fetched) {
        this.entries.set(url, response);
      }
    }

    async match(input) {
      const response = this.entries.get(toUrl(input));
      return response ? response.clone() : undefined;
    }

    async put(input, response) {
      this.entries.set(toUrl(input), response.clone ? response.clone() : response);
    }
  }

  class FakeCaches {
    constructor() {
      this.byName = new Map();
    }

    async open(name) {
      if (!this.byName.has(name)) {
        this.byName.set(name, new FakeCache());
      }
      return this.byName.get(name);
    }

    async keys() {
      return [...this.byName.keys()];
    }

    async delete(name) {
      return this.byName.delete(name);
    }

    async match(input) {
      for (const cache of this.byName.values()) {
        const response = await cache.match(input);
        if (response) {
          return response;
        }
      }
      return undefined;
    }
  }

  const self = {
    location: { origin: ORIGIN, href: SW_URL },
    addEventListener(type, handler) {
      if (!listeners.has(type)) {
        listeners.set(type, []);
      }
      listeners.get(type).push(handler);
    },
    clients: {
      async claim() {
        claimCalls.push(true);
      },
    },
    // records what was stored at the moment the worker asked to take over
    async skipWaiting() {
      const current = caches.byName.get(internals.CACHE_NAME);
      skipWaitingCalls.push({
        names: [...caches.byName.keys()],
        complete:
          Boolean(current) &&
          Array.from(internals.PRECACHE).every((file) => current.entries.has(toUrl(file))),
      });
    },
  };

  const caches = new FakeCaches();
  const context = vm.createContext({
    self,
    caches,
    URL,
    Response: FakeResponse,
    console,
    fetch: networkFetch,
  });
  vm.runInContext(swSource, context, { filename: 'docs/sw.js' });

  function runListeners(type, event) {
    for (const handler of listeners.get(type) || []) {
      handler(event);
    }
  }

  async function dispatchLifecycle(type) {
    let pending;
    const event = {
      waitUntil(promise) {
        pending = promise;
      },
    };
    runListeners(type, event);
    if (pending) {
      await pending;
    }
  }

  async function dispatchFetch(request) {
    let pending;
    const event = {
      request,
      respondWith(promise) {
        pending = promise;
      },
      waitUntil(promise) {
        pending = promise;
      },
    };
    runListeners('fetch', event);
    return pending ? pending : undefined;
  }

  function dispatchMessage(event) {
    runListeners('message', event);
  }

  const internals = vm.runInContext(
    '({ CACHE_PREFIX, APP_VERSION, CACHE_REVISION, CACHE_VERSION, CACHE_NAME, STAGING_CACHE_NAME, INDEX_URL, PRECACHE })',
    context,
  );

  async function seed(cacheName, entries) {
    const cache = await caches.open(cacheName);
    for (const [url, body] of Object.entries(entries)) {
      await cache.put(url, new FakeResponse(body));
    }
  }

  return {
    context,
    caches,
    internals,
    fetchCalls,
    fetchInits,
    claimCalls,
    skipWaitingCalls,
    dispatchLifecycle,
    dispatchFetch,
    dispatchMessage,
    seed,
    setFetch(fn) {
      currentFetch = fn;
    },
  };
}

test('the precache list covers every docs file exactly once and uses relative paths', () => {
  const { internals } = createHarness();
  const precache = Array.from(internals.PRECACHE);
  const files = siteFiles();

  assert.deepEqual(
    [...precache].sort(),
    files,
    'PRECACHE must list every docs/ file except sw.js itself',
  );
  assert.equal(new Set(precache).size, precache.length, 'PRECACHE has duplicates');
  assert.ok(!precache.includes('sw.js'), 'the service worker must not precache itself');
  for (const file of precache) {
    assert.equal(typeof file, 'string');
    assert.ok(!/^(?:[a-z][a-z0-9+.-]*:|\/\/|\/)/i.test(file), `not a relative URL: ${file}`);
    assert.ok(existsSync(resolve(docs, file)), `precached file is missing: ${file}`);
  }
});

test('the cache name is versioned with the app prefix and matches the content fingerprint', () => {
  const { internals } = createHarness();
  const expected = fingerprint(siteFiles());

  assert.equal(internals.CACHE_REVISION, expected, 'content changed without a cache version bump');
  assert.equal(internals.CACHE_NAME, `${internals.CACHE_PREFIX}${internals.CACHE_VERSION}`);
  assert.equal(
    internals.CACHE_VERSION,
    `${internals.APP_VERSION}-${internals.CACHE_REVISION}`,
  );
  assert.ok(internals.CACHE_NAME.startsWith(internals.CACHE_PREFIX));
  assert.match(internals.CACHE_PREFIX, /^[a-z0-9-]+-$/i);
  assert.notEqual(internals.STAGING_CACHE_NAME, internals.CACHE_NAME);
});

test('install caches every file once and leaves no staging cache', async () => {
  const harness = createHarness();
  const { internals, caches, fetchCalls, skipWaitingCalls } = harness;
  const before = fetchCalls.length;

  await harness.dispatchLifecycle('install');

  assert.deepEqual(await caches.keys(), [internals.CACHE_NAME]);
  assert.equal(fetchCalls.length - before, internals.PRECACHE.length);
  assert.equal(skipWaitingCalls.length, 1, 'a complete install takes over once');

  const cache = await caches.open(internals.CACHE_NAME);
  for (const file of internals.PRECACHE) {
    const response = await cache.match(file);
    assert.ok(response, `not cached after install: ${file}`);
    assert.match(await response.text(), /^network:/);
  }
});

test('install fetches every file with cache reload so the HTTP cache is bypassed', async () => {
  const harness = createHarness();
  const { internals, fetchInits } = harness;

  await harness.dispatchLifecycle('install');

  assert.equal(fetchInits.length, internals.PRECACHE.length);
  for (const init of fetchInits) {
    assert.ok(init && init.cache === 'reload', 'precache fetch must bypass the HTTP cache');
  }
});

test('after install, cached app files are served without any network request', async () => {
  const harness = createHarness();
  const { internals } = harness;
  await harness.dispatchLifecycle('install');
  const afterInstall = harness.fetchCalls.length;

  harness.setFetch(async () => {
    throw new Error('offline');
  });

  for (const file of ['index.html', 'engine/app.js', 'data/lessons.json', 'assets/start.svg']) {
    const response = await harness.dispatchFetch(makeRequest(file));
    assert.ok(response, `no cached response for ${file}`);
    assert.match(await response.text(), /^network:/);
  }
  assert.equal(harness.fetchCalls.length, afterInstall, 'offline reads must not touch the network');
});

test('navigation that is not cached returns the cached index.html without the network', async () => {
  const harness = createHarness();
  const { internals } = harness;
  await harness.seed(internals.CACHE_NAME, {
    'index.html': 'cached-index',
    'engine/app.js': 'cached-app',
  });
  const before = harness.fetchCalls.length;

  harness.setFetch(async () => {
    throw new Error('offline');
  });

  for (const target of [`${BASE}lesson/meem`, BASE, `${BASE}index.html?from=start`]) {
    const response = await harness.dispatchFetch(makeRequest(target, { mode: 'navigate' }));
    assert.ok(response, `navigation had no response: ${target}`);
    assert.equal(await response.text(), 'cached-index');
  }
  assert.equal(harness.fetchCalls.length, before);
});

test('non-GET requests and other origins are not intercepted', async () => {
  const harness = createHarness();
  const { internals } = harness;
  await harness.seed(internals.CACHE_NAME, { 'engine/app.js': 'cached-app' });

  const post = await harness.dispatchFetch(makeRequest('engine/app.js', { method: 'POST' }));
  assert.equal(post, undefined);

  const external = await harness.dispatchFetch(makeRequest('https://other.test/file.js'));
  assert.equal(external, undefined);

  assert.equal(harness.fetchCalls.length, 0);
});

test('a failed install leaves the old cache intact and writes no new cache', async () => {
  const oldName = 'lughati-g1-v0-old';
  const harness = createHarness({
    fetchImpl: async (request) => {
      if (toUrl(request).endsWith('/css/base.css')) {
        return new FakeResponse('missing', { ok: false, status: 404 });
      }
      return new FakeResponse(`network:${toUrl(request)}`);
    },
  });
  const { internals, caches } = harness;
  await harness.seed(oldName, {
    'index.html': 'old-index',
    'engine/app.js': 'old-app',
  });

  await assert.rejects(harness.dispatchLifecycle('install'));

  assert.deepEqual(await caches.keys(), [oldName]);
  assert.equal(await caches.byName.has(internals.CACHE_NAME), false);
  assert.equal(await caches.byName.has(internals.STAGING_CACHE_NAME), false);

  const oldCache = await caches.open(oldName);
  assert.equal(await (await oldCache.match('index.html')).text(), 'old-index');
  assert.equal(await (await oldCache.match('engine/app.js')).text(), 'old-app');
});

test('activate deletes only old caches with the app prefix', async () => {
  const harness = createHarness();
  const { internals, caches } = harness;
  const oldNames = ['lughati-g1-v0-old', 'lughati-g1-v0-stale'];
  for (const name of oldNames) {
    await harness.seed(name, { 'index.html': name });
  }
  await harness.seed(internals.CACHE_NAME, { 'index.html': 'current' });
  await harness.seed('another-app-cache', { 'index.html': 'other' });

  await harness.dispatchLifecycle('activate');

  const names = await caches.keys();
  for (const oldName of oldNames) {
    assert.ok(!names.includes(oldName), `old cache survived: ${oldName}`);
  }
  assert.ok(names.includes(internals.CACHE_NAME), 'the current cache was deleted');
  assert.ok(names.includes('another-app-cache'), 'another app cache was deleted');
});

test('the service worker never touches saved progress', () => {
  for (const forbidden of ['localStorage', 'indexedDB', 'lughati-g1.progress']) {
    assert.ok(!swSource.includes(forbidden), `sw.js must not touch ${forbidden}`);
  }
});

test('app registers sw.js; only the worker skips waiting and the only page reload goes through sw-update', () => {
  const updateSource = readFileSync(resolve(docs, 'engine/sw-update.js'), 'utf8');
  assert.match(appSource, /navigator\.serviceWorker/);
  assert.match(appSource, /\.register\(\s*new URL\('\.\.\/sw\.js', import\.meta\.url\)/);
  assert.doesNotMatch(appSource, /skipWaiting/);
  assert.doesNotMatch(appSource, /controllerchange/);
  assert.equal((appSource.match(/\.reload\(/g) || []).length, 1, 'app.js reloads in exactly one place');
  assert.match(appSource, /reload: \(\) => globalThis\.location\.reload\(\)/);
  assert.doesNotMatch(updateSource, /skipWaiting|location\.reload|localStorage|indexedDB/);
  assert.equal((swSource.match(/skipWaiting\s*\(/g) || []).length, 1, 'sw.js takes over in exactly one place');
});

test('sw update: a successfully installed new worker takes over without closing the app', async () => {
  const oldName = 'lughati-g1-v0-old';
  const harness = createHarness();
  const { internals, caches, skipWaitingCalls, claimCalls } = harness;
  await harness.seed(oldName, { 'index.html': 'old-index', 'engine/app.js': 'old-app' });

  await harness.dispatchLifecycle('install');

  assert.equal(skipWaitingCalls.length, 1, 'the new worker must not wait for every tab to close');
  const [call] = skipWaitingCalls;
  assert.equal(call.complete, true, 'skipWaiting came before every PRECACHE entry was stored');
  assert.ok(!call.names.includes(internals.STAGING_CACHE_NAME), 'skipWaiting came before the staging cache was removed');
  assert.ok(call.names.includes(oldName), 'the old version was removed before the new one took over');

  await harness.dispatchLifecycle('activate');
  assert.equal(claimCalls.length, 1, 'the new worker must take the open pages');
  assert.deepEqual(await caches.keys(), [internals.CACHE_NAME], 'only the new version is left');

  harness.setFetch(async () => {
    throw new Error('offline');
  });
  const before = harness.fetchCalls.length;
  const page = await harness.dispatchFetch(makeRequest(BASE, { mode: 'navigate' }));
  assert.equal(await page.text(), `network:${BASE}index.html`, 'a reload must get the new index.html');
  const app = await harness.dispatchFetch(makeRequest('engine/app.js'));
  assert.equal(await app.text(), `network:${BASE}engine/app.js`, 'a reload must get the new app code');
  assert.equal(harness.fetchCalls.length, before, 'the new version plays offline');
});

test('sw update: a failed install leaves the old version in charge', async () => {
  const oldName = 'lughati-g1-v0-old';
  const failures = [
    ['a 404', (url) => url.endsWith('/css/base.css'), () => new FakeResponse('missing', { ok: false, status: 404 })],
    ['a network drop', (url) => url.endsWith('/engine/app.js'), () => {
      throw new TypeError('network down');
    }],
    ['the very last file', null, () => new FakeResponse('error', { ok: false, status: 500 })],
  ];
  for (const [label, failsFor, failure] of failures) {
    let lastUrl = null;
    const harness = createHarness({
      fetchImpl: async (request) => {
        const url = toUrl(request);
        if (failsFor ? failsFor(url) : url === lastUrl) {
          return failure();
        }
        return new FakeResponse(`network:${url}`);
      },
    });
    const { internals, caches, skipWaitingCalls, claimCalls } = harness;
    lastUrl = toUrl(internals.PRECACHE[internals.PRECACHE.length - 1]);
    await harness.seed(oldName, { 'index.html': 'old-index', 'engine/app.js': 'old-app' });

    await assert.rejects(harness.dispatchLifecycle('install'), `${label}: the install must fail`);

    assert.equal(skipWaitingCalls.length, 0, `${label}: a failed install must not take over`);
    assert.equal(claimCalls.length, 0, `${label}: a failed install must not claim the pages`);
    assert.deepEqual(await caches.keys(), [oldName], `${label}: only the old version may remain`);
    const oldCache = await caches.open(oldName);
    assert.equal(await (await oldCache.match('index.html')).text(), 'old-index', `${label}: old index changed`);
    assert.equal(await (await oldCache.match('engine/app.js')).text(), 'old-app', `${label}: old app changed`);
  }
});

test('the worker tells the page which cache it serves and answers nothing else', async () => {
  const harness = createHarness();
  const { internals, caches } = harness;
  const replies = [];
  const port = {
    postMessage(message) {
      replies.push(message);
    },
  };

  harness.dispatchMessage({ data: { type: 'lughati-g1:version' }, ports: [port] });
  assert.deepEqual(JSON.parse(JSON.stringify(replies)), [
    { type: 'lughati-g1:version', cacheName: internals.CACHE_NAME },
  ]);

  harness.dispatchMessage({ data: { type: 'something-else' }, ports: [port] });
  harness.dispatchMessage({ data: null, ports: [port] });
  harness.dispatchMessage({ data: { type: 'lughati-g1:version' }, ports: [] });
  harness.dispatchMessage({ data: { type: 'lughati-g1:version' } });
  assert.equal(replies.length, 1, 'only a version request with a port is answered');
  assert.deepEqual(await caches.keys(), [], 'answering must not open or change any cache');
  assert.equal(harness.fetchCalls.length, 0);
});
