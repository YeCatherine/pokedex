import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { vi } from 'vitest';
import DemoMode from './DemoMode';
import { README_URL, TOUR_STORAGE_KEY } from './steps';

// The real tour is react-joyride (DemoTour.test.tsx); here a stand-in that can end it.
vi.mock('./DemoTour', () => ({
  default: ({ onEnd }: { onEnd: () => void }) => (
    <div role="alertdialog" aria-label="tour">
      <button type="button" onClick={onEnd}>
        end
      </button>
    </div>
  )
}));

const Where: React.FC = () => {
  const location = useLocation();
  return <output data-testid="where">{`${location.pathname}${location.search}`}</output>;
};

const renderAt = (path: string) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <DemoMode />
      <Where />
    </MemoryRouter>
  );

describe('DemoMode', () => {
  beforeEach(() => window.localStorage.clear());

  test('the note says this is the static demo, in English, with the README and the tour', async () => {
    window.localStorage.setItem(TOUR_STORAGE_KEY, 'done');
    renderAt('/collection');
    const note = screen.getByRole('complementary', { name: 'About this demo' });
    expect(note).toHaveAttribute('lang', 'en');
    expect(note).toHaveTextContent('Static demo');
    expect(note).toHaveTextContent(/run in your browser/);
    const readme = screen.getByRole('link', { name: 'README (opens in a new tab)' });
    expect(readme).toHaveAttribute('href', README_URL);
    expect(readme).toHaveAttribute('target', '_blank');
    expect(screen.getByRole('button', { name: 'Take the tour' })).toBeInTheDocument();
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  });

  test('opens the tour by itself on a first visit to Explore; ending it is remembered and focus returns', async () => {
    renderAt('/');
    expect(await screen.findByRole('alertdialog')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'end' }));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(window.localStorage.getItem(TOUR_STORAGE_KEY)).toBe('done');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Take the tour' })).toHaveFocus());
  });

  test('not by itself on a deep link (its steps point at Explore), nor once done', async () => {
    const { unmount } = renderAt('/pokemon/fernlynx');
    await screen.findByRole('complementary', { name: 'About this demo' });
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    unmount();
    window.localStorage.setItem(TOUR_STORAGE_KEY, 'done');
    renderAt('/');
    await screen.findByRole('complementary', { name: 'About this demo' });
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  });

  test('"Take the tour" goes to Explore and starts it again', async () => {
    window.localStorage.setItem(TOUR_STORAGE_KEY, 'done');
    renderAt('/collection');
    await userEvent.click(screen.getByRole('button', { name: 'Take the tour' }));
    expect(await screen.findByRole('alertdialog')).toBeInTheDocument();
    expect(screen.getByTestId('where')).toHaveTextContent(/^\/$/);
  });

  test('?tour=1 forces it on any page, on Explore, and drops the parameter', async () => {
    window.localStorage.setItem(TOUR_STORAGE_KEY, 'done');
    renderAt('/collection?q=lynx&tour=1');
    expect(await screen.findByRole('alertdialog')).toBeInTheDocument();
    expect(screen.getByTestId('where')).toHaveTextContent(/^\/\?q=lynx$/);
  });

  test('with storage blocked, an ended tour stays closed for this visit', async () => {
    const get = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    const set = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    renderAt('/');
    expect(await screen.findByRole('alertdialog')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'end' }));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    get.mockRestore();
    set.mockRestore();
  });
});
