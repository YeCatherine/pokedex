import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import PokemonImage, { ARTWORK_SIZE } from './PokemonImage';
import { SPRITE_BASE_URL } from '../../config';
import placeholder from '../../assets/artwork-placeholder.svg';

describe('PokemonImage', () => {
  test('reserves its size and falls back from artwork to sprite to placeholder', () => {
    render(<PokemonImage pokemon={{ id: 27, name: 'cloudseal' } as any} />);
    const img = screen.getByRole('img', { name: 'cloudseal' });
    expect(img).toHaveAttribute('width', String(ARTWORK_SIZE));
    expect(img).toHaveAttribute('height', String(ARTWORK_SIZE));
    expect(img).toHaveAttribute('src', `${SPRITE_BASE_URL}/other/official-artwork/27.png`);
    fireEvent.error(img);
    expect(img).toHaveAttribute('src', `${SPRITE_BASE_URL}/27.png`);
    fireEvent.error(img);
    expect(img).toHaveAttribute('src', placeholder);
    fireEvent.error(img);
    expect(img).toHaveAttribute('src', placeholder);
  });

  test('takes the id from a species URL when there is no id', () => {
    render(<PokemonImage pokemon={{ name: 'fernlynx', url: '/api/v2/pokemon-species/1/' } as any} />);
    expect(screen.getByRole('img', { name: 'fernlynx' })).toHaveAttribute(
      'src',
      `${SPRITE_BASE_URL}/other/official-artwork/1.png`
    );
  });
});
