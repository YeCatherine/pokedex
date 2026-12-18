import React from 'react';
import { render, screen } from '@testing-library/react';
import Footer from './Footer';

test('the footer links to the project', () => {
  render(<Footer />);
  expect(screen.getByRole('link', { name: 'Pokédex Mission' })).toHaveAttribute(
    'href',
    'https://github.com/YeCatherine/pokedex'
  );
});
