import {
  README_URL,
  TOUR_DONE,
  TOUR_STEPS,
  TOUR_TEXT,
  demoNote,
  tourStart,
  tourSteps,
  withoutTourParam
} from './steps';

describe('tour steps', () => {
  test('welcome first, finish last, ids unique', () => {
    const ids = TOUR_STEPS.map((step) => step.id);
    expect(ids).toEqual(['welcome', 'smart-search', 'explore', 'card', 'compare', 'menu', 'finish']);
    expect(new Set(ids).size).toBe(ids.length);
  });

  test('only the welcome and finish steps are centred; every other step points at something', () => {
    for (const step of TOUR_STEPS) {
      const centred = step.id === 'welcome' || step.id === 'finish';
      expect(step.placement === 'center').toBe(centred);
      expect(step.targets.length === 0).toBe(centred);
    }
  });

  test('every step is short: a title and at most a few sentences', () => {
    for (const step of TOUR_STEPS) {
      expect(step.title.length).toBeLessThanOrEqual(40);
      expect(step.body.length).toBeLessThanOrEqual(280);
      expect(step.body.split(/[.!?](\s|$)/).filter((s) => s.trim().length > 1).length).toBeLessThanOrEqual(4);
    }
  });

  test('the welcome and finish steps link the README for the full local stack', () => {
    const [welcome] = TOUR_STEPS;
    const finish = TOUR_STEPS[TOUR_STEPS.length - 1];
    expect(welcome.body).toMatch(/30 original test creatures/);
    expect(welcome.body).toMatch(/in your browser/);
    expect(welcome.link?.href).toBe(README_URL);
    expect(finish.body).toMatch(/pnpm dev/);
    expect(finish.link?.href).toBe(README_URL);
    expect(README_URL).toBe('https://github.com/YeCatherine/pokedex-monorepo#readme');
  });

  test('says what the static demo does, and the model download is opt-in', () => {
    const text = (id: string) => TOUR_STEPS.find((step) => step.id === id)!.body;
    expect(text('smart-search')).toMatch(/Find/);
    expect(text('smart-search')).toMatch(/Describe/);
    expect(text('smart-search')).toMatch(/only if you opt in/);
    expect(text('explore')).toMatch(/URL/);
    expect(text('card')).toMatch(/Collection/);
    expect(text('card')).toMatch(/offline/);
    expect(text('compare')).toMatch(/federated module/);
    expect(text('menu')).toMatch(/eight languages/);
    // Server features are built out of the static demo: no step offers them as working here.
    for (const step of TOUR_STEPS.filter((s) => s.id !== 'welcome' && s.id !== 'finish')) {
      expect(step.body).not.toMatch(/\bAsk\b|agent|drops/i);
    }
  });

  test('the Compare step points at the header link and falls back to the bottom bar', () => {
    const compare = TOUR_STEPS.find((step) => step.id === 'compare')!;
    expect(compare.targets).toEqual(['.app-header__nav a[href$="/compare"]', 'a.nav-item[href$="/compare"]']);
  });

  test('button labels match their visible text (label in name)', () => {
    expect(TOUR_TEXT.progress(2, 7)).toBe('Step 2 of 7');
    expect([TOUR_TEXT.back, TOUR_TEXT.next, TOUR_TEXT.last, TOUR_TEXT.skip]).toEqual([
      'Back',
      'Next',
      'Done',
      'Skip tour'
    ]);
  });
});

describe('tourStart', () => {
  test('starts by itself once, on Explore', () => {
    expect(tourStart({ pathname: '/', search: '', remembered: null })).toBe('auto');
    expect(tourStart({ pathname: '/', search: '?q=lynx', remembered: null })).toBe('auto');
    expect(tourStart({ pathname: '/', search: '', remembered: TOUR_DONE })).toBeNull();
  });

  test('not by itself on a deep link (its steps point at the Explore page)', () => {
    expect(tourStart({ pathname: '/pokemon/fernlynx', search: '', remembered: null })).toBeNull();
  });

  test('?tour=1 forces it anywhere, even when done', () => {
    expect(tourStart({ pathname: '/', search: '?tour=1', remembered: TOUR_DONE })).toBe('forced');
    expect(tourStart({ pathname: '/collection', search: '?a=b&tour=1', remembered: null })).toBe('forced');
    expect(tourStart({ pathname: '/', search: '?tour=0', remembered: TOUR_DONE })).toBeNull();
  });

  test('withoutTourParam drops only the tour parameter', () => {
    expect(withoutTourParam('?tour=1')).toBe('');
    expect(withoutTourParam('?q=lynx&tour=1&sort=name')).toBe('?q=lynx&sort=name');
    expect(withoutTourParam('')).toBe('');
  });
});

describe('the live demo on real Pokémon', () => {
  it('changes only the welcome and the note the finish step names', () => {
    const live = tourSteps('live');
    expect(live.map((step) => step.id)).toEqual(TOUR_STEPS.map((step) => step.id));
    expect(live[0].body).toMatch(/real Pokémon, loaded straight from PokéAPI/);
    expect(live[0].body).not.toMatch(/30 original/);
    expect(live[live.length - 1].body).toMatch(/Live demo note/);
    for (const step of live.slice(1, -1)) expect(step).toBe(TOUR_STEPS.find((s) => s.id === step.id));
    expect(tourSteps('fixtures')).toBe(TOUR_STEPS);
  });

  it('says in the note where the data comes from', () => {
    expect(demoNote('live')).toEqual({
      badge: 'Live demo',
      body: expect.stringMatching(/^Real Pokémon from PokéAPI\./)
    });
    expect(demoNote('fixtures')).toEqual({ badge: TOUR_TEXT.noteBadge, body: TOUR_TEXT.noteBody });
    expect(TOUR_TEXT.noteBody).toMatch(/30 original creatures/);
  });
});
