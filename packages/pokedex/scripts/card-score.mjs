/** Scores card reads: ranking accuracy, and what the person was told (right, not sure, wrong). */

/**
 * Each row: { speciesId, status: 'match'|'unsure'|'none', species: [ids, best first] }.
 * top1/top3 look at the candidates whatever the status; right/wrong count only
 * the answers given as certain; notSure is everything else (none included).
 */
export const scoreCards = (rows) => {
  const count = (test) => rows.filter(test).length;
  const isTop = (r) => r.species[0] === r.speciesId;
  return {
    n: rows.length,
    top1: count(isTop),
    top3: count((r) => r.species.slice(0, 3).includes(r.speciesId)),
    right: count((r) => r.status === 'match' && isTop(r)),
    wrong: count((r) => r.status === 'match' && !isTop(r)),
    notSure: count((r) => r.status !== 'match'),
    none: count((r) => r.status === 'none')
  };
};
