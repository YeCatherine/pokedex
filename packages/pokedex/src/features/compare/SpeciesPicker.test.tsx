import React from 'react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { vi } from 'vitest';
import SpeciesPicker from './SpeciesPicker';

const many = Array.from({ length: 1000 }, (_, i) => `species${String(i + 1).padStart(4, '0')}`);

const setup = (options: string[], onPick = vi.fn(), imageFor?: (name: string) => string | undefined) => {
  render(
    <SpeciesPicker label="Add a species" hint="Pick one." options={options} onPick={onPick} imageFor={imageFor} />
  );
  return { onPick, field: screen.getByRole('combobox', { name: 'Add a species' }) };
};

describe('SpeciesPicker', () => {
  test('renders only the rows in view of a long list, with their place in the whole list', async () => {
    const user = userEvent.setup();
    const { field } = setup(many);
    await user.click(field);
    const options = within(screen.getByRole('listbox')).getAllByRole('option');
    expect(options.length).toBeLessThanOrEqual(16);
    expect(options[0]).toHaveAttribute('aria-setsize', '1000');
    expect(options[0]).toHaveAttribute('aria-posinset', '1');
  });

  test('keeps the active option rendered and announced while paging far down', async () => {
    const user = userEvent.setup();
    const { field, onPick } = setup(many);
    await user.click(field);
    await user.keyboard('{PageDown}{PageDown}{PageDown}{ArrowDown}');
    // No frame to wait for: the row is in the DOM in the same render that names it.
    const activeId = field.getAttribute('aria-activedescendant');
    expect(activeId).toBeTruthy();
    const active = document.getElementById(activeId as string);
    expect(active).toHaveTextContent('species0026');
    expect(active).toHaveAttribute('aria-selected', 'true');
    // Row 26 sits on the bottom edge of the 8-row window: 26 * 44 - 8 * 44.
    expect(screen.getByRole('listbox').scrollTop).toBe(18 * 44);
    await user.keyboard('{Enter}');
    expect(onPick).toHaveBeenCalledWith('species0026');
  });

  test('filters as you type, says how many match, and picks with the mouse', async () => {
    const user = userEvent.setup();
    const { field, onPick } = setup(['fernlynx', 'embermoth', 'cloudseal', 'galewing']);
    await user.type(field, 'EM');
    const options = within(screen.getByRole('listbox')).getAllByRole('option');
    expect(options.map((o) => o.textContent)).toEqual(['embermoth']);
    expect(screen.getByText('1 species match')).toBeInTheDocument();
    await user.click(options[0]);
    expect(onPick).toHaveBeenCalledWith('embermoth');
    expect(field).toHaveValue('');
    expect(field).toHaveAttribute('aria-expanded', 'false');
  });

  test('shows a small picture per option, and a neutral mark when there is none or it fails', async () => {
    const user = userEvent.setup();
    const { field } = setup(['fernlynx', 'cloudseal'], vi.fn(), (name) =>
      name === 'fernlynx' ? '/sprites/1.png' : undefined
    );
    await user.click(field);
    const [withImage, withoutImage] = within(screen.getByRole('listbox')).getAllByRole('option');
    const img = withImage.querySelector('img');
    expect(img).toHaveAttribute('src', '/sprites/1.png');
    expect(img).toHaveAttribute('alt', '');
    expect(withoutImage.querySelector('img')).toBeNull();
    expect(withoutImage.querySelector('.species-option__dot')).not.toBeNull();
  });

  test('Escape closes the list, then clears the text', async () => {
    const user = userEvent.setup();
    const { field } = setup(['fernlynx', 'embermoth']);
    await user.type(field, 'fern');
    await user.keyboard('{Escape}');
    expect(field).toHaveAttribute('aria-expanded', 'false');
    expect(field).toHaveValue('fern');
    await user.keyboard('{Escape}');
    expect(field).toHaveValue('');
  });

  test('says when nothing matches', async () => {
    const user = userEvent.setup();
    const { field } = setup(['fernlynx']);
    await user.type(field, 'zzz');
    expect(field).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByText('No species match “zzz”.')).toBeInTheDocument();
  });
});
