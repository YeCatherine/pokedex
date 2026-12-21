import React from 'react';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { vi } from 'vitest';
import DemoTour, { toJoyrideSteps } from './DemoTour';
import { README_URL, TOUR_STEPS } from './steps';

/** The Explore page's landmarks the steps point at. */
const Page: React.FC = () => (
  <div>
    <button type="button" className="smart-trigger">
      search
    </button>
    <aside className="explore-facets">facets</aside>
    <main>
      <ul className="pokemon-grid">
        <li className="pokemon-card">card</li>
      </ul>
    </main>
    <nav className="app-header__nav">
      <a className="nav-item" href="/pokedex-monorepo/compare">
        compare
      </a>
    </nav>
    <button type="button" className="more-menu__button">
      more
    </button>
  </div>
);

// jsdom lays nothing out: every element counts as visible, unless marked hidden.
let rects: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  rects = vi.spyOn(HTMLElement.prototype, 'getClientRects').mockImplementation(function (this: HTMLElement) {
    return (this.hidden ? [] : [{}]) as unknown as DOMRectList;
  });
});
afterEach(() => rects.mockRestore());

const tour = () => screen.getByRole('alertdialog');

describe('DemoTour', () => {
  test('opens on the welcome step: an alertdialog named and described by its text, in English', async () => {
    render(
      <>
        <Page />
        <DemoTour onEnd={vi.fn()} />
      </>
    );
    await waitFor(() => expect(tour()).toHaveAccessibleName('Welcome to the Pokédex demo'));
    expect(tour()).toHaveAttribute('aria-modal', 'true');
    expect(tour()).toHaveAttribute('lang', 'en');
    expect(tour()).toHaveAccessibleDescription(/30 original test creatures/);
    expect(tour()).toHaveTextContent('Step 1 of 7');
    expect(screen.getByRole('link', { name: /README.*opens in a new tab/ })).toHaveAttribute('href', README_URL);
    // The first step has nothing to go back to.
    expect(screen.queryByRole('button', { name: 'Back' })).not.toBeInTheDocument();
    // Focus moves into the popup, on its primary button.
    await waitFor(() => expect(screen.getByRole('button', { name: 'Next' })).toHaveFocus());
  });

  test('Next and Back walk the steps; the last step offers Done, which ends the tour', async () => {
    const onEnd = vi.fn();
    render(
      <>
        <Page />
        <DemoTour onEnd={onEnd} />
      </>
    );
    await waitFor(() => expect(tour()).toHaveAccessibleName(TOUR_STEPS[0].title));
    await userEvent.click(screen.getByRole('button', { name: 'Next' }));
    await waitFor(() => expect(tour()).toHaveAccessibleName(TOUR_STEPS[1].title));
    expect(tour()).toHaveTextContent('Step 2 of 7');
    await userEvent.click(screen.getByRole('button', { name: 'Back' }));
    await waitFor(() => expect(tour()).toHaveAccessibleName(TOUR_STEPS[0].title));
    for (const step of TOUR_STEPS.slice(1)) {
      await userEvent.click(screen.getByRole('button', { name: 'Next' }));
      await waitFor(() => expect(tour()).toHaveAccessibleName(step.title));
    }
    expect(screen.queryByRole('button', { name: 'Skip tour' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(onEnd).toHaveBeenCalledTimes(1));
  });

  test('Skip tour ends it', async () => {
    const onEnd = vi.fn();
    render(
      <>
        <Page />
        <DemoTour onEnd={onEnd} />
      </>
    );
    await waitFor(() => expect(tour()).toBeInTheDocument());
    await userEvent.click(screen.getByRole('button', { name: 'Skip tour' }));
    await waitFor(() => expect(onEnd).toHaveBeenCalledTimes(1));
  });

  test('Escape skips the whole tour from any step', async () => {
    const onEnd = vi.fn();
    render(
      <>
        <Page />
        <DemoTour onEnd={onEnd} />
      </>
    );
    await waitFor(() => expect(tour()).toBeInTheDocument());
    await userEvent.click(screen.getByRole('button', { name: 'Next' }));
    await waitFor(() => expect(tour()).toHaveAccessibleName(TOUR_STEPS[1].title));
    act(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    await waitFor(() => expect(onEnd).toHaveBeenCalledTimes(1));
  });
});

describe('toJoyrideSteps', () => {
  test('centred steps sit on the page; the others point at the first visible match', () => {
    render(<Page />);
    const steps = toJoyrideSteps(TOUR_STEPS);
    expect(steps.map((s) => s.id)).toEqual(TOUR_STEPS.map((s) => s.id));
    expect(steps[0]).toMatchObject({ target: 'body', placement: 'center' });
    const compare = steps.find((s) => s.id === 'compare')!.target as () => HTMLElement | null;
    expect(compare()).toBe(document.querySelector('.app-header__nav a'));

    // The header nav hidden (a phone): the bottom bar's link instead.
    document.querySelector<HTMLElement>('.app-header__nav a')!.hidden = true;
    const bottom = document.createElement('a');
    bottom.className = 'nav-item';
    bottom.href = '/pokedex-monorepo/compare';
    document.body.append(bottom);
    expect(compare()).toBe(bottom);

    // Nothing visible: no target (the tour skips the step rather than pointing at nothing).
    bottom.hidden = true;
    expect(compare()).toBeNull();
  });
});
