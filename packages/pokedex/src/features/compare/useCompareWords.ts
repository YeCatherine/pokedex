import { EN } from '../../i18n';
import type { CompareProps } from '../../contracts/compare';

export type CompareT = NonNullable<CompareProps['translate']>;

/** The host's translator when it passes one (contract 1.2.0), else English. */
export const compareWords = (translate: CompareProps['translate']): CompareT => translate ?? EN.t;
