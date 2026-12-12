const CACHE_PREFIX = 'lughati-g1-';
const APP_VERSION = 'v1';
const CACHE_REVISION = 'e10e840ca77ad3cf1995e68125a184466ec45396dca7992bc043e07ba26d2e21';
const CACHE_VERSION = `${APP_VERSION}-${CACHE_REVISION}`;
const CACHE_NAME = `${CACHE_PREFIX}${CACHE_VERSION}`;
const STAGING_CACHE_NAME = `${CACHE_NAME}--staging`;
const INDEX_URL = 'index.html';
const VERSION_MESSAGE = 'lughati-g1:version';

const PRECACHE = Object.freeze([
  'index.html',
  'manifest.webmanifest',
  'audio/manifest.json',
  'audio/stella/gifts/backpack.mp3',
  'audio/stella/gifts/blue-cap.mp3',
  'audio/stella/gifts/glasses.mp3',
  'audio/stella/gifts/gold-crown.mp3',
  'audio/stella/gifts/medal.mp3',
  'audio/stella/gifts/red-cape.mp3',
  'audio/stella/gifts/red-ghutra.mp3',
  'audio/stella/gifts/red-scarf.mp3',
  'audio/stella/gifts/school-uniform.mp3',
  'audio/stella/gifts/shirt-blue.mp3',
  'audio/stella/gifts/shirt-purple.mp3',
  'audio/stella/gifts/shirt-red.mp3',
  'audio/stella/gifts/shirt-yellow.mp3',
  'audio/stella/gifts/thobe-white.mp3',
  'audio/stella/gifts/white-cap.mp3',
  'audio/stella/letters/baa-fatha.mp3',
  'audio/stella/letters/laam-fatha.mp3',
  'audio/stella/letters/meem-alef.mp3',
  'audio/stella/letters/meem-damma.mp3',
  'audio/stella/letters/meem-fatha.mp3',
  'audio/stella/letters/meem-kasra.mp3',
  'audio/stella/letters/meem-waw.mp3',
  'audio/stella/letters/meem-yaa.mp3',
  'audio/stella/letters/noon-fatha.mp3',
  'audio/stella/ui/home.mp3',
  'audio/stella/ui/next.mp3',
  'audio/stella/ui/no-gift.mp3',
  'audio/stella/ui/praise.mp3',
  'audio/stella/ui/try-again-lets.mp3',
  'audio/stella/ui/try-again.mp3',
  'audio/stella/words/bayt.mp3',
  'audio/stella/words/fam.mp3',
  'audio/stella/words/jamal.mp3',
  'audio/stella/words/kura.mp3',
  'audio/stella/words/maama.mp3',
  'audio/stella/words/mawz.mp3',
  'audio/stella/words/miftaah.mp3',
  'audio/stella/words/qalam.mp3',
  'audio/stella/words/qamar.mp3',
  'audio/stella/words/samaka.mp3',
  'audio/stella/words/shajara.mp3',
  'audio/stella/words/shams.mp3',
  'audio/stella/words/warda.mp3',
  'css/base.css',
  'engine/activity-api.js',
  'activities/build-word/activity-build-word-logic.js',
  'activities/build-word/activity-build-word.js',
  'activities/order-pictures/activity-order-pictures-logic.js',
  'activities/order-pictures/activity-order-pictures.js',
  'activities/story/activity-story-logic.js',
  'activities/story/activity-story.js',
  'activities/listen-pick/activity-listen-pick-logic.js',
  'activities/listen-pick/activity-listen-pick.js',
  'engine/activity-registry.js',
  'activities/trace/activity-trace-logic.js',
  'activities/trace/activity-trace.js',
  'activities/vowels-madd/activity-vowels-madd-logic.js',
  'activities/vowels-madd/activity-vowels-madd.js',
  'engine/app.js',
  'engine/audio.js',
  'engine/core.js',
  'engine/diag.js',
  'engine/companion-logic.js',
  'engine/companion.js',
  'engine/lesson-data.js',
  'engine/lesson-flow.js',
  'engine/lesson-key.js',
  'engine/lesson-sequence.js',
  'engine/load-failure.js',
  'engine/lesson-schema.js',
  'engine/lesson-screen.js',
  'engine/lesson-steps.js',
  'engine/prep-data.js',
  'engine/prep-screen.js',
  'engine/progress-store.js',
  'engine/quiz-engine.js',
  'engine/reward-companion.js',
  'engine/reward-ledger.js',
  'engine/spoken-form.js',
  'engine/sw-update.js',
  'activities/trace/trace-judge.js',
  'engine/voice-clips.js',
  'data/items.json',
  'data/lessons.json',
  'data/prep.json',
  'data/lessons/u1-meem.json',
  'LICENSES/credits.json',
  'LICENSES/fluent-emoji-MIT.txt',
  'assets/character/idle/body-default.svg',
  'assets/character/idle/body-school-uniform.svg',
  'assets/character/idle/body-shirt-blue.svg',
  'assets/character/idle/body-shirt-purple.svg',
  'assets/character/idle/body-shirt-red.svg',
  'assets/character/idle/body-shirt-yellow.svg',
  'assets/character/idle/body-thobe-white.svg',
  'assets/character/idle/head-focus.svg',
  'assets/character/idle/head-joy.svg',
  'assets/character/idle/head-smile.svg',
  'assets/character/idle/head-surprise.svg',
  'assets/character/idle/item-backpack-back.svg',
  'assets/character/idle/item-backpack.svg',
  'assets/character/idle/item-blue-cap.svg',
  'assets/character/idle/item-glasses.svg',
  'assets/character/idle/item-gold-crown.svg',
  'assets/character/idle/item-medal.svg',
  'assets/character/idle/item-red-cape-back.svg',
  'assets/character/idle/item-red-cape.svg',
  'assets/character/idle/item-red-ghutra.svg',
  'assets/character/idle/item-red-scarf.svg',
  'assets/character/idle/item-white-cap.svg',
  'assets/character/joy/body-default.svg',
  'assets/character/joy/body-school-uniform.svg',
  'assets/character/joy/body-shirt-blue.svg',
  'assets/character/joy/body-shirt-purple.svg',
  'assets/character/joy/body-shirt-red.svg',
  'assets/character/joy/body-shirt-yellow.svg',
  'assets/character/joy/body-thobe-white.svg',
  'assets/character/joy/head-focus.svg',
  'assets/character/joy/head-joy.svg',
  'assets/character/joy/head-smile.svg',
  'assets/character/joy/head-surprise.svg',
  'assets/character/joy/item-backpack-back.svg',
  'assets/character/joy/item-backpack.svg',
  'assets/character/joy/item-blue-cap.svg',
  'assets/character/joy/item-glasses.svg',
  'assets/character/joy/item-gold-crown.svg',
  'assets/character/joy/item-medal.svg',
  'assets/character/joy/item-red-cape-back.svg',
  'assets/character/joy/item-red-cape.svg',
  'assets/character/joy/item-red-ghutra.svg',
  'assets/character/joy/item-red-scarf.svg',
  'assets/character/joy/item-white-cap.svg',
  'assets/favicon.svg',
  'assets/gift.svg',
  'assets/happy.svg',
  'assets/home.svg',
  'assets/icon.svg',
  'assets/prep.svg',
  'assets/prep-play.svg',
  'assets/prep-stories.svg',
  'assets/retry.svg',
  'assets/speaker.svg',
  'assets/star.svg',
  'assets/start.svg',
  'assets/items/backpack.svg',
  'assets/items/blue-cap.svg',
  'assets/items/glasses.svg',
  'assets/items/gold-crown.svg',
  'assets/items/medal.svg',
  'assets/items/red-cape.svg',
  'assets/items/red-ghutra.svg',
  'assets/items/red-scarf.svg',
  'assets/items/school-uniform.svg',
  'assets/items/shirt-blue.svg',
  'assets/items/shirt-purple.svg',
  'assets/items/shirt-red.svg',
  'assets/items/shirt-yellow.svg',
  'assets/items/thobe-white.svg',
  'assets/items/white-cap.svg',
  'assets/words/mawz.svg',
  'assets/words/miftaah.svg',
  'assets/words/qamar.svg',
  'assets/words/samaka.svg',
  'assets/words/jamal.svg',
  'assets/words/shams.svg',
  'assets/words/qalam.svg',
  'assets/words/fam.svg',
  'assets/words/maama.svg',
  'assets/words/kura.svg',
  'assets/words/bayt.svg',
  'assets/words/shajara.svg',
  'assets/words/warda.svg',
  'assets/lessons/u1-baa.svg',
  'assets/lessons/u1-daal.svg',
  'assets/lessons/u1-laam.svg',
  'assets/lessons/u1-meem.svg',
  'assets/lessons/u1-noon.svg',
  'assets/lessons/u1-raa.svg',
  'audio/stella/prompts/odd-one-out.mp3',
  'audio/stella/prompts/order-pictures.mp3',
  'audio/stella/prompts/trace-shape.mp3',
  'audio/stella/stories/s1-p1.mp3',
  'audio/stella/stories/s1-p2.mp3',
  'audio/stella/stories/s1-p3.mp3',
  'audio/stella/stories/s1-p4.mp3',
  'audio/stella/stories/s1-q1.mp3',
  'audio/stella/stories/s1-q2.mp3',
  'audio/stella/stories/s1-q3.mp3',
  'audio/stella/stories/s2-p1.mp3',
  'audio/stella/stories/s2-p2.mp3',
  'audio/stella/stories/s2-p3.mp3',
  'audio/stella/stories/s2-q1.mp3',
  'audio/stella/stories/s2-q2.mp3',
  'audio/stella/stories/s2-q3.mp3',
  'audio/stella/stories/s3-p1.mp3',
  'audio/stella/stories/s3-p2.mp3',
  'audio/stella/stories/s3-p3.mp3',
  'audio/stella/stories/s3-p4.mp3',
  'audio/stella/stories/s3-q1.mp3',
  'audio/stella/stories/s3-q2.mp3',
  'audio/stella/stories/s3-q3.mp3',
  'audio/stella/stories/s4-p1.mp3',
  'audio/stella/stories/s4-p2.mp3',
  'audio/stella/stories/s4-p3.mp3',
  'audio/stella/stories/s4-q1.mp3',
  'audio/stella/stories/s4-q2.mp3',
  'audio/stella/stories/s4-q3.mp3',
  'audio/stella/stories/s5-p1.mp3',
  'audio/stella/stories/s5-p2.mp3',
  'audio/stella/stories/s5-p3.mp3',
  'audio/stella/stories/s5-q1.mp3',
  'audio/stella/stories/s5-q2.mp3',
  'audio/stella/stories/s5-q3.mp3',
  'audio/stella/stories/s6-p1.mp3',
  'audio/stella/stories/s6-p2.mp3',
  'audio/stella/stories/s6-p3.mp3',
  'audio/stella/stories/s6-p4.mp3',
  'audio/stella/stories/s6-q1.mp3',
  'audio/stella/stories/s6-q2.mp3',
  'audio/stella/stories/s6-q3.mp3',
  'audio/stella/words/ab.mp3',
  'audio/stella/words/abyad.mp3',
  'audio/stella/words/ahmar.mp3',
  'audio/stella/words/akhdar.mp3',
  'audio/stella/words/asfar.mp3',
  'audio/stella/words/aswad.mp3',
  'audio/stella/words/azraq.mp3',
  'audio/stella/words/haqiba.mp3',
  'audio/stella/words/jadda.mp3',
  'audio/stella/words/naafidha.mp3',
  'audio/stella/words/sareer.mp3',
  'assets/words/ab.svg',
  'assets/words/abyad.svg',
  'assets/words/ahmar.svg',
  'assets/words/akhdar.svg',
  'assets/words/asad.svg',
  'assets/words/asdiqaa.svg',
  'assets/words/asfar.svg',
  'assets/words/aswad.svg',
  'assets/words/azraq.svg',
  'assets/words/baab.svg',
  'assets/words/bahr.svg',
  'assets/words/baqara.svg',
  'assets/words/bayd.svg',
  'assets/words/daftar.svg',
  'assets/words/darraaja.svg',
  'assets/words/dhill.svg',
  'assets/words/farha.svg',
  'assets/words/feel.svg',
  'assets/words/fursha.svg',
  'assets/words/hajar.svg',
  'assets/words/haqiba.svg',
  'assets/words/hayra.svg',
  'assets/words/hidhaa.svg',
  'assets/words/huzn.svg',
  'assets/words/inab.svg',
  'assets/words/jabal.svg',
  'assets/words/jadd.svg',
  'assets/words/jadda.svg',
  'assets/words/jamal-umm.svg',
  'assets/words/jaras.svg',
  'assets/words/khaliyya.svg',
  'assets/words/kharoof.svg',
  'assets/words/kitaab.svg',
  'assets/words/kursi.svg',
  'assets/words/laymoon.svg',
  'assets/words/maa.svg',
  'assets/words/marjaan.svg',
  'assets/words/matar.svg',
  'assets/words/mistara.svg',
  'assets/words/mizalla.svg',
  'assets/words/naafidha.svg',
  'assets/words/nahla.svg',
  'assets/words/nawm.svg',
  'assets/words/oush.svg',
  'assets/words/qaws.svg',
  'assets/words/qird.svg',
  'assets/words/qitt.svg',
  'assets/words/sadafa.svg',
  'assets/words/sahraa.svg',
  'assets/words/sareer.svg',
  'assets/words/sayyaara.svg',
  'assets/words/seq-breakfast.svg',
  'assets/words/seq-cake.svg',
  'assets/words/seq-chick.svg',
  'assets/words/seq-egg.svg',
  'assets/words/seq-flower.svg',
  'assets/words/seq-hatch.svg',
  'assets/words/seq-plant.svg',
  'assets/words/seq-plate.svg',
  'assets/words/seq-slice.svg',
  'assets/words/seq-sprout.svg',
  'assets/words/seq-wake.svg',
  'assets/words/seq-wash.svg',
  'assets/words/sinn.svg',
  'assets/words/taaira.svg',
  'assets/words/usfoor.svg',
  'assets/words/zahra.svg'
]);

self.addEventListener('install', (event) => {
  event.waitUntil(install());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(activate());
});

// Read only: tells a page which cache (and so which build) this worker serves. Diag shows it and
// js/sw-update.js uses it to reload into a new version once per tab session.
self.addEventListener('message', (event) => {
  const data = event ? event.data : null;
  const port = event && event.ports ? event.ports[0] : null;
  if (!data || data.type !== VERSION_MESSAGE || !port || typeof port.postMessage !== 'function') {
    return;
  }
  port.postMessage({ type: VERSION_MESSAGE, cacheName: CACHE_NAME });
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (!request || request.method !== 'GET') {
    return;
  }
  let url;
  try {
    url = new URL(request.url);
  } catch {
    return;
  }
  if (url.origin !== self.location.origin) {
    return;
  }
  event.respondWith(respond(request));
});

function isNavigation(request) {
  return request.mode === 'navigate' || request.destination === 'document';
}

async function install() {
  const staging = await caches.open(STAGING_CACHE_NAME);
  try {
    for (const url of PRECACHE) {
      const response = await fetch(url, { cache: 'reload' });
      if (!response || !response.ok) {
        throw new Error(`precache-failed:${url}`);
      }
      await staging.put(url, response.clone ? response.clone() : response);
    }

    const cache = await caches.open(CACHE_NAME);
    for (const url of PRECACHE) {
      const response = await staging.match(url);
      if (!response) {
        throw new Error(`precache-missing:${url}`);
      }
      await cache.put(url, response.clone ? response.clone() : response);
    }
  } catch (error) {
    await caches.delete(STAGING_CACHE_NAME);
    throw error;
  }
  await caches.delete(STAGING_CACHE_NAME);
  // Only a complete install gets here: every PRECACHE entry is stored. Take over now instead of
  // waiting for every tab of the app to close. A failed install threw above and never reaches this.
  await self.skipWaiting();
}

async function activate() {
  const names = await caches.keys();
  const ours = names.filter(
    (name) => name.startsWith(CACHE_PREFIX) && name !== CACHE_NAME,
  );
  await Promise.all(ours.map((name) => caches.delete(name)));
  if (self.clients && typeof self.clients.claim === 'function') {
    await self.clients.claim();
  }
}

async function respond(request) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request);
  if (cached) {
    return cached;
  }

  if (isNavigation(request)) {
    const index = await cache.match(INDEX_URL);
    if (index) {
      return index;
    }
  }

  try {
    const response = await fetch(request);
    if (response && response.ok) {
      await cache.put(request, response.clone ? response.clone() : response);
    }
    return response;
  } catch (error) {
    if (isNavigation(request)) {
      const index = await cache.match(INDEX_URL);
      if (index) {
        return index;
      }
    }
    throw error;
  }
}
