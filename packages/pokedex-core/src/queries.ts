import { graphql } from './gql';

/** Natural-language search through pokedex-api and the search service. */
export const ASK = graphql(`
  query Ask($q: String!, $first: Int) {
    search(q: $q, first: $first) {
      hits {
        name
        why
      }
      filter {
        types
        move
        ability
        minStats {
          name
          value
        }
        sortBy
        evolvesFrom
        evolvesInto
        evolvesWithItem
        names
      }
      traceId
    }
  }
`);

/** Describe it on the server: visual retrieval plus a grounded answer from the service's local model. */
export const DESCRIBE = graphql(`
  query Describe($q: String!, $first: Int) {
    describe(q: $q, first: $first, answer: true) {
      hits {
        id
        name
        description
      }
      answer {
        text
        cited
        model
        inputTokens
        outputTokens
        latencyMs
      }
      answerStatus
      source
      traceId
    }
  }
`);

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
