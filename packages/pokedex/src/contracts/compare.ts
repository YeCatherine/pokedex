import type { ComponentType, ReactNode } from 'react';

/**
 * The contract between the host app and the Compare feature. The feature
 * gets everything through these props and reports back only through
 * `onChange`, so it can run in this bundle (local) or as a separately
 * deployed module (remote, P13) without changes on either side.
 *
 * This file is shared by host and feature and stays out of the feature's
 * chunk, so the host can use it without loading the feature.
 *
 * Versioning: a new optional prop is a minor bump; renaming, removing or
 * changing the meaning of anything here is a major bump, and the host
 * checks the major before mounting a remote.
 */
export const COMPARE_CONTRACT_VERSION = '1.0.0';

/** Most creatures compared at once. */
export const COMPARE_MAX = 3;

/** One creature, in the shape the feature needs (not the PokeAPI shape). */
export interface CompareCreature {
  name: string;
  id?: number;
  types: string[];
  /** In PokeAPI order: hp, attack, defense, special-attack, special-defense, speed. */
  stats: Array<{ name: string; value: number }>;
  /** Decimetres and hectograms, as PokeAPI gives them. */
  height: number;
  weight: number;
}

export interface CompareProps {
  /** Selected names, already normalised by the host (lower case, unique, at most COMPARE_MAX). */
  names: string[];
  /** Names that can be added (the catalog), in display order. */
  options: string[];
  /**
   * Reads one creature; null when it does not exist. Should honour `signal`;
   * the feature ignores late answers either way.
   */
  load: (name: string, signal: AbortSignal) => Promise<CompareCreature | null>;
  /** The selection the user asked for. The host owns the state (the URL). */
  onChange: (names: string[]) => void;
  /** A link to the creature's page, rendered by the host's router. */
  renderCreatureLink: (name: string, children: ReactNode) => ReactNode;
}

/**
 * What an implementation of Compare provides, whether it is the local chunk
 * or the remote's exposed `./Compare` module: the component and the contract
 * version it implements.
 */
export interface CompareModule {
  default: ComponentType<CompareProps>;
  COMPARE_CONTRACT_VERSION: string;
}

const majorOf = (version: string): number | undefined => {
  const match = /^(\d+)\.\d+\.\d+$/.exec(version);
  return match ? Number(match[1]) : undefined;
};

/** A module implementing `version` can be mounted by this host: same major version. */
export const isCompatibleVersion = (version: unknown): boolean =>
  typeof version === 'string' &&
  majorOf(version) !== undefined &&
  majorOf(version) === majorOf(COMPARE_CONTRACT_VERSION);

/** Selection rules: the host normalises names with these before passing them in. */
const NAME = /^[a-z0-9-]{1,64}$/;

/** Lower-cases, drops invalid and repeated names, keeps the first COMPARE_MAX. */
export const normaliseNames = (raw: Array<string | null | undefined>): string[] => {
  const names: string[] = [];
  for (const value of raw) {
    const name = (value ?? '').trim().toLowerCase();
    if (NAME.test(name) && !names.includes(name)) names.push(name);
    if (names.length === COMPARE_MAX) break;
  }
  return names;
};

/** `?names=a,b` -> ['a', 'b'] (normalised). */
export const namesFromParam = (param: string | null): string[] => normaliseNames((param ?? '').split(','));
