const ARABIC_LETTER = /^[\u0621-\u064a]$/;
const MARKS = /[\u064b-\u0652\u0670\u0640]/;
const LONG_VOWELS = new Set(['ا', 'و', 'ي']);
const FATHA = '\u064e';

// A lone letter is never given to the device voice: it would be named. A
// consonant is sounded with its fatha. A long-vowel letter carries no sound on
// its own, so it is not spoken at all. Anything that is already a word stays a
// word (and anything already marked stays as it was written).
export function spokenLetter(letter) {
  if (typeof letter !== 'string') {
    return null;
  }
  const value = letter.trim();
  if (!value) {
    return null;
  }
  if (Array.from(value).length !== 1) {
    return value;
  }
  if (MARKS.test(value) || !ARABIC_LETTER.test(value)) {
    return value;
  }
  if (LONG_VOWELS.has(value)) {
    return null;
  }
  return `${value}${FATHA}`;
}

export function spokenText(text) {
  return spokenLetter(text);
}

export function choiceSpeech(question, choice) {
  if (choice && typeof choice.letter === 'string') {
    return spokenLetter(choice.letter);
  }
  if (choice && typeof choice.text === 'string') {
    return spokenLetter(choice.text);
  }
  if (question && question.prompt && typeof question.prompt.text === 'string') {
    return question.prompt.text;
  }
  if (question && question.word && typeof question.word.text === 'string') {
    return question.word.text;
  }
  return null;
}

export function tileSpeech(tile) {
  if (!tile) {
    return null;
  }
  if (typeof tile.letter === 'string') {
    return spokenLetter(tile.letter);
  }
  if (typeof tile.text === 'string') {
    return spokenLetter(tile.text);
  }
  return null;
}
