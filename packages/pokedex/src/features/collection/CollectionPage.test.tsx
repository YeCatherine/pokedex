import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import CollectionPage from './CollectionPage';

const renderPage = () =>
  render(
    <MemoryRouter>
      <CollectionPage />
    </MemoryRouter>
  );

describe('CollectionPage', () => {
  beforeEach(() => window.localStorage.clear());

  test('explains an empty collection and points to Explore', () => {
    renderPage();
    expect(screen.getByRole('heading', { level: 1, name: 'Nothing captured yet' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Explore species' })).toHaveAttribute('href', '/');
  });

  test('lists captured species and releases one', async () => {
    window.localStorage.setItem(
      'capturedPokemonList',
      JSON.stringify([
        { id: 1, name: 'fernlynx' },
        { id: 27, name: 'cloudseal' }
      ])
    );
    renderPage();
    expect(screen.getByRole('heading', { level: 1, name: 'Collection' })).toBeInTheDocument();
    expect(screen.getByText('2 species')).toBeInTheDocument();
    expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['fernlynx', 'cloudseal']);
    const release = screen.getByRole('button', { name: 'Capture cloudseal' });
    expect(release).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(release);
    expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['fernlynx']);
    expect(screen.getByText('1 species')).toBeInTheDocument();
  });
});
