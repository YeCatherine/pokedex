import { isValidResource } from '../src/upstream/validators';
import { bodies } from './fake-upstream';

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));

describe('isValidResource', () => {
  it.each([
    ['pokemon', bodies.pokemon],
    ['pokemon-species', bodies.species],
    ['pokemon-species-list', bodies.speciesList],
    ['move', bodies.move],
    ['evolution-chain', bodies.evolutionChain],
    ['language-list', bodies.languages]
  ] as const)('accepts a well-formed %s', (resource, body) => {
    expect(isValidResource(resource, body)).toBe(true);
  });

  it.each([null, 'html', 42, [], {}])('rejects non-object or empty pokemon %p', (body) => {
    expect(isValidResource('pokemon', body)).toBe(false);
  });

  it('rejects a pokemon whose stats lost base_stat', () => {
    const body = clone(bodies.pokemon) as any;
    delete body.stats[0].base_stat;
    expect(isValidResource('pokemon', body)).toBe(false);
  });

  it('rejects a species without localized names', () => {
    const body = clone(bodies.species) as any;
    body.names = [{ name: 'Fernlynx' }];
    expect(isValidResource('pokemon-species', body)).toBe(false);
  });

  it('accepts a species without an evolution chain (null) but not a broken one', () => {
    expect(isValidResource('pokemon-species', { ...bodies.species, evolution_chain: null })).toBe(true);
    expect(isValidResource('pokemon-species', { ...bodies.species, evolution_chain: {} })).toBe(false);
  });

  it('rejects a list whose results are not named resources', () => {
    expect(isValidResource('pokemon-species-list', { results: [{ name: 'x' }] })).toBe(false);
  });

  it('rejects an evolution chain with a malformed nested link', () => {
    const body = clone(bodies.evolutionChain) as any;
    body.chain.evolves_to[0].evolves_to = [{ species: 'oops' }];
    expect(isValidResource('evolution-chain', body)).toBe(false);
  });

  it('accepts a status move without power but rejects a string power', () => {
    expect(isValidResource('move', { ...bodies.move, power: null })).toBe(true);
    expect(isValidResource('move', { ...bodies.move, power: '55' })).toBe(false);
  });
});
