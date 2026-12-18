/** Numeric id at the end of a PokeAPI resource URL (`…/pokemon/25/` → 25); undefined for no URL. */
export const getIdFromURL = (url: string): number | undefined => {
  if (!url) return undefined;
  const urlParts = url.split('/');
  return Number(urlParts[urlParts.length - 2]);
};
