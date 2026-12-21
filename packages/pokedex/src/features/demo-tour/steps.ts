/**
 * The guided tour of the static GitHub Pages demo (VITE_DEMO_TOUR=1). The
 * demo is English-only; every string here is deliberately English and the
 * tour renders it with lang="en" (see the i18n rule in eslint.config.mjs).
 * Plain data and pure functions, so the unit tests check every step against
 * what the static demo really does.
 */

/** Where the full local stack is described (Ask, the agent, drops, your data, ops). */
export const README_URL = 'https://github.com/YeCatherine/pokedex-monorepo#readme';

/** localStorage: "done" once the tour was finished or skipped in this browser. */
export const TOUR_STORAGE_KEY = 'pokedex.demoTour';
export const TOUR_DONE = 'done';
/** ?tour=1 starts the tour whatever the browser remembers. */
export const TOUR_PARAM = 'tour';

export interface TourStepConfig {
  id: string;
  /**
   * CSS selectors of what the step points at, tried in order; the first
   * visible match wins (the header nav on wide screens, the bottom bar on
   * phones). Empty: a centred step with no target.
   */
  targets: string[];
  title: string;
  body: string;
  link?: { label: string; href: string };
  placement?: 'top' | 'bottom' | 'left' | 'right' | 'auto' | 'center';
}

export const TOUR_STEPS: TourStepConfig[] = [
  {
    id: 'welcome',
    targets: [],
    placement: 'center',
    title: 'Welcome to the Pokédex demo',
    body:
      'This static demo runs on 30 original test creatures. Everything happens in your browser: ' +
      'no server, no account. The AI services (Ask, the agent, drops nearby) run locally with the full stack.',
    link: { label: 'How to run the full stack (README)', href: README_URL }
  },
  {
    id: 'smart-search',
    targets: ['.smart-trigger'],
    placement: 'bottom',
    title: 'Smart search (⌘K or Ctrl+K)',
    body:
      'Find looks up names on this device; Describe finds a creature by its looks ("small yellow fox") ' +
      'from an index that ships with the page. An optional in-browser model (23 MB, from Hugging Face) ' +
      'sharpens it, downloaded only if you opt in.'
  },
  {
    id: 'explore',
    targets: ['.explore-facets', '.explore-bar'],
    placement: 'auto',
    title: 'Explore',
    body:
      'Search, sort and filter by type, colour, shape or habitat. Every choice is kept in the URL, ' +
      'so a view can be bookmarked or shared.'
  },
  {
    id: 'card',
    targets: ['main .pokemon-grid .pokemon-card'],
    placement: 'auto',
    title: 'Creature cards and your Collection',
    body:
      'Open a card for stats, moves and evolutions. Capture a creature with the bookmark on its card ' +
      'to add it to your Collection: it is saved on this device and keeps working offline.'
  },
  {
    id: 'compare',
    targets: ['.app-header__nav a[href$="/compare"]', 'a.nav-item[href$="/compare"]'],
    placement: 'auto',
    title: 'Compare',
    body:
      'Put creatures side by side, stat by stat. In the full build Compare is a federated module ' +
      'loaded at runtime; here it ships with the app.'
  },
  {
    id: 'menu',
    targets: ['.more-menu__button'],
    placement: 'bottom',
    title: 'Language and theme',
    body: 'The ⋮ menu switches between eight languages and a light, dark or system theme.'
  },
  {
    id: 'finish',
    targets: [],
    placement: 'center',
    title: 'That is the tour',
    body:
      'Run the whole stack, with Ask, the agent, drops nearby and your own data, with pnpm dev. ' +
      'Take the tour again any time from the Static demo note.',
    link: { label: 'Read the README', href: README_URL }
  }
];

/** The tour's own words (buttons, progress, the demo note), English like the steps. */
export const TOUR_TEXT = {
  back: 'Back',
  next: 'Next',
  last: 'Done',
  skip: 'Skip tour',
  close: 'Close',
  progress: (step: number, total: number) => `Step ${step} of ${total}`,
  opensInNewTab: '(opens in a new tab)',
  noteLabel: 'About this demo',
  noteBadge: 'Static demo',
  noteBody:
    '30 original creatures. Search, Describe, Explore, Compare and your Collection run in your browser; ' +
    'Ask, the agent and drops need the full local stack.',
  noteLink: 'README',
  takeTour: 'Take the tour'
} as const;

/**
 * Whether to open the tour on this page view: "forced" by ?tour=1 anywhere,
 * "auto" on a first visit to Explore (the steps point at its page), or null.
 */
export const tourStart = ({
  pathname,
  search,
  remembered
}: {
  pathname: string;
  search: string;
  remembered: string | null;
}): 'forced' | 'auto' | null => {
  if (new URLSearchParams(search).get(TOUR_PARAM) === '1') return 'forced';
  if (remembered !== TOUR_DONE && (pathname === '/' || pathname === '')) return 'auto';
  return null;
};

/** The query string without ?tour=1, so a reload does not start the tour again. */
export const withoutTourParam = (search: string): string => {
  const params = new URLSearchParams(search);
  params.delete(TOUR_PARAM);
  const rest = params.toString();
  return rest ? `?${rest}` : '';
};

export type DemoData = 'live' | 'fixtures';

const LIVE_WELCOME =
  'This demo browses every real Pokémon, loaded straight from PokéAPI by your browser: ' +
  'no server of ours, no account. The AI services (Ask, the agent, drops nearby) run locally with the full stack.';

/** The tour for the demo's data. Real Pokémon change only the welcome and the note the finish step names. */
export const tourSteps = (data: DemoData): TourStepConfig[] =>
  data === 'live'
    ? TOUR_STEPS.map((step) => {
        if (step.id === 'welcome') return { ...step, body: LIVE_WELCOME };
        if (step.id === 'finish') return { ...step, body: step.body.replace('Static demo note', 'Live demo note') };
        return step;
      })
    : TOUR_STEPS;

/** The demo note's badge and text for the demo's data. */
export const demoNote = (data: DemoData): { badge: string; body: string } =>
  data === 'live'
    ? {
        badge: 'Live demo',
        body:
          'Real Pokémon from PokéAPI. Search, Describe, Explore, Compare and your Collection run in your browser; ' +
          'Ask, the agent and drops need the full local stack.'
      }
    : { badge: TOUR_TEXT.noteBadge, body: TOUR_TEXT.noteBody };
