/**
 * The OpenStreetMap tile usage policy (https://operations.osmfoundation.org/policies/tiles/),
 * as far as the build decides it: the canonical tile URL, visible attribution
 * that links to the copyright page, and a Referer the browser may send
 * (a page-wide no-referrer policy would strip it from every tile request).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { OSM_ATTRIBUTION, OSM_TILE_URL } from './nearbyConfig';

const read = (file: string) => readFileSync(join(__dirname, '../../..', file), 'utf8');

test('the default tile URL is the one the policy names: https, no a/b/c subdomains', () => {
  expect(OSM_TILE_URL).toBe('https://tile.openstreetmap.org/{z}/{x}/{y}.png');
});

test('the attribution names the contributors and links to the copyright page', () => {
  expect(OSM_ATTRIBUTION).toContain('href="https://www.openstreetmap.org/copyright"');
  expect(OSM_ATTRIBUTION).toMatch(/OpenStreetMap<\/a> contributors/);
});

test('no page-wide policy strips the Referer from tile requests', () => {
  const html = read('index.html');
  expect(html).not.toMatch(/<meta[^>]+name=["']referrer["'][^>]+content=["'](no-referrer|same-origin)["']/i);
});
