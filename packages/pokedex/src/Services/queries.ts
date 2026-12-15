import { graphql } from '../gql';

/** One page of the species catalog (cursor pagination). */
export const CATALOG_PAGE = graphql(`
  query CatalogPage($first: Int!, $after: String) {
    species(first: $first, after: $after) {
      totalCount
      edges {
        node {
          id
          name
        }
      }
      pageInfo {
        hasNextPage
        endCursor
      }
    }
  }
`);

/** Everything the detail page shows, in one request. */
export const POKEMON_DETAIL = graphql(`
  query PokemonDetail($name: String!) {
    pokemon(name: $name) {
      id
      name
      order
      height
      weight
      types
      abilities
      moves
      stats {
        name
        baseStat
      }
      species {
        id
        name
        evolutionChainId
        names {
          language
          name
        }
      }
    }
  }
`);

/** Types for a page of cards, in one request. */
export const CARD_TYPES = graphql(`
  query CardTypes($names: [String!]!) {
    pokemons(names: $names) {
      name
      types
    }
  }
`);
