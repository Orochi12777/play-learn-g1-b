// Recorded voice clips (docs/audio/manifest.json). The ONE normal form used for
// every lookup: Unicode NFC, trimmed, inner white space collapsed to one space,
// trailing . ! ? ؟ ، , … (any number, with any spaces between) dropped. Vowel
// marks are kept, so مَ, مُ and a bare م stay three different phrases.
const TRAILING_PUNCTUATION = /[.!?؟،,…\s]+$/u;

export function normalise(text) {
  if (typeof text !== 'string') {
    return '';
  }
  return text
    .normalize('NFC')
    .trim()
    .replace(/\s+/gu, ' ')
    .replace(TRAILING_PUNCTUATION, '');
}

// Returns text -> { file, seconds } | null, for audio.setSource().
export function createClipLookup(manifest) {
  const byText = new Map();
  const clips = manifest && Array.isArray(manifest.clips) ? manifest.clips : [];
  for (const clip of clips) {
    if (
      !clip ||
      typeof clip.text !== 'string' ||
      typeof clip.file !== 'string' ||
      !clip.file.trim()
    ) {
      continue;
    }
    const key = normalise(clip.text);
    if (!key || byText.has(key)) {
      continue;
    }
    const seconds = Number(clip.seconds);
    byText.set(key, {
      file: clip.file,
      seconds: Number.isFinite(seconds) && seconds > 0 ? seconds : null,
    });
  }
  return function lookup(text) {
    const key = normalise(text);
    if (!key) {
      return null;
    }
    const hit = byText.get(key);
    return hit ? { file: hit.file, seconds: hit.seconds } : null;
  };
}
