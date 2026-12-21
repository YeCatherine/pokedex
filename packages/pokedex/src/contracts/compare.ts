import type { ComponentType, ReactNode } from 'react';
import type { MessageKey, Params } from '../i18n';
import { COMPARE_MAX, normaliseNames } from '@pokedex/core';

export { COMPARE_MAX, normaliseNames };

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
export const COMPARE_CONTRACT_VERSION = '1.2.0';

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
  /**
   * Since 1.1.0, optional: URL of a small picture of the species (about 96 px),
   * shown in the picker and the slots. Without it the feature shows a neutral mark.
   */
  imageFor?: (name: string) => string | undefined;
  /**
   * Since 1.2.0, optional: the host's translator (src/i18n t()), so the
   * feature speaks the host's language. A remote cannot read the host's
   * React context, hence a prop. Without it the feature speaks English.
   */
  translate?: (key: MessageKey, params?: Params) => string;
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

/** `?names=a,b` -> ['a', 'b'] (normalised). */
export const namesFromParam = (param: string | null): string[] => normaliseNames((param ?? '').split(','));
