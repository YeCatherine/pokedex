import IPokemonData from './IPokemonData';

/** What a card, image or capture button needs: a full record or a {name, url} reference. */
export type PokemonSummary = Pick<IPokemonData, 'name' | 'url'> & Partial<Pick<IPokemonData, 'id'>>;

/**
 * The Interface for pokemon image.
 */
export default interface IPokemonSimpleComponent {
  pokemon: PokemonSummary;
}
