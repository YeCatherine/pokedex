/** Card reader: OCR lines from a photo of a trading card -> species. */
export { cardNames } from './names';
export {
  matchCardText,
  normalizeName,
  ocrDistance,
  parseHp,
  parseNumber,
  type CardCandidate,
  type CardMatch,
  type CardMatchOptions,
  type NameTable,
  type OcrBox,
  type OcrLine
} from './match';
