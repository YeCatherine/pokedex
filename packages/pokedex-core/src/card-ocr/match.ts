/**
 * Card reader: turn what an OCR engine read off a photo of a trading card
 * into a species. Platform-free; the web app feeds it Tesseract.js lines and
 * the phone feeds it Vision / ML Kit lines, in the same shape.
 *
 * The name is the largest text near the top of the card. It is normalised
 * (case, accents, punctuation, look-alike letters from other scripts) and
 * matched against every species name in every UI language with an edit
 * distance that charges less for letters OCR is known to confuse. HP and
 * the printed national number never pick a species on their own; they only
 * break a tie between names that read equally well. When the read is weak
 * or ambiguous the answer is "unsure" with the best few candidates, never a
 * confident wrong guess.
 */
import { cardNames } from './names';

export interface OcrBox {
  /** Left, top, width and height as fractions (0–1) of the image. */
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface OcrLine {
  text: string;
  box: OcrBox;
  /** The engine's confidence, 0–1 (Tesseract reports 0–100: divide by 100). */
  confidence: number;
}

export interface CardCandidate {
  speciesId: number;
  /** The name as written in the table, in `locale`. */
  name: string;
  locale: string;
  /** 0–1: how well the read matches the name, less a little for smaller lines. */
  score: number;
}

export interface CardMatch {
  /** match: confident; unsure: candidates worth showing, but ask; none: nothing usable read. */
  status: 'match' | 'unsure' | 'none';
  /** Best first, one per species, at most `limit`. Empty when status is none. */
  candidates: CardCandidate[];
  /** The printed HP, when one was read. */
  hp?: number;
  /** The printed national Pokédex number ("No. 025"), when one was read. */
  number?: number;
}

/** Species names per language: the shape of the web app's species-names.json. */
export interface NameTable {
  version: 1;
  languages: string[];
  /** Species number -> one name per entry of `languages`. */
  names: Record<string, string[]>;
}

export interface CardMatchOptions {
  /** The names to match against; defaults to the 1,025 species in every UI language. */
  names?: NameTable;
  /** Lines whose centre lies above this fraction of the image height may hold the name. Default 0.3. */
  topBand?: number;
  /** How many of the tallest top-band lines to try as the name. Default 3. */
  nameLines?: number;
  /** Lines below this OCR confidence are ignored. Default 0.3. */
  minConfidence?: number;
  /** A best score at or above this is a match (if nothing ties it). Default 0.8. */
  matchThreshold?: number;
  /** Candidates must score above this; below it the answer is none. Default 0.55. */
  unsureThreshold?: number;
  /** Candidates closer than this to the best one count as a tie. Default 0.08. */
  margin?: number;
  /** How many candidates to return. Default 3. */
  limit?: number;
  /** When several languages spell a name the same, report this one (e.g. the UI language). */
  locale?: string;
  /** A species' typical HP, if the caller knows it; lets the printed HP break a tie. */
  hpOf?: (speciesId: number) => number | undefined;
}

// --- normalisation --------------------------------------------------------

/** Cyrillic and Greek letters that look like Latin ones; OCR mixes them into Latin words. */
const LOOKALIKES: Record<string, string> = {
  а: 'a',
  в: 'b',
  е: 'e',
  ё: 'e',
  к: 'k',
  м: 'm',
  н: 'h',
  о: 'o',
  р: 'p',
  с: 'c',
  т: 't',
  у: 'y',
  х: 'x',
  і: 'i',
  ј: 'j',
  ѕ: 's',
  α: 'a',
  β: 'b',
  ε: 'e',
  ι: 'i',
  κ: 'k',
  ν: 'v',
  ο: 'o',
  ρ: 'p',
  τ: 't',
  υ: 'u',
  χ: 'x'
};

const LATIN_WITH_MARKS = /[\u00c0-\u024f\u1e00-\u1eff]/;
const KEEP = /[\p{L}\p{N}♀♂]/u;

/**
 * The comparable form of a name: lower case, Latin accents dropped, only
 * letters, digits and the gender signs kept. Kana and hangul are left whole:
 * a voicing mark changes the name (カ is not ガ).
 */
export const normalizeName = (text: string): string => {
  let out = '';
  for (const raw of text.normalize('NFKC').toLowerCase()) {
    const ch = LOOKALIKES[raw] ?? raw;
    const base = LATIN_WITH_MARKS.test(ch) ? ch.normalize('NFD').replace(/[\u0300-\u036f]/g, '') : ch;
    for (const c of base) if (KEEP.test(c)) out += c;
  }
  return out;
};

// --- distance -------------------------------------------------------------

/** Pairs OCR engines confuse; each costs half an edit. */
const CONFUSABLE_PAIRS = [
  'uv',
  'o0',
  'l1',
  'i1',
  'il',
  's5',
  'b8',
  'ec',
  'nh',
  // Small and full-size kana.
  'ァア',
  'ィイ',
  'ゥウ',
  'ェエ',
  'ォオ',
  'ッツ',
  'ャヤ',
  'ュユ',
  'ョヨ',
  'ぁあ',
  'ぃい',
  'ぅう',
  'ぇえ',
  'ぉお',
  'っつ',
  'ゃや',
  'ゅゆ',
  'ょよ',
  // Katakana and the kanji they look like.
  'ー一',
  'ロ口',
  'カ力',
  'エ工',
  'ニ二',
  'ト卜',
  'ハ八',
  'タ夕'
];
/** For each code point that has look-alikes, the code points it is confused with. */
const CONFUSABLE = new Map<number, number[]>();
for (const pair of CONFUSABLE_PAIRS) {
  const [a, b] = Array.from(pair, (c) => c.codePointAt(0) as number);
  CONFUSABLE.set(a, [...(CONFUSABLE.get(a) ?? []), b]);
  CONFUSABLE.set(b, [...(CONFUSABLE.get(b) ?? []), a]);
}

const substitutionCost = (a: number, b: number): number => {
  if (a === b) return 0;
  const partners = CONFUSABLE.get(a);
  return partners !== undefined && partners.includes(b) ? 0.5 : 1;
};

const codes = (text: string): number[] => Array.from(text, (c) => c.codePointAt(0) as number);

/** Reused rows for the distance table, so a card read allocates almost nothing. */
let rowA = new Float64Array(16);
let rowB = new Float64Array(16);
let rowC = new Float64Array(16);

/**
 * Distance between code-point arrays; gives up and returns limit + 1 as soon
 * as every cell of a row is over `limit`.
 */
const distanceCodes = (s: readonly number[], t: readonly number[], limit = Infinity): number => {
  const n = s.length;
  const m = t.length;
  if (n === 0) return m;
  if (m === 0) return n;
  if (rowA.length <= m) {
    rowA = new Float64Array(m + 1);
    rowB = new Float64Array(m + 1);
    rowC = new Float64Array(m + 1);
  }
  let before = rowA;
  let prev = rowB;
  let cur = rowC;
  for (let j = 0; j <= m; j++) prev[j] = j;
  for (let i = 1; i <= n; i++) {
    cur[0] = i;
    let rowMin = i;
    const si = s[i - 1];
    const sPrev = i > 1 ? s[i - 2] : -1;
    for (let j = 1; j <= m; j++) {
      const tj = t[j - 1];
      let best = prev[j - 1] + (si === tj ? 0 : substitutionCost(si, tj));
      const up = prev[j] + 1;
      if (up < best) best = up;
      const left = cur[j - 1] + 1;
      if (left < best) best = left;
      if (j > 1 && si === t[j - 2] && sPrev === tj) {
        const swap = before[j - 2] + 1;
        if (swap < best) best = swap;
      }
      cur[j] = best;
      if (best < rowMin) rowMin = best;
    }
    if (rowMin > limit) return limit + 1;
    const spare = before;
    before = prev;
    prev = cur;
    cur = spare;
  }
  return prev[m];
};

/**
 * Edit distance between two normalised strings (by code point): insert,
 * delete and substitute cost 1, a swap of neighbours costs 1, and a
 * substitution between letters OCR confuses costs 0.5.
 */
export const ocrDistance = (a: string, b: string): number => distanceCodes(codes(a), codes(b));

/** The most edits a name of this length may need and still be a candidate. */
const maxEdits = (length: number) => Math.max(1, Math.floor(length / 2));

/** Names this short must be read exactly to count as a match. */
const SHORT_NAME = 3;

// --- HP and number --------------------------------------------------------

/** HP is printed as "HP 60", "60 HP", or with the label in French (PV), German (KP), Italian/Spanish (PS). */
const HP_PATTERN = /\b(?:HP|PV|KP|PS)\s*(\d{2,3})\b|\b(\d{2,3})\s*(?:HP|PV|KP|PS)\b/gi;
/** The national number: "No. 025", "NO.0025", "Nr. 25", "#0132", "N° 25". */
const NUMBER_PATTERN = /(?:\bN[Oo]\.?|\bNr\.?|#|\bN[°º]\.?)\s*0*(\d{1,4})\b/g;
const SPECIES_COUNT_MAX = 1025;

/** The printed HP, if any line has one. */
export const parseHp = (lines: readonly OcrLine[]): number | undefined => {
  for (const { text } of lines) {
    for (const m of text.matchAll(HP_PATTERN)) {
      const hp = Number(m[1] ?? m[2]);
      if (hp >= 10 && hp <= 400) return hp;
    }
  }
  return undefined;
};

/** The printed national Pokédex number, if any line has a plausible one. */
export const parseNumber = (lines: readonly OcrLine[]): number | undefined => {
  for (const { text } of lines) {
    for (const m of text.matchAll(NUMBER_PATTERN)) {
      const n = Number(m[1]);
      if (n >= 1 && n <= SPECIES_COUNT_MAX) return n;
    }
  }
  return undefined;
};

/**
 * The small print that names another species: "Evolves from Gastly" in each
 * UI language, by the part of the words OCR rarely loses (after
 * normalizeName, so without accents or spaces). No species name contains one.
 */
const EVOLVES_FROM = /evol(?:v|ut|uc)|entwickelt|進化|进化|진화/;

// --- the name index -------------------------------------------------------

interface IndexEntry {
  speciesId: number;
  norm: string;
  codes: number[];
  length: number;
  /** Every spelling (and its locale) that normalises to `norm`, in table order. */
  spellings: { name: string; locale: string }[];
}

interface NameIndex {
  entries: IndexEntry[];
  /** How many distinct grams each entry has (see gramsOf). */
  gramCounts: Uint16Array;
  /** Gram -> the entries that contain it. */
  postings: Map<string, number[]>;
  /** Scratch counter per entry, reset after every lookup. */
  shared: Uint16Array;
}

/** Latin letters and digits are too common alone to say anything; other scripts' single characters do. */
const INFORMATIVE_ALONE = /[^\p{Script=Latin}\p{N}]/u;

/**
 * The grams that shortlist names before the exact distance is computed:
 * every pair of neighbours with the word edges marked, plus single
 * characters of scripts with large alphabets (kana, hangul, hanzi).
 */
const gramsOf = (chars: readonly string[]): Set<string> => {
  const grams = new Set<string>();
  const padded = ['^', ...chars, '$'];
  for (let i = 0; i + 1 < padded.length; i++) grams.add(padded[i] + padded[i + 1]);
  for (const c of chars) if (INFORMATIVE_ALONE.test(c)) grams.add(c);
  return grams;
};

const indexes = new WeakMap<NameTable, NameIndex>();

const indexOf = (table: NameTable): NameIndex => {
  const cached = indexes.get(table);
  if (cached) return cached;
  const byKey = new Map<string, IndexEntry>();
  for (const [id, row] of Object.entries(table.names)) {
    row.forEach((name, column) => {
      const norm = normalizeName(name);
      if (!norm) return;
      const key = `${id}\u0000${norm}`;
      let entry = byKey.get(key);
      if (!entry) {
        const cps = codes(norm);
        entry = { speciesId: Number(id), norm, codes: cps, length: cps.length, spellings: [] };
        byKey.set(key, entry);
      }
      entry.spellings.push({ name, locale: table.languages[column] });
    });
  }
  const entries = [...byKey.values()];
  const gramCounts = new Uint16Array(entries.length);
  const postings = new Map<string, number[]>();
  entries.forEach((entry, i) => {
    const grams = gramsOf([...entry.norm]);
    gramCounts[i] = grams.size;
    for (const g of grams) {
      const list = postings.get(g);
      if (list) list.push(i);
      else postings.set(g, [i]);
    }
  });
  const index = { entries, gramCounts, postings, shared: new Uint16Array(entries.length) };
  indexes.set(table, index);
  return index;
};

/** How many names get the exact (slower) distance for each piece of text read. */
const SHORTLIST = 64;

/** The entries sharing the most grams with `chars`, relative to both lengths (Dice), best first. */
const shortlist = (index: NameIndex, chars: readonly string[]): IndexEntry[] => {
  const grams = gramsOf(chars);
  const touched: number[] = [];
  for (const g of grams) {
    const list = index.postings.get(g);
    if (!list) continue;
    for (const i of list) {
      if (index.shared[i] === 0) touched.push(i);
      index.shared[i]++;
    }
  }
  const scored = touched.map((i) => ({ i, dice: (2 * index.shared[i]) / (grams.size + index.gramCounts[i]) }));
  for (const i of touched) index.shared[i] = 0;
  scored.sort((a, b) => b.dice - a.dice);
  return scored.slice(0, SHORTLIST).map(({ i }) => index.entries[i]);
};

// --- matching -------------------------------------------------------------

/** Candidate name strings from one line: runs of one to three words, HP and number taken out. */
const windowsOf = (text: string): string[] => {
  const words = text
    .replace(HP_PATTERN, ' ')
    .replace(NUMBER_PATTERN, ' ')
    .split(/\s+/)
    .map(normalizeName)
    .filter(Boolean);
  const out = new Set<string>();
  for (let start = 0; start < words.length; start++) {
    for (let end = start + 1; end <= Math.min(words.length, start + 3); end++) {
      out.add(words.slice(start, end).join(''));
    }
  }
  return [...out];
};

interface Scored {
  entry: IndexEntry;
  score: number;
  exact: boolean;
}

/** How much a line's score drops for each taller line above it in size order. */
const RANK_PENALTY = 0.1;

const pickSpelling = (entry: IndexEntry, locale?: string) =>
  entry.spellings.find((s) => s.locale === locale) ?? entry.spellings[0];

/** Of tied candidates, the one the printed number or HP points at, if exactly one. */
const breakTie = (
  tied: Scored[],
  number: number | undefined,
  hp: number | undefined,
  hpOf: CardMatchOptions['hpOf']
): Scored | undefined => {
  if (number !== undefined) {
    const hit = tied.find((c) => c.entry.speciesId === number);
    if (hit) return hit;
  }
  if (hp !== undefined && hpOf) {
    const gaps = tied
      .map((c) => ({ c, typical: hpOf(c.entry.speciesId) }))
      .filter((g): g is { c: Scored; typical: number } => typeof g.typical === 'number')
      .map(({ c, typical }) => ({ c, gap: Math.abs(typical - hp) }))
      .sort((a, b) => a.gap - b.gap);
    if (gaps.length && (gaps.length === 1 || gaps[0].gap < gaps[1].gap)) return gaps[0].c;
  }
  return undefined;
};

/** Reads the species off a card from its OCR lines. */
export const matchCardText = (lines: readonly OcrLine[], options: CardMatchOptions = {}): CardMatch => {
  const {
    topBand = 0.3,
    nameLines = 3,
    minConfidence = 0.3,
    matchThreshold = 0.8,
    unsureThreshold = 0.55,
    margin = 0.08,
    limit = 3,
    locale,
    hpOf
  } = options;
  const trusted = lines.filter((l) => l.confidence >= minConfidence && l.text.trim());
  const topFirst = [...trusted].sort((a, b) => a.box.y - b.box.y);
  const hp = parseHp(topFirst);
  const number = parseNumber(topFirst);
  const extras = { ...(hp !== undefined && { hp }), ...(number !== undefined && { number }) };
  const none: CardMatch = { status: 'none', candidates: [], ...extras };

  const index = indexOf(options.names ?? cardNames());

  const nameCandidates = trusted
    .filter((l) => l.box.y + l.box.h / 2 <= topBand && !EVOLVES_FROM.test(normalizeName(l.text)))
    .sort((a, b) => b.box.h - a.box.h)
    .slice(0, nameLines);

  const best = new Map<number, Scored>();
  nameCandidates.forEach((l, rank) => {
    for (const window of windowsOf(l.text)) {
      const chars = [...window];
      const wcodes = codes(window);
      const length = wcodes.length;
      for (const entry of shortlist(index, chars)) {
        const allowed = maxEdits(entry.length);
        if (Math.abs(entry.length - length) > allowed) continue;
        const distance = distanceCodes(wcodes, entry.codes, allowed);
        if (distance > allowed) continue;
        const score = (1 - distance / Math.max(length, entry.length)) * (1 - RANK_PENALTY * rank);
        const seen = best.get(entry.speciesId);
        if (!seen || score > seen.score) best.set(entry.speciesId, { entry, score, exact: distance === 0 });
      }
    }
  });

  const ranked = [...best.values()].filter((c) => c.score > unsureThreshold).sort((a, b) => b.score - a.score);
  if (!ranked.length) return none;

  const tied = ranked.filter((c) => ranked[0].score - c.score < margin);
  let clear = tied.length === 1;
  if (!clear) {
    const winner = breakTie(tied, number, hp, hpOf);
    if (winner) {
      ranked.splice(ranked.indexOf(winner), 1);
      ranked.unshift(winner);
      clear = true;
    }
  }
  const top = ranked[0];
  const readWell = top.exact || top.entry.length > SHORT_NAME;
  const status = clear && readWell && top.score >= matchThreshold ? 'match' : 'unsure';

  const candidates = ranked.slice(0, limit).map(({ entry, score }) => {
    const spelling = pickSpelling(entry, locale);
    return {
      speciesId: entry.speciesId,
      name: spelling.name,
      locale: spelling.locale,
      score: Math.round(score * 1000) / 1000
    };
  });
  return { status, candidates, ...extras };
};
