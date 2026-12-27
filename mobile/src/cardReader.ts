import { cardNames, matchCardText, type OcrLine } from "@pokedex/core";
import { slug } from "./names";

/**
 * Read my card: the phone's own text recognition reads a photo, and the
 * shared matcher (@pokedex/core matchCardText) turns the lines into a species.
 * A read the matcher is not sure of gives candidates to choose from, never a
 * page opened on a guess.
 */

/** What modules/card-ocr gives: text lines, boxes 0–1 from the top-left corner. */
export type CardOcr = { readText(uri: string, locale: string): Promise<OcrLine[]> };

export type CardSpecies = {
  id: number;
  /** The name in the app's catalogue: /pokemon/<page>. */
  page: string;
  /** The name as printed on the card's language. */
  name: string;
};
export type CardRead =
  | { status: "match"; species: CardSpecies }
  | { status: "unsure"; candidates: CardSpecies[] }
  | { status: "none" };

/** "Mr. Mime" (122) -> "mr-mime". */
export const cardPageOf = (speciesId: number): string =>
  slug(cardNames().names[String(speciesId)]?.[0] ?? "");

export async function readCard(ocr: CardOcr, uri: string, locale: string): Promise<CardRead> {
  const { status, candidates } = matchCardText(await ocr.readText(uri, locale), { locale });
  const species = candidates.map((c) => ({
    id: c.speciesId,
    page: cardPageOf(c.speciesId),
    name: c.name,
  }));
  if (status === "match" && species[0]) return { status, species: species[0] };
  if (status === "unsure") return { status, candidates: species };
  return { status: "none" };
}
