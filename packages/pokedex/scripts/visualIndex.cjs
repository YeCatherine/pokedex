/**
 * Builds a "describe it" visual index entry from PokeAPI-shaped species and
 * pokemon resources. Shared by the CLI (scripts/build-visual-index.mjs, real
 * PokeAPI) and the offline fixture server (e2e/fixtures/server.js), so both
 * produce the same shape: see VisualEntry in @pokedex/core.
 */
const english = (list, key) => {
  const hit = (list || []).find((x) => x.language && x.language.name === 'en');
  return hit ? hit[key] : '';
};

/** Flavour text arrives with form feeds, soft hyphens and hard line breaks; normalise to one line. */
const clean = (text) =>
  String(text || '')
    .replace(/[\f\n\r\xad]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

function entryFrom(species, pokemon) {
  if (!species || !pokemon) return null;
  return {
    id: pokemon.id,
    name: species.name,
    color: species.color ? species.color.name : 'unknown',
    shape: species.shape ? species.shape.name : 'unknown',
    habitat: species.habitat ? species.habitat.name : null,
    genus: clean(english(species.genera, 'genus')).replace(/\s*Pok[eé]mon$/i, ''),
    text: clean(english(species.flavor_text_entries, 'flavor_text')),
    height: pokemon.height,
    weight: pokemon.weight,
    // Types in slot order ("electric"), for matching only: the description
    // wording stays the visual fields above.
    types: (pokemon.types || [])
      .slice()
      .sort((a, b) => a.slot - b.slot)
      .map((t) => t.type.name)
  };
}

module.exports = { entryFrom };
