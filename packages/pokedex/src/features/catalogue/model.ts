import type { CatalogueFilter, CatalogueHit, CatalogueMapping } from './types';

/** The largest file the API takes (CATALOGUE_MAX_BYTES); checked here first so nothing is sent in vain. */
export const MAX_FILE_BYTES = 1_000_000;

export type Role = 'id' | 'name' | 'text' | 'numeric' | 'categorical' | 'ignore';

export const ROLE_LABELS: Record<Role, string> = {
  id: 'Id',
  name: 'Name',
  text: 'Searchable text',
  numeric: 'Number',
  categorical: 'Category',
  ignore: 'Not used'
};

/** Each column's part in a mapping; columns it does not mention are not used. */
export function rolesOf(mapping: CatalogueMapping, columns: string[]): Record<string, Role> {
  const roles: Record<string, Role> = {};
  for (const c of columns) {
    roles[c] =
      c === mapping.id
        ? 'id'
        : c === mapping.name
          ? 'name'
          : mapping.text.includes(c)
            ? 'text'
            : mapping.numeric.includes(c)
              ? 'numeric'
              : mapping.categorical.includes(c)
                ? 'categorical'
                : 'ignore';
  }
  return roles;
}

/** The mapping the roles describe, or why it cannot be one. */
export function mappingOf(roles: Record<string, Role>): { mapping: CatalogueMapping } | { problem: string } {
  const by = (role: Role) => Object.keys(roles).filter((c) => roles[c] === role);
  const names = by('name');
  const ids = by('id');
  if (names.length !== 1) return { problem: 'Choose exactly one Name column.' };
  if (ids.length > 1) return { problem: 'Choose at most one Id column.' };
  return {
    mapping: {
      id: ids[0] ?? null,
      name: names[0],
      text: by('text'),
      numeric: by('numeric'),
      categorical: by('categorical')
    }
  };
}

export const formatOf = (fileName: string): 'csv' | 'json' | undefined => {
  const ext = fileName.toLowerCase().split('.').pop();
  return ext === 'json' ? 'json' : ext === 'csv' ? 'csv' : undefined;
};

const num = (v: number): string => String(Number(v.toFixed(6)));

/** "category: tent", "price_eur at most 200", "lowest price_eur first". */
export function catalogueChips(f: CatalogueFilter): string[] {
  const chips = f.names.map((n) => `name: ${n}`);
  for (const c of f.categories) chips.push(`${c.column}: ${c.values.join(' or ')}`);
  for (const r of f.ranges) {
    if (r.min != null && r.max != null) chips.push(`${r.column} ${num(r.min)} to ${num(r.max)}`);
    else if (r.max != null) chips.push(`${r.column} at most ${num(r.max)}`);
    else if (r.min != null) chips.push(`${r.column} at least ${num(r.min)}`);
  }
  if (f.sortBy) chips.push(`${f.descending ? 'highest' : 'lowest'} ${f.sortBy} first`);
  return chips;
}

/** A hit's row values in one line: categories first, then numbers with their column names. */
export function hitDetails(hit: CatalogueHit, mapping: CatalogueMapping): string {
  const parts: string[] = [];
  for (const c of mapping.categorical)
    if (hit.fields[c] != null && hit.fields[c] !== '') parts.push(String(hit.fields[c]));
  for (const c of mapping.numeric) {
    const v = hit.fields[c];
    if (typeof v === 'number') parts.push(`${c} ${num(v)}`);
  }
  return parts.join(' · ');
}

/** For an in-page link to a match: ids can hold any character. */
export const matchAnchor = (id: string): string => `match-${id.replace(/[^A-Za-z0-9_-]/g, '_')}`;

export const bytes = (n: number): string => `${n.toLocaleString('en')} bytes`;
