import { toOcrLines, type TesseractLine } from './ocrLines';

const word = (text: string, x0: number, y0: number, x1: number, y1: number) => ({ text, bbox: { x0, y0, x1, y1 } });
const line = (text: string, words: ReturnType<typeof word>[], confidence = 90): TesseractLine => ({
  text,
  confidence,
  words,
  bbox: {
    x0: Math.min(...words.map((w) => w.bbox.x0)),
    y0: Math.min(...words.map((w) => w.bbox.y0)),
    x1: Math.max(...words.map((w) => w.bbox.x1)),
    y1: Math.max(...words.map((w) => w.bbox.y1))
  }
});
const photo = { width: 1000, height: 2000 };

test('gives the matcher text, a 0-1 confidence and a box in fractions of the whole photo', () => {
  const [l] = toOcrLines([line('Pikachu\n', [word('Pikachu', 100, 200, 400, 300)], 85)], photo, 'en');
  expect(l).toEqual({ text: 'Pikachu', confidence: 0.85, box: { x: 0.1, y: 0.1, w: 0.3, h: 0.05 } });
});

test('a long line on a turned card is as tall as its words, not as its slanted box', () => {
  const words = [
    word('Evolves', 100, 100, 200, 130),
    word('from', 210, 115, 270, 145),
    word('Pichu', 280, 130, 380, 160)
  ];
  const [l] = toOcrLines([line('Evolves from Pichu', words)], photo, 'en');
  // The box is 60 px tall; every word is 30 px.
  expect(l.box.h).toBeCloseTo(30 / 2000);
  // Its centre stays where the line is.
  expect(l.box.y + l.box.h / 2).toBeCloseTo(130 / 2000);
});

test('closes the gaps the engine leaves between Japanese and Chinese characters, not around Latin words', () => {
  const read = (text: string, language: 'ja' | 'zh-Hans' | 'ko' | 'en') =>
    toOcrLines([line(text, [word(text, 0, 0, 10, 10)])], photo, language)[0].text;
  expect(read('ピ カ チ ュ ウ HP 60', 'ja')).toBe('ピカチュウ HP 60');
  expect(read('皮 卡 丘', 'zh-Hans')).toBe('皮卡丘');
  // Korean writes spaces, and so does everyone else.
  expect(read('그랑블루에서 진화', 'ko')).toBe('그랑블루에서 진화');
  expect(read('Mr. Mime', 'en')).toBe('Mr. Mime');
});

test('leaves out blank lines and lines without words', () => {
  expect(
    toOcrLines(
      [line(' \n', [word(' ', 0, 0, 5, 5)]), { ...line('x', [word('x', 0, 0, 5, 5)]), words: [] }],
      photo,
      'en'
    )
  ).toEqual([]);
});
