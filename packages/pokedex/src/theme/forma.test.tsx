import { createHash } from 'crypto';
import { readFileSync } from 'fs';
import { join } from 'path';
import React from 'react';
import { MemoryRouter } from 'react-router-dom';
import { render, screen } from '@testing-library/react';
import formaPackage from '@forma/ui/package.json';
import { Button, ButtonLink, Card, Skeleton } from '../Components/UI/kit';
import TypeChips from '../Components/UI/TypeChips';

/**
 * The app consumes the exact Forma release artifact (vendored tarball +
 * checksum), and its UI kit renders Forma's components rather than local
 * look-alikes.
 */
const ROOT = join(__dirname, '..', '..');
const REPO = join(ROOT, '..', '..');
const TARBALL = 'forma-ui-0.2.0.tgz';
const SHA256 = '89aeb2dd026fc49b7fc96a1a33ae7ce5676df454bb2ee7db15c065b8baff8b78';

describe('Forma artifact', () => {
  test('one vendored tarball for the whole repo, matching its published SHA-256', () => {
    const [expected, file] = readFileSync(join(REPO, 'vendor', `${TARBALL}.sha256`), 'utf8')
      .trim()
      .split(/\s+/);
    expect(file).toBe(TARBALL);
    const actual = createHash('sha256')
      .update(readFileSync(join(REPO, 'vendor', TARBALL)))
      .digest('hex');
    expect(actual).toBe(expected);
    expect(actual).toBe(SHA256);
  });

  test('web and React Native depend on that same tarball, and the installed copy is its version', () => {
    const web = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
    const mobile = JSON.parse(readFileSync(join(REPO, 'mobile', 'package.json'), 'utf8'));
    expect(web.dependencies['@forma/ui']).toBe(`file:../../vendor/${TARBALL}`);
    expect(mobile.dependencies['@forma/ui']).toBe(`file:../vendor/${TARBALL}`);
    expect(formaPackage.version).toBe('0.2.0');
  });

  test('the app loads only its own brand of tokens and has no token copy of its own', () => {
    const entry = readFileSync(join(ROOT, 'src', 'index.tsx'), 'utf8');
    expect(entry).toMatch(/import '@forma\/ui\/tokens\.pokedex\.css';/);
    expect(entry).not.toMatch(/import '@forma\/ui\/tokens\.css';/);
    expect(entry).toMatch(/import '@forma\/ui\/styles\.css';/);
    expect(() => readFileSync(join(ROOT, 'src', 'theme', 'tokens.css'))).toThrow();
  });
});

describe('UI kit on Forma', () => {
  test('Button is the Forma button (variant, size, extra attributes)', () => {
    render(
      <Button variant="secondary" size="sm" aria-expanded={false}>
        More
      </Button>
    );
    const button = screen.getByRole('button', { name: 'More' });
    expect(button).toHaveClass('forma-button', 'forma-focusable');
    expect(button).toHaveAttribute('data-variant', 'secondary');
    expect(button).toHaveAttribute('data-size', 'sm');
    expect(button).toHaveAttribute('aria-expanded', 'false');
  });

  test('ButtonLink is a router link with Forma button styling', () => {
    render(
      <MemoryRouter>
        <ButtonLink to="/compare" variant="ghost" size="sm">
          Compare
        </ButtonLink>
      </MemoryRouter>
    );
    const link = screen.getByRole('link', { name: 'Compare' });
    expect(link).toHaveAttribute('href', '/compare');
    expect(link).toHaveClass('forma-button', 'forma-focusable');
    expect(link).toHaveAttribute('data-variant', 'ghost');
    expect(link).toHaveAttribute('data-size', 'sm');
  });

  test('Card and Skeleton are Forma components', () => {
    const { container } = render(
      <Card as="article" interactive className="pokemon-card">
        <Skeleton width="3ch" />
      </Card>
    );
    const card = container.querySelector('article');
    expect(card).toHaveClass('forma-card', 'pokemon-card');
    expect(card).toHaveAttribute('data-interactive', 'true');
    expect(container.querySelector('.forma-skeleton')).toHaveAttribute('aria-hidden', 'true');
  });

  test('type chips are Forma chips carrying the type hue', () => {
    const { container } = render(<TypeChips types={['fire']} />);
    const item = container.querySelector('li');
    expect(item?.style.getPropertyValue('--type-hue')).toBe('#FB923C');
    // The English name from type.fire (CSS shows it in capitals); data stays on the type id.
    expect(item?.querySelector('.forma-chip')).toHaveTextContent(/^Fire$/);
    expect(item).toHaveAttribute('data-type', 'fire');
  });
});
