import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, test } from 'vitest';
import {
  cardNames,
  matchCardText,
  normalizeName,
  ocrDistance,
  parseHp,
  parseNumber,
  type NameTable,
  type OcrLine
} from '.';

/** A line of text at a place on the card; the box is in 0–1 image coordinates. */
const line = (text: string, y: number, h: number, confidence = 0.9, x = 0.08, w = 0.6): OcrLine => ({
  text,
  box: { x, y, w, h },
  confidence
});

/** The usual card: big name top left, HP top right, attacks and the number lower down. */
const card = (name: string, extra: OcrLine[] = []): OcrLine[] => [
  line('Basic', 0.03, 0.025),
  line(name, 0.05, 0.06),
  line('HP 60', 0.055, 0.045, 0.9, 0.7, 0.2),
  line('Thunder Shock 20', 0.62, 0.035),
  line('Gnaw 10', 0.7, 0.035),
  ...extra
];

describe('normalizeName', () => {
  test('folds case, accents, spaces and punctuation', () => {
    expect(normalizeName('Flabébé')).toBe('flabebe');
    expect(normalizeName('Mr. Mime')).toBe('mrmime');
    expect(normalizeName('Farfetch’d')).toBe('farfetchd');
    expect(normalizeName('Ｐｉｋａｃｈｕ')).toBe('pikachu');
  });

  test('keeps kana voicing marks and hangul syllables intact', () => {
    expect(normalizeName('ガーディ')).toBe('ガーディ');
    expect(normalizeName('ｶﾞｰﾃﾞｨ')).toBe('ガーディ');
    expect(normalizeName('피카츄')).toBe('피카츄');
  });

  test('reads Cyrillic and Greek look-alikes inside Latin words as Latin', () => {
    // "Рikасhu" with a Cyrillic Р, а and с, as OCR sometimes returns it.
    expect(normalizeName('\u0420ik\u0430\u0441hu')).toBe('pikachu');
  });

  test('keeps the gender signs that tell the two Nidoran apart', () => {
    expect(normalizeName('Nidoran♀')).toBe('nidoran♀');
  });
});

describe('ocrDistance', () => {
  test('charges less for letters OCR mixes up than for other changes', () => {
    expect(ocrDistance('pikachv', 'pikachu')).toBeLessThan(ocrDistance('pikachz', 'pikachu'));
    expect(ocrDistance('pikachz', 'pikachu')).toBe(1);
    expect(ocrDistance('ピカチュウ', 'ピカチユウ')).toBeLessThan(1);
  });

  test('counts a swap of two neighbours as one edit', () => {
    expect(ocrDistance('pikahcu', 'pikachu')).toBe(1);
  });

  test('is zero only for equal strings', () => {
    expect(ocrDistance('eevee', 'eevee')).toBe(0);
    expect(ocrDistance('', 'mew')).toBe(3);
    expect(ocrDistance('mew', '')).toBe(3);
  });
});

describe('parseHp and parseNumber', () => {
  test('reads HP in the label each language prints', () => {
    expect(parseHp([line('HP 60', 0.05, 0.04)])).toBe(60);
    expect(parseHp([line('120 HP', 0.05, 0.04)])).toBe(120);
    expect(parseHp([line('PV70', 0.05, 0.04)])).toBe(70);
    expect(parseHp([line('KP 90', 0.05, 0.04)])).toBe(90);
    expect(parseHp([line('Gnaw 10', 0.7, 0.04)])).toBeUndefined();
  });

  test('reads the printed national number and ignores impossible ones', () => {
    expect(parseNumber([line('No. 025', 0.9, 0.02)])).toBe(25);
    expect(parseNumber([line('#0132', 0.9, 0.02)])).toBe(132);
    expect(parseNumber([line('NO.0025 Mouse Pokémon', 0.5, 0.02)])).toBe(25);
    expect(parseNumber([line('No. 9999', 0.9, 0.02)])).toBeUndefined();
    expect(parseNumber([line('Gnaw 10', 0.7, 0.04)])).toBeUndefined();
  });
});

describe('matchCardText with the shipped names', () => {
  test('reads a clean English name', () => {
    const result = matchCardText(card('Pikachu'));
    expect(result.status).toBe('match');
    expect(result.candidates[0]).toMatchObject({ speciesId: 25, name: 'Pikachu', locale: 'en', score: 1 });
    expect(result.hp).toBe(60);
  });

  test('forgives an OCR typo ("Pikachv")', () => {
    const result = matchCardText(card('Pikachv'));
    expect(result.status).toBe('match');
    expect(result.candidates[0].speciesId).toBe(25);
    expect(result.candidates[0].score).toBeGreaterThan(0.9);
  });

  test('reads names in other languages and says which', () => {
    expect(matchCardText(card('Glumanda')).candidates[0]).toMatchObject({ speciesId: 4, locale: 'de' });
    expect(matchCardText(card('Salamèche')).candidates[0]).toMatchObject({ speciesId: 4, locale: 'fr' });
    expect(matchCardText(card('ピカチュウ')).candidates[0]).toMatchObject({ speciesId: 25, locale: 'ja' });
    expect(matchCardText(card('피카츄')).candidates[0]).toMatchObject({ speciesId: 25, locale: 'ko' });
    expect(matchCardText(card('皮卡丘')).candidates[0]).toMatchObject({ speciesId: 25, locale: 'zh-Hans' });
  });

  test('reports the preferred locale when several languages spell the name the same', () => {
    const result = matchCardText(card('Pikachu'), { locale: 'it' });
    expect(result.candidates[0]).toMatchObject({ speciesId: 25, locale: 'it' });
  });

  test('copes with mixed scripts: Cyrillic look-alikes and a Latin name beside Japanese text', () => {
    expect(matchCardText(card('\u0420ik\u0430\u0441hu')).candidates[0].speciesId).toBe(25);
    const mixed = matchCardText(card('たね Bulbasaur'));
    expect(mixed.status).toBe('match');
    expect(mixed.candidates[0].speciesId).toBe(1);
  });

  test('finds the name when OCR glues the HP onto the name line', () => {
    const result = matchCardText([line('Charmander HP 70', 0.05, 0.06)]);
    expect(result.status).toBe('match');
    expect(result.candidates[0].speciesId).toBe(4);
    expect(result.hp).toBe(70);
  });

  test('reads a two-word name split into tokens', () => {
    expect(matchCardText(card('Mr. Mime')).candidates[0].speciesId).toBe(122);
  });

  test('says none, not a guess, when the name line is missing', () => {
    // Only the attack text survived; "Pikachu" in the lower half must not count as the name.
    const lines = [line('HP 60', 0.055, 0.045), line('Pikachu used Gnaw', 0.7, 0.03), line('No. 025', 0.92, 0.02)];
    const result = matchCardText(lines);
    expect(result.status).toBe('none');
    expect(result.candidates).toEqual([]);
    expect(result.number).toBe(25);
  });

  test('says none for an empty read and for top-band noise', () => {
    expect(matchCardText([])).toEqual({ status: 'none', candidates: [] });
    expect(matchCardText([line('~~ ## !!', 0.05, 0.06)]).status).toBe('none');
    expect(matchCardText([line('Qzxv Wqkj', 0.05, 0.06)]).status).toBe('none');
  });

  test('ignores lines the OCR itself does not trust', () => {
    expect(matchCardText([line('Pikachu', 0.05, 0.06, 0.05)]).status).toBe('none');
  });

  test('picks the largest text in the top band as the name', () => {
    // The small "Evolves from Pichu" line sits in the band too; the big line wins.
    const lines = [line('Evolves from Pichu', 0.02, 0.02), line('Raichu', 0.05, 0.07)];
    const result = matchCardText(lines);
    expect(result.status).toBe('match');
    expect(result.candidates[0].speciesId).toBe(26);
  });

  test.each([
    'Stage 1 Evolves from Gastly',
    'Phase 1 Entwickelt sich aus Nebulak',
    'Niveau 1 Évolutior de Fantominus',
    'Fase 1 Evoluciona de Gastly',
    'Fase 1 Si evolve da Gastly',
    '1進化ゴースから進化',
    '1진화 고오스에서 진화',
    '1阶进化从鬼斯进化而来'
  ])('never takes the species it evolved from for the name: %s', (text) => {
    // The real name line was lost; the small print above it was read well.
    expect(matchCardText([line(text, 0.04, 0.03)]).status).toBe('none');
    // And it does not outrank a name that was read.
    expect(matchCardText([line(text, 0.04, 0.08), line('Haunter', 0.1, 0.06)]).candidates[0].speciesId).toBe(93);
  });

  test('names that only resemble the word "evolve" are still names', () => {
    expect(matchCardText(card('Evoli')).candidates[0].speciesId).toBe(133);
    expect(matchCardText(card('Elevoltek')).candidates[0].speciesId).toBe(466);
  });

  test('is unsure, not wrong, when the read is too damaged', () => {
    const result = matchCardText(card('Pkchz'));
    expect(result.status).toBe('unsure');
    expect(result.candidates.length).toBeGreaterThan(0);
    expect(result.candidates.length).toBeLessThanOrEqual(3);
  });

  test('is unsure when two species tie and nothing breaks the tie', () => {
    // OCR dropped the gender sign: both Nidoran are equally likely.
    const result = matchCardText(card('Nidoran'));
    expect(result.status).toBe('unsure');
    expect(
      result.candidates
        .slice(0, 2)
        .map((c) => c.speciesId)
        .sort((a, b) => a - b)
    ).toEqual([29, 32]);
  });

  test('breaks a tie with the printed number', () => {
    const result = matchCardText(card('Nidoran', [line('No. 032', 0.92, 0.02)]));
    expect(result.status).toBe('match');
    expect(result.candidates[0].speciesId).toBe(32);
    expect(result.number).toBe(32);
  });

  test('breaks a tie with the HP when the caller knows each species’ HP', () => {
    const hpOf = (id: number) => ({ 29: 55, 32: 46 })[id];
    const female = matchCardText(
      card('Nidoran').map((l) => (l.text === 'HP 60' ? { ...l, text: 'HP 58' } : l)),
      {
        hpOf
      }
    );
    expect(female.status).toBe('match');
    expect(female.candidates[0].speciesId).toBe(29);
    const male = matchCardText(
      card('Nidoran').map((l) => (l.text === 'HP 60' ? { ...l, text: 'HP 45' } : l)),
      {
        hpOf
      }
    );
    expect(male.candidates[0].speciesId).toBe(32);
  });

  test('does not let the number overrule a clear name', () => {
    // A misread number must not turn a clean "Pikachu" into species 26.
    const result = matchCardText(card('Pikachu', [line('No. 026', 0.92, 0.02)]));
    expect(result.status).toBe('match');
    expect(result.candidates[0].speciesId).toBe(25);
  });

  test('returns at most `limit` candidates, one per species', () => {
    const result = matchCardText(card('Pkchz'), { limit: 2 });
    expect(result.candidates.length).toBeLessThanOrEqual(2);
    const ids = result.candidates.map((c) => c.speciesId);
    expect(new Set(ids).size).toBe(ids.length);
  });

  test('reads every one of the 1,025 English names back to its own species', () => {
    const table = cardNames();
    const wrong: string[] = [];
    for (const [id, row] of Object.entries(table.names)) {
      const result = matchCardText([line(row[0], 0.05, 0.06)]);
      if (result.status !== 'match' || result.candidates[0]?.speciesId !== Number(id))
        wrong.push(`${id} ${row[0]} -> ${result.status} ${result.candidates[0]?.name}`);
    }
    expect(wrong).toEqual([]);
    // 1,025 full reads; slower than the rest of the suite but well under a second each.
  }, 60_000);
});

describe('matchCardText with a custom table', () => {
  const table: NameTable = {
    version: 1,
    languages: ['en', 'ja'],
    names: { '1': ['Sparkit', 'スパーキット'], '2': ['Ripplet', 'リプレット'], '3': ['Mew', 'ミュウ'] }
  };

  test('uses the table it is given', () => {
    expect(matchCardText([line('Sparkit', 0.05, 0.06)], { names: table }).candidates[0]).toMatchObject({
      speciesId: 1,
      name: 'Sparkit'
    });
  });

  test('short names need an exact read to count as a match', () => {
    expect(matchCardText([line('Mew', 0.05, 0.06)], { names: table }).status).toBe('match');
    expect(matchCardText([line('Mcw', 0.05, 0.06)], { names: table }).status).not.toBe('match');
  });

  test('a wider top band lets a lower name line in', () => {
    const low = [line('Ripplet', 0.4, 0.06)];
    expect(matchCardText(low, { names: table }).status).toBe('none');
    expect(matchCardText(low, { names: table, topBand: 0.5 }).status).toBe('match');
  });
});

describe('names.ts', () => {
  test('matches the web app’s species-names.json', () => {
    const web = JSON.parse(
      readFileSync(resolve(__dirname, '../../../pokedex/public/species-names.json'), 'utf8')
    ) as NameTable;
    const ours = cardNames();
    expect(ours.languages).toEqual(web.languages);
    expect(ours.names).toEqual(web.names);
    expect(Object.keys(ours.names)).toHaveLength(1025);
  });
});
