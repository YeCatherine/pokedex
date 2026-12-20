/**
 * Compare feature benchmark: the same measurements for any build of the app,
 * so the local Compare (P12) and a remote Compare (P13) are compared under
 * identical conditions.
 *
 *   node bench/compare.bench.cjs --target local=http://127.0.0.1:5208 [--target remote=http://127.0.0.1:5209 ...]
 *        [--allow remote=http://127.0.0.1:5205] [--chunk remote='/remoteEntry\.js$|/assets/compare-']
 *        [--runs 5] [--warmup 1] [--out-dir results/]
 *
 * Each --target is a label and the origin of a host build served under
 * /pokedex/ with the fixture data, e.g.
 *   pnpm e2e:build && PORT=5208 BUILD_DIR=build-e2e node e2e/fixtures/server.js
 * --allow adds origins that target may also load from (the remote's), and
 * --chunk overrides the pattern of its feature script(s) (default
 * /assets/compare-<hash>.js). Results go to <out-dir>/<label>.json (one file
 * per target, read by compare-diff.cjs); with one target and no --out-dir,
 * to stdout.
 *
 * Fairness: targets are measured in rounds, one run of each per round, with
 * the order rotated every round, so drift on the machine lands on all
 * targets alike. The first --warmup rounds are measured and thrown away.
 *
 * Settings: Chromium from @playwright/test, headless, 1440x900 at DPR 1, no
 * throttling, a new context per run (cold cache), service workers blocked,
 * requests to any origin not allowed aborted (and reported as leaked).
 *
 * Measures per run (ms from navigation start unless noted):
 *   deep link /compare?names=fernlynx,cloudseal,ripplet
 *     featureScriptMs  the feature script(s) finished loading (resource timing)
 *     tableReadyMs     all three totals rendered
 *     fcp, lcp, cls
 *   from a loaded Explore page
 *     openMs           Compare nav click -> picker usable (includes loading the feature)
 *     addMs            add a third creature with the picker -> its total rendered
 *   bytes
 *     featureBytes     encoded and decoded size of the feature script(s)
 *     routeJsBytes     encoded JS loaded for the deep link
 *     unsized          scripts whose size the page cannot see (cross-origin
 *                      without Timing-Allow-Origin); any makes bytes wrong
 * Each result has the median and the min/max (spread) of every metric.
 */
const fs = require('fs');
const path = require('path');

const NAMES = ['fernlynx', 'cloudseal', 'ripplet'];
const DEFAULT_CHUNK = '/assets/compare-[^/]+\\.js$';
const METRIC_KEYS = ['featureScriptMs', 'tableReadyMs', 'fcp', 'lcp', 'cls', 'openMs', 'addMs', 'routeJsBytes'];

/** `--key value` pairs; repeated keys collect into an array. */
const parseArgs = (argv) => {
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    if (!argv[i].startsWith('--')) continue;
    const key = argv[i].slice(2);
    const value = argv[i + 1];
    i += 1;
    (args[key] = args[key] || []).push(value);
  }
  return args;
};

/** ['a=x', 'b=y'] -> { a: 'x', b: 'y' } */
const byLabel = (values = []) =>
  Object.fromEntries(values.map((value) => [value.slice(0, value.indexOf('=')), value.slice(value.indexOf('=') + 1)]));

/** Targets from the arguments: label, origin, allowed origins, feature-script pattern. */
const targetsFrom = (args) => {
  const allow = byLabel(args.allow);
  const chunk = byLabel(args.chunk);
  return (args.target || []).map((value) => {
    const [label, origin] = Object.entries(byLabel([value]))[0];
    if (!label || !/^https?:\/\/[^/]+$/.test(origin))
      throw new Error(`--target must be label=http://host:port, got "${value}"`);
    return {
      label,
      origin,
      allowed: [origin, ...(allow[label] ? allow[label].split(',') : [])],
      chunk: chunk[label] || DEFAULT_CHUNK
    };
  });
};

/** The run order of a round: targets rotated by the round number. */
const roundOrder = (targets, round) => targets.map((_, i) => targets[(i + round) % targets.length]);

const median = (values) => {
  const sorted = values.filter((v) => typeof v === 'number').sort((a, b) => a - b);
  if (!sorted.length) return null;
  const mid = Math.floor(sorted.length / 2);
  const value = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  return +value.toFixed(4);
};

const spread = (values) => {
  const known = values.filter((v) => typeof v === 'number');
  return known.length ? { min: Math.min(...known), max: Math.max(...known) } : null;
};

/** Median and spread of every metric over the kept runs. */
const summarise = (runs) => ({
  median: {
    ...Object.fromEntries(METRIC_KEYS.map((k) => [k, median(runs.map((r) => r[k]))])),
    featureBytes: runs[0] ? runs[0].featureBytes : null
  },
  spread: Object.fromEntries(METRIC_KEYS.map((k) => [k, spread(runs.map((r) => r[k]))]))
});

module.exports = { parseArgs, targetsFrom, roundOrder, median, spread, summarise };

// Browser side ----------------------------------------------------------------

const newPage = async (browser, target, leaked) => {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 1,
    serviceWorkers: 'block'
  });
  const page = await context.newPage();
  await page.route('**/*', (route) => {
    const url = route.request().url();
    if (url.startsWith('data:') || target.allowed.includes(new URL(url).origin)) return route.continue();
    leaked.push(url);
    return route.abort();
  });
  await page.addInitScript(() => {
    window.__lcp = 0;
    window.__cls = 0;
    new PerformanceObserver((l) => {
      for (const e of l.getEntries()) window.__lcp = e.startTime;
    }).observe({ type: 'largest-contentful-paint', buffered: true });
    new PerformanceObserver((l) => {
      for (const e of l.getEntries()) if (!e.hadRecentInput) window.__cls += e.value;
    }).observe({ type: 'layout-shift', buffered: true });
  });
  return { context, page };
};

/** performance.now() at which `selector` matches `count` elements with a digit in their text. */
const waitTime = (page, selector, count) =>
  page.evaluate(
    ([sel, n]) =>
      new Promise((resolve) => {
        const done = () =>
          [...document.querySelectorAll(sel)].filter((el) => /\d/.test(el.textContent || '')).length >= n;
        if (done()) return resolve(performance.now());
        const observer = new MutationObserver(() => {
          if (done()) {
            observer.disconnect();
            resolve(performance.now());
          }
        });
        observer.observe(document.body, { childList: true, subtree: true, characterData: true });
      }),
    [selector, count]
  );

const measure = async (browser, target) => {
  const leaked = [];
  const run = {};

  // 1. Deep link straight to a three-way comparison.
  {
    const { context, page } = await newPage(browser, target, leaked);
    await page.goto(`${target.origin}/pokedex/compare?names=${NAMES.join(',')}`);
    run.tableReadyMs = +(await waitTime(page, 'main tfoot td', 3)).toFixed(1);
    await page.waitForTimeout(300);
    Object.assign(
      run,
      await page.evaluate((pattern) => {
        const scripts = performance
          .getEntriesByType('resource')
          .filter((e) => e.initiatorType === 'script' || /\.m?js(\?|$)/.test(e.name));
        const feature = scripts.filter((e) => new RegExp(pattern).test(e.name));
        return {
          featureScriptMs: feature.length ? +Math.max(...feature.map((e) => e.responseEnd)).toFixed(1) : null,
          featureBytes: {
            encoded: feature.reduce((s, e) => s + e.encodedBodySize, 0),
            decoded: feature.reduce((s, e) => s + e.decodedBodySize, 0)
          },
          routeJsBytes: scripts.reduce((s, e) => s + e.encodedBodySize, 0),
          // Cross-origin files served without Timing-Allow-Origin report size 0: their bytes are missing above.
          unsized: scripts.filter((e) => e.decodedBodySize === 0).map((e) => e.name),
          fcp: +((performance.getEntriesByName('first-contentful-paint')[0] || {}).startTime || 0).toFixed(1),
          lcp: +window.__lcp.toFixed(1),
          cls: +window.__cls.toFixed(4)
        };
      }, target.chunk)
    );
    await context.close();
  }

  // 2. From Explore: open Compare (the feature loads now), then add a creature.
  {
    const { context, page } = await newPage(browser, target, leaked);
    await page.goto(`${target.origin}/pokedex/`);
    await page.locator('main .pokemon-grid .pokemon-card').nth(29).waitFor();
    const start = await page.evaluate(() => performance.now());
    await page.getByRole('link', { name: 'Compare' }).first().click();
    await page.getByLabel('Add a species').waitFor();
    run.openMs = +((await page.evaluate(() => performance.now())) - start).toFixed(1);

    await page.goto(`${target.origin}/pokedex/compare?names=${NAMES.slice(0, 2).join(',')}`);
    await waitTime(page, 'main tfoot td', 2);
    await page.getByLabel('Add a species').selectOption(NAMES[2]);
    const addStart = await page.evaluate(() => performance.now());
    await page.getByRole('button', { name: 'Add' }).click();
    run.addMs = +((await waitTime(page, 'main tfoot td', 3)) - addStart).toFixed(1);
    await context.close();
  }
  run.leaked = leaked;
  return run;
};

const main = async () => {
  const args = parseArgs(process.argv.slice(2));
  const targets = targetsFrom(args);
  if (!targets.length) throw new Error('give at least one --target label=origin');
  const runs = Number((args.runs || [5])[0]);
  const warmup = Number((args.warmup || [1])[0]);
  const outDir = args['out-dir'] && args['out-dir'][0];
  if (targets.length > 1 && !outDir) throw new Error('--out-dir is required with more than one target');

  const { chromium } = require(require.resolve('@playwright/test', { paths: [process.cwd()] }));
  const browser = await chromium.launch();
  const kept = Object.fromEntries(targets.map((t) => [t.label, []]));
  for (let round = 0; round < warmup + runs; round += 1) {
    for (const target of roundOrder(targets, round)) {
      const run = await measure(browser, target);
      const phase = round < warmup ? 'warm-up' : `run ${round - warmup + 1}/${runs}`;
      process.stderr.write(`${target.label} ${phase}: ${JSON.stringify(run)}\n`);
      if (round >= warmup) kept[target.label].push(run);
    }
  }
  const settings = {
    runs,
    warmup,
    order: targets.length > 1 ? 'interleaved, rotated each round' : 'single target',
    viewport: '1440x900@1',
    throttling: 'none',
    cache: 'cold, new context per run',
    browser: browser.version(),
    node: process.version
  };
  await browser.close();

  for (const target of targets) {
    const result = {
      label: target.label,
      settings: {
        ...settings,
        origin: target.origin,
        allowed: target.allowed,
        featureScript: target.chunk,
        measuredWith: targets.map((t) => t.label)
      },
      runs: kept[target.label],
      ...summarise(kept[target.label])
    };
    const json = JSON.stringify(result, null, 2);
    if (outDir) {
      fs.mkdirSync(outDir, { recursive: true });
      fs.writeFileSync(path.join(outDir, `${target.label}.json`), `${json}\n`);
    } else {
      process.stdout.write(`${json}\n`);
    }
  }
};

if (require.main === module) {
  main().catch((error) => {
    process.stderr.write(`${error.message}\n`);
    process.exit(1);
  });
}
