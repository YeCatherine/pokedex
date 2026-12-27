import type { OcrLine } from '@pokedex/core';
import type { Language } from '../../../i18n';

interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** The part of a Tesseract.js line this reader uses. */
export interface TesseractLine {
  text: string;
  /** 0-100. */
  confidence: number;
  bbox: Box;
  words: { bbox: Box }[];
}

/** The engine puts spaces between Japanese and Chinese characters; the languages do not. */
const CJK = '[\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}ー]';
const GAP = new RegExp(`(?<=${CJK})\\s+(?=${CJK})`, 'gu');
const closeGaps = (text: string) => text.replace(GAP, '');
const UNSPACED: readonly Language[] = ['ja', 'zh-Hans'];

const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];

/**
 * Tesseract's lines (pixels of the photo) as the matcher wants them
 * (fractions of the photo). The matcher takes the tallest line for the name,
 * so a line is as tall as its middle word: on a card photographed at an
 * angle, the box around a long line of small print is taller than its text.
 */
export const toOcrLines = (
  lines: readonly TesseractLine[],
  photo: { width: number; height: number },
  language: Language
): OcrLine[] =>
  lines.flatMap((line) => {
    const trimmed = line.text.trim();
    if (!trimmed || !line.words.length) return [];
    const { x0, y0, x1, y1 } = line.bbox;
    const height = median(line.words.map((w) => w.bbox.y1 - w.bbox.y0));
    return {
      text: UNSPACED.includes(language) ? closeGaps(trimmed) : trimmed,
      confidence: line.confidence / 100,
      box: {
        x: x0 / photo.width,
        y: ((y0 + y1) / 2 - height / 2) / photo.height,
        w: (x1 - x0) / photo.width,
        h: height / photo.height
      }
    };
  });
