/* eslint-disable */
import type { DocumentTypeDecoration } from '@graphql-typed-document-node/core';
/** Internal type. DO NOT USE DIRECTLY. */
type Exact<T extends { [key: string]: unknown }> = { [K in keyof T]: T[K] };
/** Internal type. DO NOT USE DIRECTLY. */
export type Incremental<T> = T | { [P in keyof T]?: P extends ' $fragmentName' | '__typename' ? T[P] : never };
export type SearchFilterInput = {
  ability: string | null | undefined;
  evolvesFrom: string | null | undefined;
  evolvesInto: string | null | undefined;
  evolvesWithItem: boolean | null | undefined;
  minStats: Array<StatMinimumInput> | null | undefined;
  move: string | null | undefined;
  names: Array<string> | null | undefined;
  /** hp, attack, defense, special-attack, special-defense, speed, height or weight; highest first. */
  sortBy: string | null | undefined;
  /** At most two types; a creature must have all of them. */
  types: Array<string> | null | undefined;
};

export type StatMinimumInput = {
  name: string;
  value: number;
};

export type AskQueryVariables = Exact<{
  q: string;
  first: number | null | undefined;
  filter: SearchFilterInput | null | undefined;
  answer: boolean | null | undefined;
}>;


export type AskQuery = { search: { answerStatus: string, traceId: string, hits: Array<{ id: number | null, name: string, why: Array<string> }>, facets: Array<{ type: string, count: number }>, answer: { text: string, cited: Array<string>, source: string, model: string | null } | null, filter: { types: Array<string>, move: string | null, ability: string | null, sortBy: string | null, evolvesFrom: string | null, evolvesInto: string | null, evolvesWithItem: boolean, names: Array<string>, minStats: Array<{ name: string, value: number }> } } };

export type DescribeQueryVariables = Exact<{
  q: string;
  first: number | null | undefined;
}>;


export type DescribeQuery = { describe: { answerStatus: string, source: string, traceId: string, hits: Array<{ id: number, name: string, description: string }>, answer: { text: string, cited: Array<string>, model: string, inputTokens: number, outputTokens: number, latencyMs: number } | null } };

export type DropsNearbyQueryVariables = Exact<{
  lat: number;
  lng: number;
}>;


export type DropsNearbyQuery = { dropsNearby: { now: number, traceId: string, drops: Array<{ id: string, speciesId: number, species: string, lat: number, lng: number, expiresAt: number, distanceM: number, direction: string, inRange: boolean }> } };

export type CatchDropMutationVariables = Exact<{
  dropId: string;
  lat: number;
  lng: number;
  device: string;
}>;


export type CatchDropMutation = { catchDrop: { caught: boolean, species: string | null, speciesId: number | null, reason: string | null } };

export type CatalogPageQueryVariables = Exact<{
  first: number;
  after: string | null | undefined;
}>;


export type CatalogPageQuery = { species: { totalCount: number, edges: Array<{ node: { id: number, name: string } }>, pageInfo: { hasNextPage: boolean, endCursor: string | null } } };

export type PokemonDetailQueryVariables = Exact<{
  name: string;
}>;


export type PokemonDetailQuery = { pokemon: { id: number, name: string, order: number | null, height: number, weight: number, types: Array<string>, abilities: Array<string>, moves: Array<string>, stats: Array<{ name: string, baseStat: number }>, species: { id: number, name: string, evolutionChainId: number | null, names: Array<{ language: string, name: string }> } | null } | null };

export type CardTypesQueryVariables = Exact<{
  names: Array<string> | string;
}>;


export type CardTypesQuery = { pokemons: Array<{ name: string, types: Array<string> } | null> };

export class TypedDocumentString<TResult, TVariables>
  extends String
  implements DocumentTypeDecoration<TResult, TVariables>
{
  __apiType?: NonNullable<DocumentTypeDecoration<TResult, TVariables>['__apiType']>;
  private value: string;
  public __meta__?: Record<string, any> | undefined;

  constructor(value: string, __meta__?: Record<string, any> | undefined) {
    super(value);
    this.value = value;
    this.__meta__ = __meta__;
  }

  override toString(): string & DocumentTypeDecoration<TResult, TVariables> {
    return this.value;
  }
}

export const AskDocument = new TypedDocumentString(`
    query Ask($q: String!, $first: Int, $filter: SearchFilterInput, $answer: Boolean) {
  search(q: $q, first: $first, filter: $filter, answer: $answer) {
    hits {
      id
      name
      why
    }
    facets {
      type
      count
    }
    answer {
      text
      cited
      source
      model
    }
    answerStatus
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
    `) as unknown as TypedDocumentString<AskQuery, AskQueryVariables>;
export const DescribeDocument = new TypedDocumentString(`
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
    `) as unknown as TypedDocumentString<DescribeQuery, DescribeQueryVariables>;
export const DropsNearbyDocument = new TypedDocumentString(`
    query DropsNearby($lat: Float!, $lng: Float!) {
  dropsNearby(lat: $lat, lng: $lng) {
    now
    drops {
      id
      speciesId
      species
      lat
      lng
      expiresAt
      distanceM
      direction
      inRange
    }
    traceId
  }
}
    `) as unknown as TypedDocumentString<DropsNearbyQuery, DropsNearbyQueryVariables>;
export const CatchDropDocument = new TypedDocumentString(`
    mutation CatchDrop($dropId: String!, $lat: Float!, $lng: Float!, $device: String!) {
  catchDrop(dropId: $dropId, lat: $lat, lng: $lng, device: $device) {
    caught
    species
    speciesId
    reason
  }
}
    `) as unknown as TypedDocumentString<CatchDropMutation, CatchDropMutationVariables>;
export const CatalogPageDocument = new TypedDocumentString(`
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
    `) as unknown as TypedDocumentString<CatalogPageQuery, CatalogPageQueryVariables>;
export const PokemonDetailDocument = new TypedDocumentString(`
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
    `) as unknown as TypedDocumentString<PokemonDetailQuery, PokemonDetailQueryVariables>;
export const CardTypesDocument = new TypedDocumentString(`
    query CardTypes($names: [String!]!) {
  pokemons(names: $names) {
    name
    types
  }
}
    `) as unknown as TypedDocumentString<CardTypesQuery, CardTypesQueryVariables>;