/**
 * "Describe it" search: find a creature by what it looks like.
 *
 * The index holds PokeAPI's own visual vocabularies per species (color,
 * shape, habitat, genus, one flavour text). This module turns an entry into
 * a plain description and runs the always-available tier of the search:
 * fuzzy matching with synonyms and typo tolerance, which explains every hit
 * by the features it matched. Semantic (embedding) and server RAG tiers sit
 * on top and return the same Hit shape.
 */

export interface VisualEntry {
  id: number;
  name: string;
  /** PokeAPI pokemon-color: black, blue, brown, gray, green, pink, purple, red, white, yellow. */
  color: string;
  /** PokeAPI pokemon-shape, e.g. quadruped, wings, fish, squiggle. */
  shape: string;
  /** PokeAPI pokemon-habitat; null where PokeAPI has none (most species after gen 3). */
  habitat: string | null;
  /** English genus without the trailing "Pokémon", e.g. "Mouse". */
  genus: string;
  /** One English flavour text, whitespace-normalised. */
  text: string;
  /** Decimetres and hectograms, as PokeAPI gives them. */
  height: number;
  weight: number;
  /** PokeAPI type names in slot order ("electric"); matched, never shown in the description. Absent in older indexes. */
  types?: string[];
}

export interface VisualIndex {
  version: 1;
  /** Where the entries came from, e.g. "pokeapi.co 2026-12-18" or "fixtures". */
  source: string;
  entries: VisualEntry[];
}

export type FeatureKind = 'colour' | 'shape' | 'size' | 'habitat' | 'kind' | 'type' | 'description' | 'name';

export interface Match {
  /** The word in the question. */
  term: string;
  /** The feature it matched, as written in the entry. */
  feature: string;
  kind: FeatureKind;
}

export interface VisualHit {
  entry: VisualEntry;
  score: number;
  matched: Match[];
}

const SHAPE_WORDS: Record<string, string> = {
  ball: 'round, ball-shaped body',
  squiggle: 'long, serpent-like body',
  fish: 'fish-like body with fins',
  arms: 'body with arms',
  blob: 'soft, shapeless body',
  upright: 'upright, two-legged body with a tail',
  legs: 'body with legs and no arms',
  quadruped: 'four-legged body',
  wings: 'winged, bird-like body',
  tentacles: 'body with tentacles',
  heads: 'body with several heads',
  humanoid: 'humanoid body',
  'bug-wings': 'insect body with wings',
  armor: 'armoured body'
};

const HABITAT_WORDS: Record<string, string> = {
  cave: 'caves',
  forest: 'forests',
  grassland: 'grasslands',
  mountain: 'mountains',
  rare: 'rarely seen places',
  'rough-terrain': 'rough terrain',
  sea: 'the sea',
  urban: 'towns and cities',
  'waters-edge': "the water's edge"
};

/** Size class from height in decimetres. */
export const sizeClass = (heightDm: number): 'tiny' | 'small' | 'medium-sized' | 'large' | 'huge' =>
  heightDm < 4 ? 'tiny' : heightDm < 8 ? 'small' : heightDm < 15 ? 'medium-sized' : heightDm < 25 ? 'large' : 'huge';

const display = (name: string) =>
  name.replace(/(^|-)([a-z])/g, (_m, dash: string, c: string) => (dash ? ' ' : '') + c.toUpperCase());

/** One plain-English description, built only from the entry's fields (no model), so it is reproducible. */
export const describeEntry = (e: VisualEntry): string => {
  const shape = SHAPE_WORDS[e.shape] ?? e.shape;
  const where = e.habitat ? ` Lives in ${HABITAT_WORDS[e.habitat] ?? e.habitat}.` : '';
  const article = /^[aeiou]/.test(shape) ? 'an' : 'a';
  return `${display(e.name)}: a ${sizeClass(e.height)} ${e.color} creature with ${article} ${shape} (the ${e.genus}).${where} ${e.text}`.trim();
};

/** Words that mean a PokeAPI colour, shape or habitat, mapped to the PokeAPI value. */
const SYNONYMS: Record<string, string> = {
  gold: 'yellow',
  golden: 'yellow',
  blond: 'yellow',
  lemon: 'yellow',
  orange: 'red',
  scarlet: 'red',
  crimson: 'red',
  fiery: 'red',
  navy: 'blue',
  teal: 'blue',
  cyan: 'blue',
  aqua: 'blue',
  turquoise: 'blue',
  azure: 'blue',
  grey: 'gray',
  silver: 'gray',
  ashen: 'gray',
  violet: 'purple',
  lilac: 'purple',
  lavender: 'purple',
  indigo: 'purple',
  rose: 'pink',
  magenta: 'pink',
  beige: 'brown',
  tan: 'brown',
  sandy: 'brown',
  bronze: 'brown',
  ivory: 'white',
  snowy: 'white',
  pale: 'white',
  dark: 'black',
  ebony: 'black',
  bird: 'wings',
  winged: 'wings',
  flying: 'wings',
  snake: 'squiggle',
  serpent: 'squiggle',
  worm: 'squiggle',
  eel: 'squiggle',
  larva: 'squiggle',
  round: 'ball',
  ball: 'ball',
  sphere: 'ball',
  insect: 'bug-wings',
  bug: 'bug-wings',
  butterfly: 'bug-wings',
  moth: 'bug-wings',
  beetle: 'bug-wings',
  fins: 'fish',
  finned: 'fish',
  quadruped: 'quadruped',
  'four-legged': 'quadruped',
  ocean: 'sea',
  marine: 'sea',
  woods: 'forest',
  jungle: 'forest',
  city: 'urban',
  town: 'urban',
  meadow: 'grassland',
  field: 'grassland',
  plains: 'grassland',
  pond: 'waters-edge',
  lake: 'waters-edge',
  river: 'waters-edge',
  cavern: 'cave',
  underground: 'cave',
  peak: 'mountain',
  mountains: 'mountain',
  big: 'large',
  giant: 'huge',
  enormous: 'huge',
  little: 'small',
  mini: 'tiny',
  medium: 'medium-sized'
};

/**
 * Words that also count as these, the asked word kept too; the best match wins.
 * Electric words mirror the server's type words: without them "lightning"
 * only prefix-matches "light" and finds the Light Puff.
 */
const ELECTRIC = ['electric', 'spark', 'static'];
const ALSO: Record<string, string[]> = {
  lightning: ELECTRIC,
  electric: ELECTRIC,
  electricity: ELECTRIC,
  thunder: ELECTRIC,
  rock: ['stone'],
  stone: ['rock'],
  pebble: ['stone']
};

const STOP = new Set(
  'a an the and or with of in on at to that it its is are was has have who which what for from by like looks look find show me some any one creature creatures pokemon pokémon thing animal'.split(
    ' '
  )
);

const stem = (w: string): string => (w.length > 4 ? w.replace(/ies$/, 'y').replace(/(?<=[^s])(es|s)$/, '') : w);

/** Lower-case words, apostrophes and punctuation removed, stop words dropped, lightly stemmed. */
export const visualTerms = (text: string): string[] =>
  text
    .toLowerCase()
    .replace(/[’']/g, '')
    .split(/[^a-z0-9-]+/)
    .flatMap((w) => (w.includes('-') && !SYNONYMS[w] && !SHAPE_WORDS[w] && !HABITAT_WORDS[w] ? w.split('-') : [w]))
    .filter((w) => w && !STOP.has(w))
    .map(stem);

/** Edit distance with an early cut-off (Levenshtein). */
export const editDistance = (a: string, b: string, limit = 2): number => {
  if (Math.abs(a.length - b.length) > limit) return limit + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      best = Math.min(best, cur[j]);
    }
    if (best > limit) return limit + 1;
    prev = cur;
  }
  return prev[b.length];
};

/** How well a question word matches a feature word: 1 exact, less for prefix or typo, 0 none. */
const similarity = (q: string, f: string): number => {
  if (q === f) return 1;
  if (q.length >= 4 && f.length >= 4 && (f.startsWith(q) || q.startsWith(f))) return 0.8;
  if (q.length >= 4 && editDistance(q, f, 1) <= 1) return 0.7;
  if (q.length >= 7 && editDistance(q, f, 2) <= 2) return 0.5;
  return 0;
};

const WEIGHT: Record<FeatureKind, number> = {
  colour: 2.5,
  shape: 2,
  size: 1.5,
  habitat: 1.5,
  kind: 2,
  type: 2,
  name: 3,
  description: 1
};

interface Feature {
  word: string;
  kind: FeatureKind;
}

const featuresOf = (e: VisualEntry): Feature[] => [
  { word: e.color, kind: 'colour' },
  { word: e.shape, kind: 'shape' },
  ...visualTerms(SHAPE_WORDS[e.shape] ?? '').map((word) => ({ word, kind: 'shape' as const })),
  { word: sizeClass(e.height), kind: 'size' },
  ...(e.habitat ? [{ word: e.habitat, kind: 'habitat' as const }] : []),
  ...visualTerms(e.genus).map((word) => ({ word, kind: 'kind' as const })),
  ...(e.types ?? []).map((word) => ({ word, kind: 'type' as const })),
  ...visualTerms(e.name).map((word) => ({ word, kind: 'name' as const })),
  ...visualTerms(e.text).map((word) => ({ word, kind: 'description' as const }))
];

/**
 * Prepares an index once; search() then runs in well under a millisecond for
 * a thousand entries. Rare words count more (inverse document frequency).
 */
export const createVisualSearch = (entries: VisualEntry[]) => {
  const prepared = entries.map((entry) => ({ entry, features: featuresOf(entry) }));
  const df = new Map<string, number>();
  for (const { features } of prepared)
    for (const w of Array.from(new Set(features.map((f) => f.word)))) df.set(w, (df.get(w) ?? 0) + 1);
  const idf = (w: string) => Math.log(1 + entries.length / (df.get(w) ?? 1));

  return (question: string, k = 10): VisualHit[] => {
    const asked = Array.from(new Set(visualTerms(question)));
    if (!asked.length) return [];
    const hits: VisualHit[] = [];
    for (const { entry, features } of prepared) {
      let score = 0;
      const matched: Match[] = [];
      for (const term of asked) {
        const normal = SYNONYMS[term] ?? term;
        let best = 0;
        let bestFeature: Feature | undefined;
        for (const word of [normal, ...(ALSO[normal] ?? [])])
          for (const f of features) {
            // Only the asked word gets prefix and typo matching; an added word
            // must match exactly ("volt" is not the start of "voltorb").
            const near = word === normal ? similarity(word, f.word) : word === f.word ? 1 : 0;
            const s = near * WEIGHT[f.kind] * idf(f.word);
            if (s > best) {
              best = s;
              bestFeature = f;
            }
          }
        if (bestFeature) {
          score += best;
          matched.push({ term, feature: bestFeature.word, kind: bestFeature.kind });
        }
      }
      if (score > 0) hits.push({ entry, score, matched });
    }
    return hits.sort((a, b) => b.score - a.score || a.entry.id - b.entry.id).slice(0, k);
  };
};
