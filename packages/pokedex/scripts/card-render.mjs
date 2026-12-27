#!/usr/bin/env node
/**
 * Draws synthetic trading-card photos for the card reader's evaluation, from
 * our own plain template: a name, HP, a number, invented attack names and a
 * few flat shapes. No real card layout, artwork, scan or photo is used.
 *
 *   node scripts/card-render.mjs [--set eval|tune] [--out <dir>]
 *
 * Everything that varies (species, font, colours, blur, glare, tilt, turn,
 * light, JPEG quality) comes from a seeded generator, so a set is the same on
 * every run. The two sets share no species: options may be tuned on `tune`,
 * results are reported on `eval`. Images go outside the repo (default
 * <cache>/cards/<set>), next to cards.json with what each one shows.
 *
 * Fonts are the ones macOS ships; on another system the fallbacks draw
 * different pixels, so compare results only between runs on the same system.
 */
/* global document -- used only inside callbacks that run in the browser */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { arg, cacheDir } from './clip-common.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));

export const CARD_SETS = {
  /** For choosing options. Species whose number divides by 5. */
  tune: { seed: 20261, perLanguage: 12, has: (id) => id % 5 === 0 },
  /** For the reported numbers. All other species. */
  eval: { seed: 20262, perLanguage: 50, has: (id) => id % 5 !== 0 }
};

const LATIN_FONTS = ['Helvetica Neue', 'Gill Sans', 'Futura', 'Georgia', 'Verdana', 'Trebuchet MS', 'Avenir Next'];
const JAPANESE_FONTS = ['Hiragino Sans', 'Hiragino Mincho ProN', 'Hiragino Maru Gothic ProN'];
const KOREAN_FONTS = ['Apple SD Gothic Neo', 'AppleMyungjo'];
const CHINESE_FONTS = ['PingFang SC', 'Songti SC', 'Heiti SC'];

/** The words around the name, per language: stage, "evolves from", HP label, two invented attacks. */
const WORDS = {
  en: {
    fonts: LATIN_FONTS,
    hp: 'HP',
    stages: ['Basic', 'Stage 1'],
    from: 'Evolves from {n}',
    attacks: ['Quick Hit', 'Heavy Fall']
  },
  de: {
    fonts: LATIN_FONTS,
    hp: 'KP',
    stages: ['Basis', 'Phase 1'],
    from: 'Entwickelt sich aus {n}',
    attacks: ['Schneller Hieb', 'Schwerer Fall']
  },
  fr: {
    fonts: LATIN_FONTS,
    hp: 'PV',
    stages: ['De base', 'Niveau 1'],
    from: 'Évolution de {n}',
    attacks: ['Coup rapide', 'Chute lourde']
  },
  es: {
    fonts: LATIN_FONTS,
    hp: 'PS',
    stages: ['Básico', 'Fase 1'],
    from: 'Evoluciona de {n}',
    attacks: ['Golpe veloz', 'Caída pesada']
  },
  it: {
    fonts: LATIN_FONTS,
    hp: 'PS',
    stages: ['Base', 'Fase 1'],
    from: 'Si evolve da {n}',
    attacks: ['Colpo svelto', 'Caduta pesante']
  },
  ja: {
    fonts: JAPANESE_FONTS,
    hp: 'HP',
    stages: ['たね', '1進化'],
    from: '{n}から進化',
    attacks: ['はやいパンチ', 'おもいおちかた']
  },
  ko: {
    fonts: KOREAN_FONTS,
    hp: 'HP',
    stages: ['기본', '1진화'],
    from: '{n}에서 진화',
    attacks: ['빠른 주먹', '무거운 낙하']
  },
  'zh-Hans': {
    fonts: CHINESE_FONTS,
    hp: 'HP',
    stages: ['基础', '1阶进化'],
    from: '从{n}进化而来',
    attacks: ['快速出拳', '沉重下落']
  }
};
export const LANGUAGES = Object.keys(WORDS);

/** Card background, panel and ink; the last one prints light text on dark. */
const PALETTES = [
  { card: '#f2d45c', panel: '#fbf3cf', ink: '#1b1b1b' },
  { card: '#8fc7e8', panel: '#e6f3fb', ink: '#14202b' },
  { card: '#a9d39a', panel: '#eef8ea', ink: '#17240f' },
  { card: '#e9a08b', panel: '#fbeae4', ink: '#2b1410' },
  { card: '#3d4560', panel: '#59627f', ink: '#f7f7f2' }
];
const TABLES = ['#6b5a48', '#d8d4cc', '#2f3338', '#8a9a8c'];

/** mulberry32: a small seeded generator, 0 <= x < 1. */
const generator = (seed) => {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

const readNames = () => JSON.parse(fs.readFileSync(path.resolve(here, '../public/species-names.json'), 'utf8'));

/** What every card of a set shows and how it was "photographed". Pure: same set, same seed, same cards. */
export const cardSpecs = (set, { seed = CARD_SETS[set].seed, perLanguage = CARD_SETS[set].perLanguage } = {}) => {
  const { languages, names } = readNames();
  const ids = Object.keys(names).map(Number).filter(CARD_SETS[set].has);
  const random = generator(seed);
  const between = (lo, hi, digits = 2) => Number((lo + random() * (hi - lo)).toFixed(digits));
  const pick = (list) => list[Math.floor(random() * list.length)];
  const specs = [];
  for (const language of LANGUAGES) {
    const column = languages.indexOf(language);
    const left = [...ids];
    for (let i = 0; i < perLanguage; i++) {
      const speciesId = left.splice(Math.floor(random() * left.length), 1)[0];
      const evolves = random() < 0.35;
      specs.push({
        id: `${set}-${language}-${String(i + 1).padStart(2, '0')}`,
        language,
        speciesId,
        name: names[speciesId][column],
        // A second, smaller name near the top: the usual way to read the wrong species.
        evolvesFrom: evolves ? names[pick(ids.filter((id) => id !== speciesId))][column] : null,
        hp: 30 + 10 * Math.floor(random() * 28),
        collector: `${String(1 + Math.floor(random() * 198)).padStart(3, '0')}/198`,
        font: pick(WORDS[language].fonts),
        weight: pick([500, 700, 800]),
        palette: Math.floor(random() * PALETTES.length),
        table: Math.floor(random() * TABLES.length),
        size: between(40, 56, 0),
        blur: between(0, 2.2),
        glare: between(0, 0.6),
        glareAt: between(5, 95, 0),
        glareAngle: between(20, 160, 0),
        tiltX: between(-14, 14, 1),
        tiltY: between(-14, 14, 1),
        turn: between(-6, 6, 1),
        light: between(0.7, 1.1),
        quality: Math.round(between(55, 90, 0))
      });
    }
  }
  return specs;
};

const escape = (text) => text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

export const CARD_PHOTO = { width: 900, height: 1220 };

/** One card photo as an HTML page of CARD_PHOTO size. */
export const cardHtml = (c) => {
  const words = WORDS[c.language];
  const p = PALETTES[c.palette];
  const stage = c.evolvesFrom ? words.stages[1] : words.stages[0];
  const attacks = words.attacks
    .map((name, i) => `<div class="attack"><span>${escape(name)}</span><b>${20 + i * 30}</b></div>`)
    .join('');
  return `<!doctype html><html lang="${c.language}"><meta charset="utf-8"><style>
*{box-sizing:border-box;margin:0}
body{width:${CARD_PHOTO.width}px;height:${CARD_PHOTO.height}px;overflow:hidden;background:${TABLES[c.table]}}
.photo{width:100%;height:100%;display:grid;place-items:center;perspective:1800px;filter:blur(${c.blur}px) brightness(${c.light})}
.card{position:relative;width:760px;height:1060px;padding:34px;border-radius:32px;overflow:hidden;color:${p.ink};
 background:${p.card};font-family:"${c.font}",sans-serif;
 transform:rotateX(${c.tiltX}deg) rotateY(${c.tiltY}deg) rotate(${c.turn}deg)}
.stage{font-size:20px;height:28px;white-space:nowrap}
.head{display:flex;justify-content:space-between;align-items:baseline;height:80px;white-space:nowrap}
.name{font-size:${c.size}px;font-weight:${c.weight}}
.hp{font-size:34px;font-weight:700}
.art{position:relative;height:430px;background:${p.panel};border-radius:12px;overflow:hidden}
.art i{position:absolute;border-radius:50%;background:${p.card};opacity:.7}
.number{font-size:20px;padding:12px 0;text-align:center}
.attack{display:flex;justify-content:space-between;font-size:32px;padding:22px 8px}
.foot{position:absolute;left:34px;bottom:26px;font-size:20px}
.glare{position:absolute;inset:0;background:linear-gradient(${c.glareAngle}deg,
 transparent ${c.glareAt - 14}%,rgba(255,255,255,${c.glare}) ${c.glareAt}%,transparent ${c.glareAt + 14}%)}
</style><div class="photo"><div class="card">
<div class="stage">${escape(stage)}${c.evolvesFrom ? ` &nbsp; ${escape(words.from.replace('{n}', c.evolvesFrom))}` : ''}</div>
<div class="head"><span class="name">${escape(c.name)}</span><span class="hp">${words.hp} ${c.hp}</span></div>
<div class="art"><i style="left:18%;top:20%;width:260px;height:260px"></i><i style="left:52%;top:42%;width:170px;height:170px"></i></div>
<div class="number">No. ${String(c.speciesId).padStart(4, '0')}</div>
${attacks}<div class="foot">${c.collector}</div><div class="glare"></div></div></div></html>`;
};

/** Draws the cards that are not in `dir` yet, in one Chromium page; returns the image paths. */
export const renderCards = async (specs, dir) => {
  fs.mkdirSync(dir, { recursive: true });
  // The page is part of the key: a changed template or seed never reuses an old image.
  const list = path.join(dir, 'cards.json');
  const wanted = JSON.stringify(specs.map((c) => ({ ...c, html: cardHtml(c) })));
  const fresh = fs.existsSync(list) && fs.readFileSync(list, 'utf8') === wanted;
  const files = specs.map((c) => path.join(dir, `${c.id}.jpg`));
  if (fresh && files.every((f) => fs.existsSync(f))) return files;
  const { chromium } = await import('@playwright/test');
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: CARD_PHOTO });
    for (const [i, spec] of specs.entries()) {
      await page.setContent(cardHtml(spec));
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      await page.screenshot({ path: files[i], type: 'jpeg', quality: spec.quality });
    }
  } finally {
    await browser.close();
  }
  fs.writeFileSync(list, wanted);
  return files;
};

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const set = arg('set', 'eval');
  const dir = path.resolve(arg('out', path.join(cacheDir(), 'cards', set)));
  const files = await renderCards(cardSpecs(set), dir);
  console.log(`${files.length} cards in ${dir}`);
}
