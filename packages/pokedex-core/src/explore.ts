/**
 * Explore's smart faceted search: platform-free, so the web app and the
 * Expo app share it.
 *
 * - parse() reads a free-text query into facet values ("lightning" -> type
 *   electric, "gen 1", "kanto", "golden" -> colour yellow, "tiny"), looks-like
 *   hints ("mouse-like", "like a cat") and the remaining words. Every
 *   interpretation records where it sits in the query, so the UI can show it
 *   as a removable chip and removeInterpretation() can drop exactly those words.
 * - run() applies the facets (OR inside a facet, AND across facets), ranks the
 *   remaining words lexically (name prefix, substring and typos first, then
 *   genus, type, colour, shape, habitat and text, rare words weighing more)
 *   and computes disjunctive facet counts: each facet's counts apply every
 *   other active facet but not its own, so a person sees what ticking another
 *   value would add.
 *
 * Values come from the catalogue itself (the visual index), so a catalogue
 * with its own types (the offline fixtures' "ember", "spark") works too: a
 * fire word means that catalogue's fire type when it has no "fire".
 */
import { editDistance, sizeClass, visualTerms, type VisualEntry } from './visual';

export type FacetId = 'type' | 'color' | 'shape' | 'size' | 'gen' | 'habitat' | 'captured';

/** Display order of the facets. */
export const FACET_IDS: FacetId[] = ['type', 'color', 'shape', 'size', 'gen', 'habitat', 'captured'];

/** An entry of the visual index; catalogue species the index lacks have only id and name. */
export type ExploreEntry = Pick<VisualEntry, 'id' | 'name'> & Partial<Omit<VisualEntry, 'id' | 'name'>>;

/** Selected values per facet, e.g. { type: ['electric', 'fire'], gen: ['1'] }. */
export type FacetSelection = Partial<Record<FacetId, string[]>>;

/** Count per value for every facet; values with no species are left out. */
export type FacetCounts = Record<FacetId, Record<string, number>>;

export interface Interpretation {
  kind: FacetId | 'like';
  /** The facet value ("electric", "1", "waters-edge") or, for "like", the word to look like ("mouse"). */
  value: string;
  /** Where the words sit in the raw query: raw.slice(start, end). */
  start: number;
  end: number;
}

export interface ParsedQuery {
  raw: string;
  /** "#25" or "25": jump to that species. */
  number?: number;
  interpreted: Interpretation[];
  /** Remaining words that rank results (stop words dropped, lightly stemmed); looks-like words included. */
  words: string[];
  /** Words that start a species name ("pika"): a name search, not a description. */
  nameWords: string[];
}

/* Generations ------------------------------------------------------------ */

export const GENERATIONS: Array<{ gen: number; region: string; first: number; last: number }> = [
  { gen: 1, region: 'kanto', first: 1, last: 151 },
  { gen: 2, region: 'johto', first: 152, last: 251 },
  { gen: 3, region: 'hoenn', first: 252, last: 386 },
  { gen: 4, region: 'sinnoh', first: 387, last: 493 },
  { gen: 5, region: 'unova', first: 494, last: 649 },
  { gen: 6, region: 'kalos', first: 650, last: 721 },
  { gen: 7, region: 'alola', first: 722, last: 809 },
  { gen: 8, region: 'galar', first: 810, last: 905 },
  { gen: 9, region: 'paldea', first: 906, last: 1025 }
];

/** Generation of a national dex number, or undefined outside 1..1025. */
export const generationOf = (id: number): number | undefined =>
  GENERATIONS.find((g) => id >= g.first && id <= g.last)?.gen;

/* Sizes ------------------------------------------------------------------ */

export type SizeBucket = 'tiny' | 'small' | 'medium' | 'large' | 'huge';
export const SIZE_BUCKETS: SizeBucket[] = ['tiny', 'small', 'medium', 'large', 'huge'];

/**
 * Size bucket from height in decimetres, the same classes Describe uses:
 * tiny under 0.4 m, small under 0.8 m, medium under 1.5 m, large under
 * 2.5 m, huge from 2.5 m. On the real catalogue that is roughly 10 / 25 /
 * 30 / 20 / 15 per cent of species.
 */
export const sizeBucket = (heightDm: number): SizeBucket => {
  const size = sizeClass(heightDm);
  return size === 'medium-sized' ? 'medium' : size;
};

/* Vocabulary ------------------------------------------------------------- */

/** The 18 PokeAPI types in the games' order. */
export const TYPE_ORDER = [
  'normal',
  'fire',
  'water',
  'electric',
  'grass',
  'ice',
  'fighting',
  'poison',
  'ground',
  'flying',
  'psychic',
  'bug',
  'rock',
  'ghost',
  'dragon',
  'dark',
  'steel',
  'fairy'
];

/** Words for each type. A catalogue whose type is named by one of the words (fixtures: "ember", "spark") gets it. */
const TYPE_WORDS: Record<string, string[]> = {
  normal: ['normal', 'ordinary'],
  fire: ['fire', 'flame', 'flames', 'fiery', 'blaze', 'blazing', 'burning', 'ember', 'embers', 'lava', 'magma'],
  water: ['water', 'aquatic', 'watery'],
  electric: [
    'electric',
    'electricity',
    'lightning',
    'thunder',
    'spark',
    'sparks',
    'sparky',
    'static',
    'volt',
    'voltage',
    'shock'
  ],
  grass: ['grass', 'grassy', 'plant', 'leaf', 'leafy', 'flower', 'vine'],
  ice: ['ice', 'icy', 'frost', 'frosty', 'frozen', 'snow', 'crystal'],
  fighting: ['fighting', 'fighter', 'martial'],
  poison: ['poison', 'poisonous', 'toxic', 'venom', 'venomous'],
  ground: ['ground', 'earth', 'soil', 'dirt', 'mud', 'sand'],
  flying: ['flying', 'air', 'sky', 'wind'],
  psychic: ['psychic', 'telepathic'],
  bug: ['bug', 'insect'],
  rock: ['rock', 'rocky', 'stone', 'boulder'],
  ghost: ['ghost', 'ghostly', 'spirit', 'phantom', 'spooky'],
  dragon: ['dragon', 'draconic'],
  dark: ['dark', 'shadow', 'shade', 'evil'],
  steel: ['steel', 'metal', 'metallic', 'iron'],
  fairy: ['fairy', 'fae']
};

const COLOR_WORDS: Record<string, string[]> = {
  black: ['black', 'ebony'],
  blue: ['blue', 'navy', 'teal', 'cyan', 'turquoise', 'azure'],
  brown: ['brown', 'beige', 'tan', 'bronze'],
  gray: ['gray', 'grey', 'silver'],
  green: ['green', 'emerald', 'lime'],
  pink: ['pink', 'rose', 'magenta'],
  purple: ['purple', 'violet', 'lilac', 'lavender', 'indigo'],
  red: ['red', 'orange', 'scarlet', 'crimson'],
  white: ['white', 'ivory', 'snowy'],
  yellow: ['yellow', 'gold', 'golden', 'blond', 'lemon']
};

/** Only explicit body-shape words filter; animal nouns ("bird", "snake") rank instead. */
const SHAPE_WORDS: Record<string, string[]> = {
  ball: ['ball', 'round', 'spherical', 'ball-shaped'],
  squiggle: ['squiggle', 'serpentine'],
  quadruped: ['quadruped', 'four-legged'],
  wings: ['winged', 'wings'],
  tentacles: ['tentacles', 'tentacled'],
  humanoid: ['humanoid'],
  upright: ['upright', 'bipedal', 'two-legged'],
  blob: ['blob', 'blobby', 'shapeless'],
  armor: ['armor', 'armored', 'armoured'],
  'bug-wings': ['bug-wings']
};

const HABITAT_WORDS: Record<string, string[]> = {
  cave: ['cave', 'caves', 'cavern', 'underground'],
  forest: ['forest', 'forests', 'woods', 'jungle'],
  grassland: ['grassland', 'grasslands', 'meadow', 'field', 'fields', 'plains'],
  mountain: ['mountain', 'mountains', 'peak'],
  sea: ['sea', 'ocean', 'marine'],
  urban: ['urban', 'city', 'town'],
  'waters-edge': ['waters-edge', 'pond', 'lake', 'river', 'shore'],
  'rough-terrain': ['rough-terrain']
};

const SIZE_WORDS: Record<SizeBucket, string[]> = {
  tiny: ['tiny', 'mini', 'minuscule'],
  small: ['small', 'little'],
  medium: ['medium', 'medium-sized'],
  large: ['large', 'big'],
  huge: ['huge', 'giant', 'enormous', 'massive', 'gigantic']
};

const ROMAN: Record<string, number> = { i: 1, ii: 2, iii: 3, iv: 4, v: 5, vi: 6, vii: 7, viii: 8, ix: 9 };
const REGIONS: Record<string, number> = Object.fromEntries(GENERATIONS.map((g) => [g.region, g.gen]));

/**
 * Words that also count as these when ranking (exact feature match only).
 * Genus is often a near word: Growlithe is the Puppy, Boltund the Dog.
 */
const ALSO: Record<string, string[]> = {
  dog: ['puppy', 'hound', 'canine', 'pup'],
  puppy: ['dog', 'pup'],
  cat: ['kitten', 'feline', 'catty'],
  kitten: ['cat'],
  bird: ['wings', 'fowl', 'chick', 'tiny bird'],
  snake: ['squiggle', 'serpent'],
  serpent: ['snake', 'squiggle'],
  insect: ['bug-wings', 'bug'],
  horse: ['pony', 'stallion'],
  monkey: ['chimp', 'ape'],
  turtle: ['tortoise'],
  lizard: ['salamander'],
  electric: ['spark', 'static'],
  lightning: ['electric', 'spark'],
  thunder: ['electric', 'spark']
};

const EXTRA_STOP = new Set(['type', 'types', 'gen', 'generation', 'looks', 'look', 'looking', 'please', 'ish']);
const IRREGULAR: Record<string, string> = {
  mice: 'mouse',
  geese: 'goose',
  wolves: 'wolf',
  foxes: 'fox',
  puppies: 'puppy'
};

/* Parsing ---------------------------------------------------------------- */

interface Token {
  /** Lower-case, apostrophes removed. */
  word: string;
  start: number;
  end: number;
}

const tokenize = (raw: string): Token[] =>
  Array.from(raw.matchAll(/[\p{L}\p{N}]+(?:['’][\p{L}]+)?(?:-[\p{L}\p{N}]+)*/gu)).map((m) => ({
    word: m[0].toLowerCase().replace(/['’]/g, ''),
    start: m.index ?? 0,
    end: (m.index ?? 0) + m[0].length
  }));

/** The word as a ranking term: irregular plurals, then the visual stemmer. */
const termOf = (word: string): string | undefined => termsOf(word)[0];

/** Every ranking term in a token; a hyphenated one gives one per part ("no-such-thing" -> such, thing). */
const termsOf = (word: string): string[] =>
  word
    .split('-')
    .flatMap((part) => (IRREGULAR[part] ? [IRREGULAR[part]] : EXTRA_STOP.has(part) ? [] : visualTerms(part)));

const ARTICLES = new Set(['a', 'an', 'the', 'some']);

/** Inverts word lists into word -> value, keeping only values the catalogue has. */
const lookup = (words: Record<string, string[]>, present: Set<string>): Map<string, string> => {
  const map = new Map<string, string>();
  for (const [value, list] of Object.entries(words)) if (present.has(value)) for (const w of list) map.set(w, value);
  return map;
};

/* Ranking ---------------------------------------------------------------- */

type FeatureKind = 'kind' | 'type' | 'colour' | 'shape' | 'habitat' | 'text';
const WEIGHT: Record<FeatureKind, number> = { kind: 2.5, type: 2, colour: 2, shape: 1.5, habitat: 1.5, text: 1 };

/** 1 exact, less for prefix or typo, 0 none (the same rules as Describe's word match). */
const similarity = (q: string, f: string): number => {
  if (q === f) return 1;
  // Compound genus words: "fish" in Goldfish, Jellyfish.
  if (q.length >= 4 && f.length > q.length + 2 && f.endsWith(q)) return 0.6;
  if (q.length >= 4 && f.length >= 4 && (f.startsWith(q) || q.startsWith(f))) return 0.8;
  if (q.length >= 4 && editDistance(q, f, 1) <= 1) return 0.7;
  if (q.length >= 7 && editDistance(q, f, 2) <= 2) return 0.5;
  return 0;
};

/** How well a word names the species: exact, prefix, part prefix, substring, typo. */
const nameScore = (term: string, name: string, parts: string[]): number => {
  if (term === name) return 30;
  if (name.startsWith(term)) return 20;
  if (parts.some((p) => p.startsWith(term))) return 16;
  // One or two letters only count as a name prefix: "no" is inside too many names.
  if (term.length >= 3 && name.includes(term)) return 4 + Math.min(term.length, 8);
  if (term.length >= 4) {
    const head = name.slice(0, term.length + 1);
    if (editDistance(term, name, 1) <= 1 || editDistance(term, head, 1) <= 1) return 9;
    if (term.length >= 7 && editDistance(term, name, 2) <= 2) return 7;
  }
  return 0;
};

/* The engine ------------------------------------------------------------- */

export interface ExploreRequest {
  parsed: ParsedQuery;
  /** Facets the person ticked; the parsed interpretations are added to them. */
  selected: FacetSelection;
  isCaptured?: (name: string) => boolean;
}

export interface ExploreResult {
  /** Matching species: by relevance when there are words to rank, else by number. */
  entries: ExploreEntry[];
  /** Relevance per name, for species a word matched. */
  scores: Map<string, number>;
  /** True when the order is relevance (there were words to rank). */
  ranked: boolean;
  counts: FacetCounts;
}

/** The selected facets plus the ones read from the query. */
export const activeFacets = (selected: FacetSelection, parsed: ParsedQuery): FacetSelection => {
  const out: FacetSelection = {};
  for (const id of FACET_IDS) {
    const values = new Set(selected[id] ?? []);
    for (const i of parsed.interpreted) if (i.kind === id) values.add(i.value);
    if (values.size) out[id] = Array.from(values);
  }
  return out;
};

/** The query without the words of one interpretation, whitespace tidied. */
export const removeInterpretation = (raw: string, interpretation: Pick<Interpretation, 'start' | 'end'>): string =>
  `${raw.slice(0, interpretation.start)} ${raw.slice(interpretation.end)}`
    .replace(/\s+/g, ' ')
    .replace(/\s+([,.;])/g, '$1')
    .trim();

/**
 * A description worth a written answer: something to look like, or a
 * describing word with at least one more term. Names, numbers and pure
 * facet queries ("gen 1 water") are not.
 */
export const isDescriptive = (parsed: ParsedQuery): boolean => {
  if (parsed.number !== undefined) return false;
  if (parsed.interpreted.some((i) => i.kind === 'like')) return true;
  const describing = parsed.words.filter((w) => !parsed.nameWords.includes(w));
  return describing.length > 0 && parsed.interpreted.length + parsed.words.length >= 2;
};

const emptyCounts = (): FacetCounts => ({
  type: {},
  color: {},
  shape: {},
  size: {},
  gen: {},
  habitat: {},
  captured: {}
});

/**
 * Prepares the catalogue once; parse() and run() then take a few
 * milliseconds per keystroke on 1025 species (see explore.test.ts).
 */
export const createExplore = (entries: ExploreEntry[]) => {
  const has = (pick: (e: ExploreEntry) => Array<string | null | undefined>) =>
    new Set(entries.flatMap(pick).filter((v): v is string => Boolean(v)));
  const types = has((e) => e.types ?? []);
  const colors = has((e) => [e.color]);
  const shapes = has((e) => [e.shape]);
  const habitats = has((e) => [e.habitat]);

  // A catalogue type named by a type word (fixtures' "ember") stands for that type.
  const typeWords: Record<string, string[]> = {};
  for (const [canonical, words] of Object.entries(TYPE_WORDS)) {
    const value = types.has(canonical) ? canonical : words.find((w) => types.has(w));
    if (value) typeWords[value] = words;
  }
  for (const t of Array.from(types)) typeWords[t] = Array.from(new Set([t, ...(typeWords[t] ?? [])]));
  const vocab: Array<[FacetId, Map<string, string>]> = [
    ['type', lookup(typeWords, types)],
    ['color', lookup(COLOR_WORDS, colors)],
    ['shape', lookup(SHAPE_WORDS, shapes)],
    ['habitat', lookup(HABITAT_WORDS, habitats)],
    [
      'size',
      lookup(
        SIZE_WORDS,
        has((e) => [typeof e.height === 'number' ? sizeBucket(e.height) : undefined])
      )
    ]
  ];
  const names = new Set(entries.map((e) => e.name));

  /** Facet values each species has (captured is added per run). */
  const facetValues = entries.map((e) => ({
    type: e.types ?? [],
    color: e.color ? [e.color] : [],
    shape: e.shape ? [e.shape] : [],
    size: typeof e.height === 'number' ? [sizeBucket(e.height)] : [],
    gen: generationOf(e.id) ? [String(generationOf(e.id))] : [],
    habitat: e.habitat ? [e.habitat] : []
  }));

  const genAt = (tokens: Token[], i: number): { gen: number; length: number } | undefined => {
    const word = tokens[i].word;
    if (REGIONS[word]) return { gen: REGIONS[word], length: 1 };
    const joined = /^gen(?:eration)?-?(\d+|[ivx]+)$/.exec(word);
    const next = tokens[i + 1]?.word;
    const value = joined ? joined[1] : (word === 'gen' || word === 'generation') && next ? next : undefined;
    if (value === undefined) return undefined;
    const gen = /^\d+$/.test(value) ? Number(value) : ROMAN[value];
    if (!gen || gen < 1 || gen > GENERATIONS.length) return undefined;
    return { gen, length: joined ? 1 : 2 };
  };

  const parse = (raw: string): ParsedQuery => {
    const trimmed = raw.trim();
    const number = /^#?(\d+)$/.exec(trimmed);
    if (number) return { raw, number: Number(number[1]), interpreted: [], words: [], nameWords: [] };
    const tokens = tokenize(raw);
    const interpreted: Interpretation[] = [];
    const used = new Set<number>();
    /** Tokens inside an interpretation (used also holds plain words). */
    const claimed = new Set<number>();
    const words: string[] = [];
    const span = (from: number, to: number) => ({ start: tokens[from].start, end: tokens[to].end });
    const isStop = (t?: Token) => !t || !termOf(t.word);
    // A species name is searched for, never interpreted ("Charizard", "ditto").
    const wholeName = names.has(trimmed.toLowerCase());

    for (let i = 0; i < tokens.length && !wholeName; i++) {
      if (used.has(i)) continue;
      const word = tokens[i].word;
      if (names.has(word)) {
        words.push(word);
        used.add(i);
        continue;
      }

      const gen = genAt(tokens, i);
      if (gen) {
        interpreted.push({ kind: 'gen', value: String(gen.gen), ...span(i, i + gen.length - 1) });
        for (let j = i; j < i + gen.length; j++) {
          used.add(j);
          claimed.add(j);
        }
        continue;
      }

      // "mouse-like"
      const suffixed = /^(.+)-like$/.exec(word);
      if (suffixed) {
        const like = termOf(suffixed[1]);
        if (like) {
          interpreted.push({ kind: 'like', value: like, ...span(i, i) });
          used.add(i);
          claimed.add(i);
          continue;
        }
      }

      // "like a mouse", "looks like a mouse", "mouse like creature"
      if (word === 'like') {
        let from = i;
        if (['looks', 'look', 'looking'].includes(tokens[i - 1]?.word) && !claimed.has(i - 1)) from = i - 1;
        let j = i + 1;
        while (tokens[j] && ARTICLES.has(tokens[j].word)) j++;
        let target: number | undefined;
        if (tokens[j] && !isStop(tokens[j])) target = j;
        else if (i > 0 && !claimed.has(i - 1) && !isStop(tokens[i - 1])) target = i - 1;
        if (target !== undefined) {
          const like = termOf(tokens[target].word)!;
          const first = Math.min(from, target);
          const last = Math.max(target, i);
          interpreted.push({ kind: 'like', value: like, ...span(first, last) });
          // A "like X" earlier in the words: drop it from the words already collected.
          if (target < i) words.splice(words.lastIndexOf(like), 1);
          for (let k = first; k <= last; k++) {
            used.add(k);
            claimed.add(k);
          }
          continue;
        }
      }

      // Two-word values first: "water's edge", "rough terrain", "four legged".
      const pair = tokens[i + 1] ? `${word}-${tokens[i + 1].word}` : undefined;
      const pairHit = pair ? vocab.find(([, map]) => map.has(pair)) : undefined;
      if (pairHit && pair) {
        interpreted.push({ kind: pairHit[0], value: pairHit[1].get(pair)!, ...span(i, i + 1) });
        for (const k of [i, i + 1]) {
          used.add(k);
          claimed.add(k);
        }
        continue;
      }
      const hit = vocab.find(([, map]) => map.has(word));
      if (hit) {
        interpreted.push({ kind: hit[0], value: hit[1].get(word)!, ...span(i, i) });
        used.add(i);
        claimed.add(i);
        continue;
      }
      // A hyphenated species name stays whole ("ho-oh"); other words split.
      words.push(...(names.has(word) ? [word] : termsOf(word)));
      used.add(i);
    }
    if (wholeName) words.push(trimmed.toLowerCase());
    for (const i of interpreted) if (i.kind === 'like' && !words.includes(i.value)) words.push(i.value);
    // Interpretations in query order; looks-like words rank with the rest.
    interpreted.sort((a, b) => a.start - b.start);
    const unique = Array.from(new Set(words));
    const nameWords = unique.filter((w) => entries.some((e) => e.name.startsWith(w)));
    return { raw, interpreted, words: unique, nameWords };
  };

  /* Ranking features, prepared once. */
  const prepared = entries.map((e) => {
    const features: Array<{ word: string; kind: FeatureKind }> = [
      ...visualTerms(e.genus ?? '').map((word) => ({ word, kind: 'kind' as const })),
      ...(e.types ?? []).map((word) => ({ word, kind: 'type' as const })),
      ...(e.color ? [{ word: e.color, kind: 'colour' as const }] : []),
      ...(e.shape ? [{ word: e.shape, kind: 'shape' as const }] : []),
      ...(e.habitat ? [{ word: e.habitat, kind: 'habitat' as const }] : []),
      ...visualTerms(e.text ?? '').map((word) => ({ word, kind: 'text' as const }))
    ];
    return { name: e.name.toLowerCase(), parts: e.name.toLowerCase().split('-'), features };
  });
  const df = new Map<string, number>();
  for (const { features } of prepared)
    for (const w of Array.from(new Set(features.map((f) => f.word)))) df.set(w, (df.get(w) ?? 0) + 1);
  const idf = (w: string) => Math.log(1 + entries.length / (df.get(w) ?? 1));

  // Scores per term are cached: typing "lightning mouse" re-scores only the word being typed.
  const termCache = new Map<string, Float32Array>();
  const scoreTerm = (term: string): Float32Array => {
    const cached = termCache.get(term);
    if (cached) return cached;
    const also = ALSO[term] ?? [];
    const scores = new Float32Array(entries.length);
    prepared.forEach(({ name, parts, features }, n) => {
      let best = nameScore(term, name, parts);
      for (const f of features) {
        let s = similarity(term, f.word);
        if (s < 1 && also.includes(f.word)) s = 1;
        if (s > 0) best = Math.max(best, s * WEIGHT[f.kind] * idf(f.word));
      }
      scores[n] = best;
    });
    if (termCache.size > 500) termCache.clear();
    termCache.set(term, scores);
    return scores;
  };

  const run = ({ parsed, selected, isCaptured }: ExploreRequest): ExploreResult => {
    const counts = emptyCounts();
    const scores = new Map<string, number>();
    const active = activeFacets(selected, parsed);
    const facets = FACET_IDS.filter((id) => active[id]?.length);
    const sets = facets.map((id) => new Set(active[id]));

    // Words to rank: a species must match at least one.
    let relevance: Float32Array | undefined;
    if (parsed.words.length) {
      relevance = new Float32Array(entries.length);
      for (const term of parsed.words) {
        const s = scoreTerm(term);
        for (let n = 0; n < s.length; n++) relevance[n] += s[n];
      }
    }

    const matched: number[] = [];
    const failed = new Array<number>(facets.length);
    entries.forEach((entry, n) => {
      if (parsed.number !== undefined ? entry.id !== parsed.number : relevance && relevance[n] <= 0) return;
      const values = { ...facetValues[n], captured: [isCaptured?.(entry.name) ? 'yes' : 'no'] };
      let misses = 0;
      let missed = -1;
      for (let f = 0; f < facets.length; f++) {
        const ok = values[facets[f]].some((v) => sets[f].has(v));
        failed[f] = ok ? 0 : 1;
        if (!ok) {
          misses++;
          missed = f;
          if (misses > 1) break;
        }
      }
      if (misses > 1) return;
      for (const id of FACET_IDS) {
        // An entry counts for a facet when every OTHER active facet matches.
        const f = facets.indexOf(id);
        if (misses === 1 && f !== missed) continue;
        for (const v of values[id]) counts[id][v] = (counts[id][v] ?? 0) + 1;
      }
      if (misses === 0) matched.push(n);
    });

    if (relevance) {
      const r = relevance;
      matched.sort((a, b) => r[b] - r[a] || entries[a].id - entries[b].id);
      for (const n of matched) scores.set(entries[n].name, r[n]);
    } else matched.sort((a, b) => entries[a].id - entries[b].id);

    return { entries: matched.map((n) => entries[n]), scores, ranked: Boolean(relevance), counts };
  };

  /** Values the catalogue has per facet, in display order. */
  const values: Record<FacetId, string[]> = {
    type: [
      ...TYPE_ORDER.filter((t) => types.has(t)),
      ...Array.from(types)
        .filter((t) => !TYPE_ORDER.includes(t))
        .sort()
    ],
    color: Array.from(colors).sort(),
    shape: Array.from(shapes).sort(),
    size: SIZE_BUCKETS.filter((s) => entries.some((e) => typeof e.height === 'number' && sizeBucket(e.height) === s)),
    gen: GENERATIONS.filter((g) => entries.some((e) => generationOf(e.id) === g.gen)).map((g) => String(g.gen)),
    habitat: Array.from(habitats).sort(),
    captured: ['yes', 'no']
  };

  return { parse, run, values };
};

export type Explore = ReturnType<typeof createExplore>;

export interface ExploreSearchResult {
  /** How the query was read: facets, looks-like hints, ranking words, a number. */
  interpretation: ParsedQuery;
  /** The selected facets plus the interpreted ones: what was applied. */
  active: FacetSelection;
  /** Matching species, by relevance when there were words to rank, else by number. */
  results: ExploreEntry[];
  scores: Map<string, number>;
  ranked: boolean;
  counts: FacetCounts;
  /** Values the catalogue has per facet, in display order. */
  values: Explore['values'];
}

const prepared = new WeakMap<object, Explore>();

/**
 * The local search engine in one pure call, for any surface (Explore, the
 * Smart search popup, the Expo app): an index (or its entries), a query and
 * the selected facets in; the interpretation, results and facet counts out.
 * The index is prepared once per entries array and reused.
 */
export const exploreSearch = (
  index: ExploreEntry[] | { entries: ExploreEntry[] },
  query: string,
  selected: FacetSelection = {},
  options: { isCaptured?: (name: string) => boolean } = {}
): ExploreSearchResult => {
  const entries = Array.isArray(index) ? index : index.entries;
  let engine = prepared.get(entries);
  if (!engine) {
    engine = createExplore(entries);
    prepared.set(entries, engine);
  }
  const interpretation = engine.parse(query);
  const result = engine.run({ parsed: interpretation, selected, isCaptured: options.isCaptured });
  return {
    interpretation,
    active: activeFacets(selected, interpretation),
    results: result.entries,
    scores: result.scores,
    ranked: result.ranked,
    counts: result.counts,
    values: engine.values
  };
};
