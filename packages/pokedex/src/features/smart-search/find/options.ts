import type { FindGroups } from './localFind';
import type { ServerFind } from './useFind';
import type { MessageKey } from '../../../i18n';
import { en } from '../../../i18n/messages/en';
import { createTranslator, type Translator } from '../../../i18n/translate';

/** The words Find shows: the UI language's, English by default (tests, code without a provider). */
export type FindWords = Pick<Translator, 't' | 'plural'>;
const ENGLISH: FindWords = createTranslator('en', en);

export type FindGroupId = 'species' | 'looks' | 'server' | 'actions';

export type FindOption =
  | { id: string; group: Exclude<FindGroupId, 'actions'>; name: string; spriteId: number | null; detail: string }
  | { id: string; group: 'actions'; action: 'ask' | 'describe'; label: string };

export const GROUP_LABEL: Record<FindGroupId, MessageKey> = {
  species: 'smart.group.species',
  looks: 'smart.group.looks',
  server: 'smart.group.server',
  actions: 'smart.group.actions'
};

const pad = (id: number) => `#${String(id).padStart(3, '0')}`;

/** The flat, ordered option list the arrow keys walk: species, looks, server, then actions. */
export const buildOptions = (
  query: string,
  local: FindGroups,
  server: ServerFind,
  actions: Array<'ask' | 'describe'>,
  { t }: FindWords = ENGLISH
): FindOption[] => {
  const q = query.trim();
  if (!q) return [];
  const seen = new Set<string>();
  const out: FindOption[] = [];
  for (const e of local.species) {
    seen.add(e.name);
    out.push({
      id: `species-${e.name}`,
      group: 'species',
      name: e.name,
      spriteId: e.id,
      detail: `${pad(e.id)} · ${e.genus}`
    });
  }
  for (const hit of local.looks) {
    seen.add(hit.entry.name);
    out.push({
      id: `looks-${hit.entry.name}`,
      group: 'looks',
      name: hit.entry.name,
      spriteId: hit.entry.id,
      detail: hit.why.join(', ')
    });
  }
  if (server.status === 'done' && server.q === q)
    for (const hit of server.hits) {
      if (seen.has(hit.name)) continue;
      seen.add(hit.name);
      out.push({
        id: `server-${hit.name}`,
        group: 'server',
        name: hit.name,
        spriteId: hit.id,
        detail: hit.why.join(', ')
      });
    }
  for (const action of actions)
    out.push({
      id: `action-${action}`,
      group: 'actions',
      action,
      label: t(action === 'ask' ? 'smart.action.ask' : 'smart.action.describe', { q })
    });
  return out;
};

/** "2 species and 3 by looks for “fox”", for the live region, in the UI language. */
export const findStatus = (
  query: string,
  options: FindOption[],
  ready: boolean,
  { t, plural }: FindWords = ENGLISH
): string => {
  const q = query.trim();
  if (!q) return '';
  if (!ready) return t('smart.status.loading');
  const count = (group: FindGroupId) => options.filter((o) => o.group === group).length;
  const parts = [
    count('species') && plural('smart.status.species', count('species')),
    count('looks') && t('smart.status.looks', { count: count('looks') }),
    count('server') && t('smart.status.server', { count: count('server') })
  ].filter((part): part is string => Boolean(part));
  if (!parts.length) return t('smart.status.none', { q });
  const list =
    parts.length > 1
      ? `${parts.slice(0, -1).join(t('smart.status.comma'))}${t('smart.status.and')}${parts[parts.length - 1]}`
      : parts[0];
  return t('smart.status.for', { list, q });
};
