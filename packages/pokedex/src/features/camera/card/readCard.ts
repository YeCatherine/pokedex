import { matchCardText, type CardMatch, type OcrLine } from '@pokedex/core';
import type { Language } from '../../../i18n';

/** The two ways the engine looks at a photo (see engine.ts). */
export type Look = 'whole' | 'top';
export type ReadLines = (photo: Blob, look: Look) => Promise<OcrLine[]>;

export interface CardRead {
  match: CardMatch;
  /** What was read, for the person to check. */
  lines: OcrLine[];
}

const score = ({ match }: CardRead) => match.candidates[0]?.score ?? 0;

/**
 * Reads the species off a card photo. A second, different look is taken only
 * when the first is not a clear match; if neither is, the better one stays
 * "unsure" (or "none"), it never becomes a guess.
 */
export const readCard = async (read: ReadLines, photo: Blob, language: Language): Promise<CardRead> => {
  const look = async (kind: Look): Promise<CardRead> => {
    const lines = await read(photo, kind);
    return { lines, match: matchCardText(lines, { locale: language }) };
  };
  const whole = await look('whole');
  if (whole.match.status === 'match') return whole;
  const top = await look('top');
  return top.match.status === 'match' || score(top) > score(whole) ? top : whole;
};
