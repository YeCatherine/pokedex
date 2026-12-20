import { Platform } from "react-native";
import {
  CATALOG_PAGE,
  fieldError,
  graphqlRequest,
  POKEMON_DETAIL,
  type CatalogPageQuery,
  DEFAULT_SPRITE_BASE_URL,
} from "@pokedex/core";

/**
 * Where pictures come from: PokeAPI's sprite repository, or the offline
 * fixtures (`http://127.0.0.1:5231/sprites/pokemon`, which answer native
 * clients with PNG).
 */
export const SPRITE_BASE_URL = (
  process.env.EXPO_PUBLIC_POKEDEX_SPRITE_BASE_URL ?? DEFAULT_SPRITE_BASE_URL
).replace(/\/+$/, "");

/** pokedex-api's GraphQL endpoint; the Android emulator reaches the host at 10.0.2.2. */
export const GRAPHQL_URL = (
  process.env.EXPO_PUBLIC_POKEDEX_GRAPHQL_URL ??
  (Platform.OS === "android"
    ? "http://10.0.2.2:5232/graphql"
    : "http://127.0.0.1:5232/graphql")
).replace(/\/+$/, "");

export type CatalogEntry = { id: number; name: string };
export type Stat = { name: string; baseStat: number };
export type Detail = {
  id: number;
  name: string;
  displayName: string;
  types: string[];
  height: number;
  weight: number;
  abilities: string[];
  stats: Stat[];
};

/** "fern-lynx" -> "Fern Lynx". */
export const titleCase = (name: string) =>
  name
    .split("-")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");

/** Every species, a page at a time. */
export async function loadCatalog(): Promise<CatalogEntry[]> {
  const entries: CatalogEntry[] = [];
  let after: string | null = null;
  for (;;) {
    const page: {
      data: CatalogPageQuery | null;
      errors: { message: string }[];
    } = await graphqlRequest(GRAPHQL_URL, CATALOG_PAGE, { first: 100, after });
    const { data, errors } = page;
    if (!data?.species)
      throw fieldError(errors[0] ?? { message: "No catalogue" });
    for (const edge of data.species.edges)
      entries.push({ id: edge.node.id, name: edge.node.name });
    if (!data.species.pageInfo.hasNextPage) return entries;
    after = data.species.pageInfo.endCursor ?? null;
  }
}

/** One creature, or null when there is none by that name. */
export async function loadDetail(name: string): Promise<Detail | null> {
  const { data, errors } = await graphqlRequest(GRAPHQL_URL, POKEMON_DETAIL, {
    name,
  });
  const p = data?.pokemon;
  if (!p) {
    if (errors.length > 0) throw fieldError(errors[0]);
    return null;
  }
  const english = p.species?.names.find((n) => n.language === "en")?.name;
  return {
    id: p.id,
    name: p.name,
    displayName: english ?? titleCase(p.name),
    types: p.types,
    height: p.height,
    weight: p.weight,
    abilities: p.abilities,
    stats: p.stats.map((s) => ({ name: s.name, baseStat: s.baseStat })),
  };
}
