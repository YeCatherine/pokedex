/* eslint-disable */
import * as types from './graphql';



/**
 * Map of all GraphQL operations in the project.
 *
 * This map has several performance disadvantages:
 * 1. It is not tree-shakeable, so it will include all operations in the project.
 * 2. It is not minifiable, so the string of a GraphQL query will be multiple times inside the bundle.
 * 3. It does not support dead code elimination, so it will add unused operations.
 *
 * Therefore it is highly recommended to use the babel or swc plugin for production.
 * Learn more about it here: https://the-guild.dev/graphql/codegen/plugins/presets/preset-client#reducing-bundle-size
 */
type Documents = {
    "\n  query Ask($q: String!, $first: Int, $filter: SearchFilterInput, $answer: Boolean) {\n    search(q: $q, first: $first, filter: $filter, answer: $answer) {\n      hits {\n        id\n        name\n        why\n      }\n      facets {\n        type\n        count\n      }\n      answer {\n        text\n        cited\n        source\n        model\n      }\n      answerStatus\n      filter {\n        types\n        move\n        ability\n        minStats {\n          name\n          value\n        }\n        sortBy\n        evolvesFrom\n        evolvesInto\n        evolvesWithItem\n        names\n      }\n      traceId\n    }\n  }\n": typeof types.AskDocument,
    "\n  query Describe($q: String!, $first: Int) {\n    describe(q: $q, first: $first, answer: true) {\n      hits {\n        id\n        name\n        description\n      }\n      answer {\n        text\n        cited\n        model\n        inputTokens\n        outputTokens\n        latencyMs\n      }\n      answerStatus\n      source\n      traceId\n    }\n  }\n": typeof types.DescribeDocument,
    "\n  query DropsNearby($lat: Float!, $lng: Float!) {\n    dropsNearby(lat: $lat, lng: $lng) {\n      now\n      drops {\n        id\n        speciesId\n        species\n        lat\n        lng\n        expiresAt\n        distanceM\n        direction\n        inRange\n      }\n      traceId\n    }\n  }\n": typeof types.DropsNearbyDocument,
    "\n  mutation CatchDrop($dropId: String!, $lat: Float!, $lng: Float!, $device: String!) {\n    catchDrop(dropId: $dropId, lat: $lat, lng: $lng, device: $device) {\n      caught\n      species\n      speciesId\n      reason\n    }\n  }\n": typeof types.CatchDropDocument,
    "\n  query CatalogPage($first: Int!, $after: String) {\n    species(first: $first, after: $after) {\n      totalCount\n      edges {\n        node {\n          id\n          name\n        }\n      }\n      pageInfo {\n        hasNextPage\n        endCursor\n      }\n    }\n  }\n": typeof types.CatalogPageDocument,
    "\n  query PokemonDetail($name: String!) {\n    pokemon(name: $name) {\n      id\n      name\n      order\n      height\n      weight\n      types\n      abilities\n      moves\n      stats {\n        name\n        baseStat\n      }\n      species {\n        id\n        name\n        evolutionChainId\n        names {\n          language\n          name\n        }\n      }\n    }\n  }\n": typeof types.PokemonDetailDocument,
    "\n  query CardTypes($names: [String!]!) {\n    pokemons(names: $names) {\n      name\n      types\n    }\n  }\n": typeof types.CardTypesDocument,
};
const documents: Documents = {
    "\n  query Ask($q: String!, $first: Int, $filter: SearchFilterInput, $answer: Boolean) {\n    search(q: $q, first: $first, filter: $filter, answer: $answer) {\n      hits {\n        id\n        name\n        why\n      }\n      facets {\n        type\n        count\n      }\n      answer {\n        text\n        cited\n        source\n        model\n      }\n      answerStatus\n      filter {\n        types\n        move\n        ability\n        minStats {\n          name\n          value\n        }\n        sortBy\n        evolvesFrom\n        evolvesInto\n        evolvesWithItem\n        names\n      }\n      traceId\n    }\n  }\n": types.AskDocument,
    "\n  query Describe($q: String!, $first: Int) {\n    describe(q: $q, first: $first, answer: true) {\n      hits {\n        id\n        name\n        description\n      }\n      answer {\n        text\n        cited\n        model\n        inputTokens\n        outputTokens\n        latencyMs\n      }\n      answerStatus\n      source\n      traceId\n    }\n  }\n": types.DescribeDocument,
    "\n  query DropsNearby($lat: Float!, $lng: Float!) {\n    dropsNearby(lat: $lat, lng: $lng) {\n      now\n      drops {\n        id\n        speciesId\n        species\n        lat\n        lng\n        expiresAt\n        distanceM\n        direction\n        inRange\n      }\n      traceId\n    }\n  }\n": types.DropsNearbyDocument,
    "\n  mutation CatchDrop($dropId: String!, $lat: Float!, $lng: Float!, $device: String!) {\n    catchDrop(dropId: $dropId, lat: $lat, lng: $lng, device: $device) {\n      caught\n      species\n      speciesId\n      reason\n    }\n  }\n": types.CatchDropDocument,
    "\n  query CatalogPage($first: Int!, $after: String) {\n    species(first: $first, after: $after) {\n      totalCount\n      edges {\n        node {\n          id\n          name\n        }\n      }\n      pageInfo {\n        hasNextPage\n        endCursor\n      }\n    }\n  }\n": types.CatalogPageDocument,
    "\n  query PokemonDetail($name: String!) {\n    pokemon(name: $name) {\n      id\n      name\n      order\n      height\n      weight\n      types\n      abilities\n      moves\n      stats {\n        name\n        baseStat\n      }\n      species {\n        id\n        name\n        evolutionChainId\n        names {\n          language\n          name\n        }\n      }\n    }\n  }\n": types.PokemonDetailDocument,
    "\n  query CardTypes($names: [String!]!) {\n    pokemons(names: $names) {\n      name\n      types\n    }\n  }\n": types.CardTypesDocument,
};

/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  query Ask($q: String!, $first: Int, $filter: SearchFilterInput, $answer: Boolean) {\n    search(q: $q, first: $first, filter: $filter, answer: $answer) {\n      hits {\n        id\n        name\n        why\n      }\n      facets {\n        type\n        count\n      }\n      answer {\n        text\n        cited\n        source\n        model\n      }\n      answerStatus\n      filter {\n        types\n        move\n        ability\n        minStats {\n          name\n          value\n        }\n        sortBy\n        evolvesFrom\n        evolvesInto\n        evolvesWithItem\n        names\n      }\n      traceId\n    }\n  }\n"): typeof import('./graphql').AskDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  query Describe($q: String!, $first: Int) {\n    describe(q: $q, first: $first, answer: true) {\n      hits {\n        id\n        name\n        description\n      }\n      answer {\n        text\n        cited\n        model\n        inputTokens\n        outputTokens\n        latencyMs\n      }\n      answerStatus\n      source\n      traceId\n    }\n  }\n"): typeof import('./graphql').DescribeDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  query DropsNearby($lat: Float!, $lng: Float!) {\n    dropsNearby(lat: $lat, lng: $lng) {\n      now\n      drops {\n        id\n        speciesId\n        species\n        lat\n        lng\n        expiresAt\n        distanceM\n        direction\n        inRange\n      }\n      traceId\n    }\n  }\n"): typeof import('./graphql').DropsNearbyDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation CatchDrop($dropId: String!, $lat: Float!, $lng: Float!, $device: String!) {\n    catchDrop(dropId: $dropId, lat: $lat, lng: $lng, device: $device) {\n      caught\n      species\n      speciesId\n      reason\n    }\n  }\n"): typeof import('./graphql').CatchDropDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  query CatalogPage($first: Int!, $after: String) {\n    species(first: $first, after: $after) {\n      totalCount\n      edges {\n        node {\n          id\n          name\n        }\n      }\n      pageInfo {\n        hasNextPage\n        endCursor\n      }\n    }\n  }\n"): typeof import('./graphql').CatalogPageDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  query PokemonDetail($name: String!) {\n    pokemon(name: $name) {\n      id\n      name\n      order\n      height\n      weight\n      types\n      abilities\n      moves\n      stats {\n        name\n        baseStat\n      }\n      species {\n        id\n        name\n        evolutionChainId\n        names {\n          language\n          name\n        }\n      }\n    }\n  }\n"): typeof import('./graphql').PokemonDetailDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  query CardTypes($names: [String!]!) {\n    pokemons(names: $names) {\n      name\n      types\n    }\n  }\n"): typeof import('./graphql').CardTypesDocument;


export function graphql(source: string) {
  return (documents as any)[source] ?? {};
}
