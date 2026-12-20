import type { AskAnswer } from '@pokedex/core';

/**
 * Bring your own catalogue, as pokedex-api serves it (/catalogues). Column
 * names are the customer's own and arrive exactly as in the file.
 */
export interface CatalogueMapping {
  id: string | null;
  name: string;
  text: string[];
  numeric: string[];
  categorical: string[];
}

export interface CatalogueRowError {
  row: number;
  column: string | null;
  message: string;
  action: 'skipped' | 'kept';
}

export interface CatalogueInfo {
  id: string;
  name: string;
  rows: number;
  items: number;
  skippedRows: number;
  columns: string[];
  mapping: CatalogueMapping;
  inferred: boolean;
  errors: CatalogueRowError[];
  errorCount: number;
  buildMs: number;
  limits: { maxBytes: number; maxRows: number; maxColumns: number; maxCatalogues: number };
}

export interface CatalogueHit {
  id: string;
  name: string;
  score: number;
  why: string[];
  fields: Record<string, string | number | null>;
}

export interface CatalogueFilter {
  text: string;
  names: string[];
  categories: Array<{ column: string; values: string[] }>;
  ranges: Array<{ column: string; min: number | null; max: number | null }>;
  sortBy: string | null;
  descending: boolean;
}

export interface CatalogueSearch {
  catalogueId: string;
  hits: CatalogueHit[];
  filter: CatalogueFilter;
  facets: Array<{ column: string; values: Array<{ value: string; count: number }> }>;
  answer: AskAnswer | null;
  answerStatus: string;
  traceId: string;
}
