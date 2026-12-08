import { canonicalNumber, extractNumbers } from "../stories/consistency";

/**
 * Every quantity a text states, as a comparable value: "10,000", "10k", "10 thousand" and
 * "ten thousand" are all "10000"; "10 million" is not. Spelled-out numbers count too ("six
 * weeks"), except the counts a restructure is meant to add ("two reasons", "three steps") and a
 * bare "one", which is mostly not a quantity ("the one thing").
 */

const UNITS: Record<string, number> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
};
const TENS: Record<string, number> = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
const SCALES: Record<string, number> = { thousand: 1e3, million: 1e6, billion: 1e9 };

/** Nouns after a spelled count that make it structure, not a fact. */
const STRUCTURE = new Set(["reasons", "reason", "things", "thing", "steps", "step", "points", "point", "parts", "part", "ways", "areas", "questions", "lessons", "ideas", "changes", "options", "sides", "halves"]);

const SCALE_VALUE: Record<string, number> = { K: 1e3, M: 1e6, B: 1e9 };

const fmt = (n: number) => String(Math.round(n * 1000) / 1000);

function fromDigits(text: string): string[] {
  const out: string[] = [];
  for (const raw of extractNumbers(text)) {
    const c = canonicalNumber(raw);
    const m = /^(\d+(?:\.\d+)?)([KMBX])?$/.exec(c);
    if (!m) out.push(c);
    else if (m[2] === "X") out.push(`${m[1]}x`);
    else out.push(fmt(Number(m[1]) * (m[2] ? SCALE_VALUE[m[2]] : 1)));
  }
  for (const y of text.match(/(?<![\p{L}\p{N}.,])(?:19|20)\d{2}(?![\p{L}\p{N}])/gu) ?? []) out.push(y);
  return out;
}

function fromWords(text: string): string[] {
  const words = text.toLowerCase().replace(/-/g, " ").match(/[a-z]+/g) ?? [];
  const out: string[] = [];
  let i = 0;
  while (i < words.length) {
    const w = words[i];
    const startsWithA = w === "a" && SCALES[words[i + 1]] !== undefined;
    if (!(w in UNITS) && !(w in TENS) && !startsWithA) {
      i++;
      continue;
    }
    let total = 0;
    let current = startsWithA ? 1 : 0;
    let scaled = false;
    let j = startsWithA ? i + 1 : i;
    for (; j < words.length; j++) {
      const t = words[j];
      if (t in UNITS) current += UNITS[t];
      else if (t in TENS) current += TENS[t];
      else if (t === "hundred") current = (current || 1) * 100;
      else if (t in SCALES) {
        total += (current || 1) * SCALES[t];
        current = 0;
        scaled = true;
      } else if (t === "and" && (words[j + 1] in UNITS || words[j + 1] in TENS)) continue;
      else break;
    }
    const value = total + current;
    const next = words[j] ?? "";
    const isBareOne = value === 1 && !scaled;
    if (!isBareOne && !STRUCTURE.has(next)) out.push(fmt(value));
    i = j;
  }
  return out;
}

export function quantities(text: string): Set<string> {
  return new Set([...fromDigits(text), ...fromWords(text)]);
}

/** Quantities the rewrite states that the transcript never did. */
export function inventedQuantities(rewrite: string, transcript: string): string[] {
  const said = quantities(transcript);
  return [...quantities(rewrite)].filter((q) => !said.has(q));
}
