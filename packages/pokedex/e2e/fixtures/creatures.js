/**
 * Synthetic creature catalogue for offline tests and demos.
 *
 * Every creature, move and ability here is original. The responses built
 * from this data follow the PokeAPI v2 response shapes the app consumes
 * (pokemon-species list, pokemon, pokemon-species, move, evolution-chain,
 * language), so the app's data model is unchanged.
 */

/** [id, name, display name, types, chain id, evolves from (default: the previous member of the chain), evolution detail] */
const CREATURES = [
  [1, 'fernlynx', 'Fernlynx', ['forest', 'earth'], 1],
  [2, 'thornlynx', 'Thornlynx', ['forest', 'earth'], 1],
  [3, 'grovelynx', 'Grovelynx', ['forest', 'earth'], 1],
  [4, 'cindercub', 'Cindercub', ['ember'], 2],
  [5, 'blazebruin', 'Blazebruin', ['ember'], 2],
  [7, 'ripplet', 'Ripplet', ['water'], 3],
  [8, 'tidewhisk', 'Tidewhisk', ['water'], 3],
  [10, 'pebblit', 'Pebblit', ['earth'], 4],
  [11, 'boulderox', 'Boulderox', ['earth'], 4],
  [13, 'emberlarva', 'Emberlarva', ['ember', 'air'], 5],
  [14, 'embermoth', 'Embermoth', ['ember', 'air'], 5],
  [16, 'breezlet', 'Breezlet', ['air'], 6],
  [17, 'galewing', 'Galewing', ['air'], 6],
  [19, 'mossnail', 'Mossnail', ['forest'], 7],
  [21, 'sparkit', 'Sparkit', ['spark'], 8],
  [24, 'dunecoil', 'Dunecoil', ['earth'], 9],
  [27, 'cloudseal', 'Cloudseal', ['cloud', 'water'], 10],
  [29, 'frostfawn', 'Frostfawn', ['crystal'], 11],
  [33, 'glimmerfin', 'Glimmerfin', ['water', 'crystal'], 12],
  [35, 'lumipuff', 'Lumipuff', ['cloud'], 13],
  [40, 'shadewisp', 'Shadewisp', ['shade'], 14],
  [44, 'vineguard', 'Vineguard', ['forest'], 15],
  [48, 'stormgull', 'Stormgull', ['air', 'spark'], 16],
  [52, 'crystalram', 'Crystalram', ['crystal', 'earth'], 17],
  [55, 'magmole', 'Magmole', ['ember', 'earth'], 18],
  // Chain 3 branches: Ripplet evolves into Tidewhisk by level or into Reefray with an item.
  [60, 'reefray', 'Reefray', ['water'], 3, 'ripplet', { trigger: 'use-item', item: 'tide-stone' }],
  [63, 'owlumen', 'Owlumen', ['air', 'shade'], 20],
  [70, 'petalfox', 'Petalfox', ['forest'], 21],
  [77, 'voltbug', 'Voltbug', ['spark'], 22],
  [90, 'aurorafly', 'Aurorafly', ['cloud', 'air'], 23]
];

/** Moves by type: [name, power, damage class, effect]. */
const MOVES = {
  forest: ['leaf-pounce', 55, 'physical', 'Springs from cover and strikes with a flurry of leaves.'],
  earth: ['stone-stomp', 70, 'physical', 'Stamps the ground so hard that loose stones fly up.'],
  ember: ['ember-dust', 40, 'special', 'Scatters glowing dust that may leave the target singed.'],
  air: ['gust-flick', 35, 'special', 'Flicks a sharp gust of wind at the target.'],
  water: ['tide-slap', 60, 'physical', 'Slaps the target with a heavy wave.'],
  cloud: ['mist-veil', 0, 'status', 'Wraps the user in mist, raising its evasiveness.'],
  crystal: ['prism-shard', 80, 'special', 'Fires a shard of crystal that splits light into colours.'],
  spark: ['static-jolt', 45, 'special', 'Releases a small jolt of static that may stun.'],
  shade: ['dusk-step', 50, 'physical', 'Strikes from the shadows before the target can react.']
};
const SHARED_MOVE = ['quick-dash', 40, 'physical', 'Dashes at the target before it can move.'];

const ABILITIES = {
  forest: 'canopy-cover',
  earth: 'steady-footing',
  ember: 'warm-glow',
  air: 'tailwind-rider',
  water: 'slick-coat',
  cloud: 'soft-landing',
  crystal: 'refraction',
  spark: 'static-charge',
  shade: 'night-sight'
};

const TYPE_COLOURS = {
  forest: '#3f8f4a',
  earth: '#9a6b3f',
  ember: '#d9572b',
  air: '#7aa7d9',
  water: '#2f73c9',
  cloud: '#b8c4d6',
  crystal: '#8fd3d9',
  spark: '#e3c12b',
  shade: '#5b4a78'
};

const LANGUAGES = ['en', 'de', 'fr'];

const api = (path) => `/api/v2/${path}/`;
const byName = new Map(CREATURES.map((c) => [c[1], c]));
const byId = new Map(CREATURES.map((c) => [String(c[0]), c]));
const find = (key) => byName.get(String(key).toLowerCase()) || byId.get(String(key));

const stat = (id, offset) => 30 + ((id * 37 + offset * 17) % 70);
const moveDef = (name) => (name === SHARED_MOVE[0] ? SHARED_MOVE : Object.values(MOVES).find((m) => m[0] === name));
const movesOf = ([, , , types]) => [...new Set(types.map((t) => MOVES[t][0]).concat(SHARED_MOVE[0]))];

function speciesList(limit, offset = 0) {
  const results = CREATURES.slice(offset, offset + limit).map(([id, name]) => ({
    name,
    url: api(`pokemon-species/${id}`)
  }));
  return { count: CREATURES.length, next: null, previous: null, results };
}

function pokemon(key) {
  const c = find(key);
  if (!c) return null;
  const [id, name, , types] = c;
  return {
    id,
    name,
    order: id,
    height: 3 + (id % 17),
    weight: 40 + id * 11,
    base_experience: 50 + id,
    stats: ['hp', 'attack', 'defense', 'special-attack', 'special-defense', 'speed'].map((s, i) => ({
      base_stat: stat(id, i),
      effort: 0,
      stat: { name: s, url: api(`stat/${i + 1}`) }
    })),
    abilities: [...new Set(types.map((t) => ABILITIES[t]))].map((a, i) => ({
      ability: { name: a, url: api(`ability/${a}`) },
      is_hidden: false,
      slot: i + 1
    })),
    types: types.map((t, i) => ({ slot: i + 1, type: { name: t, url: api(`type/${t}`) } })),
    moves: movesOf(c).map((m) => ({ move: { name: m, url: api(`move/${m}`) } })),
    sprites: { front_default: null, other: {} },
    species: { name, url: api(`pokemon-species/${id}`) }
  };
}

/**
 * Visual features per creature, in PokeAPI's species fields (color, shape,
 * habitat, genera, flavor_text_entries): what "describe it" search reads.
 * Values use PokeAPI's own vocabularies; the creatures and texts are original.
 */
const VISUALS = {
  fernlynx: [
    'green',
    'quadruped',
    'forest',
    'Leaf Cat',
    'A small green cat with leaf-shaped ears and a mossy tail that hides it in the undergrowth.'
  ],
  thornlynx: [
    'green',
    'quadruped',
    'forest',
    'Thorn Cat',
    'Its green coat bristles with soft thorns, and its long tail ends in a bramble tuft.'
  ],
  grovelynx: [
    'green',
    'quadruped',
    'forest',
    'Grove Cat',
    'A large green cat with a mane of leaves and bark-brown paws that never slip on roots.'
  ],
  cindercub: [
    'red',
    'quadruped',
    'mountain',
    'Ember Bear',
    'A round red cub with a glowing ember on its nose and smoky fur on its back.'
  ],
  blazebruin: [
    'red',
    'upright',
    'mountain',
    'Blaze Bear',
    'A heavy red bear that walks upright; flames flicker along its shoulders when it is angry.'
  ],
  ripplet: [
    'blue',
    'fish',
    'waters-edge',
    'Ripple Fish',
    'A tiny blue fish with round fins that makes rings on still ponds.'
  ],
  tidewhisk: [
    'blue',
    'fish',
    'sea',
    'Tide Catfish',
    'A long blue catfish with silver whiskers that sense the turning tide.'
  ],
  pebblit: [
    'brown',
    'ball',
    'cave',
    'Pebble',
    'A small round brown stone with two bright eyes, often mistaken for a pebble.'
  ],
  boulderox: [
    'brown',
    'quadruped',
    'rough-terrain',
    'Boulder Ox',
    'A huge brown ox with boulder-like horns and a back covered in rock plates.'
  ],
  emberlarva: [
    'red',
    'squiggle',
    'grassland',
    'Ember Larva',
    'A wriggling red larva with a warm orange glow along its segmented body.'
  ],
  embermoth: [
    'red',
    'bug-wings',
    'grassland',
    'Ember Moth',
    'A red moth whose dusty wings leave a trail of glowing sparks at night.'
  ],
  breezlet: [
    'blue',
    'wings',
    'grassland',
    'Breeze Bird',
    'A small pale blue bird with a fluffy chest that rides the lightest breeze.'
  ],
  galewing: [
    'blue',
    'wings',
    'mountain',
    'Gale Bird',
    'A sleek blue bird with long pointed wings that dives through storms.'
  ],
  mossnail: [
    'green',
    'squiggle',
    'forest',
    'Moss Snail',
    'A slow green snail whose spiral shell is covered in soft moss and tiny flowers.'
  ],
  sparkit: [
    'yellow',
    'quadruped',
    'urban',
    'Spark Kit',
    'A small yellow fox kit with zigzag stripes and cheeks that crackle with static.'
  ],
  dunecoil: [
    'brown',
    'squiggle',
    'rough-terrain',
    'Dune Serpent',
    'A long sandy-brown serpent that coils under the dunes with only its eyes showing.'
  ],
  cloudseal: [
    'white',
    'fish',
    'sea',
    'Cloud Seal',
    'A plump white seal with a cloud-like puff of fur around its neck.'
  ],
  frostfawn: [
    'blue',
    'quadruped',
    'mountain',
    'Frost Deer',
    'A slender light blue fawn with crystal antlers that ring like bells.'
  ],
  glimmerfin: [
    'blue',
    'fish',
    'sea',
    'Glimmer Fish',
    'A shimmering blue fish with crystal fins that scatter light into colours.'
  ],
  lumipuff: [
    'white',
    'ball',
    'grassland',
    'Light Puff',
    'A round white puffball that glows softly and floats on the wind.'
  ],
  shadewisp: [
    'purple',
    'blob',
    'cave',
    'Shade Wisp',
    'A wispy purple shadow with two pale eyes that drifts through dark caves.'
  ],
  vineguard: [
    'green',
    'humanoid',
    'forest',
    'Vine Guard',
    'A tall green guardian woven from vines, with a shield of broad leaves.'
  ],
  stormgull: [
    'white',
    'wings',
    'sea',
    'Storm Gull',
    'A white gull with yellow-tipped wings that crackle before a thunderstorm.'
  ],
  crystalram: [
    'blue',
    'quadruped',
    'mountain',
    'Crystal Ram',
    'A sturdy blue ram with curling crystal horns and a rocky fleece.'
  ],
  magmole: ['red', 'arms', 'cave', 'Magma Mole', 'A red mole with big digging claws that tunnels through warm rock.'],
  reefray: ['blue', 'fish', 'sea', 'Reef Ray', 'A flat blue ray with coral-pink spots that glides over reefs.'],
  owlumen: [
    'purple',
    'wings',
    'forest',
    'Light Owl',
    'A purple owl with glowing ring-shaped eyes that sees in the dark.'
  ],
  petalfox: [
    'pink',
    'quadruped',
    'grassland',
    'Petal Fox',
    'A pink fox with a tail of flower petals that smells of spring.'
  ],
  voltbug: [
    'yellow',
    'bug-wings',
    'urban',
    'Volt Beetle',
    'A yellow beetle with buzzing wings and a battery-shaped shell that sparks.'
  ],
  aurorafly: [
    'white',
    'bug-wings',
    'rare',
    'Aurora Fly',
    'A white butterfly whose translucent wings shimmer with the colours of an aurora.'
  ]
};

function species(key) {
  const c = find(key);
  if (!c) return null;
  const [id, name, display, , chain] = c;
  return {
    id,
    name,
    order: id,
    names: [
      { language: { name: 'en', url: api('language/en') }, name: display },
      { language: { name: 'de', url: api('language/de') }, name: `${display} (de)` },
      { language: { name: 'fr', url: api('language/fr') }, name: `${display} (fr)` }
    ],
    evolution_chain: { url: api(`evolution-chain/${chain}`) },
    ...visualFields(name)
  };
}

function visualFields(name) {
  const v = VISUALS[name];
  if (!v) return {};
  const [color, shape, habitat, genus, text] = v;
  const en = { name: 'en', url: api('language/en') };
  return {
    color: { name: color, url: api(`pokemon-color/${color}`) },
    shape: { name: shape, url: api(`pokemon-shape/${shape}`) },
    habitat: { name: habitat, url: api(`pokemon-habitat/${habitat}`) },
    genera: [{ genus, language: en }],
    flavor_text_entries: [
      { flavor_text: text, language: en, version: { name: 'fixture', url: api('version/fixture') } }
    ]
  };
}

const EMPTY_DETAIL = {
  item: null,
  held_item: null,
  min_level: null,
  min_happiness: null,
  known_move: null,
  time_of_day: '',
  location: null
};

function evolutionChain(chainId) {
  const members = CREATURES.filter((c) => String(c[4]) === String(chainId));
  if (!members.length) return null;
  const parentOf = (member) => member[5] || (members[members.indexOf(member) - 1] || [])[1];
  const detail = (member, depth) => {
    const custom = member[6];
    if (custom)
      return { ...EMPTY_DETAIL, trigger: { name: custom.trigger }, item: custom.item ? { name: custom.item } : null };
    return { ...EMPTY_DETAIL, trigger: { name: 'level-up' }, min_level: 6 + depth * 12 };
  };
  const link = (member, depth) => ({
    is_baby: false,
    species: { name: member[1], url: api(`pokemon-species/${member[0]}`) },
    evolution_details: depth ? [detail(member, depth)] : [],
    evolves_to: members.filter((m) => m !== member && parentOf(m) === member[1]).map((m) => link(m, depth + 1))
  });
  return { id: Number(chainId), chain: link(members[0], 0) };
}

function move(name) {
  const def = moveDef(name);
  if (!def) return null;
  const [moveName, power, damageClass, effect] = def;
  const type = Object.keys(MOVES).find((t) => MOVES[t][0] === moveName) || 'air';
  return {
    name: moveName,
    power,
    effect_entries: [{ effect, short_effect: effect, language: { name: 'en' } }],
    contest_type: { name: 'cool' },
    damage_class: { name: damageClass },
    generation: { name: 'generation-i' },
    target: { name: 'selected-pokemon' },
    type: { name: type },
    learned_by_pokemon: CREATURES.filter((c) => movesOf(c).includes(moveName)).map(([id, n]) => ({
      name: n,
      url: api(`pokemon/${id}`)
    }))
  };
}

function languages() {
  return {
    count: LANGUAGES.length,
    next: null,
    previous: null,
    results: LANGUAGES.map((l) => ({ name: l, url: api(`language/${l}`) }))
  };
}

/** Locally generated placeholder artwork (SVG), coloured by primary type. */
function artwork(id) {
  const c = byId.get(String(id));
  const colour = c ? TYPE_COLOURS[c[3][0]] : '#888888';
  const accent = c && c[3][1] ? TYPE_COLOURS[c[3][1]] : '#ffffff';
  const label = c ? c[2] : `#${id}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="240" viewBox="0 0 240 240">
<rect width="240" height="240" rx="24" fill="#1f1f1f"/>
<circle cx="120" cy="108" r="72" fill="${colour}"/>
<circle cx="150" cy="84" r="22" fill="${accent}" opacity="0.8"/>
<text x="120" y="212" font-family="Arial, sans-serif" font-size="22" text-anchor="middle" fill="#ffffff">${label}</text>
</svg>`;
}

const logo = () => `<svg xmlns="http://www.w3.org/2000/svg" width="160" height="40" viewBox="0 0 160 40">
<rect width="160" height="40" rx="8" fill="#d4ff24"/>
<text x="80" y="27" font-family="Arial, sans-serif" font-size="20" font-weight="bold" text-anchor="middle" fill="#1f1f1f">Pokédex</text>
</svg>`;

module.exports = {
  CREATURES,
  speciesList,
  pokemon,
  species,
  evolutionChain,
  move,
  languages,
  artwork,
  logo
};
